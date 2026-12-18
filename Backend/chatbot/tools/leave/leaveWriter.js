const { dateToKey } = require("../../core/dateParser");

const defaultModels = () => ({
  Leave: require("../../../Models/leave.model"),
  User: require("../../../Models/user.model"),
});

const defaultUtils = () => ({
  parseISTDateOnly: require("../../../utils/Istdate.utils").parseISTDateOnly,
  resolveCustomRouting: require("../../../utils/approvalFlow.utils").resolveCustomRouting,
  notifyLeaveApplied: require("../../../utils/notify.utils").notifyLeaveApplied,
});

const CANCELLABLE_STATUS = "pending_manager";

const createLeaveWriter = ({ models, utils } = {}) => {
  let m = models || null;
  let u = utils || null;
  const M = () => (m = m || defaultModels());
  const U = () => (u = u || defaultUtils());

  const getApplicant = (ctx) =>
    M().User.findOne({ _id: ctx.userId, organisation_id: ctx.orgId }).select("gender marital_status Under_manager f_name l_name work_email").lean();

  const getRouting = (ctx) => U().resolveCustomRouting({ organisation_id: ctx.orgId, module: "leave", requesterRole: "Employee" });

  const createLeave = async (ctx, { leaveType, startKey, endKey, days, reason }) => {
    const user = await getApplicant(ctx);
    if (!user) return { ok: false, code: "NOT_FOUND" };
    const customRouting = await getRouting(ctx);
    if (!user.Under_manager && !customRouting) return { ok: false, code: "VALIDATION_FAILED", reason: "no_manager" };

    const start = U().parseISTDateOnly(startKey);
    const end = U().parseISTDateOnly(endKey);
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
    handlers.forEach((h) => {
      Promise.resolve(
        U().notifyLeaveApplied({
          requesterName: `${user.f_name} ${user.l_name}`,
          handlerModel: h.model,
          handlerId: h.id,
          leaveType,
          startDate: start,
          endDate: end,
          days,
          reason,
        }),
      ).catch(() => null);
    });

    return { ok: true, leave: { id: String(leave._id), leaveType, startKey, endKey, days, status: leave.status, routedTo: customRouting ? "admin" : "manager" } };
  };

  const findOwnLeaves = async (ctx, startKey, endKey) => {
    const { keyToDate, keyToEndDate } = require("../../core/dateParser");
    const rows = await M()
      .Leave.find({ organisation_id: ctx.orgId, employee: ctx.userId, startDate: { $lte: keyToEndDate(endKey) }, endDate: { $gte: keyToDate(startKey) } })
      .select("leaveType startDate endDate days status reason")
      .sort({ startDate: 1 })
      .limit(20)
      .lean();
    return rows
      .filter((r) => !/^rejected/.test(String(r.status)))
      .map((r) => ({ id: String(r._id), leaveType: r.leaveType, startKey: dateToKey(r.startDate), endKey: dateToKey(r.endDate), days: r.days, status: r.status, reason: r.reason || "" }));
  };

  const deleteOwnPending = async (ctx, id) => {
    const doc = await M().Leave.findOneAndDelete({ _id: id, organisation_id: ctx.orgId, employee: ctx.userId, status: CANCELLABLE_STATUS }).lean();
    return doc ? { id: String(doc._id) } : null;
  };

  return { getApplicant, getRouting, createLeave, findOwnLeaves, deleteOwnPending };
};

let defaultWriter = null;
const getDefaultWriter = () => {
  if (!defaultWriter) defaultWriter = createLeaveWriter();
  return defaultWriter;
};

module.exports = { createLeaveWriter, getDefaultWriter, CANCELLABLE_STATUS };
