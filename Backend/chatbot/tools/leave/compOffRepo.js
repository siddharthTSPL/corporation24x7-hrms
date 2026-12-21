const { keyToDate, keyToEndDate, dateToKey } = require("../../core/dateParser");

const defaultModels = () => ({
  Attendance: require("../../../Models/attendance.model"),
  Leave: require("../../../Models/leave.model"),
  ManagerLeave: require("../../../Models/maleave.model"),
  AdminLeave: require("../../../Models/adleave.model"),
});

const OWNER = { manager: ["Manager", "ManagerLeave", "manager"], admin: ["Admin", "AdminLeave", "admin"] };
const ownerOf = (ctx) => OWNER[ctx.role] || ["User", "Leave", "employee"];

const createCompOffRepo = ({ models } = {}) => {
  let m = models || null;
  const M = () => (m = m || defaultModels());

  const listWorkedDays = async (ctx, fromKey, toKey) => {
    const rows = await M()
      .Attendance.find({ organisation_id: ctx.orgId, employee: ctx.userId, onModel: ownerOf(ctx)[0], date: { $gte: keyToDate(fromKey), $lte: keyToEndDate(toKey) }, checkIn: { $ne: null }, status: { $in: ["present", "half_day"] } })
      .select("date status")
      .lean();
    return rows.map((r) => ({ key: dateToKey(r.date), units: r.status === "half_day" ? 0.5 : 1 }));
  };

  const usedDays = async (ctx, fromKey) => {
    const [, model, field] = ownerOf(ctx);
    const rows = await M()
      [model].find({ organisation_id: ctx.orgId, [field]: ctx.userId, leaveType: "comp_off", startDate: { $gte: keyToDate(fromKey) } })
      .select("days status")
      .lean();
    return rows.filter((r) => !/^rejected/.test(String(r.status))).reduce((sum, r) => sum + (Number(r.days) || 0), 0);
  };

  return { listWorkedDays, usedDays };
};

let defaultRepo = null;
const getDefaultRepo = () => {
  if (!defaultRepo) defaultRepo = createCompOffRepo();
  return defaultRepo;
};

module.exports = { createCompOffRepo, getDefaultRepo };
