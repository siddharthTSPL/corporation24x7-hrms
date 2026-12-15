const Admin = require("../Models/Admin.model");
const Manager = require("../Models/manager.model");
const SuperAdmin = require("../Models/superadmin.model");
const User = require("../Models/user.model");

const ESCALATION_DAYS = 7;
const ESCALATION_HOURS = ESCALATION_DAYS * 24;
const HOP_ESCALATION_HOURS = 48;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const ESCALATION_MS = ESCALATION_DAYS * DAY_MS;

const isWorkingStatus = (doc) =>
  !doc?.working_status || doc.working_status === "working";

const inferParentModel = async ({ parentId, rawModel, organisation_id }) => {
  if (rawModel) return rawModel;
  if (!parentId) return null;
  if (organisation_id && String(parentId) === String(organisation_id)) {
    return "SuperAdmin";
  }
  const [isAdmin, isMgr, isSuperAdmin] = await Promise.all([
    Admin.exists({ _id: parentId, organisation_id }),
    Manager.exists({ _id: parentId, organisation_id }),
    SuperAdmin.exists({ _id: parentId }),
  ]);
  if (isAdmin) return "Admin";
  if (isMgr) return "Manager";
  if (isSuperAdmin) return "SuperAdmin";
  return null;
};

/**
 * Resolves the next approver up the reporting hierarchy from `currentHandlerId`.
 *
 * By default (`allowSuperAdmin = false`), escalations NEVER climb into SuperAdmin:
 * if the next reporting manager is SuperAdmin (or none exists), this returns null
 * so only people who *directly* report to SuperAdmin ever send requests to SuperAdmin.
 */
const resolveNextEscalationTarget = async ({
  currentHandlerId,
  currentHandlerModel,
  organisation_id,
  allowSuperAdmin = false,
  visited = [],
}) => {
  if (!currentHandlerId || !organisation_id) return null;
  if (currentHandlerModel === "SuperAdmin") return null;

  const seen = new Set(visited.map((id) => String(id)));
  seen.add(String(currentHandlerId));

  let curId = currentHandlerId;
  let curModel = currentHandlerModel;

  for (let hop = 0; hop < 20; hop += 1) {
    const CurModel =
      curModel === "Manager" ? Manager : curModel === "Admin" ? Admin : null;
    if (!CurModel) return null;

    const currentDoc = await CurModel.findOne({ _id: curId, organisation_id })
      .select("reporting_manager reporting_manager_model")
      .lean();

    if (!currentDoc?.reporting_manager) {
      if (!allowSuperAdmin) return null;
      const fallbackSuperAdmin = await SuperAdmin.findById(organisation_id)
        .select("_id")
        .lean();
      return fallbackSuperAdmin
        ? { handler: fallbackSuperAdmin._id, model: "SuperAdmin" }
        : null;
    }

    const nextId = currentDoc.reporting_manager;
    const nextModel = await inferParentModel({
      parentId: nextId,
      rawModel: currentDoc.reporting_manager_model,
      organisation_id,
    });
    if (!nextModel) return null;

    if (nextModel === "SuperAdmin") {
      return allowSuperAdmin ? { handler: nextId, model: "SuperAdmin" } : null;
    }

    if (seen.has(String(nextId))) return null;
    seen.add(String(nextId));

    const NextModel = nextModel === "Manager" ? Manager : Admin;
    const nextDoc = await NextModel.findOne({ _id: nextId, organisation_id })
      .select("_id working_status")
      .lean();

    if (nextDoc && isWorkingStatus(nextDoc)) {
      return { handler: nextDoc._id, model: nextModel };
    }

    curId = nextId;
    curModel = nextModel;
  }

  return null;
};

/**
 * Resolves the direct reporting manager for an applicant / requester when
 * creating a leave, WFH, timesheet, fix request, reimbursement, or overtime.
 *
 * Returns `{ handler, model, isDirectSuperAdmin }` or `null`.
 */
