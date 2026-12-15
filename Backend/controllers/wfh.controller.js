const WFH = require("../Models/wfh.model");
const Manager = require("../Models/manager.model");
const Admin = require("../Models/Admin.model");
const {
  resolveCustomRouting,
  isAdminHandlerCurrent,
} = require("../utils/approvalFlow.utils");
const {
  resolveDirectReportingManager,
  resolveNextEscalationTarget,
} = require("../utils/reportingChain.utils");
const { parseISTDateOnly } = require("../utils/Istdate.utils");
const {
  notifyWFHApplied,
  notifyWFHForwarded,
  notifyWFHDecision,
  resolvePerson,
} = require("../utils/notify.utils");

const getAdminScopeIds = async (adminId, organisation_id) => {
  const admins = await Admin.find({ organisation_id })
    .select("_id reporting_manager reporting_manager_model")
    .lean();
  const byId = new Map(admins.map((admin) => [String(admin._id), admin]));
  let root = byId.get(String(adminId));
  const visited = new Set([String(adminId)]);
  while (root?.reporting_manager_model === "Admin" && root.reporting_manager) {
    const parentId = String(root.reporting_manager);
    const parent = byId.get(parentId);
    if (!parent || visited.has(parentId)) break;
    visited.add(parentId);
    root = parent;
  }
  const scope = new Set([String(root?._id || adminId)]);
  let frontier = [...scope];
  while (frontier.length) {
    const next = admins
      .filter((admin) => admin.reporting_manager_model === "Admin" && frontier.includes(String(admin.reporting_manager)))
      .map((admin) => String(admin._id))
      .filter((id) => !scope.has(id));
    next.forEach((id) => scope.add(id));
    frontier = next;
  }
  return [...scope];
};

const applyWFH = async (req, res, next) => {
  const { startDate, endDate, reason } = req.body;
  if (!startDate || !endDate || !reason)
    return next(Object.assign(new Error("startDate, endDate, and reason are required"), { statusCode: 400 }));

  const employee = req.employee;
  const organisation_id = employee.organisation_id;

  const customRouting = await resolveCustomRouting({
    organisation_id,
    module: "wfh",
    requesterRole: "Employee",
  });
  if (!employee.Under_manager && !customRouting)
    return next(Object.assign(new Error("No manager assigned. Cannot apply WFH."), { statusCode: 400 }));

  const start = parseISTDateOnly(startDate);
  const end = parseISTDateOnly(endDate);
  if (end < start)
    return next(Object.assign(new Error("End date cannot be before start date"), { statusCode: 400 }));

  const days = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;

  const overlapping = await WFH.findOne({
    requester: employee._id,
    organisation_id,
    status: { $nin: ["rejected_manager", "rejected_reporting_manager", "rejected_admin"] },
    startDate: { $lte: end },
    endDate: { $gte: start },
  }).select("_id").lean();
  if (overlapping)
    return next(Object.assign(new Error("You already have a WFH request for overlapping dates"), { statusCode: 409 }));

  const wfh = await WFH.create({
    organisation_id,
    requester: employee._id,
    requesterModel: "User",
    currentHandler: customRouting ? customRouting.primary : employee.Under_manager,
    currentHandlerModel: customRouting ? "Admin" : "Manager",
    handler_assigned_at: new Date(),
    ...(customRouting && { approverPool: customRouting.pool }),
    startDate: start,
    endDate: end,
    days,
    reason,
    status: customRouting ? customRouting.status : "pending_manager",
  });

  const wfhHandlers = customRouting
    ? customRouting.pool.map((id) => ({ model: "Admin", id }))
    : [{ model: "Manager", id: employee.Under_manager }];
  for (const h of wfhHandlers) {
    notifyWFHApplied({
      requesterName: `${employee.f_name} ${employee.l_name}`,
      handlerModel: h.model,
      handlerId: h.id,
      startDate: start,
      endDate: end,
      days,
      reason,
    });
  }

  res.status(201).json({ success: true, message: "WFH request submitted", wfh });
};

