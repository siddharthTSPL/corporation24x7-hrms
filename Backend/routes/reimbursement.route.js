const express = require("express");
const reimbursementRouter = express.Router();

const asyncHandler = require("../middleware/errorhandling/asynchandler");
const employeemiddleware = require("../middleware/auth/employee.middleware");
const managermiddleware = require("../middleware/auth/manager.middleware");
const adminauthmiddleware = require("../middleware/auth/admin.middleware");
const superadminmiddleware = require("../middleware/auth/superadmin.middleware");
const supportUpload = require("../middleware/upload/Supportattachments.middleware");
const checkPermission = require("../middleware/auth/Checkpermission.middleware");

// Reimbursements are part of the Self Service Portal bundle: locked on
// Basic, fully open on Advance/enterprise (or during the free trial).

const {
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
  superadminGetPending,
  superadminGetAll,
  superadminApprove,
  superadminReject,
  superadminBulkApprove,
  superadminBulkReject,
  superadminMarkPaid,
  superadminApply,
  superadminUpdate,
  superadminDelete,
  superadminGetMy,
} = require("../controllers/reimbursement.controller");

// Accepts up to 5 receipt files + 5 supporting-document files per claim.
const claimAttachments = supportUpload.fields([
  { name: "receipts", maxCount: 5 },
  { name: "supportingDocuments", maxCount: 5 },
]);

// ---- Employee ---------------------------------------------------------
reimbursementRouter.post(
  "/employee/apply",
  employeemiddleware,
  checkPermission("reimbursement.can_submit_claim"),
  claimAttachments,
  asyncHandler(employeeApply),
);
reimbursementRouter.put(
  "/employee/update/:id",
  employeemiddleware,
  checkPermission("reimbursement.can_submit_claim"),
  claimAttachments,
  asyncHandler(employeeUpdate),
);
reimbursementRouter.delete(
  "/employee/delete/:id",
  employeemiddleware,
  checkPermission("reimbursement.can_submit_claim"),
  asyncHandler(employeeDelete),
);
reimbursementRouter.get("/employee/my", employeemiddleware, checkPermission("reimbursement.can_submit_claim"), asyncHandler(employeeGetMy));

// ---- Manager ------------------------------------------------------------
reimbursementRouter.post(
  "/manager/apply",
  managermiddleware,
  checkPermission("reimbursement.can_submit_claim"),
  claimAttachments,
  asyncHandler(managerApply),
);
reimbursementRouter.put(
  "/manager/update/:id",
  managermiddleware,
  checkPermission("reimbursement.can_submit_claim"),
  claimAttachments,
  asyncHandler(managerUpdate),
);
reimbursementRouter.delete(
  "/manager/delete/:id",
  managermiddleware,
  checkPermission("reimbursement.can_submit_claim"),
  asyncHandler(managerDelete),
);
reimbursementRouter.get("/manager/my", managermiddleware, checkPermission("reimbursement.can_submit_claim"), asyncHandler(managerGetMy));
reimbursementRouter.get("/manager/pending", managermiddleware, asyncHandler(managerGetPending));
reimbursementRouter.get("/manager/all", managermiddleware, asyncHandler(managerGetAll));
reimbursementRouter.post("/manager/approve", managermiddleware, asyncHandler(managerApprove));
reimbursementRouter.post("/manager/reject", managermiddleware, asyncHandler(managerReject));

// ---- Admin ---------------------------------------------------------------
// Own claims (escalate to SuperAdmin)
reimbursementRouter.post(
  "/admin/apply",
  adminauthmiddleware,  claimAttachments,
  asyncHandler(adminApply),
);
reimbursementRouter.put(
  "/admin/update/:id",
  adminauthmiddleware,  claimAttachments,
  asyncHandler(adminUpdate),
);
reimbursementRouter.delete(
  "/admin/delete/:id",
  adminauthmiddleware,  asyncHandler(adminDelete),
);
reimbursementRouter.get("/admin/my", adminauthmiddleware, asyncHandler(adminGetMy));

// Reviewing Employee + Manager claims
reimbursementRouter.get("/admin/pending", adminauthmiddleware, asyncHandler(adminGetPending));
reimbursementRouter.get("/admin/all", adminauthmiddleware, asyncHandler(adminGetAll));
reimbursementRouter.post("/admin/approve", adminauthmiddleware, asyncHandler(adminApprove));
reimbursementRouter.post("/admin/reject", adminauthmiddleware, asyncHandler(adminReject));
reimbursementRouter.post("/admin/bulk-approve", adminauthmiddleware, asyncHandler(adminBulkApprove));
reimbursementRouter.post("/admin/bulk-reject", adminauthmiddleware, asyncHandler(adminBulkReject));
reimbursementRouter.post("/admin/markPaid", adminauthmiddleware, asyncHandler(adminMarkPaid));

// ---- SuperAdmin ----------------------------------------------------------
// Reviewing Admin claims
// ---- SuperAdmin: Own Reimbursement Claims -------------------------------

reimbursementRouter.post(
  "/superadmin/apply",
  superadminmiddleware,
  claimAttachments,
  asyncHandler(superadminApply),
);

reimbursementRouter.put(
  "/superadmin/update/:id",
  superadminmiddleware,
  claimAttachments,
  asyncHandler(superadminUpdate),
);

reimbursementRouter.delete(
  "/superadmin/delete/:id",
  superadminmiddleware,
  asyncHandler(superadminDelete),
);

reimbursementRouter.get(
  "/superadmin/my",
  superadminmiddleware,
  asyncHandler(superadminGetMy),
);

reimbursementRouter.get(
  "/superadmin/pending",
  superadminmiddleware,  asyncHandler(superadminGetPending),
);
reimbursementRouter.post(
  "/superadmin/approve",
  superadminmiddleware,  asyncHandler(superadminApprove),
);
reimbursementRouter.post(
  "/superadmin/reject",
  superadminmiddleware,  asyncHandler(superadminReject),
);
reimbursementRouter.post(
  "/superadmin/bulk-approve",
  superadminmiddleware, asyncHandler(superadminBulkApprove),
);
reimbursementRouter.post(
  "/superadmin/bulk-reject",
  superadminmiddleware, asyncHandler(superadminBulkReject),
);
reimbursementRouter.post(
  "/superadmin/markPaid",
  superadminmiddleware,  asyncHandler(superadminMarkPaid),
);

// Org-wide visibility: Employee + Manager + Admin claims, any status.
reimbursementRouter.get("/superadmin/all", superadminmiddleware, asyncHandler(superadminGetAll));

module.exports = reimbursementRouter;