const resolveDirectReportingManager = async ({
  actorId,
  actorModel,
  organisation_id,
}) => {
  if (!actorId || !actorModel || !organisation_id) return null;

  if (actorModel === "SuperAdmin") {
    return { handler: actorId, model: "SuperAdmin", isDirectSuperAdmin: true };
  }

  if (actorModel === "User") {
    const user = await User.findOne({ _id: actorId, organisation_id })
      .select("Under_manager")
      .lean();
    if (!user?.Under_manager) return null;

    const mgr = await Manager.findOne({
      _id: user.Under_manager,
      organisation_id,
    })
      .select("_id working_status")
      .lean();

    if (mgr && isWorkingStatus(mgr)) {
      return { handler: mgr._id, model: "Manager", isDirectSuperAdmin: false };
    }

    const fallback = await resolveNextEscalationTarget({
      currentHandlerId: user.Under_manager,
      currentHandlerModel: "Manager",
      organisation_id,
      allowSuperAdmin: false,
    });
    return fallback ? { ...fallback, isDirectSuperAdmin: false } : null;
  }

  if (actorModel === "Manager") {
    const mgr = await Manager.findOne({ _id: actorId, organisation_id })
      .select("reporting_manager reporting_manager_model")
      .lean();
    if (!mgr?.reporting_manager) return null;

    const model = await inferParentModel({
      parentId: mgr.reporting_manager,
      rawModel: mgr.reporting_manager_model,
      organisation_id,
    });
    if (!model) return null;

    if (model === "SuperAdmin") {
      return {
        handler: mgr.reporting_manager || organisation_id,
        model: "SuperAdmin",
        isDirectSuperAdmin: true,
      };
    }

    const ParentModel = model === "Manager" ? Manager : Admin;
    const parentDoc = await ParentModel.findOne({
      _id: mgr.reporting_manager,
      organisation_id,
    })
      .select("_id working_status")
      .lean();

    if (parentDoc && isWorkingStatus(parentDoc)) {
      return {
        handler: parentDoc._id,
        model,
        isDirectSuperAdmin: false,
      };
    }

    const fallback = await resolveNextEscalationTarget({
      currentHandlerId: mgr.reporting_manager,
      currentHandlerModel: model,
      organisation_id,
      allowSuperAdmin: false,
    });
    return fallback ? { ...fallback, isDirectSuperAdmin: false } : null;
  }

  if (actorModel === "Admin") {
    const admin = await Admin.findOne({ _id: actorId, organisation_id })
      .select("reporting_manager reporting_manager_model")
      .lean();
    if (!admin) return null;

    if (
      !admin.reporting_manager ||
      admin.reporting_manager_model === "SuperAdmin" ||
      String(admin.reporting_manager) === String(organisation_id)
    ) {
      return {
        handler: organisation_id,
        model: "SuperAdmin",
        isDirectSuperAdmin: true,
      };
    }

    const model = await inferParentModel({
      parentId: admin.reporting_manager,
      rawModel: admin.reporting_manager_model,
      organisation_id,
    });
    if (!model || model === "SuperAdmin") {
      return {
        handler: organisation_id,
        model: "SuperAdmin",
        isDirectSuperAdmin: true,
      };
    }

    const ParentModel = model === "Manager" ? Manager : Admin;
    const parentDoc = await ParentModel.findOne({
      _id: admin.reporting_manager,
      organisation_id,
    })
      .select("_id working_status")
      .lean();

    if (parentDoc && isWorkingStatus(parentDoc)) {
      return {
        handler: parentDoc._id,
        model,
        isDirectSuperAdmin: false,
      };
    }

    const fallback = await resolveNextEscalationTarget({
      currentHandlerId: admin.reporting_manager,
      currentHandlerModel: model,
      organisation_id,
      allowSuperAdmin: false,
    });
    return fallback ? { ...fallback, isDirectSuperAdmin: false } : null;
  }

  return null;
};

const getEscalationCutoff = (days = ESCALATION_DAYS) =>
  new Date(Date.now() - days * DAY_MS);

module.exports = {
  ESCALATION_DAYS,
  ESCALATION_HOURS,
  HOP_ESCALATION_HOURS,
  DAY_MS,
  HOUR_MS,
  ESCALATION_MS,
  isWorkingStatus,
  resolveDirectReportingManager,
  resolveNextEscalationTarget,
  getEscalationCutoff,
};
