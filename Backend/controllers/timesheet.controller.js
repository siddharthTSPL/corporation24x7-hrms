const Timesheet = require("../Models/Timesheet.model");
const Notification = require("../Models/Notification.model");
const TimeLog = require("../Models/Timelog.model");
const Manager = require("../Models/manager.model");
const {
  resolveCustomRouting,
  isInPool,
} = require("../utils/approvalFlow.utils");
const {
  resolveDirectReportingManager,
  resolveNextEscalationTarget,
} = require("../utils/reportingChain.utils");
const Admin = require("../Models/Admin.model");
const User = require("../Models/user.model");
const TSJob = require("../Models/Tsjob.model");
const {
  resolveActor,
  resolveOrgId,
  getDirectReportIds,
  httpError,
} = require("../utils/heirarchy.utils");
const {
  getISTDateParts,
  istDateFromYMD,
  parseISTDateOnly,
  endOfISTDay,
  toISTKey,
} = require("../utils/Istdate.utils");
const {
  getWeekOffMapForRange,
  getDayTypeMapForRange,
} = require("../automatic/weekoffcalendar");
const {
  notifyTimesheetPending,
  notifyTimesheetDecision,
} = require("../utils/Timesheetnotify.utils");
const { resolveHistoryActor } = require("../utils/leaveHistory.plugin");

// Display name of the logged-in person (taken straight from the auth middleware,
// so it never depends on a database lookup).
const actorDisplayName = (req) => {
  const d =
    (req.actorModel === "User" && req.employee) ||
    req.superAdmin ||
    req.admin ||
    req.manager ||
    req.employee;
  if (!d) return null;
  const n = `${d.f_name || ""} ${d.l_name || ""}`.trim();
  return n || d.organisation_name || null;
};

// Adds approvedByName / rejectedByName / currentHandlerName (+ Role) to lean
// timesheets so the UI can show WHO approved or WHO it is pending with, even
// for timesheets that were created before statusHistory existed.
const withActorNames = async (timesheets) => {
  try {
    const cache = new Map();
    const who = async (id, model) => {
      if (!id) return null;
      const key = `${model || ""}:${id}`;
      if (!cache.has(key))
        cache.set(key, await resolveHistoryActor(id, model || undefined));
      return cache.get(key);
    };
    for (const ts of timesheets) {
      const [ap, rj, hd] = await Promise.all([
        who(ts.approved_by, ts.approved_by_model),
        who(ts.rejected_by, ts.rejected_by_model),
        who(ts.currentHandler, ts.currentHandlerModel),
      ]);
      ts.approvedByName = ap?.name || null;
      ts.approvedByRole = ap?.role || null;
      ts.rejectedByName = rj?.name || null;
      ts.rejectedByRole = rj?.role || null;
      ts.currentHandlerName = hd?.name || null;
      ts.currentHandlerRole = hd?.role || null;
      if (ts.owner && typeof ts.owner === "object" && ts.owner.f_name) {
        ts.ownerName =
          `${ts.owner.f_name || ""} ${ts.owner.l_name || ""}`.trim();
      } else if (!ts.ownerName) {
        const ow = await who(ts.owner, ts.owner_model);
        ts.ownerName = ow?.name || null;
      }
    }
  } catch (_) {
    /* names are a display extra - never break the list */
  }
  return timesheets;
};

// ─── helpers ─────────────────────────────────────────────────────────────────

// Computes Monday 00:00 IST .. next Monday 00:00 IST for the IST calendar
// week that `anyDateInWeek` falls in. Built on the IST date utils instead of
// Date.getDay()/setDate()/setHours(), which read/write the SERVER PROCESS's
// local timezone - correct on a box set to Asia/Kolkata, wrong (usually UTC)
// on a virtual server, which shifts week boundaries and drops time logs.
const getWeekBounds = (anyDateInWeek) => {
  const anchor =
    typeof anyDateInWeek === "string" &&
    /^\d{4}-\d{2}-\d{2}/.test(anyDateInWeek)
      ? parseISTDateOnly(anyDateInWeek)
      : new Date(anyDateInWeek);

  const { year, month, day, weekday } = getISTDateParts(anchor);
  const diffToMonday = weekday === 0 ? -6 : 1 - weekday;

  const mondayUTCInstant =
    istDateFromYMD(year, month, day).getTime() +
    diffToMonday * 24 * 60 * 60 * 1000;
  const start = new Date(mondayUTCInstant);
  const end = new Date(mondayUTCInstant + 7 * 24 * 60 * 60 * 1000);
  return { start, end };
};

