const { keyToDate, keyToEndDate, dateToKey } = require("../../core/dateParser");

const WORKING = { $in: ["working", null] };
const PEOPLE_LIMIT = 300;
const PERSON_FIELDS = "f_name l_name department designation";

const LEAVE_SOURCES = {
  employee: { model: "Leave", field: "employee" },
  manager: { model: "ManagerLeave", field: "manager" },
  admin: { model: "AdminLeave", field: "admin" },
};
const ROLE_MODEL = { employee: "User", manager: "Manager", admin: "Admin" };

const defaultModels = () => ({
  User: require("../../../Models/user.model"),
  Manager: require("../../../Models/manager.model"),
  Admin: require("../../../Models/Admin.model"),
  Attendance: require("../../../Models/attendance.model"),
  AttendanceSummary: require("../../../Models/attendancesummary.model"),
  Leave: require("../../../Models/leave.model"),
  ManagerLeave: require("../../../Models/maleave.model"),
  AdminLeave: require("../../../Models/adleave.model"),
  LeaveBalance: require("../../../Models/leavebalance.model"),
});

const defaultFetchLeaveMap = () => require("../../../utils/attendanceHistoryFill.utils").fetchLeaveMapForDate;

const fullName = (d) => [d.f_name, d.l_name].filter(Boolean).join(" ").trim();
const toPerson = (roleKey) => (d) => ({ id: String(d._id), roleKey, name: fullName(d), department: d.department || "", designation: d.designation || "" });

