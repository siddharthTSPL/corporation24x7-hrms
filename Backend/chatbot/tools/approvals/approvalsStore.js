const { dateToKey } = require("../../core/dateParser");

const PERSON = { manager: "Manager", admin: "Admin" };
const LIMIT = 20;
const PENDING_WFH = ["pending_manager", "pending_reporting_manager"];
const PENDING_TS = ["pending_manager", "pending_reporting_manager", "pending_coadmin", "pending_admin", "pending_superadmin"];
const DAY = 24 * 60 * 60 * 1000;

const defaultModels = () => ({
  Leave: require("../../../Models/leave.model"),
  LeaveBalance: require("../../../Models/leavebalance.model"),
  WFH: require("../../../Models/wfh.model"),
  Timesheet: require("../../../Models/Timesheet.model"),
  TimeLog: require("../../../Models/Timelog.model"),
  Reimbursement: require("../../../Models/reimbursement.model"),
  User: require("../../../Models/user.model"),
  Manager: require("../../../Models/manager.model"),
  Admin: require("../../../Models/Admin.model"),
});

const defaultUtils = () => {
  const notify = require("../../../utils/notify.utils");
  return {
    processLeaveDeduction: require("../../../automatic/calculateleave").processLeaveDeduction,
    notifyLeaveDecision: notify.notifyLeaveDecision,
    notifyWFHDecision: notify.notifyWFHDecision,
    notifyTimesheetDecision: require("../../../utils/Timesheetnotify.utils").notifyTimesheetDecision,
    isInPool: require("../../../utils/approvalFlow.utils").isInPool,
  };
};

const fail = (code, why) => ({ ok: false, code, why });
const same = (a, b) => !!a && !!b && String(a) === String(b);

