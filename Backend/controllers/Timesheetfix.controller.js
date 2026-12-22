const TimesheetFixRequest = require("../Models/TimesheetFixRequest.model");
const Timesheet = require("../Models/Timesheet.model");
const TimeLog = require("../Models/Timelog.model");
const Manager = require("../Models/manager.model");
const Admin = require("../Models/Admin.model");
const User = require("../Models/user.model");
const SuperAdmin = require("../Models/superadmin.model");
const {
  resolveActor,
  resolveOrgId,
  httpError,
} = require("../utils/heirarchy.utils");
const {
  ESCALATION_DAYS,
  resolveDirectReportingManager,
  resolveNextEscalationTarget,
} = require("../utils/reportingChain.utils");
const { endOfISTDay } = require("../utils/Istdate.utils");
const { createNotification } = require("../utils/Notification.utils");
const {
  recomputeJobHours,
  recomputeDayOvertimeSplit, // NOTE: must be added to module.exports of timelog.controller.js
  resolveDayType,
} = require("./timelog.controller");

// ─── constants ───────────────────────────────────────────────────────────────

// A request that sits with one approver for this long is auto-forwarded
// (see automatic/Timesheetfixautoforward.js).
const AUTO_FORWARD_DAYS = ESCALATION_DAYS;
const DAY_MS = 24 * 60 * 60 * 1000;

const PERSON_MODELS = { Manager, Admin, User, SuperAdmin };

// "?tab=fixes" makes the timesheet page open straight on the Fix Requests tab.
const PAGE_BY_MODEL = {
  User: "/employee-timesheet?tab=fixes",
  Manager: "/manager-timesheet?tab=fixes",
  Admin: "/admin-timesheet?tab=fixes",
  SuperAdmin: "/superadmin-timesheet?tab=fixes",
};

// ─── helpers ─────────────────────────────────────────────────────────────────

// Next person up the chain from a Manager/Admin. By default escalations/forwards
// never climb into SuperAdmin.
const getNextHandler = async (
  handlerId,
  handlerModel,
  organisation_id,
  { allowSuperAdmin = false } = {},
) =>
  resolveNextEscalationTarget({
    currentHandlerId: handlerId,
    currentHandlerModel: handlerModel,
    organisation_id,
    allowSuperAdmin,
  });

// Only the current assigned handler may act on a pending fix request.
// SuperAdmin sees/acts ONLY when the request is directly addressed to SuperAdmin.
const canActOnFix = (fix, actor) => {
  if (fix.status !== "PENDING") return false;
  return (
    fix.currentHandler?.toString() === actor.id.toString() &&
    fix.currentHandlerModel === actor.model
  );
};

// Mirrors automatic/Timesheetfixautoforward.js: first hop after
// AUTO_FORWARD_DAYS, every later hop after 48 hours.
const SUBSEQUENT_HOP_MS = 48 * 60 * 60 * 1000;
const autoForwardAt = (fix) =>
  new Date(
    new Date(fix.handler_assigned_at).getTime() +
      ((fix.escalation_level || 0) > 0
        ? SUBSEQUENT_HOP_MS
        : AUTO_FORWARD_DAYS * DAY_MS),
  );

const fmtMins = (m) => `${Math.floor(m / 60)}h ${m % 60}m`;

const fmtDate = (d) =>
  new Date(d).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

const personName = async (model, id) => {
  const Model = PERSON_MODELS[model];
  if (!Model || !id) return "an employee";
  const p = await Model.findById(id).select("f_name l_name name").lean();
  if (!p) return "an employee";
  return (
    [p.f_name, p.l_name].filter(Boolean).join(" ") || p.name || "an employee"
  );
};

