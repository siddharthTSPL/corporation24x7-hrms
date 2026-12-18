import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import toast from "react-hot-toast";
import {
  useCreateFixRequest,
  useMyFixRequests,
  usePendingFixRequests,
  useApproveFixRequest,
  useRejectFixRequest,
  useForwardFixRequest,
} from "../../auth/server-state/timesheet/timesheet.hook";

// Timesheet "fix requests".
//
//  <RequestFixModal log={log} onClose={...} />   employee: ask for a correction
//  <MyFixRequests />                             employee: track my requests
//  <FixRequestsInbox canForward />               manager/admin/superadmin: act on requests
//  <FixRequestTracker request={r} />             "View Details" flow of one request
//
// Everything here is self-contained so each timesheet page only needs one line.

const AUTO_FORWARD_DAYS = 7;

function cn(...a) {
  return a.filter(Boolean).join(" ");
}

const fmtDate = (d) =>
  d
    ? new Date(d).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";

const fmtDateTime = (d) =>
  d
    ? new Date(d).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

const fmtDuration = (mins) => {
  if (!mins && mins !== 0) return "—";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
};

const personName = (p) =>
  p
    ? [p.f_name, p.l_name].filter(Boolean).join(" ") ||
      p.work_email ||
      "Employee"
    : "Employee";

// ─── small UI pieces ─────────────────────────────────────────────────────────

function Btn({
  children,
  variant = "primary",
  onClick,
  disabled,
  size = "md",
  className = "",
}) {
  const variants = {
    primary: "bg-[#730042] text-white hover:bg-[#5c0034]",
    ghost: "bg-white text-gray-700 border border-gray-300 hover:bg-gray-50",
    danger: "bg-white text-red-600 border border-red-300 hover:bg-red-50",
    success:
      "bg-white text-emerald-600 border border-emerald-300 hover:bg-emerald-50",
    amber: "bg-white text-amber-600 border border-amber-300 hover:bg-amber-50",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-md font-semibold transition-colors whitespace-nowrap",
        "disabled:opacity-50 disabled:cursor-not-allowed",
        size === "sm"
          ? "text-[12px] px-3 py-1.5 min-h-[34px]"
          : "text-[13px] px-4 py-2 min-h-[40px]",
        variants[variant],
        className,
      )}
    >
      {children}
    </button>
  );
}

function Modal({ open, onClose, title, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-gray-900/45 p-0 sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white rounded-t-xl sm:rounded-xl w-full max-w-[500px] shadow-xl flex flex-col max-h-[90vh] min-w-0">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 shrink-0">
          <span className="font-bold text-[15px] text-gray-900 truncate min-w-0">
            {title}
          </span>
          <button
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 text-lg leading-none shrink-0"
          >
            ×
          </button>
        </div>
        <div className="p-5 overflow-y-auto overflow-x-hidden min-w-0">
          {children}
        </div>
      </div>
    </div>
  );
}

const STATUS_STYLE = {
  PENDING: {
    label: "Pending",
    cls: "text-amber-700 bg-amber-50",
    dot: "bg-amber-500",
  },
  APPROVED: {
    label: "Approved",
    cls: "text-emerald-700 bg-emerald-50",
    dot: "bg-emerald-500",
  },
  REJECTED: {
    label: "Rejected",
    cls: "text-red-700 bg-red-50",
    dot: "bg-red-500",
  },
};

function StatusPill({ status }) {
  const m = STATUS_STYLE[status] || STATUS_STYLE.PENDING;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-bold",
        m.cls,
      )}
    >
      <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", m.dot)} />
      {m.label}
    </span>
  );
}

// "Auto-forwards in 3 days" badge
function AutoForwardBadge({ request }) {
  if (request.status !== "PENDING") return null;
  if (request.currentHandlerModel === "SuperAdmin") {
    return (
      <span className="text-[11px] font-semibold text-gray-500 bg-gray-100 rounded-md px-2 py-1">
        Final approval level
      </span>
    );
  }
  const msLeft = new Date(request.auto_forward_at).getTime() - Date.now();
  const daysLeft = Math.ceil(msLeft / (24 * 60 * 60 * 1000));
  const urgent = daysLeft <= 1;
  return (
    <span
      className={cn(
        "text-[11px] font-semibold rounded-md px-2 py-1",
        urgent ? "text-red-700 bg-red-50" : "text-blue-700 bg-blue-50",
      )}
    >
      {msLeft <= 0
        ? "Auto-forwarding shortly"
        : `Auto-forwards in ${daysLeft} day${daysLeft !== 1 ? "s" : ""}`}
    </span>
  );
}

