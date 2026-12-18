const fs = require("fs");
const path = require("path");

const modelsDir = path.join(__dirname, "../../Models");
if (!fs.existsSync(path.join(modelsDir, "payroll.model.js"))) {
  console.log("SKIP: run this from inside your app (backend/Models not found next to chatbot/).");
  process.exit(0);
}

const mongoose = require("mongoose");
mongoose.set("strictQuery", "throw");
mongoose.set("bufferCommands", false);

const { createPayrollRepo } = require("../tools/payroll/payrollRepo");
const { createMiscRepo } = require("../tools/misc/miscRepo");
const { createAccess } = require("../tools/access");

const real = {
  Payroll: require("../../Models/payroll.model"),
  PayrollPolicy: require("../../Models/payrollpolicy.model"),
  Announcement: require("../../Models/announcement.model"),
  Notification: require("../../Models/Notification.model"),
  Reimbursement: require("../../Models/reimbursement.model"),
  Asset: require("../../Models/asset.model"),
  Timesheet: require("../../Models/Timesheet.model"),
  WFH: require("../../Models/wfh.model"),
  Permission: require("../../Models/permission.model"),
  SuperAdmin: require("../../Models/superadmin.model"),
};

let casted = 0;
const wrap = (Model) => {
  const run = (method) => (filter) => {
    const q = Model[method](filter);
    q.cast(Model);
    casted += 1;
    const fake = { sort: () => fake, limit: () => fake, select: () => fake, lean: async () => (method === "find" ? [] : null) };
    return fake;
  };
  return {
    find: run("find"),
    findOne: run("findOne"),
    countDocuments: async (filter) => {
      Model.countDocuments(filter).cast(Model);
      casted += 1;
      return 0;
    },
    findById: () => ({ select: async () => null }),
  };
};
const models = Object.fromEntries(Object.entries(real).map(([k, v]) => [k, wrap(v)]));

const oid = () => new mongoose.Types.ObjectId().toString();
const ctxFor = (role) => ({ userId: oid(), orgId: oid(), role });

const checkFields = (Model, list) =>
  list.split(/\s+/).filter(Boolean).forEach((f) => {
    if (Model.schema.pathType(f) === "adhocOrUndefined") throw new Error(`${Model.modelName} has no field "${f}"`);
  });

(async () => {
  const pay = createPayrollRepo({ models });
  const misc = createMiscRepo({ models });
  const access = createAccess({ models });
  for (const role of ["employee", "manager", "admin"]) {
    const ctx = ctxFor(role);
    await pay.listPaid(ctx, { month: 11, year: 2026 });
    await pay.getPaySchedule(ctx);
    await misc.listAnnouncements(ctx, { now: new Date() });
    await misc.countPending(ctx);
    await misc.countPendingTimesheets(ctx);
    await misc.listAssets(ctx);
    await misc.listTimesheets(ctx, { fromKey: "2026-11-23" });
    await access.permission(ctx, "payroll.can_view_own_payslips", { legacyDefault: true });
    await access.plan(ctx);
  }
  checkFields(real.Payroll, "month year breakup earnings deductions netSalary attendance paidOn status employee employeeModel organisation_id");
  checkFields(real.PayrollPolicy, "paySchedule.payDay paySchedule.payFrequency organisation_id");
  checkFields(real.Announcement, "title message priority createdAt audience expiresAt organisation_id");
  checkFields(real.Notification, "recipient recipientModel isRead organisation_id");
  checkFields(real.Reimbursement, "submittedBy submitterModel status organisation_id");
  checkFields(real.Asset, "asset_id asset_name asset_type status serial_number brand model_number assignments organisation_id");
  checkFields(real.Timesheet, "owner owner_model week_start status total_minutes working_minutes overtime_minutes remarks organisation_id");
  checkFields(real.WFH, "requester requesterModel status organisation_id");
  checkFields(real.Permission, "user_id user_model organisation_id payroll.can_view_own_payslips announcements.can_view_announcements timesheet.can_access");
  checkFields(real.SuperAdmin, "licenses is_trial_active trial_expires_at");
  console.log(`OK: ${casted} queries cast cleanly and all selected fields exist (strictQuery=throw).`);
  process.exit(0);
})().catch((err) => {
  console.error("FAIL:", err.message);
  process.exit(1);
});