// In-app notification. Never throws (createNotification is already guarded,
// this adds a second layer so a notification problem can't fail the request).
//   event: "new" | "approved" | "rejected" | "forwarded" | "auto_forwarded"
const notifyFix = async (fix, event, { comment = "" } = {}) => {
  try {
    const base = {
      organisation_id: fix.organisation_id,
      type: "timesheet",
      meta: { fixRequestId: fix._id, event },
    };
    const when = fmtDate(fix.log_date);
    const change = `${fmtMins(fix.original_minutes)} → ${fmtMins(fix.requested_minutes)}`;

    if (
      event === "new" ||
      event === "forwarded" ||
      event === "auto_forwarded"
    ) {
      if (fix.currentHandler && fix.currentHandlerModel) {
        const who = await personName(fix.requester_model, fix.requester);
        await createNotification({
          ...base,
          recipientModel: fix.currentHandlerModel,
          recipientId: fix.currentHandler,
          title: "Timesheet fix request",
          message:
            `${who} requested a timesheet fix for ${when} (${change}).` +
            (event === "auto_forwarded"
              ? " It was auto-forwarded to you because it was not actioned in time."
              : ""),
          link: PAGE_BY_MODEL[fix.currentHandlerModel] || null,
          priority: "high",
        });
      }
      if (event !== "new") {
        await createNotification({
          ...base,
          recipientModel: fix.requester_model,
          recipientId: fix.requester,
          title: "Timesheet fix request forwarded",
          message:
            event === "auto_forwarded"
              ? `Your fix request for ${when} was not actioned ${
                  (fix.escalation_level || 0) > 1
                    ? "within 48 hours"
                    : `within ${AUTO_FORWARD_DAYS} days`
                } and was forwarded to the next approver.`
              : `Your fix request for ${when} was forwarded to the next approver.`,
          link: PAGE_BY_MODEL[fix.requester_model] || null,
        });
      }
      return;
    }

    if (event === "approved" || event === "rejected") {
      await createNotification({
        ...base,
        recipientModel: fix.requester_model,
        recipientId: fix.requester,
        title:
          event === "approved"
            ? "Timesheet fix approved"
            : "Timesheet fix rejected",
        message:
          event === "approved"
            ? `Your fix request for ${when} (${change}) was approved and your timesheet has been updated.`
            : `Your fix request for ${when} was rejected.${comment ? ` Reason: ${comment}` : ""}`,
        link: PAGE_BY_MODEL[fix.requester_model] || null,
        priority: event === "rejected" ? "high" : "medium",
      });
    }
  } catch (err) {
    console.error("[TimesheetFix] notify failed:", err.message);
  }
};

// Atomically moves a PENDING request on. The filter pins the handler AND the
// moment it was assigned, so if the auto-forward job (or another approver)
// changed the request after we loaded it, this returns null instead of
// silently overwriting their change.
const transitionFix = async (fix, { set = {}, inc = null, historyEntry }) => {
  const update = { $set: set, $push: { history: historyEntry } };
  if (inc) update.$inc = inc;
  return TimesheetFixRequest.findOneAndUpdate(
    {
      _id: fix._id,
      status: "PENDING",
      currentHandler: fix.currentHandler,
      handler_assigned_at: fix.handler_assigned_at,
    },
    update,
    { new: true },
  );
};

const STALE_MSG =
  "This request was just updated by someone else (or auto-forwarded). Please refresh.";

// Re-sums a timesheet from its logs, using the same rules as submitTimesheet.
const recomputeTimesheetTotals = async (timesheetId, organisation_id) => {
  const ts = await Timesheet.findOne({ _id: timesheetId, organisation_id });
  if (!ts) return null;

  const logs = await TimeLog.find({ _id: { $in: ts.time_logs } });
  ts.total_minutes = logs.reduce((s, l) => s + l.duration_minutes, 0);
  ts.working_minutes = logs.reduce(
    (s, l) => s + (l.regular_minutes ?? l.duration_minutes),
    0,
  );
  ts.overtime_minutes = logs.reduce((s, l) => s + (l.overtime_minutes || 0), 0);
  ts.billable_minutes = logs
    .filter((l) => l.billable)
    .reduce((s, l) => s + l.duration_minutes, 0);
  ts.total_billed_amount =
    Math.round(logs.reduce((s, l) => s + (l.billed_amount || 0), 0) * 100) /
    100;
  await ts.save();
  return ts;
};

// Adds handler names + auto-forward date to a list of lean requests so the UI
// can show "With: <name> · auto-forwards on <date>".

