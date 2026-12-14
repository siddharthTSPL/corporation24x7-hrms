const Reimbursement = require("../Models/reimbursement.model");
const imagekit = require("../utils/imagekit.utils");
const {
  resolveCustomRouting,
  isInPool,
} = require("../utils/approvalFlow.utils");
const { resolveDirectReportingManager } = require("../utils/reportingChain.utils");
const { createNotification } = require("../utils/Notification.utils");

const ALLOWED_TYPES = [
  "Travel",
  "Food",
  "Medical",
  "Internet",
  "Office Supplies",
  "Training",
  "Other",
];

const err = (message, statusCode = 400) =>
  Object.assign(new Error(message), { statusCode });

// SuperAdmin has no organisation_id of its own: its _id IS the organisation id.
const getOrganisationId = (actor, model) =>
  model === "SuperAdmin" ? actor._id : actor.organisation_id;

// True only when the actor (employee/manager/admin/superadmin) has filled in
// every bank field needed to actually pay out a reimbursement.
const hasBankDetails = (actor) =>
  !!(
    actor?.bank_name?.trim() &&
    actor?.account_holder_name?.trim() &&
    actor?.account_number?.trim() &&
    actor?.ifsc_code?.trim()
  );

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Uploads whatever multer put on req.files["receipts"] / req.files["supportingDocuments"]
// to ImageKit and returns the attachment sub-docs — mirrors uploaddocument.controller.js.
const uploadAttachments = async (files = [], organisationId) => {
  const uploaded = [];
  for (const file of files) {
    const fileBase64 = file.buffer.toString("base64");
    const res = await imagekit.upload({
      file: fileBase64,
      fileName: file.originalname,
      folder: "/reimbursements",
      useUniqueFileName: true,
      // Tags the file with its owning org so /superadmin/storage-usage can
      // sum real ImageKit storage per organisation via listFiles(tags).
      tags: organisationId ? [String(organisationId)] : undefined,
    });
    uploaded.push({
      url: res.url,
      fileId: res.fileId,
      originalName: file.originalname,
      mimeType: file.mimetype,
      sizeKb: Math.round(res.size / 1024),
    });
  }
  return uploaded;
};

// Custom approval flow: when the org has an active "reimbursement" flow, a
// submitted claim is restricted to the chosen admins (approverPool). Admin's
// and SuperAdmin's own claims always go to the SuperAdmin, so they never get a
// pool. Returns [] when no custom flow applies, which keeps the default
// routing untouched.
const REQUESTER_ROLE = { User: "Employee", Manager: "Manager" };

const resolveApproverPool = async (actor, model) => {
  const requesterRole = REQUESTER_ROLE[model];
  if (!requesterRole) return [];
  const routing = await resolveCustomRouting({
    organisation_id: actor.organisation_id,
    module: "reimbursement",
    requesterRole,
  });
  return routing?.pool || [];
};

const resolveInitialClaimRoute = async ({ actor, model, approverPool }) => {
  const organisation_id = getOrganisationId(actor, model);
  if (approverPool && approverPool.length > 0) {
    return {
      currentHandler: approverPool[0],
      currentHandlerModel: "Admin",
      approverModel: "Admin",
    };
  }
  const direct = await resolveDirectReportingManager({
    actorId: actor._id,
    actorModel: model,
    organisation_id,
  });
  if (direct) {
    return {
      currentHandler: direct.handler,
      currentHandlerModel: direct.model,
      approverModel: direct.model,
    };
  }
  const fallbackModel =
    model === "Admin" || model === "SuperAdmin" ? "SuperAdmin" : "Admin";
  return {
    currentHandler: fallbackModel === "SuperAdmin" ? organisation_id : null,
    currentHandlerModel: fallbackModel,
    approverModel: fallbackModel,
  };
};

