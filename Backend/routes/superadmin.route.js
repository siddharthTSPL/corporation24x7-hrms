// console.log("demote handler:", typeof demoteTeamLeadToEmployee);
const express = require("express");
const superAdminRouter = express.Router();
const asyncHandler = require("../middleware/errorhandling/asynchandler");
const superAdminAuth = require("../middleware/auth/superadmin.middleware");
const { requireDpdpPin } = require("../middleware/security/dpdp.middleware");
const { restrictPlanFeature } = require("../middleware/auth/planFeatureGate.middleware");
const { cacheRoute } = require("../middleware/cache/cache.middleware");
const profilePhotoUpload = require("../middleware/upload/ProfilePhoto.middleware");
const { uploadProfilePhoto } = require("../controllers/profilePhoto.controller");

// Performance Management (Review), Asset Management, and TorchX Voice are
// plan-gated features: fully locked on the Basic plan, fully open on
// Advance/enterprise (or during the free trial). The SuperAdmin document IS
// the organisation record, so the SuperAdmin's own plan gates these too.
const reviewPlanGate = restrictPlanFeature("review");
// Self Service Portal — Leave, Reimbursements, and Document/File
// self-management — is likewise fully locked on Basic and fully open on
// Advance/enterprise (or during the free trial).
const supportUpload = require("../middleware/upload/supportAttachments.middleware");
const { sendSupportRequest } = require("../controllers/support.controller");
const {
  registerSuperAdmin,
  verifySuperAdmin,
  loginSuperAdmin,
  getMe,
  logoutSuperAdmin,
  updateSuperAdmin,
  changePassword,
  setKioskPassword,
  getKioskPasswordStatus,
  forgotPassword,
  verifyOtp,
  resetPassword,
  createAdmin,
  updateAdmin,
  deleteAdmin,
  getAllAdmins,
  promoteAdminToSuperAdmin,
  demoteSuperAdminToAdmin,
  demoteAdminToManager,
  addmanager,
  addemployee,
  findallmanagers,
  getallemployee,
  editemployee,
  getperticularemployee,
  getperticularemanager,
  deleteemployee,
  showallleaves,
  acceptleavebyadmin,
  rejectleavebyadmin,
  noofemployee,
  createannouncement,
  getallannouncement,
  updateAnnouncement,
  deleteAnnouncement,
  reviewtoadmin,
  getAllReviewsForSuperAdmin,
  setAdminHRRole,
  getHRAdmins,
  superAdminAcknowledgeReview,
  getTodayCheckins,
  getAttendanceOverview,
  getAttendanceHistory,
  getOrgInfo,
  getGamificationToggle,
  setGamificationToggle,
  getAllPersonalDocumentsSuperAdmin,
  getAllExpenseDocumentsSuperAdmin,
  getDocumentDetailsSuperAdmin,
  updatePermissions,
  getPermissions,
  setAdminWorkingStatus,
  getInactiveUsers,
  getActiveUserCount,
  getLeavePolicy,
  setLeavePolicy,
  getperticularadmin,
  getStorageUsage,
  getStorageFiles,
  getTeamLeadMembers,
  promoteEmployeeToTeamLead,
  assignEmployeeToTeamLead,
  removeEmployeeFromTeamLead,
  demoteTeamLeadToEmployee,
} = require("../controllers/superadmin.controller");


const {
  createAssetSuperAdmin,
  updateAssetSuperAdmin,
  assignAssetToAdminSuperAdmin,
  revokeAssetFromAdminSuperAdmin,
  getAllAssetsSuperAdmin,
  getAssetByIdSuperAdmin,
  deleteAssetSuperAdmin,
  getAssetsOfPerson,
  getEmployeesWithAssets,
  getEmployeeAssetHistory,
} = require("../controllers/asset.controller");

console.log("demote handler:", typeof demoteTeamLeadToEmployee);

superAdminRouter.post("/register", asyncHandler(registerSuperAdmin));
superAdminRouter.get("/verify/:token", asyncHandler(verifySuperAdmin));
superAdminRouter.post("/login", asyncHandler(loginSuperAdmin));
superAdminRouter.post("/forgot-password", asyncHandler(forgotPassword));
superAdminRouter.post("/verify-otp", asyncHandler(verifyOtp));
superAdminRouter.post("/resetpassword", asyncHandler(resetPassword));

