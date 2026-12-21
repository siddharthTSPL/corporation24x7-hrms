const { dateToKey } = require("../../core/dateParser");

const defaultModels = () => ({
  Leave: require("../../../Models/leave.model"),
  User: require("../../../Models/user.model"),
  Manager: require("../../../Models/manager.model"),
  Admin: require("../../../Models/Admin.model"),
  ManagerLeave: require("../../../Models/maleave.model"),
  AdminLeave: require("../../../Models/adleave.model"),
});

const defaultUtils = () => ({
  parseISTDateOnly: require("../../../utils/Istdate.utils").parseISTDateOnly,
  resolveCustomRouting: require("../../../utils/approvalFlow.utils").resolveCustomRouting,
  notifyLeaveApplied: require("../../../utils/notify.utils").notifyLeaveApplied,
  resolveDirectReportingManager: require("../../../utils/reportingChain.utils").resolveDirectReportingManager,
});

const CANCELLABLE_STATUS = "pending_manager";
// Same statuses the app's own delete-leave screens allow, per role.
const CANCELLABLE = {
  employee: [CANCELLABLE_STATUS],
  manager: ["pending_reporting_manager", "pending_admin", "pending_coadmin"],
  admin: ["pending_superadmin", "pending_reporting_manager"],
};
const cancellableFor = (role) => CANCELLABLE[role] || CANCELLABLE.employee;
const OWN_LEAVE = { manager: ["ManagerLeave", "manager"], admin: ["AdminLeave", "admin"] };
const ownLeaveOf = (ctx) => OWN_LEAVE[ctx.role] || ["Leave", "employee"];

