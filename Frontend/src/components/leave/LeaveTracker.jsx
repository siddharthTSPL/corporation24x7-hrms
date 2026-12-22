import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Leave status tracker ("delivery tracking" style).
 *  - getLeaveStatusLabel(leave)   -> "Approved by Priya Verma" (name instead of generic role)
 *  - <LeaveTrackerTimeline />     -> inline vertical timeline
 *  - <LeaveTrackerDropdown />     -> small "Track" button that opens the timeline in a dropdown
 * Data comes from leave.statusHistory (written by the backend); older leaves
 * without history fall back to a timeline derived from the current status.
 */

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

export const fmtTrackerDateTime = (d) => {
  if (!d) return "";
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};

const ROLE_FROM_SUFFIX = (status = "") => {
  if (status.endsWith("_superadmin")) return "Super Admin";
  if (status.endsWith("_coadmin")) return "Co-Admin";
  if (status.endsWith("_admin")) return "Admin";
  if (status.endsWith("_reporting_manager")) return "Reporting Manager";
  if (status.endsWith("_manager")) return "Manager";
  return "";
};

const personText = (name, role) =>
  name ? (role ? `${name} (${role})` : name) : role || "";

// Name from a populated user object ({f_name,l_name} / {name} / {fullName}) or a plain
// name string (a bare Mongo id is ignored). Used so OLD leaves (no statusHistory /
// no saved names) still show the person's name and not only the role.
const personName = (p) => {
  if (!p) return "";
  if (typeof p === "string") return /^[a-f0-9]{24}$/i.test(p.trim()) ? "" : p.trim();
  if (typeof p !== "object") return "";
  const full = `${p.f_name || p.firstName || ""} ${p.l_name || p.lastName || ""}`.trim();
  return full || p.name || p.fullName || p.full_name || "";
};

const firstName = (...cands) => {
  for (const c of cands) {
    const n = personName(c);
    if (n) return n;
  }
  return "";
};

// Who the leave is currently sitting with (field names differ between API versions)
const currentHandlerName = (leave) =>
  firstName(
    leave.handlerName,
    leave.handler,
    leave.currentHandler,
    leave.handler_id,
    leave.assignedTo,
    leave.reportingManager,
    leave.manager,
    leave.managerId,
  );

const isPendingStatus = (s = "") =>
  s.startsWith("pending_") || s.startsWith("forwarded_");

// Entries for legacy leaves that have no statusHistory yet.
const legacyHistory = (leave) => {
  const out = [
    {
      action: "applied",
      byName:
        firstName(
          leave.applicantName,
          leave.employee,
          leave.employeeId,
          leave.user,
          leave.userId,
          leave.applicant,
        ) || null,
      byRole: leave.applicantRole || "Employee",
      toName: currentHandlerName(leave) || null,
      at: leave.createdAt,
    },
  ];
  const s = leave.status || "";
  if (s.startsWith("approved_") || s.startsWith("rejected_")) {
    const approved = s.startsWith("approved_");
    const actor = approved ? leave.approvedBy : leave.rejectedBy;
    out.push({
      action: approved ? "approved" : "rejected",
      byName:
        firstName(
          actor,
          approved ? leave.approvedByName : leave.rejectedByName,
          leave.actionBy,
          leave.actionByName,
          leave.handler,
          leave.handlerName,
        ) || null,
      byRole: ROLE_FROM_SUFFIX(s),
      note:
        !approved && leave.remarks && !/^rejected by/i.test(leave.remarks)
          ? leave.remarks
          : null,
      at: (approved ? leave.approvedAt : leave.rejectedAt) || leave.updatedAt || null,
    });
  } else if (s.startsWith("forwarded_")) {
    out.push({
      action: "forwarded",
      toName: currentHandlerName(leave) || null,
      toRole: ROLE_FROM_SUFFIX(s),
      at: leave.handler_assigned_at || null,
    });
  }
  return out;
};