const resolveAdminApproval = async (adminId, organisation_id) => {
  const targetAdmin = await Admin.findOne({ _id: adminId, organisation_id })
    .select("reporting_manager_model")
    .lean();
  return {
    handler: adminId,
    status:
      targetAdmin?.reporting_manager_model === "Admin"
        ? "pending_coadmin"
        : "pending_admin",
  };
};

// Escalation / forwarding from a Manager or Admin NEVER ascends into SuperAdmin.
const getManagerNextHandler = async (
  managerId,
  organisation_id,
  visited = [],
) => {
  const next = await resolveNextEscalationTarget({
    currentHandlerId: managerId,
    currentHandlerModel: "Manager",
    organisation_id,
    allowSuperAdmin: false,
    visited,
  });
  if (!next) return null;
  const adminRoute =
    next.model === "Admin"
      ? await resolveAdminApproval(next.handler, organisation_id)
      : null;
  return {
    handler: adminRoute?.handler || next.handler,
    handlerModel: next.model,
    status: adminRoute?.status || "pending_reporting_manager",
  };
};

const PENDING_TIMESHEET_STATUSES = [
  "pending_manager",
  "pending_reporting_manager",
  "pending_coadmin",
  "pending_admin",
  "pending_superadmin",
];

// Who may act on a pending timesheet: the current handler, an admin in the
// custom approver pool, or a parent Admin acting for a direct Co-Admin.
// SuperAdmin acts ONLY on timesheets routed directly to SuperAdmin.
const canActOnTimesheet = async (timesheet, actor) => {
  if (
    timesheet.currentHandler?.toString() === actor.id.toString() &&
    timesheet.currentHandlerModel === actor.model
  )
    return true;
  if (actor.model === "Admin" && isInPool(timesheet, actor.id)) return true;
  if (
    actor.model === "Admin" &&
    timesheet.currentHandlerModel === "Admin" &&
    timesheet.currentHandler &&
    PENDING_TIMESHEET_STATUSES.includes(timesheet.status)
  ) {
    return !!(await Admin.exists({
      _id: timesheet.currentHandler,
      reporting_manager: actor.id,
      reporting_manager_model: "Admin",
    }));
  }
  return false;
};

const isTimesheetOwner = (timesheet, actor) =>
  timesheet.owner?.toString() === actor.id.toString() &&
  timesheet.owner_model === actor.model;

// Resolve the first handler in the approval chain for the given actor.
// Only requesters who report directly to SuperAdmin ever go to SuperAdmin.
const resolveFirstHandler = async ({ actor, organisation_id }) => {
  const customRole =
    actor.model === "User"
      ? "Employee"
      : actor.model === "Manager"
        ? "Manager"
        : null;
  if (customRole) {
    const custom = await resolveCustomRouting({
      organisation_id,
      module: "timesheet",
      requesterRole: customRole,
    });
    if (custom) {
      return {
        handler: custom.primary,
        handlerModel: "Admin",
        status: custom.status,
        pool: custom.pool,
      };
    }
  }

  const direct = await resolveDirectReportingManager({
    actorId: actor.id,
    actorModel: actor.model,
    organisation_id,
  });
  if (!direct) return null;

  if (actor.model === "User") {
    return {
      handler: direct.handler,
      handlerModel: direct.model,
      status: "pending_manager",
    };
  }

  if (direct.model === "Admin") {
    const adminRoute = await resolveAdminApproval(
      direct.handler,
      organisation_id,
    );
    return {
      handler: adminRoute.handler,
      handlerModel: "Admin",
      status: adminRoute.status,
    };
  }

  if (direct.model === "SuperAdmin") {
    return {
      handler: direct.handler,
      handlerModel: "SuperAdmin",
      status: "pending_superadmin",
    };
  }

  return {
    handler: direct.handler,
    handlerModel: "Manager",
    status: "pending_reporting_manager",
  };
};

// ─── submitTimesheet ──────────────────────────────────────────────────────────
// Collects all draft logs for the week and submits them as a timesheet.
// Routes to the correct first handler automatically.

