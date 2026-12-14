const cron = require("node-cron");
const TimesheetFixRequest = require("../Models/TimesheetFixRequest.model");
const { resolveNextEscalationTarget } = require("../utils/reportingChain.utils");
const {
  notifyFix,
  AUTO_FORWARD_DAYS,
} = require("../controllers/Timesheetfix.controller");

const DAY_MS = 24 * 60 * 60 * 1000;

// Finds fix requests that have sat with the same approver for AUTO_FORWARD_DAYS
// (7 days) and moves each one to the next non-SuperAdmin reporting manager.
// Requests NEVER auto-forward into SuperAdmin — only people who directly report
// to SuperAdmin send requests to SuperAdmin.
const run = async (opts) => {
  const requestId = opts && opts.requestId ? opts.requestId : null;
  try {
    const cutoff = new Date(Date.now() - AUTO_FORWARD_DAYS * DAY_MS);
    const filter = {
      status: "PENDING",
      currentHandlerModel: { $in: ["Manager", "Admin"] },
      handler_assigned_at: { $lte: cutoff },
    };
    if (requestId) filter._id = requestId;
    const overdue = await TimesheetFixRequest.find(filter).lean();

    let forwarded = 0;

    for (const r of overdue) {
      try {
        if (r.currentHandlerModel === "SuperAdmin") continue;

<<<<<<< HEAD
        let next = await getNextHandler(
          r.currentHandler,
          r.currentHandlerModel,
          r.organisation_id,
        );

        // Safety: use the SuperAdmin when there is no reporting manager, when
        // the stored role is not one we can route to, or when the next person
        // would be the requester themselves (they cannot approve their own
        // request, so it would be stuck).
        const validModel = ["Manager", "Admin", "SuperAdmin"].includes(
          next?.model,
        );
        const isRequester =
          next &&
          String(next.handler) === String(r.requester) &&
          next.model === r.requester_model;
        if (!next || !validModel || isRequester) {
          next = { handler: r.organisation_id, model: "SuperAdmin" };
        }
=======
        const visited = (r.history || []).map((h) => h.to).filter(Boolean);
        const next = await resolveNextEscalationTarget({
          currentHandlerId: r.currentHandler,
          currentHandlerModel: r.currentHandlerModel,
          organisation_id: r.organisation_id,
          allowSuperAdmin: false,
          visited,
        });
        if (!next) continue;
>>>>>>> 61e1f6eb73824b7f9d9c88a7ca3daf9d9ed7534c

        // Atomic: only succeeds if nobody acted on the request since we read it
        // (an approver approving at the same moment, or another server instance).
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
              handler_assigned_at: new Date(), // new approver gets a fresh 7-day clock
            },
            $inc: { escalation_level: 1 },
            $push: {
              history: {
                action: "AUTO_FORWARDED",
                by_model: "System",
                to: next.handler,
                to_model: next.model,
                comment: `No action within ${AUTO_FORWARD_DAYS} days`,
              },
            },
          },
          { new: true },
        );

        if (updated) {
          forwarded += 1;
          notifyFix(updated, "auto_forwarded"); // new approver + employee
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