superAdminRouter.get(
  "/me",
  superAdminAuth,
  cacheRoute(30_000, (req) => `user:${req.superAdmin._id}:${req.originalUrl}`),
  asyncHandler(getMe)
);
superAdminRouter.put("/update-profile", superAdminAuth, asyncHandler(updateSuperAdmin));
superAdminRouter.post("/profile-photo", superAdminAuth, profilePhotoUpload, asyncHandler(uploadProfilePhoto));
superAdminRouter.put(
  "/changepassword",
  superAdminAuth,
  asyncHandler(changePassword),
);
superAdminRouter.post(
  "/logout",
  superAdminAuth,
  asyncHandler(logoutSuperAdmin),
);
superAdminRouter.put(
  "/kiosk-password",
  superAdminAuth,
  asyncHandler(setKioskPassword),
);
superAdminRouter.get(
  "/kiosk-password/status",
  superAdminAuth,
  asyncHandler(getKioskPasswordStatus),
);
superAdminRouter.get("/getorginfo", superAdminAuth, asyncHandler(getOrgInfo));
// Rewards & Gamification on/off (SuperAdmin only, default OFF)
superAdminRouter.get("/gamification-toggle", superAdminAuth, asyncHandler(getGamificationToggle));
superAdminRouter.put("/gamification-toggle", superAdminAuth, asyncHandler(setGamificationToggle));
superAdminRouter.get("/storage-usage", superAdminAuth, asyncHandler(getStorageUsage));
superAdminRouter.get("/storage-usage/files", superAdminAuth, asyncHandler(getStorageFiles));

superAdminRouter.post(
  "/admin/create",
  superAdminAuth,
  asyncHandler(createAdmin),
);
superAdminRouter.get("/admin/all", superAdminAuth, asyncHandler(getAllAdmins));
superAdminRouter.put(
  "/admin/update/:id",
  superAdminAuth,
  asyncHandler(updateAdmin),
);
superAdminRouter.delete(
  "/admin/delete/:id",
  superAdminAuth,
  asyncHandler(deleteAdmin),
);
superAdminRouter.post(
  "/admin/:id/promote/super-admin",
  superAdminAuth,
  asyncHandler(promoteAdminToSuperAdmin),
);
superAdminRouter.post(
  "/admin/:id/demote/super-admin",
  superAdminAuth,
  asyncHandler(demoteSuperAdminToAdmin),
);
superAdminRouter.post(
  "/admin/:id/demote/manager",
  superAdminAuth,
  asyncHandler(demoteAdminToManager),
);

superAdminRouter.post("/addmanager", superAdminAuth, asyncHandler(addmanager));
superAdminRouter.post(
  "/addemployee",
  superAdminAuth,
  asyncHandler(addemployee),
);
superAdminRouter.get(
  "/findallmanagers",
  superAdminAuth,
  asyncHandler(findallmanagers),
);
superAdminRouter.get(
  "/getallemployee",
  superAdminAuth,
  asyncHandler(getallemployee),
);
superAdminRouter.put(
  "/editemployee/:uid",
  superAdminAuth,
  asyncHandler(editemployee),
);
superAdminRouter.get(
  "/getperticularemployee/:uid",
  superAdminAuth,
  asyncHandler(getperticularemployee),
);
superAdminRouter.get(
  "/getperticularemanager/:uid",
  superAdminAuth,
  asyncHandler(getperticularemanager),
);
superAdminRouter.delete(
  "/deleteuser/:uid",
  superAdminAuth,
  asyncHandler(deleteemployee),
);

superAdminRouter.get(
  "/showallleaves",
  superAdminAuth,
  asyncHandler(showallleaves),
);
superAdminRouter.put(
  "/accept-leave/:id",
  superAdminAuth,
  asyncHandler(acceptleavebyadmin),
);
superAdminRouter.put(
  "/reject-leave/:id",
  superAdminAuth,
  asyncHandler(rejectleavebyadmin),
);

superAdminRouter.get(
  "/noofemployee",
  superAdminAuth,
  asyncHandler(noofemployee),
);

superAdminRouter.post(
  "/createannouncement",
  superAdminAuth,
  asyncHandler(createannouncement),
);
superAdminRouter.get(
  "/getallannouncement",
  superAdminAuth,
  asyncHandler(getallannouncement),
);
superAdminRouter.put(
  "/updateannouncement/:id",
  superAdminAuth,
  asyncHandler(updateAnnouncement),
);
superAdminRouter.delete(
  "/deleteannouncement/:id",
  superAdminAuth,
  asyncHandler(deleteAnnouncement),
);

superAdminRouter.post(
  "/reviewtoadmin",
  superAdminAuth,
  reviewPlanGate,
  asyncHandler(reviewtoadmin),
);

superAdminRouter.get(
  "/allreviews",
  superAdminAuth,
  reviewPlanGate,
  asyncHandler(getAllReviewsForSuperAdmin),
);

// SuperAdmin grants/revokes HR approval rights on an Admin.
superAdminRouter.post(
  "/set-hr-role",
  superAdminAuth,
  asyncHandler(setAdminHRRole),
);
superAdminRouter.get(
  "/hr-admins",
  superAdminAuth,
  asyncHandler(getHRAdmins),
);

// SuperAdmin can also give/override the final review acknowledgement directly.
superAdminRouter.post(
  "/review/acknowledge",
  superAdminAuth,
  reviewPlanGate,
  asyncHandler(superAdminAcknowledgeReview),
);