const submitTimesheet = async (req, res, next) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);
  const { week_start } = req.body;

  if (!week_start) return next(httpError("week_start is required", 400));

  const { start, end } = getWeekBounds(week_start);

  const logs = await TimeLog.find({
    organisation_id,
    logged_by: actor.id,
    logged_by_model: actor.model,
    log_date: { $gte: start, $lt: end },
    status: "draft",
  });

  if (!logs.length) {
    return next(httpError("No draft time logs found for this week", 400));
  }

  const routing = await resolveFirstHandler({ actor, organisation_id });

  let timesheet = await Timesheet.findOne({
    organisation_id,
    owner: actor.id,
    week_start: start,
  });

  // FIX (false LOP): extra entries logged for a week whose timesheet is already
  // pending/approved used to hit a 409 and stay "draft" forever, so those days
  // counted as LOP in payroll even though the employee had filled them.
  // They are now merged into the existing week's timesheet.
  let mergeIntoExisting = false;
  let wasApproved = false;
  if (timesheet) {
    if (["draft", "rejected"].includes(timesheet.status)) {
      timesheet.handlerChain = [];
    } else if (
      PENDING_TIMESHEET_STATUSES.includes(timesheet.status) ||
      timesheet.status === "approved"
    ) {
      mergeIntoExisting = true;
      wasApproved = timesheet.status === "approved";
    } else {
      return next(
        httpError(
          `Timesheet is already ${timesheet.status} and cannot be re-submitted`,
          409,
        ),
      );
    }
  } else {
    timesheet = new Timesheet({
      organisation_id,
      owner: actor.id,
      owner_model: actor.model,
      week_start: start,
      week_end: end,
    });
  }

  const existingLogs =
    mergeIntoExisting && timesheet.time_logs?.length
      ? await TimeLog.find({ _id: { $in: timesheet.time_logs } })
      : [];
  const allLogs = [...existingLogs, ...logs];

  const totalMinutes = allLogs.reduce((s, l) => s + l.duration_minutes, 0);
  const workingMinutes = allLogs.reduce(
    (s, l) => s + (l.regular_minutes ?? l.duration_minutes),
    0,
  );
  const overtimeMinutes = allLogs.reduce(
    (s, l) => s + (l.overtime_minutes || 0),
    0,
  );
  const billableMinutes = allLogs
    .filter((l) => l.billable)
    .reduce((s, l) => s + l.duration_minutes, 0);
  const totalBilledAmount = allLogs.reduce(
    (s, l) => s + (l.billed_amount || 0),
    0,
  );

  timesheet.time_logs = allLogs.map((l) => l._id);
  timesheet.total_minutes = totalMinutes;
  timesheet.working_minutes = workingMinutes;
  timesheet.overtime_minutes = overtimeMinutes;
  timesheet.billable_minutes = billableMinutes;
  timesheet.total_billed_amount = Math.round(totalBilledAmount * 100) / 100;

  // Still pending: keep it in the same approver's queue, only totals change.
  // Fresh / rejected / previously-approved: route again for approval.
  if (!(mergeIntoExisting && !wasApproved)) {
    timesheet.currentHandler = routing?.handler || null;
    timesheet.currentHandlerModel = routing?.handlerModel || null;
    timesheet.approverPool = routing?.pool || [];
    timesheet.status = routing ? routing.status : "approved";
    if (routing) timesheet.approved_by = null;
    timesheet.escalation_level = 0;
    timesheet.last_escalated_at = null;
    if (wasApproved) timesheet.handlerChain = [];
  }
  timesheet.submitted_at = new Date();
  timesheet.$locals.submitterName = actorDisplayName(req);

  await timesheet.save();

  await TimeLog.updateMany(
    { _id: { $in: logs.map((l) => l._id) } },
    {
      $set: {
        status: timesheet.status === "approved" ? "approved" : "submitted",
        timesheet: timesheet._id,
      },
    },
  );

  if (timesheet.status === "approved") {
    notifyTimesheetDecision({ timesheetId: timesheet._id });
  } else {
    notifyTimesheetPending({ timesheetId: timesheet._id });
  }

  res
    .status(200)
    .json({ success: true, message: "Timesheet submitted", timesheet });
};

// ─── getMyTimesheets ──────────────────────────────────────────────────────────

