const cron = require("node-cron");
const Leave = require("../Models/leave.model");
const ManagerLeave = require("../Models/maleave.model");
const AdminLeave = require("../Models/adleave.model");
const WFH = require("../Models/wfh.model");
const Reimbursement = require("../Models/reimbursement.model");
const Overtime = require("../Models/overtime.model");
const Admin = require("../Models/Admin.model");
const {
  ESCALATION_DAYS,
  getEscalationCutoff,
  getRepeatEscalationCutoff,
  isLeaveEscalationDue,
  describeEscalationWindow,
  resolveNextEscalationTarget,
} = require("../utils/reportingChain.utils");
const {
  resolveHistoryActor,
  buildAutoForwardEntry,
} = require("../utils/leaveHistory.plugin");
const {
  notifyLeaveForwarded,
  notifyWFHForwarded,
  resolvePerson,
} = require("../utils/notify.utils");
const { createNotification } = require("../utils/Notification.utils");

const isAdminCoAdmin = async (adminId, organisation_id) => {
  const doc = await Admin.findOne({ _id: adminId, organisation_id })
    .select("reporting_manager_model")
    .lean();
  return doc?.reporting_manager_model === "Admin";
};

// ─── Leave auto-forward ──────────────────────────────────────────────────────
// Schedule:  1st auto-forward after 7 days with the first handler, then every
// 48 hours with each next handler, climbing the reporting chain all the way to
// SuperAdmin (the last stop — nothing escalates beyond SuperAdmin).
// Employee, Manager and Admin leaves all follow the same schedule.

const buildHistoryTarget = async (model, id) => resolveHistoryActor(id, model);

// Status a leave takes when it lands on `next`.
const statusForLeaveHandler = async ({
  next,
  curModel,
  organisation_id,
  fallbackStatus,
}) => {
  if (next.model === "SuperAdmin") return "pending_superadmin";
  if (next.model === "Admin") {
    if (curModel === "Admin") return "forwarded_admin";
    return (await isAdminCoAdmin(next.handler, organisation_id))
      ? "pending_coadmin"
      : "pending_admin";
  }
  return fallbackStatus;
};

const escalateEmployeeLeaves = async () => {
  const nowMs = Date.now();
  const prefilter = getRepeatEscalationCutoff();
  const candidates = await Leave.find({
    status: {
      $in: [
        "pending_manager",
        "forwarded_reporting_manager",
        "pending_coadmin",
        "pending_admin",
        "forwarded_admin",
      ],
    },
    $or: [
      { handler_assigned_at: { $lte: prefilter } },
      { handler_assigned_at: null, createdAt: { $lte: prefilter } },
    ],
  }).lean();
  const overdue = candidates.filter((l) => isLeaveEscalationDue(l, nowMs));

  let count = 0;
  for (const leave of overdue) {
    const curHandler = leave.directed_to || leave.manager;
    const curModel = leave.directed_to_model || "Manager";
    if (!curHandler || curModel === "SuperAdmin") continue;

    const next = await resolveNextEscalationTarget({
      currentHandlerId: curHandler,
      currentHandlerModel: curModel,
      organisation_id: leave.organisation_id,
      allowSuperAdmin: true,
      visited: leave.handlerChain || [],
    });
    if (!next) continue;

    const nextStatus = await statusForLeaveHandler({
      next,
      curModel,
      organisation_id: leave.organisation_id,
      fallbackStatus: "forwarded_reporting_manager",
    });

    const windowText = describeEscalationWindow(leave);
    const [prevPerson, nextPerson] = await Promise.all([
      resolvePerson(curModel, curHandler),
      buildHistoryTarget(next.model, next.handler),
    ]);

    const now = new Date();
    const updated = await Leave.findOneAndUpdate(
      {
        _id: leave._id,
        status: leave.status,
        directed_to: leave.directed_to ?? null,
      },
      {
        $set: {
          directed_to: next.handler,
          directed_to_model: next.model,
          status: nextStatus,
          approverPool: [],
          handler_assigned_at: now,
          last_escalated_at: now,
          ...(curModel === "Admin"
            ? { forwardedBy: curHandler, forwardedByModel: "Admin" }
            : {}),
        },
        $inc: { escalation_level: 1 },
        $push: {
          handlerChain: curHandler,
          statusHistory: buildAutoForwardEntry({
            from: prevPerson,
            to: nextPerson,
            windowText,
            status: nextStatus,
          }),
        },
      },
      { new: true },
    );

    if (updated) {
      count += 1;
      notifyLeaveForwarded({
        requesterName: leave.applicantName || "An employee",
        forwardedByName: `${prevPerson?.name || "Previous approver"} (Auto-forwarded after ${windowText})`,
        handlerModel: next.model,
        handlerId: next.handler,
        leaveType: leave.leaveType,
        startDate: leave.startDate,
        endDate: leave.endDate,
        days: leave.days,
        reason: leave.reason,
      });
    }
  }
  return count;
};