const decorate = async (requests) => {
  const idsByModel = {};

  const getPersonId = (person) => {
    if (!person) return null;

    if (typeof person === "object") {
      return person._id || person.id || null;
    }

    return person;
  };

  const addPerson = (model, person) => {
    const id = getPersonId(person);

    if (!model || !id || !PERSON_MODELS[model]) return;

    (idsByModel[model] ||= new Set()).add(String(id));
  };

  for (const r of requests) {
    // Current approver
    addPerson(r.currentHandlerModel, r.currentHandler);

    // Requester
    addPerson(r.requester_model, r.requester);

    // Every person in the approval history
    for (const h of r.history || []) {
      addPerson(h.by_model, h.by);
      addPerson(h.to_model, h.to);
    }
  }

  const names = {};

  await Promise.all(
    Object.entries(idsByModel).map(async ([model, ids]) => {
      const Model = PERSON_MODELS[model];

      const people = await Model.find({
        _id: { $in: [...ids] },
      })
        .select("f_name l_name name")
        .lean();

      for (const p of people) {
        names[`${model}:${p._id}`] =
          [p.f_name, p.l_name].filter(Boolean).join(" ") || p.name || "Unknown";
      }
    }),
  );

  return requests.map((r) => ({
    ...r,

    current_handler_name: r.currentHandler
      ? names[`${r.currentHandlerModel}:${r.currentHandler}`] || null
      : null,

    requester_name:
      names[`${r.requester_model}:${getPersonId(r.requester)}`] ||
      (typeof r.requester === "object"
        ? [r.requester?.f_name, r.requester?.l_name].filter(Boolean).join(" ")
        : null) ||
      null,

    history: (r.history || []).map((h) => ({
      ...h,

      by_name: h.by ? names[`${h.by_model}:${h.by}`] || "Unknown" : null,

      to_name: h.to ? names[`${h.to_model}:${h.to}`] || "Unknown" : null,
    })),

    auto_forward_at: r.status === "PENDING" ? autoForwardAt(r) : null,
  }));
};

// ─── POST /timesheet/fix-requests ────────────────────────────────────────────
// Body: { timeLogId, requestedMinutes, reason }

const createFixRequest = async (req, res, next) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);
  const { timeLogId, requestedMinutes, reason } = req.body;

  if (!timeLogId || !requestedMinutes || !reason?.trim())
    return next(
      httpError("timeLogId, requestedMinutes and reason are required", 400),
    );

  const minutes = Number(requestedMinutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
    return next(
      httpError(
        "requestedMinutes must be a whole number between 1 and 1440",
        400,
      ),
    );
  if (reason.trim().length > 500)
    return next(httpError("Reason must be 500 characters or fewer", 400));

  const log = await TimeLog.findOne({
    _id: timeLogId,
    organisation_id,
    logged_by: actor.id,
    logged_by_model: actor.model,
  });
  if (!log) return next(httpError("Time log not found", 404));
  if (!["submitted", "approved"].includes(log.status))
    return next(httpError("Draft/rejected logs can be edited directly", 400));
  if (!log.timesheet)
    return next(httpError("This time log is not part of a timesheet", 400));
  if (minutes === log.duration_minutes)
    return next(
      httpError("Requested time is the same as the current time", 400),
    );

  // first approver: direct reporting manager (Admin/Manager/SuperAdmin if direct)
  const first = await resolveDirectReportingManager({
    actorId: actor.id,
    actorModel: actor.model,
    organisation_id,
  });
  if (!first)
    return next(httpError("No manager assigned to route this request", 400));

  try {
    const doc = await TimesheetFixRequest.create({
      organisation_id,
      requester: actor.id,
      requester_model: actor.model,
      timesheet: log.timesheet,
      time_log: log._id,
      log_date: log.log_date,
      original_minutes: log.duration_minutes,
      requested_minutes: minutes,
      reason: reason.trim(),
      currentHandler: first.handler,
      currentHandlerModel: first.model,
      handler_assigned_at: new Date(),
      history: [
        {
          action: "SUBMITTED",
          by: actor.id,
          by_model: actor.model,
          to: first.handler,
          to_model: first.model,
          comment: reason.trim(),
        },
      ],
    });

    notifyFix(doc, "new");
    res
      .status(201)
      .json({ success: true, message: "Fix request submitted", request: doc });
  } catch (e) {
    if (e.code === 11000)
      return next(
        httpError("An open fix request already exists for this entry", 409),
      );
    throw e;
  }
};