// Legacy unrouted claims (no currentHandler) stay visible to Admin/SuperAdmin;
// claims routed via reporting chain go strictly to their assigned currentHandler.
const visibleToHandler = (handlerId, handlerModel, legacyModel) => ({
  $or: [
    { currentHandler: handlerId, currentHandlerModel: handlerModel },
    ...(handlerModel === "Admin" ? [{ approverPool: handlerId }] : []),
    ...(legacyModel
      ? [{ currentHandler: null, approverModel: legacyModel, $or: [{ approverPool: { $exists: false } }, { approverPool: { $size: 0 } }] }]
      : []),
  ],
});

// Builds the snapshot + actor fields shared by every "apply" handler, given
// the authenticated actor (req.employee / req.manager / req.admin /
// req.superAdmin) and which model it maps to.
const buildActorSnapshot = (actor, model) => ({
  submittedBy: actor._id,
  submitterModel: model,

  // SuperAdmin's _id is the organisation id (see getOrganisationId).
  organisation_id: getOrganisationId(actor, model),

  employeeName:
    [actor.f_name, actor.l_name].filter(Boolean).join(" ").trim() ||
    "Super Admin",

  empid: actor.empid || "N/A",
  department: actor.department || "",
  designation: actor.designation || "",

  // SuperAdmin model uses `email`; the other models use `work_email`.
  email: actor.work_email || actor.email || "",

  reportingManager: model === "User" ? actor.Under_manager || null : null,

  bankAccount: {
    bankName: actor.bank_name || "",
    accountHolderName: actor.account_holder_name || "",
    accountNumber: actor.account_number || "",
    ifscCode: actor.ifsc_code || "",
  },
});

const validateClaimBody = (body) => {
  const { reimbursementType, expenseDate, amountClaimed, description } = body;
  if (!reimbursementType || !ALLOWED_TYPES.includes(reimbursementType))
    return "A valid reimbursementType is required";
  if (!expenseDate) return "expenseDate is required";
  if (amountClaimed === undefined || Number(amountClaimed) <= 0)
    return "amountClaimed must be a positive number";
  if (!description) return "description is required";
  return null;
};

// Shared "apply" logic used by employee/manager/admin/superadmin apply handlers.
const createClaim = async ({ actor, model, body, files, asDraft }) => {
  const validationError = validateClaimBody(body);
  if (!asDraft && validationError) throw err(validationError);

  // The claim schema requires an employee id; SuperAdmin's can be empty.
  if (model === "SuperAdmin" && !actor.empid?.trim()) {
    throw err(
      "Please add your Employee ID in SuperAdmin Settings before creating a reimbursement claim.",
    );
  }

  if (!asDraft && !hasBankDetails(actor)) {
    throw err(
      "Bank details are not available. Please update your bank details in Settings before submitting a reimbursement claim.",
    );
  }

  const organisationId = getOrganisationId(actor, model);

  const receipts = await uploadAttachments(files?.receipts, organisationId);
  const supportingDocuments = await uploadAttachments(
    files?.supportingDocuments,
    organisationId,
  );

  if (!asDraft && receipts.length === 0) {
    throw err(
      "At least one receipt/invoice must be attached to submit a claim",
    );
  }

  const approverPool = asDraft ? [] : await resolveApproverPool(actor, model);
  const route = asDraft
    ? { currentHandler: null, currentHandlerModel: null, approverModel: model === "Admin" || model === "SuperAdmin" ? "SuperAdmin" : "Admin" }
    : await resolveInitialClaimRoute({ actor, model, approverPool });

  const claim = await Reimbursement.create({
    ...buildActorSnapshot(actor, model),
    approverPool,
    currentHandler: route.currentHandler,
    currentHandlerModel: route.currentHandlerModel,
    approverModel: route.approverModel,
    ...(route.currentHandlerModel === "Manager" && route.currentHandler
      ? { reportingManager: route.currentHandler }
      : {}),
    handler_assigned_at: asDraft ? null : new Date(),
    reimbursementType: body.reimbursementType,
    expenseDate: body.expenseDate,
    amountClaimed: body.amountClaimed,
    currency: body.currency || "INR",
    description: body.description,
    project: body.project || "",
    costCenter: body.costCenter || "",
    paymentMethod: body.paymentMethod || "Bank Transfer",
    reimbursementPolicyAcknowledged: !!body.reimbursementPolicyAcknowledged,
    employeeSignature: body.employeeSignature || "",
    receipts,
    supportingDocuments,
    status: asDraft ? "draft" : "submitted",
  });

  if (!asDraft && route.currentHandler && route.currentHandlerModel) {
    createNotification({
      recipientModel: route.currentHandlerModel,
      recipientId: route.currentHandler,
      organisation_id: organisationId,
      type: "reimbursement",
      title: "New reimbursement claim",
      message: `${claim.employeeName} submitted a reimbursement claim (${claim.claimNumber}) for your approval.`,
      createdBy: actor._id,
      createdByModel: model,
    });
  }

  return claim;
};