// ─── Flow tracker ("View Details") — same look as the timesheet tracker ──────
// Shows who the request is with now and every step it has gone through
// (submitted → forwarded / auto-forwarded → approved / rejected).

const MODEL_ROLE = {
  User: "Employee",
  Manager: "Manager",
  Admin: "Admin",
  SuperAdmin: "Super Admin",
};

const personText = (name, model) =>
  name
    ? MODEL_ROLE[model]
      ? `${name} (${MODEL_ROLE[model]})`
      : name
    : MODEL_ROLE[model] || "";

// Remarks the system writes by itself only repeat the status.
const AUTO_REMARK = /^(approved|rejected)( by [\w .'-]+)?\.?$/i;
const DEFAULT_FORWARD_NOTE = /^forwarded to reporting manager\.?$/i;
const usefulNote = (note, skip) =>
  note &&
  !AUTO_REMARK.test(String(note).trim()) &&
  !(skip && skip.test(String(note).trim()))
    ? note
    : "";

/** "Pending with Rahul Sharma" / "Approved by Priya Verma" / null */
export const getFixStatusLabel = (r) => {
  if (!r) return null;
  const hist = r.history || [];
  const last = hist[hist.length - 1];
  if (r.status === "APPROVED" && last?.by_name)
    return `Approved by ${last.by_name}`;
  if (r.status === "REJECTED" && last?.by_name)
    return `Rejected by ${last.by_name}`;
  if (r.status === "PENDING") {
    const to = r.current_handler_name || last?.to_name;
    if (!to) return null;
    if (last?.action === "FORWARDED") return `Forwarded to ${to}`;
    if (last?.action === "AUTO_FORWARDED") return `Auto-forwarded to ${to}`;
    return `Pending with ${to}`;
  }
  return null;
};

export const buildFixSteps = (r) => {
  const steps = (r.history || []).map((h) => {
    const who = personText(h.by_name, h.by_model);
    const to = personText(h.to_name, h.to_model);
    switch (h.action) {
      case "SUBMITTED":
        return {
          title: "Fix request submitted",
          sub: [
            (r.requester_name || h.by_name) &&
              `By ${r.requester_name || h.by_name}`,
            to && `Sent to ${to}`,
            h.comment && `Reason: ${h.comment}`,
          ]
            .filter(Boolean)
            .join(" · "),
          color: "#8B3A8A",
          at: h.at,
        };
      case "FORWARDED":
        return {
          title: to ? `Forwarded to ${to}` : "Forwarded",
          sub: [who && `By ${who}`, usefulNote(h.comment, DEFAULT_FORWARD_NOTE)]
            .filter(Boolean)
            .join(" · "),
          color: "#3B82F6",
          at: h.at,
        };
      case "AUTO_FORWARDED":
        return {
          title: to ? `Auto-forwarded to ${to}` : "Auto-forwarded",
          sub: h.comment || "No action within the allowed time",
          color: "#0EA5E9",
          auto: true,
          at: h.at,
        };
      case "APPROVED":
        return {
          title: who ? `Approved by ${who}` : "Approved",
          sub: usefulNote(h.comment),
          color: "#22C55E",
          at: h.at,
        };
      case "REJECTED":
        return {
          title: who ? `Rejected by ${who}` : "Rejected",
          sub: h.comment || "",
          color: "#EF4444",
          at: h.at,
        };
      default:
        return { title: h.action, sub: "", color: "#9B8BAE", at: h.at };
    }
  });

  if (r.status === "PENDING") {
    const to = personText(r.current_handler_name, r.currentHandlerModel);
    steps.push({
      title: to ? `Awaiting decision from ${to}` : "Awaiting decision",
      sub:
        r.currentHandlerModel === "SuperAdmin"
          ? "Final approval level"
          : r.auto_forward_at
            ? `If no action, auto-forwards on ${fmtDateTime(r.auto_forward_at)}`
            : "",
      color: "#F59E0B",
      pending: true,
      at: null,
    });
  }
  return steps;
};

function FixTimeline({ request }) {
  const steps = buildFixSteps(request);
  return (
    <div className="flex flex-col">
      {steps.map((step, i) => {
        const last = i === steps.length - 1;
        return (
          <div key={i} className="flex gap-3 relative">
            <div className="flex flex-col items-center w-4">
              <div
                className="w-3 h-3 rounded-full mt-1 shrink-0 z-10"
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
            <div className={cn("flex-1 min-w-0", last ? "" : "pb-3.5")}>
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
                  {fmtDateTime(step.at)}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const statusDot = (s = "") =>
  s === "APPROVED" ? "#22C55E" : s === "REJECTED" ? "#EF4444" : "#F59E0B";

/** Name label ("Pending with Rahul Sharma") + "View Details" button. */
export function FixRequestTracker({
  request,
  label = "View Details",
  showLabel = true,
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null);
  const panelRef = useRef(null);

  // Keep the popup inside the visible screen: open on the side with more room.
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
    if (!open) return undefined;
    const onDown = (e) => {
      if (
        panelRef.current?.contains(e.target) ||
        btnRef.current?.contains(e.target)
      )
        return;
      setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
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

  if (!request || !(request.history || []).length) return null;
  const headline = getFixStatusLabel(request);
  const hist = request.history;
  const lastAt = hist[hist.length - 1]?.at;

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
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: statusDot(request.status) }}
                />
                <span className="text-[13px] font-bold text-[#1C1028] break-words">
                  {headline ||
                    (STATUS_STYLE[request.status]?.label ?? request.status)}
                </span>
              </div>
              {lastAt && (
                <div className="text-[11px] text-[#A794BC] mt-0.5 pl-4">
                  Updated {fmtDateTime(lastAt)}
                </div>
              )}
            </div>
            <FixTimeline request={request} />
          </div>,
          document.body,
        )}
    </>
  );
}

// ─── Page helpers (used by the 4 timesheet pages) ────────────────────────────

/** Red count on the "Fix Requests" tab = requests waiting for me. */
export function FixRequestTabBadge({ active = false }) {
  const { data } = usePendingFixRequests();
  const count = data?.requests?.length || 0;
  if (!count) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center min-w-[17px] h-[17px] px-1 rounded-full text-[9px] font-black",
        active ? "bg-[#730042] text-white" : "bg-red-500 text-white",
      )}
    >
      {count}
    </span>
  );
}

/**
 * Opens a tab from the URL, e.g. /manager-timesheet?tab=fixes (that is the link
 * inside the fix-request notification). "fixes" and "fix-requests" are treated
 * as the same tab because the pages name it differently.
 */
export function useTabFromUrl(setTab, validIds) {
  const { search } = useLocation();
  useEffect(() => {
    const raw = new URLSearchParams(search).get("tab");
    if (!raw) return;
    const isFix = raw === "fixes" || raw === "fix-requests";
    const wanted = isFix
      ? validIds.find((id) => id === "fixes" || id === "fix-requests")
      : validIds.includes(raw)
        ? raw
        : null;
    if (wanted) setTab(wanted);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);
}

// ─── EMPLOYEE: request a fix ─────────────────────────────────────────────────

export function RequestFixModal({ log, onClose }) {
  const create = useCreateFixRequest();
  const [minutes, setMinutes] = useState("");
  const [reason, setReason] = useState("");

  // reset the form every time a different log is opened
  useEffect(() => {
    if (log) {
      setMinutes(String(log.duration_minutes ?? ""));
      setReason("");
    }
  }, [log?._id]);

  if (!log) return null;

  const mins = Number(minutes);
  const validMinutes = Number.isInteger(mins) && mins >= 1 && mins <= 1440;
  const changed = mins !== log.duration_minutes;
  const canSubmit =
    validMinutes && changed && reason.trim().length > 0 && !create.isPending;

  const submit = () => {
    create.mutate(
      { timeLogId: log._id, requestedMinutes: mins, reason: reason.trim() },
      {
        onSuccess: () => {
          toast.success("Fix request sent to your manager");
          onClose();
        },
        onError: (err) =>
          toast.error(err?.message || "Could not send the request"),
      },
    );
  };

  return (
    <Modal open={!!log} onClose={onClose} title="Request a timesheet fix">
      <div className="flex flex-col gap-3.5">
        <div className="bg-gray-50 rounded-xl px-3 py-2.5 text-[12px] text-gray-500 min-w-0">
          <span className="font-semibold text-gray-700">
            {log.job?.title || "—"}
          </span>
          {" · "}
          {fmtDate(log.log_date)}
          {" · currently "}
          <span className="font-semibold text-gray-700">
            {fmtDuration(log.duration_minutes)}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">
            Correct duration (minutes)
          </label>
          <input
            type="number"
            min="1"
            max="1440"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            className="bg-white border border-gray-300 rounded-md px-3 py-2 text-[13px] text-gray-900 outline-none w-full focus:border-[#730042] focus:ring-1 focus:ring-[#730042]"
          />
          <span className="text-[11px] text-gray-400">
            {validMinutes
              ? `= ${fmtDuration(mins)}`
              : "Enter a whole number between 1 and 1440"}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">
            Reason
          </label>
          <textarea
            rows={3}
            maxLength={500}
            placeholder="Why does this entry need to be corrected?"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="bg-white border border-gray-300 rounded-md px-3 py-2 text-[13px] text-gray-900 outline-none w-full resize-none focus:border-[#730042] focus:ring-1 focus:ring-[#730042] placeholder:text-gray-400"
          />
        </div>

        <div className="text-[11px] text-gray-400 leading-relaxed">
          Your manager will review this. If it isn’t approved or forwarded
          within {AUTO_FORWARD_DAYS} days, it is automatically forwarded to the
          next approver.
        </div>

        <div className="flex gap-2 justify-end pt-1 flex-wrap">
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn onClick={submit} disabled={!canSubmit}>
            {create.isPending ? "Sending…" : "Send Request"}
          </Btn>
        </div>
      </div>
    </Modal>
  );
}

// ─── EMPLOYEE: my requests ───────────────────────────────────────────────────

export function MyFixRequests() {
  const { data, isLoading } = useMyFixRequests();
  const requests = data?.requests || [];

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <div>
        <div className="font-bold text-[16px] sm:text-[17px] text-gray-900">
          My Fix Requests
        </div>
        <div className="text-[12px] text-gray-400 mt-0.5">
          Corrections you asked for on submitted or approved time logs
        </div>
      </div>

      {isLoading ? (
        <div className="bg-white border border-gray-200 rounded-lg py-10 text-center text-[13px] text-gray-400">
          Loading…
        </div>
      ) : requests.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-lg py-12 text-center px-4">
          <div className="font-semibold text-gray-700">No fix requests yet</div>
          <div className="text-[12px] text-gray-400 mt-1">
            Hover a submitted or approved entry on the My Work tab and click
            “Fix”.
          </div>
        </div>
      ) : (
        requests.map((r) => (
          <div
            key={r._id}
            className="bg-white border border-gray-200 rounded-lg p-4 sm:p-5 min-w-0"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-bold text-[14px] text-gray-900 break-words">
                  {r.time_log?.job?.title || "Time log"} · {fmtDate(r.log_date)}
                </div>
                <div className="text-[13px] mt-1">
                  <span className="text-gray-500">
                    {fmtDuration(r.original_minutes)}
                  </span>
                  <span className="text-gray-400"> → </span>
                  <span className="font-bold text-[#730042]">
                    {fmtDuration(r.requested_minutes)}
                  </span>
                </div>
                <div className="text-[12px] text-gray-500 mt-1 break-words">
                  Reason: {r.reason}
                </div>
              </div>
              <div className="flex flex-col items-start sm:items-end gap-1.5 shrink-0">
                <StatusPill status={r.status} />
                {r.status === "PENDING" && (
                  <>
                    <span className="text-[11px] text-gray-500">
                      With:{" "}
                      {r.current_handler_name ||
                        r.currentHandlerModel ||
                        "approver"}
                    </span>
                    <AutoForwardBadge request={r} />
                  </>
                )}
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2 flex-wrap">
              <FixRequestTracker request={r} />
            </div>
          </div>
        ))
      )}
    </div>
  );
}

