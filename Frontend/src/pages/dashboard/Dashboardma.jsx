import {
  leaveDayText,
  WEEK_DAYS_LETTER,
  mondayOffset,
  HOLIDAY_COLOR,
  WEEK_OFF_COLOR,
  WEEK_OFF_BG,
} from "../utils/calendarUtils";
import React, { useState, useMemo } from "react";
import { useMeetingDays } from "../../auth/server-state/meeting/meeting.hook";
import { useNavigate } from "react-router-dom";
import { useManagerAnnouncements } from "../../auth/server-state/manager/managerannounce/managerannounce.hook";
import { useGetMeManager } from "../../auth/server-state/manager/managerauth/managerauth.hook";
import { useGetAllManagerLeaves } from "../../auth/server-state/manager/managerleave/managerleave.hook";
import { useGetAttendance } from "../../auth/server-state/manager/managgerother/managerother.hook";
import { useGetMyLeavesManager } from "../../auth/server-state/manager/managerleave/managerleave.hook";
import {
  useCalendarMeta,
  useTodayAttendance,
} from "../../auth/server-state/attendance/attendance.hook";
import {
  getISTDayKey,
  buildAttendanceMap,
  resolveAttendanceStatus,
  isPastShiftEnd,
} from "../../pages/utils/attendance";
import NotificationBell from "../../components/notifications/NotificationBell";
import MyAssetsWidget from "../asset/Myassetswidget";
import { useGetMyAssetsManager } from "../../auth/server-state/manager/managerasset/managerasset.hook";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const APPROVED_STATUSES = [
  "approved_manager",
  "approved_admin",
  "pending_admin",
  "approved_reporting_manager",
];

const DEPT_FULL_FORMS = {
  OPR: "Operations",
  BPO: "Business Process Outsourcing",
  ENG: "Engineering",
  HR: "Human Resources",
  MGMT: "Management",
};

function getDeptFullForm(code) {
  if (!code) return "—";
  const key = String(code).trim().toUpperCase();
  return DEPT_FULL_FORMS[key] || code;
}

const ROLE_FULL_FORMS = {
  sa: "Super Admin",
  superadmin: "Super Admin",
  admin: "Admin",
  mgr: "Manager",
  manager: "Manager",
  emp: "Employee",
  employee: "Employee",
  hr: "HR",
};

function getRoleFullForm(code) {
  if (!code) return null;
  const key = String(code).trim().toLowerCase();
  if (ROLE_FULL_FORMS[key]) return ROLE_FULL_FORMS[key];
  return String(code)
    .split(/[_\s]+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

const GlobalStyles = () => (
  <style>{`
    @import url('https://fonts.googleapis.com/css2?family=Lora:wght@500;600;700&family=DM+Sans:wght@300;400;500;600&display=swap');
    *, *::before, *::after { box-sizing: border-box; }
    @keyframes shimmer {
      0%   { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }
    @keyframes fadeUp {
      from { opacity: 0; transform: translateY(10px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes pulse-ring {
      0%   { box-shadow: 0 0 0 0 rgba(115,0,66,0.35); }
      70%  { box-shadow: 0 0 0 8px rgba(115,0,66,0); }
      100% { box-shadow: 0 0 0 0 rgba(115,0,66,0); }
    }
    @keyframes progressIn { from { width: 0; } }
    html, body { overflow-x: hidden; max-width: 100%; }
    .md-page-container {
      overflow-x: hidden;
      max-width: 100%;
      padding: 24px 28px;
    }
    .md-card {
      background: #fff;
      border-radius: 14px;
      border: 0.5px solid #ede5e0;
      overflow: hidden;
      position: relative;
      animation: fadeUp .35s ease both;
      min-width: 0;
    }
    .md-card:hover { box-shadow: 0 4px 20px rgba(42,26,22,0.08); }
    .md-checkin-btn {
      font-family: 'DM Sans', sans-serif;
      font-size: 13px;
      font-weight: 600;
      padding: 9px 22px;
      border-radius: 10px;
      cursor: pointer;
      border: none;
      transition: all .2s ease;
      letter-spacing: .2px;
      white-space: nowrap;
    }
    .md-checkin-btn:not(:disabled):hover {
      transform: translateY(-1px);
      box-shadow: 0 4px 16px rgba(115,0,66,0.35);
    }
    .md-checkin-btn:not(:disabled):active { transform: translateY(0); }
    .md-recruit-btn {
      font-family: 'DM Sans', sans-serif;
      font-size: 13px;
      font-weight: 600;
      padding: 9px 22px;
      border-radius: 10px;
      cursor: pointer;
      border: none;
      transition: all .2s ease;
      letter-spacing: .2px;
      background: rgba(255,255,255,0.18);
      color: #f9f8f2;
      border: 1px solid rgba(255,255,255,0.3);
    }
    .md-recruit-btn:hover {
      background: rgba(255,255,255,0.28);
      transform: translateY(-1px);
    }
    .md-cal-day {
      aspect-ratio: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 7px;
      font-size: 10px;
      font-family: 'DM Sans', sans-serif;
      transition: transform .15s;
      cursor: default;
    }
    .md-cal-day:hover { transform: scale(1.1); }
    .md-progress-bar {
      height: 100%;
      border-radius: 4px;
      animation: progressIn .7s ease both;
    }
    .md-ann-item {
      display: flex;
      gap: 10px;
      padding: 12px 0;
      border-bottom: 0.5px solid #f0e8e4;
      align-items: flex-start;
      transition: background .15s;
    }
    .md-ann-item:last-child { border-bottom: none; }
    .md-leave-row { padding: 11px 0; border-bottom: 0.5px solid #ede5e0; }
    .md-leave-row:last-child { border-bottom: none; }
    .md-tag {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 20px;
      font-size: 10px;
      font-weight: 500;
      font-family: 'DM Sans', sans-serif;
      white-space: nowrap;
    }
    .md-info-row { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .md-info-label {
      font-size: 10px;
      color: #b0948a;
      font-family: 'DM Sans', sans-serif;
      text-transform: uppercase;
      letter-spacing: .4px;
    }
    .md-info-value {
      font-size: 12px;
      font-weight: 500;
      color: #2a1a16;
      font-family: 'DM Sans', sans-serif;
      word-break: break-word;
    }
    .md-history-row {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 0;
      border-bottom: 0.5px solid #f5eeea;
      font-family: 'DM Sans', sans-serif;
      flex-wrap: wrap;
    }
    .md-history-row:last-child { border-bottom: none; }

    .md-header-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 18px;
    }
    .md-header-actions {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .md-stats-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px;
      margin-bottom: 14px;
    }
    .md-two-col-grid {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
      gap: 14px;
      margin-bottom: 14px;
    }
    .md-three-col-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, .7fr);
      gap: 14px;
      margin-bottom: 14px;
    }
    .md-info-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 14px;
      padding: 14px 18px;
    }
    .md-today-banner {
      border-radius: 14px;
      padding: 18px 22px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;
      flex-wrap: wrap;
      gap: 12px;
      animation: fadeUp .3s ease both;
    }
    .md-table-scroll {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }

    @media (max-width: 1200px) {
      .md-stats-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .md-three-col-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
      .md-three-col-grid > :nth-child(3) { grid-column: 1 / -1; }
    }

    @media (max-width: 900px) {
      .md-two-col-grid { grid-template-columns: minmax(0, 1fr); }
      .md-info-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }

    @media (max-width: 640px) {
      .md-page-container { padding: 14px 12px; }
      .md-stats-grid { grid-template-columns: minmax(0, 1fr); }
      .md-three-col-grid { grid-template-columns: minmax(0, 1fr); }
      .md-three-col-grid > :nth-child(3) { grid-column: auto; }
      .md-info-grid { grid-template-columns: minmax(0, 1fr); padding: 12px 14px; }
      .md-today-banner { padding: 14px 16px; }
      .md-checkin-btn, .md-recruit-btn { width: 100%; text-align: center; }
      .md-header-actions { width: 100%; justify-content: space-between; }
    }
  `}</style>
);

function getInitials(f = "", l = "") {
  return `${f[0] || ""}${l[0] || ""}`.toUpperCase();
}

function computeTenure(dateStr) {
  if (!dateStr)
    return {
      years: 0,
      months: 0,
      yearsFloat: "0.0",
      nextMilestoneLabel: "—",
      fracInYear: 0,
    };
  const joined = new Date(dateStr);
  const now = new Date();
  const diffMs = now - joined;
  const totalMonths = Math.floor(diffMs / (1000 * 60 * 60 * 24 * 30.44));
  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;
  const yearsFloat = (diffMs / (1000 * 60 * 60 * 24 * 365.25)).toFixed(1);
  const nextMilestoneYear = years + 1;
  const nextDate = new Date(joined);
  nextDate.setFullYear(joined.getFullYear() + nextMilestoneYear);
  const nextLabel = `${nextMilestoneYear}yr — ${nextDate.toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`;
  const fracInYear = parseFloat(yearsFloat) % 1;
  return {
    years,
    months,
    yearsFloat,
    nextMilestoneLabel: nextLabel,
    fracInYear,
  };
}

function timeAgo(iso) {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 86400000) return "Today";
  if (diff < 172800000) return "Yesterday";
  return `${Math.floor(diff / 86400000)}d ago`;
}

function stripMarkdown(text = "") {
  return (
    text
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/^[\*\-]\s+/gm, "")
      .replace(/\n+/g, " ")
      .trim()
      .slice(0, 90) + (text.length > 90 ? "…" : "")
  );
}

function fmtDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function isDateInRange(date, start, end) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const s = new Date(start);
  s.setHours(0, 0, 0, 0);
  const e = new Date(end);
  e.setHours(0, 0, 0, 0);
  return d >= s && d <= e;
}

function Avatar({
  src,
  initials,
  size = 36,
  radius = "50%",
  fontSize = 13,
  style = {},
}) {
  const [imgError, setImgError] = useState(false);
  const showImg = src && !imgError;
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: showImg ? "transparent" : "#730042",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize,
        fontWeight: 600,
        color: "#f9f8f2",
        flexShrink: 0,
        overflow: "hidden",
        fontFamily: "'DM Sans', sans-serif",
        ...style,
      }}
    >
      {showImg ? (
        <img
          src={src}
          alt="avatar"
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
          onError={() => setImgError(true)}
        />
      ) : (
        initials
      )}
    </div>
  );
}

function StarRating({ rating = 0, max = 5, size = 14 }) {
  return (
    <div style={{ display: "flex", gap: 2, alignItems: "center" }}>
      {Array.from({ length: max }, (_, i) => {
        const filled = i < Math.floor(rating);
        const half = !filled && i < rating;
        return (
          <svg
            key={i}
            width={size}
            height={size}
            viewBox="0 0 16 16"
            fill="none"
          >
            <path
              d="M8 1l1.8 3.6L14 5.4l-3 2.9.7 4.1L8 10.4l-3.7 2 .7-4.1-3-2.9 4.2-.8z"
              fill={filled ? "#e8b84b" : half ? "url(#half)" : "#e8ddd8"}
              stroke={filled || half ? "#d4a33a" : "#d9ceca"}
              strokeWidth=".5"
            />
            {half && (
              <defs>
                <linearGradient id="half">
                  <stop offset="50%" stopColor="#e8b84b" />
                  <stop offset="50%" stopColor="#e8ddd8" />
                </linearGradient>
              </defs>
            )}
          </svg>
        );
      })}
      {rating > 0 && (
        <span
          style={{
            fontSize: 10,
            color: "#b0948a",
            marginLeft: 3,
            fontFamily: "'DM Sans', sans-serif",
          }}
        >
          {Number(rating).toFixed(1)}
        </span>
      )}
    </div>
  );
}

function Badge({ children, variant = "brand" }) {
  const styles = {
    brand: { background: "rgba(115,0,66,0.08)", color: "#730042" },
    green: { background: "#e8f5e9", color: "#1a6b48" },
    blue: { background: "#e6f1fb", color: "#185FA5" },
    amber: { background: "#faeeda", color: "#633806" },
    red: { background: "#fcebeb", color: "#791F1F" },
    purple: { background: "#f3e8ff", color: "#5b21b6" },
    slate: { background: "#f1f5f9", color: "#475569" },
  };
  return (
    <span className="md-tag" style={styles[variant] || styles.brand}>
      {children}
    </span>
  );
}

function CardAccent({ color }) {
  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height: 3,
        background: color,
        borderRadius: "14px 14px 0 0",
      }}
    />
  );
}

function Skeleton({ w = "100%", h = 16, radius = 6 }) {
  return (
    <div
      style={{
        width: w,
        height: h,
        borderRadius: radius,
        background:
          "linear-gradient(90deg,#f0e8e4 25%,#f9f4f2 50%,#f0e8e4 75%)",
        backgroundSize: "200% 100%",
        animation: "shimmer 1.4s infinite",
      }}
    />
  );
}

function InfoField({ label, value, loading }) {
  return (
    <div className="md-info-row">
      <span className="md-info-label">{label}</span>
      <span className="md-info-value">
        {loading ? <Skeleton h={13} /> : value || "—"}
      </span>
    </div>
  );
}

function LeaveRow({ label, availed, entitled, accrued, color }) {
  const used = availed ?? 0;
  const total = entitled ?? 0;
  const base = accrued != null ? accrued : total;
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  const remaining = Math.max(0, base - used);
  return (
    <div className="md-leave-row">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          marginBottom: 6,
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 500,
              color: "#2a1a16",
              fontFamily: "'DM Sans',sans-serif",
            }}
          >
            {label}
          </div>
          {accrued != null && (
            <div style={{ fontSize: 10, color: "#b0948a", marginTop: 1 }}>
              Accrued: {accrued}
            </div>
          )}
        </div>
        <div style={{ textAlign: "right" }}>
          <div
            style={{
              fontSize: 18,
              fontWeight: 700,
              color,
              lineHeight: 1,
              fontFamily: "'Lora',serif",
            }}
          >
            {remaining}
          </div>
          <div style={{ fontSize: 10, color: "#b0948a", marginTop: 2 }}>
            of {total} left
          </div>
        </div>
      </div>
      <div
        style={{
          height: 4,
          borderRadius: 4,
          background: "#f0e8e4",
          overflow: "hidden",
        }}
      >
        <div
          className="md-progress-bar"
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
      <div
        style={{
          fontSize: 9,
          color: "#b0948a",
          marginTop: 3,
          fontFamily: "'DM Sans',sans-serif",
        }}
      >
        {used} used · {pct}%
      </div>
    </div>
  );
}

function SegBar({ segments }) {
  return (
    <>
      <div
        style={{
          display: "flex",
          height: 5,
          borderRadius: 5,
          overflow: "hidden",
          gap: 2,
          margin: "10px 0 8px",
        }}
      >
        {segments.map((s, i) => (
          <div key={i} style={{ flex: s.pct, background: s.color }} />
        ))}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "5px 10px" }}>
        {segments.map((s, i) => (
          <div
            key={i}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              fontSize: 10,
              color: "#b0948a",
              fontFamily: "'DM Sans',sans-serif",
            }}
          >
            <div
              style={{
                width: 7,
                height: 7,
                borderRadius: 2,
                background: s.color,
              }}
            />
            {s.label}
          </div>
        ))}
      </div>
    </>
  );
}