const editWFH = async (req, res, next) => {
  const wfh = await WFH.findOne({ _id: req.params.id, organisation_id: req.employee.organisation_id });
  if (!wfh)
    return next(Object.assign(new Error("WFH request not found"), { statusCode: 404 }));
  if (wfh.requester.toString() !== req.employee._id.toString())
    return next(Object.assign(new Error("Not authorized to edit this request"), { statusCode: 403 }));
  if (wfh.status !== "pending_manager")
    return next(Object.assign(new Error("Cannot edit a WFH request that is already processed or forwarded"), { statusCode: 400 }));

  const { startDate, endDate, reason } = req.body;
  if (startDate && endDate) {
    const start = parseISTDateOnly(startDate);
    const end = parseISTDateOnly(endDate);
    if (end < start)
      return next(Object.assign(new Error("End date cannot be before start date"), { statusCode: 400 }));
    wfh.startDate = start;
    wfh.endDate = end;
    wfh.days = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;
  }
  if (reason) wfh.reason = reason;
  await wfh.save();
  res.status(200).json({ success: true, message: "WFH request updated", wfh });
};

const deleteWFH = async (req, res, next) => {
  const wfh = await WFH.findOne({ _id: req.params.id, organisation_id: req.employee.organisation_id });
  if (!wfh)
    return next(Object.assign(new Error("WFH request not found"), { statusCode: 404 }));
  if (wfh.requester.toString() !== req.employee._id.toString())
    return next(Object.assign(new Error("Not authorized to delete this request"), { statusCode: 403 }));
  if (wfh.status !== "pending_manager")
    return next(Object.assign(new Error("Cannot delete a WFH request that is already processed"), { statusCode: 400 }));
  await wfh.deleteOne();
  res.status(200).json({ success: true, message: "WFH request deleted" });
};

const getMyWFH = async (req, res, next) => {
  const wfhList = await WFH.find({ requester: req.employee._id, organisation_id: req.employee.organisation_id })
    .populate("currentHandler", "f_name l_name work_email designation")
    .sort({ createdAt: -1 })
    .lean();
  res.status(200).json({ success: true, count: wfhList.length, wfhList });
};

const getPendingWFH = async (req, res, next) => {
  const wfhList = await WFH.find({
    currentHandler: req.manager._id,
    currentHandlerModel: "Manager",
    organisation_id: req.manager.organisation_id,
    status: { $in: ["pending_manager", "pending_reporting_manager"] },
  })
    .populate("requester", "f_name l_name work_email department designation")
    .sort({ createdAt: -1 })
    .lean();
  res.status(200).json({ success: true, count: wfhList.length, wfhList });
};

const getAllTeamWFH = async (req, res, next) => {
  const wfhList = await WFH.find({
    organisation_id: req.manager.organisation_id,
    handlerChain: req.manager._id,
  })
    .populate("requester", "f_name l_name work_email department designation")
    .sort({ createdAt: -1 })
    .lean();
  res.status(200).json({ success: true, count: wfhList.length, wfhList });
};

const approveWFH = async (req, res, next) => {
  const { wfhId, remarks } = req.body;
  if (!wfhId)
    return next(Object.assign(new Error("wfhId is required"), { statusCode: 400 }));

  const wfh = await WFH.findOne({ _id: wfhId, organisation_id: req.manager.organisation_id });
  if (!wfh)
    return next(Object.assign(new Error("WFH request not found"), { statusCode: 404 }));
  if (wfh.currentHandler.toString() !== req.manager._id.toString() || wfh.currentHandlerModel !== "Manager")
    return next(Object.assign(new Error("This WFH request is not in your queue"), { statusCode: 403 }));
  if (!["pending_manager", "pending_reporting_manager"].includes(wfh.status))
    return next(Object.assign(new Error("WFH request is not awaiting your approval"), { statusCode: 400 }));

  wfh.status = wfh.status === "pending_manager" ? "approved_manager" : "approved_reporting_manager";
  wfh.approvedBy = req.manager._id;
  wfh.remarks = remarks || "";
  await wfh.save();

  notifyWFHDecision({
    recipientModel: wfh.requesterModel,
    recipientId: wfh.requester,
    startDate: wfh.startDate,
    endDate: wfh.endDate,
    days: wfh.days,
    decision: "approved",
    decidedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
    remarks: wfh.remarks,
  });

  res.status(200).json({ success: true, message: "WFH request approved", wfh });
};