// Fill in names that an entry is missing (older entries stored only the role).
const enrichHistory = (leave, list) => {
  const legacy = legacyHistory(leave);
  const lastIdx = list.length - 1;
  return list.map((e, i) => {
    if (!e) return e;
    const out = { ...e };
    const ref = legacy.find((l) => l.action === e.action);
    if (!out.byName && ref?.byName) out.byName = ref.byName;
    if (!out.toName && i === lastIdx && isPendingStatus(leave.status || "")) {
      out.toName = ref?.toName || currentHandlerName(leave) || out.toName;
    }
    return out;
  });
};

export const getHistory = (leave) =>
  Array.isArray(leave?.statusHistory) && leave.statusHistory.length
    ? enrichHistory(leave || {}, leave.statusHistory)
    : legacyHistory(leave || {});

const lastEntry = (leave) => {
  const h = getHistory(leave);
  return h[h.length - 1];
};

/** Name-aware status text, or null when no name is known (caller keeps its default label). */
export const getLeaveStatusLabel = (leave) => {
  if (!leave) return null;
  const s = leave.status || "";
  const e = lastEntry(leave);
  if (!e) return null;
  if (s.startsWith("approved_") && e.byName) return `Approved by ${e.byName}`;
  if (s.startsWith("rejected_") && e.byName) return `Rejected by ${e.byName}`;
  if (isPendingStatus(s) && e.toName) {
    return e.action === "applied" || s.startsWith("pending_")
      ? `Pending with ${e.toName}`
      : `Forwarded to ${e.toName}`;
  }
  return null;
};

const stepFromEntry = (e) => {
  const who = personText(e.byName, e.byRole);
  const to = personText(e.toName, e.toRole);
  switch (e.action) {
    case "applied":
      return {
        title: "Leave applied",
        sub: [who && `By ${who}`, to && `Sent to ${to}`].filter(Boolean).join(" · "),
        color: "#8B3A8A",
        at: e.at,
      };
    case "auto_forwarded":
      return {
        title: to ? `Auto-forwarded to ${to}` : "Auto-forwarded",
        sub: e.note || "No action within the allowed time",
        color: "#0EA5E9",
        auto: true,
        at: e.at,
      };
    case "forwarded":
      return {
        title: to ? `Forwarded to ${to}` : "Forwarded",
        sub: who ? `By ${who}` : "",
        color: "#3B82F6",
        at: e.at,
      };
    case "approved":
      return {
        title: who ? `Approved by ${who}` : "Approved",
        sub: e.note || "",
        color: "#22C55E",
        final: true,
        at: e.at,
      };
    case "rejected":
      return {
        title: who ? `Rejected by ${who}` : "Rejected",
        sub: e.note ? `Reason: ${e.note}` : "",
        color: "#EF4444",
        final: true,
        at: e.at,
      };
    default:
      return { title: e.action, sub: "", color: "#9B8BAE", at: e.at };
  }
};

export const buildTrackerSteps = (leave) => {
  const steps = getHistory(leave).map(stepFromEntry);
  const s = leave?.status || "";
  if (isPendingStatus(s)) {
    const e = lastEntry(leave);
    const to = personText(e?.toName, e?.toRole || ROLE_FROM_SUFFIX(s));
    let sub = "";
    if (s !== "pending_superadmin") {
      const since = new Date(leave.handler_assigned_at || leave.createdAt).getTime();
      if (Number.isFinite(since)) {
        const forwarded =
          (leave.escalation_level || 0) > 0 || (leave.handlerChain || []).length > 0;
        const due = new Date(since + (forwarded ? 48 * HOUR : 7 * DAY));
        sub = `If no action, auto-forwards on ${fmtTrackerDateTime(due)}`;
      }
    }
    steps.push({
      title: to ? `Awaiting decision from ${to}` : "Awaiting decision",
      sub,
      color: "#F59E0B",
      pending: true,
      at: null,
    });
  }
  return steps;
};

