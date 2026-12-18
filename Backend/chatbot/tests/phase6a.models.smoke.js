const fs = require("fs");
const path = require("path");

const modelsDir = path.join(__dirname, "../../Models");
if (!fs.existsSync(path.join(modelsDir, "attendance.model.js"))) {
  console.log("SKIP: run this from inside your app (backend/Models not found next to chatbot/).");
  process.exit(0);
}

const mongoose = require("mongoose");
mongoose.set("strictQuery", "throw");
mongoose.set("bufferCommands", false);

const { createAttendanceRepo } = require("../tools/attendance/attendanceRepo");
const { createProfileRepo } = require("../tools/profile/profileRepo");

const real = {
  Attendance: require("../../Models/attendance.model"),
  Shift: require("../../Models/shift.model"),
  User: require("../../Models/user.model"),
  Manager: require("../../Models/manager.model"),
  Admin: require("../../Models/Admin.model"),
  SuperAdmin: require("../../Models/superadmin.model"),
};

let casted = 0;
const wrap = (Model) => {
  const run = (method) => (filter) => {
    const q = Model[method](filter);
    q.cast(Model);
    casted += 1;
    const fake = { sort: () => fake, limit: () => fake, select: () => fake, lean: async () => (method === "findOne" ? null : []) };
    return fake;
  };
  return { find: run("find"), findOne: run("findOne") };
};
const models = Object.fromEntries(Object.entries(real).map(([k, v]) => [k, wrap(v)]));

const oid = () => new mongoose.Types.ObjectId().toString();
const ctxFor = (role) => ({ userId: oid(), orgId: oid(), role });

(async () => {
  const att = createAttendanceRepo({ models, historyFill: async () => [] });
  const prof = createProfileRepo({ models });
  for (const role of ["employee", "manager", "admin"]) {
    const ctx = ctxFor(role);
    await att.getRecord(ctx, "2026-12-15");
    await att.listRecords(ctx, "2026-12-01", "2026-12-15");
    await att.getHistory(ctx, "2026-12-01", "2026-12-15");
    await att.getShift(ctx);
    await prof.getProfile(ctx);
    await prof.getDates(ctx);
    await prof.listTeam(ctx);
  }
  const selectFields = (Model, list) => list.split(/\s+/).filter(Boolean).forEach((f) => { if (!Model.schema.path(f.replace(/^[-+]/, ""))) throw new Error(`${Model.modelName} has no field "${f}"`); });
  selectFields(real.Attendance, "date checkIn checkOut status source isLate lateMinutes lateCountInMonth latePenalty activeMinutes idleMinutes overtimeMinutes checkoutRemark autoCheckedOut");
  ["User", "Manager", "Admin"].forEach((n) => selectFields(real[n], "empid f_name l_name work_email personal_contact designation department office_location date_of_joining date_of_birth status working_status shift"));
  selectFields(real.User, "Under_manager teamLeadId employeeType");
  ["Manager", "Admin"].forEach((n) => selectFields(real[n], "reporting_manager reporting_manager_model"));
  console.log(`OK: ${casted} queries cast cleanly and all selected fields exist (strictQuery=throw).`);
  process.exit(0);
})().catch((err) => {
  console.error("FAIL:", err.message);
  process.exit(1);
});
