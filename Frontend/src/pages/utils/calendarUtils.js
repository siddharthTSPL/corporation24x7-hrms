// One place for calendar rules, so every calendar in the app looks the same.
// To change a color or the week order, change it here only.

// Week starts on Monday.
export const WEEK_DAYS_LETTER = ["M", "T", "W", "T", "F", "S", "S"];

// How many empty boxes come before the 1st of the month.
// getDay() gives Sunday = 0 ... Saturday = 6.
// (day + 6) % 7 changes that to Monday = 0 ... Sunday = 6.
export const mondayOffset = (date) => (date.getDay() + 6) % 7;

// Colors for non-working days (brand pink and the project's slate gray).
export const HOLIDAY_COLOR = "#CD166E";
export const WEEK_OFF_COLOR = "#64748b";
export const WEEK_OFF_BG = "#e2e8f0"; // same as Tailwind bg-slate-200

// Leave codes from the backend, turned into short and full names.
export const LEAVE_NAMES = {
  el: "EL (Earned Leave)",
  sl: "SL (Sick Leave)",
  cl: "CL (Casual Leave)",
  pl: "PL (Paternity Leave)",
  ml: "ML (Maternity Leave)",
  lwp: "LWP (Leave Without Pay)",
  comp_off: "Comp Off",
  half_day_el: "EL (Earned Leave)",
  half_day_sl: "SL (Sick Leave)",
};

// Hover text for a day with approved leave, e.g. "Absent · SL (Sick Leave)".
export const leaveDayText = (leaveType, isFuture) => {
  const name = LEAVE_NAMES[leaveType] || leaveType || "Leave";
  if (String(leaveType).startsWith("half_day")) return `Half day · ${name}`;
  return `${isFuture ? "Leave" : "Absent"} · ${name}`;
};