const createTeamRepo = ({ models, fetchLeaveMap } = {}) => {
  let m = models || null;
  let f = fetchLeaveMap || null;
  const M = () => (m = m || defaultModels());
  const FL = () => (f = f || defaultFetchLeaveMap());

  const adminScope = async (ctx) => {
    const org = ctx.orgId;
    const [admins, managers] = await Promise.all([
      M().Admin.find({ organisation_id: org }).select("_id reporting_manager reporting_manager_model").lean(),
      M().Manager.find({ organisation_id: org }).select("_id reporting_manager reporting_manager_model").lean(),
    ]);
    const byId = new Map(admins.map((a) => [String(a._id), a]));
    let root = String(ctx.userId);
    const seen = new Set([root]);
    for (let cur = byId.get(root); cur && cur.reporting_manager_model === "Admin" && cur.reporting_manager; ) {
      const parent = String(cur.reporting_manager);
      if (!byId.has(parent) || seen.has(parent)) break;
      seen.add(parent);
      root = parent;
      cur = byId.get(parent);
    }
    const adminIds = new Set();
    let frontier = [root];
    while (frontier.length) {
      const next = admins
        .filter((a) => a.reporting_manager_model === "Admin" && frontier.includes(String(a.reporting_manager)))
        .map((a) => String(a._id))
        .filter((id) => id !== root && !adminIds.has(id));
      next.forEach((id) => adminIds.add(id));
      frontier = next;
    }
    const topAdmins = new Set([root, ...adminIds]);
    const managerIds = new Set();
    let mf = managers.filter((x) => x.reporting_manager_model === "Admin" && topAdmins.has(String(x.reporting_manager))).map((x) => String(x._id));
    while (mf.length) {
      mf.forEach((id) => managerIds.add(id));
      const set = new Set(mf);
      mf = managers.filter((x) => x.reporting_manager_model === "Manager" && set.has(String(x.reporting_manager)) && !managerIds.has(String(x._id))).map((x) => String(x._id));
    }
    return { adminIds: [...topAdmins].filter((id) => id !== String(ctx.userId)), managerIds: [...managerIds] };
  };

  const getPeople = async (ctx) => {
    const org = ctx.orgId;
    let admins = [];
    let managers = [];
    let users = [];
    if (ctx.role === "manager") {
      [managers, users] = await Promise.all([
        M().Manager.find({ organisation_id: org, working_status: WORKING, reporting_manager: ctx.userId, reporting_manager_model: "Manager" }).select(PERSON_FIELDS).sort({ f_name: 1 }).limit(PEOPLE_LIMIT).lean(),
        M().User.find({ organisation_id: org, working_status: WORKING, Under_manager: ctx.userId }).select(PERSON_FIELDS).sort({ f_name: 1 }).limit(PEOPLE_LIMIT).lean(),
      ]);
    } else if (ctx.role === "admin") {
      const scope = await adminScope(ctx);
      [admins, managers, users] = await Promise.all([
        scope.adminIds.length ? M().Admin.find({ organisation_id: org, working_status: WORKING, _id: { $in: scope.adminIds } }).select(PERSON_FIELDS).sort({ f_name: 1 }).limit(PEOPLE_LIMIT).lean() : [],
        scope.managerIds.length ? M().Manager.find({ organisation_id: org, working_status: WORKING, _id: { $in: scope.managerIds } }).select(PERSON_FIELDS).sort({ f_name: 1 }).limit(PEOPLE_LIMIT).lean() : [],
        scope.managerIds.length ? M().User.find({ organisation_id: org, working_status: WORKING, Under_manager: { $in: scope.managerIds } }).select(PERSON_FIELDS).sort({ f_name: 1 }).limit(PEOPLE_LIMIT).lean() : [],
      ]);
    } else {
      return { people: [], truncated: false };
    }
    const all = [...admins.map(toPerson("admin")), ...managers.map(toPerson("manager")), ...users.map(toPerson("employee"))].filter((p) => p.id !== String(ctx.userId));
    return { people: all.slice(0, PEOPLE_LIMIT), truncated: all.length > PEOPLE_LIMIT };
  };

  const dayRecords = async (ctx, people, key) => {
    if (!people.length) return { rows: new Map(), leaves: new Map() };
    const [rows, leaves] = await Promise.all([
      M().Attendance.find({ organisation_id: ctx.orgId, date: keyToDate(key), employee: { $in: people.map((p) => p.id) } }).select("employee role checkIn checkOut status isLate lateMinutes").lean(),
      FL()({ organisation_id: ctx.orgId, people: people.map((p) => ({ id: p.id, roleKey: p.roleKey })), date: keyToDate(key) }),
    ]);
    return { rows: new Map(rows.map((r) => [String(r.employee), r])), leaves };
  };

  const listLeaves = async (ctx, people, fromKey, toKey, limit = 60) => {
    const out = [];
    for (const roleKey of Object.keys(LEAVE_SOURCES)) {
      const ids = people.filter((p) => p.roleKey === roleKey).map((p) => p.id);
      if (!ids.length) continue;
      const src = LEAVE_SOURCES[roleKey];
      const rows = await M()
        [src.model].find({ organisation_id: ctx.orgId, [src.field]: { $in: ids }, status: { $regex: "^(approved|pending|forwarded)" }, startDate: { $lte: keyToEndDate(toKey) }, endDate: { $gte: keyToDate(fromKey) } })
        .select(`${src.field} leaveType startDate endDate days status`)
        .sort({ startDate: 1 })
        .limit(limit)
        .lean();
      rows.forEach((r) => out.push({ personId: String(r[src.field]), leaveType: r.leaveType, startKey: dateToKey(r.startDate), endKey: dateToKey(r.endDate), days: r.days, status: r.status }));
    }
    return out.sort((a, b) => (a.startKey < b.startKey ? -1 : a.startKey > b.startKey ? 1 : 0)).slice(0, limit);
  };

  const listBalances = async (ctx, people) => {
    if (!people.length) return [];
    return M().LeaveBalance.find({ organisation_id: ctx.orgId, employee: { $in: people.map((p) => p.id) } }).lean();
  };

  const lateRows = async (ctx, people, fromKey, toKey) => {
    if (!people.length) return [];
    return M()
      .Attendance.find({ organisation_id: ctx.orgId, employee: { $in: people.map((p) => p.id) }, date: { $gte: keyToDate(fromKey), $lte: keyToEndDate(toKey) }, isLate: true })
      .select("employee lateMinutes")
      .limit(5000)
      .lean();
  };

  const absentSummaries = async (ctx, people, month, year) => {
    if (!people.length) return [];
    return M().AttendanceSummary.find({ organisation_id: ctx.orgId, employee: { $in: people.map((p) => p.id) }, month, year }).select("employee absentDays").lean();
  };

  return { getPeople, dayRecords, listLeaves, listBalances, lateRows, absentSummaries };
};

let defaultRepo = null;
const getDefaultRepo = () => {
  if (!defaultRepo) defaultRepo = createTeamRepo();
  return defaultRepo;
};

module.exports = { createTeamRepo, getDefaultRepo, PEOPLE_LIMIT, ROLE_MODEL };
