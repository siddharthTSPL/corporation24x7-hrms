const mongoose = require("mongoose");
const Attendance = require("../Models/attendance.model");
const Leave = require("../Models/leave.model");
const ManagerLeave = require("../Models/maleave.model");
const AdminLeave = require("../Models/adleave.model");
const User = require("../Models/user.model");
const Manager = require("../Models/manager.model");
const Admin = require("../Models/Admin.model");
const Fnf = require("../Models/Fnf.model");
const { classifyNonWorkingDay, startOfDay } = require("../automatic/weekoffcalendar");
const { toISTKey } = require("./Istdate.utils");
const TimeLog = require("../Models/Timelog.model");
const Timesheet = require("../Models/Timesheet.model");
const PayrollPolicy = require("../Models/payrollpolicy.model");
const { shapeSyncConfig } = require("./Timesheetovertime.utils");
// Same 85% / 50% rule payroll uses for timesheet-basis employees.
const { classifyDay } = require("./Timesheetattendance.utils");
// NOTE: keep this require string identical to the one used by
// automatic/Marknoshowabsent.js (same file on disk).
const { isDateInLwpPortion } = require("./Leavelwpday.utils");

const ROLE_CONFIG = {
  employee: {
    Model: User, onModel: "User", LeaveModel: Leave, leaveField: "employee",
    approved: ["approved_manager", "approved_reporting_manager", "approved_admin", "approved_superadmin"],
  },
  manager: {
    Model: Manager, onModel: "Manager", LeaveModel: ManagerLeave, leaveField: "manager",
    approved: ["approved_reporting_manager", "approved_admin", "approved_superadmin"],
  },
  admin: {
    Model: Admin, onModel: "Admin", LeaveModel: AdminLeave, leaveField: "admin",
    approved: ["approved_reporting_manager", "approved_superadmin"],
  },
};

const DAY = 24 * 60 * 60 * 1000;

const isHalfDayLeaveType = (t) => typeof t === "string" && t.startsWith("half_day");

/**
 * Approved leave ALWAYS wins over the check-in based status - no matter when
 * the leave was approved (before, during or after the person checked in/out):
 *   - full-day leave (el/sl/ml/pl/lwp) -> status "leave" (paid or LWP is then
 *     decided by isLwpDay). Check-in/out times stay visible for reference but
 *     the day is counted as the leave, never as Present.
 *   - half-day leave (half_day_el/sl)  -> a "present" day becomes "half_day"
 *     (0.5 leave + 0.5 worked); isLwpDay says whether the leave half is unpaid.
 *   - comp_off                         -> counts as a present (paid) day.
 * Returns a NEW row; the input is not mutated.
 */
const applyLeaveToRow = (r, leave, date) => {
  // isLwpDay: balance (EL/SL) ran out for this day, so the leave is unpaid.
  const isLwpDay = leave.leaveType === "lwp" || isDateInLwpPortion(leave, date);
  const base = { ...r, leaveType: leave.leaveType, isLwpDay };
  if (leave.leaveType === "comp_off") return { ...base, status: "present", isLwpDay: false };
  if (isHalfDayLeaveType(leave.leaveType)) {
    return { ...base, status: r.status === "present" ? "half_day" : r.status };
  }
  return { ...base, status: "leave" };
};

/**
 * Who is on an APPROVED leave on `date` (default today)?
 * people: [{ id, roleKey: "admin" | "manager" | "employee" }]
 * returns Map(personId -> { leaveType, isLwp, isHalfDay })
 * comp_off is skipped on purpose - it is a present (worked-equivalent) day.
 */
const fetchLeaveMapForDate = async ({ organisation_id, people, date = new Date() }) => {
  const d = startOfDay(date);
  const out = new Map();
  for (const roleKey of Object.keys(ROLE_CONFIG)) {
    const ids = people.filter((p) => p.roleKey === roleKey).map((p) => p.id);
    if (!ids.length) continue;
    const cfg = ROLE_CONFIG[roleKey];
    const leaves = await cfg.LeaveModel.find({
      organisation_id,
      [cfg.leaveField]: { $in: ids },
      status: { $in: cfg.approved },
      // widened by a day each side, exact check is done below with startOfDay
      startDate: { $lte: new Date(d.getTime() + DAY) },
      endDate: { $gte: new Date(d.getTime() - DAY) },
    })
      .select(`${cfg.leaveField} startDate endDate leaveType lwpDays`)
      .lean();
    for (const l of leaves) {
      if (l.leaveType === "comp_off") continue;
      if (d < startOfDay(l.startDate) || d > startOfDay(l.endDate)) continue;
      const id = String(l[cfg.leaveField]);
      const entry = {
        leaveType: l.leaveType,
        isLwp: l.leaveType === "lwp" || isDateInLwpPortion(l, d),
        isHalfDay: isHalfDayLeaveType(l.leaveType),
      };
      // if two leaves overlap, a full-day one wins over a half-day one
      if (!out.has(id) || (out.get(id).isHalfDay && !entry.isHalfDay)) out.set(id, entry);
    }
  }
  return out;
};

