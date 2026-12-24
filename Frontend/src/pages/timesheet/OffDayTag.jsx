import React from "react";

// A day is "off" when the backend marks it as a company holiday or the
// employee's week-off. Those days are paid automatically, so no time entry /
// timer is allowed on them - the UI shows this tag instead of "+ Add".
export const isOffDay = (info) =>
  !!info && (info.dayType === "holiday" || info.dayType === "week_off");

// Saturday or Sunday? getUTCDay(): Sunday = 0, Saturday = 6.
const isWeekend = (iso) =>
  [0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay());

// Which color a day gets: "holiday", "week_off" or nothing (working day).
// Sat/Sun get the week-off color even if the backend did not mark them.
// This changes only the color, not whether time can be logged.
const colorType = (info, iso) => {
  if (isOffDay(info)) return info.dayType;
  return isWeekend(iso) ? "week_off" : "";
};

// Fills a whole day column. "!" means important: it beats the "today" background.
export const offDayBg = (info, iso) => {
  const type = colorType(info, iso);
  if (type === "holiday") return "!bg-[#CD166E]";
  if (type === "week_off")
    return "!bg-slate-300 [&>button]:!text-slate-700 [&>button]:!border-slate-500";
  return "";
};

// Text color for the day name and date, so they stay readable on that fill.
export const offDayHeaderText = (info, iso) => {
  const type = colorType(info, iso);
  if (type === "holiday") return "[&_*]:!text-white";
  if (type === "week_off") return "[&_*]:!text-slate-700";
  return "";
};

// Same, for the mobile layout where the day name is in the first row of the card.
export const offDayMobileText = (info, iso) => {
  const type = colorType(info, iso);
  if (type === "holiday") return "[&>div:first-child_*]:!text-white";
  if (type === "week_off") return "[&>div:first-child_*]:!text-slate-700";
  return "";
};

export function OffDayTag({ info, className = "", plain = false }) {
  if (!isOffDay(info)) return null;
  const isHoliday = info.dayType === "holiday";
  const label = isHoliday ? "Holiday" : "Week Off";
  const title =
    isHoliday && info.holidayName
      ? `${info.holidayName} - paid automatically`
      : `${label} - paid automatically`;
  // "plain" = text only, no box. Used on the colored columns of the week grid.
  if (plain) {
    return (
      <div
        title={title}
        className={`w-full min-w-0 text-center text-[11px] sm:text-[12px] font-bold ${
          isHoliday ? "text-white" : "text-slate-700"
        } ${className}`}
      >
        <div className="truncate">{label}</div>
        {isHoliday && info.holidayName && (
          <div className="truncate text-[10px] font-medium">
            {info.holidayName}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      title={title}
      className={`w-full rounded-lg px-2 py-1.5 text-center text-[10px] sm:text-[11px] font-bold border min-w-0 ${
        isHoliday
          ? "bg-[#CD166E] text-white border-white/40"
          : "bg-slate-200 text-slate-600 border-slate-300"
      } ${className}`}
    >
      <div className="truncate">{label}</div>
      {isHoliday && info.holidayName && (
        <div className="truncate text-[9px] font-semibold opacity-80">
          {info.holidayName}
        </div>
      )}
      <div className="text-[9px] font-semibold opacity-70">Paid</div>
    </div>
  );
}

// Shown inside the "Log Time" modal when the chosen date is a holiday / week off.
export function OffDayNotice({ status }) {
  if (!isOffDay(status)) return null;
  const isHoliday = status.dayType === "holiday";
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] font-semibold text-amber-800">
      {isHoliday
        ? `This date is a holiday${status.holidayName ? ` (${status.holidayName})` : ""}.`
        : "This date is a week off."}{" "}
      It is paid automatically - time can't be logged on it.
    </div>
  );
}