function Calendar({
  month,
  joiningDate,
  attendanceMap = new Map(),
  myApprovedLeaves = [],
  holidays = [],
  weekOffDates = [],
  todayShiftEnd = null,
}) {
  const meetingDays = useMeetingDays(month, new Date().getFullYear());
  const year = new Date().getFullYear();
  const firstDay = mondayOffset(new Date(year, month, 1));
  const daysInMo = new Date(year, month + 1, 0).getDate();
  const today = new Date();

  const joiningMidnight = joiningDate
    ? (() => {
        const d = new Date(joiningDate);
        d.setHours(0, 0, 0, 0);
        return d;
      })()
    : null;

  const leaveDaySet = useMemo(() => {
    const set = new Map();
    myApprovedLeaves.forEach((lv) => {
      const start = lv.startDate || lv.start_date;
      const end = lv.endDate || lv.end_date;
      if (!start || !end) return;
      for (
        let d = new Date(start);
        d <= new Date(end);
        d.setDate(d.getDate() + 1)
      ) {
        if (d.getFullYear() === year && d.getMonth() === month) {
          set.set(d.getDate(), lv.leaveType || lv.leave_type);
        }
      }
    });
    return set;
  }, [myApprovedLeaves, month, year]);

  const holidayMap = useMemo(() => {
    const map = new Map();
    holidays.forEach((h) => {
      const d = new Date(h.date);
      if (d.getFullYear() === year && d.getMonth() === month)
        map.set(d.getDate(), h.name);
    });
    return map;
  }, [holidays, month, year]);

  const weekOffSet = useMemo(() => {
    const set = new Set();
    weekOffDates.forEach((ds) => {
      const d = new Date(ds);
      if (d.getFullYear() === year && d.getMonth() === month)
        set.add(d.getDate());
    });
    return set;
  }, [weekOffDates, month, year]);

  const cells = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);

  for (let d = 1; d <= daysInMo; d++) {
    const date = new Date(year, month, d);
    date.setHours(0, 0, 0, 0);

    const isToday = date.toDateString() === today.toDateString();
    const isFuture = date > today;
    const isBeforeJoin = joiningMidnight && date < joiningMidnight;

    const key = getISTDayKey(date);
    const holidayName = holidayMap.get(d);

    let status = "future";
    let label = null;

    if (isBeforeJoin) {
      status = "before_joining";
    } else if (holidayName) {
      status = "holiday";
      label = holidayName;
    } else if (weekOffSet.has(d)) {
      status = "weekoff";
    } else if (leaveDaySet.has(d)) {
      status = "leave";
      label = leaveDayText(leaveDaySet.get(d), isFuture);
    } else if (!isFuture) {
      const record = attendanceMap.get(key);
      const resolved = resolveAttendanceStatus(record, { isToday });
      status =
        resolved ??
        (isToday && !isPastShiftEnd(todayShiftEnd) ? "pending" : "absent");
    }

    cells.push({ day: d, status, isToday, label });
  }

  const calStyle = {
    present: {
      background: "rgba(115,0,66,0.07)",
      color: "#730042",
      fontWeight: 500,
    },
    absent: { background: "#fce4ec", color: "#b71c1c", fontWeight: 500 },
    halfday: { background: "#fff8e1", color: "#f57f17", fontWeight: 500 },
    late: { background: "#fff3e0", color: "#e65100", fontWeight: 500 },
    leave: { background: "#e8eaf6", color: "#283593", fontWeight: 600 },
    checkedin: {
      background: "rgba(29,158,117,0.12)",
      color: "#1D9E75",
      fontWeight: 600,
    },
    holiday: { background: HOLIDAY_COLOR, color: "#fff", fontWeight: 600 },
    weekoff: { background: WEEK_OFF_BG, color: "#475569", fontWeight: 500 },
    future: { color: "#d4c8c4", fontWeight: 400 },
    pending: { background: "#f8fafc", color: "#94a3b8", fontWeight: 500 },
    before_joining: {
      color: "#ede5e0",
      fontWeight: 400,
      background: "transparent",
    },
  };

  return (
    <div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(7,1fr)",
          marginBottom: 4,
        }}
      >
        {WEEK_DAYS_LETTER.map((d, i) => (
          <div
            key={i}
            style={{
              textAlign: "center",
              fontSize: 10,
              color: "#b0948a",
              padding: "3px 0",
              fontWeight: 500,
              fontFamily: "'DM Sans',sans-serif",
            }}
          >
            {d}
          </div>
        ))}
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(7,1fr)",
          gap: 2,
        }}
      >
        {cells.map((cell, i) => (
          <div
            key={i}
            className="md-cal-day"
            title={
              cell
                ? [
                    cell.status === "holiday"
                      ? `Holiday: ${cell.label}`
                      : cell.label || cell.status.replace("_", " "),
                    ...(meetingDays.get(cell.day) || []).map(
                      (m) => `Meeting: ${m.title}`,
                    ),
                  ].join(" · ")
                : ""
            }
            style={{
              outline: cell?.isToday ? "1.5px solid #730042" : "none",
              outlineOffset: -1.5,
              opacity: cell?.status === "before_joining" ? 0.3 : 1,
              position: "relative",
              ...(cell ? (calStyle[cell.status] ?? {}) : {}),
            }}
          >
            {cell?.status === "before_joining" ? (
              <span style={{ fontSize: 8, opacity: 0.4 }}>{cell.day}</span>
            ) : (
              cell?.day
            )}
            {cell && meetingDays.has(cell.day) && (
              <span
                style={{
                  position: "absolute",
                  bottom: 2,
                  left: "50%",
                  transform: "translateX(-50%)",
                  width: 4,
                  height: 4,
                  borderRadius: "50%",
                  background: "#730042",
                }}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function DOJCard({ joiningDate }) {
  const { years, months, yearsFloat, nextMilestoneLabel, fracInYear } =
    computeTenure(joiningDate);
  const R = 36,
    circ = Math.PI * R;
  const dash = fracInYear * circ;
  const pips = Math.min(Math.floor(parseFloat(yearsFloat)), 5);
  return (
    <div className="md-card">
      <CardAccent color="#378ADD" />
      <div style={{ padding: "16px 18px 14px" }}>
        <div
          style={{
            fontSize: 11,
            color: "#b0948a",
            fontWeight: 500,
            letterSpacing: ".3px",
            marginBottom: 10,
            fontFamily: "'DM Sans',sans-serif",
          }}
        >
          Date of joining
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <div
            style={{
              position: "relative",
              width: 88,
              height: 88,
              flexShrink: 0,
            }}
          >
            <svg width="88" height="88" viewBox="0 0 88 88">
              <circle
                cx="44"
                cy="44"
                r={R}
                fill="none"
                stroke="#ede5e0"
                strokeWidth="6"
              />
              <circle
                cx="44"
                cy="44"
                r={R}
                fill="none"
                stroke="#378ADD"
                strokeWidth="6"
                strokeDasharray={`${dash} ${circ}`}
                strokeDashoffset={circ * 0.25}
                strokeLinecap="round"
              />
            </svg>
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <span
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  color: "#730042",
                  lineHeight: 1,
                  fontFamily: "'Lora',serif",
                }}
              >
                {yearsFloat}
              </span>
              <span
                style={{
                  fontSize: 9,
                  color: "#b0948a",
                  marginTop: 1,
                  fontFamily: "'DM Sans',sans-serif",
                }}
              >
                yrs
              </span>
            </div>
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 7,
              flex: 1,
              minWidth: 120,
            }}
          >
            <InfoField
              label="Joined on"
              value={joiningDate ? fmtDate(joiningDate) : "—"}
              loading={false}
            />
            <InfoField
              label="Experience"
              value={`${years} yr${years !== 1 ? "s" : ""} ${months} mo`}
              loading={false}
            />
            <div className="md-info-row">
              <span className="md-info-label">Next milestone</span>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 500,
                  color: "#378ADD",
                  fontFamily: "'DM Sans',sans-serif",
                }}
              >
                {nextMilestoneLabel}
              </span>
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 4, marginTop: 12 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              style={{
                height: 4,
                flex: 1,
                borderRadius: 4,
                background: i < pips ? "#378ADD" : "#ede5e0",
              }}
            />
          ))}
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginTop: 4,
            fontSize: 9,
            color: "#b0948a",
            fontFamily: "'DM Sans',sans-serif",
          }}
        >
          <span>0</span>
          <span>1yr</span>
          <span>2yr</span>
          <span>3yr</span>
          <span>4yr</span>
          <span>5yr</span>
        </div>
      </div>
    </div>
  );
}

function AnnouncementItem({ ann }) {
  const isHigh = ann.priority === "high";
  const isExpired = ann.expiresAt && new Date(ann.expiresAt) < new Date();
  const dotColor = isHigh
    ? "#E24B4A"
    : ann.priority === "medium"
      ? "#BA7517"
      : "#730042";
  return (
    <div className="md-ann-item" style={{ opacity: isExpired ? 0.45 : 1 }}>
      <div
        style={{
          width: 7,
          height: 7,
          borderRadius: "50%",
          flexShrink: 0,
          marginTop: 5,
          background: dotColor,
          boxShadow: isHigh ? "0 0 0 3px rgba(226,75,74,0.15)" : "none",
        }}
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            marginBottom: 3,
            flexWrap: "wrap",
          }}
        >
          <span
            style={{
              fontSize: 12,
              fontWeight: 500,
              color: "#2a1a16",
              fontFamily: "'DM Sans',sans-serif",
            }}
          >
            {ann.title}
          </span>
          <Badge
            variant={
              isHigh ? "red" : ann.priority === "medium" ? "amber" : "green"
            }
          >
            {ann.priority}
          </Badge>
        </div>
        <div
          style={{
            fontSize: 11,
            color: "#b0948a",
            lineHeight: 1.55,
            marginBottom: 4,
            fontFamily: "'DM Sans',sans-serif",
          }}
        >
          {stripMarkdown(ann.message || ann.body || "")}
        </div>
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <span
            style={{
              fontSize: 10,
              color: "#c9bab5",
              fontFamily: "'DM Sans',sans-serif",
            }}
          >
            {timeAgo(ann.createdAt)}
          </span>
          {ann.expiresAt && (
            <span
              style={{
                fontSize: 10,
                color: isExpired ? "#E24B4A" : "#b0948a",
                fontFamily: "'DM Sans',sans-serif",
              }}
            >
              {isExpired
                ? "Expired"
                : `Expires ${new Date(ann.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`}
            </span>
          )}
          {ann.audience && (
            <Badge variant={ann.audience === "all" ? "blue" : "brand"}>
              {ann.audience}
            </Badge>
          )}
        </div>
      </div>
    </div>
  );
}