const escalateManagerLeaves = async () => {
  const nowMs = Date.now();
  const prefilter = getRepeatEscalationCutoff();
  const candidates = await ManagerLeave.find({
    status: {
      $in: [
        "pending_reporting_manager",
        "pending_coadmin",
        "pending_admin",
        "forwarded_admin",
      ],
    },
    directed_to_model: { $in: ["Manager", "Admin"] },
    $or: [
      { handler_assigned_at: { $lte: prefilter } },
      { handler_assigned_at: null, createdAt: { $lte: prefilter } },
    ],
  }).lean();
  const overdue = candidates.filter((l) => isLeaveEscalationDue(l, nowMs));

  let count = 0;
  for (const leave of overdue) {
    if (!leave.directed_to || leave.directed_to_model === "SuperAdmin") continue;

    const next = await resolveNextEscalationTarget({
      currentHandlerId: leave.directed_to,
      currentHandlerModel: leave.directed_to_model,
      organisation_id: leave.organisation_id,
      allowSuperAdmin: true,
      visited: leave.handlerChain || [],
    });
    if (!next) continue;

    const nextStatus = await statusForLeaveHandler({
      next,
      curModel: leave.directed_to_model,
      organisation_id: leave.organisation_id,
      fallbackStatus: "pending_reporting_manager",
    });

    const windowText = describeEscalationWindow(leave);
    const [prevPerson, nextPerson] = await Promise.all([
      resolvePerson(leave.directed_to_model, leave.directed_to),
      buildHistoryTarget(next.model, next.handler),
    ]);

    const now = new Date();
    const updated = await ManagerLeave.findOneAndUpdate(
      {
        _id: leave._id,
        status: leave.status,
        directed_to: leave.directed_to,
      },
      {
        $set: {
          directed_to: next.handler,
          directed_to_model: next.model,
          status: nextStatus,
          approverPool: [],
          handler_assigned_at: now,
          last_escalated_at: now,
          ...(leave.directed_to_model === "Admin"
            ? { forwardedBy: leave.directed_to, forwardedByModel: "Admin" }
            : {}),
        },
        $inc: { escalation_level: 1 },
        $push: {
          handlerChain: leave.directed_to,
          statusHistory: buildAutoForwardEntry({
            from: prevPerson,
            to: nextPerson,
            windowText,
            status: nextStatus,
          }),
        },
      },
      { new: true },
    );

    if (updated) {
      count += 1;
      notifyLeaveForwarded({
        requesterName: leave.applicantName || "A manager",
        forwardedByName: `${prevPerson?.name || "Previous approver"} (Auto-forwarded after ${windowText})`,
        handlerModel: next.model,
        handlerId: next.handler,
        leaveType: leave.leaveType,
        startDate: leave.startDate,
        endDate: leave.endDate,
        days: leave.days,
        reason: leave.reason,
      });
    }
  }
  return count;
};

const escalateAdminLeaves = async () => {
  const nowMs = Date.now();
  const prefilter = getRepeatEscalationCutoff();
  const candidates = await AdminLeave.find({
    status: "pending_reporting_manager",
    $or: [
      { handler_assigned_at: { $lte: prefilter } },
      { handler_assigned_at: null, createdAt: { $lte: prefilter } },
    ],
  }).lean();
  const overdue = candidates.filter((l) => isLeaveEscalationDue(l, nowMs));

  let count = 0;
  for (const leave of overdue) {
    let curHandler = leave.directed_to;
    let curModel = leave.directed_to_model;
    if (!curHandler) {
      const applicant = await Admin.findById(leave.admin)
        .select("reporting_manager reporting_manager_model")
        .lean();
      curHandler = applicant?.reporting_manager || null;
      curModel = applicant?.reporting_manager_model || null;
    }
    if (!curHandler || !curModel || curModel === "SuperAdmin") continue;

    const next = await resolveNextEscalationTarget({
      currentHandlerId: curHandler,
      currentHandlerModel: curModel,
      organisation_id: leave.organisation_id,
      allowSuperAdmin: true,
      visited: leave.handlerChain || [],
    });
    if (!next) continue;

    // Reaching SuperAdmin flips the status; between Managers/Admins an admin
    // leave keeps "pending_reporting_manager" (existing behaviour).
    const nextStatus =
      next.model === "SuperAdmin" ? "pending_superadmin" : leave.status;

    const windowText = describeEscalationWindow(leave);
    const [prevPerson, nextPerson] = await Promise.all([
      resolvePerson(curModel, curHandler),
      buildHistoryTarget(next.model, next.handler),
    ]);

    const now = new Date();
    const updated = await AdminLeave.findOneAndUpdate(
      {
        _id: leave._id,
        status: leave.status,
        directed_to: leave.directed_to ?? null,
      },
      {
        $set: {
          directed_to: next.handler,
          directed_to_model: next.model,
          status: nextStatus,
          handler_assigned_at: now,
          last_escalated_at: now,
        },
        $inc: { escalation_level: 1 },
        $push: {
          handlerChain: curHandler,
          statusHistory: buildAutoForwardEntry({
            from: prevPerson,
            to: nextPerson,
            windowText,
            status: nextStatus,
          }),
        },
      },
      { new: true },
    );

    if (updated) {
      count += 1;
      notifyLeaveForwarded({
        requesterName: leave.applicantName || "An admin",
        forwardedByName: `${prevPerson?.name || "Previous approver"} (Auto-forwarded after ${windowText})`,
        handlerModel: next.model,
        handlerId: next.handler,
        leaveType: leave.leaveType,
        startDate: leave.startDate,
        endDate: leave.endDate,
        days: leave.days,
        reason: leave.reason,
      });
    }
  }
  return count;
};