const updateClaim = async ({ actor, model, id, body, files }) => {
  const claim = await Reimbursement.findOne({
    _id: id,
    organisation_id: getOrganisationId(actor, model),
    submittedBy: actor._id,
    submitterModel: model,
  });
  if (!claim) throw err("Reimbursement claim not found", 404);
  if (!["draft", "submitted"].includes(claim.status))
    throw err("Only a draft or pending review claim can be edited", 400);
  const wasDraft = claim.status === "draft";

  const editable = [
    "reimbursementType",
    "expenseDate",
    "amountClaimed",
    "currency",
    "description",
    "project",
    "costCenter",
    "paymentMethod",
    "employeeSignature",
  ];
  editable.forEach((field) => {
    if (body[field] !== undefined) claim[field] = body[field];
  });
  if (body.reimbursementPolicyAcknowledged !== undefined)
    claim.reimbursementPolicyAcknowledged =
      !!body.reimbursementPolicyAcknowledged;

  const newReceipts = await uploadAttachments(
    files?.receipts,
    claim.organisation_id,
  );
  const newSupportingDocuments = await uploadAttachments(
    files?.supportingDocuments,
    claim.organisation_id,
  );
  if (newReceipts.length) claim.receipts.push(...newReceipts);
  if (newSupportingDocuments.length)
    claim.supportingDocuments.push(...newSupportingDocuments);

  if (body.status === "submitted") {
    const validationError = validateClaimBody(claim.toObject());
    if (validationError) throw err(validationError);
    if (!hasBankDetails(actor))
      throw err(
        "Bank details are not available. Please update your bank details in Settings before submitting a reimbursement claim.",
      );
    if (claim.receipts.length === 0)
      throw err(
        "At least one receipt/invoice must be attached to submit a claim",
      );

    // Re-snapshot bank details in case they were added/changed after the
    // draft was first saved.
    claim.bankAccount = {
      bankName: actor.bank_name || "",
      accountHolderName: actor.account_holder_name || "",
      accountNumber: actor.account_number || "",
      ifscCode: actor.ifsc_code || "",
    };
    claim.status = "submitted";
    // Pool is fixed the moment a draft is submitted; an already-submitted
    // claim keeps the flow it started with.
    if (wasDraft) {
      claim.approverPool = await resolveApproverPool(actor, model);
      const route = await resolveInitialClaimRoute({
        actor,
        model,
        approverPool: claim.approverPool,
      });
      claim.currentHandler = route.currentHandler;
      claim.currentHandlerModel = route.currentHandlerModel;
      claim.approverModel = route.approverModel;
      if (route.currentHandlerModel === "Manager" && route.currentHandler) {
        claim.reportingManager = route.currentHandler;
      }
      claim.handler_assigned_at = new Date();
      if (route.currentHandler && route.currentHandlerModel) {
        createNotification({
          recipientModel: route.currentHandlerModel,
          recipientId: route.currentHandler,
          organisation_id: claim.organisation_id,
          type: "reimbursement",
          title: "New reimbursement claim",
          message: `${claim.employeeName} submitted a reimbursement claim (${claim.claimNumber}) for your approval.`,
          createdBy: actor._id,
          createdByModel: model,
        });
      }
    }
  }

  await claim.save();
  return claim;
};