const rejectWFH = async (req, res, next) => {
  const { wfhId, remarks } = req.body;
  if (!wfhId)
    return next(Object.assign(new Error("wfhId is required"), { statusCode: 400 }));

  const wfh = await WFH.findOne({ _id: wfhId, organisation_id: req.manager.organisation_id });
  if (!wfh)
    return next(Object.assign(new Error("WFH request not found"), { statusCode: 404 }));
  if (wfh.currentHandler.toString() !== req.manager._id.toString() || wfh.currentHandlerModel !== "Manager")
    return next(Object.assign(new Error("This WFH request is not in your queue"), { statusCode: 403 }));
  if (!["pending_manager", "pending_reporting_manager"].includes(wfh.status))
    return next(Object.assign(new Error("WFH request is not awaiting your decision"), { statusCode: 400 }));

  wfh.status = wfh.status === "pending_manager" ? "rejected_manager" : "rejected_reporting_manager";
  wfh.rejectedBy = req.manager._id;
  wfh.remarks = remarks || "";
  wfh.deleteAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await wfh.save();

  notifyWFHDecision({
    recipientModel: wfh.requesterModel,
    recipientId: wfh.requester,
    startDate: wfh.startDate,
    endDate: wfh.endDate,
    days: wfh.days,
    decision: "rejected",
    decidedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
    remarks: wfh.remarks,
  });

  res.status(200).json({ success: true, message: "WFH request rejected", wfh });
};

const forwardWFH = async (req, res, next) => {
  const { wfhId, remarks } = req.body;
  if (!wfhId)
    return next(Object.assign(new Error("wfhId is required"), { statusCode: 400 }));

  const wfh = await WFH.findOne({ _id: wfhId, organisation_id: req.manager.organisation_id });
  if (!wfh)
    return next(Object.assign(new Error("WFH request not found"), { statusCode: 404 }));
  if (wfh.currentHandler.toString() !== req.manager._id.toString() || wfh.currentHandlerModel !== "Manager")
    return next(Object.assign(new Error("This WFH request is not in your queue"), { statusCode: 403 }));
  if (!["pending_manager", "pending_reporting_manager"].includes(wfh.status))
    return next(Object.assign(new Error("WFH request is not awaiting your action"), { statusCode: 400 }));

  const nextTarget = await resolveNextEscalationTarget({
    currentHandlerId: req.manager._id,
    currentHandlerModel: "Manager",
    organisation_id: req.manager.organisation_id,
    allowSuperAdmin: false,
    visited: wfh.handlerChain || [],
  });

  if (!nextTarget)
    return next(Object.assign(new Error("No non-SuperAdmin reporting manager available to forward WFH."), { statusCode: 400 }));

  wfh.handlerChain = wfh.handlerChain || [];
  wfh.handlerChain.push(req.manager._id);
  wfh.currentHandler = nextTarget.handler;
  wfh.currentHandlerModel = nextTarget.model;
  wfh.forwardedBy = req.manager._id;
  wfh.remarks = remarks || "";
  wfh.handler_assigned_at = new Date();
  wfh.status = nextTarget.model === "Admin" ? "pending_admin" : "pending_reporting_manager";

  await wfh.save();

  const wfhRequesterDoc = await resolvePerson(wfh.requesterModel, wfh.requester);
  notifyWFHForwarded({
    requesterName: wfhRequesterDoc ? wfhRequesterDoc.name : "An employee",
    forwardedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
    handlerModel: nextTarget.model,
    handlerId: nextTarget.handler,
    startDate: wfh.startDate,
    endDate: wfh.endDate,
    days: wfh.days,
    reason: wfh.reason,
  });

  res.status(200).json({ success: true, message: "WFH request forwarded", wfh });
};

