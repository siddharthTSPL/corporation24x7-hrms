const { keyToDate, keyToEndDate, dateToKey } = require("../../core/dateParser");

const PERSON_MODEL = { employee: "User", manager: "Manager", admin: "Admin" };

const FALLBACK_SHIFT = Object.freeze({
  name: "General Shift",
  startTime: "10:00",
  endTime: "19:00",
  graceMinutes: 15,
  earlyBufferMinutes: 60,
  lateCheckinCutoffMinutes: 60,
  isDefault: true,
  isFallback: true,
});

const RECORD_FIELDS = "date checkIn checkOut status source isLate lateMinutes lateCountInMonth latePenalty activeMinutes idleMinutes overtimeMinutes checkoutRemark autoCheckedOut";

const defaultModels = () => ({
  Attendance: require("../../../Models/attendance.model"),
  Shift: require("../../../Models/shift.model"),
  User: require("../../../Models/user.model"),
  Manager: require("../../../Models/manager.model"),
  Admin: require("../../../Models/Admin.model"),
});

const defaultHistoryFill = () => require("../../../utils/attendanceHistoryFill.utils").fillHistoryGaps;

const sourceLabel = (source) => (source === "face" || source === "field" || source === "agent" ? source : "system");

const toRecord = (r) => ({
  key: dateToKey(r.date),
  checkIn: r.checkIn || null,
  checkOut: r.checkOut || null,
  status: r.status || "absent",
  source: r.source || "manual",
  isLate: !!r.isLate,
  lateMinutes: r.lateMinutes || 0,
  lateCountInMonth: r.lateCountInMonth || 0,
  latePenalty: !!r.latePenalty,
  activeMinutes: r.activeMinutes || 0,
  idleMinutes: r.idleMinutes || 0,
  overtimeMinutes: r.overtimeMinutes || 0,
  checkoutRemark: r.checkoutRemark || null,
  autoCheckedOut: !!r.autoCheckedOut,
});

const toHistoryRow = (r) => ({
  key: dateToKey(r.date),
  status: r.status || "absent",
  leaveType: r.leaveType || null,
  isLwpDay: !!r.isLwpDay,
  holidayName: r.holidayName || null,
  synthetic: !!r.synthetic,
  source: r.source || null,
  checkIn: r.checkIn || null,
  checkOut: r.checkOut || null,
  isLate: !!r.isLate,
  lateMinutes: r.lateMinutes || 0,
  latePenalty: !!r.latePenalty,
  activeMinutes: r.activeMinutes || 0,
  idleMinutes: r.idleMinutes || 0,
  overtimeMinutes: r.overtimeMinutes || 0,
  checkoutRemark: r.checkoutRemark || null,
});

const toShift = (s) => ({
  name: s.name,
  startTime: s.startTime,
  endTime: s.endTime,
  graceMinutes: s.graceMinutes ?? 15,
  earlyBufferMinutes: s.earlyBufferMinutes ?? 60,
  lateCheckinCutoffMinutes: s.lateCheckinCutoffMinutes ?? 60,
  isDefault: !!s.isDefault,
  isFallback: false,
});

const createAttendanceRepo = ({ models, historyFill } = {}) => {
  let m = models || null;
  let fill = historyFill || null;
  const M = () => (m = m || defaultModels());
  const F = () => (fill = fill || defaultHistoryFill());

  const base = (ctx) => ({ organisation_id: ctx.orgId, employee: ctx.userId, role: ctx.role });

  const getRecord = async (ctx, key) => {
    if (!PERSON_MODEL[ctx.role]) return null;
    const row = await M().Attendance.findOne({ ...base(ctx), date: keyToDate(key) }).select(RECORD_FIELDS).lean();
    return row ? toRecord(row) : null;
  };

  const listRecords = async (ctx, fromKey, toKey) => {
    if (!PERSON_MODEL[ctx.role]) return [];
    const rows = await M()
      .Attendance.find({ ...base(ctx), date: { $gte: keyToDate(fromKey), $lte: keyToEndDate(toKey) } })
      .select(RECORD_FIELDS)
      .sort({ date: 1 })
      .limit(400)
      .lean();
    return rows.map(toRecord).filter((r) => r.checkIn || r.checkOut);
  };

  const getHistory = async (ctx, fromKey, toKey) => {
    if (!PERSON_MODEL[ctx.role]) return [];
    const rows = await M()
      .Attendance.find({ ...base(ctx), date: { $gte: keyToDate(fromKey), $lte: keyToEndDate(toKey) } })
      .select(`_id ${RECORD_FIELDS}`)
      .sort({ date: -1 })
      .limit(400)
      .lean();
    const input = rows.map((r) => ({
      id: String(r._id),
      date: r.date,
      checkIn: r.checkIn || null,
      checkOut: r.checkOut || null,
      source: sourceLabel(r.source),
      status: r.status || "absent",
      activeMinutes: r.activeMinutes ?? 0,
      idleMinutes: r.idleMinutes ?? 0,
      isLate: !!r.isLate,
      lateMinutes: r.lateMinutes ?? 0,
      lateCountInMonth: r.lateCountInMonth ?? 0,
      latePenalty: !!r.latePenalty,
      overtimeMinutes: r.overtimeMinutes ?? 0,
      checkoutRemark: r.checkoutRemark || null,
    }));
    const filled = await F()({
      organisation_id: ctx.orgId,
      personId: ctx.userId,
      roleKey: ctx.role,
      rows: input,
      rangeStart: keyToDate(fromKey),
      rangeEnd: keyToDate(toKey),
    });
    return filled.map(toHistoryRow).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  };

  const getShift = async (ctx) => {
    const modelName = PERSON_MODEL[ctx.role];
    if (!modelName) return { ...FALLBACK_SHIFT };
    const person = await M()[modelName].findOne({ _id: ctx.userId, organisation_id: ctx.orgId }).select("shift").lean();
    if (person && person.shift) {
      const assigned = await M().Shift.findOne({ _id: person.shift, organisation_id: ctx.orgId, isActive: true }).lean();
      if (assigned) return toShift(assigned);
    }
    const def = await M().Shift.findOne({ organisation_id: ctx.orgId, isDefault: true, isActive: true }).lean();
    return def ? toShift(def) : { ...FALLBACK_SHIFT };
  };

  return { getRecord, listRecords, getHistory, getShift };
};

let defaultRepo = null;
const getDefaultRepo = () => {
  if (!defaultRepo) defaultRepo = createAttendanceRepo();
  return defaultRepo;
};

module.exports = { createAttendanceRepo, getDefaultRepo, FALLBACK_SHIFT, PERSON_MODEL };