const deleteClaim = async ({ actor, model, id }) => {
  const claim = await Reimbursement.findOne({
    _id: id,
    organisation_id: getOrganisationId(actor, model),
    submittedBy: actor._id,
    submitterModel: model,
  });
  if (!claim) throw err("Reimbursement claim not found", 404);
  if (!["draft", "submitted"].includes(claim.status))
    throw err("Only a draft or pending review claim can be deleted", 400);
  await claim.deleteOne();
};

const listMyClaims = async ({ actor, model }) => {
  return Reimbursement.find({
    organisation_id: getOrganisationId(actor, model),
    submittedBy: actor._id,
    submitterModel: model,
    isDeleted: false,
  })
    .sort({ createdAt: -1 })
    .populate("reportingManager", "f_name l_name work_email personal_contact")
    .lean();
};

// Queue filtered to claims currently handled by the requesting approver
// (or legacy unrouted claims for Admin / SuperAdmin).
const listQueueForApprover = async ({
  organisation_id,
  approverModel,
  status,
  handlerId,
  handlerModel,
}) => {
  const query = { organisation_id, isDeleted: false };
  if (handlerId && handlerModel) {
    Object.assign(
      query,
      visibleToHandler(
        handlerId,
        handlerModel,
        handlerModel === "Manager" ? null : handlerModel,
      ),
    );
    if (status === "submitted") {
      query.$nor = [{ submittedBy: handlerId, submitterModel: handlerModel }];
    }
  } else {
    query.approverModel = Array.isArray(approverModel)
      ? { $in: approverModel }
      : approverModel;
  }
  if (status) query.status = status;
  return Reimbursement.find(query)
    .sort({ createdAt: -1 })
    .populate("reportingManager", "f_name l_name work_email personal_contact")
    .lean();
};

const decideClaim = async ({
  organisation_id,
  id,
  decision,
  actorId,
  actorModel,
  comments,
  reason,
  allowedApproverModels,
}) => {
  const claim = await Reimbursement.findOne({ _id: id, organisation_id });
  if (!claim) throw err("Reimbursement claim not found", 404);
  if (!allowedApproverModels.includes(claim.approverModel))
    throw err("You are not authorized to act on this claim", 403);

  if (
    claim.submittedBy.toString() === actorId.toString() &&
    claim.submitterModel === actorModel
  ) {
    throw err("You cannot review your own claim", 403);
  }

  if (claim.currentHandler) {
    const isCurrentHandler =
      claim.currentHandler.toString() === actorId.toString() &&
      claim.currentHandlerModel === actorModel;
    const isPoolAdmin = actorModel === "Admin" && isInPool(claim, actorId);
    if (!isCurrentHandler && !isPoolAdmin) {
      throw err("This reimbursement claim is not in your queue", 403);
    }
  } else if (
    actorModel === "Admin" &&
    claim.approverPool?.length &&
    !isInPool(claim, actorId)
  ) {
    throw err("This claim is assigned to other approving admins", 403);
  }
  if (claim.status !== "submitted")
    throw err(`Cannot ${decision} a claim that is not pending review`, 400);

  // NOTE: a SuperAdmin is the top of the chain, so they can approve their own
  // claim. If your lead wants that blocked, add here:
  // if (claim.submittedBy.toString() === actorId.toString() && claim.submitterModel === actorModel)
  //   throw err("You cannot approve your own claim", 403);

  if (decision === "approve") {
    claim.status = "approved";
    claim.approvedBy = actorId;
    claim.approvedByModel = actorModel;
    claim.approvedAt = new Date();
    claim.approverComments = comments || "";
  } else {
    claim.status = "rejected";
    claim.rejectedBy = actorId;
    claim.rejectedByModel = actorModel;
    claim.rejectedAt = new Date();
    claim.rejectionReason = reason || "";
  }

  await claim.save();
  return claim;
};