const getMyTimesheets = async (req, res, next) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);

  const timesheets = await Timesheet.find({
    organisation_id,
    owner: actor.id,
    owner_model: actor.model,
  })
    .sort({ week_start: -1 })
    .lean();

  await withActorNames(timesheets);
  const myName = actorDisplayName(req);
  if (myName)
    timesheets.forEach((t) => {
      t.ownerName = myName;
    });
  res.status(200).json({ success: true, count: timesheets.length, timesheets });
};

// ─── getPendingApprovals ──────────────────────────────────────────────────────
// Returns all timesheets currently in this actor's approval queue.

const getPendingApprovals = async (req, res, next) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);

  let coAdminIds = [];
  if (actor.model === "Admin") {
    const coAdmins = await Admin.find({
      organisation_id,
      reporting_manager: actor.id,
      reporting_manager_model: "Admin",
    })
      .select("_id")
      .lean();
    coAdminIds = coAdmins.map((a) => a._id);
  }

  const timesheets = await Timesheet.find({
    organisation_id,
    ...(actor.model === "Admin"
      ? {
          $or: [
            { currentHandler: actor.id, currentHandlerModel: "Admin" },
            { approverPool: actor.id },
            ...(coAdminIds.length
              ? [
                  {
                    currentHandler: { $in: coAdminIds },
                    currentHandlerModel: "Admin",
                  },
                ]
              : []),
          ],
        }
      : { currentHandler: actor.id, currentHandlerModel: actor.model }),
    $nor: [{ owner: actor.id, owner_model: actor.model }],
    status: {
      $in: [
        "pending_manager",
        "pending_reporting_manager",
        "pending_coadmin",
        "pending_admin",
        "pending_superadmin",
      ],
    },
  })
    .populate("owner", "f_name l_name work_email")
    .sort({ submitted_at: 1 })
    .lean();

  await withActorNames(timesheets);
  res.status(200).json({ success: true, count: timesheets.length, timesheets });
};

// ─── approveTimesheet ─────────────────────────────────────────────────────────
// Manager (or current approver) approval is final — no forwarding to Admin.

// Timesheets that the logged-in person approved earlier, newest first.
const getApprovedByMe = async (req, res) => {
  const actor = resolveActor(req);
  const timesheets = await Timesheet.find({
    organisation_id: resolveOrgId(req),
    status: "approved",
    approved_by: actor.id,
    approved_by_model: actor.model,
  })
    .populate("owner", "f_name l_name work_email")
    .sort({ week_start: -1 })
    .limit(100)
    .lean();

  await withActorNames(timesheets);
  res.status(200).json({ success: true, count: timesheets.length, timesheets });
};

const approveTimesheet = async (req, res, next) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);
  const { timesheetId, remarks } = req.body;

  if (!timesheetId) return next(httpError("timesheetId is required", 400));

  const timesheet = await Timesheet.findOne({
    _id: timesheetId,
    organisation_id,
  });
  if (!timesheet) return next(httpError("Timesheet not found", 404));
  if (isTimesheetOwner(timesheet, actor)) {
    return next(httpError("You cannot approve your own timesheet", 403));
  }

  if (!(await canActOnTimesheet(timesheet, actor))) {
    return next(httpError("This timesheet is not in your queue", 403));
  }

  timesheet.status = "approved";
  timesheet.approved_by = actor.id;
  timesheet.approved_by_model = actor.model;

  timesheet.rejected_by = null;
  timesheet.rejected_by_model = null;

  timesheet.remarks = remarks || "";
  timesheet.currentHandler = null;
  timesheet.currentHandlerModel = null;
  timesheet.approverPool = [];

  await timesheet.save();
  await TimeLog.updateMany(
    { timesheet: timesheet._id },
    { $set: { status: "approved" } },
  );

  notifyTimesheetDecision({ timesheetId: timesheet._id });

  res
    .status(200)
    .json({ success: true, message: "Timesheet approved", timesheet });
};

// ─── rejectTimesheet ──────────────────────────────────────────────────────────
// Current handler rejects — logs reset to draft so the owner can revise and re-submit.