export const LeaveTrackerTimeline = ({ leave }) => {
  const steps = buildTrackerSteps(leave);
  return (
    <div className="flex flex-col">
      {steps.map((step, i) => {
        const last = i === steps.length - 1;
        return (
          <div key={i} className="flex gap-3 relative">
            <div className="flex flex-col items-center w-4">
              <div
                className="w-3 h-3 rounded-full mt-1 flex-shrink-0 z-10"
                style={{
                  background: step.pending ? "#fff" : step.color,
                  border: step.pending ? `2px solid ${step.color}` : "none",
                  boxShadow: step.pending ? `0 0 0 3px ${step.color}33` : "none",
                }}
              />
              {!last && (
                <div className="flex-1 w-0.5 mt-0.5" style={{ background: "#E8DDF3", minHeight: 22 }} />
              )}
            </div>
            <div className={`flex-1 min-w-0 ${last ? "" : "pb-3.5"}`}>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className="text-[12px] font-semibold break-words"
                  style={{ color: step.pending ? "#92400E" : "#1C1028" }}
                >
                  {step.title}
                </span>
                {step.auto && (
                  <span className="text-[9px] font-bold bg-sky-50 text-sky-700 px-1.5 py-px rounded-full">AUTO</span>
                )}
                {step.pending && (
                  <span className="text-[9px] font-bold bg-amber-50 text-amber-800 px-1.5 py-px rounded-full">
                    IN PROGRESS
                  </span>
                )}
              </div>
              {step.sub && <div className="text-[11px] text-[#7B6A90] mt-px break-words">{step.sub}</div>}
              {step.at && <div className="text-[10.5px] text-[#A794BC] mt-0.5">{fmtTrackerDateTime(step.at)}</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
};

const dotColor = (s = "") =>
  s.startsWith("approved_") ? "#22C55E" : s.startsWith("rejected_") ? "#EF4444" : "#F59E0B";

export const LeaveTrackerDropdown = ({ leave, label = "Details" }) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null);
  const panelRef = useRef(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const width = Math.min(340, window.innerWidth - 16);
    let left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
    const spaceBelow = window.innerHeight - r.bottom - 14;
    const spaceAbove = r.top - 14;
    // open on the side with more room, and cap the height to that room so the
    // panel scrolls inside itself instead of running off the screen
    const above = spaceBelow < 300 && spaceAbove > spaceBelow;
    const maxH = Math.max(180, Math.min(above ? spaceAbove : spaceBelow, window.innerHeight - 28));
    const top = above ? Math.max(8, r.top - 6) : r.bottom + 6;
    setPos({ left, top, width, above, maxH });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (panelRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    const close = () => setOpen(false);
    const onScroll = (e) => {
      if (panelRef.current && panelRef.current.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  if (!leave) return null;
  const headline = getLeaveStatusLabel(leave);
  const e = lastEntry(leave);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={(ev) => {
          ev.stopPropagation();
          setOpen((o) => !o);
        }}
        className="inline-flex items-center gap-1 px-2.5 py-[3px] rounded-full text-[11px] font-semibold border border-[#E3D3F0] bg-white text-[#730042] hover:bg-[#FBF5FF] whitespace-nowrap"
        aria-expanded={open}
      >
        {label}
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
          strokeLinecap="round" strokeLinejoin="round"
          style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .15s" }}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && pos &&
        createPortal(
          <div
            ref={panelRef}
            className="fixed z-[9999] bg-white rounded-2xl border border-[#E8DDF3] shadow-[0_12px_40px_rgba(80,40,100,0.22)] p-4 overflow-y-auto overscroll-contain"
            style={{
              left: pos.left,
              width: pos.width,
              maxHeight: pos.maxH,
              WebkitOverflowScrolling: "touch",
              top: pos.above ? undefined : pos.top,
              bottom: pos.above ? window.innerHeight - pos.top : undefined,
            }}
          >
            <div className="mb-3 pb-3 border-b border-dashed border-[#EDE6F5]">
              <div className="text-[10px] font-semibold uppercase tracking-[0.5px] text-[#9B8BAE]">Current status</div>
              <div className="flex items-center gap-2 mt-1">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: dotColor(leave.status) }} />
                <span className="text-[13px] font-bold text-[#1C1028] break-words">
                  {headline || (leave.status || "").replace(/_/g, " ")}
                </span>
              </div>
              {e?.at && <div className="text-[11px] text-[#A794BC] mt-0.5 pl-4">Updated {fmtTrackerDateTime(e.at)}</div>}
            </div>
            <LeaveTrackerTimeline leave={leave} />
          </div>,
          document.body,
        )}
    </>
  );
};

export default LeaveTrackerDropdown;