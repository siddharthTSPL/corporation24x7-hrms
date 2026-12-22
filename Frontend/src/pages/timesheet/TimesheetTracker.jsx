import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Timesheet status tracker ("delivery tracking" style) - same look as the
 * leave tracker.
 *  - getTimesheetStatusLabel(ts)  -> "Approved by Priya Verma" / "Pending with Rahul Sharma"
 *  - <TimesheetTrackerTimeline /> -> inline vertical timeline
 *  - <TimesheetTrackerDropdown /> -> name label + "View Details" button (timeline in a dropdown)
 * Data comes from timesheet.statusHistory (written by the backend plugin).
 * Older timesheets without history fall back to a timeline derived from status.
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

const ROLE_FROM_STATUS = (status = "") => {
  if (status === "pending_superadmin") return "Super Admin";
  if (status === "pending_coadmin") return "Co-Admin";
  if (status === "pending_admin") return "Admin";
  if (status === "pending_reporting_manager") return "Reporting Manager";
  if (status === "pending_manager") return "Manager";
  return "";
};

const personText = (name, role) =>
  name ? (role ? `${name} (${role})` : name) : role || "";

const isPendingStatus = (s = "") => s.startsWith("pending_");

// Entries for legacy timesheets that have no statusHistory yet. Names come
// from approvedByName / rejectedByName / currentHandlerName, which the list
// APIs add for every timesheet.
const legacyHistory = (ts) => {
  const s = ts.status || "";
  if (!s || s === "draft") return [];
  const pending = isPendingStatus(s);
  const out = [
    {
      action: "applied",
      byName:
        (ts.owner && typeof ts.owner === "object"
          ? `${ts.owner.f_name || ""} ${ts.owner.l_name || ""}`.trim()
          : "") ||
        ts.ownerName ||
        null,
      byRole: ts.owner_model === "User" ? "Employee" : ts.owner_model || null,
      toName: pending ? ts.currentHandlerName || null : null,
      toRole: pending
        ? ts.currentHandlerRole || ROLE_FROM_STATUS(s) || null
        : null,
      at: ts.submitted_at || ts.createdAt,
    },
  ];
  if (s === "approved" || s === "rejected") {
    const approved = s === "approved";
    out.push({
      action: s,
      byName: (approved ? ts.approvedByName : ts.rejectedByName) || null,
      byRole: (approved ? ts.approvedByRole : ts.rejectedByRole) || null,
      note: ts.remarks || null,
      at: ts.updatedAt || null,
    });
  }
  return out;
};

export const getHistory = (ts) =>
  Array.isArray(ts?.statusHistory) && ts.statusHistory.length
    ? ts.statusHistory
    : legacyHistory(ts || {});

const lastEntry = (ts) => {
  const h = getHistory(ts);
  return h[h.length - 1];
};

/** Name-aware status text, or null when no name is known. */
export const getTimesheetStatusLabel = (ts) => {
  if (!ts) return null;
  const s = ts.status || "";
  const e = lastEntry(ts);
  if (!e) return null;
  if (s === "approved" && e.action === "approved" && e.byName)
    return `Approved by ${e.byName}`;
  if (s === "rejected" && e.action === "rejected" && e.byName)
    return `Rejected by ${e.byName}`;
  if (isPendingStatus(s) && e.toName) {
    if (e.action === "forwarded") return `Forwarded to ${e.toName}`;
    if (e.action === "auto_forwarded") return `Auto-forwarded to ${e.toName}`;
    return `Pending with ${e.toName}`;
  }
  return null;
};