const rejectTimesheet = async (req, res, next) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);
  const { timesheetId, remarks } = req.body;

  if (!timesheetId) return next(httpError("timesheetId is required", 400));
  const rejectionReason = typeof remarks === "string" ? remarks.trim() : "";
  if (!rejectionReason) {
    return next(httpError("remarks are required when rejecting", 400));
  }
  if (rejectionReason.length > 500) {
    return next(httpError("remarks must be 500 characters or fewer", 400));
  }

  const timesheet = await Timesheet.findOne({
    _id: timesheetId,
    organisation_id,
  });
  if (!timesheet) return next(httpError("Timesheet not found", 404));
  if (isTimesheetOwner(timesheet, actor)) {
    return next(httpError("You cannot reject your own timesheet", 403));
  }

  if (!(await canActOnTimesheet(timesheet, actor)))
    return next(httpError("This timesheet is not in your queue", 403));

  timesheet.status = "rejected";
  timesheet.rejected_by = actor.id;
  timesheet.rejected_by_model = actor.model;

  timesheet.approved_by = null;
  timesheet.approved_by_model = null;

  timesheet.remarks = rejectionReason;
  timesheet.currentHandler = null;
  timesheet.currentHandlerModel = null;
  timesheet.approverPool = [];

  await timesheet.save();
  // Reset logs to draft so owner can edit and re-submit
  await TimeLog.updateMany(
    { timesheet: timesheet._id },
    { $set: { status: "draft", timesheet: null } },
  );

  notifyTimesheetDecision({ timesheetId: timesheet._id });

  res
    .status(200)
    .json({ success: true, message: "Timesheet rejected", timesheet });
};

// ─── forwardTimesheet ─────────────────────────────────────────────────────────
// A Manager forwards the timesheet up to their reporting manager (another Manager or Admin).
// An Admin can also forward to SuperAdmin using this same endpoint.

const forwardTimesheet = async (req, res, next) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);
  const { timesheetId, remarks } = req.body;

  if (!timesheetId) return next(httpError("timesheetId is required", 400));

  if (!["Manager", "Admin"].includes(actor.model)) {
    return next(httpError("Only Manager or Admin can forward timesheets", 403));
  }

  const timesheet = await Timesheet.findOne({
    _id: timesheetId,
    organisation_id,
  });
  if (!timesheet) return next(httpError("Timesheet not found", 404));
  if (isTimesheetOwner(timesheet, actor)) {
    return next(httpError("You cannot forward your own timesheet", 403));
  }

  if (!(await canActOnTimesheet(timesheet, actor)))
    return next(httpError("This timesheet is not in your queue", 403));

  const target = await resolveNextEscalationTarget({
    currentHandlerId: actor.id,
    currentHandlerModel: actor.model,
    organisation_id,
    allowSuperAdmin: false,
    visited: timesheet.handlerChain || [],
  });
  if (!target) {
    return next(
      httpError(
        "No non-SuperAdmin reporting manager available to forward this timesheet.",
        400,
      ),
    );
  }

  let nextHandler = target.handler;
  const nextHandlerModel = target.model;
  let nextStatus = "pending_reporting_manager";
  if (nextHandlerModel === "Admin") {
    const adminRoute = await resolveAdminApproval(nextHandler, organisation_id);
    nextHandler = adminRoute.handler;
    nextStatus = adminRoute.status;
  }

  timesheet.handlerChain.push(actor.id);
  timesheet.currentHandler = nextHandler;
  timesheet.currentHandlerModel = nextHandlerModel;
  timesheet.approverPool = [];
  timesheet.status = nextStatus;
  timesheet.remarks = remarks || "";
  timesheet.submitted_at = timesheet.submitted_at || new Date();
  timesheet.last_escalated_at = new Date();

  await timesheet.save();

  notifyTimesheetPending({ timesheetId: timesheet._id, forwarded: true });

  res
    .status(200)
    .json({ success: true, message: "Timesheet forwarded", timesheet });
};

// ─── recallTimesheet ──────────────────────────────────────────────────────────
// Owner recalls a submitted timesheet back to draft (only while still pending).