// ─── GET /timesheet/fix-requests/mine ────────────────────────────────────────

const getMyFixRequests = async (req, res) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);

  const requests = await TimesheetFixRequest.find({
    organisation_id,
    requester: actor.id,
    requester_model: actor.model,
  })
    .sort({ createdAt: -1 })
    .populate({
      path: "time_log",
      select: "job note duration_minutes log_date",
      populate: { path: "job", select: "title" },
    })
    .lean();

  res.status(200).json({
    success: true,
    count: requests.length,
    requests: await decorate(requests),
  });
};

// ─── GET /timesheet/fix-requests/pending ─────────────────────────────────────
// Approver inbox. Oldest first so the ones closest to auto-forward come first.

const getPendingFixRequests = async (req, res) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);

  const filter = {
    organisation_id,
    status: "PENDING",
    currentHandler: actor.id,
    currentHandlerModel: actor.model,
  };

  const requests = await TimesheetFixRequest.find(filter)
    .sort({ handler_assigned_at: 1 })
    .populate("requester", "f_name l_name work_email")
    .populate({
      path: "time_log",
      select: "job note duration_minutes log_date",
      populate: { path: "job", select: "title" },
    })
    .lean();

  res.status(200).json({
    success: true,
    count: requests.length,
    requests: await decorate(requests),
  });
};

// ─── POST /timesheet/fix-requests/approve ────────────────────────────────────
// Body: { requestId, remarks? }
// Applies the change to the time log (old value kept in edit_history),
// re-splits the day's overtime and re-sums the timesheet totals.
//
// Heads-up: if payroll for this period was already generated, it is NOT
// recalculated here. Decide whether to block such fixes or flag payroll.

const approveFixRequest = async (req, res, next) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);
  const { requestId, remarks } = req.body;

  if (!requestId) return next(httpError("requestId is required", 400));

  const fix = await TimesheetFixRequest.findOne({
    _id: requestId,
    organisation_id,
  });
  if (!fix) return next(httpError("Fix request not found", 404));
  if (fix.status !== "PENDING")
    return next(httpError("Request is already closed", 400));
  if (
    fix.requester.toString() === actor.id.toString() &&
    fix.requester_model === actor.model
  )
    return next(httpError("You cannot approve your own request", 403));
  if (!canActOnFix(fix, actor))
    return next(httpError("This request is not in your queue", 403));

  const log = await TimeLog.findOne({ _id: fix.time_log, organisation_id });
  if (!log) return next(httpError("The time log no longer exists", 404));

  // Claim the request first so a concurrent action (or the auto-forward job)
  // can't also act on it.
  const claimed = await transitionFix(fix, {
    set: {
      status: "APPROVED",
      currentHandler: null,
      currentHandlerModel: null,
    },
    historyEntry: {
      action: "APPROVED",
      by: actor.id,
      by_model: actor.model,
      comment: (remarks || "").slice(0, 500),
    },
  });
  if (!claimed) return next(httpError(STALE_MSG, 409));

  try {
    const owner = { id: log.logged_by, model: log.logged_by_model };
    const dayStart = log.log_date;
    const dayEnd = endOfISTDay(dayStart);
    const dayType = await resolveDayType(dayStart, organisation_id, owner);

    log.edit_history.push({
      edited_by: actor.id,
      edited_by_model: actor.model,
      previous_duration_minutes: log.duration_minutes,
      previous_note: log.note,
      reason: `Fix request approved: ${fix.reason}`.slice(0, 500),
    });
    log.duration_minutes = fix.requested_minutes;
    log.day_type = dayType;
    await log.save(); // pre-save hook recalculates billed_amount

    // Same follow-ups updateTimeLog does, so the day/job/timesheet stay consistent.
    await recomputeDayOvertimeSplit({
      organisation_id,
      actor: owner,
      dayStart,
      dayEnd,
      dayType,
    });
    await recomputeJobHours(log.job);
    await recomputeTimesheetTotals(fix.timesheet, organisation_id);
  } catch (err) {
    // Put the request back so it can be retried rather than being marked
    // approved with the time log unchanged.
    await TimesheetFixRequest.updateOne(
      { _id: fix._id },
      {
        $set: {
          status: "PENDING",
          currentHandler: fix.currentHandler,
          currentHandlerModel: fix.currentHandlerModel,
          handler_assigned_at: fix.handler_assigned_at,
        },
        $pop: { history: 1 },
      },
    );
    console.error("[TimesheetFix] approve failed, request restored:", err);
    return next(
      httpError(
        "Could not apply the fix. Nothing was approved; please try again.",
        500,
      ),
    );
  }

  notifyFix(claimed, "approved");
  res
    .status(200)
    .json({ success: true, message: "Fix request approved", request: claimed });
};