function TodayBanner({
  isOnLeave,
  leaveType,
  isCheckedIn,
  isCheckedOut,
  myAtt,
  checkinGate,
  onCheckIn,
  onRecruitment,
}) {
  const today = new Date();
  const day = today.toLocaleDateString("en-IN", { weekday: "long" });
  const date = today.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const fmtTime = (d) =>
    d
      ? new Date(d).toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
        })
      : "—";

  const leaveLabel = {
    el: "Earned Leave",
    sl: "Sick Leave",
    pl: "Paternity Leave",
    ml: "Maternity Leave",
    cl: "Casual Leave",
    lwp: "Leave Without Pay",
    comp_off: "Compensatory Leave",
    half_day_el: "Half Day EL",
    half_day_sl: "Half Day SL",
  };

  // Once the day's session has started, always allow finishing it
  // regardless of holiday/week-off/shift-window (those only gate the
  // initial check-in).
  const alreadyActedToday = isCheckedIn || isCheckedOut;
  // A face check-in owns the whole day — this app can't check them out,
  // so treat an open face session as "blocked" the same way holiday/leave is.
  const isFaceSession = myAtt?.source === "face" && !isCheckedOut;
  const reason = isOnLeave
    ? "leave"
    : isFaceSession
      ? checkinGate?.isVeryLate
        ? "outside_shift"
        : "checked_in_by_face"
      : !alreadyActedToday
        ? (checkinGate?.reason ?? null)
        : null;
  const isBlocked =
    isOnLeave ||
    isFaceSession ||
    (!alreadyActedToday && !checkinGate?.canCheckIn);

  const REASON_META = {
    leave: {
      theme: "indigo",
      icon: "🏖️",
      label: `On Leave — ${leaveLabel[leaveType] || "Approved Leave"}`,
    },
    holiday: {
      theme: "amber",
      icon: "🎉",
      label: `Holiday — ${checkinGate?.holidayName || "Company Holiday"}`,
    },
    weekoff: { theme: "slate", icon: "🛋️", label: "Week Off" },
    outside_shift: {
      theme: "rose",
      icon: "⛔",
      label: checkinGate?.shift
        ? `Outside Shift — ${checkinGate.shift.startTime} to ${checkinGate.shift.endTime}`
        : "Outside Shift Window",
    },
    checked_in_by_face: {
      theme: "pink",
      icon: "🤳",
      label: "Checked in via Face Attendance",
    },
    loading: { theme: "slate", icon: "⏳", label: "Checking today's status…" },
  };
  const meta = REASON_META[reason] || null;

  const themeBg = {
    indigo: "linear-gradient(135deg,#e8eaf6,#c5cae9)",
    amber: "linear-gradient(135deg,#fdf1e0,#f6dcb8)",
    slate: "linear-gradient(135deg,#eef1f4,#dbe1e8)",
    rose: "linear-gradient(135deg,#ffe4e6,#fecdd3)",
    pink: "linear-gradient(135deg,#fce7f3,#fbcfe8)",
  };
  const themeText = {
    indigo: "#283593",
    amber: "#92400E",
    slate: "#334155",
    rose: "#9F1239",
    pink: "#9D174D",
  };
  const themePill = {
    indigo: { color: "#3949AB", background: "rgba(57,73,171,0.12)" },
    amber: { color: "#92400E", background: "rgba(146,64,14,0.12)" },
    slate: { color: "#334155", background: "rgba(51,65,85,0.1)" },
    rose: { color: "#9F1239", background: "rgba(159,18,57,0.1)" },
    pink: { color: "#9D174D", background: "rgba(157,23,77,0.1)" },
  };

  const active =
    isBlocked && meta
      ? {
          bg: themeBg[meta.theme],
          head: themeText[meta.theme],
          sub: `${themeText[meta.theme]}b3`,
          pill: themePill[meta.theme],
        }
      : null;

  const background = active
    ? active.bg
    : "linear-gradient(135deg,#730042,#a0004a)";
  const headingColor = active ? active.head : "#f9f8f2";
  const subColor = active ? active.sub : "rgba(249,248,242,0.65)";

  let buttonLabel = "Check In";
  if (isOnLeave) buttonLabel = "🚫 Check-in Disabled";
  else if (isCheckedOut) buttonLabel = "✅ Completed";
  else if (reason === "checked_in_by_face")
    buttonLabel = "🤳 Checked In (Face)";
  else if (isCheckedIn) buttonLabel = "🔴 Check Out";
  else if (reason === "holiday") buttonLabel = "🎉 Holiday Today";
  else if (reason === "weekoff") buttonLabel = "🛋️ Week Off";
  else if (reason === "outside_shift") buttonLabel = "⛔ Outside Shift";
  else if (reason === "loading") buttonLabel = "Please wait…";

  const buttonDisabled = isBlocked || isCheckedOut;

  return (
    <div
      className="md-today-banner"
      style={{
        background,
        boxShadow: isBlocked
          ? "0 4px 16px rgba(40,53,147,0.12)"
          : "0 4px 20px rgba(115,0,66,0.28)",
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            fontSize: 11,
            fontWeight: 500,
            fontFamily: "'DM Sans',sans-serif",
            color: subColor,
            letterSpacing: ".4px",
            textTransform: "uppercase",
          }}
        >
          {day}
        </div>
        <div
          style={{
            fontSize: 18,
            fontWeight: 700,
            fontFamily: "'Lora',serif",
            color: headingColor,
            marginTop: 2,
          }}
        >
          {date}
        </div>
        {isBlocked && meta && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              marginTop: 6,
              flexWrap: "wrap",
            }}
          >
            <span
              style={{
                fontSize: 11,
                fontFamily: "'DM Sans',sans-serif",
                padding: "3px 10px",
                borderRadius: 20,
                fontWeight: 600,
                ...themePill[meta.theme],
              }}
            >
              {meta.icon} {meta.label}
            </span>
          </div>
        )}
        {!isBlocked && !alreadyActedToday && checkinGate?.shift && (
          <div
            style={{
              marginTop: 6,
              fontSize: 11,
              color: "rgba(249,248,242,0.6)",
              fontFamily: "'DM Sans',sans-serif",
            }}
          >
            Shift: {checkinGate.shift.name} · {checkinGate.shift.startTime} –{" "}
            {checkinGate.shift.endTime}
          </div>
        )}
        {!isOnLeave && (isCheckedIn || isCheckedOut) && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              marginTop: 6,
              fontSize: 11,
              color: "rgba(249,248,242,0.7)",
              fontFamily: "'DM Sans',sans-serif",
            }}
          >
            <span>
              In:{" "}
              <strong style={{ color: "#fff" }}>
                {fmtTime(myAtt?.checkIn)}
              </strong>
            </span>
            {isCheckedOut && (
              <span>
                Out:{" "}
                <strong style={{ color: "#fff" }}>
                  {fmtTime(myAtt?.checkOut)}
                </strong>
              </span>
            )}
            {isCheckedOut && myAtt?.autoCheckedOut && (
              <span>⏱️ Auto checked-out</span>
            )}
            {isCheckedOut &&
              !myAtt?.autoCheckedOut &&
              myAtt?.checkoutRemark === "overtime" && <span>⏰ Overtime</span>}
          </div>
        )}
      </div>

      <div
        style={{
          display: "flex",
          gap: 10,
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        {/* <button
          className="md-recruit-btn"
          onClick={onRecruitment}
        >
          🧑‍💼 Recruitment
        </button> */}
        <button
          className="md-checkin-btn"
          disabled={buttonDisabled}
          onClick={onCheckIn}
          style={{
            background: buttonDisabled ? "rgba(255,255,255,0.4)" : "#fff",
            color: buttonDisabled ? headingColor : "#730042",
            cursor: buttonDisabled ? "not-allowed" : "pointer",
            opacity: buttonDisabled ? 0.75 : 1,
            boxShadow: buttonDisabled ? "none" : "0 2px 10px rgba(0,0,0,0.1)",
          }}
        >
          {buttonLabel}
        </button>
      </div>
    </div>
  );
}

const LEAVE_TYPE_META = {
  el: { label: "Earned", color: "#730042", bg: "rgba(115,0,66,0.08)" },
  sl: { label: "Sick", color: "#1D9E75", bg: "rgba(29,158,117,0.08)" },
  pl: { label: "Paternity", color: "#378ADD", bg: "rgba(55,138,221,0.08)" },
  ml: { label: "Maternity", color: "#9333EA", bg: "rgba(147,51,234,0.08)" },
  cl: { label: "Casual", color: "#BA7517", bg: "rgba(186,117,23,0.08)" },
  lwp: { label: "LWP", color: "#E24B4A", bg: "rgba(226,75,74,0.08)" },
  comp_off: {
    label: "Compensatory Leave",
    color: "#6B21A8",
    bg: "rgba(107,33,168,0.08)",
  },
  half_day_el: {
    label: "Half Day EL",
    color: "#065F46",
    bg: "rgba(6,95,70,0.08)",
  },
  half_day_sl: {
    label: "Half Day SL",
    color: "#1E40AF",
    bg: "rgba(30,64,175,0.08)",
  },
};

const STATUS_COLORS = {
  pending_admin: { label: "Pending", color: "#92400E", bg: "#faeeda" },
  approved_admin: { label: "Approved ✓", color: "#1a6b48", bg: "#e8f5e9" },
  rejected_admin: { label: "Rejected ✗", color: "#791F1F", bg: "#fcebeb" },
  pending_manager: { label: "Pending", color: "#92400E", bg: "#faeeda" },
  approved_manager: { label: "Approved", color: "#1a6b48", bg: "#e8f5e9" },
  rejected_manager: { label: "Rejected", color: "#791F1F", bg: "#fcebeb" },
  pending_reporting_manager: {
    label: "Pending RM",
    color: "#92400E",
    bg: "#faeeda",
  },
  approved_reporting_manager: {
    label: "Approved RM",
    color: "#1a6b48",
    bg: "#e8f5e9",
  },
  rejected_reporting_manager: {
    label: "Rejected RM",
    color: "#791F1F",
    bg: "#fcebeb",
  },
};

