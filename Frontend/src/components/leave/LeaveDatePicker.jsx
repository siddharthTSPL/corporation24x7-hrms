import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCalendarMeta } from "../../auth/server-state/attendance/attendance.hook";

/**
 * Calendar date picker for leave / WFH forms.
 *  - week starts on Monday
 *  - Saturday, Sunday and company holidays are shown in red and cannot be selected
 *    (holidays come from the same calendar-meta API the attendance calendar uses)
 *  - past dates are selectable (only `min` / `max`, when given, disable dates)
 *  - value / onChange use "YYYY-MM-DD" strings (onChange receives the string, not an event)
 *
 * Props: value, onChange(valueString), min, max, placeholder, className, style, disabled
 */

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]; // Monday first
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const RED = "#DC2626";
const MAROON = "#6B1A4A";

const pad = (n) => String(n).padStart(2, "0");
const toStr = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null;
};
const fmtDisplay = (s) => {
  const p = parse(s);
  return p ? `${pad(p.d)}-${pad(p.m + 1)}-${p.y}` : "";
};
// 0 = Monday ... 6 = Sunday
const mondayIndex = (y, m, d) => (new Date(y, m, d).getDay() + 6) % 7;
export const isWeekendStr = (s) => {
  const p = parse(s);
  return !!p && mondayIndex(p.y, p.m, p.d) >= 5;
};
const todayParts = () => {
  const n = new Date();
  return { y: n.getFullYear(), m: n.getMonth(), d: n.getDate() };
};

const navBtn = {
  width: 30, height: 30, borderRadius: 8, border: "1px solid #E8DDF3",
  background: "#fff", color: "#6B1A4A", fontSize: 18, lineHeight: 1, cursor: "pointer",
};
const selStyle = {
  border: "1px solid #E8DDF3", borderRadius: 8, padding: "4px 6px",
  fontSize: 12, fontWeight: 600, color: "#1C1028", background: "#fff",
};
const linkBtn = {
  background: "none", border: "none", color: "#6B1A4A", fontWeight: 600,
  fontSize: 12, cursor: "pointer", padding: "4px 6px",
};