/**
 * Last day (IST start-of-day) of the month in which a leaver's exit falls.
 * Attendance is shown up to and including that month and never after it.
 * Returns null while the person is still working, or when the exit date is
 * unknown (no notice-period last working day and no Full & Final record) -
 * we cannot place them in a month, so nothing is hidden for them.
 */
const exitMonthCutoff = async ({ organisation_id, personId, emp }) => {
  if (!emp || !emp.working_status || emp.working_status === "working") return null;
  let exitDate = emp.noticePeriod && emp.noticePeriod.lastWorkingDay ? emp.noticePeriod.lastWorkingDay : null;
  if (!exitDate) {
    const fnf = await Fnf.findOne({ organisation_id, employee: personId }).select("dateOfLeaving").lean();
    exitDate = fnf && fnf.dateOfLeaving ? fnf.dateOfLeaving : null;
  }
  if (!exitDate) return null;
  const [y, m] = toISTKey(exitDate).split("-").map(Number); // m is 1-12
  return startOfDay(new Date(y, m, 0)); // day 0 of next month = last day of exit month
};

/**
 * The admin/superadmin "Attendance History" only listed days that have an
 * Attendance record, so week-offs, holidays, approved-leave days and no-show
 * days were simply missing. This adds one row per missing calendar day in the
 * requested range:
 *   status "week_off" | "holiday" | "leave" (with leaveType) | "absent"
 * and tags existing rows that sit on an approved leave with `leaveType`.
 * Today is only filled when it is already a known week-off/holiday/leave
 * (the person may still check in later, so it is never marked absent).
 */
const fillHistoryGaps = async ({ organisation_id, personId, roleKey, rows: inputRows, rangeStart, rangeEnd, standardMinutes }) => {
  let rows = inputRows;
  const cfg = ROLE_CONFIG[roleKey] || ROLE_CONFIG.employee;

  const [emp, leaves] = await Promise.all([
    cfg.Model.findById(personId).select("date_of_joining createdAt working_status noticePeriod.lastWorkingDay").lean(),
    cfg.LeaveModel.find({
      [cfg.leaveField]: personId,
      status: { $in: cfg.approved },
      startDate: { $lte: rangeEnd },
      endDate: { $gte: rangeStart },
    }).select("startDate endDate leaveType lwpDays").lean(),
  ]);

  const joinDate = emp ? startOfDay(emp.date_of_joining || emp.createdAt || 0) : null;
  // Resigned / fired / terminated: nothing after the exit month (see exitMonthCutoff).
  const cutoff = await exitMonthCutoff({ organisation_id, personId, emp });
  if (cutoff) rows = rows.filter((r) => startOfDay(r.date) <= cutoff);
  const leaveFor = (date) =>
    leaves.find((l) => date >= startOfDay(l.startDate) && date <= startOfDay(l.endDate)) || null;

  const stubIds = new Set(
    (
      await Attendance.find({
        _id: { $in: rows.map((r) => r.id).filter((id) => mongoose.isValidObjectId(id)) },
        source: "agent",
        checkIn: null,
        checkOut: null,
      })
        .select("_id")
        .lean()
    ).map((a) => String(a._id))
  );
  if (stubIds.size) rows = rows.filter((r) => !stubIds.has(String(r.id)));

  const byKey = new Map(rows.map((r) => [toISTKey(r.date), r]));
  const out = rows.map((r) => {
    const d = startOfDay(r.date);
    const l = leaveFor(d);
    // An APPROVED leave always outranks whatever check-in/check-out produced.
    // See applyLeaveToRow - this is what stops "Present - LWP" rows.
    return l ? applyLeaveToRow(r, l, d) : r;
  });

  const today = startOfDay(new Date());
  let last = startOfDay(rangeEnd) < today ? startOfDay(rangeEnd) : today;
  if (cutoff && cutoff < last) last = cutoff;

  for (let cursor = startOfDay(rangeStart); cursor <= last; cursor = new Date(cursor.getTime() + DAY)) {
    const key = toISTKey(cursor);
    if (byKey.has(key)) continue;
    if (joinDate && cursor < joinDate) continue;

    const nonWorking = await classifyNonWorkingDay(cursor, organisation_id, personId, cfg.onModel);
    const base = {
      id: `gap-${key}`,
      date: cursor,
      checkIn: null,
      checkOut: null,
      source: null,
      synthetic: true,
      activeMinutes: 0,
      idleMinutes: 0,
      isLate: false,
      lateMinutes: 0,
      overtimeMinutes: 0,
      checkoutRemark: null,
      checkInGate: null,
      checkOutGate: null,
    };

    if (nonWorking.type === "holiday") {
      out.push({ ...base, status: "holiday", holidayName: nonWorking.name || null });
    } else if (nonWorking.type === "week_off") {
      out.push({ ...base, status: "week_off" });
    } else if (nonWorking.type === "unconfigured") {
      continue; // org never configured this week's off-days - don't guess
    } else {
      const l = leaveFor(cursor);
      if (l) {
        out.push({ ...base, status: "leave", leaveType: l.leaveType, isLwpDay: l.leaveType === "lwp" || isDateInLwpPortion(l, cursor) });
      } else if (cursor < today) {
        out.push({ ...base, status: "absent" });
      }
    }
  }

  await applyTimesheetFallback({ organisation_id, personId, onModel: cfg.onModel, rows: out, today, standardMinutes });

  out.sort((a, b) => new Date(b.date) - new Date(a.date));
  return out;
};