function LeaveHistoryList({ leaves, loading }) {
  const safeLeaves = Array.isArray(leaves) ? leaves : [];
  if (loading)
    return (
      <div
        style={{
          padding: "0 18px 14px",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} h={44} radius={8} />
        ))}
      </div>
    );
  if (!safeLeaves.length)
    return (
      <div
        style={{
          padding: "20px 18px",
          textAlign: "center",
          fontSize: 12,
          color: "#b0948a",
          fontFamily: "'DM Sans',sans-serif",
        }}
      >
        No leave history
      </div>
    );
  return (
    <div style={{ padding: "0 18px 14px" }}>
      {safeLeaves.slice(0, 6).map((lv, i) => {
        const typeKey = (lv.leaveType || "").toLowerCase();
        const fallbackLabel = lv.leaveType ? lv.leaveType.toUpperCase() : "LV";
        const lm = LEAVE_TYPE_META[typeKey] || {
          label: fallbackLabel,
          color: "#730042",
          bg: "rgba(115,0,66,0.08)",
        };
        const sm = STATUS_COLORS[lv.status] || {
          label: lv.status || "Unknown",
          color: "#475569",
          bg: "#f1f5f9",
        };
        const days = lv.days || 1;
        const labelText = lm.label || fallbackLabel;
        return (
          <div key={i} className="md-history-row">
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                background: lm.bg,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 10,
                fontWeight: 700,
                color: lm.color,
                flexShrink: 0,
              }}
            >
              {labelText.slice(0, 2).toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: 120 }}>
              <div style={{ fontSize: 12, fontWeight: 500, color: "#2a1a16" }}>
                {labelText}
              </div>
              <div style={{ fontSize: 10, color: "#b0948a", marginTop: 1 }}>
                {fmtDate(lv.startDate)} → {fmtDate(lv.endDate)} · {days}d
              </div>
            </div>
            <span
              style={{
                padding: "2px 8px",
                borderRadius: 20,
                fontSize: 10,
                fontWeight: 600,
                background: sm.bg,
                color: sm.color,
                fontFamily: "'DM Sans',sans-serif",
                whiteSpace: "nowrap",
              }}
            >
              {sm.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function ReviewCard({ reviews = [], loading }) {
  if (loading)
    return (
      <div
        style={{
          padding: "14px 18px",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <Skeleton h={16} w="60%" />
        <Skeleton h={30} w="40%" />
        <Skeleton h={12} w="80%" />
      </div>
    );

  const avg = reviews.length
    ? reviews.reduce((s, r) => s + (r.overallScore || 0), 0) / reviews.length
    : null;
  const latest = reviews[0];
  const thisMonth = new Date().toISOString().slice(0, 7);
  const newThisMonth = reviews.filter((r) => r.monthYear === thisMonth).length;
  const RATING_ORDER = ["Excellent", "Very Good", "Good", "Average", "Poor"];

  return (
    <div style={{ padding: "14px 18px 16px" }}>
      {avg !== null ? (
        <>
          <div
            style={{
              display: "flex",
              alignItems: "flex-end",
              gap: 10,
              marginBottom: 10,
              flexWrap: "wrap",
            }}
          >
            <span
              style={{
                fontSize: 36,
                fontWeight: 700,
                color: "#e8b84b",
                lineHeight: 1,
                fontFamily: "'Lora',serif",
              }}
            >
              {avg.toFixed(1)}
            </span>
            <div>
              <StarRating rating={avg / 2} size={15} />
              <div
                style={{
                  fontSize: 10,
                  color: "#b0948a",
                  marginTop: 3,
                  fontFamily: "'DM Sans',sans-serif",
                }}
              >
                {reviews.length} review{reviews.length !== 1 ? "s" : ""} given ·
                avg out of 10
              </div>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 4,
              marginBottom: 12,
            }}
          >
            {RATING_ORDER.map((label) => {
              const cnt = reviews.filter(
                (r) => r.overallRating === label,
              ).length;
              const pct = reviews.length > 0 ? (cnt / reviews.length) * 100 : 0;
              return (
                <div
                  key={label}
                  style={{ display: "flex", alignItems: "center", gap: 6 }}
                >
                  <span
                    style={{
                      fontSize: 10,
                      color: "#b0948a",
                      width: 56,
                      fontFamily: "'DM Sans',sans-serif",
                    }}
                  >
                    {label}
                  </span>
                  <div
                    style={{
                      flex: 1,
                      height: 5,
                      borderRadius: 4,
                      background: "#f0e8e4",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      className="md-progress-bar"
                      style={{ width: `${pct}%`, background: "#e8b84b" }}
                    />
                  </div>
                  <span
                    style={{
                      fontSize: 10,
                      color: "#b0948a",
                      width: 18,
                      textAlign: "right",
                      fontFamily: "'DM Sans',sans-serif",
                    }}
                  >
                    {cnt}
                  </span>
                </div>
              );
            })}
          </div>

          {latest?.comment && (
            <div
              style={{
                background: "#faf8f2",
                borderRadius: 8,
                padding: "9px 12px",
                borderLeft: "3px solid #e8b84b",
                fontSize: 11,
                color: "#5a4030",
                lineHeight: 1.6,
                fontFamily: "'DM Sans',sans-serif",
                wordBreak: "break-word",
              }}
            >
              <span
                style={{
                  color: "#b0948a",
                  fontSize: 10,
                  display: "block",
                  marginBottom: 4,
                }}
              >
                Latest · {latest.monthYear}
              </span>
              "{latest.comment}"
            </div>
          )}

          {newThisMonth > 0 && (
            <div
              style={{
                marginTop: 8,
                display: "flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              <Badge variant="green">+{newThisMonth} given this month</Badge>
            </div>
          )}
        </>
      ) : (
        <div style={{ textAlign: "center", padding: "14px 0" }}>
          <div style={{ fontSize: 24, marginBottom: 6 }}>⭐</div>
          <div
            style={{
              fontSize: 12,
              color: "#b0948a",
              fontFamily: "'DM Sans',sans-serif",
            }}
          >
            No reviews given yet
          </div>
        </div>
      )}
    </div>
  );
}

export default function ManagerDashboard() {
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
  const navigate = useNavigate();

  const {
    data: meData,
    isLoading: meLoading,
    isError: meError,
  } = useGetMeManager();
  const { data: annData, isLoading: annLoading } = useManagerAnnouncements();
  const { data: histData, isLoading: histLoading } = useGetAllManagerLeaves();
  const { data: attData, isLoading: attLoading } = useGetAttendance();
  const { data: myLeaveData } = useGetMyLeavesManager();
  const { data: calMeta } = useCalendarMeta(
    selectedMonth,
    new Date().getFullYear(),
  );
  const { data: todayAttData } = useTodayAttendance();

  const myAtt = todayAttData?.attendance ?? null;
  const isCheckedIn = todayAttData?.isCheckedIn ?? false;
  const isCheckedOut = todayAttData?.isCheckedOut ?? false;

  const manager = meData?.manager ?? null;
  const lb = meData?.leavebalance?.[0] ?? null;
  const reportingManager = meData?.reportingManager ?? null;
  const announcements =
    annData?.announcements ?? (Array.isArray(annData) ? annData : []);
  const reviews = meData?.reviews ?? [];

  const myOwnAppliedLeaves = useMemo(() => {
    const raw = Array.isArray(myLeaveData) ? myLeaveData : [];
    return raw.filter((lv) => APPROVED_STATUSES.includes(lv.status));
  }, [myLeaveData]);

  const checkinGate = useMemo(() => {
    if (!calMeta?.today) return { canCheckIn: false, reason: "loading" };
    const t = calMeta.today;
    return {
      canCheckIn: t.canCheckIn,
      reason: t.disabledReason,
      isVeryLate: t.isVeryLate,
      holidayName: t.holidayName,
      shift: t.shift,
    };
  }, [calMeta]);

  const attendanceMap = useMemo(() => {
    const records = Array.isArray(attData)
      ? attData
      : Array.isArray(attData?.attendance)
        ? attData.attendance
        : [];

    return buildAttendanceMap(records);
  }, [attData]);

  const joiningDate = manager?.date_of_joining ?? manager?.createdAt ?? null;

  const todayLeave = useMemo(() => {
    const today = new Date();
    return (
      myOwnAppliedLeaves.find((lv) => {
        const start = lv.startDate || lv.start_date;
        const end = lv.endDate || lv.end_date;
        return start && end && isDateInRange(today, start, end);
      }) ?? null
    );
  }, [myOwnAppliedLeaves]);

  const isOnLeaveToday = Boolean(todayLeave);

  const mgrInitials = manager
    ? getInitials(manager.f_name, manager.l_name)
    : "—";
  const fullName = manager ? `${manager.f_name} ${manager.l_name}` : "—";

  const {
    presentCount,
    absentCount,
    halfCount,
    lateCount,
    checkedInCount,
    attendanceRate,
  } = useMemo(() => {
    const year = new Date().getFullYear();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const joiningMidnight = joiningDate
      ? (() => {
          const d = new Date(joiningDate);
          d.setHours(0, 0, 0, 0);
          return d;
        })()
      : null;

    const weekOffSet = new Set(
      (calMeta?.weekOffDates ?? [])
        .map((ds) => new Date(ds))
        .filter(
          (d) => d.getFullYear() === year && d.getMonth() === selectedMonth,
        )
        .map((d) => d.getDate()),
    );
    const holidaySet = new Set(
      (calMeta?.holidays ?? [])
        .map((h) => new Date(h.date))
        .filter(
          (d) => d.getFullYear() === year && d.getMonth() === selectedMonth,
        )
        .map((d) => d.getDate()),
    );

    let present = 0,
      absent = 0,
      half = 0,
      late = 0,
      checkedIn = 0,
      counted = 0;

    const daysInMonth = new Date(year, selectedMonth + 1, 0).getDate();

    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(year, selectedMonth, d);
      date.setHours(0, 0, 0, 0);
      if (date > today) break;
      if (joiningMidnight && date < joiningMidnight) continue;
      if (weekOffSet.has(d) || holidaySet.has(d)) continue;

      const isOwnLeave = myOwnAppliedLeaves.some((lv) => {
        const start = lv.startDate || lv.start_date;
        const end = lv.endDate || lv.end_date;
        return start && end && isDateInRange(date, start, end);
      });
      if (isOwnLeave) continue;

      const key = getISTDayKey(date);
      const rec = attendanceMap.get(key);
      const isTodayCell = date.toDateString() === today.toDateString();
      const status = resolveAttendanceStatus(rec, { isToday: isTodayCell });
      if (
        isTodayCell &&
        !status &&
        !isPastShiftEnd(calMeta?.today?.shift?.endTime)
      ) {
        continue; // still pending - shift hasn't ended yet
      }
      counted++;

      if (status === "present") present++;
      else if (status === "absent" || !status) absent++;
      else if (status === "halfday") half++;
      else if (status === "late") late++;
      else if (status === "checkedin") checkedIn++;
    }

    const rate =
      counted > 0 ? Math.round(((present + checkedIn) / counted) * 100) : 0;
    return {
      presentCount: present,
      absentCount: absent,
      halfCount: half,
      lateCount: late,
      checkedInCount: checkedIn,
      attendanceRate: rate,
    };
  }, [attendanceMap, selectedMonth, myOwnAppliedLeaves, joiningDate, calMeta]);

  const allEmployeeLeaves = useMemo(() => {
    if (Array.isArray(histData)) return histData;
    if (Array.isArray(histData?.leaves)) return histData.leaves;
    return [];
  }, [histData]);

  const leaveRows = [
    {
      label: "Earned Leave (EL)",
      availed: lb?.EL?.availed,
      entitled: lb?.EL?.entitled,
      accrued:
        lb?.EL?.accrued != null ? Number(lb.EL.accrued).toFixed(2) : null,
      color: "#730042",
    },
    {
      label: "Sick Leave (SL)",
      availed: lb?.SL?.availed,
      entitled: lb?.SL?.entitled,
      accrued:
        lb?.SL?.accrued != null ? Number(lb.SL.accrued).toFixed(2) : null,
      color: "#1D9E75",
    },
    {
      label: "Paternity Leave (PL)",
      availed: 0,
      entitled: lb?.PL,
      accrued: null,
      color: "#378ADD",
    },
    {
      label: "Maternity Leave (ML)",
      availed: 0,
      entitled: lb?.ML ?? 0,
      accrued: null,
      color: "#BA7517",
    },
  ];

  if (meError)
    return (
      <div
        style={{
          fontFamily: "'DM Sans',sans-serif",
          background: "#f9f8f2",
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
        }}
      >
        <div
          className="md-card"
          style={{ padding: 32, textAlign: "center", maxWidth: 320 }}
        >
          <div style={{ fontSize: 32, marginBottom: 12 }}>⚠️</div>
          <div
            style={{
              fontSize: 14,
              fontWeight: 600,
              marginBottom: 6,
              fontFamily: "'Lora',serif",
            }}
          >
            Failed to load dashboard
          </div>
          <div style={{ fontSize: 12, color: "#b0948a" }}>
            Check your connection or log in again.
          </div>
        </div>
      </div>
    );

  return (
    <div
      className="md-page-container"
      style={{
        fontFamily: "'DM Sans','Segoe UI',sans-serif",
        background: "#f9f8f2",
        minHeight: "100vh",
        color: "#2a1a16",
      }}
    >
      <GlobalStyles />

      <div className="md-header-row">
        <div style={{ minWidth: 0 }}>
          <h1
            style={{
              fontSize: 20,
              fontWeight: 700,
              margin: 0,
              letterSpacing: "-.3px",
              fontFamily: "'Lora',serif",
            }}
          >
            Dashboard
          </h1>
          <p
            style={{
              fontSize: 12,
              color: "#b0948a",
              marginTop: 2,
              fontFamily: "'DM Sans',sans-serif",
            }}
          >
            {manager
              ? `Welcome back, ${manager.f_name} · ${manager.empid}`
              : "Welcome back"}
          </p>
        </div>

        <div className="md-header-actions">
          {manager?.office_location && (
            <div
              style={{
                fontSize: 11,
                color: "#b0948a",
                background: "#fff",
                border: "0.5px solid #ede5e0",
                borderRadius: 20,
                padding: "4px 12px",
                fontFamily: "'DM Sans',sans-serif",
                whiteSpace: "nowrap",
              }}
            >
              📍 {manager.office_location}
            </div>
          )}

          <NotificationBell />

          <div style={{ position: "relative", flexShrink: 0 }}>
            <Avatar
              src={manager?.profile_image}
              initials={meLoading ? "—" : mgrInitials}
              size={38}
              style={{
                boxShadow: "0 2px 8px rgba(115,0,66,0.25)",
                animation: isOnLeaveToday ? "pulse-ring 2s infinite" : "none",
              }}
            />
            {isOnLeaveToday && (
              <div
                style={{
                  position: "absolute",
                  bottom: -2,
                  right: -2,
                  width: 12,
                  height: 12,
                  borderRadius: "50%",
                  background: "#283593",
                  border: "2px solid #f9f8f2",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <span style={{ fontSize: 7 }}>🏖</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <TodayBanner
        isOnLeave={isOnLeaveToday}
        leaveType={todayLeave?.leaveType}
        isCheckedIn={isCheckedIn}
        isCheckedOut={isCheckedOut}
        myAtt={myAtt}
        checkinGate={checkinGate}
        onCheckIn={() => navigate("/mark-attendance")}
        onRecruitment={() => navigate("/manager/recruitment")}
      />

      <div className="md-stats-grid">
        <div className="md-card" style={{ animationDelay: ".05s" }}>
          <CardAccent color="#730042" />
          <div style={{ padding: "16px 18px 14px" }}>
            <div
              style={{
                fontSize: 11,
                color: "#b0948a",
                fontWeight: 500,
                letterSpacing: ".3px",
                marginBottom: 10,
                fontFamily: "'DM Sans',sans-serif",
              }}
            >
              Manager
            </div>
            {meLoading ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Skeleton w={44} h={44} radius={22} />
                  <div
                    style={{
                      flex: 1,
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                    }}
                  >
                    <Skeleton h={16} w="70%" />
                    <Skeleton h={12} w="50%" />
                  </div>
                </div>
                <Skeleton h={20} w="60%" />
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    marginBottom: 10,
                  }}
                >
                  <Avatar
                    src={manager?.profile_image}
                    initials={mgrInitials}
                    size={44}
                    radius={12}
                    style={{ boxShadow: "0 3px 10px rgba(115,0,66,0.22)" }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 14,
                        fontWeight: 600,
                        lineHeight: 1.25,
                        fontFamily: "'Lora',serif",
                      }}
                    >
                      {fullName}
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: "#b0948a",
                        textTransform: "capitalize",
                        marginTop: 2,
                      }}
                    >
                      {manager?.designation ?? "—"}
                    </div>
                  </div>
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 5,
                    flexWrap: "wrap",
                  }}
                >
                  <Badge variant="brand">{manager?.empid ?? "—"}</Badge>
                  <Badge variant="green">Active</Badge>
                  <Badge variant="blue">
                    {getDeptFullForm(manager?.department)}
                  </Badge>
                </div>
                <div
                  style={{
                    marginTop: 10,
                    paddingTop: 10,
                    borderTop: "0.5px solid #ede5e0",
                    display: "flex",
                    flexDirection: "column",
                    gap: 3,
                  }}
                >
                  <div
                    style={{
                      fontSize: 10,
                      color: "#b0948a",
                      fontFamily: "'DM Sans',sans-serif",
                      wordBreak: "break-word",
                    }}
                  >
                    📧 {manager?.work_email ?? "—"}
                  </div>
                  <div
                    style={{
                      fontSize: 10,
                      color: "#b0948a",
                      fontFamily: "'DM Sans',sans-serif",
                    }}
                  >
                    📞 {manager?.personal_contact ?? "—"}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <DOJCard joiningDate={joiningDate} />

        <div className="md-card" style={{ animationDelay: ".1s" }}>
          <CardAccent color="#1D9E75" />
          <div style={{ padding: "16px 18px 14px" }}>
            <div
              style={{
                fontSize: 11,
                color: "#b0948a",
                fontWeight: 500,
                letterSpacing: ".3px",
                marginBottom: 10,
                fontFamily: "'DM Sans',sans-serif",
              }}
            >
              Leave overview
            </div>
            {meLoading ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <Skeleton h={30} w="50%" />
                <Skeleton h={14} w="80%" />
                <Skeleton h={14} w="60%" />
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                    gap: 6,
                    marginBottom: 4,
                    flexWrap: "wrap",
                  }}
                >
                  <span
                    style={{
                      fontSize: 28,
                      fontWeight: 700,
                      color: "#1D9E75",
                      lineHeight: 1,
                      fontFamily: "'Lora',serif",
                    }}
                  >
                    {(lb?.EL?.entitled ?? 0) - (lb?.EL?.availed ?? 0)}
                  </span>
                  <span
                    style={{
                      fontSize: 12,
                      color: "#b0948a",
                      fontFamily: "'DM Sans',sans-serif",
                    }}
                  >
                    EL remaining
                  </span>
                </div>
                <div
                  style={{
                    fontSize: 11,
                    color: "#b0948a",
                    marginBottom: 10,
                    fontFamily: "'DM Sans',sans-serif",
                  }}
                >
                  Accrued this month:{" "}
                  <strong style={{ color: "#2a1a16" }}>
                    {lb?.EL?.accrued != null
                      ? Number(lb.EL.accrued).toFixed(2)
                      : 0}{" "}
                    days
                  </strong>
                </div>
                {isOnLeaveToday && (
                  <div
                    style={{
                      background: "#e8eaf6",
                      borderRadius: 8,
                      padding: "6px 10px",
                      fontSize: 11,
                      color: "#283593",
                      fontWeight: 600,
                      marginBottom: 8,
                      fontFamily: "'DM Sans',sans-serif",
                    }}
                  >
                    🏖️ Currently on leave
                  </div>
                )}
                <SegBar
                  segments={[
                    {
                      pct: (lb?.EL?.entitled ?? 18) - (lb?.EL?.availed ?? 0),
                      color: "#1D9E75",
                      label: `EL (${(lb?.EL?.entitled ?? 18) - (lb?.EL?.availed ?? 0)} left)`,
                    },
                    {
                      pct: (lb?.SL?.entitled ?? 12) - (lb?.SL?.availed ?? 0),
                      color: "#378ADD",
                      label: `SL (${(lb?.SL?.entitled ?? 12) - (lb?.SL?.availed ?? 0)} left)`,
                    },
                    {
                      pct: lb?.PL ?? 0,
                      color: "#BA7517",
                      label: `PL (${lb?.PL ?? 0})`,
                    },
                  ]}
                />
              </>
            )}
          </div>
        </div>

        <div
          className="md-card"
          style={{
            animationDelay: ".15s",
            background: "#730042",
            border: "0.5px solid #5a0033",
          }}
        >
          <div
            style={{
              position: "absolute",
              top: -20,
              right: -20,
              width: 80,
              height: 80,
              borderRadius: "50%",
              background: "rgba(255,255,255,0.06)",
            }}
          />
          <div
            style={{
              position: "absolute",
              bottom: -10,
              left: -10,
              width: 60,
              height: 60,
              borderRadius: "50%",
              background: "rgba(255,255,255,0.04)",
            }}
          />
          <div style={{ padding: "16px 18px" }}>
            <div
              style={{
                fontSize: 11,
                color: "rgba(249,248,242,0.6)",
                fontWeight: 500,
                letterSpacing: ".3px",
                marginBottom: 10,
                fontFamily: "'DM Sans',sans-serif",
              }}
            >
              Reporting to
            </div>
            {meLoading ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <Skeleton h={18} w="60%" radius={4} />
                <Skeleton h={14} w="80%" radius={4} />
              </div>
            ) : reportingManager ? (
              <>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    marginBottom: 12,
                  }}
                >
                  <Avatar
                    src={reportingManager.profile_image}
                    initials={getInitials(
                      reportingManager.f_name,
                      reportingManager.l_name,
                    )}
                    size={42}
                    style={{ background: "rgba(249,248,242,0.15)" }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 14,
                        fontWeight: 600,
                        color: "#f9f8f2",
                        fontFamily: "'Lora',serif",
                      }}
                    >
                      {reportingManager.f_name} {reportingManager.l_name}
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: "rgba(249,248,242,0.6)",
                        marginTop: 2,
                        fontFamily: "'DM Sans',sans-serif",
                      }}
                    >
                      {getRoleFullForm(reportingManager.role) ??
                        (reportingManager.model === "Admin"
                          ? "Admin"
                          : "Manager")}
                    </div>
                  </div>
                </div>
                <div
                  style={{
                    height: "0.5px",
                    background: "rgba(249,248,242,0.15)",
                    marginBottom: 10,
                  }}
                />
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 11,
                    fontFamily: "'DM Sans',sans-serif",
                  }}
                >
                  <span style={{ color: "rgba(249,248,242,0.5)" }}>
                    {reportingManager.model === "Admin"
                      ? "Admin ID"
                      : "Manager ID"}
                  </span>
                  <span
                    style={{ fontWeight: 500, color: "rgba(249,248,242,0.7)" }}
                  >
                    {reportingManager.empid ?? "—"}
                  </span>
                </div>
                <div style={{ marginTop: 8 }}>
                  <div
                    style={{
                      fontSize: 10,
                      color: "rgba(249,248,242,0.4)",
                      fontFamily: "'DM Sans',sans-serif",
                      marginBottom: 2,
                    }}
                  >
                    Work email
                  </div>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 500,
                      color: "rgba(249,248,242,0.6)",
                      wordBreak: "break-word",
                      fontFamily: "'DM Sans',sans-serif",
                    }}
                  >
                    {reportingManager.work_email ?? "—"}
                  </div>
                </div>
              </>
            ) : (
              <div
                style={{
                  fontSize: 12,
                  color: "rgba(249,248,242,0.6)",
                  fontFamily: "'DM Sans',sans-serif",
                }}
              >
                No reporting manager assigned
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="md-two-col-grid">
        <div className="md-card" style={{ animationDelay: ".2s" }}>
          <div
            style={{
              padding: "14px 18px 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderBottom: "0.5px solid #ede5e0",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                fontFamily: "'DM Sans',sans-serif",
              }}
            >
              My Attendance
            </span>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              {attLoading && (
                <span
                  style={{
                    fontSize: 10,
                    color: "#b0948a",
                    fontFamily: "'DM Sans',sans-serif",
                  }}
                >
                  Loading…
                </span>
              )}
              {isOnLeaveToday && <Badge variant="blue">On Leave Today</Badge>}
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                style={{
                  fontFamily: "'DM Sans',sans-serif",
                  fontSize: 11,
                  color: "#b0948a",
                  background: "#f9f8f2",
                  border: "0.5px solid #ede5e0",
                  borderRadius: 6,
                  padding: "3px 7px",
                  cursor: "pointer",
                  maxWidth: "100%",
                }}
              >
                {MONTHS.map((m, i) => (
                  <option key={i} value={i}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {joiningDate && (
            <div
              style={{
                padding: "6px 14px 0",
                display: "flex",
                alignItems: "center",
                gap: 6,
                flexWrap: "wrap",
              }}
            >
              <div
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 2,
                  background: "#378ADD",
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: 10,
                  color: "#b0948a",
                  fontFamily: "'DM Sans',sans-serif",
                }}
              >
                Joined: {fmtDate(joiningDate)} · Days before this are not
                counted
              </span>
            </div>
          )}

          <div style={{ padding: "8px 14px 0" }}>
            <Calendar
              month={selectedMonth}
              joiningDate={joiningDate}
              attendanceMap={attendanceMap}
              myApprovedLeaves={myOwnAppliedLeaves}
              holidays={calMeta?.holidays ?? []}
              weekOffDates={calMeta?.weekOffDates ?? []}
              todayShiftEnd={calMeta?.today?.shift?.endTime ?? null}
            />
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(6,1fr)",
              borderTop: "0.5px solid #f0e8e4",
              marginTop: 12,
            }}
          >
            {[
              [presentCount, "#730042", "Present"],
              [absentCount, "#E24B4A", "Absent"],
              [halfCount, "#BA7517", "Half Day"],
              [lateCount, "#e65100", "Late"],
              [checkedInCount, "#1D9E75", "Active Now"],
              [`${attendanceRate}%`, "#378ADD", "Rate"],
            ].map(([v, c, l]) => (
              <div
                key={l}
                style={{
                  padding: "10px 4px",
                  textAlign: "center",
                  borderRight: "0.5px solid #f0e8e4",
                }}
              >
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 700,
                    color: c,
                    fontFamily: "'Lora',serif",
                  }}
                >
                  {v}
                </div>
                <div
                  style={{
                    fontSize: 10,
                    color: "#b0948a",
                    marginTop: 2,
                    fontFamily: "'DM Sans',sans-serif",
                  }}
                >
                  {l}
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
              padding: "10px 14px 14px",
              borderTop: "0.5px solid #f0e8e4",
            }}
          >
            {[
              ["#730042", "Present"],
              ["#E24B4A", "Absent"],
              ["#f57f17", "Half day"],
              ["#e65100", "Late"],
              ["#1D9E75", "Checked in"],
              ["#283593", "My leave"],
              [HOLIDAY_COLOR, "Holiday"],
              [WEEK_OFF_COLOR, "Week off"],
              ["#ede5e0", "Before joining"],
            ].map(([c, l]) => (
              <div
                key={l}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 10,
                  color: "#b0948a",
                  fontFamily: "'DM Sans',sans-serif",
                }}
              >
                <div
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 2,
                    background: c,
                  }}
                />
                {l}
              </div>
            ))}
          </div>
        </div>

        <div className="md-card" style={{ animationDelay: ".25s" }}>
          <CardAccent color="#BA7517" />
          <div
            style={{
              padding: "14px 18px 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderBottom: "0.5px solid #ede5e0",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                fontFamily: "'DM Sans',sans-serif",
              }}
            >
              Announcements
            </span>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                flexWrap: "wrap",
              }}
            >
              {announcements.filter((a) => a.priority === "high").length >
                0 && (
                <Badge variant="red">
                  {announcements.filter((a) => a.priority === "high").length}{" "}
                  urgent
                </Badge>
              )}
              <span
                style={{
                  fontSize: 11,
                  color: "#b0948a",
                  fontFamily: "'DM Sans',sans-serif",
                }}
              >
                {announcements.length}
              </span>
            </div>
          </div>
          <div style={{ padding: "0 18px", overflowY: "auto", maxHeight: 320 }}>
            {annLoading ? (
              [1, 2, 3].map((i) => (
                <div
                  key={i}
                  style={{
                    padding: "12px 0",
                    borderBottom: "0.5px solid #f0e8e4",
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  <Skeleton h={12} w="65%" />
                  <Skeleton h={10} w="90%" />
                  <Skeleton h={10} w="40%" />
                </div>
              ))
            ) : announcements.length > 0 ? (
              [...announcements]
                .sort(
                  (a, b) =>
                    (({ high: 0, medium: 1, low: 2 })[a.priority] ?? 3) -
                    ({ high: 0, medium: 1, low: 2 }[b.priority] ?? 3),
                )
                .map((a) => <AnnouncementItem key={a._id} ann={a} />)
            ) : (
              <div
                style={{
                  padding: "24px 0",
                  textAlign: "center",
                  fontSize: 12,
                  color: "#b0948a",
                  fontFamily: "'DM Sans',sans-serif",
                }}
              >
                No announcements
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="md-three-col-grid">
        <div className="md-card" style={{ animationDelay: ".3s" }}>
          <CardAccent color="#730042" />
          <div
            style={{
              padding: "14px 18px 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderBottom: "0.5px solid #ede5e0",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                fontFamily: "'DM Sans',sans-serif",
              }}
            >
              Manager profile
            </span>
            <Badge variant="brand">
              {getRoleFullForm(manager?.role) ?? "Manager"}
            </Badge>
          </div>
          <div
            style={{
              padding: "14px 18px",
              display: "flex",
              alignItems: "center",
              gap: 14,
              borderBottom: "0.5px solid #ede5e0",
              flexWrap: "wrap",
            }}
          >
            <Avatar
              src={manager?.profile_image}
              initials={meLoading ? "—" : mgrInitials}
              size={52}
              radius={14}
              style={{ boxShadow: "0 4px 14px rgba(115,0,66,0.22)" }}
            />
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 16,
                  fontWeight: 700,
                  fontFamily: "'Lora',serif",
                }}
              >
                {meLoading ? <Skeleton w={120} h={18} /> : fullName}
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: "#b0948a",
                  textTransform: "capitalize",
                  fontFamily: "'DM Sans',sans-serif",
                }}
              >
                {meLoading ? (
                  <Skeleton w={90} h={14} />
                ) : (
                  (manager?.designation ?? "—")
                )}
              </div>
              <div
                style={{
                  marginTop: 5,
                  display: "flex",
                  gap: 5,
                  flexWrap: "wrap",
                }}
              >
                <Badge variant="green">Active</Badge>
                <Badge variant="blue">{manager?.empid ?? "—"}</Badge>
                {reviews.length > 0 && (
                  <StarRating
                    rating={
                      reviews.reduce((s, r) => s + (r.overallScore || 0), 0) /
                      reviews.length /
                      2
                    }
                    size={12}
                  />
                )}
              </div>
            </div>
          </div>
          <div className="md-info-grid">
            <InfoField
              label="Work email"
              value={manager?.work_email}
              loading={meLoading}
            />
            <InfoField
              label="Department"
              value={getDeptFullForm(manager?.department)}
              loading={meLoading}
            />
            <InfoField
              label="Office"
              value={manager?.office_location}
              loading={meLoading}
            />
            <InfoField
              label="Gender"
              value={manager?.gender}
              loading={meLoading}
            />
            <InfoField
              label="Marital status"
              value={manager?.marital_status}
              loading={meLoading}
            />
            <InfoField
              label="Contact"
              value={manager?.personal_contact}
              loading={meLoading}
            />
            <InfoField
              label="Emergency contact"
              value={manager?.e_contact}
              loading={meLoading}
            />
            <InfoField
              label="Role"
              value={getRoleFullForm(manager?.role)}
              loading={meLoading}
            />
            <InfoField
              label="Member since"
              value={joiningDate ? fmtDate(joiningDate) : null}
              loading={meLoading}
            />
          </div>
        </div>

        <div className="md-card" style={{ animationDelay: ".35s" }}>
          <CardAccent color="#1D9E75" />
          <div
            style={{
              padding: "14px 18px 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderBottom: "0.5px solid #ede5e0",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                fontFamily: "'DM Sans',sans-serif",
              }}
            >
              Leave balance
            </span>
            <span
              style={{
                fontSize: 10,
                color: "#b0948a",
                fontFamily: "'DM Sans',sans-serif",
              }}
            >
              FY 2025–26
            </span>
          </div>
          <div style={{ padding: "0 18px 4px" }}>
            {meLoading
              ? [1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    style={{
                      padding: "12px 0",
                      borderBottom: "0.5px solid #ede5e0",
                    }}
                  >
                    <Skeleton h={40} />
                  </div>
                ))
              : leaveRows.map((row, i) => <LeaveRow key={i} {...row} />)}
          </div>
          {!meLoading && lb && (
            <div
              style={{
                margin: "0 18px 14px",
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              {[
                ["LWP used", lb.lwp ?? 0],
                ["PBC", lb.pbc ?? 0],
              ].map(([l, v]) => (
                <div
                  key={l}
                  style={{
                    background: "#f9f8f2",
                    border: "0.5px solid #ede5e0",
                    borderRadius: 8,
                    padding: "6px 10px",
                    fontSize: 11,
                    fontFamily: "'DM Sans',sans-serif",
                  }}
                >
                  <span style={{ color: "#b0948a" }}>{l} </span>
                  <strong style={{ color: "#2a1a16" }}>{v}</strong>
                </div>
              ))}
              {lb.lastAccrualDate && (
                <div
                  style={{
                    background: "#f9f8f2",
                    border: "0.5px solid #ede5e0",
                    borderRadius: 8,
                    padding: "6px 10px",
                    fontSize: 11,
                    fontFamily: "'DM Sans',sans-serif",
                  }}
                >
                  <span style={{ color: "#b0948a" }}>Last accrual </span>
                  <strong style={{ color: "#2a1a16" }}>
                    {new Date(lb.lastAccrualDate).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                    })}
                  </strong>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="md-card" style={{ animationDelay: ".4s" }}>
          <CardAccent color="#e8b84b" />
          <div
            style={{
              padding: "14px 18px 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderBottom: "0.5px solid #ede5e0",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                fontFamily: "'DM Sans',sans-serif",
              }}
            >
              Reviews Given
            </span>
            {reviews.length > 0 && (
              <Badge variant="amber">{reviews.length} total</Badge>
            )}
          </div>
          <ReviewCard reviews={reviews} loading={meLoading} />
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <MyAssetsWidget
          useMyAssets={useGetMyAssetsManager}
          title="My Assets"
          accent="#2563eb"
        />
      </div>
    </div>
  );
}