const markPaid = async ({
  organisation_id,
  id,
  actorId,
  actorModel,
  paymentReference,
  financeNotes,
  allowedApproverModels,
}) => {
  const claim = await Reimbursement.findOne({ _id: id, organisation_id });
  if (!claim) throw err("Reimbursement claim not found", 404);
  if (!allowedApproverModels.includes(claim.approverModel))
    throw err("You are not authorized to act on this claim", 403);
  if (
    actorModel === "Admin" &&
    claim.approverPool?.length &&
    !isInPool(claim, actorId)
  )
    throw err("This claim is assigned to other approving admins", 403);
  if (claim.status !== "approved")
    throw err("Only an approved claim can be marked as paid", 400);

  claim.status = "paid";
  claim.paidBy = actorId;
  claim.paidByModel = actorModel;
  claim.paidAt = new Date();
  claim.paymentReference = paymentReference || "";
  if (financeNotes !== undefined) claim.financeNotes = financeNotes;

  await claim.save();
  return claim;
};

// ---------------------------------------------------------------------------
// Employee (User) handlers
// ---------------------------------------------------------------------------

const employeeApply = async (req, res) => {
  const claim = await createClaim({
    actor: req.employee,
    model: "User",
    body: req.body,
    files: req.files,
    asDraft: req.body.status === "draft",
  });
  res
    .status(201)
    .json({
      success: true,
      message: "Reimbursement claim submitted",
      reimbursement: claim,
    });
};

const employeeUpdate = async (req, res) => {
  const claim = await updateClaim({
    actor: req.employee,
    model: "User",
    id: req.params.id,
    body: req.body,
    files: req.files,
  });
  res
    .status(200)
    .json({
      success: true,
      message: "Reimbursement claim updated",
      reimbursement: claim,
    });
};

const employeeDelete = async (req, res) => {
  await deleteClaim({ actor: req.employee, model: "User", id: req.params.id });
  res
    .status(200)
    .json({ success: true, message: "Reimbursement claim deleted" });
};

const employeeGetMy = async (req, res) => {
  const reimbursements = await listMyClaims({
    actor: req.employee,
    model: "User",
  });
  res
    .status(200)
    .json({ success: true, count: reimbursements.length, reimbursements });
};

// ---------------------------------------------------------------------------
// Manager handlers (Manager's own claims — reviewed by Admin, same as Employee)
// ---------------------------------------------------------------------------

const managerApply = async (req, res) => {
  const claim = await createClaim({
    actor: req.manager,
    model: "Manager",
    body: req.body,
    files: req.files,
    asDraft: req.body.status === "draft",
  });
  res
    .status(201)
    .json({
      success: true,
      message: "Reimbursement claim submitted",
      reimbursement: claim,
    });
};

const managerUpdate = async (req, res) => {
  const claim = await updateClaim({
    actor: req.manager,
    model: "Manager",
    id: req.params.id,
    body: req.body,
    files: req.files,
  });
  res
    .status(200)
    .json({
      success: true,
      message: "Reimbursement claim updated",
      reimbursement: claim,
    });
};

const managerDelete = async (req, res) => {
  await deleteClaim({
    actor: req.manager,
    model: "Manager",
    id: req.params.id,
  });
  res
    .status(200)
    .json({ success: true, message: "Reimbursement claim deleted" });
};

const managerGetMy = async (req, res) => {
  const reimbursements = await listMyClaims({
    actor: req.manager,
    model: "Manager",
  });
  res
    .status(200)
    .json({ success: true, count: reimbursements.length, reimbursements });
};

const managerGetPending = async (req, res) => {
  const reimbursements = await listQueueForApprover({
    organisation_id: req.manager.organisation_id,
    status: "submitted",
    handlerId: req.manager._id,
    handlerModel: "Manager",
  });
  res
    .status(200)
    .json({ success: true, count: reimbursements.length, reimbursements });
};

const managerGetAll = async (req, res) => {
  const query = {
    organisation_id: req.manager.organisation_id,
    isDeleted: false,
    $or: [
      { currentHandler: req.manager._id, currentHandlerModel: "Manager" },
      { handlerChain: req.manager._id },
      { approvedBy: req.manager._id, approvedByModel: "Manager" },
      { rejectedBy: req.manager._id, rejectedByModel: "Manager" },
    ],
  };
  if (req.query.status) query.status = req.query.status;
  const reimbursements = await Reimbursement.find(query)
    .sort({ createdAt: -1 })
    .populate("reportingManager", "f_name l_name work_email personal_contact")
    .lean();
  res
    .status(200)
    .json({ success: true, count: reimbursements.length, reimbursements });
};