superAdminRouter.get(
  "/gettodaycheckins",
  superAdminAuth,
  asyncHandler(getTodayCheckins),
);
superAdminRouter.get(
  "/attendance-overview",
  superAdminAuth,
  asyncHandler(getAttendanceOverview),
);
superAdminRouter.get(
  "/attendance-history/:employeeId",
  superAdminAuth,
  asyncHandler(getAttendanceHistory),
);

superAdminRouter.get(
  "/getallpersonaldocuments",
  superAdminAuth,
  requireDpdpPin,
  asyncHandler(getAllPersonalDocumentsSuperAdmin),
);
superAdminRouter.get(
  "/getallexpensedocuments",
  superAdminAuth,
  requireDpdpPin,
  asyncHandler(getAllExpenseDocumentsSuperAdmin),
);
superAdminRouter.get(
  "/getdocumentdetails/:id",
  superAdminAuth,
  requireDpdpPin,
  asyncHandler(getDocumentDetailsSuperAdmin),
);

superAdminRouter.put(
  "/updatepermissions/:id",
  superAdminAuth,
  asyncHandler(updatePermissions),
);

superAdminRouter.get(
  "/getpermissions/:id",
  superAdminAuth,
  asyncHandler(getPermissions),
);

superAdminRouter.patch(
  "/admin/:id/working-status",
  superAdminAuth,
  asyncHandler(setAdminWorkingStatus),
);
superAdminRouter.get(
  "/inactive-users",
  superAdminAuth,
  asyncHandler(getInactiveUsers),
);
superAdminRouter.get(
  "/active-user-count",
  superAdminAuth,
  asyncHandler(getActiveUserCount),
);

superAdminRouter.get(
  "/leave-policy",
  superAdminAuth,
  asyncHandler(getLeavePolicy),
);
superAdminRouter.post(
  "/leave-policy",
  superAdminAuth,
  asyncHandler(setLeavePolicy),
);

superAdminRouter.get("/getperticularadmin/:uid", superAdminAuth, asyncHandler(getperticularadmin));

// Get all employees assigned to a Team Lead
superAdminRouter.get(
  "/team-lead/:teamLeadId/members",
  superAdminAuth,
  asyncHandler(getTeamLeadMembers)
);

// Promote Employee to Team Lead
superAdminRouter.patch(
  "/employee/:employeeId/promote-team-lead",
  superAdminAuth,
  asyncHandler(promoteEmployeeToTeamLead),
);

// Assign or change Team Lead
superAdminRouter.patch(
  "/employee/assign-team-lead",
  superAdminAuth,
  asyncHandler(assignEmployeeToTeamLead),
);

// Remove Employee from Team Lead
superAdminRouter.patch(
  "/employee/:employeeId/remove-team-lead",
  superAdminAuth,
  asyncHandler(removeEmployeeFromTeamLead),
);

// Remove Employee from Team Lead
superAdminRouter.patch(
  "/employee/:employeeId/remove-team-lead",
  superAdminAuth,
  asyncHandler(removeEmployeeFromTeamLead),
);

// Demote Team Lead back to Regular Employee   <- add from here
superAdminRouter.patch(
  "/employee/:employeeId/demote-team-lead",
  superAdminAuth,
  asyncHandler(demoteTeamLeadToEmployee),
);

// asset route — plan-gated: locked on Basic
superAdminRouter.post("/assets", superAdminAuth, asyncHandler(createAssetSuperAdmin));
superAdminRouter.get("/assets", superAdminAuth, asyncHandler(getAllAssetsSuperAdmin));
// Employee-wise asset views (kept above "/assets/:id" so "employees" isn't swallowed as an :id)
superAdminRouter.get("/assets/employees", superAdminAuth, asyncHandler(getEmployeesWithAssets));
superAdminRouter.get(
  "/assets/employees/:person_id/:person_model/history",
  superAdminAuth,
  asyncHandler(getEmployeeAssetHistory)
);
superAdminRouter.get("/assets/:id", superAdminAuth, asyncHandler(getAssetByIdSuperAdmin));
superAdminRouter.put("/assets/:id", superAdminAuth, asyncHandler(updateAssetSuperAdmin));
superAdminRouter.delete("/assets/:id", superAdminAuth, asyncHandler(deleteAssetSuperAdmin));
superAdminRouter.patch("/assets/:id/assign-admin", superAdminAuth, asyncHandler(assignAssetToAdminSuperAdmin));
superAdminRouter.patch("/assets/:id/revoke", superAdminAuth, asyncHandler(revokeAssetFromAdminSuperAdmin));
superAdminRouter.get("/assets/person/:person_id/:person_model", superAdminAuth, asyncHandler(getAssetsOfPerson));

// Help & Support form — no permission gate, super admin can reach support too.
superAdminRouter.post("/contact-support", superAdminAuth, supportUpload.array("attachments", 5), asyncHandler(sendSupportRequest));

module.exports = superAdminRouter;
