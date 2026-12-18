const assert = require("node:assert");
const mongoose = require("mongoose");

const Leave = require("../../Models/leave.model");
const LeaveBalance = require("../../Models/leavebalance.model");
const WFH = require("../../Models/wfh.model");
const Timesheet = require("../../Models/Timesheet.model");
const TimeLog = require("../../Models/Timelog.model");
const Reimbursement = require("../../Models/reimbursement.model");
const User = require("../../Models/user.model");
const Manager = require("../../Models/manager.model");
const Admin = require("../../Models/Admin.model");
const { createApprovalsStore } = require("../tools/approvals/approvalsStore");

const id = () => new mongoose.Types.ObjectId();
const org = id();
const managerId = id();
const adminId = id();
const fields = [];
const saved = [];
const updates = [];
const notified = [];

const chain = (Model, rows) => (filter) => {
  Model.find(filter).cast(Model);
  const c = {
    select: (s) => { fields.push(...s.split(" ").map((f) => [Model, f])); return c; },
    sort: () => c,
    limit: () => c,
    lean: async () => rows,
  };
  return c;
};

const one = (Model, doc, lean) => (filter) => {
  Model.find(filter).cast(Model);
  const p = Promise.resolve(doc);
  p.select = (s) => { fields.push(...s.split(" ").map((f) => [Model, f])); return { lean: async () => lean || doc }; };
  return p;
};

const track = (doc) => {
  doc.save = async () => { await doc.validate(); saved.push(doc); return doc; };
  return doc;
};