const managerApprove = async (req, res) => {
  const claim = await decideClaim({
    organisation_id: req.manager.organisation_id,
    id: req.body.id,
    decision: "approve",
    actorId: req.manager._id,
    actorModel: "Manager",
    comments: req.body.comments,
    allowedApproverModels: ["Manager"],
  });
  res
    .status(200)
    .json({
      success: true,
      message: "Reimbursement claim approved",
      reimbursement: claim,
    });
};

const managerReject = async (req, res) => {
  const claim = await decideClaim({
    organisation_id: req.manager.organisation_id,
    id: req.body.id,
    decision: "reject",
    actorId: req.manager._id,
    actorModel: "Manager",
    reason: req.body.reason,
    allowedApproverModels: ["Manager"],
  });
  res
    .status(200)
    .json({
      success: true,
      message: "Reimbursement claim rejected",
      reimbursement: claim,
    });
};

// ---------------------------------------------------------------------------
// Admin handlers
//   - Admin's own claims escalate to SuperAdmin (apply/update/delete/getMy)
//   - Admin reviews Employee + Manager claims (pending/all/approve/reject/markPaid)
// ---------------------------------------------------------------------------

const adminApply = async (req, res) => {
  const claim = await createClaim({
    actor: req.admin,
    model: "Admin",
    body: req.body,
    files: req.files,
    asDraft: req.body.status === "draft",
  });
  res
    .status(201)
    .json({
      success: true,
      message: "Reimbursement claim submitted",
      reimbursement: claim,
    });
};

const adminUpdate = async (req, res) => {
  const claim = await updateClaim({
    actor: req.admin,
    model: "Admin",
    id: req.params.id,
    body: req.body,
    files: req.files,
  });
  res
    .status(200)
    .json({
      success: true,
      message: "Reimbursement claim updated",
      reimbursement: claim,
    });
};

const adminDelete = async (req, res) => {
  await deleteClaim({ actor: req.admin, model: "Admin", id: req.params.id });
  res
    .status(200)
    .json({ success: true, message: "Reimbursement claim deleted" });
};

const adminGetMy = async (req, res) => {
  const reimbursements = await listMyClaims({
    actor: req.admin,
    model: "Admin",
  });
  res
    .status(200)
    .json({ success: true, count: reimbursements.length, reimbursements });
};

const adminGetPending = async (req, res) => {
  const reimbursements = await listQueueForApprover({
    organisation_id: req.admin.organisation_id,
    approverModel: "Admin",
    status: "submitted",
    handlerId: req.admin._id,
    handlerModel: "Admin",
  });
  res
    .status(200)
    .json({ success: true, count: reimbursements.length, reimbursements });
};

// Every claim assigned to or processed by Admin — admin's review ledger.
const adminGetAll = async (req, res) => {
  const query = {
    organisation_id: req.admin.organisation_id,
    isDeleted: false,
    $or: [
      { currentHandler: req.admin._id, currentHandlerModel: "Admin" },
      { approverPool: req.admin._id },
      { handlerChain: req.admin._id },
      { approvedBy: req.admin._id, approvedByModel: "Admin" },
      { rejectedBy: req.admin._id, rejectedByModel: "Admin" },
      { currentHandler: null, approverModel: "Admin" },
    ],
  };
  if (req.query.status) query.status = req.query.status;
  const reimbursements = await Reimbursement.find(query)
    .sort({ createdAt: -1 })
    .populate("reportingManager", "f_name l_name work_email personal_contact")
    .lean();
  res
    .status(200)
    .json({ success: true, count: reimbursements.length, reimbursements });
};

const adminApprove = async (req, res) => {
  const claim = await decideClaim({
    organisation_id: req.admin.organisation_id,
    id: req.body.id,
    decision: "approve",
    actorId: req.admin._id,
    actorModel: "Admin",
    comments: req.body.comments,
    allowedApproverModels: ["Admin"],
  });
  res
    .status(200)
    .json({
      success: true,
      message: "Reimbursement claim approved",
      reimbursement: claim,
    });
};

