const PENDING = ["pending_manager", "pending_reporting_manager", "pending_coadmin", "pending_admin", "pending_superadmin"];

const defaultModels = () => ({
  Timesheet: require("../../../Models/Timesheet.model"),
  TimeLog: require("../../../Models/Timelog.model"),
});

const defaultUtils = () => {
  const controller = require("../../../controllers/timesheet.controller");
  const notify = require("../../../utils/Timesheetnotify.utils");
  return {
    getWeekBounds: controller.getWeekBounds,
    resolveFirstHandler: controller.resolveFirstHandler,
    notifyTimesheetPending: notify.notifyTimesheetPending,
    notifyTimesheetDecision: notify.notifyTimesheetDecision,
  };
};

const PERSON = { employee: "User", manager: "Manager", admin: "Admin" };
const modelOf = (ctx) => PERSON[ctx.role] || "User";

const createTimesheetWriter = ({ models, utils } = {}) => {
  let m = models || null;
  let u = utils || null;
  const M = () => (m = m || defaultModels());
  const U = () => (u = u || defaultUtils());

  const draftFilter = (ctx, start, end) => ({ organisation_id: ctx.orgId, logged_by: ctx.userId, logged_by_model: modelOf(ctx), log_date: { $gte: start, $lt: end }, status: "draft" });

  const weekState = async (ctx, weekKey) => {
    const { start, end } = U().getWeekBounds(weekKey);
    const [drafts, sheet] = await Promise.all([
      M().TimeLog.find(draftFilter(ctx, start, end)).select("duration_minutes overtime_minutes").lean(),
      M().Timesheet.findOne({ organisation_id: ctx.orgId, owner: ctx.userId, week_start: start }).select("status").lean(),
    ]);
    return {
      existingStatus: sheet ? sheet.status : null,
      draftCount: drafts.length,
      totalMinutes: drafts.reduce((s, l) => s + (l.duration_minutes || 0), 0),
      overtimeMinutes: drafts.reduce((s, l) => s + (l.overtime_minutes || 0), 0),
    };
  };

  const getRouting = (ctx) => U().resolveFirstHandler({ actor: { id: ctx.userId, model: modelOf(ctx) }, organisation_id: ctx.orgId });

  const submitWeek = async (ctx, weekKey) => {
    const { start, end } = U().getWeekBounds(weekKey);
    const { Timesheet, TimeLog } = M();

    const logs = await TimeLog.find(draftFilter(ctx, start, end));
    if (!logs.length) return { ok: false, code: "NOT_FOUND" };

    const routing = await getRouting(ctx);
    let timesheet = await Timesheet.findOne({ organisation_id: ctx.orgId, owner: ctx.userId, week_start: start });

    let merge = false;
    let wasApproved = false;
    if (timesheet) {
      if (["draft", "rejected"].includes(timesheet.status)) {
        timesheet.handlerChain = [];
      } else if (PENDING.includes(timesheet.status) || timesheet.status === "approved") {
        merge = true;
        wasApproved = timesheet.status === "approved";
      } else {
        return { ok: false, code: "VALIDATION_FAILED" };
      }
    } else {
      timesheet = new Timesheet({ organisation_id: ctx.orgId, owner: ctx.userId, owner_model: modelOf(ctx), week_start: start, week_end: end });
    }

    const existingLogs = merge && timesheet.time_logs && timesheet.time_logs.length ? await TimeLog.find({ _id: { $in: timesheet.time_logs } }) : [];
    const all = [...existingLogs, ...logs];

    timesheet.time_logs = all.map((l) => l._id);
    timesheet.total_minutes = all.reduce((s, l) => s + l.duration_minutes, 0);
    timesheet.working_minutes = all.reduce((s, l) => s + (l.regular_minutes ?? l.duration_minutes), 0);
    timesheet.overtime_minutes = all.reduce((s, l) => s + (l.overtime_minutes || 0), 0);
    timesheet.billable_minutes = all.filter((l) => l.billable).reduce((s, l) => s + l.duration_minutes, 0);
    timesheet.total_billed_amount = Math.round(all.reduce((s, l) => s + (l.billed_amount || 0), 0) * 100) / 100;

    if (!(merge && !wasApproved)) {
      timesheet.currentHandler = routing ? routing.handler : null;
      timesheet.currentHandlerModel = routing ? routing.handlerModel : null;
      timesheet.approverPool = routing && routing.pool ? routing.pool : [];
      timesheet.status = routing ? routing.status : "approved";
      if (routing) timesheet.approved_by = null;
      timesheet.escalation_level = 0;
      timesheet.last_escalated_at = null;
      if (wasApproved) timesheet.handlerChain = [];
    }
    timesheet.submitted_at = new Date();

    await timesheet.save();

    await TimeLog.updateMany({ _id: { $in: logs.map((l) => l._id) } }, { $set: { status: timesheet.status === "approved" ? "approved" : "submitted", timesheet: timesheet._id } });

    const notify = timesheet.status === "approved" ? U().notifyTimesheetDecision : U().notifyTimesheetPending;
    Promise.resolve(notify({ timesheetId: timesheet._id })).catch(() => null);

    return {
      ok: true,
      timesheet: {
        id: String(timesheet._id),
        weekKey,
        status: timesheet.status,
        totalMinutes: timesheet.total_minutes,
        overtimeMinutes: timesheet.overtime_minutes,
        entriesAdded: logs.length,
        merged: merge,
      },
    };
  };

  return { weekState, getRouting, submitWeek };
};

let defaultWriter = null;
const getDefaultWriter = () => {
  if (!defaultWriter) defaultWriter = createTimesheetWriter();
  return defaultWriter;
};

module.exports = { createTimesheetWriter, getDefaultWriter, PENDING };
