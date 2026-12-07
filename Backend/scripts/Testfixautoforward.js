// Test helper for the 5-day auto-forward of timesheet fix requests.
// No MongoDB shell / credentials needed: it uses the backend's own connection (LINK in .env).
//
// What it does for ONE request:
//   1. moves its handler_assigned_at back by N days (default: 6, i.e. "nobody acted for 5+ days")
//   2. runs the auto-forward job once, for that request only
//   3. prints the request before and after so you can see it moved to the next approver
//
// It never touches any other request.
//
// Usage (run from the Backend folder):
//   list pending requests : node scripts/Testfixautoforward.js
//   dry run (no changes)  : node scripts/Testfixautoforward.js <requestId>
//   do it                 : node scripts/Testfixautoforward.js <requestId> --apply
//   other options         : --days=7      how many days back to move the clock (default 6)
//                           --no-run      only move the clock; let the hourly cron forward it
//
// Works from the backend root (node scripts/...) and from inside scripts/.
const path = require("path");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const TimesheetFixRequest = require("../Models/TimesheetFixRequest.model");
const { AUTO_FORWARD_DAYS } = require("../controllers/Timesheetfix.controller");

const DAY_MS = 24 * 60 * 60 * 1000;
const APPLY = process.argv.includes("--apply");
const NO_RUN = process.argv.includes("--no-run");
const daysArg = (process.argv.find((a) => a.startsWith("--days=")) || "").split(
  "=",
)[1];
const DAYS = daysArg ? Number(daysArg) : AUTO_FORWARD_DAYS + 1;
const requestId = process.argv.slice(2).find((a) => !a.startsWith("--"));

const ist = (d) =>
  d
    ? new Date(d).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour12: false,
      }) + " IST"
    : null;

const daysWaiting = (d) =>
  Math.floor((Date.now() - new Date(d).getTime()) / DAY_MS);

const brief = (r) => ({
  _id: String(r._id),
  status: r.status,
  log_date: ist(r.log_date),
  change: `${r.original_minutes}m -> ${r.requested_minutes}m`,
  currentHandler: r.currentHandler ? String(r.currentHandler) : null,
  currentHandlerModel: r.currentHandlerModel,
  handler_assigned_at: ist(r.handler_assigned_at),
  daysWithCurrentHandler: daysWaiting(r.handler_assigned_at),
  escalation_level: r.escalation_level,
});

const run = async () => {
  console.log(
    "Database:",
    mongoose.connection.name,
    APPLY ? "(APPLY mode)" : "(dry run - nothing will be changed)",
  );

  // ---- no id given: just list the pending requests ----
  if (!requestId) {
    const pending = await TimesheetFixRequest.find({ status: "PENDING" })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();
    if (!pending.length)
      return console.log(
        "No pending fix requests. Create one from the app first.",
      );
    console.log(`\nPending fix requests (latest ${pending.length}):`);
    pending.forEach((r) => console.log(" ", brief(r)));
    return console.log(
      "\nNext: node scripts/Testfixautoforward.js <requestId> --apply",
    );
  }

  if (!mongoose.isValidObjectId(requestId))
    return console.log(
      "Invalid requestId. Run without arguments to list pending requests.",
    );
  if (!Number.isFinite(DAYS) || DAYS <= 0)
    return console.log("Invalid --days. Use a positive number, e.g. --days=6");

  const before = await TimesheetFixRequest.findById(requestId).lean();
  if (!before)
    return console.log("Fix request not found in this database. Nothing done.");

  console.log("Before:", brief(before));

  // ---- safety checks ----
  if (before.status !== "PENDING")
    return console.log(
      `Request is ${before.status}, only PENDING requests can be auto-forwarded. Nothing done.`,
    );
  if (before.currentHandlerModel === "SuperAdmin")
    return console.log(
      "Request is already with the SuperAdmin (last level). Nothing to forward. Nothing done.",
    );

  const newAssignedAt = new Date(Date.now() - DAYS * DAY_MS);
  console.log(
    `\nPlan: set handler_assigned_at to ${ist(newAssignedAt)} (${DAYS} days ago)` +
      (NO_RUN ? "" : ", then run the auto-forward job for this request only."),
  );

  if (!APPLY) return console.log("\nDry run only. Add --apply to do it.");

  // 1) age the request
  const aged = await TimesheetFixRequest.updateOne(
    { _id: requestId, status: "PENDING" },
    { $set: { handler_assigned_at: newAssignedAt } },
  );
  if (!aged.modifiedCount)
    return console.log(
      "Could not update the request (it may have just changed). Nothing done.",
    );
  console.log("Clock moved back.");

  if (NO_RUN)
    return console.log(
      "Skipped running the job (--no-run). The hourly cron will forward it.",
    );

  // 2) run the real job, limited to this one request
  //    (required here, not at the top, so listing / dry run never loads the job)
  const runAutoForward = require("../automatic/Timesheetfixautoforward");
  await runAutoForward({ requestId });

  // 3) show the result
  const after = await TimesheetFixRequest.findById(requestId).lean();
  console.log("\nAfter: ", brief(after));
  const last = (after.history || [])[after.history.length - 1];
  console.log("Last history entry:", last);

  if (
    String(after.currentHandler) !== String(before.currentHandler) &&
    last?.action === "AUTO_FORWARDED"
  )
    console.log("\nPASS: the request was auto-forwarded to the next approver.");
  else
    console.log(
      "\nNot forwarded. Check the console above for [FixAutoForward] errors, and that the current approver has a reporting manager.",
    );
};

mongoose
  .connect(process.env.LINK)
  .then(run)
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("Script failed:", e.message);
    process.exit(1);
  });