const adminReject = async (req, res) => {
  const claim = await decideClaim({
    organisation_id: req.admin.organisation_id,
    id: req.body.id,
    decision: "reject",
    actorId: req.admin._id,
    actorModel: "Admin",
    reason: req.body.reason,
    allowedApproverModels: ["Admin"],
  });
  res
    .status(200)
    .json({
      success: true,
      message: "Reimbursement claim rejected",
      reimbursement: claim,
    });
};

const adminMarkPaid = async (req, res) => {
  const claim = await markPaid({
    organisation_id: req.admin.organisation_id,
    id: req.body.id,
    actorId: req.admin._id,
    actorModel: "Admin",
    paymentReference: req.body.paymentReference,
    financeNotes: req.body.financeNotes,
    allowedApproverModels: ["Admin"],
  });
  res
    .status(200)
    .json({
      success: true,
      message: "Reimbursement claim marked as paid",
      reimbursement: claim,
    });
};

// ---------------------------------------------------------------------------
// SuperAdmin handlers
//   - SuperAdmin's own claims (apply/update/delete/getMy)
//   - Reviews Admin claims (pending/approve/reject/markPaid)
//   - Can see every claim in the org: Employee, Manager, Admin and SuperAdmin
// ---------------------------------------------------------------------------

const superadminApply = async (req, res) => {
  const claim = await createClaim({
    actor: req.superAdmin,
    model: "SuperAdmin",
    body: req.body,
    files: req.files,
    asDraft: req.body.status === "draft",
  });
  res
    .status(201)
    .json({
      success: true,
      message: "Reimbursement claim submitted",
      reimbursement: claim,
    });
};

const superadminUpdate = async (req, res) => {
  const claim = await updateClaim({
    actor: req.superAdmin,
    model: "SuperAdmin",
    id: req.params.id,
    body: req.body,
    files: req.files,
  });
  res
    .status(200)
    .json({
      success: true,
      message: "Reimbursement claim updated",
      reimbursement: claim,
    });
};

const superadminDelete = async (req, res) => {
  await deleteClaim({
    actor: req.superAdmin,
    model: "SuperAdmin",
    id: req.params.id,
  });
  res
    .status(200)
    .json({ success: true, message: "Reimbursement claim deleted" });
};

const superadminGetMy = async (req, res) => {
  const reimbursements = await listMyClaims({
    actor: req.superAdmin,
    model: "SuperAdmin",
  });
  res
    .status(200)
    .json({ success: true, count: reimbursements.length, reimbursements });
};

const superadminGetPending = async (req, res) => {
  const reimbursements = await listQueueForApprover({
    organisation_id: req.superAdmin._id,
    // SuperAdmin pending queue shows ONLY claims routed directly to SuperAdmin.
    approverModel: "SuperAdmin",
    status: "submitted",
    handlerId: req.superAdmin._id,
    handlerModel: "SuperAdmin",
  });
  res
    .status(200)
    .json({ success: true, count: reimbursements.length, reimbursements });
};

// Org-wide visibility across all submitter roles, any status.
const superadminGetAll = async (req, res) => {
  const query = { organisation_id: req.superAdmin._id, isDeleted: false };
  if (req.query.status) query.status = req.query.status;
  if (req.query.submitterModel) query.submitterModel = req.query.submitterModel;

  const reimbursements = await Reimbursement.find(query)
    .sort({ createdAt: -1 })
    .populate("reportingManager", "f_name l_name work_email personal_contact")
    .lean();
  res
    .status(200)
    .json({ success: true, count: reimbursements.length, reimbursements });
};

const superadminApprove = async (req, res) => {
  const claim = await decideClaim({
    organisation_id: req.superAdmin._id,
    id: req.body.id,
    decision: "approve",
    actorId: req.superAdmin._id,
    actorModel: "SuperAdmin",
    comments: req.body.comments,
    allowedApproverModels: ["SuperAdmin"],
  });
  res
    .status(200)
    .json({
      success: true,
      message: "Reimbursement claim approved",
      reimbursement: claim,
    });
};

