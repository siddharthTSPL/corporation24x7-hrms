import React, { useState, useEffect, useCallback } from "react";
import { OffDayTag, OffDayNotice, isOffDay } from "./OffDayTag";
import {
  TimesheetTrackerDropdown,
  getTimesheetRemark,
} from "./TimesheetTracker";
import toast from "react-hot-toast";
import {
  useMyAssignedJobs,
  useJobsCreatedByMe,
  useCreateJob,
  useUpdateJob,
  useAssignableTargets,
  useUpdateJobStatus,
  useMyWeekLog,
  useLogTime,
  useMyDayStatus,
  useUpdateTimeLog,
  useDeleteTimeLog,
  useActiveTimer,
  useStartTimer,
  usePauseTimer,
  useResumeTimer,
  useStopTimer,
  useDiscardTimer,
  useHeartbeatTimer,
  useMyTimesheets,
  useSubmitTimesheet,
  useRecallTimesheet,
  usePendingApprovals,
  useApproveTimesheet,
  useRejectTimesheet,
  useForwardTimesheet,
  useTeamWorkloadHeatmap,
  useOverrunRiskJobs,
  useIdleJobs,
  useMyProductivitySummary,
  useJobById,
  useTimesheetDetailedReport,
  useMyProjects,
  useOrgAllJobs,
} from "../../auth/server-state/timesheet/timesheet.hook";
import {
  FixRequestsInbox,
  FixRequestTabBadge,
  useTabFromUrl,
} from "./FixRequest.jsx";
import {
  downloadReportCSV,
  TIMESHEET_REPORT_CSV_COLUMNS,
  buildReportTotalsRow,
} from "../utils/csvExport";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const todayISTKey = (d = new Date()) =>
  new Date(new Date(d).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

const getMonday = (d = new Date()) => {
  const dt = new Date(`${todayISTKey(d)}T00:00:00.000Z`);
  const day = dt.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return dt.toISOString().slice(0, 10);
};

const fmtDate = (d) =>
  new Date(d).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const fmtShort = (d) =>
  new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const fmtDuration = (mins) => {
  if (!mins && mins !== 0) return "—";
  const h = Math.floor(mins / 60),
    m = Math.round(mins % 60);
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
};
const fmtSeconds = (s) => {
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    sec = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
};

const nonNegative = (v) => {
  if (v === "") return "";
  const n = Number(v);
  if (Number.isNaN(n)) return v;
  return n < 0 ? "0" : v;
};

const DAY_KEYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const CONTAINER = "max-w-3xl lg:max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 min-w-0";

const STATUS_META = {
  draft: {
    label: "Draft",
    color: "text-gray-500",
    bg: "bg-gray-100",
    dot: "bg-gray-400",
  },
  pending_manager: {
    label: "Pending Manager",
    color: "text-amber-600",
    bg: "bg-amber-50",
    dot: "bg-amber-500",
  },
  pending_reporting_manager: {
    label: "Pending Review",
    color: "text-amber-600",
    bg: "bg-amber-50",
    dot: "bg-amber-500",
  },
  pending_coadmin: {
    label: "Pending Co-Admin",
    color: "text-purple-600",
    bg: "bg-purple-50",
    dot: "bg-purple-500",
  },
  pending_admin: {
    label: "Pending Admin",
    color: "text-blue-600",
    bg: "bg-blue-50",
    dot: "bg-blue-500",
  },
  pending_superadmin: {
    label: "Pending SA",
    color: "text-purple-600",
    bg: "bg-purple-50",
    dot: "bg-purple-500",
  },
  approved: {
    label: "Approved",
    color: "text-emerald-600",
    bg: "bg-emerald-50",
    dot: "bg-emerald-500",
  },
  rejected: {
    label: "Rejected",
    color: "text-red-600",
    bg: "bg-red-50",
    dot: "bg-red-500",
  },
};

const JOB_STATUS_META = {
  not_started: {
    label: "Not Started",
    color: "text-gray-500",
    bg: "bg-gray-100",
  },
  in_progress: {
    label: "In Progress",
    color: "text-blue-600",
    bg: "bg-blue-50",
  },
  on_hold: { label: "On Hold", color: "text-amber-600", bg: "bg-amber-50" },
  completed: {
    label: "Completed",
    color: "text-emerald-600",
    bg: "bg-emerald-50",
  },
  cancelled: { label: "Cancelled", color: "text-red-600", bg: "bg-red-50" },
};

const PRIORITY_META = {
  low: { label: "Low", color: "text-gray-500", bg: "bg-gray-100" },
  medium: { label: "Medium", color: "text-amber-600", bg: "bg-amber-50" },
  high: { label: "High", color: "text-red-600", bg: "bg-red-50" },
  urgent: { label: "Urgent", color: "text-[#730042]", bg: "bg-[#730042]/10" },
};

const TABS = [
  { id: "work", label: "My Work" },
  { id: "team", label: "Team Jobs" },
  { id: "approvals", label: "Approvals" },
  { id: "fixes", label: "Fix Requests" },
  { id: "insights", label: "Insights" },
  { id: "sheets", label: "Timesheets" },
  { id: "report", label: "Time Sheet Report" },
];

function cn(...a) {
  return a.filter(Boolean).join(" ");
}

const CURRENCY_SYMBOLS = { INR: "₹", USD: "$", EUR: "€" };
function fmtRate(rate, currency) {
  const symbol = CURRENCY_SYMBOLS[currency] || `${currency || ""} `;
  return `${symbol}${rate}/hr`;
}

function StatusBadge({ status }) {
  const m = STATUS_META[status] || STATUS_META.draft;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-bold whitespace-nowrap",
        m.color,
        m.bg,
      )}
    >
      <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", m.dot)} />
      {m.label}
    </span>
  );
}

function Chip({ children, color = "gray", size = "sm" }) {
  const map = {
    gray: "text-gray-600 bg-gray-100",
    amber: "text-amber-700 bg-amber-50",
    red: "text-red-700 bg-red-50",
    green: "text-emerald-700 bg-emerald-50",
    blue: "text-blue-700 bg-blue-50",
    brand: "text-[#730042] bg-[#730042]/[0.08]",
    purple: "text-purple-700 bg-purple-50",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md font-bold whitespace-nowrap",
        size === "xs" ? "text-[10px] px-1.5 py-0.5" : "text-[11px] px-2 py-1",
        map[color] || map.gray,
      )}
    >
      {children}
    </span>
  );
}

function Btn({
  children,
  variant = "primary",
  onClick,
  disabled,
  type = "button",
  size = "md",
  className = "",
}) {
  const base = cn(
    "inline-flex items-center justify-center gap-1.5 rounded-md font-semibold transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed",
    size === "sm"
      ? "text-[12px] px-3 py-1.5 min-h-[34px]"
      : "text-[13px] px-4 py-2 min-h-[40px]",
  );
  const v = {
    primary: "bg-[#730042] text-white hover:bg-[#5c0034]",
    ghost: "bg-white text-gray-700 border border-gray-300 hover:bg-gray-50",
    danger: "bg-white text-red-600 border border-red-300 hover:bg-red-50",
    success:
      "bg-white text-emerald-600 border border-emerald-300 hover:bg-emerald-50",
    amber: "bg-white text-amber-600 border border-amber-300 hover:bg-amber-50",
  };
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(base, v[variant], className)}
    >
      {children}
    </button>
  );
}

function Input({ label, error, className = "", ...props }) {
  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      {label && (
        <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">
          {label}
        </label>
      )}
      <input
        {...props}
        className={cn(
          "bg-white border border-gray-300 rounded-md px-3 py-2 text-[13px] text-gray-900 outline-none w-full min-w-0",
          "focus:border-[#730042] focus:ring-1 focus:ring-[#730042] transition-colors placeholder:text-gray-400",
          error && "border-red-400",
          className,
        )}
      />
      {error && <span className="text-[11px] text-red-500">{error}</span>}
    </div>
  );
}

function Sel({ label, children, className = "", ...props }) {
  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      {label && (
        <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">
          {label}
        </label>
      )}
      <select
        {...props}
        className={cn(
          "bg-white border border-gray-300 rounded-md px-3 py-2 text-[13px] text-gray-900 outline-none w-full min-w-0 focus:border-[#730042] focus:ring-1 focus:ring-[#730042] transition-colors appearance-none cursor-pointer",
          className,
        )}
      >
        {children}
      </select>
    </div>
  );
}

function Modal({ open, onClose, title, children, width = "max-w-[500px]" }) {
  useEffect(() => {
    if (open) document.body.style.overflow = "hidden";
    else document.body.style.overflow = "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-gray-900/45 p-0 sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={cn(
          "bg-white rounded-t-xl sm:rounded-xl w-full shadow-xl flex flex-col max-h-[92vh] sm:max-h-[90vh] min-w-0",
          width,
        )}
      >
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 sm:py-4 border-b border-gray-200 shrink-0">
          <span className="font-bold text-[14px] sm:text-[15px] text-gray-900 truncate min-w-0">
            {title}
          </span>
          <button
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors text-lg shrink-0"
          >
            ×
          </button>
        </div>
        <div className="p-4 sm:p-5 overflow-y-auto overflow-x-hidden min-w-0">
          {children}
        </div>
      </div>
    </div>
  );
}