// ─── APPROVER: inbox ─────────────────────────────────────────────────────────

export function FixRequestsInbox({ canForward = true }) {
  const { data, isLoading } = usePendingFixRequests();
  const approve = useApproveFixRequest();
  const reject = useRejectFixRequest();
  const forward = useForwardFixRequest();

  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  const requests = data?.requests || [];
  const onError = (err) => toast.error(err?.message || "Something went wrong");

  const doApprove = (r) => {
    if (
      !window.confirm(
        `Approve changing this entry from ${fmtDuration(r.original_minutes)} to ${fmtDuration(
          r.requested_minutes,
        )}? The employee's timesheet will be updated.`,
      )
    )
      return;
    approve.mutate(
      { requestId: r._id, remarks: "Approved" },
      {
        onSuccess: () => toast.success("Fix approved and timesheet updated"),
        onError,
      },
    );
  };

  const doForward = (r) => {
    forward.mutate(
      { requestId: r._id, comment: "Forwarded to reporting manager" },
      {
        onSuccess: () => toast.success("Forwarded to the next approver"),
        onError,
      },
    );
  };

  const doReject = () => {
    if (!rejectTarget || !rejectReason.trim()) return;
    reject.mutate(
      { requestId: rejectTarget._id, comment: rejectReason.trim() },
      {
        onSuccess: () => {
          toast.success("Fix request rejected");
          setRejectTarget(null);
          setRejectReason("");
        },
        onError,
      },
    );
  };

  const busy = approve.isPending || reject.isPending || forward.isPending;

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <div>
        <div className="font-bold text-[16px] sm:text-[17px] text-gray-900">
          Fix Requests
        </div>
        <div className="text-[12px] text-gray-400 mt-0.5">
          {requests.length} request{requests.length !== 1 ? "s" : ""} waiting
          for you. Requests not actioned in {AUTO_FORWARD_DAYS} days are
          auto-forwarded.
        </div>
      </div>

      {isLoading ? (
        <div className="bg-white border border-gray-200 rounded-lg py-10 text-center text-[13px] text-gray-400">
          Loading…
        </div>
      ) : requests.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-lg py-12 text-center px-4">
          <div className="text-3xl mb-2">✓</div>
          <div className="font-semibold text-gray-700">
            All clear — no fix requests pending
          </div>
        </div>
      ) : (
        requests.map((r) => (
          <div
            key={r._id}
            className="bg-white border border-gray-200 rounded-lg p-4 sm:p-5 min-w-0"
          >
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
              <div className="flex gap-3 sm:gap-3.5 min-w-0">
                <div className="w-10 h-10 bg-[#730042]/[0.08] rounded-xl flex items-center justify-center text-[14px] font-extrabold text-[#730042] shrink-0">
                  {r.requester?.f_name?.[0] || "?"}
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-[15px] text-gray-900 break-words">
                    {personName(r.requester)}
                  </div>
                  <div className="text-[11px] text-gray-400 break-all">
                    {r.requester?.work_email}
                  </div>
                  <div className="text-[12px] text-gray-600 mt-2">
                    {r.time_log?.job?.title || "Time log"} ·{" "}
                    {fmtDate(r.log_date)}
                  </div>
                  <div className="text-[13px] mt-0.5">
                    <span className="text-gray-500">
                      {fmtDuration(r.original_minutes)}
                    </span>
                    <span className="text-gray-400"> → </span>
                    <span className="font-bold text-[#730042]">
                      {fmtDuration(r.requested_minutes)}
                    </span>
                  </div>
                  <div className="text-[12px] text-gray-500 mt-1 break-words">
                    Reason: {r.reason}
                  </div>
                  <div className="flex gap-2 mt-2 flex-wrap items-center">
                    <AutoForwardBadge request={r} />
                    {r.escalation_level > 0 && (
                      <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 rounded-md px-2 py-1">
                        Escalated · level {r.escalation_level}
                      </span>
                    )}
                    {r.current_handler_name && (
                      <span className="text-[11px] text-gray-400">
                        With: {r.current_handler_name}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex items-center gap-2 flex-wrap">
                    <FixRequestTracker request={r} />
                  </div>
                </div>
              </div>

              <div className="flex gap-2 flex-wrap shrink-0">
                <Btn
                  size="sm"
                  variant="success"
                  disabled={busy}
                  onClick={() => doApprove(r)}
                >
                  Approve
                </Btn>
                {canForward && r.currentHandlerModel !== "SuperAdmin" && (
                  <Btn
                    size="sm"
                    variant="amber"
                    disabled={busy}
                    onClick={() => doForward(r)}
                  >
                    Forward
                  </Btn>
                )}
                <Btn
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  onClick={() => {
                    setRejectTarget(r);
                    setRejectReason("");
                  }}
                >
                  Reject
                </Btn>
              </div>
            </div>
          </div>
        ))
      )}

      <Modal
        open={!!rejectTarget}
        onClose={() => setRejectTarget(null)}
        title="Reject fix request"
      >
        <div className="flex flex-col gap-3.5">
          <div className="text-[12px] text-gray-500">
            {personName(rejectTarget?.requester)} ·{" "}
            {fmtDate(rejectTarget?.log_date)} ·{" "}
            {fmtDuration(rejectTarget?.original_minutes)} →{" "}
            {fmtDuration(rejectTarget?.requested_minutes)}
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">
              Reason (sent to the employee)
            </label>
            <textarea
              rows={3}
              maxLength={500}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Why is this being rejected?"
              className="bg-white border border-gray-300 rounded-md px-3 py-2 text-[13px] text-gray-900 outline-none w-full resize-none focus:border-[#730042] focus:ring-1 focus:ring-[#730042] placeholder:text-gray-400"
            />
          </div>
          <div className="flex gap-2 justify-end flex-wrap">
            <Btn variant="ghost" onClick={() => setRejectTarget(null)}>
              Cancel
            </Btn>
            <Btn
              variant="danger"
              onClick={doReject}
              disabled={!rejectReason.trim() || reject.isPending}
            >
              {reject.isPending ? "Rejecting…" : "Reject Request"}
            </Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
}
