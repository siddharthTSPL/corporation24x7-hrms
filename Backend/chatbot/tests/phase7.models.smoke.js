const fs = require("fs");
const path = require("path");

if (!fs.existsSync(path.join(__dirname, "../../Models/leave.model.js"))) {
  console.log("SKIP: run this from inside your app (backend/Models not found next to chatbot/).");
  process.exit(0);
}

const mongoose = require("mongoose");
mongoose.set("strictQuery", "throw");
mongoose.set("bufferCommands", false);

const { createLeaveWriter } = require("../tools/leave/leaveWriter");
const ChatSession = require("../models/ChatSession");
const ChatAction = require("../models/ChatAction");
const { EMPTY_PENDING } = require("../core/confirm");
const RealLeave = require("../../Models/leave.model");
const RealUser = require("../../Models/user.model");

const oid = () => new mongoose.Types.ObjectId().toString();
let checks = 0;
const ok = (cond, msg) => {
  if (!cond) throw new Error(msg);
  checks += 1;
};

const queryStub = (Model, method) => (filter) => {
  const q = Model[method](filter);
  q.cast(Model);
  checks += 1;
  const fake = { sort: () => fake, limit: () => fake, select: () => fake, lean: async () => (method === "find" ? [] : null) };
  return fake;
};

(async () => {
  const ctx = { userId: oid(), orgId: oid(), role: "employee" };
  const created = [];
  const writer = createLeaveWriter({
    models: {
      User: { findOne: queryStub(RealUser, "findOne") },
      Leave: {
        create: async (doc) => {
          const d = new RealLeave(doc);
          const err = d.validateSync();
          if (err) throw err;
          created.push(d);
          checks += 1;
          return d;
        },
        find: queryStub(RealLeave, "find"),
        findOneAndDelete: (filter) => {
          RealLeave.findOneAndDelete(filter).cast(RealLeave);
          checks += 1;
          return { lean: async () => null };
        },
      },
    },
    utils: {
      parseISTDateOnly: require("../../utils/Istdate.utils").parseISTDateOnly,
      resolveCustomRouting: async () => null,
      notifyLeaveApplied: async () => null,
    },
  });

  await writer.findOwnLeaves(ctx, "2026-12-16", "2026-12-17");
  await writer.deleteOwnPending(ctx, oid());

  const userStub = { findOne: () => ({ select: () => ({ lean: async () => ({ gender: "male", marital_status: "single", Under_manager: oid(), f_name: "A", l_name: "B", work_email: "a@b.com" }) }) }) };
  const w2 = createLeaveWriter({ models: { User: userStub, Leave: { create: async (doc) => { const d = new RealLeave(doc); const e = d.validateSync(); if (e) throw e; created.push(d); checks += 1; return d; } } }, utils: { parseISTDateOnly: require("../../utils/Istdate.utils").parseISTDateOnly, resolveCustomRouting: async () => null, notifyLeaveApplied: async () => null } });
  for (const leaveType of ["el", "sl", "ml", "pl", "lwp", "half_day_el", "half_day_sl"]) {
    const res = await w2.createLeave(ctx, { leaveType, startKey: "2026-12-16", endKey: "2026-12-16", days: 1, reason: "smoke" });
    ok(res.ok && res.leave.status === "pending_manager", `${leaveType} leave did not validate against Models/leave.model.js`);
  }
  ok(created[0].startDate.toISOString() === "2026-12-15T18:30:00.000Z", "start date is not IST midnight");

  const session = new ChatSession({
    sessionId: "00000000-0000-4000-8000-000000000000",
    userId: ctx.userId,
    orgId: ctx.orgId,
    userModel: "User",
    role: "employee",
    expiresAt: new Date(Date.now() + 1e9),
    pending: { actionId: "a1", tool: "apply_leave", params: { leaveType: "sl" }, data: { startKey: "2026-12-16" }, title: "t", details: ["Leave type: Sick"], key: "k", lang: "hinglish", expiresAt: new Date() },
  });
  ok(!session.validateSync(), "ChatSession with the new pending fields does not validate");
  ok(session.pending.details.length === 1 && session.pending.data.startKey === "2026-12-16", "pending fields not kept");

  ChatSession.findOneAndUpdate({ sessionId: "s", userId: ctx.userId, orgId: ctx.orgId, "pending.actionId": "a1" }, { $set: { pending: EMPTY_PENDING } }, { returnDocument: "before" }).cast(ChatSession);
  ChatSession.updateOne({ sessionId: "s", userId: ctx.userId, orgId: ctx.orgId }, { $set: { pending: EMPTY_PENDING } }).cast(ChatSession);
  ChatAction.findOne({ actionId: "a1", orgId: ctx.orgId, userId: ctx.userId }).cast(ChatAction);
  const action = new ChatAction({ actionId: "a1", orgId: ctx.orgId, userId: ctx.userId, sessionId: "s", tool: "apply_leave", key: "k", status: "started", params: { x: 1 } });
  ok(!action.validateSync(), "ChatAction does not validate");
  const lock = new ChatAction.ChatActionLock({ key: "k", actionId: "a1", expiresAt: new Date() });
  ok(!lock.validateSync(), "ChatActionLock does not validate");

  console.log(`OK: ${checks} checks passed. Leave documents built by the chatbot validate against your Leave schema for el/sl/ml/pl/lwp/half_day_el/half_day_sl.`);
  process.exit(0);
})().catch((err) => {
  console.error("FAIL:", err.message);
  process.exit(1);
});