const recallTimesheet = async (req, res, next) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);
  const { timesheetId } = req.body;

  if (!timesheetId) return next(httpError("timesheetId is required", 400));

  const timesheet = await Timesheet.findOne({
    _id: timesheetId,
    organisation_id,
    owner: actor.id,
    owner_model: actor.model,
  });
  if (!timesheet) return next(httpError("Timesheet not found", 404));

  const pendingStatuses = [
    "pending_manager",
    "pending_reporting_manager",
    "pending_coadmin",
    "pending_admin",
    "pending_superadmin",
  ];
  if (!pendingStatuses.includes(timesheet.status)) {
    return next(
      httpError(
        `Cannot recall a timesheet with status "${timesheet.status}"`,
        400,
      ),
    );
  }

  timesheet.status = "draft";
  timesheet.currentHandler = null;
  timesheet.currentHandlerModel = null;
  timesheet.approverPool = [];
  timesheet.handlerChain = [];
  await timesheet.save();

  // It is a draft again, so remove the "please approve" notifications.
  await Notification.deleteMany({
    "meta.timesheetId": timesheet._id,
    "meta.event": { $in: ["submitted", "forwarded", "escalated"] },
  });

  await TimeLog.updateMany(
    { timesheet: timesheet._id },
    { $set: { status: "draft", timesheet: null } },
  );

  res
    .status(200)
    .json({ success: true, message: "Timesheet recalled", timesheet });
};

// ─── ADMIN / SUPERADMIN: org-wide timesheet visibility ───────────────────────

const getAllTimesheets = async (req, res, next) => {
  const organisation_id = resolveOrgId(req);
  const { status, owner_model, week_start } = req.query;

  const filter = { organisation_id };
  if (status) filter.status = status;
  if (owner_model) filter.owner_model = owner_model;
  if (week_start) {
    const { start, end } = getWeekBounds(week_start);
    filter.week_start = { $gte: start, $lt: end };
  }

  const timesheets = await Timesheet.find(filter)
    .populate("owner", "f_name l_name work_email")
    .sort({ submitted_at: -1, week_start: -1 })
    .lean();

  await withActorNames(timesheets);
  res.status(200).json({ success: true, count: timesheets.length, timesheets });
};

// ─── getTimesheetDetailedReport ───────────────────────────────────────────────
// Detailed, filterable Time Sheet Report for Admin/SuperAdmin:
// Name, Designation, Department, Project, Job, Date, Required hours,
// Serving hours, Overtime, and who Approved/Rejected the covering timesheet.
//
// Filters (all optional, via query params):
//   from, to            — "YYYY-MM-DD" date range (inclusive)
//   week_start          — "YYYY-MM-DD" alternative to from/to, picks that IST week
//   employee_id         — a specific User/Manager/Admin _id
//   employee_name       — partial employee name (case-insensitive)
//   employee_model      — "User" | "Manager" | "Admin"
//   department          — free-text department name (case-insensitive)
//   designation          — free-text designation (case-insensitive)
//   project_id           — TSProject _id
//   job_id                — TSJob _id
//   status                — timesheet status ("draft"|"pending_manager"|...|"approved"|"rejected")
//   billable              — "true" | "false"
//
// Also injects "Off" placeholder rows for week-off days (Saturday/Sunday,
// or whatever the employee's weekly-off policy resolves to) that have no
// logged entry, so the weekend always shows as Off in the report instead
// of silently disappearing. Placeholder rows are skipped when a status or
// billable filter is active, since they don't carry a real approval status.
const EMPLOYEE_MODELS = { User, Manager, Admin };

// Timesheet.approved_by / rejected_by don't record which collection they
// belong to, so resolving a display name means a best-effort lookup across
// all three actor collections (cached per report run to avoid repeat queries).
const resolveActorName = async (id, model, cache) => {
  if (!id) return null;

  if (model === "SuperAdmin") return "Super Admin";

  const Model = EMPLOYEE_MODELS[model];

  // Older timesheets may not store the approver's model: search all of them.
  if (!Model) return (await resolveHistoryActor(id)).name;

  const key = `${model}:${id.toString()}`;

  if (cache.has(key)) return cache.get(key);

  const doc = await Model.findById(id).select("f_name l_name").lean();

  const name = doc
    ? `${doc.f_name || ""} ${doc.l_name || ""}`.trim() || null
    : null;

  cache.set(key, name);

  return name;
};

// "Off" placeholder rows (week-off/holiday days with no logged entry) have
// no TimeLog to read a project off of, so they used to show a blank Project
// column. Instead, resolve the employee's currently active job(s) (ongoing
// status, not completed/cancelled) and show those project name(s) — cached
// per employee per report run since the same employee repeats across their
// off days.
const resolveActiveProjectLabel = async (employeeId, employeeModel, cache) => {
  const key = `${employeeModel}:${employeeId}`;
  if (cache.has(key)) return cache.get(key);
  const jobs = await TSJob.find({
    assigned_to: employeeId,
    assigned_to_model: employeeModel,
    status: { $in: ["not_started", "in_progress", "on_hold"] },
  })
    .populate({ path: "project", select: "name code" })
    .select("project")
    .lean();
  const names = [...new Set(jobs.map((j) => j.project?.name).filter(Boolean))];
  const label = names.length
    ? { id: null, name: names.join(", "), code: null }
    : null;
  cache.set(key, label);
  return label;
};