// Timesheet-based days are only applied from this IST date onward
// (1 Sept 2026). Earlier history stays attendance-only.
const TIMESHEET_FALLBACK_FROM_KEY = "2026-09-01";

/**
 * Attendance is always checked FIRST. Only a day (on/after 1 Sept 2026) that
 * attendance leaves as "absent" (no record / no-show / too little active
 * time) and that is not a leave, holiday or week-off is looked up in the
 * person's timesheet LOGS - only logs on an APPROVED timesheet count
 * (pending / draft / rejected / unattached logs are ignored). Same rule payroll uses:
 *   logged regular minutes >= 85% of standard day -> present (full day)
 *   >= 50%                                       -> half_day
 *   below 50% / nothing logged                   -> stays absent
 * Rows that used it get source "timesheet" + timesheetMinutes /
 * timesheetPercent / timesheetApproved. Mutates `rows` in place.
 */
const applyTimesheetFallback = async ({ organisation_id, personId, onModel, rows, today, standardMinutes }) => {
  const candidates = rows.filter(
    (r) =>
      r.status === "absent" &&
      !r.leaveType &&
      startOfDay(r.date) < today &&
      toISTKey(r.date) >= TIMESHEET_FALLBACK_FROM_KEY
  );
  if (!candidates.length) return;

  try {
    let stdMin = standardMinutes;
    if (!stdMin) {
      const policy = await PayrollPolicy.findOne({ organisation_id }).select("timesheetSync").lean();
      stdMin = shapeSyncConfig(policy).standardHoursPerDay * 60;
    }

    const times = candidates.map((r) => startOfDay(r.date).getTime());
    const from = new Date(Math.min(...times));
    const to = new Date(Math.max(...times) + DAY);

    const logs = await TimeLog.find({
      organisation_id,
      logged_by: personId,
      logged_by_model: onModel,
      log_date: { $gte: from, $lt: to },
      regular_minutes: { $gt: 0 },
    })
      .select("log_date regular_minutes timesheet")
      .lean();
    if (!logs.length) return;

    const tsIds = [...new Set(logs.filter((l) => l.timesheet).map((l) => String(l.timesheet)))];
    const sheets = tsIds.length
      ? await Timesheet.find({ _id: { $in: tsIds }, organisation_id }).select("_id status").lean()
      : [];
    const statusById = new Map(sheets.map((t) => [String(t._id), t.status]));

    // day -> { mins, allApproved } built from approved-timesheet logs only.
    const byDay = new Map();
    for (const log of logs) {
      const st = log.timesheet ? statusById.get(String(log.timesheet)) : null;
      // Same as payroll: only logs on an APPROVED timesheet count. Pending,
      // draft, rejected and not-yet-attached logs stay absent until approved.
      if (st !== "approved") continue;
      const key = toISTKey(log.log_date);
      const cur = byDay.get(key) || { mins: 0, allApproved: true };
      cur.mins += log.regular_minutes || 0;
      byDay.set(key, cur);
    }

    for (const r of candidates) {
      const day = byDay.get(toISTKey(r.date));
      const mins = day?.mins || 0;
      if (!mins) continue;
      const verdict = classifyDay(mins, stdMin);
      r.source = "timesheet";
      r.timesheetApproved = day.allApproved;
      r.timesheetMinutes = mins;
      r.timesheetPercent = Math.round((mins / stdMin) * 1000) / 10;
      if (verdict === "full") r.status = "present";
      else if (verdict === "half") r.status = "half_day";
    }
  } catch (err) {
    // Never break the history screen because the timesheet lookup failed -
    // the days simply stay absent, exactly as before.
    console.error("[applyTimesheetFallback] failed for", String(personId), err.message);
  }
};

