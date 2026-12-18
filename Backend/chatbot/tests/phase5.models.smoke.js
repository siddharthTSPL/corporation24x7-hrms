const fs = require("fs");
const path = require("path");

const modelsDir = path.join(__dirname, "../../Models");
if (!fs.existsSync(path.join(modelsDir, "leave.model.js"))) {
  console.log("SKIP: run this from inside your app (backend/Models not found next to chatbot/).");
  process.exit(0);
}

const mongoose = require("mongoose");
mongoose.set("strictQuery", "throw");
mongoose.set("bufferCommands", false);

const { createLeaveRepo } = require("../tools/leave/leaveRepo");
const { dateToKey } = require("../core/dateParser");

const real = {
  Leave: require("../../Models/leave.model"),
  ManagerLeave: require("../../Models/maleave.model"),
  AdminLeave: require("../../Models/adleave.model"),
  LeaveBalance: require("../../Models/leavebalance.model"),
  LeavePolicy: require("../../Models/Leavepolicy.model"),
  Holiday: require("../../Models/holiday.model"),
  HolidayPolicy: require("../../Models/holidaypolicy.model"),
  WFH: require("../../Models/wfh.model"),
};

let casted = 0;
const wrap = (name, Model) => {
  const run = (method) => (filter) => {
    const q = Model[method](filter);
    q.cast(Model);
    casted += 1;
    const fake = { sort: () => fake, limit: () => fake, select: () => fake, lean: async () => (method === "findOne" ? null : []) };
    return fake;
  };
  return { find: run("find"), findOne: run("findOne") };
};
const models = Object.fromEntries(Object.entries(real).map(([k, v]) => [k, wrap(k, v)]));

const oid = () => new mongoose.Types.ObjectId().toString();
const ctxFor = (role) => ({ userId: oid(), orgId: oid(), role, accountType: { employee: "User", manager: "Manager", admin: "Admin" }[role] });

(async () => {
  const weekoff = { getDayTypeMapForRange: async () => new Map() };
  const repo = createLeaveRepo({ models, weekoff });
  for (const role of ["employee", "manager", "admin"]) {
    const ctx = ctxFor(role);
    await repo.getBalance(ctx);
    await repo.listLeaves(ctx, { fromKey: "2026-12-01", toKey: "2026-12-31", leaveType: "el", bucket: "approved", limit: 5 });
    await repo.findOverlapping(ctx, "2026-12-15", "2026-12-16");
    await repo.findWfh(ctx, "2026-12-15", "2026-12-16");
    await repo.listHolidays(ctx, "2026-12-01", "2026-12-31");
    await repo.getLeavePolicy(ctx);
  }
  console.log(`OK: ${casted} queries cast cleanly against the real models (strictQuery=throw).`);
  process.exit(0);
})().catch((err) => {
  console.error("FAIL:", err.message);
  process.exit(1);
});
