const cron = require("node-cron");
const TimesheetFixRequest = require("../Models/TimesheetFixRequest.model");
const {
  getNextHandler,
  notifyFix,
  AUTO_FORWARD_DAYS,
} = require("../controllers/Timesheetfix.controller");

const DAY_MS = 24 * 60 * 60 * 1000;

// Finds fix requests that have sat with the same approver for AUTO_FORWARD_DAYS
// and moves each one to the next approver up the chain. At the top of the
// manager/admin chain the request goes to the organisation's SuperAdmin
// (organisation_id is the SuperAdmin's _id).
//
// run({ requestId }) limits the run to ONE request. It is only used by
// scripts/Testfixautoforward.js so testing never touches other people's
// requests. The cron calls run() with no usable options, so it processes all.
const run = async (opts) => {
  const requestId = opts && opts.requestId ? opts.requestId : null;
  try {
    const cutoff = new Date(Date.now() - AUTO_FORWARD_DAYS * DAY_MS);
    const filter = { status: "PENDING", handler_assigned_at: { $lte: cutoff } };
    if (requestId) filter._id = requestId;
    const overdue = await TimesheetFixRequest.find(filter).lean();

    let forwarded = 0;

    for (const r of overdue) {
      try {
        // Already with the SuperAdmin: nobody left to forward to.
        if (r.currentHandlerModel === "SuperAdmin") continue;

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
              handler_assigned_at: new Date(), // new approver gets a fresh clock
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
