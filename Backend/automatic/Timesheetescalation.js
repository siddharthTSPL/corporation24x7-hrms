
const cron = require("node-cron");
const Timesheet = require("../Models/Timesheet.model");
const Admin = require("../Models/Admin.model");

const {
  ESCALATION_HOURS,
  resolveNextEscalationTarget,
} = require("../utils/reportingChain.utils");

const { notifyTimesheetPending } = require("../utils/Timesheetnotify.utils");

const ESCALATION_HOURS_THRESHOLD = ESCALATION_HOURS;

const PENDING_STATUSES = [
  "pending_manager",
  "pending_reporting_manager",
  "pending_coadmin",
  "pending_admin",
];

const statusForTarget = async (target, organisation_id) => {
  if (!target || !target.model || !target.handler) {
    return null;
  }

  if (target.model === "Manager") {
    return "pending_reporting_manager";
  }

  if (target.model === "Admin") {
    const admin = await Admin.findOne({
      _id: target.handler,
      organisation_id,
    })
      .select("reporting_manager_model")
      .lean();

    if (!admin) {
      return "pending_admin";
    }

    return admin.reporting_manager_model === "Admin"
      ? "pending_coadmin"
      : "pending_admin";
  }

  return null;
};

const escalateStuckTimesheets = async ({ onlyId } = {}) => {
  try {
    const cutoff = new Date(
      Date.now() - ESCALATION_HOURS_THRESHOLD * 60 * 60 * 1000
    );

    const query = {
      status: { $in: PENDING_STATUSES },
      currentHandlerModel: { $in: ["Manager", "Admin"] },
      $or: [
        {
          last_escalated_at: null,
          submitted_at: { $lte: cutoff },
        },
        {
          last_escalated_at: { $lte: cutoff },
        },
      ],
    };

    if (onlyId) {
      query._id = onlyId;
    }

    const stuckTimesheets = await Timesheet.find(query);

    let escalatedCount = 0;

    for (const timesheet of stuckTimesheets) {
      const next = await resolveNextEscalationTarget({
        currentHandlerId: timesheet.currentHandler,
        currentHandlerModel: timesheet.currentHandlerModel,
        organisation_id: timesheet.organisation_id,
        allowSuperAdmin: false,
        visited: timesheet.handlerChain || [],
      });

      if (!next) {
        continue;
      }

      const nextStatus = await statusForTarget(
        next,
        timesheet.organisation_id
      );

      if (!nextStatus) {
        continue;
      }

      if (!Array.isArray(timesheet.handlerChain)) {
        timesheet.handlerChain = [];
      }

      if (timesheet.currentHandler) {
        timesheet.handlerChain.push(timesheet.currentHandler);
      }

      timesheet.currentHandler = next.handler;
      timesheet.currentHandlerModel = next.model;
      timesheet.status = nextStatus;
      timesheet.approverPool = [];
      timesheet.escalation_level =
        (timesheet.escalation_level || 0) + 1;
      timesheet.last_escalated_at = new Date();

      await timesheet.save();

      await notifyTimesheetPending({
        timesheetId: timesheet._id,
        escalated: true,
      });

      escalatedCount++;
    }

    if (escalatedCount > 0) {
      console.log(
        `[Timesheet Escalation] Escalated ${escalatedCount} timesheet(s)`
      );
    }

    return escalatedCount;
  } catch (error) {
    console.error(
      "[Timesheet Escalation] Error:",
      error.message
    );

    return 0;
  }
};

// Run every hour
cron.schedule("0 * * * *", () => {
  escalateStuckTimesheets();
});

module.exports = escalateStuckTimesheets;
module.exports.ESCALATION_HOURS_THRESHOLD =
  ESCALATION_HOURS_THRESHOLD;