const getTimesheetDetailedReport = async (req, res, next) => {
  const actor = resolveActor(req);
  const organisation_id = resolveOrgId(req);
  const {
    from,
    to,
    week_start,
    employee_id,
    employee_name,
    employee_model,
    department,
    designation,
    project_id,
    job_id,
    status,
    billable,
  } = req.query;

  // Manager only sees their own team (direct + indirect reports), never the
  // whole org - Admin/SuperAdmin stay org-wide as before.
  let teamIds = null;
  if (actor.model === "Manager") {
    const reports = await getDirectReportIds({
      actorId: actor.id,
      actorModel: "Manager",
      organisationId: organisation_id,
    });
    teamIds = reports.map((r) => r.id.toString());
    if (!teamIds.length) {
      return res.status(200).json({
        success: true,
        range: { start: null, end: null },
        count: 0,
        rows: [],
      });
    }
  }

  // ─ resolve the date range ─
  let start, end;
  if (week_start) {
    ({ start, end } = getWeekBounds(week_start));
  } else if (from || to) {
    start = parseISTDateOnly(from || to);
    end = to
      ? new Date(endOfISTDay(parseISTDateOnly(to)).getTime() + 1)
      : new Date(start.getTime() + 24 * 60 * 60 * 1000);
  } else {
    ({ start, end } = getWeekBounds(new Date()));
  }

  const logFilter = { organisation_id, log_date: { $gte: start, $lt: end } };
  if (teamIds) logFilter.logged_by = { $in: teamIds };
  if (employee_id) {
    if (teamIds && !teamIds.includes(employee_id.toString())) {
      return next(
        httpError("You can only view timesheet reports for your own team", 403),
      );
    }
    logFilter.logged_by = employee_id;
  }
  if (employee_model) logFilter.logged_by_model = employee_model;
  if (job_id) logFilter.job = job_id;
  if (project_id) logFilter.project = project_id;
  if (billable !== undefined) logFilter.billable = billable === "true";

  // A manager must not see a team member's draft (unsubmitted) entries.
  if (actor.model === "Manager") logFilter.status = { $ne: "draft" };

  let logs = await TimeLog.find(logFilter)
    .populate({
      path: "logged_by",
      select: "f_name l_name work_email designation department",
    })
    .populate({ path: "job", select: "title project max_hours_per_day" })
    .populate({ path: "project", select: "name code" })
    .populate({
      path: "timesheet",
      select:
        "status approved_by approved_by_model rejected_by rejected_by_model remarks week_start week_end",
    })
    .sort({ log_date: 1 })
    .lean();

  // Employee metadata lives on the polymorphic logged_by doc, so filter it
  // after population rather than duplicating it on every time log.
  if (employee_name) {
    const nameSearch = employee_name.trim().toLowerCase();
    logs = logs.filter((l) =>
      `${l.logged_by?.f_name || ""} ${l.logged_by?.l_name || ""}`
        .trim()
        .toLowerCase()
        .includes(nameSearch),
    );
  }

  // department/designation/status live on the polymorphic logged_by doc or
  // the linked timesheet, not on TimeLog itself — filter post-populate.
  if (department) {
    logs = logs.filter(
      (l) =>
        (l.logged_by?.department || "").toLowerCase() ===
        department.toLowerCase(),
    );
  }
  if (designation) {
    logs = logs.filter(
      (l) =>
        (l.logged_by?.designation || "").toLowerCase() ===
        designation.toLowerCase(),
    );
  }
  if (status) {
    logs = logs.filter((l) => (l.timesheet?.status || "draft") === status);
  }

  const nameCache = new Map();
  const rows = [];
  for (const log of logs) {
    const ts = log.timesheet;
    let approvedByName = null;
    let rejectedByName = null;
    if (ts?.status === "approved" && ts.approved_by) {
      approvedByName = await resolveActorName(
        ts.approved_by,
        ts.approved_by_model,
        nameCache,
      );
    }

    if (ts?.status === "rejected" && ts.rejected_by) {
      rejectedByName = await resolveActorName(
        ts.rejected_by,
        ts.rejected_by_model,
        nameCache,
      );
    }

    const isOffDay = log.day_type === "week_off" || log.day_type === "holiday";

    rows.push({
      time_log_id: log._id,
      employee_id: log.logged_by?._id || null,
      employee_model: log.logged_by_model,
      name: log.logged_by
        ? `${log.logged_by.f_name || ""} ${log.logged_by.l_name || ""}`.trim()
        : "—",
      work_email: log.logged_by?.work_email || null,
      designation: log.logged_by?.designation || "—",
      department: log.logged_by?.department || "—",
      project: log.project
        ? {
            id: log.project._id,
            name: log.project.name,
            code: log.project.code,
          }
        : null,
      job: log.job ? { id: log.job._id, title: log.job.title } : null,
      date: toISTKey(log.log_date),
      day_type: log.day_type || "working",
      day_label:
        log.day_type === "week_off"
          ? "Weekend / Off"
          : log.day_type === "holiday"
            ? "Holiday"
            : "Working Day",
      required_hours: isOffDay
        ? 0
        : Math.round(((log.daily_limit_minutes_at_log ?? 540) / 60) * 100) /
          100,
      serving_hours: Math.round(((log.regular_minutes ?? 0) / 60) * 100) / 100,
      overtime_hours:
        Math.round(((log.overtime_minutes ?? 0) / 60) * 100) / 100,
      billable: !!log.billable,
      entry_status: log.status,
      timesheet_status: ts?.status || "draft",
      approved_by: approvedByName,
      rejected_by: rejectedByName,
      remarks: ts?.remarks || "",
    });
  }

  // ─ "Off" placeholder rows for week-off days with no entry ─
  if (!status && billable === undefined) {
    const employeesSeen = new Map();
    rows.forEach((r) => {
      if (!r.employee_id) return;
      const key = `${r.employee_model}:${r.employee_id}`;
      if (!employeesSeen.has(key)) {
        employeesSeen.set(key, {
          id: r.employee_id,
          model: r.employee_model,
          name: r.name,
          designation: r.designation,
          department: r.department,
        });
      }
    });

    const loggedDates = new Set(
      rows.map((r) => `${r.employee_model}:${r.employee_id}:${r.date}`),
    );
    const rangeEnd = new Date(end.getTime() - 24 * 60 * 60 * 1000);
    const activeProjectCache = new Map();

    for (const emp of employeesSeen.values()) {
      const dayTypeMap = await getDayTypeMapForRange(
        start,
        rangeEnd,
        organisation_id,
        emp.id,
        emp.model,
      );
      const activeProject = await resolveActiveProjectLabel(
        emp.id,
        emp.model,
        activeProjectCache,
      );
      for (const [dateKey, info] of dayTypeMap.entries()) {
        if (!info.isOff) continue;
        const seenKey = `${emp.model}:${emp.id}:${dateKey}`;
        if (loggedDates.has(seenKey)) continue;
        rows.push({
          time_log_id: null,
          employee_id: emp.id,
          employee_model: emp.model,
          name: emp.name,
          work_email: null,
          designation: emp.designation,
          department: emp.department,
          project: activeProject,
          job: null,
          date: dateKey,
          day_type: info.type === "holiday" ? "holiday" : "week_off",
          day_label: info.type === "holiday" ? "Holiday" : "Weekend / Off",
          paid: true,
          required_hours: 0,
          serving_hours: 0,
          overtime_hours: 0,
          billable: false,
          entry_status: "off",
          timesheet_status: "off",
          approved_by: null,
          rejected_by: null,
          remarks: info.type === "holiday" ? info.name || "" : "",
        });
      }
    }
  }

  rows.sort((a, b) =>
    a.date === b.date
      ? a.name.localeCompare(b.name)
      : a.date.localeCompare(b.date),
  );

  res
    .status(200)
    .json({ success: true, range: { start, end }, count: rows.length, rows });
};

module.exports = {
  getApprovedByMe,
  submitTimesheet,
  getMyTimesheets,
  getPendingApprovals,
  approveTimesheet,
  rejectTimesheet,
  forwardTimesheet,
  recallTimesheet,
  getAllTimesheets,
  getTimesheetDetailedReport,
  getWeekBounds,
  resolveFirstHandler,
};
