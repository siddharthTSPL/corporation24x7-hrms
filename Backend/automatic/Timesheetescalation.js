const cron = require("node-cron");
const Timesheet = require("../Models/Timesheet.model");
const Admin = require("../Models/Admin.model");
const {
  ESCALATION_HOURS,
  resolveNextEscalationTarget,
} = require("../utils/reportingChain.utils");
const { notifyTimesheetPending } = require("../utils/Timesheetnotify.utils");

const ESCALATION_HOURS_THRESHOLD = ESCALATION_HOURS; // 7 days (168 hours)
const PENDING_STATUSES = [
  "pending_manager",
  "pending_reporting_manager",
  "pending_coadmin",
  "pending_admin",
  "pending_superadmin",
];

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
};

const escalateStuckTimesheets = async () => {
  try {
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
    });

    let escalatedCount = 0;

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
    }

    if (escalatedCount) {
      console.log(
        `[Timesheet Escalation] Escalated ${escalatedCount} timesheet(s)`,
      );
    }
  } catch (error) {
    console.error("[Timesheet Escalation] Error:", error.message);
  }
};

cron.schedule("0 * * * *", escalateStuckTimesheets);

module.exports = escalateStuckTimesheets;