const managerApplyWFH = async (req, res, next) => {
  const { startDate, endDate, reason } = req.body;
  if (!startDate || !endDate || !reason)
    return next(Object.assign(new Error("startDate, endDate, and reason are required"), { statusCode: 400 }));

  const managerId = req.manager._id;
  const organisation_id = req.manager.organisation_id;

  const customRouting = await resolveCustomRouting({
    organisation_id,
    module: "wfh",
    requesterRole: "Manager",
  });
  const directTarget = customRouting
    ? null
    : await resolveDirectReportingManager({
        actorId: managerId,
        actorModel: "Manager",
        organisation_id,
      });
  if (!directTarget && !customRouting)
    return next(Object.assign(new Error("No reporting manager assigned. Cannot apply WFH."), { statusCode: 400 }));

  const start = parseISTDateOnly(startDate);
  const end = parseISTDateOnly(endDate);
  if (end < start)
    return next(Object.assign(new Error("End date cannot be before start date"), { statusCode: 400 }));

  const days = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;

  const overlapping = await WFH.findOne({
    requester: managerId,
    requesterModel: "Manager",
    organisation_id,
    status: { $nin: ["rejected_manager", "rejected_reporting_manager", "rejected_admin", "rejected_superadmin"] },
    startDate: { $lte: end },
    endDate: { $gte: start },
  }).select("_id").lean();
  if (overlapping)
    return next(Object.assign(new Error("You already have a WFH request for overlapping dates"), { statusCode: 409 }));

  const initialModel = customRouting ? "Admin" : directTarget.model;
  const initialHandlerId = customRouting ? customRouting.primary : directTarget.handler;
  const initialStatus = customRouting
    ? customRouting.status
    : initialModel === "SuperAdmin"
      ? "pending_superadmin"
      : initialModel === "Admin"
        ? "pending_admin"
        : "pending_reporting_manager";

  const wfh = await WFH.create({
    organisation_id,
    requester: managerId,
    requesterModel: "Manager",
    currentHandler: initialHandlerId,
    currentHandlerModel: initialModel,
    ...(initialModel === "SuperAdmin" && { superadmin: organisation_id }),
    handler_assigned_at: new Date(),
    ...(customRouting && { approverPool: customRouting.pool }),
    startDate: start,
    endDate: end,
    days,
    reason,
    status: initialStatus,
  });

  const mgrWfhHandlers = customRouting
    ? customRouting.pool.map((id) => ({ model: "Admin", id }))
    : [{ model: initialModel, id: initialHandlerId }];
  for (const h of mgrWfhHandlers) {
    notifyWFHApplied({
      requesterName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
      handlerModel: h.model,
      handlerId: h.id,
      startDate: start,
      endDate: end,
      days,
      reason,
    });
  }

  res.status(201).json({ success: true, message: "WFH request submitted successfully", wfh });
};

const managerGetMyWFH = async (req, res, next) => {
  const wfhList = await WFH.find({
    requester: req.manager._id,
    requesterModel: "Manager",
    organisation_id: req.manager.organisation_id,
  })
    .populate("currentHandler", "f_name l_name work_email designation")
    .sort({ createdAt: -1 })
    .lean();
  res.status(200).json({ success: true, count: wfhList.length, wfhList });
};