// Remarks the system writes by itself ("Approved", "Approved by Admin") only
// repeat the status; the real name is already in the title.
const AUTO_REMARK = /^(approved|rejected)( by [\w .'-]+)?\.?$/i;
const usefulNote = (note) =>
  note && !AUTO_REMARK.test(String(note).trim()) ? note : "";

/** Remark text for a card: swaps the auto "Approved by Admin" for "Approved by <name>". */
export const getTimesheetRemark = (ts) => {
  const r = (ts?.remarks || "").trim();
  if (!r) {
    if (ts?.status === "approved" && ts.approvedByName)
      return `Approved by ${ts.approvedByName}`;
    if (ts?.status === "rejected" && ts.rejectedByName)
      return `Rejected by ${ts.rejectedByName}`;
    return "";
  }
  if (ts.status === "approved" && AUTO_REMARK.test(r))
    return ts.approvedByName ? `Approved by ${ts.approvedByName}` : r;
  return r;
};

const stepFromEntry = (e, ts = {}) => {
  const submitter = e.byName || ts.ownerName || null;
  const who = personText(e.byName, e.byRole);
  const to = personText(e.toName, e.toRole);
  switch (e.action) {
    case "applied":
      return {
        title: "Timesheet submitted",
        sub: [
          submitter ? `By ${submitter}` : who && `By ${who}`,
          to && `Sent to ${to}`,
          e.note,
        ]
          .filter(Boolean)
          .join(" · "),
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
        sub: usefulNote(e.note),
        color: "#22C55E",
        final: true,
        at: e.at,
      };
    case "rejected":
      return {
        title: who ? `Rejected by ${who}` : "Rejected",
        sub: e.note || "",
        color: "#EF4444",
        final: true,
        at: e.at,
      };
    case "recalled":
      return {
        title: who ? `Recalled by ${who}` : "Recalled",
        sub: "Moved back to draft",
        color: "#9B8BAE",
        at: e.at,
      };
    default:
      return { title: e.action, sub: "", color: "#9B8BAE", at: e.at };
  }
};

export const buildTrackerSteps = (ts) => {
  const steps = getHistory(ts).map((e) => stepFromEntry(e, ts));
  const s = ts?.status || "";
  if (isPendingStatus(s)) {
    const e = lastEntry(ts);
    const to = personText(e?.toName, e?.toRole || ROLE_FROM_STATUS(s));
    let sub = "";
    if (s !== "pending_superadmin") {
      // Mirrors the backend escalation job: 7 days from submit, then every 48h.
      const escalated = (ts.escalation_level || 0) > 0 && ts.last_escalated_at;
      const base = escalated
        ? ts.last_escalated_at
        : ts.submitted_at || ts.handler_assigned_at || ts.createdAt;
      const since = new Date(base).getTime();
      if (Number.isFinite(since)) {
        const due = new Date(since + (escalated ? 48 * HOUR : 7 * DAY));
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

export const TimesheetTrackerTimeline = ({ timesheet }) => {
  const steps = buildTrackerSteps(timesheet);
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
                  boxShadow: step.pending
                    ? `0 0 0 3px ${step.color}33`
                    : "none",
                }}
              />
              {!last && (
                <div
                  className="flex-1 w-0.5 mt-0.5"
                  style={{ background: "#E8DDF3", minHeight: 22 }}
                />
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
                  <span className="text-[9px] font-bold bg-sky-50 text-sky-700 px-1.5 py-px rounded-full">
                    AUTO
                  </span>
                )}
                {step.pending && (
                  <span className="text-[9px] font-bold bg-amber-50 text-amber-800 px-1.5 py-px rounded-full">
                    IN PROGRESS
                  </span>
                )}
              </div>
              {step.sub && (
                <div className="text-[11px] text-[#7B6A90] mt-px break-words">
                  {step.sub}
                </div>
              )}
              {step.at && (
                <div className="text-[10.5px] text-[#A794BC] mt-0.5">
                  {fmtTrackerDateTime(step.at)}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

const dotColor = (s = "") =>
  s === "approved"
    ? "#22C55E"
    : s === "rejected"
      ? "#EF4444"
      : s === "draft"
        ? "#9B8BAE"
        : "#F59E0B";

/**
 * Name label ("Approved by Priya Verma") + "View Details" button.
 * Set `showLabel={false}` to render only the button.
 */
export const TimesheetTrackerDropdown = ({
  timesheet,
  label = "View Details",
  showLabel = true,
}) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null);
  const panelRef = useRef(null);

  // Position the popup inside the visible screen: pick the side (below / above)
  // with more room, clamp it horizontally, and cap its height to that room so
  // the content scrolls inside the popup instead of running off-screen.
  const place = () => {
    if (!btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const margin = 8;
    const width = Math.min(340, window.innerWidth - margin * 2);
    const left = Math.min(
      Math.max(margin, r.left),
      window.innerWidth - width - margin,
    );
    const spaceBelow = window.innerHeight - r.bottom - margin - 6;
    const spaceAbove = r.top - margin - 6;
    const below = spaceBelow >= 300 || spaceBelow >= spaceAbove;
    const room = Math.max(140, below ? spaceBelow : spaceAbove);
    setPos({
      left,
      width,
      maxHeight: Math.min(room, window.innerHeight - margin * 2),
      top: below ? r.bottom + 6 : undefined,
      bottom: below ? undefined : window.innerHeight - r.top + 6,
    });
  };

  useLayoutEffect(() => {
    if (open) place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (
        panelRef.current?.contains(e.target) ||
        btnRef.current?.contains(e.target)
      )
        return;
      setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    // Scrolling INSIDE the popup must not close it; scrolling the page just re-places it.
    const onScroll = (e) => {
      if (panelRef.current && panelRef.current.contains(e.target)) return;
      place();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!timesheet || !getHistory(timesheet).length) return null;
  const headline = getTimesheetStatusLabel(timesheet);
  const e = lastEntry(timesheet);

  return (
    <>
      {showLabel && headline && (
        <span className="text-[11px] font-semibold text-[#5B4A70] break-words">
          {headline}
        </span>
      )}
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
        <svg
          width="10"
          height="10"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            transform: open ? "rotate(180deg)" : "none",
            transition: "transform .15s",
          }}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            className="fixed z-[9999] bg-white rounded-2xl border border-[#E8DDF3] shadow-[0_12px_40px_rgba(80,40,100,0.22)] p-4 overflow-y-auto overscroll-contain"
            style={{
              left: pos.left,
              width: pos.width,
              top: pos.top,
              bottom: pos.bottom,
              maxHeight: pos.maxHeight,
            }}
          >
            <div className="mb-3 pb-3 border-b border-dashed border-[#EDE6F5]">
              <div className="text-[10px] font-semibold uppercase tracking-[0.5px] text-[#9B8BAE]">
                Current status
              </div>
              <div className="flex items-center gap-2 mt-1">
                <span
                  className="w-2 h-2 rounded-full flex-shrink-0"
                  style={{ background: dotColor(timesheet.status) }}
                />
                <span className="text-[13px] font-bold text-[#1C1028] break-words">
                  {headline || (timesheet.status || "").replace(/_/g, " ")}
                </span>
              </div>
              {e?.at && (
                <div className="text-[11px] text-[#A794BC] mt-0.5 pl-4">
                  Updated {fmtTrackerDateTime(e.at)}
                </div>
              )}
            </div>
            <TimesheetTrackerTimeline timesheet={timesheet} />
          </div>,
          document.body,
        )}
    </>
  );
};

export default TimesheetTrackerDropdown;