/** The popover body. Its own component so the holiday query only runs while the picker is open. */
function PickerPanel({ value, min, max, onPick }) {
  const today = todayParts();
  const [view, setView] = useState(() => {
    const base = parse(value) || today;
    return { y: base.y, m: base.m };
  });

  // holidays of the month being viewed (same endpoint as the attendance calendar)
  const { data: calMeta } = useCalendarMeta(view.m, view.y);
  const holidayMap = useMemo(() => {
    const map = new Map(); // "YYYY-MM-DD" -> holiday name
    (calMeta?.holidays ?? []).forEach((h) => {
      const d = new Date(h.date);
      if (Number.isNaN(d.getTime())) return;
      map.set(toStr(d.getFullYear(), d.getMonth(), d.getDate()), h.name || "Holiday");
    });
    return map;
  }, [calMeta]);

  const cells = useMemo(() => {
    const first = mondayIndex(view.y, view.m, 1);
    const count = new Date(view.y, view.m + 1, 0).getDate();
    const out = Array(first).fill(null);
    for (let d = 1; d <= count; d++) out.push(d);
    return out;
  }, [view]);

  const outOfRange = (str) => (min && str < min) || (max && str > max);
  const shift = (delta) =>
    setView((v) => {
      const d = new Date(v.y, v.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });

  const todayStr = toStr(today.y, today.m, today.d);
  const todayBlocked = isWeekendStr(todayStr) || holidayMap.has(todayStr) || outOfRange(todayStr);
  const years = [];
  for (let y = today.y - 5; y <= today.y + 5; y++) years.push(y);
  const yearList = years.includes(view.y) ? years : [...years, view.y].sort();

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
        <button type="button" onClick={() => shift(-1)} aria-label="Previous month" style={navBtn}>‹</button>
        <div style={{ flex: 1, display: "flex", gap: 4, justifyContent: "center" }}>
          <select value={view.m} onChange={(e) => setView((v) => ({ ...v, m: +e.target.value }))} style={selStyle}>
            {MONTHS.map((n, i) => (
              <option key={n} value={i}>{n}</option>
            ))}
          </select>
          <select value={view.y} onChange={(e) => setView((v) => ({ ...v, y: +e.target.value }))} style={selStyle}>
            {yearList.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <button type="button" onClick={() => shift(1)} aria-label="Next month" style={navBtn}>›</button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", textAlign: "center", marginBottom: 2 }}>
        {WEEKDAYS.map((w, i) => (
          <div key={w} style={{ fontSize: 11, fontWeight: 700, padding: "4px 0", color: i >= 5 ? RED : "#4A3860" }}>
            {w}
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 }}>
        {cells.map((d, i) => {
          if (!d) return <div key={`b${i}`} />;
          const str = toStr(view.y, view.m, d);
          const weekend = i % 7 >= 5; // grid starts on Monday
          const holidayName = holidayMap.get(str);
          const off = weekend || !!holidayName; // red + not selectable
          const blocked = off || outOfRange(str);
          const isSel = value === str;
          const isToday = str === todayStr;
          return (
            <button
              key={str}
              type="button"
              disabled={blocked}
              title={
                holidayName
                  ? `Holiday: ${holidayName} - leave cannot be applied`
                  : weekend
                    ? "Weekend - leave cannot be applied"
                    : undefined
              }
              onClick={() => onPick(str)}
              style={{
                height: 34,
                borderRadius: 9,
                border: isToday && !isSel ? `1.5px solid ${MAROON}` : "1.5px solid transparent",
                background: isSel ? MAROON : off ? "#FEF2F2" : "transparent",
                color: isSel ? "#fff" : off ? RED : blocked ? "#C9BFD6" : "#1C1028",
                fontSize: 12.5,
                fontWeight: isSel || isToday || holidayName ? 700 : 500,
                cursor: blocked ? "not-allowed" : "pointer",
                opacity: off ? 0.9 : 1,
                position: "relative",
              }}
            >
              {d}
              {holidayName && (
                <span
                  style={{
                    position: "absolute", bottom: 3, left: "50%", transform: "translateX(-50%)",
                    width: 4, height: 4, borderRadius: "50%", background: RED,
                  }}
                />
              )}
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, paddingTop: 8, borderTop: "1px dashed #EDE6F5" }}>
        <button type="button" onClick={() => onPick("")} style={linkBtn}>Clear</button>
        <button
          type="button"
          disabled={todayBlocked}
          onClick={() => onPick(todayStr)}
          style={{ ...linkBtn, opacity: todayBlocked ? 0.4 : 1, cursor: todayBlocked ? "not-allowed" : "pointer" }}
        >
          Today
        </button>
      </div>
      <div style={{ fontSize: 10, color: RED, marginTop: 6 }}>
        Weekends and holidays (red) are off - leave cannot be applied.
      </div>
    </>
  );
}

export default function LeaveDatePicker({
  value,
  onChange,
  min,
  max,
  placeholder = "dd-mm-yyyy",
  className = "",
  style,
  disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null);
  const panelRef = useRef(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const width = Math.min(300, window.innerWidth - 16);
    const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
    const spaceBelow = window.innerHeight - r.bottom - 10;
    const above = spaceBelow < 360 && r.top > spaceBelow;
    setPos({
      left,
      width,
      top: above ? undefined : r.bottom + 6,
      bottom: above ? window.innerHeight - r.top + 6 : undefined,
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (panelRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    const onScroll = (e) => {
      if (panelRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const close = () => setOpen(false);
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

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`${className} flex items-center justify-between text-left`}
        style={{ cursor: disabled ? "not-allowed" : "pointer", ...style }}
      >
        <span style={{ color: value ? "inherit" : "#9B8BAE" }}>
          {value ? fmtDisplay(value) : placeholder}
        </span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginLeft: 8, opacity: 0.7 }}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            style={{
              position: "fixed",
              zIndex: 10000,
              left: pos.left,
              top: pos.top,
              bottom: pos.bottom,
              width: pos.width,
              background: "#fff",
              border: "1px solid #E8DDF3",
              borderRadius: 14,
              boxShadow: "0 12px 40px rgba(80,40,100,0.22)",
              padding: 12,
              fontFamily: "'DM Sans',sans-serif",
            }}
          >
            <PickerPanel
              value={value}
              min={min}
              max={max}
              onPick={(str) => {
                onChange?.(str);
                setOpen(false);
              }}
            />
          </div>,
          document.body,
        )}
    </>
  );
}   