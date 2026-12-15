// READ-ONLY diagnostic: "why is this employee's timesheet / fix request not
// reaching their manager?"  It changes NOTHING in the database.
//
// Put this file in Backend/scripts/ and run from the Backend folder:
//   node scripts/Diagnosetimesheetrouting.js employee@company.com
// (use the employee's work email)
const path = require("path");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const User = require("../Models/user.model");
const Manager = require("../Models/manager.model");
const Admin = require("../Models/Admin.model");
const Timesheet = require("../Models/Timesheet.model");
const TimesheetFixRequest = require("../Models/TimesheetFixRequest.model");
const ApprovalFlow = require("../Models/approvalFlow.model");

const email = process.argv[2];
const name = (p) =>
  p
    ? [p.f_name, p.l_name].filter(Boolean).join(" ") + ` <${p.work_email}>`
    : "-";

(async () => {
  if (!email) {
    console.log(
      "Usage: node scripts/Diagnosetimesheetrouting.js <employee work email>",
    );
    process.exit(1);
  }
  await mongoose.connect(process.env.LINK);
  console.log("Database:", mongoose.connection.name, "\n");

  const emp = await User.findOne({
    work_email: email.toLowerCase().trim(),
  }).lean();
  if (!emp) {
    console.log("No employee found with that work_email.");
    return;
  }
  const org = emp.organisation_id;
  console.log("EMPLOYEE:", name(emp), "| id:", String(emp._id));

  // 1. Manager link
  console.log("\n[1] Under_manager (the manager who SHOULD receive approvals)");
  if (!emp.Under_manager) {
    console.log(
      "   NOT SET -> a submitted timesheet is auto-approved and fix requests are refused.",
    );
  } else {
    const mgr = await Manager.findOne({
      _id: emp.Under_manager,
      organisation_id: org,
    }).lean();
    console.log(
      "   ",
      mgr
        ? name(mgr) + ` | status: ${mgr.working_status}`
        : "points to a manager that does NOT exist in this org!",
    );
  }

  // 2. Custom approval flows
  console.log("\n[2] Custom approval flows for this organisation");
  const flows = await ApprovalFlow.find({ organisation_id: org }).lean();
  if (!flows.length) console.log("    none");
  for (const f of flows) {
    console.log(
      `    module=${f.module} enabled=${f.enabled} firstApprover=${f.firstApprover} ` +
        `applyToEmployees=${f.applyToEmployees} applyToManagers=${f.applyToManagers} admins=${(f.admins || []).length}`,
    );
  }
  const tsFlow = flows.find(
    (f) => f.module === "timesheet" && f.enabled && f.firstApprover === "admin",
  );
  if (tsFlow && tsFlow.applyToEmployees) {
    console.log(
      "    >>> ACTIVE timesheet flow with firstApprover=admin applies to employees:",
    );
    console.log(
      "        weekly timesheets go to the ADMIN pool, NOT the manager. This is by design of that setting.",
    );
  }

  // 3. Latest timesheets
  console.log("\n[3] Latest timesheets of this employee");
  const sheets = await Timesheet.find({ organisation_id: org, owner: emp._id })
    .sort({ week_start: -1 })
    .limit(3)
    .lean();
  if (!sheets.length) console.log("    none");
  for (const s of sheets) {
    let h = "-";
    if (s.currentHandler) {
      const M =
        s.currentHandlerModel === "Manager"
          ? Manager
          : s.currentHandlerModel === "Admin"
            ? Admin
            : null;
      const p = M ? await M.findById(s.currentHandler).lean() : null;
      h = `${s.currentHandlerModel}: ${p ? name(p) : String(s.currentHandler)}`;
    }
    console.log(
      `    week ${new Date(s.week_start).toISOString().slice(0, 10)} | status=${s.status} | currentHandler -> ${h} | pool=${(s.approverPool || []).length}`,
    );
  }

  // 4. Latest fix requests
  console.log("\n[4] Latest fix requests of this employee");
  const fixes = await TimesheetFixRequest.find({
    organisation_id: org,
    requester: emp._id,
  })
    .sort({ createdAt: -1 })
    .limit(3)
    .lean();
  if (!fixes.length) console.log("    none");
  for (const f of fixes) {
    const M =
      f.currentHandlerModel === "Manager"
        ? Manager
        : f.currentHandlerModel === "Admin"
          ? Admin
          : null;
    const p = M ? await M.findById(f.currentHandler).lean() : null;
    console.log(
      `    ${f.status} | with ${f.currentHandlerModel}: ${p ? name(p) : String(f.currentHandler)} | level ${f.escalation_level}`,
    );
  }

  console.log(
    "\nHOW TO READ THIS:\n" +
      " - Under_manager NOT SET           -> set the employee's manager in Employee settings.\n" +
      " - ACTIVE timesheet flow (admin)   -> disable it or switch firstApprover to manager in the Approval Flow settings.\n" +
      " - currentHandler is an Admin      -> the sheet was routed by that flow, not to the manager.\n" +
      " - currentHandler is the manager but the manager sees nothing -> the manager is logged in as a different account.",
  );
})()
  .catch((e) => console.error("ERROR:", e.message))
  .finally(() => mongoose.disconnect());