const createLeaveWriter = ({ models, utils } = {}) => {
  let m = models || null;
  let u = utils || null;
  const M = () => (m = m || defaultModels());
  const U = () => (u = u || defaultUtils());

  const PERSON_FIELDS = "gender marital_status f_name l_name work_email";
  const ACCOUNT = { manager: "Manager", admin: "Admin" };

  // Employee: unchanged. Manager/Admin: same rules as the app's own apply-leave screens.
  const getApplicant = async (ctx) => {
    if (ctx.role === "manager" || ctx.role === "admin") {
      const person = await M()[ACCOUNT[ctx.role]].findOne({ _id: ctx.userId, organisation_id: ctx.orgId }).select(PERSON_FIELDS).lean();
      if (!person) return null;
      const direct = await U().resolveDirectReportingManager({ actorId: ctx.userId, actorModel: ACCOUNT[ctx.role], organisation_id: ctx.orgId });
      // An admin with no reporting manager reports straight to the super admin (same as the app).
      const hasTarget = ctx.role === "admin" ? true : !!direct;
      return { ...person, Under_manager: hasTarget ? (direct && direct.handler) || ctx.orgId : null, _direct: direct };
    }
    return M().User.findOne({ _id: ctx.userId, organisation_id: ctx.orgId }).select("gender marital_status Under_manager f_name l_name work_email").lean();
  };

  const getRouting = (ctx) => {
    if (ctx.role === "admin") return Promise.resolve(null);
    return U().resolveCustomRouting({ organisation_id: ctx.orgId, module: "leave", requesterRole: ctx.role === "manager" ? "Manager" : "Employee" });
  };

  const notifyHandlers = (user, handlers, payload) =>
    handlers.forEach((h) => {
      Promise.resolve(U().notifyLeaveApplied({ requesterName: `${user.f_name} ${user.l_name || ""}`.trim(), handlerModel: h.model, handlerId: h.id, ...payload })).catch(() => null);
    });

  const createManagerLeave = async (ctx, user, customRouting, base) => {
    const direct = user._direct;
    let status = "pending_reporting_manager";
    let handlerId = direct && direct.handler;
    let handlerModel = direct && direct.model;
    if (customRouting) {
      status = customRouting.status;
      handlerId = customRouting.primary;
      handlerModel = "Admin";
    } else if (handlerModel === "SuperAdmin") {
      status = "pending_superadmin";
    } else if (handlerModel === "Admin") {
      const target = await M().Admin.findOne({ _id: handlerId, organisation_id: ctx.orgId }).select("reporting_manager_model").lean();
      status = target && target.reporting_manager_model === "Admin" ? "pending_coadmin" : "pending_admin";
    }
    const leave = await M().ManagerLeave.create({
      organisation_id: ctx.orgId,
      manager: ctx.userId,
      applicantName: `${user.f_name} ${user.l_name || ""}`.trim(),
      applicantEmail: user.work_email,
      applicantRole: "Manager",
      leaveType: base.leaveType,
      startDate: base.start,
      endDate: base.end,
      days: base.days,
      reason: base.reason,
      supportingDocument: null,
      status,
      directed_to: handlerId,
      directed_to_model: handlerModel,
      handler_assigned_at: new Date(),
      ...(customRouting && { approverPool: customRouting.pool }),
    });
    const handlers = customRouting ? customRouting.pool.map((id) => ({ model: "Admin", id })) : [{ model: handlerModel, id: handlerId }];
    notifyHandlers(user, handlers, { leaveType: base.leaveType, startDate: base.start, endDate: base.end, days: base.days, reason: base.reason });
    return { leave, status, routedTo: customRouting || handlerModel === "Admin" || handlerModel === "SuperAdmin" ? "admin" : "manager" };
  };

  const createAdminLeave = async (ctx, user, base) => {
    const direct = user._direct;
    const toSuper = !direct || direct.model === "SuperAdmin";
    const status = toSuper ? "pending_superadmin" : "pending_reporting_manager";
    const handlerId = toSuper ? ctx.orgId : direct.handler;
    const handlerModel = toSuper ? "SuperAdmin" : direct.model;
    const leave = await M().AdminLeave.create({
      organisation_id: ctx.orgId,
      admin: ctx.userId,
      applicantName: `${user.f_name} ${user.l_name || ""}`.trim(),
      applicantEmail: user.work_email,
      applicantRole: "Admin",
      leaveType: base.leaveType,
      startDate: base.start,
      endDate: base.end,
      days: base.days,
      reason: base.reason,
      supportingDocument: null,
      status,
      directed_to: handlerId,
      directed_to_model: handlerModel,
      handler_assigned_at: new Date(),
    });
    notifyHandlers(user, [{ model: handlerModel, id: handlerId }], { leaveType: base.leaveType, startDate: base.start, endDate: base.end, days: base.days, reason: base.reason });
    return { leave, status, routedTo: handlerModel === "Manager" ? "manager" : "admin" };
  };

  const createLeave = async (ctx, { leaveType, startKey, endKey, days, reason }) => {
    const user = await getApplicant(ctx);
    if (!user) return { ok: false, code: "NOT_FOUND" };
    const customRouting = await getRouting(ctx);
    if (!user.Under_manager && !customRouting) return { ok: false, code: "VALIDATION_FAILED", reason: "no_manager" };

    const start = U().parseISTDateOnly(startKey);
    const end = U().parseISTDateOnly(endKey);

    if (ctx.role === "manager" || ctx.role === "admin") {
      const base = { leaveType, start, end, days, reason };
      const made = ctx.role === "manager" ? await createManagerLeave(ctx, user, customRouting, base) : await createAdminLeave(ctx, user, base);
      return { ok: true, leave: { id: String(made.leave._id), leaveType, startKey, endKey, days, status: made.status, routedTo: made.routedTo } };
    }

    const directTargetId = customRouting ? customRouting.primary : user.Under_manager;
    const directTargetModel = customRouting ? "Admin" : "Manager";

    const leave = await M().Leave.create({
      organisation_id: ctx.orgId,
      employee: ctx.userId,
      manager: user.Under_manager,
      applicantName: `${user.f_name} ${user.l_name || ""}`.trim(),
      applicantEmail: user.work_email,
      applicantRole: "Employee",
      leaveType,
      startDate: start,
      endDate: end,
      days,
      reason,
      supportingDocument: null,
      status: customRouting ? customRouting.status : "pending_manager",
      directed_to: directTargetId,
      directed_to_model: directTargetModel,
      handler_assigned_at: new Date(),
      ...(customRouting && { approverPool: customRouting.pool }),
    });

    const handlers = customRouting ? customRouting.pool.map((id) => ({ model: "Admin", id })) : [{ model: "Manager", id: user.Under_manager }];
    notifyHandlers(user, handlers, { leaveType, startDate: start, endDate: end, days, reason });

    return { ok: true, leave: { id: String(leave._id), leaveType, startKey, endKey, days, status: leave.status, routedTo: customRouting ? "admin" : "manager" } };
  };

  const findOwnLeaves = async (ctx, startKey, endKey) => {
    const { keyToDate, keyToEndDate } = require("../../core/dateParser");
    const [model, field] = ownLeaveOf(ctx);
    const rows = await M()
      [model].find({ organisation_id: ctx.orgId, [field]: ctx.userId, startDate: { $lte: keyToEndDate(endKey) }, endDate: { $gte: keyToDate(startKey) } })
      .select("leaveType startDate endDate days status reason")
      .sort({ startDate: 1 })
      .limit(20)
      .lean();
    return rows
      .filter((r) => !/^rejected/.test(String(r.status)))
      .map((r) => ({ id: String(r._id), leaveType: r.leaveType, startKey: dateToKey(r.startDate), endKey: dateToKey(r.endDate), days: r.days, status: r.status, reason: r.reason || "" }));
  };

  const deleteOwnPending = async (ctx, id) => {
    const [model, field] = ownLeaveOf(ctx);
    const doc = await M()[model].findOneAndDelete({ _id: id, organisation_id: ctx.orgId, [field]: ctx.userId, status: cancellableFor(ctx.role).length === 1 ? cancellableFor(ctx.role)[0] : { $in: cancellableFor(ctx.role) } }).lean();
    return doc ? { id: String(doc._id) } : null;
  };

  return { getApplicant, getRouting, createLeave, findOwnLeaves, deleteOwnPending };
};

let defaultWriter = null;
const getDefaultWriter = () => {
  if (!defaultWriter) defaultWriter = createLeaveWriter();
  return defaultWriter;
};

module.exports = { createLeaveWriter, getDefaultWriter, CANCELLABLE_STATUS, cancellableFor };