const superadminReject = async (req, res) => {
  const claim = await decideClaim({
    organisation_id: req.superAdmin._id,
    id: req.body.id,
    decision: "reject",
    actorId: req.superAdmin._id,
    actorModel: "SuperAdmin",
    reason: req.body.reason,
    allowedApproverModels: ["SuperAdmin"],
  });
  res
    .status(200)
    .json({
      success: true,
      message: "Reimbursement claim rejected",
      reimbursement: claim,
    });
};

const bulkDecide = async ({
  req,
  res,
  decision,
  actor,
  allowedApproverModels,
}) => {
  const ids = Array.isArray(req.body.ids) ? [...new Set(req.body.ids)] : [];
  if (!ids.length) throw err("Select at least one reimbursement claim", 400);
  if (ids.length > 100)
    throw err("A maximum of 100 claims can be processed at once", 400);

  const results = [];
  for (const id of ids) {
    try {
      const claim = await decideClaim({
        organisation_id: actor.organisation_id || actor._id,
        id,
        decision,
        actorId: actor._id,
        actorModel: actor.model,
        comments: req.body.comments,
        reason: req.body.reason,
        allowedApproverModels,
      });
      results.push({ id, success: true, claimNumber: claim.claimNumber });
    } catch (error) {
      results.push({
        id,
        success: false,
        message: error.message || "Unable to process claim",
      });
    }
  }

  const succeeded = results.filter((result) => result.success).length;
  const failed = results.length - succeeded;
  res.status(200).json({
    success: failed === 0,
    message: `${succeeded} claim${succeeded === 1 ? "" : "s"} ${decision === "approve" ? "approved" : "rejected"}${failed ? `; ${failed} could not be processed` : ""}`,
    succeeded,
    failed,
    results,
  });
};

const adminBulkDecide = async (req, res, decision) =>
  bulkDecide({
    req,
    res,
    decision,
    actor: {
      _id: req.admin._id,
      organisation_id: req.admin.organisation_id,
      model: "Admin",
    },
    allowedApproverModels: ["Admin"],
  });

const superadminBulkDecide = async (req, res, decision) =>
  bulkDecide({
    req,
    res,
    decision,
    actor: {
      _id: req.superAdmin._id,
      organisation_id: req.superAdmin._id,
      model: "SuperAdmin",
    },
    allowedApproverModels: ["SuperAdmin"],
  });

const adminBulkApprove = async (req, res) =>
  adminBulkDecide(req, res, "approve");
const adminBulkReject = async (req, res) => adminBulkDecide(req, res, "reject");
const superadminBulkApprove = async (req, res) =>
  superadminBulkDecide(req, res, "approve");
const superadminBulkReject = async (req, res) =>
  superadminBulkDecide(req, res, "reject");

const superadminMarkPaid = async (req, res) => {
  const claim = await markPaid({
    organisation_id: req.superAdmin._id,
    id: req.body.id,
    actorId: req.superAdmin._id,
    actorModel: "SuperAdmin",
    paymentReference: req.body.paymentReference,
    financeNotes: req.body.financeNotes,
    allowedApproverModels: ["SuperAdmin", "Admin"],
  });
  res
    .status(200)
    .json({
      success: true,
      message: "Reimbursement claim marked as paid",
      reimbursement: claim,
    });
};

module.exports = {
  employeeApply,
  employeeUpdate,
  employeeDelete,
  employeeGetMy,
  managerApply,
  managerUpdate,
  managerDelete,
  managerGetMy,
  managerGetPending,
  managerGetAll,
  managerApprove,
  managerReject,
  adminApply,
  adminUpdate,
  adminDelete,
  adminGetMy,
  adminGetPending,
  adminGetAll,
  adminApprove,
  adminReject,
  adminBulkApprove,
  adminBulkReject,
  adminMarkPaid,
  superadminApply,
  superadminUpdate,
  superadminDelete,
  superadminGetMy,
  superadminGetPending,
  superadminGetAll,
  superadminApprove,
  superadminReject,
  superadminBulkApprove,
  superadminBulkReject,
  superadminMarkPaid,
};