function JobDetailModal({ jobId, open, onClose }) {
  const { data, isLoading } = useJobById(jobId);
  const job = data?.job;
  if (!open) return null;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Job Details"
      width="max-w-[560px]"
    >
      {isLoading ? (
        <div className="py-8 text-center text-gray-400 text-[13px]">
          Loading…
        </div>
      ) : !job ? (
        <div className="py-8 text-center text-gray-400 text-[13px]">
          Job not found
        </div>
      ) : (
        <div className="flex flex-col gap-4 min-w-0">
          <div className="min-w-0">
            <div className="font-bold text-[16px] sm:text-[17px] text-gray-900 mb-1 break-words">
              {job.title}
            </div>
            {job.description && (
              <div className="text-[13px] text-gray-500 leading-relaxed break-words">
                {job.description}
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[
              {
                label: "Status",
                node: (
                  <Chip
                    color={
                      job.status === "in_progress"
                        ? "blue"
                        : job.status === "completed"
                          ? "green"
                          : job.status === "on_hold"
                            ? "amber"
                            : job.status === "cancelled"
                              ? "red"
                              : "gray"
                    }
                  >
                    {JOB_STATUS_META[job.status]?.label || job.status}
                  </Chip>
                ),
              },
              {
                label: "Priority",
                node: (
                  <Chip
                    color={
                      job.priority === "urgent"
                        ? "brand"
                        : job.priority === "high"
                          ? "red"
                          : job.priority === "medium"
                            ? "amber"
                            : "gray"
                    }
                  >
                    {PRIORITY_META[job.priority]?.label || job.priority}
                  </Chip>
                ),
              },
              {
                label: "Logged",
                node: (
                  <div className="text-[15px] font-bold text-[#730042]">
                    {job.logged_hours_cache?.toFixed(1) || 0}h
                  </div>
                ),
              },
              {
                label: "Estimated",
                node: (
                  <div className="text-[15px] font-bold text-gray-900">
                    {job.estimated_hours || 0}h
                  </div>
                ),
              },
            ].map((r, i) => (
              <div key={i} className="bg-gray-50 rounded-xl p-3 min-w-0">
                <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1">
                  {r.label}
                </div>
                {r.node}
              </div>
            ))}
          </div>
          {job.estimated_hours > 0 && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] text-gray-400">Progress</span>
                <span
                  className={cn(
                    "text-[11px] font-bold",
                    job.overrun_flagged ? "text-red-600" : "text-gray-600",
                  )}
                >
                  {Math.round(
                    (job.logged_hours_cache / job.estimated_hours) * 100,
                  )}
                  %
                </span>
              </div>
              <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                <div
                  className={cn(
                    "h-full rounded-full",
                    job.overrun_flagged ? "bg-red-500" : "bg-[#730042]",
                  )}
                  style={{
                    width: `${Math.min(100, (job.logged_hours_cache / job.estimated_hours) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}
          {job.due_date && (
            <div className="text-[12px] text-gray-500">
              Due:{" "}
              <span className="font-semibold text-gray-700">
                {fmtDate(job.due_date)}
              </span>
            </div>
          )}
          {job.work_items?.length > 0 && (
            <div>
              <div className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-2">
                Work Items
              </div>
              <div className="flex flex-col gap-1.5">
                {job.work_items.map((wi, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-2 text-[13px] min-w-0"
                  >
                    <span
                      className={cn(
                        "w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 text-[10px]",
                        wi.is_completed
                          ? "bg-emerald-500 border-emerald-500 text-white"
                          : "border-gray-300",
                      )}
                    >
                      {wi.is_completed && "✓"}
                    </span>
                    <span
                      className={cn(
                        "break-words min-w-0",
                        wi.is_completed
                          ? "line-through text-gray-400"
                          : "text-gray-700",
                      )}
                    >
                      {wi.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {job.billable && (
            <div className="flex items-center gap-2 text-[12px] flex-wrap">
              <Chip color="green">Billable</Chip>
              {job.hourly_rate > 0 && (
                <span className="text-gray-500">
                  {fmtRate(job.hourly_rate, job.currency)}
                </span>
              )}
            </div>
          )}
          {job.overrun_flagged && (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 text-[12px] text-red-600">
              <span>⚠</span>
              <span className="font-semibold">Exceeded estimated hours</span>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function TimerBlock({ assignedJobs, onTimerLog }) {
  const { data: timerData, refetch } = useActiveTimer({
    refetchInterval: 10000,
  });
  const timer = timerData?.timer;
  const { data: dayStatus } = useMyDayStatus();
  const startTimer = useStartTimer();
  const pauseTimer = usePauseTimer();
  const resumeTimer = useResumeTimer();
  const stopTimer = useStopTimer();
  const discardTimer = useDiscardTimer();
  const heartbeat = useHeartbeatTimer();
  const [elapsed, setElapsed] = useState(0);
  const [startModal, setStartModal] = useState(false);
  const [stopModal, setStopModal] = useState(false);
  const [startForm, setStartForm] = useState({ job: "", note: "" });
  const [stopNote, setStopNote] = useState("");

  useEffect(() => {
    if (!timer || timer.status !== "running") {
      setElapsed(timer?.accumulated_seconds || 0);
      return;
    }
    const tick = () =>
      setElapsed(
        (timer.accumulated_seconds || 0) +
          Math.max(
            0,
            Math.floor((Date.now() - new Date(timer.last_heartbeat_at)) / 1000),
          ),
      );
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [timer]);

  useEffect(() => {
    if (!timer || timer.status !== "running") return;
    const id = setInterval(() => heartbeat.mutate(), 60000);
    return () => clearInterval(id);
  }, [timer?.status]);

  const isRunning = timer?.status === "running";
  const isPaused = timer?.status === "paused";
  const displaySecs = isRunning ? elapsed : timer?.accumulated_seconds || 0;
  const activeJobs = (assignedJobs || []).filter(
    (j) => !["completed", "cancelled"].includes(j.status),
  );

  return (
    <>
      <div
        className={cn(
          "rounded-lg overflow-hidden border transition-colors min-w-0",
          isRunning
            ? "border-[#730042] bg-[#730042]"
            : isPaused
              ? "border-amber-200 bg-amber-50"
              : "border-gray-200 bg-white",
        )}
      >
        <div className="px-3 sm:px-4 py-3 flex items-center gap-2.5 min-w-0">
          {isRunning && (
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white/60" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-white" />
            </span>
          )}
          <span
            className={cn(
              "text-[11px] font-bold uppercase tracking-wide shrink-0",
              isRunning
                ? "text-white/80"
                : isPaused
                  ? "text-amber-600"
                  : "text-gray-400",
            )}
          >
            {isRunning
              ? "Timer Running"
              : isPaused
                ? "Timer Paused"
                : "No Active Timer"}
          </span>
          {timer?.job?.title && (
            <span
              className={cn(
                "ml-auto text-[11px] truncate min-w-0",
                isRunning ? "text-white/60" : "text-gray-400",
              )}
            >
              {timer.job.title}
            </span>
          )}
        </div>
        <div className="px-3 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 min-w-0">
          <div
            className={cn(
              "font-mono text-[26px] xs:text-3xl sm:text-4xl font-extrabold tracking-widest tabular-nums select-none",
              isRunning
                ? "text-white"
                : isPaused
                  ? "text-amber-600"
                  : "text-gray-200",
            )}
          >
            {fmtSeconds(displaySecs)}
          </div>
          <div className="flex gap-2 shrink-0 flex-wrap justify-start sm:justify-end">
            {!timer ? (
              dayStatus?.isOff ? (
                <OffDayTag info={dayStatus} />
              ) : (
                <Btn onClick={() => setStartModal(true)}>▶ Start</Btn>
              )
            ) : (
              <>
                {isRunning && (
                  <Btn
                    variant="ghost"
                    onClick={() =>
                      pauseTimer.mutate({}, { onSuccess: refetch })
                    }
                    className="bg-white/20 text-white border-white/30 hover:bg-white/30"
                  >
                    ⏸
                  </Btn>
                )}
                {isPaused && (
                  <Btn
                    variant="ghost"
                    onClick={() =>
                      resumeTimer.mutate({}, { onSuccess: refetch })
                    }
                  >
                    ▶
                  </Btn>
                )}
                <Btn
                  variant="ghost"
                  onClick={() => setStopModal(true)}
                  className={
                    isRunning
                      ? "bg-white/20 text-white border-white/30 hover:bg-white/30"
                      : ""
                  }
                >
                  ■ Log
                </Btn>
                <Btn
                  variant="ghost"
                  onClick={() =>
                    discardTimer.mutate({}, { onSuccess: refetch })
                  }
                  className={
                    isRunning
                      ? "bg-white/10 text-white/70 border-white/20 hover:bg-white/20"
                      : "text-red-500 border-red-200 hover:bg-red-50"
                  }
                >
                  Discard
                </Btn>
              </>
            )}
          </div>
        </div>
      </div>
      <Modal
        open={startModal}
        onClose={() => setStartModal(false)}
        title="Start Timer"
      >
        <div className="flex flex-col gap-3.5">
          <Sel
            label="Job"
            value={startForm.job}
            onChange={(e) =>
              setStartForm((p) => ({ ...p, job: e.target.value }))
            }
          >
            <option value="">Select a job…</option>
            {activeJobs.map((j) => (
              <option key={j._id} value={j._id}>
                {j.title}
              </option>
            ))}
          </Sel>
          <Input
            label="Note (optional)"
            placeholder="What are you working on?"
            value={startForm.note}
            onChange={(e) =>
              setStartForm((p) => ({ ...p, note: e.target.value }))
            }
          />
          <div className="flex gap-2 justify-end flex-wrap">
            <Btn variant="ghost" onClick={() => setStartModal(false)}>
              Cancel
            </Btn>
            <Btn
              onClick={() =>
                startTimer.mutate(
                  { job: startForm.job, note: startForm.note },
                  {
                    onSuccess: () => {
                      setStartModal(false);
                      setStartForm({ job: "", note: "" });
                      refetch();
                    },
                  },
                )
              }
              disabled={!startForm.job || startTimer.isPending}
            >
              {startTimer.isPending ? "Starting…" : "▶ Start"}
            </Btn>
          </div>
        </div>
      </Modal>
      <Modal
        open={stopModal}
        onClose={() => setStopModal(false)}
        title="Log Time"
      >
        <div className="flex flex-col gap-3.5">
          <div className="bg-[#730042]/[0.07] border border-[#730042]/20 rounded-xl px-4 py-3 flex items-center justify-between flex-wrap gap-2">
            <span className="text-[12px] text-[#730042] font-semibold">
              Elapsed
            </span>
            <span className="font-mono font-extrabold text-xl text-[#730042]">
              {fmtSeconds(displaySecs)}
            </span>
          </div>
          <Input
            label="Note (optional)"
            placeholder="Brief summary…"
            value={stopNote}
            onChange={(e) => setStopNote(e.target.value)}
          />
          <div className="flex gap-2 justify-end flex-wrap">
            <Btn variant="ghost" onClick={() => setStopModal(false)}>
              Cancel
            </Btn>
            <Btn
              variant="success"
              onClick={() =>
                stopTimer.mutate(
                  { note: stopNote },
                  {
                    onSuccess: () => {
                      setStopModal(false);
                      setStopNote("");
                      refetch();
                      onTimerLog?.();
                    },
                  },
                )
              }
              disabled={stopTimer.isPending}
            >
              {stopTimer.isPending ? "Logging…" : "■ Log Time"}
            </Btn>
          </div>
        </div>
      </Modal>
    </>
  );
}

function WeekGrid({ weekStart, weekDays, onAddLog, onEditLog, onDeleteLog }) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    return d;
  });
  const todayISO = todayISTKey();
  return (
    <div className="bg-white border border-gray-200 rounded-lg overflow-hidden min-w-0">
      {/* Mobile: stacked day list, no horizontal scroll */}
      <div className="flex flex-col divide-y divide-gray-100 sm:hidden">
        {days.map((d, i) => {
          const iso = d.toISOString().slice(0, 10);
          const isToday = iso === todayISO;
          const mins = weekDays[iso]?.totalMinutes || 0;
          const logs = weekDays[iso]?.logs || [];
          return (
            <div
              key={iso}
              className={cn("p-3.5 min-w-0", isToday && "bg-[#730042]/[0.04]")}
            >
              <div className="flex items-center justify-between gap-2 mb-2.5 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={cn(
                      "text-[11px] font-bold uppercase tracking-wide shrink-0",
                      isToday ? "text-[#730042]" : "text-gray-400",
                    )}
                  >
                    {DAY_KEYS[i]}
                  </span>
                  <span
                    className={cn(
                      "text-[15px] font-extrabold shrink-0",
                      isToday ? "text-[#730042]" : "text-gray-800",
                    )}
                  >
                    {d.getDate()}
                  </span>
                </div>
                {mins > 0 && (
                  <span className="text-[10px] font-bold text-[#730042] bg-[#730042]/[0.08] rounded-md px-1.5 py-0.5 shrink-0">
                    {fmtDuration(mins)}
                  </span>
                )}
              </div>
              <div className="flex flex-col gap-1.5 min-w-0">
                {logs.map((log) => (
                  <div
                    key={log._id}
                    className={cn(
                      "border rounded-lg px-2.5 py-2 flex items-center justify-between gap-2 min-w-0",
                      log.billable
                        ? "bg-emerald-50 border-emerald-200 border-l-[3px] border-l-emerald-500"
                        : "bg-[#730042]/[0.05] border-[#730042]/15 border-l-[3px] border-l-[#730042]",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-semibold text-gray-900 truncate">
                        {log.job?.title || "—"}
                      </div>
                      <div
                        className={cn(
                          "text-[11px] font-bold mt-0.5",
                          log.billable ? "text-emerald-600" : "text-[#730042]",
                        )}
                      >
                        {fmtDuration(log.duration_minutes)}
                      </div>
                    </div>
                    {log.status === "draft" && (
                      <div className="flex gap-1 shrink-0">
                        <button
                          onClick={() => onEditLog?.(log)}
                          className="w-6 h-6 flex items-center justify-center rounded-md text-gray-400 hover:text-blue-600 hover:bg-blue-50 text-[11px]"
                        >
                          ✎
                        </button>
                        <button
                          onClick={() => onDeleteLog?.(log._id)}
                          className="w-6 h-6 flex items-center justify-center rounded-md text-gray-400 hover:text-red-500 hover:bg-red-50 text-[12px]"
                        >
                          ×
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {isOffDay(weekDays[iso]) ? (
                  <OffDayTag info={weekDays[iso]} />
                ) : (
                  iso <= todayISO && (
                    <button
                      onClick={() => onAddLog(iso)}
                      className="w-full border border-dashed border-gray-200 rounded-lg py-2 text-[11px] font-semibold text-gray-400 hover:border-[#730042]/40 hover:text-[#730042]/70 transition-colors"
                    >
                      + Add entry
                    </button>
                  )
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop/tablet: 7-column grid, fits container width */}
      <div className="hidden sm:block min-w-0">
        <div className="grid grid-cols-7 border-b border-gray-100">
          {days.map((d, i) => {
            const iso = d.toISOString().slice(0, 10);
            const isToday = iso === todayISO;
            const mins = weekDays[iso]?.totalMinutes || 0;
            return (
              <div
                key={iso}
                className={cn(
                  "px-1 sm:px-2 pt-3 pb-2 text-center min-w-0",
                  i < 6 && "border-r border-gray-100",
                  isToday && "bg-[#730042]/[0.05]",
                )}
              >
                <div className="text-[9px] sm:text-[10px] font-bold text-gray-400 uppercase tracking-wide">
                  {DAY_KEYS[i]}
                </div>
                <div
                  className={cn(
                    "text-base sm:text-lg font-extrabold mt-0.5",
                    isToday ? "text-[#730042]" : "text-gray-800",
                  )}
                >
                  {d.getDate()}
                </div>
                {mins > 0 ? (
                  <div className="mt-1 text-[9px] sm:text-[10px] font-bold text-[#730042] bg-[#730042]/[0.08] rounded px-1 py-0.5 truncate">
                    {fmtDuration(mins)}
                  </div>
                ) : (
                  <div className="mt-1 h-[18px]" />
                )}
              </div>
            );
          })}
        </div>
        <div className="grid grid-cols-7 min-h-[100px]">
          {days.map((d, i) => {
            const iso = d.toISOString().slice(0, 10);
            const logs = weekDays[iso]?.logs || [];
            const isToday = iso === todayISO;
            return (
              <div
                key={iso}
                className={cn(
                  "px-1 sm:px-1.5 py-2 flex flex-col gap-1 min-w-0",
                  i < 6 && "border-r border-gray-100",
                  isToday && "bg-[#730042]/[0.02]",
                )}
              >
                {logs.map((log) => (
                  <div
                    key={log._id}
                    className={cn(
                      "border rounded-lg px-1.5 sm:px-2 py-1.5 cursor-default group min-w-0",
                      log.billable
                        ? "bg-emerald-50 border-emerald-200 border-l-[3px] border-l-emerald-500"
                        : "bg-[#730042]/[0.05] border-[#730042]/15 border-l-[3px] border-l-[#730042]",
                    )}
                    title={`${log.job?.title || "—"} · ${fmtDuration(log.duration_minutes)}`}
                  >
                    <div className="text-[10px] sm:text-[11px] font-semibold text-gray-900 truncate leading-tight">
                      {log.job?.title || "—"}
                    </div>
                    <div className="flex items-center justify-between mt-0.5 gap-1 min-w-0">
                      <span
                        className={cn(
                          "text-[9px] sm:text-[10px] font-bold truncate",
                          log.billable ? "text-emerald-600" : "text-[#730042]",
                        )}
                      >
                        {fmtDuration(log.duration_minutes)}
                      </span>
                      {log.status === "draft" && (
                        <div className="hidden group-hover:flex gap-0.5 shrink-0">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditLog?.(log);
                            }}
                            className="text-[9px] sm:text-[10px] text-gray-400 hover:text-blue-600 px-0.5"
                          >
                            ✎
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteLog?.(log._id);
                            }}
                            className="text-[9px] sm:text-[10px] text-gray-400 hover:text-red-500 px-0.5"
                          >
                            ×
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {isOffDay(weekDays[iso]) ? (
                  <OffDayTag info={weekDays[iso]} />
                ) : (
                  iso <= todayISO && (
                    <button
                      onClick={() => onAddLog(iso)}
                      className="mt-auto w-full border border-dashed border-gray-200 rounded-lg py-1 text-[10px] sm:text-[11px] text-gray-300 hover:border-[#730042]/40 hover:text-[#730042]/60 transition-colors"
                    >
                      + Add
                    </button>
                  )
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function WorkloadHeatmap({ weekStart, heatmap }) {
  const dayKeys = Array.from({ length: 7 }, (_, d) => {
    const dt = new Date(weekStart);
    dt.setDate(dt.getDate() + d);
    return dt.toISOString().slice(0, 10);
  });
  if (heatmap.length === 0) {
    return (
      <div className="text-center text-gray-400 text-[13px] py-4">
        No team data for this week
      </div>
    );
  }
  return (
    <>
      {/* Mobile: one card per person, days in a small grid */}
      <div className="flex flex-col gap-2.5 lg:hidden">
        {heatmap.map((row, i) => {
          const label = row.name
            ? row.name.slice(0, 2).toUpperCase()
            : String(row.person).slice(-2).toUpperCase();
          const meta = [row.empid, row.department, row.designation]
            .filter(Boolean)
            .join(" • ");
          return (
            <div
              key={i}
              className="border border-gray-100 rounded-xl p-2.5 min-w-0"
            >
              <div className="flex items-center gap-2 mb-2 min-w-0">
                <div className="w-7 h-7 bg-[#730042]/[0.08] rounded-full flex items-center justify-center text-[10px] font-extrabold text-[#730042] shrink-0">
                  {label}
                </div>
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-gray-900 truncate">
                    {row.name || row.person}
                  </div>
                  {meta && (
                    <div className="text-[10px] text-gray-400 truncate">
                      {meta}
                    </div>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-7 gap-1">
                {dayKeys.map((dk, di) => {
                  const pct = row.days[dk]?.loadPercent || 0;
                  const bg =
                    pct === 0
                      ? "bg-gray-50"
                      : pct < 60
                        ? "bg-emerald-100"
                        : pct < 90
                          ? "bg-amber-100"
                          : "bg-red-100";
                  const col =
                    pct === 0
                      ? "text-gray-400"
                      : pct < 60
                        ? "text-emerald-600"
                        : pct < 90
                          ? "text-amber-600"
                          : "text-red-600";
                  return (
                    <div
                      key={dk}
                      className="flex flex-col items-center gap-0.5 min-w-0"
                    >
                      <span className="text-[8px] text-gray-400 font-bold">
                        {DAY_KEYS[di][0]}
                      </span>
                      <div
                        className={cn(
                          "w-full aspect-square rounded flex items-center justify-center text-[8px] font-bold",
                          bg,
                          col,
                        )}
                      >
                        {pct > 0 ? pct : "—"}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop: full-width row grid */}
      <div className="hidden lg:block min-w-0">
        <div className="flex items-center gap-2 mb-2 pl-[7.5rem]">
          {DAY_KEYS.map((d) => (
            <div
              key={d}
              className="flex-1 text-center text-[10px] text-gray-400 font-bold"
            >
              {d}
            </div>
          ))}
        </div>
        {heatmap.map((row, i) => {
          const label = row.name
            ? row.name.slice(0, 2).toUpperCase()
            : String(row.person).slice(-2).toUpperCase();
          const meta = [row.empid, row.department, row.designation]
            .filter(Boolean)
            .join(" • ");
          return (
            <div key={i} className="flex items-center gap-2 mb-1.5">
              <div className="w-8 h-8 bg-[#730042]/[0.08] rounded-full flex items-center justify-center text-[11px] font-extrabold text-[#730042] shrink-0">
                {label}
              </div>
              <div className="w-[7.5rem] min-w-0 shrink-0 pr-2">
                <div className="text-[11px] font-semibold text-gray-800 truncate">
                  {row.name || row.person}
                </div>
                {meta && (
                  <div className="text-[9px] text-gray-400 truncate">
                    {meta}
                  </div>
                )}
              </div>
              {dayKeys.map((dk) => {
                const pct = row.days[dk]?.loadPercent || 0;
                const bg =
                  pct === 0
                    ? "bg-gray-50"
                    : pct < 60
                      ? "bg-emerald-100"
                      : pct < 90
                        ? "bg-amber-100"
                        : "bg-red-100";
                const col =
                  pct === 0
                    ? "text-gray-300"
                    : pct < 60
                      ? "text-emerald-600"
                      : pct < 90
                        ? "text-amber-600"
                        : "text-red-600";
                return (
                  <div
                    key={dk}
                    className={cn(
                      "flex-1 h-8 rounded-lg flex items-center justify-center text-[10px] font-bold",
                      bg,
                      col,
                    )}
                  >
                    {pct > 0 ? `${pct}%` : "—"}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </>
  );
}

function StatCard({ label, value, sub, valueColor = "text-[#730042]" }) {
  const barColor = valueColor.replace("text-", "bg-");
  return (
    <div className="relative overflow-hidden bg-white border border-gray-200 rounded-lg pl-4 pr-3 sm:pr-4 py-3.5 sm:py-4 min-w-0">
      <span className={cn("absolute top-0 left-0 h-full w-[3px]", barColor)} />
      <div className="text-[9px] sm:text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 truncate">
        {label}
      </div>
      <div
        className={cn(
          "text-lg sm:text-2xl font-bold tracking-tight leading-none truncate",
          valueColor,
        )}
      >
        {value}
      </div>
      {sub && (
        <div className="text-[10px] sm:text-[11px] text-gray-400 mt-1.5 truncate">
          {sub}
        </div>
      )}
    </div>
  );
}

export default function ManagerTimesheet() {
  const [tab, setTab] = useState("work");
  useTabFromUrl(
    setTab,
    TABS.map((t) => t.id),
  );
  const [weekStart, setWeekStart] = useState(getMonday());
  const [logModal, setLogModal] = useState(false);
  const [logForm, setLogForm] = useState({
    job: "",
    log_date: "",
    duration_minutes: "",
    note: "",
  });
  const [editLog, setEditLog] = useState(null);
  const [editForm, setEditForm] = useState({
    duration_minutes: "",
    note: "",
    reason: "",
  });
  const [jobModal, setJobModal] = useState(false);
  const [jobForm, setJobForm] = useState({
    title: "",
    description: "",
    assigned_to: "",
    priority: "medium",
    estimated_hours: "",
    max_hours_per_day: "",
    billable: false,
    hourly_rate: "",
    due_date: "",
  });
  const [rejectModal, setRejectModal] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [jobDetailOpen, setJobDetailOpen] = useState(false);
  const [editJobModal, setEditJobModal] = useState(false);
  const [editJobForm, setEditJobForm] = useState({
    id: "",
    title: "",
    description: "",
    priority: "medium",
    estimated_hours: "",
    max_hours_per_day: "",
    billable: false,
    hourly_rate: "",
    due_date: "",
  });

  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);

  const { data: assignedData } = useMyAssignedJobs();
  const assignedJobs = assignedData?.jobs || [];
  const { data: createdData, refetch: refetchCreated } = useJobsCreatedByMe();
  const createdJobs = createdData?.jobs || [];
  const { data: targetsData } = useAssignableTargets();
  const targets = targetsData?.targets || [];
  const { data: weekData, refetch: refetchWeek } = useMyWeekLog(weekStart);
  const weekDays = weekData?.days || {};
  const totalWeekMins = weekData?.totalMinutes || 0;
  const { data: tsData, refetch: refetchTS } = useMyTimesheets();
  const timesheets = tsData?.timesheets || [];
  const { data: approvalsData, refetch: refetchApprovals } =
    usePendingApprovals();
  const approvals = approvalsData?.timesheets || [];
  const { data: heatmapData } = useTeamWorkloadHeatmap(weekStart);
  const heatmap = heatmapData?.heatmap || [];
  const { data: overrunData } = useOverrunRiskJobs();
  const overrunJobs = overrunData?.jobs || [];
  const { data: idleData } = useIdleJobs(7);
  const idleJobs = idleData?.jobs || [];
  const { data: prodData } = useMyProductivitySummary(weekStart);

  // ─── Time Sheet Report (detailed + weekend, filterable) ─────────────────
  const [reportWeek, setReportWeek] = useState(weekStart);
  const [reportView, setReportView] = useState("detailed");
  const [reportDepartment, setReportDepartment] = useState("");
  const [reportDesignation, setReportDesignation] = useState("");
  const [reportProject, setReportProject] = useState("");
  const [reportJob, setReportJob] = useState("");
  const [reportStatus, setReportStatus] = useState("");
  const [reportBillable, setReportBillable] = useState("");

  const reportParams = {
    week_start: reportWeek,
    ...(reportDepartment ? { department: reportDepartment } : {}),
    ...(reportDesignation ? { designation: reportDesignation } : {}),
    ...(reportProject ? { project_id: reportProject } : {}),
    ...(reportJob ? { job_id: reportJob } : {}),
    ...(reportStatus ? { status: reportStatus } : {}),
    ...(reportBillable ? { billable: reportBillable } : {}),
  };
  const { data: reportData, isFetching: reportLoading } =
    useTimesheetDetailedReport(reportParams);
  const allReportRows = reportData?.rows ?? [];
  const weekendReportRows = allReportRows.filter(
    (r) => r.day_type === "week_off" || r.day_type === "holiday",
  );
  const reportRows =
    reportView === "weekend" ? weekendReportRows : allReportRows;

  const { data: reportProjectsData } = useMyProjects();
  const reportProjectOptions = reportProjectsData?.projects ?? [];
  const { data: reportJobsData } = useOrgAllJobs(
    reportProject ? { project: reportProject } : {},
  );
  const reportJobOptions = reportJobsData?.jobs ?? [];

  const exportReportCSV = () => {
    downloadReportCSV(
      reportRows.length
        ? [...reportRows, buildReportTotalsRow(reportRows)]
        : reportRows,
      TIMESHEET_REPORT_CSV_COLUMNS,
      `${reportView === "weekend" ? "weekend" : "detailed"}-timesheet-${reportWeek}.csv`,
    );
  };

  const logTime = useLogTime();
  const { data: logDayStatus } = useMyDayStatus(logForm.log_date || undefined);
  const updateTimeLog = useUpdateTimeLog();
  const deleteTimeLog = useDeleteTimeLog();
  const createJob = useCreateJob();
  const updateJob = useUpdateJob();
  const updateJobStatus = useUpdateJobStatus();
  const submitTS = useSubmitTimesheet();
  const recallTS = useRecallTimesheet();
  const approveTS = useApproveTimesheet();
  const rejectTS = useRejectTimesheet();
  const forwardTS = useForwardTimesheet();

  const shiftWeek = useCallback(
    (dir) => {
      const d = new Date(weekStart);
      d.setDate(d.getDate() + dir * 7);
      setWeekStart(d.toISOString().slice(0, 10));
    },
    [weekStart],
  );

  // Time Sheet Report: move the selected week back (-1) or forward (+1)
  const shiftReportWeek = (dir) => {
    const d = new Date(reportWeek || getMonday());
    d.setUTCDate(d.getUTCDate() + dir * 7);
    setReportWeek(d.toISOString().slice(0, 10));
  };

  const handleLogTime = () => {
    if (!logForm.job || !logForm.duration_minutes) return;
    logTime.mutate(
      {
        job: logForm.job,
        log_date: logForm.log_date,
        duration_minutes: Number(logForm.duration_minutes),
        note: logForm.note,
      },
      {
        onSuccess: (res) => {
          setLogModal(false);
          setLogForm({ job: "", log_date: "", duration_minutes: "", note: "" });
          refetchWeek();
          if (res?.warning) toast(res.warning, { icon: "⏱️", duration: 6000 });
        },
      },
    );
  };

  const handleUpdateLog = () => {
    if (!editLog) return;
    updateTimeLog.mutate(
      {
        id: editLog._id,
        data: {
          duration_minutes: Number(editForm.duration_minutes),
          note: editForm.note,
          reason: editForm.reason,
        },
      },
      {
        onSuccess: (res) => {
          setEditLog(null);
          refetchWeek();
          if (res?.warning) toast(res.warning, { icon: "⏱️", duration: 6000 });
        },
      },
    );
  };

  const handleDeleteLog = (id) => {
    if (!window.confirm("Delete this time log?")) return;
    deleteTimeLog.mutate(id, { onSuccess: refetchWeek });
  };

  const handleCreateJob = () => {
    if (!jobForm.title || !jobForm.assigned_to) return;
    const target = targets.find((t) => t.id === jobForm.assigned_to);
    createJob.mutate(
      {
        title: jobForm.title,
        description: jobForm.description,
        assigned_to: jobForm.assigned_to,
        assigned_to_model: target?.model || "User",
        priority: jobForm.priority,
        estimated_hours: Number(jobForm.estimated_hours) || 0,
        max_hours_per_day:
          jobForm.max_hours_per_day === ""
            ? null
            : Number(jobForm.max_hours_per_day),
        billable: jobForm.billable,
        hourly_rate: Number(jobForm.hourly_rate) || 0,
        due_date: jobForm.due_date || null,
      },
      {
        onSuccess: () => {
          setJobModal(false);
          setJobForm({
            title: "",
            description: "",
            assigned_to: "",
            priority: "medium",
            estimated_hours: "",
            max_hours_per_day: "",
            billable: false,
            hourly_rate: "",
            due_date: "",
          });
          refetchCreated();
        },
      },
    );
  };

  const openEditJob = (job) => {
    setEditJobForm({
      id: job._id,
      title: job.title || "",
      description: job.description || "",
      priority: job.priority || "medium",
      estimated_hours: job.estimated_hours || "",
      max_hours_per_day: job.max_hours_per_day || "",
      billable: !!job.billable,
      hourly_rate: job.hourly_rate || "",
      due_date: job.due_date ? job.due_date.slice(0, 10) : "",
    });
    setEditJobModal(true);
  };

  const handleUpdateJob = () => {
    if (!editJobForm.title) return;
    updateJob.mutate(
      {
        id: editJobForm.id,
        data: {
          title: editJobForm.title,
          description: editJobForm.description,
          priority: editJobForm.priority,
          estimated_hours: Number(editJobForm.estimated_hours) || 0,
          max_hours_per_day:
            editJobForm.max_hours_per_day === ""
              ? null
              : Number(editJobForm.max_hours_per_day),
          billable: editJobForm.billable,
          hourly_rate: Number(editJobForm.hourly_rate) || 0,
          due_date: editJobForm.due_date || null,
        },
      },
      {
        onSuccess: () => {
          setEditJobModal(false);
          refetchCreated();
        },
      },
    );
  };

  const currentWeekSheet = timesheets.find((ts) => {
    const ws = new Date(ts.week_start),
      wss = new Date(weekStart);
    return (
      ws.getFullYear() === wss.getFullYear() &&
      ws.getMonth() === wss.getMonth() &&
      ws.getDate() === wss.getDate()
    );
  });
  const canSubmit =
    !currentWeekSheet ||
    ["draft", "rejected"].includes(currentWeekSheet?.status);
  const canRecall =
    currentWeekSheet &&
    [
      "pending_manager",
      "pending_reporting_manager",
      "pending_coadmin",
      "pending_admin",
      "pending_superadmin",
    ].includes(currentWeekSheet?.status);

  return (
    <div className="min-h-screen w-full max-w-full bg-gray-50 font-['Inter',system-ui,sans-serif] overflow-x-hidden">
      <header className="bg-white border-b border-gray-200 sticky top-0 z-30 min-w-0 max-w-full overflow-hidden">
        <div className={CONTAINER}>
          <div className="flex items-center h-14 sm:h-16 gap-2 sm:gap-3 min-w-0">
            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              <div className="w-7 h-7 rounded-md bg-[#730042] flex items-center justify-center">
                <span className="text-white text-[11px] font-black">T</span>
              </div>
              <span className="font-bold text-[14px] text-gray-900 hidden sm:block tracking-tight">
                TorchX
              </span>
              <span className="hidden md:inline text-[11px] font-bold text-[#730042] bg-[#730042]/[0.08] px-2 py-0.5 rounded-md">
                Manager
              </span>
            </div>
            <nav className="flex items-center gap-4 flex-1 overflow-x-auto no-scrollbar min-w-0 max-w-full h-14">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "relative flex items-center gap-1.5 h-full px-0.5 border-b-2 text-[12px] sm:text-[13px] font-medium transition-colors whitespace-nowrap shrink-0",
                    tab === t.id
                      ? "text-[#730042] font-bold border-[#730042]"
                      : "text-gray-500 border-transparent hover:text-gray-800",
                  )}
                >
                  <span className="text-[11px]">{t.icon}</span>
                  <span className="hidden sm:inline">{t.label}</span>
                  {t.id === "approvals" && approvals.length > 0 && (
                    <span className="absolute top-1.5 -right-2.5 w-4 h-4 bg-red-500 text-white rounded-full text-[9px] font-black flex items-center justify-center">
                      {approvals.length}
                    </span>
                  )}
                  {t.id === "fixes" && (
                    <FixRequestTabBadge active={tab === t.id} />
                  )}
                </button>
              ))}
            </nav>
            <div className="flex gap-1.5 sm:gap-2 shrink-0">
              <Btn
                size="sm"
                variant="ghost"
                onClick={() => setJobModal(true)}
                className="hidden md:inline-flex"
              >
                + Job
              </Btn>
              <Btn
                size="sm"
                onClick={() => {
                  setLogForm({
                    job: "",
                    log_date: todayISTKey(),
                    duration_minutes: "",
                    note: "",
                  });
                  setLogModal(true);
                }}
              >
                <span className="hidden sm:inline">+ Log</span>
                <span className="sm:hidden">+</span>
              </Btn>
            </div>
          </div>
        </div>
      </header>

      <main className={cn(CONTAINER, "py-4 sm:py-5 lg:py-6")}>
        {tab === "work" && (
          <div className="flex flex-col gap-4 min-w-0">
            <div className="flex items-center gap-2">
              <button
                onClick={() => shiftWeek(-1)}
                className="bg-white border border-gray-300 rounded-md px-2.5 py-1.5 text-gray-500 hover:text-gray-900 hover:bg-gray-50 text-[14px] shrink-0 transition-colors"
              >
                ‹
              </button>
              <span className="text-[13px] font-semibold text-gray-700 flex-1 text-center sm:text-left min-w-0 truncate">
                {fmtShort(weekStart)} – {fmtShort(weekEnd)}
              </span>
              <button
                onClick={() => shiftWeek(1)}
                className="bg-white border border-gray-300 rounded-md px-2.5 py-1.5 text-gray-500 hover:text-gray-900 hover:bg-gray-50 text-[14px] shrink-0 transition-colors"
              >
                ›
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-4">
              <StatCard
                label="This Week"
                value={fmtDuration(totalWeekMins)}
                sub={`${prodData?.capacityPercent || Math.round((totalWeekMins / 2400) * 100)}% capacity`}
              />
              <StatCard
                label="Billable"
                value={fmtDuration(prodData?.billableMinutes || 0)}
                valueColor="text-emerald-600"
              />
              <StatCard
                label="Team Jobs"
                value={createdJobs.length}
                valueColor="text-blue-600"
              />
              <StatCard
                label="Pending Approvals"
                value={approvals.length}
                valueColor={
                  approvals.length > 0 ? "text-red-500" : "text-gray-400"
                }
              />
            </div>
            <TimerBlock assignedJobs={assignedJobs} onTimerLog={refetchWeek} />
            <WeekGrid
              weekStart={weekStart}
              weekDays={weekDays}
              onAddLog={(date) => {
                setLogForm({
                  job: "",
                  log_date: date,
                  duration_minutes: "",
                  note: "",
                });
                setLogModal(true);
              }}
              onEditLog={(log) => {
                setEditLog(log);
                setEditForm({
                  duration_minutes: String(log.duration_minutes),
                  note: log.note || "",
                  reason: "",
                });
              }}
              onDeleteLog={handleDeleteLog}
            />
            {prodData?.byJob?.length > 0 && (
              <div className="bg-white border border-gray-200 rounded-lg p-4 min-w-0">
                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-3">
                  Time by Job
                </div>
                <div className="flex flex-col gap-2">
                  {prodData.byJob.map((b, i) => (
                    <div
                      key={i}
                      className="flex items-center gap-2 sm:gap-3 min-w-0"
                    >
                      <div className="text-[13px] text-gray-700 flex-1 min-w-0 truncate">
                        {b.title}
                      </div>
                      <div className="text-[12px] font-semibold text-[#730042] shrink-0">
                        {fmtDuration(b.minutes)}
                      </div>
                      <div className="w-14 sm:w-20 h-1.5 bg-gray-100 rounded-full shrink-0">
                        <div
                          className="h-full bg-[#730042] rounded-full"
                          style={{
                            width: `${totalWeekMins > 0 ? Math.round((b.minutes / totalWeekMins) * 100) : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="bg-white border border-gray-200 rounded-lg p-4 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-gray-900">
                    Week of {fmtShort(weekStart)} – {fmtShort(weekEnd)}
                  </div>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    {currentWeekSheet ? (
                      <>
                        <StatusBadge status={currentWeekSheet.status} />
                        <TimesheetTrackerDropdown
                          timesheet={currentWeekSheet}
                          showLabel={false}
                        />
                      </>
                    ) : (
                      <span className="text-[12px] text-gray-400">
                        Not submitted
                      </span>
                    )}
                    {getTimesheetRemark(currentWeekSheet) && (
                      <span className="text-[12px] text-gray-500 italic break-words">
                        "{getTimesheetRemark(currentWeekSheet)}"
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex gap-2 shrink-0 flex-wrap">
                  {canRecall && (
                    <Btn
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        recallTS.mutate(
                          { timesheetId: currentWeekSheet._id },
                          {
                            onSuccess: () => {
                              refetchTS();
                              refetchWeek();
                            },
                          },
                        )
                      }
                      disabled={recallTS.isPending}
                    >
                      Recall
                    </Btn>
                  )}
                  {canSubmit && (
                    <Btn
                      size="sm"
                      onClick={() =>
                        submitTS.mutate(
                          { week_start: weekStart },
                          {
                            onSuccess: () => {
                              refetchTS();
                              refetchWeek();
                            },
                          },
                        )
                      }
                      disabled={submitTS.isPending || totalWeekMins === 0}
                    >
                      {submitTS.isPending ? "Submitting…" : "Submit Week"}
                    </Btn>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "team" && (
          <div className="flex flex-col gap-3 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-bold text-[16px] sm:text-[17px] text-gray-900">
                  Team Jobs
                </div>
                <div className="text-[12px] text-gray-400 mt-0.5">
                  {createdJobs.length} jobs assigned by you
                </div>
              </div>
              <Btn
                size="sm"
                onClick={() => setJobModal(true)}
                className="shrink-0"
              >
                + Create Job
              </Btn>
            </div>
            {createdJobs.length === 0 ? (
              <div className="bg-white border border-gray-200 rounded-lg py-12 text-center px-4">
                <div className="text-3xl mb-2">⬡</div>
                <div className="font-semibold text-gray-700 mb-3">
                  No jobs created yet
                </div>
                <Btn size="sm" onClick={() => setJobModal(true)}>
                  + Create Job
                </Btn>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {createdJobs.map((j) => {
                  const pct =
                    j.estimated_hours > 0
                      ? Math.round(
                          (j.logged_hours_cache / j.estimated_hours) * 100,
                        )
                      : 0;
                  return (
                    <div
                      key={j._id}
                      className="bg-white border border-gray-200 rounded-lg p-4 hover:border-[#730042]/40 transition-colors min-w-0"
                    >
                      <div className="flex flex-col gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-1.5">
                            <button
                              className="font-semibold text-[14px] text-gray-900 hover:text-[#730042] transition-colors text-left break-words"
                              onClick={() => {
                                setSelectedJobId(j._id);
                                setJobDetailOpen(true);
                              }}
                            >
                              {j.title}
                            </button>
                            {j.overrun_flagged && (
                              <Chip color="red" size="xs">
                                Overrun ⚠
                              </Chip>
                            )}
                          </div>
                          {j.assigned_to_name && (
                            <div className="text-[11px] text-gray-400 mb-1.5 truncate">
                              Assigned to{" "}
                              <span className="font-semibold text-gray-700">
                                {j.assigned_to_name}
                              </span>
                              {j.assigned_to_model && (
                                <span className="text-[#730042]">
                                  {" "}
                                  ·{" "}
                                  {j.assigned_to_model === "User"
                                    ? "Employee"
                                    : j.assigned_to_model}
                                </span>
                              )}
                            </div>
                          )}
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Chip
                              size="xs"
                              color={
                                j.status === "in_progress"
                                  ? "blue"
                                  : j.status === "completed"
                                    ? "green"
                                    : j.status === "on_hold"
                                      ? "amber"
                                      : j.status === "cancelled"
                                        ? "red"
                                        : "gray"
                              }
                            >
                              {JOB_STATUS_META[j.status]?.label || j.status}
                            </Chip>
                            <Chip
                              size="xs"
                              color={
                                j.priority === "urgent"
                                  ? "brand"
                                  : j.priority === "high"
                                    ? "red"
                                    : j.priority === "medium"
                                      ? "amber"
                                      : "gray"
                              }
                            >
                              {j.priority}
                            </Chip>
                            {j.billable && (
                              <Chip size="xs" color="green">
                                Billable
                              </Chip>
                            )}
                            {j.estimated_hours > 0 && (
                              <Chip size="xs" color="blue">
                                {j.logged_hours_cache?.toFixed(1)}h /{" "}
                                {j.estimated_hours}h
                              </Chip>
                            )}
                            {j.due_date && (
                              <span className="text-[11px] text-gray-400">
                                Due {fmtDate(j.due_date)}
                              </span>
                            )}
                          </div>
                          {j.estimated_hours > 0 && (
                            <div className="mt-2">
                              <div className="h-1 bg-gray-100 rounded-full overflow-hidden">
                                <div
                                  className={cn(
                                    "h-full rounded-full",
                                    j.overrun_flagged
                                      ? "bg-red-500"
                                      : "bg-[#730042]",
                                  )}
                                  style={{ width: `${Math.min(100, pct)}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            onClick={() => openEditJob(j)}
                            className="text-[11px] font-semibold rounded-lg px-3 py-1.5 bg-blue-50 text-blue-600 border border-blue-200 hover:bg-blue-100 transition-colors"
                          >
                            Edit
                          </button>
                          <Sel
                            value={j.status}
                            onChange={(e) =>
                              updateJobStatus.mutate(
                                { id: j._id, status: e.target.value },
                                { onSuccess: refetchCreated },
                              )
                            }
                            className="text-[11px] py-1 px-2 w-full sm:w-auto sm:min-w-[100px]"
                          >
                            {[
                              "not_started",
                              "in_progress",
                              "on_hold",
                              "completed",
                              "cancelled",
                            ].map((s) => (
                              <option key={s} value={s}>
                                {s.replace(/_/g, " ")}
                              </option>
                            ))}
                          </Sel>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-6">
              <div className="font-bold text-[16px] sm:text-[17px] text-gray-900 mb-0.5">
                My Jobs
              </div>
              <div className="text-[12px] text-gray-400 mb-3">
                {assignedJobs.length} job{assignedJobs.length !== 1 ? "s" : ""}{" "}
                assigned to you
              </div>
              {assignedJobs.length === 0 ? (
                <div className="bg-white border border-gray-200 rounded-lg py-12 text-center px-4">
                  <div className="text-3xl mb-2">📭</div>
                  <div className="font-semibold text-gray-700">
                    No jobs assigned to you
                  </div>
                  <div className="text-[12px] text-gray-400 mt-1">
                    Jobs assigned to you will show up here
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {assignedJobs.map((j) => {
                    const pct =
                      j.estimated_hours > 0
                        ? Math.round(
                            (j.logged_hours_cache / j.estimated_hours) * 100,
                          )
                        : 0;
                    return (
                      <div
                        key={j._id}
                        className="bg-white border border-gray-200 rounded-lg p-4 hover:border-[#730042]/40 transition-colors min-w-0"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-1.5">
                            <span className="font-semibold text-[14px] text-gray-900 break-words">
                              {j.title}
                            </span>
                            {j.overrun_flagged && (
                              <Chip color="red" size="xs">
                                Overrun ⚠
                              </Chip>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Chip
                              size="xs"
                              color={
                                j.status === "in_progress"
                                  ? "blue"
                                  : j.status === "completed"
                                    ? "green"
                                    : j.status === "on_hold"
                                      ? "amber"
                                      : j.status === "cancelled"
                                        ? "red"
                                        : "gray"
                              }
                            >
                              {JOB_STATUS_META[j.status]?.label || j.status}
                            </Chip>
                            <Chip
                              size="xs"
                              color={
                                j.priority === "urgent"
                                  ? "brand"
                                  : j.priority === "high"
                                    ? "red"
                                    : j.priority === "medium"
                                      ? "amber"
                                      : "gray"
                              }
                            >
                              {j.priority}
                            </Chip>
                            {j.estimated_hours > 0 && (
                              <Chip size="xs" color="blue">
                                {j.logged_hours_cache?.toFixed(1)}h /{" "}
                                {j.estimated_hours}h
                              </Chip>
                            )}
                            {j.due_date && (
                              <span className="text-[11px] text-gray-400">
                                Due {fmtDate(j.due_date)}
                              </span>
                            )}
                          </div>
                          {j.estimated_hours > 0 && (
                            <div className="mt-2">
                              <div className="h-1 bg-gray-100 rounded-full overflow-hidden">
                                <div
                                  className={cn(
                                    "h-full rounded-full",
                                    j.overrun_flagged
                                      ? "bg-red-500"
                                      : "bg-[#730042]",
                                  )}
                                  style={{ width: `${Math.min(100, pct)}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "approvals" && (
          <div className="flex flex-col gap-3 min-w-0">
            <div>
              <div className="font-bold text-[16px] sm:text-[17px] text-gray-900">
                Pending Approvals
              </div>
              <div className="text-[12px] text-gray-400 mt-0.5">
                {approvals.length} timesheet{approvals.length !== 1 ? "s" : ""}{" "}
                in your queue
              </div>
            </div>
            {approvals.length === 0 ? (
              <div className="bg-white border border-gray-200 rounded-lg py-12 text-center px-4">
                <div className="text-3xl mb-2">✓</div>
                <div className="font-semibold text-gray-700">
                  All clear — no pending approvals
                </div>
              </div>
            ) : (
              approvals.map((ts) => (
                <div
                  key={ts._id}
                  className="bg-white border border-gray-200 rounded-lg p-4 sm:p-5 min-w-0"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="flex gap-3 sm:gap-3.5 min-w-0">
                      <div className="w-10 h-10 bg-[#730042]/[0.08] rounded-xl flex items-center justify-center text-[14px] font-extrabold text-[#730042] shrink-0">
                        {ts.owner?.f_name?.[0] || "?"}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-[15px] text-gray-900 break-words">
                          {ts.owner?.f_name} {ts.owner?.l_name}
                        </div>
                        <div className="text-[11px] text-gray-400 mt-0.5 break-all">
                          {ts.owner?.work_email}
                        </div>
                        <div className="text-[11px] text-gray-400">
                          Week: {fmtDate(ts.week_start)} –{" "}
                          {fmtDate(ts.week_end)}
                        </div>
                        <div className="flex gap-2 mt-2 flex-wrap">
                          <Chip color="brand">
                            {fmtDuration(ts.total_minutes)}
                          </Chip>
                          {ts.overtime_minutes > 0 && (
                            <Chip color="amber">
                              {fmtDuration(ts.overtime_minutes)} overtime
                            </Chip>
                          )}
                          {ts.billable_minutes > 0 && (
                            <Chip color="green">
                              {fmtDuration(ts.billable_minutes)} billable
                            </Chip>
                          )}
                          <StatusBadge status={ts.status} />
                          <TimesheetTrackerDropdown
                            timesheet={ts}
                            showLabel={false}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="flex gap-2 flex-wrap shrink-0">
                      <Btn
                        size="sm"
                        variant="success"
                        onClick={() =>
                          approveTS.mutate(
                            { timesheetId: ts._id, remarks: "Approved" },
                            { onSuccess: refetchApprovals },
                          )
                        }
                      >
                        Approve
                      </Btn>
                      <Btn
                        size="sm"
                        variant="amber"
                        onClick={() =>
                          forwardTS.mutate(
                            {
                              timesheetId: ts._id,
                              remarks: "Forwarded to reporting manager",
                            },
                            { onSuccess: refetchApprovals },
                          )
                        }
                      >
                        Forward
                      </Btn>
                      <Btn
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          setRejectModal(ts);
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
          </div>
        )}

        {tab === "fixes" && <FixRequestsInbox />}

        {tab === "insights" && (
          <div className="flex flex-col gap-4 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="font-bold text-[16px] sm:text-[17px] text-gray-900 flex-1 min-w-0">
                Team Insights
              </div>
              <button
                onClick={() => shiftWeek(-1)}
                className="bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-gray-500 hover:text-gray-900 text-[14px] shrink-0"
              >
                ‹
              </button>
              <span className="text-[12px] font-semibold text-gray-700 whitespace-nowrap">
                {fmtShort(weekStart)} – {fmtShort(weekEnd)}
              </span>
              <button
                onClick={() => shiftWeek(1)}
                className="bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-gray-500 hover:text-gray-900 text-[14px] shrink-0"
              >
                ›
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3 lg:gap-4">
              <StatCard
                label="Team Members"
                value={heatmap.length}
                valueColor="text-blue-600"
              />
              <StatCard
                label="Overrun Risk"
                value={overrunJobs.length}
                valueColor={
                  overrunJobs.length > 0 ? "text-red-500" : "text-gray-400"
                }
                sub="≥75% estimate used"
              />
              <StatCard
                label="Idle Jobs"
                value={idleJobs.length}
                valueColor={
                  idleJobs.length > 0 ? "text-amber-600" : "text-gray-400"
                }
                sub="7+ days no activity"
              />
            </div>

            <div className="bg-white border border-gray-200 rounded-lg overflow-hidden min-w-0">
              <div className="px-4 py-3.5 border-b border-gray-100">
                <div className="font-semibold text-[14px] text-gray-900">
                  Workload Heatmap
                </div>
                <div className="text-[11px] text-gray-400 mt-0.5">
                  Daily capacity (8h = 100%)
                </div>
              </div>
              <div className="p-3 sm:p-4 min-w-0">
                <WorkloadHeatmap weekStart={weekStart} heatmap={heatmap} />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden min-w-0">
                <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2">
                  <span className="font-semibold text-[14px] text-red-600">
                    ⚠ Overrun Risk
                  </span>
                  <Chip color="red" size="xs">
                    {overrunJobs.length}
                  </Chip>
                </div>
                {overrunJobs.length === 0 ? (
                  <div className="px-4 py-5 text-[13px] text-gray-400">
                    No jobs at risk
                  </div>
                ) : (
                  overrunJobs.map((j) => (
                    <div
                      key={j._id}
                      className="px-4 py-3 border-b border-gray-100 flex items-center gap-3 last:border-b-0 min-w-0"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px] font-semibold text-gray-900 truncate">
                          {j.title}
                        </div>
                        <div className="text-[11px] text-gray-400">
                          {j.logged_hours_cache}h / {j.estimated_hours}h
                        </div>
                      </div>
                      <span
                        className={cn(
                          "text-[13px] font-extrabold shrink-0",
                          j.riskPercent >= 100
                            ? "text-red-600"
                            : "text-amber-600",
                        )}
                      >
                        {j.riskPercent}%
                      </span>
                    </div>
                  ))
                )}
              </div>
              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden min-w-0">
                <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2">
                  <span className="font-semibold text-[14px] text-gray-700">
                    💤 Idle Jobs
                  </span>
                  <Chip color="gray" size="xs">
                    {idleJobs.length}
                  </Chip>
                </div>
                {idleJobs.length === 0 ? (
                  <div className="px-4 py-5 text-[13px] text-gray-400">
                    No idle jobs
                  </div>
                ) : (
                  idleJobs.map((j) => (
                    <div
                      key={j._id}
                      className="px-4 py-3 border-b border-gray-100 flex items-center gap-3 last:border-b-0 min-w-0"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px] font-semibold text-gray-900 truncate">
                          {j.title}
                        </div>
                        <div className="text-[11px] text-gray-400">
                          Last updated {fmtDate(j.updatedAt)}
                        </div>
                      </div>
                      <Chip
                        size="xs"
                        color={
                          j.status === "in_progress"
                            ? "blue"
                            : j.status === "on_hold"
                              ? "amber"
                              : "gray"
                        }
                      >
                        {JOB_STATUS_META[j.status]?.label || j.status}
                      </Chip>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {tab === "sheets" && (
          <div className="flex flex-col gap-3 min-w-0">
            <div className="font-bold text-[16px] sm:text-[17px] text-gray-900">
              My Timesheets
            </div>
            {timesheets.length === 0 ? (
              <div className="bg-white border border-gray-200 rounded-lg py-12 text-center px-4">
                <div className="text-3xl mb-2">▦</div>
                <div className="font-semibold text-gray-700 mb-3">
                  No timesheets yet
                </div>
                <Btn size="sm" onClick={() => setTab("work")}>
                  Go to My Work
                </Btn>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {timesheets.map((ts) => {
                  const isPending = [
                    "pending_manager",
                    "pending_reporting_manager",
                    "pending_coadmin",
                    "pending_admin",
                    "pending_superadmin",
                  ].includes(ts.status);
                  return (
                    <div
                      key={ts._id}
                      className="bg-white border border-gray-200 rounded-lg p-4 min-w-0"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-1.5">
                            <span className="font-semibold text-[14px] text-gray-900">
                              Week of {fmtDate(ts.week_start)}
                            </span>
                            <StatusBadge status={ts.status} />
                            <TimesheetTrackerDropdown
                              timesheet={ts}
                              showLabel={false}
                            />
                          </div>
                          <div className="flex gap-3 text-[12px] flex-wrap">
                            <span className="font-semibold text-[#730042]">
                              {fmtDuration(ts.total_minutes)}
                            </span>
                            {ts.overtime_minutes > 0 && (
                              <span className="font-semibold text-amber-600">
                                {fmtDuration(ts.overtime_minutes)} overtime
                              </span>
                            )}
                            {ts.billable_minutes > 0 && (
                              <span className="text-emerald-600">
                                {fmtDuration(ts.billable_minutes)} billable
                              </span>
                            )}
                            <span className="text-gray-400">
                              {fmtDate(ts.week_start)} – {fmtDate(ts.week_end)}
                            </span>
                          </div>
                          {getTimesheetRemark(ts) && (
                            <div className="mt-2 text-[12px] text-gray-500 italic bg-gray-50 rounded-lg px-3 py-2 break-words">
                              "{getTimesheetRemark(ts)}"
                            </div>
                          )}
                        </div>
                        {isPending && (
                          <Btn
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              recallTS.mutate(
                                { timesheetId: ts._id },
                                { onSuccess: refetchTS },
                              )
                            }
                            disabled={recallTS.isPending}
                            className="shrink-0"
                          >
                            Recall
                          </Btn>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === "report" && (
          <div className="min-w-0">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between mb-5 gap-3">
              <div className="min-w-0">
                <div className="font-bold text-[16px] sm:text-[17px] text-gray-900">
                  {reportView === "weekend"
                    ? "Weekend Timesheet"
                    : "Time Sheet Report"}
                </div>
                <p className="text-xs text-gray-400 mt-1 mb-0">
                  {reportRows.length} row{reportRows.length === 1 ? "" : "s"} ·
                  your team only
                  {reportLoading && " · refreshing…"}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center bg-gray-100 rounded-lg p-0.5">
                  <button
                    onClick={() => setReportView("detailed")}
                    className={cn(
                      "text-xs font-bold px-3 py-1.5 rounded-md border-none cursor-pointer",
                      reportView === "detailed"
                        ? "bg-white text-[#730042] shadow-sm"
                        : "bg-transparent text-gray-500",
                    )}
                  >
                    Detailed
                  </button>
                  <button
                    onClick={() => setReportView("weekend")}
                    className={cn(
                      "text-xs font-bold px-3 py-1.5 rounded-md border-none cursor-pointer",
                      reportView === "weekend"
                        ? "bg-white text-[#730042] shadow-sm"
                        : "bg-transparent text-gray-500",
                    )}
                  >
                    Weekend
                  </button>
                </div>
                <div className="flex items-center gap-1 bg-white border border-gray-300 rounded-lg px-1 min-h-[38px] shrink-0">
                  <button
                    type="button"
                    onClick={() => shiftReportWeek(-1)}
                    aria-label="Previous week"
                    className="bg-transparent border-none cursor-pointer text-gray-500 hover:text-gray-900 text-[16px] px-2 self-stretch"
                  >
                    ‹
                  </button>
                  <span className="text-[13px] font-medium text-gray-800 whitespace-nowrap">
                    {fmtShort(getMonday(reportWeek))} –{" "}
                    {fmtShort(
                      new Date(getMonday(reportWeek)).getTime() + 6 * 86400000,
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => shiftReportWeek(1)}
                    aria-label="Next week"
                    className="bg-transparent border-none cursor-pointer text-gray-500 hover:text-gray-900 text-[16px] px-2 self-stretch"
                  >
                    ›
                  </button>
                </div>
                <Btn
                  size="sm"
                  variant="ghost"
                  onClick={exportReportCSV}
                  disabled={!reportRows.length}
                >
                  Export CSV
                </Btn>
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl px-4 sm:px-5 py-4 mb-4 shadow-sm">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                <Input
                  label="Department"
                  placeholder="e.g. Engineering"
                  value={reportDepartment}
                  onChange={(e) => setReportDepartment(e.target.value)}
                />
                <Input
                  label="Designation"
                  placeholder="e.g. Software Engineer"
                  value={reportDesignation}
                  onChange={(e) => setReportDesignation(e.target.value)}
                />
                <Sel
                  label="Project"
                  value={reportProject}
                  onChange={(e) => {
                    setReportProject(e.target.value);
                    setReportJob("");
                  }}
                >
                  <option value="">All Projects</option>
                  {reportProjectOptions.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name}
                    </option>
                  ))}
                </Sel>
                <Sel
                  label="Job"
                  value={reportJob}
                  onChange={(e) => setReportJob(e.target.value)}
                >
                  <option value="">All Jobs</option>
                  {reportJobOptions.map((j) => (
                    <option key={j._id} value={j._id}>
                      {j.title}
                    </option>
                  ))}
                </Sel>
                <Sel
                  label="Status"
                  value={reportStatus}
                  onChange={(e) => setReportStatus(e.target.value)}
                >
                  <option value="">All Statuses</option>
                  {Object.entries(STATUS_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </Sel>
                <Sel
                  label="Billable"
                  value={reportBillable}
                  onChange={(e) => setReportBillable(e.target.value)}
                >
                  <option value="">All</option>
                  <option value="true">Billable only</option>
                  <option value="false">Non-billable only</option>
                </Sel>
              </div>
              {(reportDepartment ||
                reportDesignation ||
                reportProject ||
                reportJob ||
                reportStatus ||
                reportBillable) && (
                <button
                  onClick={() => {
                    setReportDepartment("");
                    setReportDesignation("");
                    setReportProject("");
                    setReportJob("");
                    setReportStatus("");
                    setReportBillable("");
                  }}
                  className="mt-3 text-[11px] font-bold text-[#730042] bg-transparent border-none cursor-pointer p-0"
                >
                  Clear all filters
                </button>
              )}
            </div>

            {reportRows.length === 0 ? (
              <div className="bg-white border border-gray-200 rounded-2xl px-6 sm:px-8 py-12 sm:py-16 text-center shadow-sm">
                <div className="font-bold text-base text-gray-900 mb-2">
                  No entries found
                </div>
                <div className="text-gray-400 text-[13px]">
                  Adjust the week or filters to view the report
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {reportRows.map((r, i) => (
                  <div
                    key={r.time_log_id || `${r.employee_id}-${r.date}-${i}`}
                    className={cn(
                      "bg-white border border-gray-200 rounded-xl px-3.5 py-3 shadow-sm",
                      (r.day_type === "week_off" || r.day_type === "holiday") &&
                        "bg-gray-50/70",
                    )}
                  >
                    <div className="flex items-center justify-between mb-1.5 gap-2 min-w-0">
                      <span className="text-[13px] font-bold text-gray-900 truncate min-w-0">
                        {r.name}
                      </span>
                      {r.day_type === "week_off" || r.day_type === "holiday" ? (
                        <Chip color="gray">{r.day_label}</Chip>
                      ) : (
                        <StatusBadge
                          status={
                            r.timesheet_status === "off"
                              ? "draft"
                              : r.timesheet_status
                          }
                        />
                      )}
                    </div>
                    <div className="text-[11px] text-gray-400 mb-2">
                      {r.designation} · {r.department}
                    </div>
                    {r.job && (
                      <div className="text-[12px] text-gray-700 mb-2 truncate">
                        {r.job.title}
                        {r.project ? ` · ${r.project.name}` : ""}
                      </div>
                    )}
                    <div className="flex items-center justify-between flex-wrap gap-1.5">
                      <span className="text-[11px] text-gray-400">
                        {fmtShort(r.date)}
                      </span>
                      <div className="flex gap-1.5 flex-wrap items-center text-[11px]">
                        <span className="text-gray-400">
                          Req {r.required_hours}h
                        </span>
                        <span className="font-bold text-emerald-600">
                          Served {r.serving_hours}h
                        </span>
                        {r.overtime_hours > 0 && (
                          <span className="font-bold text-amber-600">
                            OT {r.overtime_hours}h
                          </span>
                        )}
                      </div>
                    </div>
                    {(r.approved_by || r.rejected_by) && (
                      <div className="text-[11px] text-gray-400 mt-1.5">
                        {r.timesheet_status === "approved"
                          ? `Approved by ${r.approved_by}`
                          : `Rejected by ${r.rejected_by}`}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <button
        onClick={() => setJobModal(true)}
        className="md:hidden fixed bottom-5 right-4 z-40 w-12 h-12 rounded-full bg-[#730042] text-white shadow-lg flex items-center justify-center text-xl font-bold transition-colors"
        aria-label="Create job"
      >
        ⬡
      </button>

      <Modal
        open={logModal}
        onClose={() => setLogModal(false)}
        title="Log Time"
      >
        <div className="flex flex-col gap-3.5">
          <OffDayNotice status={logDayStatus} />
          <Sel
            label="Job"
            value={logForm.job}
            onChange={(e) => setLogForm((p) => ({ ...p, job: e.target.value }))}
          >
            <option value="">Select a job…</option>
            {assignedJobs.map((j) => (
              <option key={j._id} value={j._id}>
                {j.title}
              </option>
            ))}
          </Sel>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Date"
              type="date"
              value={logForm.log_date}
              max={todayISTKey()}
              onChange={(e) =>
                setLogForm((p) => ({ ...p, log_date: e.target.value }))
              }
            />
            <Input
              label="Duration (minutes)"
              type="number"
              min="1"
              placeholder="e.g. 60"
              value={logForm.duration_minutes}
              onChange={(e) =>
                setLogForm((p) => ({
                  ...p,
                  duration_minutes: nonNegative(e.target.value),
                }))
              }
            />
          </div>
          <Input
            label="Note (optional)"
            placeholder="What did you work on?"
            value={logForm.note}
            onChange={(e) =>
              setLogForm((p) => ({ ...p, note: e.target.value }))
            }
          />
          <div className="flex gap-2 justify-end flex-wrap">
            <Btn variant="ghost" onClick={() => setLogModal(false)}>
              Cancel
            </Btn>
            <Btn
              onClick={handleLogTime}
              disabled={
                !logForm.job ||
                !logForm.duration_minutes ||
                logTime.isPending ||
                logDayStatus?.isOff
              }
            >
              {logTime.isPending ? "Logging…" : "Log Time"}
            </Btn>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!editLog}
        onClose={() => setEditLog(null)}
        title="Edit Time Log"
      >
        <div className="flex flex-col gap-3.5">
          <Input
            label="Duration (minutes)"
            type="number"
            min="1"
            value={editForm.duration_minutes}
            onChange={(e) =>
              setEditForm((p) => ({
                ...p,
                duration_minutes: nonNegative(e.target.value),
              }))
            }
          />
          <Input
            label="Note"
            value={editForm.note}
            onChange={(e) =>
              setEditForm((p) => ({ ...p, note: e.target.value }))
            }
          />
          <Input
            label="Reason for change"
            value={editForm.reason}
            onChange={(e) =>
              setEditForm((p) => ({ ...p, reason: e.target.value }))
            }
          />
          <div className="flex gap-2 justify-end flex-wrap">
            <Btn variant="ghost" onClick={() => setEditLog(null)}>
              Cancel
            </Btn>
            <Btn
              onClick={handleUpdateLog}
              disabled={!editForm.duration_minutes || updateTimeLog.isPending}
            >
              {updateTimeLog.isPending ? "Updating…" : "Update"}
            </Btn>
          </div>
        </div>
      </Modal>

      <Modal
        open={jobModal}
        onClose={() => setJobModal(false)}
        title="Create Job"
        width="max-w-[560px]"
      >
        <div className="flex flex-col gap-3.5">
          <Input
            label="Title"
            placeholder="Job title"
            value={jobForm.title}
            onChange={(e) =>
              setJobForm((p) => ({ ...p, title: e.target.value }))
            }
          />
          <Input
            label="Description"
            placeholder="Optional description"
            value={jobForm.description}
            onChange={(e) =>
              setJobForm((p) => ({ ...p, description: e.target.value }))
            }
          />
          <Sel
            label="Assign To"
            value={jobForm.assigned_to}
            onChange={(e) =>
              setJobForm((p) => ({ ...p, assigned_to: e.target.value }))
            }
          >
            <option value="">Select target…</option>
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.model === "User" ? "Employee" : t.model})
              </option>
            ))}
          </Sel>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Sel
              label="Priority"
              value={jobForm.priority}
              onChange={(e) =>
                setJobForm((p) => ({ ...p, priority: e.target.value }))
              }
            >
              {["low", "medium", "high", "urgent"].map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p]?.label || p}
                </option>
              ))}
            </Sel>
            <Input
              label="Estimated Hours"
              type="number"
              min="0"
              placeholder="0"
              value={jobForm.estimated_hours}
              onChange={(e) =>
                setJobForm((p) => ({
                  ...p,
                  estimated_hours: nonNegative(e.target.value),
                }))
              }
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
                Billable
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={jobForm.billable}
                  onChange={(e) =>
                    setJobForm((p) => ({ ...p, billable: e.target.checked }))
                  }
                  className="rounded border-gray-300 accent-[#730042]"
                />
                <span className="text-[13px] text-gray-700">Yes</span>
              </label>
            </div>
            <Input
              label="Hourly Rate"
              type="number"
              min="0"
              placeholder="0"
              value={jobForm.hourly_rate}
              onChange={(e) =>
                setJobForm((p) => ({
                  ...p,
                  hourly_rate: nonNegative(e.target.value),
                }))
              }
              disabled={!jobForm.billable}
            />
          </div>
          <Input
            label="Due Date"
            type="date"
            value={jobForm.due_date}
            onChange={(e) =>
              setJobForm((p) => ({ ...p, due_date: e.target.value }))
            }
          />
          <div>
            <Input
              label="Max Hours / Day"
              type="number"
              step="0.5"
              min="0.5"
              max="24"
              placeholder="e.g. 7"
              value={jobForm.max_hours_per_day}
              onChange={(e) =>
                setJobForm((p) => ({
                  ...p,
                  max_hours_per_day: nonNegative(e.target.value),
                }))
              }
            />
            <p className="text-[11px] text-gray-500 mt-1">
              Time logged beyond this per day counts as overtime. Leave blank to
              use the employee's shift hours instead.
            </p>
          </div>
          <div className="flex gap-2 justify-end flex-wrap">
            <Btn variant="ghost" onClick={() => setJobModal(false)}>
              Cancel
            </Btn>
            <Btn
              onClick={handleCreateJob}
              disabled={
                !jobForm.title || !jobForm.assigned_to || createJob.isPending
              }
            >
              {createJob.isPending ? "Creating…" : "Create Job"}
            </Btn>
          </div>
        </div>
      </Modal>

      <Modal
        open={editJobModal}
        onClose={() => setEditJobModal(false)}
        title="Edit Job"
        width="max-w-[560px]"
      >
        <div className="flex flex-col gap-3.5">
          <Input
            label="Title"
            placeholder="Job title"
            value={editJobForm.title}
            onChange={(e) =>
              setEditJobForm((p) => ({ ...p, title: e.target.value }))
            }
          />
          <Input
            label="Description"
            placeholder="Optional description"
            value={editJobForm.description}
            onChange={(e) =>
              setEditJobForm((p) => ({ ...p, description: e.target.value }))
            }
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Sel
              label="Priority"
              value={editJobForm.priority}
              onChange={(e) =>
                setEditJobForm((p) => ({ ...p, priority: e.target.value }))
              }
            >
              {["low", "medium", "high", "urgent"].map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p]?.label || p}
                </option>
              ))}
            </Sel>
            <Input
              label="Estimated Hours"
              type="number"
              min="0"
              placeholder="0"
              value={editJobForm.estimated_hours}
              onChange={(e) =>
                setEditJobForm((p) => ({
                  ...p,
                  estimated_hours: nonNegative(e.target.value),
                }))
              }
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
                Billable
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editJobForm.billable}
                  onChange={(e) =>
                    setEditJobForm((p) => ({
                      ...p,
                      billable: e.target.checked,
                    }))
                  }
                  className="rounded border-gray-300 accent-[#730042]"
                />
                <span className="text-[13px] text-gray-700">Yes</span>
              </label>
            </div>
            <Input
              label="Hourly Rate"
              type="number"
              min="0"
              placeholder="0"
              value={editJobForm.hourly_rate}
              onChange={(e) =>
                setEditJobForm((p) => ({
                  ...p,
                  hourly_rate: nonNegative(e.target.value),
                }))
              }
              disabled={!editJobForm.billable}
            />
          </div>
          <Input
            label="Due Date"
            type="date"
            value={editJobForm.due_date}
            onChange={(e) =>
              setEditJobForm((p) => ({ ...p, due_date: e.target.value }))
            }
          />
          <div>
            <Input
              label="Max Hours / Day"
              type="number"
              step="0.5"
              min="0.5"
              max="24"
              placeholder="e.g. 7"
              value={editJobForm.max_hours_per_day}
              onChange={(e) =>
                setEditJobForm((p) => ({
                  ...p,
                  max_hours_per_day: nonNegative(e.target.value),
                }))
              }
            />
            <p className="text-[11px] text-gray-500 mt-1">
              Time logged beyond this per day counts as overtime. Leave blank to
              use the employee's shift hours instead.
            </p>
          </div>
          <div className="flex gap-2 justify-end flex-wrap">
            <Btn variant="ghost" onClick={() => setEditJobModal(false)}>
              Cancel
            </Btn>
            <Btn
              onClick={handleUpdateJob}
              disabled={!editJobForm.title || updateJob.isPending}
            >
              {updateJob.isPending ? "Saving…" : "Save Changes"}
            </Btn>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!rejectModal}
        onClose={() => setRejectModal(null)}
        title="Reject Timesheet"
      >
        <div className="flex flex-col gap-3.5">
          <Input
            label="Reason"
            placeholder="Why are you rejecting this timesheet?"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
          />
          <div className="flex gap-2 justify-end flex-wrap">
            <Btn variant="ghost" onClick={() => setRejectModal(null)}>
              Cancel
            </Btn>
            <Btn
              variant="danger"
              onClick={() =>
                rejectTS.mutate(
                  { timesheetId: rejectModal._id, remarks: rejectReason },
                  {
                    onSuccess: () => {
                      setRejectModal(null);
                      setRejectReason("");
                      refetchApprovals();
                    },
                  },
                )
              }
              disabled={!rejectReason || rejectTS.isPending}
            >
              {rejectTS.isPending ? "Rejecting…" : "Reject"}
            </Btn>
          </div>
        </div>
      </Modal>

      <JobDetailModal
        jobId={selectedJobId}
        open={jobDetailOpen}
        onClose={() => setJobDetailOpen(false)}
      />

      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
}
