const { keyToDate, keyToEndDate, dateToKey } = require("../../core/dateParser");

const OWNER = {
  employee: { model: "Leave", field: "employee", employeeModel: "User" },
  manager: { model: "ManagerLeave", field: "manager", employeeModel: "Manager" },
  admin: { model: "AdminLeave", field: "admin", employeeModel: "Admin" },
};

const REJECTED_RE = /^rejected/;
const BUCKET_RE = { pending: /^(pending|forwarded)/, approved: /^approved/, rejected: /^rejected/ };

const defaultModels = () => ({
  Leave: require("../../../Models/leave.model"),
  ManagerLeave: require("../../../Models/maleave.model"),
  AdminLeave: require("../../../Models/adleave.model"),
  LeaveBalance: require("../../../Models/leavebalance.model"),
  LeavePolicy: require("../../../Models/Leavepolicy.model"),
  Holiday: require("../../../Models/holiday.model"),
  HolidayPolicy: require("../../../Models/holidaypolicy.model"),
  WFH: require("../../../Models/wfh.model"),
});

const defaultWeekoff = () => require("../../../automatic/weekoffcalendar");

const ownerOf = (ctx) => OWNER[ctx.role] || null;

const createLeaveRepo = ({ models, weekoff } = {}) => {
  let m = models || null;
  let w = weekoff || null;
  const M = () => (m = m || defaultModels());
  const W = () => (w = w || defaultWeekoff());

  const overlapFilter = (startKey, endKey) => ({ startDate: { $lte: keyToEndDate(endKey) }, endDate: { $gte: keyToDate(startKey) } });

  const getBalance = async (ctx) => {
    if (!ownerOf(ctx)) return null;
    return M().LeaveBalance.findOne({ employee: ctx.userId, organisation_id: ctx.orgId }).lean();
  };

  const listLeaves = async (ctx, { fromKey = null, toKey = null, leaveType = null, bucket = null, limit = 10 } = {}) => {
    const owner = ownerOf(ctx);
    if (!owner) return [];
    const filter = { organisation_id: ctx.orgId, [owner.field]: ctx.userId };
    if (leaveType) filter.leaveType = leaveType;
    if (bucket && BUCKET_RE[bucket]) filter.status = { $regex: BUCKET_RE[bucket].source };
    if (fromKey || toKey) Object.assign(filter, overlapFilter(fromKey || "1970-01-01", toKey || "2100-12-31"));
    const rows = await M()[owner.model].find(filter).sort({ startDate: -1 }).limit(limit).lean();
    return rows.map((r) => ({
      leaveType: r.leaveType,
      startKey: dateToKey(r.startDate),
      endKey: dateToKey(r.endDate),
      days: r.days,
      lwpDays: r.lwpDays || 0,
      status: r.status,
      reason: r.reason || "",
    }));
  };

  const findOverlapping = async (ctx, startKey, endKey) => {
    const owner = ownerOf(ctx);
    if (!owner) return [];
    const rows = await M()[owner.model]
      .find({ organisation_id: ctx.orgId, [owner.field]: ctx.userId, ...overlapFilter(startKey, endKey) })
      .sort({ startDate: 1 })
      .lean();
    return rows
      .filter((r) => !REJECTED_RE.test(String(r.status)))
      .map((r) => ({ leaveType: r.leaveType, startKey: dateToKey(r.startDate), endKey: dateToKey(r.endDate), days: r.days, status: r.status }));
  };

  const findWfh = async (ctx, startKey, endKey) => {
    if (!ownerOf(ctx)) return [];
    const rows = await M()
      .WFH.find({ organisation_id: ctx.orgId, requester: ctx.userId, requesterModel: ownerOf(ctx).employeeModel, ...overlapFilter(startKey, endKey) })
      .lean();
    return rows
      .filter((r) => !REJECTED_RE.test(String(r.status)))
      .map((r) => ({ startKey: dateToKey(r.startDate), endKey: dateToKey(r.endDate), status: r.status }));
  };

  const getDayTypes = async (ctx, startKey, endKey) => {
    const owner = ownerOf(ctx);
    const map = await W().getDayTypeMapForRange(keyToDate(startKey), keyToDate(endKey), ctx.orgId, owner ? ctx.userId : null, owner ? owner.employeeModel : null);
    const out = {};
    for (const [key, info] of map.entries()) out[key] = { type: info.type, name: info.name || null };
    return out;
  };

  const listHolidays = async (ctx, fromKey, toKey, limit = 15) => {
    const rows = await M()
      .Holiday.find({ organisation_id: ctx.orgId, date: { $gte: keyToDate(fromKey), $lte: keyToEndDate(toKey) } })
      .sort({ date: 1 })
      .limit(limit)
      .lean();
    return rows.map((h) => ({ key: dateToKey(h.date), name: h.name }));
  };

  const getLeavePolicy = async (ctx) => {
    const [policy, holidayPolicy] = await Promise.all([
      M().LeavePolicy.findOne({ organisation_id: ctx.orgId }).lean(),
      M().HolidayPolicy.findOne({ organisation_id: ctx.orgId }).lean(),
    ]);
    return {
      EL: policy && policy.EL ? { admin: policy.EL.admin, default: policy.EL.default } : null,
      SL: policy && policy.SL ? { admin: policy.SL.admin, default: policy.SL.default } : null,
      weekOffType: holidayPolicy && holidayPolicy.weekOffType ? holidayPolicy.weekOffType : null,
    };
  };

  return { getBalance, listLeaves, findOverlapping, findWfh, getDayTypes, listHolidays, getLeavePolicy };
};

let defaultRepo = null;
const getDefaultRepo = () => {
  if (!defaultRepo) defaultRepo = createLeaveRepo();
  return defaultRepo;
};

module.exports = { createLeaveRepo, getDefaultRepo, OWNER };
