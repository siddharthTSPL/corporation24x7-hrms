import React, { useEffect, useRef, useState } from "react";
import { FaCalendarAlt } from "react-icons/fa";
import { WEEK_DAYS_LETTER, mondayOffset } from "../utils/calendarUtils";

// Date -> "YYYY-MM-DD" using the local calendar date.
const toKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// The Monday of the week that contains this date.
const mondayKey = (d) =>
  toKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - mondayOffset(d)));

const arrow =
  "bg-white border border-gray-300 rounded-md px-2.5 py-1.5 text-gray-500 hover:text-gray-900 hover:bg-gray-50 text-[14px] shrink-0";

// weekStart: Monday of the shown week ("YYYY-MM-DD")
// onChange:  called with the Monday of the week the user picked
export default function WeekPicker({ weekStart, onChange }) {
  const start = new Date(`${weekStart}T00:00:00`);
  const end = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() + 6,
  );
  const label = (d) =>
    d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(start); // month shown in the popup
  const boxRef = useRef(null);

  // Close the popup on a click outside or on Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (e) =>
      !boxRef.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const year = month.getFullYear();
  const m = month.getMonth();
  const blanks = mondayOffset(new Date(year, m, 1));
  const totalDays = new Date(year, m + 1, 0).getDate();

  const moveWeek = (n) =>
    onChange(
      toKey(
        new Date(
          start.getFullYear(),
          start.getMonth(),
          start.getDate() + n * 7,
        ),
      ),
    );
  const pick = (date) => {
    onChange(mondayKey(date));
    setOpen(false);
  };

  return (
    <div ref={boxRef} className="relative flex items-center gap-2 flex-wrap">
      <button
        type="button"
        aria-label="Previous week"
        onClick={() => moveWeek(-1)}
        className={arrow}
      >
        ‹
      </button>
      <button
        type="button"
        onClick={() => {
          setMonth(start);
          setOpen(!open);
        }}
        aria-expanded={open}
        className="flex items-center gap-2 bg-white border border-gray-300 rounded-md px-3 py-1.5 text-[13px] font-semibold text-gray-700 hover:border-[#730042]"
      >
        <FaCalendarAlt className="text-[#730042]" />
        {label(start)} – {label(end)}
      </button>
      <button
        type="button"
        aria-label="Next week"
        onClick={() => moveWeek(1)}
        className={arrow}
      >
        ›
      </button>
      <button
        type="button"
        onClick={() => pick(new Date())}
        className="text-[12px] font-semibold text-[#730042] px-2 py-1.5 hover:underline"
      >
        This week
      </button>

      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 w-64 rounded-xl border border-gray-200 bg-white p-3 shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => setMonth(new Date(year, m - 1, 1))}
              className={arrow}
            >
              ‹
            </button>
            <span className="text-[13px] font-semibold text-gray-900">
              {month.toLocaleDateString("en-IN", {
                month: "long",
                year: "numeric",
              })}
            </span>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => setMonth(new Date(year, m + 1, 1))}
              className={arrow}
            >
              ›
            </button>
          </div>
          <div className="grid grid-cols-7 gap-y-0.5 text-center text-[11px]">
            {WEEK_DAYS_LETTER.map((d, i) => (
              <span key={i} className="py-1 font-semibold text-gray-400">
                {d}
              </span>
            ))}
            {Array.from({ length: blanks }, (_, i) => (
              <span key={`blank-${i}`} />
            ))}
            {Array.from({ length: totalDays }, (_, i) => {
              const date = new Date(year, m, i + 1);
              const inWeek = mondayKey(date) === weekStart;
              const weekend = mondayOffset(date) > 4;
              return (
                <button
                  type="button"
                  key={i}
                  onClick={() => pick(date)}
                  /* Sat/Sun are checked first, so they stay gray even in the selected week. */
                  className={`h-8 ${
                    weekend
                      ? `bg-slate-300 text-slate-700 hover:bg-slate-400 ${inWeek ? "font-semibold" : ""}`
                      : inWeek
                        ? "bg-[#730042] font-semibold text-white"
                        : "text-gray-800 hover:bg-gray-100"
                  }`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