// ─── POST /timesheet/fix-requests/reject ─────────────────────────────────────
// Body: { requestId, comment }  (comment is required)

const rejectFixRequest = async (req, res, next) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);
  const { requestId, comment } = req.body;

  if (!requestId) return next(httpError("requestId is required", 400));
  if (!comment?.trim())
    return next(httpError("A reason is required to reject", 400));

  const fix = await TimesheetFixRequest.findOne({
    _id: requestId,
    organisation_id,
  });
  if (!fix) return next(httpError("Fix request not found", 404));
  if (fix.status !== "PENDING")
    return next(httpError("Request is already closed", 400));
  if (
    fix.requester.toString() === actor.id.toString() &&
    fix.requester_model === actor.model
  )
    return next(httpError("You cannot reject your own request", 403));
  if (!canActOnFix(fix, actor))
    return next(httpError("This request is not in your queue", 403));

  const trimmed = comment.trim().slice(0, 500);
  const updated = await transitionFix(fix, {
    set: {
      status: "REJECTED",
      currentHandler: null,
      currentHandlerModel: null,
    },
    historyEntry: {
      action: "REJECTED",
      by: actor.id,
      by_model: actor.model,
      comment: trimmed,
    },
  });
  if (!updated) return next(httpError(STALE_MSG, 409));

  notifyFix(updated, "rejected", { comment: trimmed });
  res
    .status(200)
    .json({ success: true, message: "Fix request rejected", request: updated });
};

// ─── POST /timesheet/fix-requests/forward ────────────────────────────────────
// Body: { requestId, comment? }
// Sends the request to the approver's own reporting manager. The 7-day clock
// restarts for the new approver.

const forwardFixRequest = async (req, res, next) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);
  const { requestId, comment } = req.body;

  if (!requestId) return next(httpError("requestId is required", 400));

  const fix = await TimesheetFixRequest.findOne({
    _id: requestId,
    organisation_id,
  });
  if (!fix) return next(httpError("Fix request not found", 404));
  if (fix.status !== "PENDING")
    return next(httpError("Request is already closed", 400));
  if (!["Manager", "Admin"].includes(actor.model))
    return next(
      httpError("Only a Manager or Admin can forward a request", 403),
    );
  if (!canActOnFix(fix, actor))
    return next(httpError("This request is not in your queue", 403));

  const next_ = await getNextHandler(actor.id, actor.model, organisation_id, {
    allowSuperAdmin: false,
  });
  if (!next_)
    return next(
      httpError(
        "No non-SuperAdmin reporting manager available to forward this request.",
        400,
      ),
    );

  const updated = await transitionFix(fix, {
    set: {
      currentHandler: next_.handler,
      currentHandlerModel: next_.model,
      handler_assigned_at: new Date(), // restart the 7-day clock
    },
    inc: { escalation_level: 1 },
    historyEntry: {
      action: "FORWARDED",
      by: actor.id,
      by_model: actor.model,
      to: next_.handler,
      to_model: next_.model,
      comment: (comment || "").slice(0, 500),
    },
  });
  if (!updated) return next(httpError(STALE_MSG, 409));

  notifyFix(updated, "forwarded");
  res.status(200).json({
    success: true,
    message: "Fix request forwarded",
    request: updated,
  });
};

module.exports = {
  createFixRequest,
  getMyFixRequests,
  getPendingFixRequests,
  approveFixRequest,
  rejectFixRequest,
  forwardFixRequest,
  // shared with automatic/Timesheetfixautoforward.js
  getNextHandler,
  notifyFix,
  transitionFix,
  AUTO_FORWARD_DAYS,
};
