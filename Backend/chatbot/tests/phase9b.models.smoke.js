const assert = require("node:assert");
const mongoose = require("mongoose");

const User = require("../../Models/user.model");
const Manager = require("../../Models/manager.model");
const Admin = require("../../Models/Admin.model");
const Attendance = require("../../Models/attendance.model");
const AttendanceSummary = require("../../Models/attendancesummary.model");
const Leave = require("../../Models/leave.model");
const ManagerLeave = require("../../Models/maleave.model");
const AdminLeave = require("../../Models/adleave.model");
const LeaveBalance = require("../../Models/leavebalance.model");
const { createTeamRepo } = require("../tools/team/teamRepo");

const id = () => new mongoose.Types.ObjectId();
const org = id();
const fields = [];
const filters = [];

const stub = (Model, responses) => {
  let call = 0;
  return {
    find: (filter) => {
      Model.find(filter).cast(Model);
      filters.push([Model.modelName, filter]);
      const rows = typeof responses === "function" ? responses(call++, filter) : responses;
      const c = {
        select: (s) => { fields.push(...s.split(" ").map((f) => [Model, f])); return c; },
        sort: () => c,
        limit: () => c,
        lean: async () => rows,
        then: (res, rej) => Promise.resolve(rows).then(res, rej),
      };
      return c;
    },
  };
};

(async () => {
  const [root, me, other, m1, m2, m3, u1, u2, u3, u4] = Array.from({ length: 10 }, id);
  const adminRows = [
    { _id: root, reporting_manager: null, reporting_manager_model: null },
    { _id: me, reporting_manager: root, reporting_manager_model: "Admin" },
    { _id: other, reporting_manager: null, reporting_manager_model: null },
  ];
  const managerRows = [
    { _id: m1, reporting_manager: root, reporting_manager_model: "Admin" },
    { _id: m2, reporting_manager: m1, reporting_manager_model: "Manager" },
    { _id: m3, reporting_manager: other, reporting_manager_model: "Admin" },
  ];
  const person = (_id, f) => ({ _id, f_name: f, l_name: "X", department: "Eng", designation: "D" });

  const models = {
    Admin: stub(Admin, (n) => (n === 0 ? adminRows : [person(root, "Root")])),
    Manager: stub(Manager, (n, filter) => (n === 0 ? managerRows : [person(m1, "M1"), person(m2, "M2")])),
    User: stub(User, [person(u1, "U1"), person(u2, "U2")]),
    Attendance: stub(Attendance, [{ employee: u1, role: "employee", checkIn: new Date(), isLate: true, lateMinutes: 5 }]),
    AttendanceSummary: stub(AttendanceSummary, [{ employee: u1, absentDays: 2 }]),
    Leave: stub(Leave, [{ employee: u1, leaveType: "el", startDate: new Date("2026-12-20"), endDate: new Date("2026-12-21"), days: 2, status: "approved_manager" }]),
    ManagerLeave: stub(ManagerLeave, []),
    AdminLeave: stub(AdminLeave, []),
    LeaveBalance: stub(LeaveBalance, [{ employee: u1 }]),
  };
  const repo = createTeamRepo({ models, fetchLeaveMap: async () => new Map() });

  const actx = { userId: String(me), orgId: String(org), role: "admin" };
  const mctx = { userId: String(m1), orgId: String(org), role: "manager" };

  const admin = await repo.getPeople(actx);
  assert.deepStrictEqual(admin.people.map((p) => p.roleKey).sort(), ["admin", "employee", "employee", "manager", "manager"]);
  const userFilter = filters.find(([n, f]) => n === "User")[1];
  const scopedManagers = userFilter.Under_manager.$in.map(String).sort();
  assert.deepStrictEqual(scopedManagers, [String(m1), String(m2)].sort());
  assert.ok(!scopedManagers.includes(String(m3)));
  const adminFilter = filters.filter(([n]) => n === "Admin")[1][1];
  assert.deepStrictEqual(adminFilter._id.$in, [String(root)]);

  const mgr = await repo.getPeople(mctx);
  assert.ok(mgr.people.length >= 2);
  assert.ok(filters.some(([n, f]) => n === "User" && String(f.Under_manager) === String(m1)));
  assert.ok(!mgr.people.some((p) => p.id === String(m1)));

  const people = [{ id: String(u1), roleKey: "employee" }, { id: String(m2), roleKey: "manager" }, { id: String(root), roleKey: "admin" }];
  const day = await repo.dayRecords(actx, people, "2026-12-15");
  assert.strictEqual(day.rows.size, 1);
  const leaves = await repo.listLeaves(actx, people, "2026-12-15", "2026-12-28");
  assert.strictEqual(leaves.length, 1);
  assert.strictEqual(leaves[0].startKey, "2026-12-20");
  assert.strictEqual((await repo.listBalances(actx, people)).length, 1);
  assert.strictEqual((await repo.lateRows(actx, people, "2026-12-01", "2026-12-15")).length, 1);
  assert.strictEqual((await repo.absentSummaries(actx, people, 12, 2026)).length, 1);
  assert.deepStrictEqual(await repo.getPeople({ ...actx, role: "employee" }), { people: [], truncated: false });

  fields.forEach(([Model, f]) => assert.ok(Model.schema.path(f), `${Model.modelName}.${f}`));
  ["employee", "role", "date", "isLate", "lateMinutes", "checkIn", "checkOut", "status"].forEach((f) => assert.ok(Attendance.schema.path(f), `Attendance.${f}`));
  ["month", "year", "absentDays"].forEach((f) => assert.ok(AttendanceSummary.schema.path(f), `AttendanceSummary.${f}`));
  ["Under_manager", "working_status", "department", "designation"].forEach((f) => assert.ok(User.schema.path(f), `User.${f}`));
  ["reporting_manager", "reporting_manager_model", "working_status"].forEach((f) => assert.ok(Manager.schema.path(f) && Admin.schema.path(f), f));
  console.log("phase9b models smoke: OK");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
