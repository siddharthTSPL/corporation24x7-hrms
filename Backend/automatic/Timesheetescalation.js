const cron = require("node-cron");
const Timesheet = require("../Models/Timesheet.model");
const Admin = require("../Models/Admin.model");

const {
  resolveNextEscalationTarget,
} = require("../utils/reportingChain.utils");

const { notifyTimesheetPending } = require("../utils/Timesheetnotify.utils");

const INITIAL_ESCALATION_HOURS = 7 * 24; // 7 days (168 hours)
const SUBSEQUENT_ESCALATION_HOURS = 48; // 48 hours per hop after first escalation

const HOUR_MS = 60 * 60 * 1000;

const PENDING_STATUSES = [
  "pending_manager",
  "pending_reporting_manager",
  "pending_coadmin",
  "pending_admin",
  "pending_superadmin",
];

const statusForTarget = async (target, organisation_id) => {
  if (!target || !target.model || !target.handler) {
    return null;
  }

  if (target.model === "SuperAdmin") {
    return "pending_superadmin";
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

const isDueForEscalation = (timesheet, nowMs) => {
  const level = timesheet.escalation_level || 0;

  if (level === 0 || !timesheet.last_escalated_at) {
    const baseTime = timesheet.submitted_at || timesheet.handler_assigned_at;
    if (!baseTime) return false;
    const initialCutoffMs = nowMs - INITIAL_ESCALATION_HOURS * HOUR_MS;
    return new Date(baseTime).getTime() <= initialCutoffMs;
  }

  const hopCutoffMs = nowMs - SUBSEQUENT_ESCALATION_HOURS * HOUR_MS;
  return new Date(timesheet.last_escalated_at).getTime() <= hopCutoffMs;
};

const escalateStuckTimesheets = async ({ onlyId } = {}) => {
  try {
    const nowMs = Date.now();
    const initialCutoff = new Date(nowMs - INITIAL_ESCALATION_HOURS * HOUR_MS);
    const hopCutoff = new Date(nowMs - SUBSEQUENT_ESCALATION_HOURS * HOUR_MS);

    const query = {
      status: { $in: PENDING_STATUSES },
      currentHandlerModel: { $in: ["Manager", "Admin", "SuperAdmin"] },
      $or: [
        {
          $or: [
            { escalation_level: 0 },
            { escalation_level: { $exists: false } },
          ],
          last_escalated_at: null,
          submitted_at: { $lte: initialCutoff },
        },
        {
          last_escalated_at: { $ne: null, $lte: hopCutoff },
        },
      ],
    };

    if (onlyId) {
      query._id = onlyId;
    }

    const candidates = await Timesheet.find(query);
    const stuckTimesheets = candidates.filter((ts) =>
      isDueForEscalation(ts, nowMs),
    );

    let escalatedCount = 0;

    for (const timesheet of stuckTimesheets) {
      if (timesheet.currentHandlerModel === "SuperAdmin") {
        continue;
      }

      const next = await resolveNextEscalationTarget({
        currentHandlerId: timesheet.currentHandler,
        currentHandlerModel: timesheet.currentHandlerModel,
        organisation_id: timesheet.organisation_id,
        allowSuperAdmin: true,
        visited: timesheet.handlerChain || [],
      });

      if (!next) {
        continue;
      }

      const nextStatus = await statusForTarget(next, timesheet.organisation_id);

      if (!nextStatus) {
        continue;
      }

      if (!Array.isArray(timesheet.handlerChain)) {
        timesheet.handlerChain = [];
      }

      if (timesheet.currentHandler) {
        timesheet.handlerChain.push(timesheet.currentHandler);
      }

      // Tell the history plugin this hop was automatic (shows "Auto-forwarded").
      timesheet.$locals.autoForward = {
        windowText:
          (timesheet.escalation_level || 0) === 0
            ? `${INITIAL_ESCALATION_HOURS / 24} days`
            : `${SUBSEQUENT_ESCALATION_HOURS} hours`,
      };

      timesheet.currentHandler = next.handler;
      timesheet.currentHandlerModel = next.model;
      timesheet.status = nextStatus;
      timesheet.approverPool = [];
      timesheet.escalation_level = (timesheet.escalation_level || 0) + 1;
      timesheet.last_escalated_at = new Date(nowMs);

      await timesheet.save();

      await notifyTimesheetPending({
        timesheetId: timesheet._id,
        escalated: true,
      });

      escalatedCount++;
    }

    if (escalatedCount > 0) {
      console.log(
        `[Timesheet Escalation] Escalated ${escalatedCount} timesheet(s)`,
      );
    }

    return escalatedCount;
  } catch (error) {
    console.error("[Timesheet Escalation] Error:", error.message);
    return 0;
  }
};

// Run every hour
cron.schedule("0 * * * *", () => {
  escalateStuckTimesheets();
});

module.exports = escalateStuckTimesheets;
module.exports.INITIAL_ESCALATION_HOURS = INITIAL_ESCALATION_HOURS;
module.exports.SUBSEQUENT_ESCALATION_HOURS = SUBSEQUENT_ESCALATION_HOURS;