const escalateWfhRequests = async (cutoff = getEscalationCutoff()) => {
  const overdue = await WFH.find({
    status: {
      $in: [
        "pending_manager",
        "pending_reporting_manager",
        "pending_admin",
        "forwarded_admin",
      ],
    },
    currentHandlerModel: { $in: ["Manager", "Admin"] },
    $or: [
      { handler_assigned_at: { $lte: cutoff } },
      { handler_assigned_at: null, createdAt: { $lte: cutoff } },
    ],
  }).lean();

  let count = 0;
  for (const wfh of overdue) {
    if (!wfh.currentHandler || wfh.currentHandlerModel === "SuperAdmin") continue;

    const next = await resolveNextEscalationTarget({
      currentHandlerId: wfh.currentHandler,
      currentHandlerModel: wfh.currentHandlerModel,
      organisation_id: wfh.organisation_id,
      allowSuperAdmin: false,
      visited: wfh.handlerChain || [],
    });
    if (!next) continue;

    const nextStatus =
      next.model === "Admin"
        ? wfh.currentHandlerModel === "Admin"
          ? "forwarded_admin"
          : "pending_admin"
        : "pending_reporting_manager";

    const now = new Date();
    const updated = await WFH.findOneAndUpdate(
      {
        _id: wfh._id,
        status: wfh.status,
        currentHandler: wfh.currentHandler,
      },
      {
        $set: {
          currentHandler: next.handler,
          currentHandlerModel: next.model,
          status: nextStatus,
          approverPool: [],
          handler_assigned_at: now,
          last_escalated_at: now,
          ...(wfh.currentHandlerModel === "Admin"
            ? { forwardedBy: wfh.currentHandler, forwardedByModel: "Admin" }
            : { forwardedBy: wfh.currentHandler }),
        },
        $inc: { escalation_level: 1 },
        $push: { handlerChain: wfh.currentHandler },
      },
      { new: true },
    );

    if (updated) {
      count += 1;
      const [requester, prevPerson] = await Promise.all([
        resolvePerson(wfh.requesterModel, wfh.requester),
        resolvePerson(wfh.currentHandlerModel, wfh.currentHandler),
      ]);
      notifyWFHForwarded({
        requesterName: requester?.name || "A team member",
        forwardedByName: `${prevPerson?.name || "Previous manager"} (Auto-escalated after ${ESCALATION_DAYS} days)`,
        handlerModel: next.model,
        handlerId: next.handler,
        startDate: wfh.startDate,
        endDate: wfh.endDate,
        days: wfh.days,
        reason: wfh.reason,
      });
    }
  }
  return count;
};