(async () => {
  const empId = id();
  const leaveDoc = track(new Leave({ organisation_id: org, employee: empId, manager: managerId, leaveType: "el", startDate: new Date("2026-12-20"), endDate: new Date("2026-12-21"), days: 2, reason: "trip", status: "pending_manager" }));
  const wfhDoc = track(new WFH({ organisation_id: org, requester: empId, requesterModel: "User", currentHandler: managerId, currentHandlerModel: "Manager", startDate: new Date("2026-12-22"), endDate: new Date("2026-12-22"), days: 1, reason: "net", status: "pending_manager" }));
  const sheetDoc = track(new Timesheet({ organisation_id: org, owner: empId, owner_model: "User", week_start: new Date("2026-12-07"), week_end: new Date("2026-12-13"), status: "pending_manager", currentHandler: managerId, currentHandlerModel: "Manager", total_minutes: 600, submitted_at: new Date() }));
  const claimDoc = track(new Reimbursement({ organisation_id: org, submittedBy: empId, submitterModel: "User", employeeName: "Neha", empid: "E1", reimbursementType: "Travel", expenseDate: new Date("2026-12-10"), amountClaimed: 500, description: "cab", status: "submitted", currentHandler: managerId, currentHandlerModel: "Manager", approverModel: "Manager" }));
  const balanceDoc = track(new LeaveBalance({ employee: empId, organisation_id: org }));

  const people = [{ _id: empId, f_name: "Rahul", l_name: "S" }];
  const M = {
    Leave: { find: chain(Leave, [leaveDoc.toObject()]), findOne: one(Leave, leaveDoc) },
    LeaveBalance: { findOne: one(LeaveBalance, balanceDoc) },
    WFH: { find: chain(WFH, [wfhDoc.toObject()]), findOne: one(WFH, wfhDoc) },
    Timesheet: { find: chain(Timesheet, [sheetDoc.toObject()]), findOne: one(Timesheet, sheetDoc) },
    TimeLog: { updateMany: async (f, u) => { TimeLog.find(f).cast(TimeLog); updates.push(u); } },
    Reimbursement: { find: chain(Reimbursement, [claimDoc.toObject()]), findOne: one(Reimbursement, claimDoc) },
    User: { find: chain(User, people), findOne: one(User, null, { f_name: "Rahul", l_name: "S" }) },
    Manager: { find: chain(Manager, []), findOne: one(Manager, null, { f_name: "Meera", l_name: "K" }) },
    Admin: { find: chain(Admin, []), findOne: one(Admin, null, { f_name: "Anil", l_name: "K" }), exists: async () => null },
  };
  const utils = {
    processLeaveDeduction: async () => null,
    notifyLeaveDecision: async (a) => notified.push(["leave", a.decision]),
    notifyWFHDecision: async (a) => notified.push(["wfh", a.decision]),
    notifyTimesheetDecision: async () => notified.push(["timesheet"]),
    isInPool: (doc, aid) => !!(doc.approverPool || []).some((x) => String(x) === String(aid)),
  };
  const store = createApprovalsStore({ models: M, utils });

  const mctx = { userId: String(managerId), orgId: String(org), role: "manager" };
  const actx = { userId: String(adminId), orgId: String(org), role: "admin" };

  const mq = await store.listQueue(mctx, { timesheet: true });
  assert.deepStrictEqual(mq.map((x) => x.kind), ["leave", "wfh", "timesheet", "reimbursement"]);
  assert.strictEqual(mq[0].requester, "Rahul S");
  const aq = await store.listQueue(actx, { timesheet: true });
  assert.deepStrictEqual(aq.map((x) => x.kind), ["timesheet", "reimbursement"]);

  const item = (kind, doc) => ({ kind, id: String(doc._id) });
  assert.ok((await store.approve(mctx, item("leave", leaveDoc))).ok);
  assert.strictEqual(leaveDoc.status, "approved_manager");
  leaveDoc.status = "pending_manager";
  assert.ok((await store.reject(mctx, item("leave", leaveDoc), "kaam zyada")).ok);
  assert.strictEqual(leaveDoc.status, "rejected_manager");
  assert.match(leaveDoc.remarks, /kaam zyada/);

  assert.ok((await store.approve(mctx, item("wfh", wfhDoc))).ok);
  assert.strictEqual(wfhDoc.status, "approved_manager");
  wfhDoc.status = "pending_reporting_manager";
  assert.ok((await store.reject(mctx, item("wfh", wfhDoc), "dates busy")).ok);
  assert.strictEqual(wfhDoc.status, "rejected_reporting_manager");

  assert.ok((await store.approve(mctx, item("timesheet", sheetDoc))).ok);
  assert.strictEqual(sheetDoc.status, "approved");
  sheetDoc.status = "pending_manager";
  sheetDoc.currentHandler = managerId;
  sheetDoc.currentHandlerModel = "Manager";
  assert.ok((await store.reject(mctx, item("timesheet", sheetDoc), "hours galat")).ok);
  assert.strictEqual(sheetDoc.status, "rejected");

  assert.ok((await store.reject(mctx, item("reimbursement", claimDoc), "bill sahi nahi")).ok);
  assert.strictEqual(claimDoc.status, "rejected");
  assert.strictEqual(claimDoc.rejectionReason, "bill sahi nahi");
  claimDoc.status = "submitted";
  assert.strictEqual((await store.reject(actx, item("reimbursement", claimDoc), "x")).why, "not_yours");
  assert.strictEqual((await store.approve(actx, item("leave", leaveDoc))).why, "unsupported");

  leaveDoc.status = "approved_manager";
  assert.strictEqual((await store.approve(mctx, item("leave", leaveDoc))).why, "processed");

  assert.ok(updates.length === 2);
  assert.ok(notified.length >= 5);
  fields.forEach(([Model, f]) => assert.ok(Model.schema.path(f), `${Model.modelName}.${f}`));
  ["pending_manager", "approved_manager", "rejected_manager"].forEach((s) => assert.ok(Leave.schema.path("status").enumValues.includes(s), s));
  ["pending_manager", "pending_reporting_manager", "approved_manager", "approved_reporting_manager", "rejected_manager", "rejected_reporting_manager"].forEach((s) => assert.ok(WFH.schema.path("status").enumValues.includes(s), s));
  ["approvedBy", "approvedByModel", "rejectedBy", "rejectedByModel", "remarks", "deleteAt"].forEach((f) => assert.ok(Leave.schema.path(f), `Leave.${f}`));
  ["approvedBy", "rejectedBy", "remarks", "deleteAt"].forEach((f) => assert.ok(WFH.schema.path(f), `WFH.${f}`));
  ["status", "rejectedBy", "rejectedByModel", "rejectedAt", "rejectionReason"].forEach((f) => assert.ok(Reimbursement.schema.path(f), `Reimbursement.${f}`));
  console.log("phase9a models smoke: OK");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
