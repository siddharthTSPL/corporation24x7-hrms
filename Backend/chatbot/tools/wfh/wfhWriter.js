const { dateToKey } = require("../../core/dateParser");

const defaultModels = () => ({
  WFH: require("../../../Models/wfh.model"),
  User: require("../../../Models/user.model"),
  Manager: require("../../../Models/manager.model"),
  Admin: require("../../../Models/Admin.model"),
});

const defaultUtils = () => ({
  parseISTDateOnly: require("../../../utils/Istdate.utils").parseISTDateOnly,
  resolveCustomRouting: require("../../../utils/approvalFlow.utils").resolveCustomRouting,
  notifyWFHApplied: require("../../../utils/notify.utils").notifyWFHApplied,
  resolveDirectReportingManager: require("../../../utils/reportingChain.utils").resolveDirectReportingManager,
});

// Requester account type per chat role (same values the WFH screens store).
const PERSON = { employee: "User", manager: "Manager", admin: "Admin" };
const modelOf = (ctx) => PERSON[ctx.role] || "User";

const CANCELLABLE_STATUS = "pending_manager";

// Manager/Admin: only while still pending and not forwarded.
const cancellableFor = (role) => (role === "manager" || role === "admin" ? ["pending_reporting_manager", "pending_admin", "pending_superadmin"] : [CANCELLABLE_STATUS]);

const createWfhWriter = ({ models, utils } = {}) => {
  let m = models || null;
  let u = utils || null;
  const M = () => (m = m || defaultModels());
  const U = () => (u = u || defaultUtils());

  const getApplicant = (ctx) =>
    M()[modelOf(ctx)].findOne({ _id: ctx.userId, organisation_id: ctx.orgId }).select("Under_manager f_name l_name").lean();

  // Admins never use a custom approval flow for their own WFH (same as the admin screen).
  const getRouting = async (ctx) =>
    ctx.role === "admin" ? null : U().resolveCustomRouting({ organisation_id: ctx.orgId, module: "wfh", requesterRole: ctx.role === "manager" ? "Manager" : "Employee" });

  // Who the request goes to when there is no custom flow.
  const getDirectTarget = async (ctx, user) => {
    if (modelOf(ctx) === "User") return user.Under_manager ? { handler: user.Under_manager, model: "Manager" } : null;
    const target = await U().resolveDirectReportingManager({ actorId: ctx.userId, actorModel: modelOf(ctx), organisation_id: ctx.orgId });
    if (target) return { handler: target.handler, model: target.model };
    return ctx.role === "admin" ? { handler: ctx.orgId, model: "SuperAdmin" } : null;
  };

  const statusFor = (ctx, model) => {
    if (modelOf(ctx) === "User") return "pending_manager";
    if (model === "SuperAdmin") return "pending_superadmin";
    if (model === "Admin") return "pending_admin";
    return "pending_reporting_manager";
  };

  const createWfh = async (ctx, { startKey, endKey, days, reason }) => {
    const user = await getApplicant(ctx);
    if (!user) return { ok: false, code: "NOT_FOUND" };
    const customRouting = await getRouting(ctx);
    const direct = customRouting ? null : await getDirectTarget(ctx, user);
    if (!customRouting && !direct) return { ok: false, code: "VALIDATION_FAILED" };

    const start = U().parseISTDateOnly(startKey);
    const end = U().parseISTDateOnly(endKey);
    const handler = customRouting ? customRouting.primary : direct.handler;
    const handlerModel = customRouting ? "Admin" : direct.model;

    const wfh = await M().WFH.create({
      organisation_id: ctx.orgId,
      requester: ctx.userId,
      requesterModel: modelOf(ctx),
      currentHandler: handler,
      currentHandlerModel: handlerModel,
      ...(handlerModel === "SuperAdmin" && { superadmin: ctx.orgId }),
      handler_assigned_at: new Date(),
      ...(customRouting && { approverPool: customRouting.pool }),
      startDate: start,
      endDate: end,
      days,
      reason,
      status: customRouting ? customRouting.status : statusFor(ctx, handlerModel),
    });

    const handlers = customRouting ? customRouting.pool.map((id) => ({ model: "Admin", id })) : [{ model: handlerModel, id: handler }];
    handlers.forEach((h) => {
      Promise.resolve(
        U().notifyWFHApplied({
          requesterName: `${user.f_name} ${user.l_name || ""}`.trim(),
          handlerModel: h.model,
          handlerId: h.id,
          startDate: start,
          endDate: end,
          days,
          reason,
        }),
      ).catch(() => null);
    });

    return { ok: true, wfh: { id: String(wfh._id), startKey, endKey, days, status: wfh.status, routedTo: handlerModel.toLowerCase() } };
  };

  const findOwnWfh = async (ctx, startKey, endKey) => {
    const { keyToDate, keyToEndDate } = require("../../core/dateParser");
    const rows = await M()
      .WFH.find({ organisation_id: ctx.orgId, requester: ctx.userId, requesterModel: modelOf(ctx), startDate: { $lte: keyToEndDate(endKey) }, endDate: { $gte: keyToDate(startKey) } })
      .select("startDate endDate days status reason")
      .sort({ startDate: 1 })
      .limit(20)
      .lean();
    return rows
      .filter((r) => !/^rejected/.test(String(r.status)))
      .map((r) => ({ id: String(r._id), startKey: dateToKey(r.startDate), endKey: dateToKey(r.endDate), days: r.days, status: r.status, reason: r.reason || "" }));
  };

  const deleteOwnPending = async (ctx, id) => {
    const doc = await M().WFH.findOneAndDelete({ _id: id, organisation_id: ctx.orgId, requester: ctx.userId, requesterModel: modelOf(ctx), status: ctx.role === "manager" || ctx.role === "admin" ? { $in: cancellableFor(ctx.role) } : CANCELLABLE_STATUS, ...(ctx.role === "employee" ? {} : { forwardedBy: null }) }).lean();
    return doc ? { id: String(doc._id) } : null;
  };

  return { getApplicant, getRouting, getDirectTarget, createWfh, findOwnWfh, deleteOwnPending };
};

let defaultWriter = null;
const getDefaultWriter = () => {
  if (!defaultWriter) defaultWriter = createWfhWriter();
  return defaultWriter;
};

module.exports = { createWfhWriter, getDefaultWriter, CANCELLABLE_STATUS, cancellableFor };