const escalateReimbursements = async (cutoff = getEscalationCutoff()) => {
  const overdue = await Reimbursement.find({
    status: "submitted",
    isDeleted: false,
    currentHandlerModel: { $in: ["Manager", "Admin"] },
    $or: [
      { handler_assigned_at: { $lte: cutoff } },
      { handler_assigned_at: null, createdAt: { $lte: cutoff } },
    ],
  }).lean();

  let count = 0;
  for (const claim of overdue) {
    if (!claim.currentHandler || claim.currentHandlerModel === "SuperAdmin") continue;

    const next = await resolveNextEscalationTarget({
      currentHandlerId: claim.currentHandler,
      currentHandlerModel: claim.currentHandlerModel,
      organisation_id: claim.organisation_id,
      allowSuperAdmin: false,
      visited: claim.handlerChain || [],
    });
    if (!next) continue;

    const now = new Date();
    const updated = await Reimbursement.findOneAndUpdate(
      {
        _id: claim._id,
        status: "submitted",
        currentHandler: claim.currentHandler,
      },
      {
        $set: {
          currentHandler: next.handler,
          currentHandlerModel: next.model,
          approverModel: next.model,
          approverPool: [],
          handler_assigned_at: now,
          last_escalated_at: now,
        },
        $inc: { escalation_level: 1 },
        $push: {
          handlerChain: claim.currentHandler,
          statusHistory: {
            status: "submitted",
            changedAt: now,
            note: `Auto-escalated to reporting manager after ${ESCALATION_DAYS} days without action`,
          },
        },
      },
      { new: true },
    );

    if (updated) {
      count += 1;
      createNotification({
        recipientModel: next.model,
        recipientId: next.handler,
        organisation_id: claim.organisation_id,
        type: "reimbursement",
        title: "Reimbursement escalated to you",
        message: `${claim.employeeName}'s reimbursement claim (${claim.claimNumber}) was auto-escalated after ${ESCALATION_DAYS} days without action.`,
        createdBy: claim.submittedBy,
        createdByModel: claim.submitterModel,
      });
    }
  }
  return count;
};

const escalateOvertimeRequests = async (cutoff = getEscalationCutoff()) => {
  const overdue = await Overtime.find({
    status: "pending",
    currentHandlerModel: { $in: ["Manager", "Admin"] },
    $or: [
      { handler_assigned_at: { $lte: cutoff } },
      { handler_assigned_at: null, createdAt: { $lte: cutoff } },
    ],
  }).lean();

  let count = 0;
  for (const row of overdue) {
    if (!row.currentHandler || row.currentHandlerModel === "SuperAdmin") continue;

    const next = await resolveNextEscalationTarget({
      currentHandlerId: row.currentHandler,
      currentHandlerModel: row.currentHandlerModel,
      organisation_id: row.organisation_id,
      allowSuperAdmin: false,
      visited: row.handlerChain || [],
    });
    if (!next) continue;

    const now = new Date();
    const updated = await Overtime.findOneAndUpdate(
      {
        _id: row._id,
        status: "pending",
        currentHandler: row.currentHandler,
      },
      {
        $set: {
          currentHandler: next.handler,
          currentHandlerModel: next.model,
          handler_assigned_at: now,
          last_escalated_at: now,
        },
        $inc: { escalation_level: 1 },
        $push: { handlerChain: row.currentHandler },
      },
      { new: true },
    );

    if (updated) {
      count += 1;
      createNotification({
        recipientModel: next.model,
        recipientId: next.handler,
        organisation_id: row.organisation_id,
        type: "overtime",
        title: "Overtime request escalated to you",
        message: `${row.requesterSnapshot?.name || "A team member"}'s overtime request (${row.hours} hr) was auto-escalated after ${ESCALATION_DAYS} days without action.`,
        link: "/overtime",
        createdBy: row.requester,
        createdByModel: row.requesterModel,
      });
    }
  }
  return count;
};

const escalateAllPendingRequests = async (cutoff = getEscalationCutoff()) => {
  try {
    const [empLeaves, mgrLeaves, admLeaves, wfhs, claims, overtimes] =
      await Promise.all([
        escalateEmployeeLeaves(),
        escalateManagerLeaves(),
        escalateAdminLeaves(),
        escalateWfhRequests(cutoff),
        escalateReimbursements(cutoff),
        escalateOvertimeRequests(cutoff),
      ]);

    const total = empLeaves + mgrLeaves + admLeaves + wfhs + claims + overtimes;
    if (total > 0) {
      console.log(
        `[Request Escalation] Auto-escalated ${total} request(s): leave=${empLeaves + mgrLeaves + admLeaves}, wfh=${wfhs}, reimbursement=${claims}, overtime=${overtimes}`,
      );
    }
    return { empLeaves, mgrLeaves, admLeaves, wfhs, claims, overtimes, total };
  } catch (err) {
    console.error("[Request Escalation] Error:", err.message);
    return null;
  }
};

cron.schedule("0 * * * *", () => {
  escalateAllPendingRequests();
});

module.exports = {
  escalateAllPendingRequests,
  escalateEmployeeLeaves,
  escalateManagerLeaves,
  escalateAdminLeaves,
  escalateWfhRequests,
  escalateReimbursements,
  escalateOvertimeRequests,
};