// ── Paid-day classification (same rules as the frontend Exportcsv.js) ──────
// Present + Week Off + Paid Leave (+ Holiday, + Half Day as 0.5) are paid;
// everything else (no-show, LWP / unpaid leave, unknown) is Absent.
//
// Half-day leave (half_day_sl / half_day_el) = 0.5 leave + 0.5 worked:
//   - SL/EL balance available  -> leave half is PAID  -> day = 1
//   - balance over (LWP half)  -> leave half UNPAID   -> day = 0.5
//   - no check-in at all       -> only the leave half can be paid -> 0.5 / 0
// Late penalty (4th+ late check-in of the month) is a plain half_day row
// with no leave -> 0.5.
const dayPaidValue = (r) => {
  const paidLeave = !!r.leaveType && r.leaveType !== "lwp" && !r.isLwpDay;
  if (r.status === "present") return 1;
  if (r.status === "half_day") return paidLeave ? 1 : 0.5;
  if (r.status === "week_off" || r.status === "holiday") return 1;
  if (r.status === "leave") {
    if (isHalfDayLeaveType(r.leaveType)) return paidLeave ? 0.5 : 0;
    return r.isLwpDay || r.leaveType === "lwp" ? 0 : 1;
  }
  if (r.status === "absent") return paidLeave ? (isHalfDayLeaveType(r.leaveType) ? 0.5 : 1) : 0;
  return 0;
};

/**
 * Month-wise Total Paid Days for many people at once, using exactly the same
 * day rows as the Attendance History screen (fillHistoryGaps), so the number
 * in the Monthly list always matches the History modal for that month.
 * people: [{ id, roleKey: "admin" | "manager" | "employee" }]
 * returns Map(id -> { paidDays, totalDays })
 */
const computeMonthPaidDays = async ({ organisation_id, people, month, year }) => {
  const rangeStart = startOfDay(new Date(year, month - 1, 1));
  const rangeEnd = startOfDay(new Date(year, month, 0));
  const result = new Map();
  const CHUNK = 8;
  const policy = await PayrollPolicy.findOne({ organisation_id }).select("timesheetSync").lean();
  const standardMinutes = shapeSyncConfig(policy).standardHoursPerDay * 60;

  for (let i = 0; i < people.length; i += CHUNK) {
    await Promise.all(
      people.slice(i, i + CHUNK).map(async (person) => {
        // History passes real ObjectIds; the overview list only has string ids.
        const p = { ...person, oid: new mongoose.Types.ObjectId(String(person.id)) };
        try {
          const records = await Attendance.find({
            organisation_id,
            employee: p.oid,
            date: { $gte: rangeStart, $lte: rangeEnd },
          })
            .select("date status")
            .lean();
          const rows = records.map((r) => ({ id: String(r._id), date: r.date, status: r.status || "absent" }));
          const filled = await fillHistoryGaps({
            organisation_id,
            personId: p.oid,
            roleKey: p.roleKey,
            rows,
            rangeStart,
            rangeEnd,
            standardMinutes,
          });
          result.set(p.id, {
            paidDays: filled.reduce((sum, r) => sum + dayPaidValue(r), 0),
            totalDays: filled.length,
            timesheetDays: filled.filter((r) => r.source === "timesheet" && (r.status === "present" || r.status === "half_day")).length,
          });
        } catch (err) {
          console.error("[computeMonthPaidDays] failed for", p.id, err.message);
          result.set(p.id, { paidDays: null, totalDays: null, timesheetDays: 0 });
        }
      })
    );
  }
  return result;
};

module.exports = { exitMonthCutoff, fillHistoryGaps, computeMonthPaidDays, dayPaidValue, fetchLeaveMapForDate, applyLeaveToRow };