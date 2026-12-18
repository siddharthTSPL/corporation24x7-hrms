const assert = require("node:assert");
const mongoose = require("mongoose");

const WFH = require("../../Models/wfh.model");
const Leave = require("../../Models/leave.model");
const Attendance = require("../../Models/attendance.model");
const { createWfhWriter } = require("../tools/wfh/wfhWriter");
const { createLeaveWriter } = require("../tools/leave/leaveWriter");
const { createCompOffRepo } = require("../tools/leave/compOffRepo");
const { parseISTDateOnly } = require("../../utils/Istdate.utils");

const id = () => new mongoose.Types.ObjectId();
const ctx = { userId: String(id()), orgId: String(id()) };
const manager = id();
const chain = (value) => ({ select: () => ({ lean: async () => value }) });
const User = { findOne: () => chain({ Under_manager: manager, f_name: "Asha", l_name: "V", work_email: "a@x.com" }) };
const checked = (Model) => ({
  create: async (doc) => {
    const d = new Model(doc);
    await d.validate();
    return d;
  },
});
const utils = { parseISTDateOnly, resolveCustomRouting: async () => null, notifyWFHApplied: async () => null, notifyLeaveApplied: async () => null };
const range = { startKey: "2026-12-22", endKey: "2026-12-23", days: 2, reason: "kaam hai" };

(async () => {
  const wfh = await createWfhWriter({ models: { WFH: checked(WFH), User }, utils }).createWfh(ctx, range);
  assert.ok(wfh.ok);

  const leave = await createLeaveWriter({ models: { Leave: checked(Leave), User }, utils }).createLeave(ctx, { ...range, leaveType: "comp_off" });
  assert.ok(leave.ok);

  const queries = [];
  const capture = (Model) => ({
    find: (filter) => {
      queries.push(Model.find(filter).cast(Model));
      return { select: () => ({ lean: async () => [] }) };
    },
  });
  const repo = createCompOffRepo({ models: { Attendance: capture(Attendance), Leave: capture(Leave) } });
  await repo.listWorkedDays(ctx, "2026-09-16", "2026-12-15");
  await repo.usedDays(ctx, "2026-09-16");
  assert.strictEqual(queries.length, 2);

  console.log("phase8a models smoke: OK");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