const createApprovalsStore = ({ models, utils } = {}) => {
  let m = models || null;
  let u = utils || null;
  const M = () => (m = m || defaultModels());
  const U = () => (u = u || defaultUtils());

  const nameResolver = async (ctx, pairs) => {
    const by = { User: new Set(), Manager: new Set(), Admin: new Set() };
    pairs.forEach((p) => p && p.id && by[p.model] && by[p.model].add(String(p.id)));
    const out = new Map();
    await Promise.all(
      Object.entries(by)
        .filter(([, set]) => set.size)
        .map(async ([model, set]) => {
          const rows = await M()[model].find({ _id: { $in: [...set] }, organisation_id: ctx.orgId }).select("f_name l_name").lean();
          rows.forEach((r) => out.set(`${model}:${r._id}`, [r.f_name, r.l_name].filter(Boolean).join(" ").trim()));
        }),
    );
    return (model, id) => out.get(`${model}:${id}`) || "";
  };

  const actorName = async (ctx, model) => {
    const row = await M()[model].findOne({ _id: ctx.userId, organisation_id: ctx.orgId }).select("f_name l_name").lean();
    return row ? { full: [row.f_name, row.l_name].filter(Boolean).join(" ").trim(), first: row.f_name || "" } : { full: "", first: "" };
  };

  const reimbursementFilter = (ctx, model) => ({
    organisation_id: ctx.orgId,
    isDeleted: false,
    status: "submitted",
    $or: [
      { currentHandler: ctx.userId, currentHandlerModel: model },
      ...(model === "Admin" ? [{ approverPool: ctx.userId }] : []),
      ...(model === "Admin" ? [{ currentHandler: null, approverModel: "Admin", $or: [{ approverPool: { $exists: false } }, { approverPool: { $size: 0 } }] }] : []),
    ],
    $nor: [{ submittedBy: ctx.userId, submitterModel: model }],
  });

  const timesheetFilter = async (ctx, model) => {
    let coAdminIds = [];
    if (model === "Admin") {
      const coAdmins = await M().Admin.find({ organisation_id: ctx.orgId, reporting_manager: ctx.userId, reporting_manager_model: "Admin" }).select("_id").lean();
      coAdminIds = coAdmins.map((a) => a._id);
    }
    return {
      organisation_id: ctx.orgId,
      ...(model === "Admin"
        ? { $or: [{ currentHandler: ctx.userId, currentHandlerModel: "Admin" }, { approverPool: ctx.userId }, ...(coAdminIds.length ? [{ currentHandler: { $in: coAdminIds }, currentHandlerModel: "Admin" }] : [])] }
        : { currentHandler: ctx.userId, currentHandlerModel: model }),
      $nor: [{ owner: ctx.userId, owner_model: model }],
      status: { $in: PENDING_TS },
    };
  };

  const listQueue = async (ctx, { timesheet = true } = {}) => {
    const model = PERSON[ctx.role];
    if (!model) return [];
    const [leaves, wfhs, sheets, claims] = await Promise.all([
      ctx.role === "manager"
        ? M().Leave.find({ organisation_id: ctx.orgId, manager: ctx.userId, status: "pending_manager" }).select("employee leaveType startDate endDate days createdAt").sort({ createdAt: 1 }).limit(LIMIT).lean()
        : [],
      ctx.role === "manager"
        ? M().WFH.find({ organisation_id: ctx.orgId, currentHandler: ctx.userId, currentHandlerModel: "Manager", status: { $in: PENDING_WFH }, $nor: [{ requester: ctx.userId, requesterModel: "Manager" }] }).select("requester requesterModel startDate endDate days createdAt").sort({ createdAt: 1 }).limit(LIMIT).lean()
        : [],
      timesheet ? M().Timesheet.find(await timesheetFilter(ctx, model)).select("owner owner_model week_start total_minutes overtime_minutes submitted_at").sort({ submitted_at: 1 }).limit(LIMIT).lean() : [],
      M().Reimbursement.find(reimbursementFilter(ctx, model)).select("employeeName reimbursementType amountClaimed expenseDate createdAt").sort({ createdAt: 1 }).limit(LIMIT).lean(),
    ]);

    const nameOf = await nameResolver(ctx, [
      ...leaves.map((x) => ({ model: "User", id: x.employee })),
      ...wfhs.map((x) => ({ model: x.requesterModel, id: x.requester })),
      ...sheets.map((x) => ({ model: x.owner_model, id: x.owner })),
    ]);

    return [
      ...leaves.map((x) => ({ kind: "leave", id: String(x._id), requester: nameOf("User", x.employee), data: { leaveType: x.leaveType, startKey: dateToKey(x.startDate), endKey: dateToKey(x.endDate), days: x.days } })),
      ...wfhs.map((x) => ({ kind: "wfh", id: String(x._id), requester: nameOf(x.requesterModel, x.requester), data: { startKey: dateToKey(x.startDate), endKey: dateToKey(x.endDate), days: x.days } })),
      ...sheets.map((x) => ({ kind: "timesheet", id: String(x._id), requester: nameOf(x.owner_model, x.owner), data: { weekKey: dateToKey(x.week_start), totalMinutes: x.total_minutes || 0, overtimeMinutes: x.overtime_minutes || 0 } })),
      ...claims.map((x) => ({ kind: "reimbursement", id: String(x._id), requester: x.employeeName || "", data: { claimType: x.reimbursementType, amount: x.amountClaimed, expenseKey: x.expenseDate ? dateToKey(x.expenseDate) : "" } })),
    ];
  };

  const approveLeave = async (ctx, item) => {
    const { Leave, LeaveBalance } = M();
    const leave = await Leave.findOne({ _id: item.id, organisation_id: ctx.orgId });
    if (!leave) return fail("NOT_FOUND", "not_found");
    if (leave.status !== "pending_manager") return fail("VALIDATION_FAILED", "processed");
    if (!same(leave.manager, ctx.userId)) return fail("ROLE_NOT_ALLOWED", "not_yours");
    const balance = await LeaveBalance.findOne({ employee: leave.employee, organisation_id: ctx.orgId });
    if (!balance) return fail("NOT_FOUND", "no_balance");
    const name = await actorName(ctx, "Manager");

    if (leave.leaveType === "ml") {
      const start = new Date(leave.startDate);
      const end = new Date(start);
      end.setDate(end.getDate() + 181);
      balance.mlStartDate = start;
      balance.mlEndDate = end;
      await balance.save();
    }

    leave.status = "approved_manager";
    leave.approvedBy = ctx.userId;
    leave.approvedByModel = "Manager";
    leave.remarks = `Approved by Manager (${name.first})`;
    await leave.save();

    let deductionFailed = false;
    try {
      await U().processLeaveDeduction(leave);
    } catch (err) {
      deductionFailed = true;
    }
    Promise.resolve(U().notifyLeaveDecision({ recipientModel: "User", recipientId: leave.employee, leaveType: leave.leaveType, startDate: leave.startDate, endDate: leave.endDate, days: leave.days, decision: "approved", decidedByName: name.full, remarks: leave.remarks })).catch(() => null);
    return { ok: true, result: { deductionFailed } };
  };

  const rejectLeave = async (ctx, item, reason) => {
    const leave = await M().Leave.findOne({ _id: item.id, organisation_id: ctx.orgId });
    if (!leave) return fail("NOT_FOUND", "not_found");
    if (leave.status !== "pending_manager") return fail("VALIDATION_FAILED", "processed");
    if (!same(leave.manager, ctx.userId)) return fail("ROLE_NOT_ALLOWED", "not_yours");
    const name = await actorName(ctx, "Manager");

    leave.status = "rejected_manager";
    leave.rejectedBy = ctx.userId;
    leave.rejectedByModel = "Manager";
    leave.remarks = `Rejected by Manager (${name.first}): ${reason}`;
    leave.deleteAt = new Date(Date.now() + DAY);
    await leave.save();

    Promise.resolve(U().notifyLeaveDecision({ recipientModel: "User", recipientId: leave.employee, leaveType: leave.leaveType, startDate: leave.startDate, endDate: leave.endDate, days: leave.days, decision: "rejected", decidedByName: name.full, remarks: leave.remarks })).catch(() => null);
    return { ok: true, result: {} };
  };

  const loadWfh = async (ctx, item) => {
    const wfh = await M().WFH.findOne({ _id: item.id, organisation_id: ctx.orgId });
    if (!wfh) return { err: fail("NOT_FOUND", "not_found") };
    if (!same(wfh.currentHandler, ctx.userId) || wfh.currentHandlerModel !== "Manager") return { err: fail("ROLE_NOT_ALLOWED", "not_yours") };
    if (!PENDING_WFH.includes(wfh.status)) return { err: fail("VALIDATION_FAILED", "processed") };
    if (same(wfh.requester, ctx.userId) && wfh.requesterModel === "Manager") return { err: fail("ROLE_NOT_ALLOWED", "self") };
    return { wfh };
  };

  const decideWfh = async (ctx, item, decision, reason) => {
    const { wfh, err } = await loadWfh(ctx, item);
    if (err) return err;
    const name = await actorName(ctx, "Manager");
    if (decision === "approve") {
      wfh.status = wfh.status === "pending_manager" ? "approved_manager" : "approved_reporting_manager";
      wfh.approvedBy = ctx.userId;
      wfh.remarks = "";
    } else {
      wfh.status = wfh.status === "pending_manager" ? "rejected_manager" : "rejected_reporting_manager";
      wfh.rejectedBy = ctx.userId;
      wfh.remarks = reason;
      wfh.deleteAt = new Date(Date.now() + DAY);
    }
    await wfh.save();
    Promise.resolve(U().notifyWFHDecision({ recipientModel: wfh.requesterModel, recipientId: wfh.requester, startDate: wfh.startDate, endDate: wfh.endDate, days: wfh.days, decision: decision === "approve" ? "approved" : "rejected", decidedByName: name.full, remarks: wfh.remarks })).catch(() => null);
    return { ok: true, result: {} };
  };

  const canActOnTimesheet = async (ts, ctx, model) => {
    if (same(ts.currentHandler, ctx.userId) && ts.currentHandlerModel === model) return true;
    if (model === "Admin" && U().isInPool(ts, ctx.userId)) return true;
    if (model === "Admin" && ts.currentHandlerModel === "Admin" && ts.currentHandler && PENDING_TS.includes(ts.status)) {
      return !!(await M().Admin.exists({ _id: ts.currentHandler, reporting_manager: ctx.userId, reporting_manager_model: "Admin" }));
    }
    return false;
  };

  const decideTimesheet = async (ctx, item, decision, reason) => {
    const model = PERSON[ctx.role];
    const { Timesheet, TimeLog } = M();
    const ts = await Timesheet.findOne({ _id: item.id, organisation_id: ctx.orgId });
    if (!ts) return fail("NOT_FOUND", "not_found");
    if (same(ts.owner, ctx.userId) && ts.owner_model === model) return fail("ROLE_NOT_ALLOWED", "self");
    if (!(await canActOnTimesheet(ts, ctx, model))) return fail("ROLE_NOT_ALLOWED", "not_yours");
    if (!PENDING_TS.includes(ts.status)) return fail("VALIDATION_FAILED", "processed");

    if (decision === "approve") {
      ts.status = "approved";
      ts.approved_by = ctx.userId;
      ts.approved_by_model = model;
      ts.rejected_by = null;
      ts.rejected_by_model = null;
      ts.remarks = "";
    } else {
      ts.status = "rejected";
      ts.rejected_by = ctx.userId;
      ts.rejected_by_model = model;
      ts.approved_by = null;
      ts.approved_by_model = null;
      ts.remarks = reason.slice(0, 500);
    }
    ts.currentHandler = null;
    ts.currentHandlerModel = null;
    ts.approverPool = [];
    await ts.save();

    if (decision === "approve") await TimeLog.updateMany({ timesheet: ts._id }, { $set: { status: "approved" } });
    else await TimeLog.updateMany({ timesheet: ts._id }, { $set: { status: "draft", timesheet: null } });

    Promise.resolve(U().notifyTimesheetDecision({ timesheetId: ts._id })).catch(() => null);
    return { ok: true, result: {} };
  };

  const rejectClaim = async (ctx, item, reason) => {
    const model = PERSON[ctx.role];
    const claim = await M().Reimbursement.findOne({ _id: item.id, organisation_id: ctx.orgId });
    if (!claim) return fail("NOT_FOUND", "not_found");
    if (claim.approverModel !== model) return fail("ROLE_NOT_ALLOWED", "not_yours");
    if (same(claim.submittedBy, ctx.userId) && claim.submitterModel === model) return fail("ROLE_NOT_ALLOWED", "self");
    if (claim.currentHandler) {
      const isHandler = same(claim.currentHandler, ctx.userId) && claim.currentHandlerModel === model;
      const isPool = model === "Admin" && U().isInPool(claim, ctx.userId);
      if (!isHandler && !isPool) return fail("ROLE_NOT_ALLOWED", "not_yours");
    } else if (model === "Admin" && claim.approverPool && claim.approverPool.length && !U().isInPool(claim, ctx.userId)) {
      return fail("ROLE_NOT_ALLOWED", "not_yours");
    }
    if (claim.status !== "submitted") return fail("VALIDATION_FAILED", "processed");

    claim.status = "rejected";
    claim.rejectedBy = ctx.userId;
    claim.rejectedByModel = model;
    claim.rejectedAt = new Date();
    claim.rejectionReason = reason;
    await claim.save();
    return { ok: true, result: {} };
  };

  const approve = (ctx, item) => {
    if (item.kind === "leave" && ctx.role === "manager") return approveLeave(ctx, item);
    if (item.kind === "wfh" && ctx.role === "manager") return decideWfh(ctx, item, "approve", "");
    if (item.kind === "timesheet") return decideTimesheet(ctx, item, "approve", "");
    return Promise.resolve(fail("ROLE_NOT_ALLOWED", "unsupported"));
  };

  const reject = (ctx, item, reason) => {
    if (item.kind === "leave" && ctx.role === "manager") return rejectLeave(ctx, item, reason);
    if (item.kind === "wfh" && ctx.role === "manager") return decideWfh(ctx, item, "reject", reason);
    if (item.kind === "timesheet") return decideTimesheet(ctx, item, "reject", reason);
    if (item.kind === "reimbursement") return rejectClaim(ctx, item, reason);
    return Promise.resolve(fail("ROLE_NOT_ALLOWED", "unsupported"));
  };

  return { listQueue, approve, reject };
};

let defaultStore = null;
const getDefaultStore = () => {
  if (!defaultStore) defaultStore = createApprovalsStore();
  return defaultStore;
};

module.exports = { createApprovalsStore, getDefaultStore, PERSON };
