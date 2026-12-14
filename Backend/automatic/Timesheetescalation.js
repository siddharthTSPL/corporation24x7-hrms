const cron = require("node-cron");
const Timesheet = require("../Models/Timesheet.model");
<<<<<<< HEAD
const SuperAdmin = require("../Models/superadmin.model");
const { notifyTimesheetPending } = require("../utils/Timesheetnotify.utils");

// Rule: if a Manager or an Admin has not approved / rejected / forwarded a
// pending timesheet within 5 days, it moves to the SuperAdmin of the
// organisation. (This replaces the old 48-hour "one step up the chain" job.)
const ESCALATION_DAYS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

// SuperAdmin is not escalated again: it is the last level.
const ESCALATABLE_STATUSES = [
=======
const Admin = require("../Models/Admin.model");
const {
  ESCALATION_HOURS,
  resolveNextEscalationTarget,
} = require("../utils/reportingChain.utils");
const { notifyTimesheetPending } = require("../utils/Timesheetnotify.utils");

const ESCALATION_HOURS_THRESHOLD = ESCALATION_HOURS; // 7 days (168 hours)
const PENDING_STATUSES = [
>>>>>>> 61e1f6eb73824b7f9d9c88a7ca3daf9d9ed7534c
  "pending_manager",
  "pending_reporting_manager",
  "pending_coadmin",
  "pending_admin",
];

<<<<<<< HEAD
// When did the current handler receive this timesheet?
// handler_assigned_at is set automatically (see the pre-save hook in
// Timesheet.model.js). Older records fall back to the last escalation or
// the submit time.
const waitingSince = (ts) =>
  ts.handler_assigned_at || ts.last_escalated_at || ts.submitted_at || null;

// Moves ONE timesheet to the SuperAdmin. Returns true when it was moved.
const escalateToSuperAdmin = async (timesheet) => {
  // In this app the SuperAdmin's _id is the organisation id.
  const superAdminId = timesheet.organisation_id;
  const exists = await SuperAdmin.exists({ _id: superAdminId });
  if (!exists) {
    console.warn(
      `[Timesheet Escalation] No SuperAdmin found for org ${superAdminId} (timesheet ${timesheet._id}). Skipping.`,
    );
    return false;
  }

  if (timesheet.currentHandler)
    timesheet.handlerChain.push(timesheet.currentHandler);
  timesheet.currentHandler = superAdminId;
  timesheet.currentHandlerModel = "SuperAdmin";
  timesheet.status = "pending_superadmin";
  timesheet.approverPool = []; // custom admin pool no longer applies
  timesheet.escalation_level = (timesheet.escalation_level || 0) + 1;
  timesheet.last_escalated_at = new Date();
  timesheet.handler_assigned_at = new Date();
  await timesheet.save();

  // escalated:true adds "escalated to you because the previous approver did
  // not review it in time" to the notification.
  await notifyTimesheetPending({ timesheetId: timesheet._id, escalated: true });
  return true;
=======
const statusForTarget = async (target, organisation_id) => {
  if (target.model === "Manager") return "pending_reporting_manager";
  if (target.model === "Admin") {
    const admin = await Admin.findOne({ _id: target.handler, organisation_id })
      .select("reporting_manager_model")
      .lean();
    return admin?.reporting_manager_model === "Admin"
      ? "pending_coadmin"
      : "pending_admin";
  }
  return null;
>>>>>>> 61e1f6eb73824b7f9d9c88a7ca3daf9d9ed7534c
};

// onlyId is only used by the test script; the cron calls it with no argument.
const escalateStuckTimesheets = async ({ onlyId } = {}) => {
  try {
<<<<<<< HEAD
    const cutoff = new Date(Date.now() - ESCALATION_DAYS * DAY_MS);

    const candidates = await Timesheet.find({
      status: { $in: ESCALATABLE_STATUSES },
      currentHandlerModel: { $in: ["Manager", "Admin"] },
      ...(onlyId ? { _id: onlyId } : {}),
=======
    const cutoff = new Date(
      Date.now() - ESCALATION_HOURS_THRESHOLD * 60 * 60 * 1000,
    );

    const stuckTimesheets = await Timesheet.find({
      status: { $in: PENDING_STATUSES },
      currentHandlerModel: { $in: ["Manager", "Admin"] },
      $or: [
        { last_escalated_at: null, submitted_at: { $lte: cutoff } },
        { last_escalated_at: { $lte: cutoff } },
      ],
>>>>>>> 61e1f6eb73824b7f9d9c88a7ca3daf9d9ed7534c
    });

    let escalatedCount = 0;
    for (const timesheet of candidates) {
      const since = waitingSince(timesheet);
      if (!since || new Date(since) > cutoff) continue; // not waiting 5 days yet

<<<<<<< HEAD
      if (await escalateToSuperAdmin(timesheet)) escalatedCount += 1;
=======
    for (const timesheet of stuckTimesheets) {
      // Auto-escalation walks strictly up the non-SuperAdmin chain and stops
      // before SuperAdmin; only direct SuperAdmin reports ever reach SuperAdmin.
      const next = await resolveNextEscalationTarget({
        currentHandlerId: timesheet.currentHandler,
        currentHandlerModel: timesheet.currentHandlerModel,
        organisation_id: timesheet.organisation_id,
        allowSuperAdmin: false,
        visited: timesheet.handlerChain || [],
      });

      if (!next) continue;

      const nextStatus = await statusForTarget(next, timesheet.organisation_id);
      if (!nextStatus) continue;

      timesheet.handlerChain.push(timesheet.currentHandler);
      timesheet.currentHandler = next.handler;
      timesheet.currentHandlerModel = next.model;
      timesheet.status = nextStatus;
      timesheet.approverPool = [];
      timesheet.escalation_level = (timesheet.escalation_level || 0) + 1;
      timesheet.last_escalated_at = new Date();
      await timesheet.save();
      await notifyTimesheetPending({ timesheetId: timesheet._id, escalated: true });
      escalatedCount += 1;
>>>>>>> 61e1f6eb73824b7f9d9c88a7ca3daf9d9ed7534c
    }

    if (escalatedCount) {
      console.log(
<<<<<<< HEAD
        `[Timesheet Escalation] Escalated ${escalatedCount} timesheet(s) to SuperAdmin`,
=======
        `[Timesheet Escalation] Escalated ${escalatedCount} timesheet(s)`,
>>>>>>> 61e1f6eb73824b7f9d9c88a7ca3daf9d9ed7534c
      );
    }
    return escalatedCount;
  } catch (error) {
    console.error("[Timesheet Escalation] Error:", error.message);
    return 0;
  }
};

cron.schedule("0 * * * *", () => escalateStuckTimesheets());

module.exports = escalateStuckTimesheets;
module.exports.ESCALATION_DAYS = ESCALATION_DAYS;