const adminGetPendingWFH = async (req, res, next) => {
  if (!req.admin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const adminScopeIds = await getAdminScopeIds(req.admin._id, req.admin.organisation_id);
  const wfhList = await WFH.find({

    currentHandler: { $in: adminScopeIds },
    currentHandlerModel: "Admin",

    $or: [
      { currentHandler: req.admin._id, currentHandlerModel: "Admin" },
      { approverPool: req.admin._id },
    ],
    organisation_id: req.admin.organisation_id,
    status: { $in: ["pending_admin", "forwarded_admin"] },
    $nor: [{ requesterModel: "Admin", requester: req.admin._id }],
  })
    .populate("requester", "f_name l_name work_email department designation role")
    .sort({ createdAt: -1 })
    .lean();
  res.status(200).json({ success: true, count: wfhList.length, wfhList });
};

const adminApproveWFH = async (req, res, next) => {
  if (!req.admin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { wfhId, remarks } = req.body;
  if (!wfhId)
    return next(Object.assign(new Error("wfhId is required"), { statusCode: 400 }));

  const wfh = await WFH.findOne({ _id: wfhId, organisation_id: req.admin.organisation_id });
  if (!wfh)
    return next(Object.assign(new Error("WFH request not found"), { statusCode: 404 }));

  const adminScopeIds = await getAdminScopeIds(req.admin._id, req.admin.organisation_id);
  if (!adminScopeIds.includes(String(wfh.currentHandler)) || wfh.currentHandlerModel !== "Admin")

  if (!isAdminHandlerCurrent(wfh, req.admin._id))

    return next(Object.assign(new Error("This WFH request is not in your queue"), { statusCode: 403 }));
  if (wfh.requesterModel === "Admin" && String(wfh.requester) === String(req.admin._id))
    return next(Object.assign(new Error("You cannot approve your own WFH request"), { statusCode: 403 }));
  if (!["pending_admin", "forwarded_admin"].includes(wfh.status))
    return next(Object.assign(new Error("WFH request is not awaiting your approval"), { statusCode: 400 }));

  wfh.status = wfh.requesterModel === "Admin" ? "approved_reporting_manager" : "approved_admin";
  wfh.approvedBy = req.admin._id;
  wfh.remarks = remarks || "";
  await wfh.save();

  notifyWFHDecision({
    recipientModel: wfh.requesterModel,
    recipientId: wfh.requester,
    startDate: wfh.startDate,
    endDate: wfh.endDate,
    days: wfh.days,
    decision: "approved",
    decidedByName: `${req.admin.f_name} ${req.admin.l_name || ""}`.trim(),
    remarks: wfh.remarks,
  });

  res.status(200).json({ success: true, message: "WFH request approved by admin", wfh });
};

const adminRejectWFH = async (req, res, next) => {
  if (!req.admin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { wfhId, remarks } = req.body;
  if (!wfhId)
    return next(Object.assign(new Error("wfhId is required"), { statusCode: 400 }));

  const wfh = await WFH.findOne({ _id: wfhId, organisation_id: req.admin.organisation_id });
  if (!wfh)
    return next(Object.assign(new Error("WFH request not found"), { statusCode: 404 }));

  const adminScopeIds = await getAdminScopeIds(req.admin._id, req.admin.organisation_id);
  if (!adminScopeIds.includes(String(wfh.currentHandler)) || wfh.currentHandlerModel !== "Admin")

  if (!isAdminHandlerCurrent(wfh, req.admin._id))

    return next(Object.assign(new Error("This WFH request is not in your queue"), { statusCode: 403 }));
  if (wfh.requesterModel === "Admin" && String(wfh.requester) === String(req.admin._id))
    return next(Object.assign(new Error("You cannot reject your own WFH request"), { statusCode: 403 }));
  if (!["pending_admin", "forwarded_admin"].includes(wfh.status))
    return next(Object.assign(new Error("WFH request is not awaiting your decision"), { statusCode: 400 }));

  wfh.status = wfh.requesterModel === "Admin" ? "rejected_reporting_manager" : "rejected_admin";
  wfh.rejectedBy = req.admin._id;
  wfh.remarks = remarks || "";
  wfh.deleteAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await wfh.save();

  notifyWFHDecision({
    recipientModel: wfh.requesterModel,
    recipientId: wfh.requester,
    startDate: wfh.startDate,
    endDate: wfh.endDate,
    days: wfh.days,
    decision: "rejected",
    decidedByName: `${req.admin.f_name} ${req.admin.l_name || ""}`.trim(),
    remarks: wfh.remarks,
  });

  res.status(200).json({ success: true, message: "WFH request rejected by admin", wfh });
};

const adminForwardWFH = async (req, res, next) => {
  if (!req.admin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { wfhId, remarks } = req.body;
  if (!wfhId)
    return next(Object.assign(new Error("wfhId is required"), { statusCode: 400 }));

  const organisation_id = req.admin.organisation_id;
  const coAdmin = await Admin.findOne({ _id: req.admin._id, organisation_id })
    .select("f_name l_name reporting_manager reporting_manager_model")
    .lean();
  if (!coAdmin || coAdmin.reporting_manager_model !== "Admin" || !coAdmin.reporting_manager)
    return next(Object.assign(new Error("Only a Co-Admin can forward this request to its reporting Admin"), { statusCode: 403 }));

  const nextTarget = await resolveNextEscalationTarget({
    currentHandlerId: req.admin._id,
    currentHandlerModel: "Admin",
    organisation_id,
    allowSuperAdmin: false,
  });
  if (!nextTarget)
    return next(Object.assign(new Error("No non-SuperAdmin reporting manager available to forward WFH."), { statusCode: 400 }));

  const wfh = await WFH.findOne({
    _id: wfhId,
    organisation_id,
    currentHandler: req.admin._id,
    currentHandlerModel: "Admin",
    status: "pending_admin",
  });
  if (!wfh)
    return next(Object.assign(new Error("This WFH request is not pending in your queue"), { statusCode: 404 }));
  if (wfh.approverPool?.length)
    return next(Object.assign(new Error("Custom approval flow requests cannot be forwarded"), { statusCode: 403 }));

  wfh.handlerChain = wfh.handlerChain || [];
  wfh.handlerChain.push(req.admin._id);
  wfh.currentHandler = nextTarget.handler;
  wfh.currentHandlerModel = nextTarget.model;
  wfh.status = nextTarget.model === "Admin" ? "forwarded_admin" : "pending_reporting_manager";
  wfh.forwardedBy = req.admin._id;
  wfh.forwardedByModel = "Admin";
  wfh.handler_assigned_at = new Date();
  if (remarks) wfh.remarks = remarks;
  await wfh.save();

  const requester = await resolvePerson(wfh.requesterModel, wfh.requester);
  notifyWFHForwarded({
    requesterName: requester?.name || "A team member",
    forwardedByName: `${coAdmin.f_name} ${coAdmin.l_name || ""}`.trim(),
    handlerModel: nextTarget.model,
    handlerId: nextTarget.handler,
    startDate: wfh.startDate,
    endDate: wfh.endDate,
    days: wfh.days,
    reason: wfh.reason,
  });

  return res.status(200).json({ success: true, message: "WFH request forwarded to reporting Admin", wfh });
};

const adminApplyWFH = async (req, res, next) => {
  if (!req.admin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { startDate, endDate, reason } = req.body;
  if (!startDate || !endDate || !reason)
    return next(Object.assign(new Error("startDate, endDate, and reason are required"), { statusCode: 400 }));

  const admin = req.admin;
  const organisation_id = admin.organisation_id;
  if (!organisation_id)
    return next(Object.assign(new Error("No organisation assigned. Cannot apply WFH."), { statusCode: 400 }));

  const start = parseISTDateOnly(startDate);
  const end = parseISTDateOnly(endDate);
  if (end < start)
    return next(Object.assign(new Error("End date cannot be before start date"), { statusCode: 400 }));

  const days = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;

  const directTarget = await resolveDirectReportingManager({
    actorId: admin._id,
    actorModel: "Admin",
    organisation_id,
  });
  const currentHandler = directTarget?.handler || organisation_id;
  const currentHandlerModel = directTarget?.model || "SuperAdmin";
  const pendingStatus =
    currentHandlerModel === "SuperAdmin"
      ? "pending_superadmin"
      : currentHandlerModel === "Manager"
        ? "pending_reporting_manager"
        : "pending_admin";

  const overlapping = await WFH.findOne({
    requester: admin._id,
    requesterModel: "Admin",
    organisation_id,
    status: { $nin: ["rejected_superadmin", "rejected_reporting_manager", "rejected_admin"] },
    startDate: { $lte: end },
    endDate: { $gte: start },
  }).select("_id").lean();
  if (overlapping)
    return next(Object.assign(new Error("You already have a WFH request for overlapping dates"), { statusCode: 409 }));

  const wfh = await WFH.create({
    organisation_id,
    requester: admin._id,
    requesterModel: "Admin",
    currentHandler,
    currentHandlerModel,
    ...(currentHandlerModel === "SuperAdmin" && { superadmin: organisation_id }),
    handler_assigned_at: new Date(),
    startDate: start,
    endDate: end,
    days,
    reason,
    status: pendingStatus,
  });

  notifyWFHApplied({
    requesterName: `${admin.f_name} ${admin.l_name || ""}`.trim(),
    handlerModel: currentHandlerModel,
    handlerId: currentHandler,
    startDate: start,
    endDate: end,
    days,
    reason,
  });

  res.status(201).json({ success: true, message: `WFH request submitted to ${currentHandlerModel.toLowerCase()}`, wfh });
};

const adminGetMyWFH = async (req, res, next) => {
  if (!req.admin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const wfhList = await WFH.find({
    requester: req.admin._id,
    requesterModel: "Admin",
    organisation_id: req.admin.organisation_id,
  })
    .populate("superadmin", "f_name l_name work_email")
    .sort({ createdAt: -1 })
    .lean();
  res.status(200).json({ success: true, count: wfhList.length, wfhList });
};

const superadminGetPendingWFH = async (req, res, next) => {
  if (!req.superAdmin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const wfhList = await WFH.find({
    organisation_id: req.superAdmin._id,
    $or: [
      { currentHandler: req.superAdmin._id, currentHandlerModel: "SuperAdmin" },
      { superadmin: req.superAdmin._id, requesterModel: "Admin", currentHandlerModel: { $in: ["SuperAdmin", null] } },
    ],
  })
    .populate("requester", "f_name l_name work_email department designation")
    .sort({ createdAt: -1 })
    .lean();
  res.status(200).json({ success: true, count: wfhList.length, wfhList });
};

const superadminApproveWFH = async (req, res, next) => {
  if (!req.superAdmin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { wfhId, remarks } = req.body;
  if (!wfhId)
    return next(Object.assign(new Error("wfhId is required"), { statusCode: 400 }));

  const wfh = await WFH.findOne({
    _id: wfhId,
    organisation_id: req.superAdmin._id,
    $or: [
      { currentHandler: req.superAdmin._id, currentHandlerModel: "SuperAdmin" },
      { superadmin: req.superAdmin._id, requesterModel: "Admin" },
    ],
  });
  if (!wfh)
    return next(Object.assign(new Error("WFH request not found"), { statusCode: 404 }));
  if (wfh.status !== "pending_superadmin")
    return next(Object.assign(new Error("WFH request is already processed"), { statusCode: 400 }));

  wfh.status = "approved_superadmin";
  wfh.approvedBy = req.superAdmin._id;
  wfh.remarks = remarks || "";
  await wfh.save();

  notifyWFHDecision({
    recipientModel: wfh.requesterModel,
    recipientId: wfh.requester,
    startDate: wfh.startDate,
    endDate: wfh.endDate,
    days: wfh.days,
    decision: "approved",
    decidedByName: `${req.superAdmin.f_name || ""} ${req.superAdmin.l_name || ""}`.trim() || "SuperAdmin",
    remarks: wfh.remarks,
  });

  res.status(200).json({ success: true, message: "WFH request approved", wfh });
};

const superadminRejectWFH = async (req, res, next) => {
  if (!req.superAdmin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { wfhId, remarks } = req.body;
  if (!wfhId)
    return next(Object.assign(new Error("wfhId is required"), { statusCode: 400 }));

  const wfh = await WFH.findOne({
    _id: wfhId,
    organisation_id: req.superAdmin._id,
    $or: [
      { currentHandler: req.superAdmin._id, currentHandlerModel: "SuperAdmin" },
      { superadmin: req.superAdmin._id, requesterModel: "Admin" },
    ],
  });
  if (!wfh)
    return next(Object.assign(new Error("WFH request not found"), { statusCode: 404 }));
  if (wfh.status !== "pending_superadmin")
    return next(Object.assign(new Error("WFH request is already processed"), { statusCode: 400 }));

  wfh.status = "rejected_superadmin";
  wfh.rejectedBy = req.superAdmin._id;
  wfh.remarks = remarks || "";
  wfh.deleteAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await wfh.save();

  notifyWFHDecision({
    recipientModel: wfh.requesterModel,
    recipientId: wfh.requester,
    startDate: wfh.startDate,
    endDate: wfh.endDate,
    days: wfh.days,
    decision: "rejected",
    decidedByName: `${req.superAdmin.f_name || ""} ${req.superAdmin.l_name || ""}`.trim() || "SuperAdmin",
    remarks: wfh.remarks,
  });

  res.status(200).json({ success: true, message: "WFH request rejected", wfh });
};


const getForwardedWFH = async (req, res, next) => {
  const wfhList = await WFH.find({
    currentHandler: req.manager._id,
    currentHandlerModel: "Manager",
    organisation_id: req.manager.organisation_id,
    status: "pending_reporting_manager",
  })
    .populate("requester", "f_name l_name work_email department designation")
    .sort({ createdAt: -1 })
    .lean();
  res.status(200).json({ success: true, count: wfhList.length, wfhList });
};

const approveForwardedWFH = async (req, res, next) => {
  const { wfhId, remarks } = req.body;
  if (!wfhId)
    return next(Object.assign(new Error("wfhId is required"), { statusCode: 400 }));

  const wfh = await WFH.findOne({ _id: wfhId, organisation_id: req.manager.organisation_id });
  if (!wfh)
    return next(Object.assign(new Error("WFH request not found"), { statusCode: 404 }));
  if (wfh.currentHandler.toString() !== req.manager._id.toString() || wfh.currentHandlerModel !== "Manager")
    return next(Object.assign(new Error("This WFH request is not in your queue"), { statusCode: 403 }));
  if (wfh.status !== "pending_reporting_manager")
    return next(Object.assign(new Error("WFH request is not awaiting your approval"), { statusCode: 400 }));

  wfh.status = "approved_reporting_manager";
  wfh.approvedBy = req.manager._id;
  wfh.remarks = remarks || "";
  await wfh.save();

  notifyWFHDecision({
    recipientModel: wfh.requesterModel,
    recipientId: wfh.requester,
    startDate: wfh.startDate,
    endDate: wfh.endDate,
    days: wfh.days,
    decision: "approved",
    decidedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
    remarks: wfh.remarks,
  });

  res.status(200).json({ success: true, message: "WFH request approved", wfh });
};

const rejectForwardedWFH = async (req, res, next) => {
  const { wfhId, remarks } = req.body;
  if (!wfhId)
    return next(Object.assign(new Error("wfhId is required"), { statusCode: 400 }));

  const wfh = await WFH.findOne({ _id: wfhId, organisation_id: req.manager.organisation_id });
  if (!wfh)
    return next(Object.assign(new Error("WFH request not found"), { statusCode: 404 }));
  if (wfh.currentHandler.toString() !== req.manager._id.toString() || wfh.currentHandlerModel !== "Manager")
    return next(Object.assign(new Error("This WFH request is not in your queue"), { statusCode: 403 }));
  if (wfh.status !== "pending_reporting_manager")
    return next(Object.assign(new Error("WFH request is not awaiting your decision"), { statusCode: 400 }));

  wfh.status = "rejected_reporting_manager";
  wfh.rejectedBy = req.manager._id;
  wfh.remarks = remarks || "";
  wfh.deleteAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await wfh.save();

  notifyWFHDecision({
    recipientModel: wfh.requesterModel,
    recipientId: wfh.requester,
    startDate: wfh.startDate,
    endDate: wfh.endDate,
    days: wfh.days,
    decision: "rejected",
    decidedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
    remarks: wfh.remarks,
  });

  res.status(200).json({ success: true, message: "WFH request rejected", wfh });
};


module.exports = {
  applyWFH,
  editWFH,
  deleteWFH,
  getMyWFH,
  getPendingWFH,
  getAllTeamWFH,
  approveWFH,
  rejectWFH,
  forwardWFH,
  managerApplyWFH,
  managerGetMyWFH,
  getForwardedWFH,
  approveForwardedWFH,
  rejectForwardedWFH,
  adminGetPendingWFH,
  adminApproveWFH,
  adminRejectWFH,
  adminForwardWFH,
  adminApplyWFH,
  adminGetMyWFH,
  superadminGetPendingWFH,
  superadminApproveWFH,
  superadminRejectWFH,
};
