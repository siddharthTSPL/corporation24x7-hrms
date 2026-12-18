const { dateToKey } = require("../../core/dateParser");

const defaultModels = () => ({
  WFH: require("../../../Models/wfh.model"),
  User: require("../../../Models/user.model"),
});

const defaultUtils = () => ({
  parseISTDateOnly: require("../../../utils/Istdate.utils").parseISTDateOnly,
  resolveCustomRouting: require("../../../utils/approvalFlow.utils").resolveCustomRouting,
  notifyWFHApplied: require("../../../utils/notify.utils").notifyWFHApplied,
});

const CANCELLABLE_STATUS = "pending_manager";

const createWfhWriter = ({ models, utils } = {}) => {
  let m = models || null;
  let u = utils || null;
  const M = () => (m = m || defaultModels());
  const U = () => (u = u || defaultUtils());

  const getApplicant = (ctx) =>
    M().User.findOne({ _id: ctx.userId, organisation_id: ctx.orgId }).select("Under_manager f_name l_name").lean();

  const getRouting = (ctx) => U().resolveCustomRouting({ organisation_id: ctx.orgId, module: "wfh", requesterRole: "Employee" });

  const createWfh = async (ctx, { startKey, endKey, days, reason }) => {
    const user = await getApplicant(ctx);
    if (!user) return { ok: false, code: "NOT_FOUND" };
    const customRouting = await getRouting(ctx);
    if (!user.Under_manager && !customRouting) return { ok: false, code: "VALIDATION_FAILED" };

    const start = U().parseISTDateOnly(startKey);
    const end = U().parseISTDateOnly(endKey);

    const wfh = await M().WFH.create({
      organisation_id: ctx.orgId,
      requester: ctx.userId,
      requesterModel: "User",
      currentHandler: customRouting ? customRouting.primary : user.Under_manager,
      currentHandlerModel: customRouting ? "Admin" : "Manager",
      handler_assigned_at: new Date(),
      ...(customRouting && { approverPool: customRouting.pool }),
      startDate: start,
      endDate: end,
      days,
      reason,
      status: customRouting ? customRouting.status : "pending_manager",
    });

    const handlers = customRouting ? customRouting.pool.map((id) => ({ model: "Admin", id })) : [{ model: "Manager", id: user.Under_manager }];
    handlers.forEach((h) => {
      Promise.resolve(
        U().notifyWFHApplied({
          requesterName: `${user.f_name} ${user.l_name}`,
          handlerModel: h.model,
          handlerId: h.id,
          startDate: start,
          endDate: end,
          days,
          reason,
        }),
      ).catch(() => null);
    });

    return { ok: true, wfh: { id: String(wfh._id), startKey, endKey, days, status: wfh.status, routedTo: customRouting ? "admin" : "manager" } };
  };

  const findOwnWfh = async (ctx, startKey, endKey) => {
    const { keyToDate, keyToEndDate } = require("../../core/dateParser");
    const rows = await M()
      .WFH.find({ organisation_id: ctx.orgId, requester: ctx.userId, requesterModel: "User", startDate: { $lte: keyToEndDate(endKey) }, endDate: { $gte: keyToDate(startKey) } })
      .select("startDate endDate days status reason")
      .sort({ startDate: 1 })
      .limit(20)
      .lean();
    return rows
      .filter((r) => !/^rejected/.test(String(r.status)))
      .map((r) => ({ id: String(r._id), startKey: dateToKey(r.startDate), endKey: dateToKey(r.endDate), days: r.days, status: r.status, reason: r.reason || "" }));
  };

  const deleteOwnPending = async (ctx, id) => {
    const doc = await M().WFH.findOneAndDelete({ _id: id, organisation_id: ctx.orgId, requester: ctx.userId, requesterModel: "User", status: CANCELLABLE_STATUS }).lean();
    return doc ? { id: String(doc._id) } : null;
  };

  return { getApplicant, getRouting, createWfh, findOwnWfh, deleteOwnPending };
};

let defaultWriter = null;
const getDefaultWriter = () => {
  if (!defaultWriter) defaultWriter = createWfhWriter();
  return defaultWriter;
};

module.exports = { createWfhWriter, getDefaultWriter, CANCELLABLE_STATUS };
