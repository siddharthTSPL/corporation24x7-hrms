import { createPortal } from "react-dom";
import { FaTimes } from "react-icons/fa";

export const inputCls =
  "w-full px-3 py-2.5 rounded-lg border border-[#F4C0D1] bg-[#F9F8F2] text-sm text-[#730042] " +
  "focus:outline-none focus:border-[#CD166E] focus:ring-2 focus:ring-[#CD166E]/20 transition-all placeholder-[#993556]/50 " +
  "disabled:opacity-50 disabled:cursor-not-allowed";

export const RATE_LABEL = {
  hourly: "per hour",
  daily: "per day",
  monthly: "per month",
  fixed: "fixed fee",
};

export const fmtDate = (value) => {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
};

export const fmtDateTime = (value) => {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
};

export const fmtMoney = (n) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export const toDateInput = (value) => (value ? String(value).slice(0, 10) : "");

export const fullName = (p) =>
  `${p?.f_name || ""} ${p?.l_name || ""}`.trim() || "-";

export const downloadBlob = (data, filename) => {
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

const TONES = {
  green: "bg-[#E1F5EE] text-[#085041]",
  amber: "bg-[#FAEEDA] text-[#633806]",
  red: "bg-[#FCEBEB] text-[#791F1F]",
  blue: "bg-[#E6F1FB] text-[#0C447C]",
  pink: "bg-[#FBEAF0] text-[#72243E]",
  gray: "bg-[#F1EFE8] text-[#444441]",
};

const STATUS_TONE = {
  active: ["green", "Active"],
  expiring: ["amber", "Expiring soon"],
  expired: ["red", "Expired"],
  ended: ["gray", "Ended"],
  terminated: ["red", "Terminated"],
  PENDING: ["amber", "Awaiting signature"],
  SIGNED: ["green", "Signed"],
  DECLINED: ["red", "Declined"],
  VOID: ["gray", "Void"],
  DRAFT: ["gray", "Draft"],
  SUBMITTED: ["blue", "With manager"],
  MANAGER_APPROVED: ["pink", "Awaiting final approval"],
  APPROVED: ["amber", "Approved, payment due"],
  PAID: ["green", "Paid"],
  REJECTED: ["red", "Rejected"],
};

export function Pill({ tone = "gray", children }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export function StatusPill({ status, overrideLabel }) {
  const [tone, label] = STATUS_TONE[status] || ["gray", status];
  return <Pill tone={tone}>{overrideLabel || label}</Pill>;
}

export function DaysLeftPill({ daysLeft }) {
  if (daysLeft === null || daysLeft === undefined) return null;
  if (daysLeft < 0) return <Pill tone="red">Ended</Pill>;
  if (daysLeft === 0) return <Pill tone="red">Ends today</Pill>;
  const tone = daysLeft <= 7 ? "red" : daysLeft <= 30 ? "amber" : "green";
  return <Pill tone={tone}>{daysLeft} day{daysLeft === 1 ? "" : "s"} left</Pill>;
}

const BTN = {
  primary: "bg-[#730042] text-white hover:bg-[#5c0035]",
  accent: "bg-[#CD166E] text-white hover:bg-[#b01260]",
  ghost: "border border-[#F4C0D1] text-[#730042] hover:bg-[#FBEAF0]",
  danger: "bg-[#A32D2D] text-white hover:bg-[#8a2525]",
};

export function Btn({ variant = "primary", className = "", ...props }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${BTN[variant]} ${className}`}
    />
  );
}

export function Field({ label, children, error, hint, span2 }) {
  return (
    <div className={`flex flex-col gap-1 ${span2 ? "sm:col-span-2" : ""}`}>
      <label className="text-[11px] font-semibold uppercase tracking-wider text-[#993556]">
        {label}
      </label>
      {children}
      {hint && <span className="text-[11px] text-[#993556]/80">{hint}</span>}
      {error && <span className="text-[11px] text-[#A32D2D]">{error}</span>}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide }) {
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 p-4">
      <div
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${wide ? "max-w-3xl" : "max-w-lg"}`}
      >
        <div className="flex items-center justify-between bg-[#730042] px-5 py-3.5 text-white">
          <h3 className="text-sm font-bold">{title}</h3>
          <button type="button" onClick={onClose} className="rounded p-1 hover:bg-white/15">
            <FaTimes size={13} />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
        {footer && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-[#F4C0D1] bg-[#F9F8F2] px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

export function StatCard({ label, value, tone = "text-[#730042]" }) {
  return (
    <div className="rounded-xl border border-[#F4C0D1] bg-white p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#993556]">{label}</p>
      <p className={`mt-1 text-xl font-bold ${tone}`}>{value}</p>
    </div>
  );
}

export function ProgressBar({ percent }) {
  return (
    <div className="h-1.5 w-full rounded-full bg-[#F4C0D1]/50">
      <div
        className="h-1.5 rounded-full bg-[#CD166E] transition-all"
        style={{ width: `${Math.min(100, Math.max(0, percent || 0))}%` }}
      />
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1 border-b border-[#F4C0D1]">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onChange(t.key)}
          className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
            value === t.key
              ? "border-[#CD166E] text-[#730042]"
              : "border-transparent text-[#993556] hover:text-[#730042]"
          }`}
        >
          {t.label}
          {t.badge ? (
            <span className="ml-1.5 rounded-full bg-[#CD166E] px-1.5 py-0.5 text-[10px] text-white">
              {t.badge}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

export const Empty = ({ children }) => (
  <div className="rounded-xl border border-dashed border-[#F4C0D1] bg-white p-10 text-center text-sm text-[#993556]">
    {children}
  </div>
);

export const errMsg = (e) => e?.message || "Something went wrong";
