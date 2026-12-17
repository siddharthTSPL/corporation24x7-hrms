const cron = require("node-cron");
const TimesheetFixRequest = require("../Models/TimesheetFixRequest.model");
const {
  resolveNextEscalationTarget,
} = require("../utils/reportingChain.utils");
const {
  notifyFix,
  AUTO_FORWARD_DAYS,
} = require("../controllers/Timesheetfix.controller");

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const SUBSEQUENT_HOP_HOURS = 48;

// Initial auto-forward after AUTO_FORWARD_DAYS (7 days), then every 48 hours
// along the reporting chain until reaching SuperAdmin.
const run = async (opts) => {
  const requestId = opts && opts.requestId ? opts.requestId : null;
  try {
    const nowMs = Date.now();
    const initialCutoff = new Date(nowMs - AUTO_FORWARD_DAYS * DAY_MS);
    const hopCutoff = new Date(nowMs - SUBSEQUENT_HOP_HOURS * HOUR_MS);

    const filter = {
      status: "PENDING",
      currentHandlerModel: { $in: ["Manager", "Admin"] },
      $or: [
        {
          $or: [
            { escalation_level: 0 },
            { escalation_level: { $exists: false } },
          ],
          handler_assigned_at: { $lte: initialCutoff },
        },
        {
          escalation_level: { $gte: 1 },
          handler_assigned_at: { $lte: hopCutoff },
        },
      ],
    };

    if (requestId) filter._id = requestId;
    const overdue = await TimesheetFixRequest.find(filter).lean();

    let forwarded = 0;

    for (const r of overdue) {
      try {
        if (r.currentHandlerModel === "SuperAdmin") continue;

        const visited = (r.history || []).map((h) => h.to).filter(Boolean);
        const next = await resolveNextEscalationTarget({
          currentHandlerId: r.currentHandler,
          currentHandlerModel: r.currentHandlerModel,
          organisation_id: r.organisation_id,
          allowSuperAdmin: true,
          visited,
        });
        if (!next) continue;

        const updated = await TimesheetFixRequest.findOneAndUpdate(
          {
            _id: r._id,
            status: "PENDING",
            currentHandler: r.currentHandler,
            handler_assigned_at: r.handler_assigned_at,
          },
          {
            $set: {
              currentHandler: next.handler,
              currentHandlerModel: next.model,
              handler_assigned_at: new Date(nowMs),
            },
            $inc: { escalation_level: 1 },
            $push: {
              history: {
                action: "AUTO_FORWARDED",
                by_model: "System",
                to: next.handler,
                to_model: next.model,
                comment:
                  (r.escalation_level || 0) === 0
                    ? `No action within ${AUTO_FORWARD_DAYS} days`
                    : `No action within ${SUBSEQUENT_HOP_HOURS} hours after escalation`,
              },
            },
          },
          { new: true },
        );

        if (updated) {
          forwarded += 1;
          notifyFix(updated, "auto_forwarded");
        }
      } catch (err) {
        console.error(`[FixAutoForward] failed for ${r._id}:`, err.message);
      }
    }

    if (forwarded) {
      console.log(`[FixAutoForward] Auto-forwarded ${forwarded} request(s)`);
    }
  } catch (e) {
    console.error("[FixAutoForward]", e.message);
  }
};

cron.schedule("0 * * * *", () => run()); // hourly

module.exports = run;
