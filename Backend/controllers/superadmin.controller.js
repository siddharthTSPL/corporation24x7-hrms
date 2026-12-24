const mongoose = require("mongoose");
const { parseRejectionReason } = require("../utils/leaveRejection.utils");

const SuperAdminModel = require("../Models/superadmin.model");
const {
  assertOrgAccess,
  findActiveTalentLicense,
  peekStorageStatus,
  TRIAL_USER_LIMIT,
  FREE_USER_LIMIT,
} = require("../utils/planAccess");
const { invalidateUserCache } = require("../middleware/cache/cache.middleware");
const AdminModel = require("../Models/Admin.model");
const Managermodel = require("../Models/manager.model");
const Usermodel = require("../Models/user.model");
const announcementmodel = require("../Models/announcement.model");
const { notifyAnnouncement } = require("../utils/announcementNotify.utils");
const uidmodel = require("../Models/UIDmodel.model");
const LeaveBalance = require("../Models/leavebalance.model");
const Leave = require("../Models/leave.model");
const ManagerLeave = require("../Models/maleave.model");
const Review = require("../Models/review.model");
const leavebalanceModel = require("../Models/leavebalance.model");
const reviewModel = require("../Models/review.model");
const Attendance = require("../Models/attendance.model");
const AttendanceSummary = require("../Models/attendancesummary.model");
const {
  buildReviewFields,
  createReviewOrThrow,
  hrAcknowledgeReview,
} = require("../utils/reviewWorkflow.utils");
const { startOfDay } = require("../automatic/weekoffcalendar");
const generateUID = require("../automatic/uidgeneration");
const assignDefaultLeave = require("../automatic/bydefaultleaveset");
const LeavePolicy = require("../Models/Leavepolicy.model");
const { processLeaveDeduction } = require("../automatic/calculateleave");
const {
  fillHistoryGaps,
  computeMonthPaidDays,
  fetchLeaveMapForDate,
} = require("../utils/attendanceHistoryFill.utils");
const jwt = require("jsonwebtoken");
require("dotenv").config();
const { sendEmail } = require("../utils/nodemailer.utils");
const generateOTP = require("../automatic/otpgenerator");
const PermissionModel = require("../Models/permission.model");
const Document = require("../Models/document.model");
const OtpModel = require("../Models/otpbasedlogin.model");
const AdminLeave = require("../Models/adleave.model");
const {
  canOnboardUser,
  incrementActiveUserCount,
  decrementActiveUserCount,
} = require("../utils/Licensecheck");
const AssetModel = require("../Models/asset.model");
const {
  isEmailTaken,
  isEmpidTaken,
} = require("../utils/emailAvailability.utils");
const {
  notifyLeaveDecision,
  notifyAssetAssigned,
} = require("../utils/notify.utils");
const { revokeSession } = require("../utils/singleSignIn.utils");
const {
  getOrganisationStorageUsage,
  getOrganisationStorageFiles,
} = require("../utils/storageUsage.utils");

const EXCLUDE =
  "-password -__v -isverified -status -createdAt -updatedAt -isFirstLogin -passwordupdatedAt";
const PROFILE_EXCLUDE = EXCLUDE.replace(" -createdAt", "");

// Walks up a manager's reporting chain (manager -> manager -> ... -> admin)
// to find the admin they - and therefore their reports - ultimately sit
// under. A manager can report directly to an Admin, or to another
// Manager who eventually reports to an Admin. Capped at 10 hops as a
// safety net in case of a bad/circular reporting_manager reference.
async function resolveAdminInChain(startManager, organisation_id) {
  let current = startManager;
  for (let hops = 0; current && hops < 10; hops += 1) {
    if (!current.reporting_manager || !current.reporting_manager_model)
      return null;

    if (current.reporting_manager_model === "Admin") {
      return AdminModel.findOne({
        _id: current.reporting_manager,
        organisation_id,
      })
        .select(EXCLUDE)
        .lean();
    }

    // reporting_manager_model === "Manager": go up one more level
    current = await Managermodel.findOne({
      _id: current.reporting_manager,
      organisation_id,
    })
      .select("reporting_manager reporting_manager_model")
      .lean();
  }
  return null;
}

// ─── Role-based default permissions ───────────────────────────────────────────
// admin   : announcements + documents + tickets + recruitment  (all features)
// manager : announcements + documents + tickets + recruitment  (all features)
// employee: announcements + documents + tickets only           (NO recruitment)
const DEFAULT_PERMISSIONS = {
  admin: {
    announcements: {
      can_view_announcements: true,
      can_create_announcement: true,
      can_edit_announcement: true,
      can_delete_announcement: true,
    },
    documents: {
      can_upload_documents: true,
      can_view_all_documents: true,
    },
    tickets: {
      can_raise_ticket: true,
      can_view_all_tickets: true,
      can_resolve_ticket: true,
      can_rate_ticket: true,
    },
    recruitment: {
      can_view_hiring_requisitions: true,
      can_create_hiring_requisition: true,
      can_view_candidates: true,
      can_add_candidate: true,
    },
  },
  manager: {
    announcements: {
      can_view_announcements: true,
      can_create_announcement: true,
      can_edit_announcement: true,
      can_delete_announcement: true,
    },
    documents: {
      can_upload_documents: true,
      can_view_all_documents: true,
    },
    tickets: {
      can_raise_ticket: true,
      can_view_all_tickets: true,
      can_resolve_ticket: true,
      can_rate_ticket: true,
    },
    recruitment: {
      can_view_hiring_requisitions: true,
      can_create_hiring_requisition: true,
      can_view_candidates: true,
      can_add_candidate: true,
    },
  },
  employee: {
    announcements: {
      can_view_announcements: true,
      can_create_announcement: false,
      can_edit_announcement: false,
      can_delete_announcement: false,
    },
    documents: {
      can_upload_documents: true,
      can_view_all_documents: false,
    },
    tickets: {
      can_raise_ticket: true,
      can_view_all_tickets: false,
      can_resolve_ticket: false,
      can_rate_ticket: true,
    },
    // Employees have NO recruitment access
    recruitment: {
      can_view_hiring_requisitions: false,
      can_create_hiring_requisition: false,
      can_view_candidates: false,
      can_add_candidate: false,
    },
  },
};

const USER_MODEL_MAP = {
  admin: "Admin",
  senior_admin: "Admin",
  official: "Admin",
  super_admin: "Admin",
  manager: "Manager",
  senior_manager: "Manager",
  employee: "User",
};

const mergePermissions = (role, overrides) => {
  const permissionRole = [
    "admin",
    "senior_admin",
    "official",
    "super_admin",
  ].includes(role)
    ? "admin"
    : ["manager", "senior_manager"].includes(role)
      ? "manager"
      : "employee";

  const defaults = DEFAULT_PERMISSIONS[permissionRole];
  if (!overrides) return defaults;

  return {
    announcements: {
      can_view_announcements:
        overrides.announcements?.can_view_announcements ??
        defaults.announcements.can_view_announcements,
      can_create_announcement:
        overrides.announcements?.can_create_announcement ??
        defaults.announcements.can_create_announcement,
      can_edit_announcement:
        overrides.announcements?.can_edit_announcement ??
        defaults.announcements.can_edit_announcement,
      can_delete_announcement:
        overrides.announcements?.can_delete_announcement ??
        defaults.announcements.can_delete_announcement,
    },
    documents: {
      can_upload_documents:
        overrides.documents?.can_upload_documents ??
        defaults.documents.can_upload_documents,
      can_view_all_documents:
        overrides.documents?.can_view_all_documents ??
        defaults.documents.can_view_all_documents,
    },
    tickets: {
      can_raise_ticket:
        overrides.tickets?.can_raise_ticket ??
        defaults.tickets.can_raise_ticket,
      can_view_all_tickets:
        overrides.tickets?.can_view_all_tickets ??
        defaults.tickets.can_view_all_tickets,
      can_resolve_ticket:
        overrides.tickets?.can_resolve_ticket ??
        defaults.tickets.can_resolve_ticket,
      can_rate_ticket:
        overrides.tickets?.can_rate_ticket ?? defaults.tickets.can_rate_ticket,
    },
    recruitment: {
      can_view_hiring_requisitions:
        overrides.recruitment?.can_view_hiring_requisitions ??
        defaults.recruitment.can_view_hiring_requisitions,
      can_create_hiring_requisition:
        overrides.recruitment?.can_create_hiring_requisition ??
        defaults.recruitment.can_create_hiring_requisition,
      can_view_candidates:
        overrides.recruitment?.can_view_candidates ??
        defaults.recruitment.can_view_candidates,
      can_add_candidate:
        overrides.recruitment?.can_add_candidate ??
        defaults.recruitment.can_add_candidate,
    },
  };
};

const assignPermissions = async (
  user_id,
  role,
  organisation_id,
  granted_by,
  granted_by_model,
  overrides,
) => {
  const user_model = USER_MODEL_MAP[role] || "User";
  const perms = mergePermissions(role, overrides);

  await PermissionModel.findOneAndUpdate(
    { user_id, user_model, organisation_id },
    {
      $set: {
        user_id,
        user_model,
        organisation_id,
        granted_by,
        granted_by_model,
        ...perms,
      },
    },
    { upsert: true, new: true, runValidators: true },
  );
};

const registerSuperAdmin = async (req, res, next) => {
  try {
    const {
      f_name,
      l_name,
      email,
      password,
      organisation_name,
      phone,
      company_address,
      company_size,
      industry,
    } = req.body;

    if (!f_name || !l_name || !email || !password || !organisation_name) {
      return next(
        Object.assign(
          new Error(
            "f_name, l_name, email, password and organisation_name are required",
          ),
          { statusCode: 400 },
        ),
      );
    }

    await SuperAdminModel.checkDomainAvailable(email);

    const emailCheck = await isEmailTaken(email);
    if (emailCheck.taken)
      return next(
        Object.assign(new Error("An account with this email already exists"), {
          statusCode: 400,
        }),
      );

    const superAdmin = await SuperAdminModel.create({
      f_name,
      l_name,
      email,
      password,
      organisation_name,
      phone,
      company_address,
      company_size,
      industry,
    });

    const verifyToken = jwt.sign(
      { superadminid: superAdmin._id },
      process.env.JWT_SECRET,
      { expiresIn: "1h" },
    );
    const verifyLink = `${process.env.BASE_URL}talent/api/superadmin/verify/${verifyToken}`;

    sendEmail({
      to: email,
      subject: "✅ Verify Your Super Admin Account — Action Required",
      html: `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Verify Your Account</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f1ee;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0"
          style="background:#ffffff;border-radius:16px;overflow:hidden;
                 box-shadow:0 8px 32px rgba(115,0,66,0.10);max-width:100%;">
          <tr>
            <td style="background:linear-gradient(135deg,#730042 0%,#CD166E 100%);
                        padding:40px 40px 32px 40px;text-align:center;">
              <div style="display:inline-block;background:rgba(255,255,255,0.15);
                          border-radius:50%;padding:16px;margin-bottom:16px;">
                <span style="font-size:36px;">🛡️</span>
              </div>
              <h1 style="margin:0;color:#ffffff;font-size:26px;font-weight:700;
                          letter-spacing:-0.5px;">
                Welcome to the Platform
              </h1>
              <p style="margin:8px 0 0;color:rgba(255,255,255,0.85);font-size:14px;">
                Super Admin Account Verification
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:40px;">
              <h2 style="margin:0 0 8px;color:#730042;font-size:20px;">
                Hello, ${f_name} ${l_name} 👋
              </h2>
              <p style="margin:0 0 24px;color:#555;font-size:15px;line-height:1.7;">
                Your Super Admin account for
                <strong style="color:#730042;">${organisation_name}</strong>
                has been successfully created. You're just one step away from
                accessing the full platform.
              </p>
              <table width="100%" cellpadding="0" cellspacing="0"
                style="background:#fdf6fa;border-radius:10px;padding:0;margin-bottom:28px;
                       border:1px solid #f0dcea;">
                <tr>
                  <td style="padding:20px 24px;">
                    <table width="100%" cellpadding="6" cellspacing="0">
                      <tr>
                        <td style="color:#888;font-size:13px;width:140px;">📧 Email</td>
                        <td style="color:#333;font-size:13px;font-weight:600;">${email}</td>
                      </tr>
                      <tr>
                        <td style="color:#888;font-size:13px;">🏢 Organisation</td>
                        <td style="color:#333;font-size:13px;font-weight:600;">${organisation_name}</td>
                      </tr>
                      <tr>
                        <td style="color:#888;font-size:13px;">🎯 Plan</td>
                        <td style="color:#333;font-size:13px;font-weight:600;">
                          <span style="background:#730042;color:white;padding:2px 10px;
                                       border-radius:20px;font-size:11px;">
                            30-Day Free Trial
                          </span>
                        </td>
                      </tr>
                      <tr>
                        <td style="color:#888;font-size:13px;">👤 Role</td>
                        <td style="color:#333;font-size:13px;font-weight:600;">Super Admin</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 16px;color:#444;font-size:15px;line-height:1.6;">
                Click the button below to verify your email and activate your account:
              </p>
              <div style="text-align:center;margin:28px 0;">
                <a href="${verifyLink}"
                  style="background:linear-gradient(135deg,#730042,#CD166E);
                         color:#ffffff;padding:16px 40px;text-decoration:none;
                         border-radius:10px;font-weight:700;font-size:16px;
                         display:inline-block;letter-spacing:0.3px;
                         box-shadow:0 4px 16px rgba(205,22,110,0.35);">
                  ✅ Verify My Account
                </a>
              </div>
              <div style="background:#f9f9f9;border-left:4px solid #CD166E;
                          border-radius:4px;padding:14px 18px;margin-bottom:24px;">
                <p style="margin:0 0 6px;font-size:13px;color:#666;">
                  Button not working? Copy and paste this link into your browser:
                </p>
                <a href="${verifyLink}"
                  style="font-size:12px;color:#CD166E;word-break:break-all;
                         text-decoration:none;">
                  ${verifyLink}
                </a>
              </div>
              <table width="100%" cellpadding="0" cellspacing="0"
                style="background:#fff8e1;border-radius:8px;border:1px solid #ffe082;
                       margin-bottom:8px;">
                <tr>
                  <td style="padding:14px 18px;">
                    <p style="margin:0;font-size:13px;color:#795548;">
                      ⏱️ <strong>This link expires in 1 hour.</strong>
                      If it expires, please register again or contact support.
                    </p>
                  </td>
                </tr>
              </table>
              <p style="margin:20px 0 0;font-size:13px;color:#999;">
                If you did not create this account, you can safely ignore this email.
                No action is required.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#f4f1ee;padding:24px 40px;text-align:center;
                        border-top:1px solid #eedde8;">
              <p style="margin:0 0 6px;font-size:13px;color:#730042;font-weight:600;">
                TechTorch HRMS Platform
              </p>
              <p style="margin:0;font-size:12px;color:#aaa;">
                © 2026 TechTorch Solutions Private Limited. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
      `,
    });

    res.status(201).json({
      success: true,
      message: "Account created successfully. Please verify your email.",
    });
  } catch (err) {
    next(Object.assign(err, { statusCode: err.statusCode || 400 }));
  }
};

const verifySuperAdmin = async (req, res, next) => {
  const { token } = req.params;
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return next(
      Object.assign(new Error("Invalid or expired verification link"), {
        statusCode: 400,
      }),
    );
  }
  const superAdmin = await SuperAdminModel.findById(decoded.superadminid);
  if (!superAdmin)
    return next(
      Object.assign(new Error("Account not found"), { statusCode: 404 }),
    );
  if (superAdmin.isVerified)
    return res
      .status(200)
      .json({ message: "Email already verified. Please login." });
  superAdmin.isVerified = true;
  await superAdmin.save();
  res.status(200).json({
    success: true,
    message: "Email verified successfully. You can now login.",
  });
};

const loginSuperAdmin = async (req, res, next) => {
  try {
    const { identifier, password } = req.body;

    if (!identifier || !password)
      return next(
        Object.assign(new Error("Email and password are required"), {
          statusCode: 400,
        }),
      );

    const superAdmin = await SuperAdminModel.findOne({
      email: identifier.toLowerCase().trim(),
    });

    if (!superAdmin)
      return next(
        Object.assign(new Error("No account found with this email"), {
          statusCode: 404,
        }),
      );

    if (!superAdmin.isVerified)
      return next(
        Object.assign(new Error("Please verify your email before logging in"), {
          statusCode: 403,
        }),
      );

    if (superAdmin.status === "suspended")
      return next(
        Object.assign(
          new Error("Your account has been suspended. Contact support."),
          { statusCode: 403 },
        ),
      );

    const isMatch = await superAdmin.isValidPassword(password);
    if (!isMatch)
      return next(
        Object.assign(new Error("Invalid credentials"), { statusCode: 401 }),
      );

    await assertOrgAccess(superAdmin, "superadmin");

    const isProduction = process.env.NODE_ENV === "production";
    const cookieOpts = {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "none" : "lax",
      path: "/",
    };

    if (superAdmin.isFirstLogin) {
      const firstLoginToken = jwt.sign(
        {
          superadminid: superAdmin._id,
          email: superAdmin.email,
          purpose: "first_login",
        },
        process.env.JWT_SECRET,
        { expiresIn: "15m" },
      );

      res.cookie("superResetToken", firstLoginToken, {
        ...cookieOpts,
        maxAge: 15 * 60 * 1000,
      });

      sendEmail({
        to: superAdmin.email,
        subject: "Set Your Password",
        html: `
          <div style="font-family:Arial,sans-serif;padding:20px">
            <h2>Hello ${superAdmin.f_name},</h2>
            <p>This is your first login. Please set your password using the link below.</p>
            <a href="${process.env.BASE_URL}talent/api/superadmin/reset-password"
               style="display:inline-block;padding:12px 24px;background:#730042;color:#fff;border-radius:6px;text-decoration:none;">
              Set Password
            </a>
            <p>This link expires in 15 minutes.</p>
          </div>
        `,
      }).catch((err) =>
        console.error("First login email failed:", err.message),
      );

      return next(
        Object.assign(
          new Error("First login detected. Check your email to set password."),
          { statusCode: 403 },
        ),
      );
    }

    const token = jwt.sign(
      {
        superadminid: superAdmin._id,
        role: superAdmin.role,
        email: superAdmin.email,
        company_domain: superAdmin.company_domain,
      },
      process.env.JWT_SECRET,
      { expiresIn: "15d" },
    );

    res.cookie("token", token, {
      ...cookieOpts,
      maxAge: 15 * 24 * 60 * 60 * 1000,
    });

    superAdmin.last_login = new Date();
    superAdmin.status = "active";
    await superAdmin.save();

    res.status(200).json({
      success: true,
      message: "Login successful",
      superAdmin: {
        id: superAdmin._id,
        f_name: superAdmin.f_name,
        l_name: superAdmin.l_name,
        email: superAdmin.email,
        organisation_name: superAdmin.organisation_name,
        company_domain: superAdmin.company_domain,
        role: superAdmin.role,
        is_trial_active: superAdmin.isTrialValid(),
        trial_expires_at: superAdmin.trial_expires_at,
        has_talent_license: !!findActiveTalentLicense(superAdmin),
      },
    });
  } catch (err) {
    next(Object.assign(err, { statusCode: err.statusCode || 500 }));
  }
};

const getMe = async (req, res, next) => {
  try {
    const superAdmin = req.superAdmin;

    res.status(200).json({
      success: true,
      superAdmin: {
        profile_image: superAdmin.profile_image,
        _id: superAdmin._id,
        f_name: superAdmin.f_name,
        l_name: superAdmin.l_name,
        email: superAdmin.email,
        empid: superAdmin.empid,
        designation: superAdmin.designation,
        date_of_joining: superAdmin.date_of_joining,
        department: superAdmin.department,
        phone: superAdmin.phone,
        profile_image: superAdmin.profile_image,
        organisation_name: superAdmin.organisation_name,
        company_address: superAdmin.company_address,
        company_size: superAdmin.company_size,
        industry: superAdmin.industry,
        bank_name: superAdmin.bank_name,
        account_holder_name: superAdmin.account_holder_name,
        account_number: superAdmin.account_number,
        ifsc_code: superAdmin.ifsc_code,
        plan: superAdmin.plan,
        role: superAdmin.role,
        status: superAdmin.status,
        isVerified: superAdmin.isVerified,
        isFirstLogin: superAdmin.isFirstLogin,
        last_login: superAdmin.last_login,
        company_domain: superAdmin.company_domain,
        plan_started_at: superAdmin.plan_started_at,
        plan_expires_at: superAdmin.plan_expires_at,
        trial_started_at: superAdmin.trial_started_at,
        trial_expires_at: superAdmin.trial_expires_at,
        is_trial_active: superAdmin.is_trial_active,
        licenses: superAdmin.licenses,
        purchased_products: superAdmin.purchased_products,
        createdAt: superAdmin.createdAt,
        updatedAt: superAdmin.updatedAt,
        __v: superAdmin.__v,
      },
    });
  } catch (error) {
    next(error);
  }
};

const logoutSuperAdmin = async (req, res, next) => {
  // `status` = account state, checked on every request by the auth
  // middleware (and gates every admin/manager/employee under this org).
  // Do not set it to "inactive" here — see adminlogout note.

  // Single Sign-In: release this device's session slot (no-op if the
  // feature was never active for this login, i.e. no `sid` on the token).
  await revokeSession(req.tokenPayload?.sid);

  const isProduction = process.env.NODE_ENV === "production";
  res.clearCookie("token", {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
  });
  res.status(200).json({ success: true, message: "Logged out successfully" });
};

const updateSuperAdmin = async (req, res, next) => {
  const superAdmin = req.superAdmin;
  [
    "f_name",
    "l_name",
    "empid",
    "designation",
    "department",
    "phone",
    "profile_image",
    "company_address",
    "company_size",
    "industry",
    "organisation_name",
    "bank_name",
    "account_holder_name",
    "account_number",
    "ifsc_code",
  ].forEach((field) => {
    if (req.body[field] !== undefined) superAdmin[field] = req.body[field];
  });
  if (req.body.date_of_joining !== undefined) {
    if (req.body.date_of_joining === null || req.body.date_of_joining === "") {
      superAdmin.date_of_joining = null;
    } else {
      const parsedDate = new Date(req.body.date_of_joining);
      if (Number.isNaN(parsedDate.getTime())) {
        return res
          .status(400)
          .json({ success: false, message: "Invalid date of joining" });
      }
      superAdmin.date_of_joining = parsedDate;
    }
  }
  await superAdmin.save();
  invalidateUserCache(superAdmin._id);
  res.status(200).json({
    success: true,
    message: "Profile updated successfully",
    superAdmin: {
      id: superAdmin._id,
      f_name: superAdmin.f_name,
      l_name: superAdmin.l_name,
      email: superAdmin.email,
      empid: superAdmin.empid,
      designation: superAdmin.designation,
      date_of_joining: superAdmin.date_of_joining,
      department: superAdmin.department,
      phone: superAdmin.phone,
      profile_image: superAdmin.profile_image,
      organisation_name: superAdmin.organisation_name,
      company_address: superAdmin.company_address,
      company_size: superAdmin.company_size,
      industry: superAdmin.industry,
      bank_name: superAdmin.bank_name,
      account_holder_name: superAdmin.account_holder_name,
      account_number: superAdmin.account_number,
      ifsc_code: superAdmin.ifsc_code,
    },
  });
};

const changePassword = async (req, res, next) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword)
    return next(
      Object.assign(
        new Error("Current password and new password are required"),
        { statusCode: 400 },
      ),
    );
  const superAdmin = await SuperAdminModel.findById(req.superAdmin._id);
  const isValid = await superAdmin.isValidPassword(currentPassword);
  if (!isValid)
    return next(
      Object.assign(new Error("Current password is incorrect"), {
        statusCode: 400,
      }),
    );
  if (currentPassword === newPassword)
    return next(
      Object.assign(
        new Error("New password must be different from current password"),
        { statusCode: 400 },
      ),
    );
  superAdmin.password = newPassword;
  await superAdmin.save();
  res
    .status(200)
    .json({ success: true, message: "Password updated successfully" });
};

// ---------------------------------------------------------------------
// Kiosk password — a separate, org-level credential used only by
// face-attendance tablets to sign in as the organisation. Deliberately
// decoupled from the superadmin's own login password: this is what gets
// typed into a shared device sitting at reception, so it should never be
// the same secret that unlocks the full superadmin account.
// ---------------------------------------------------------------------
const setKioskPassword = async (req, res, next) => {
  const { currentPassword, kioskPassword } = req.body;
  if (!currentPassword || !kioskPassword)
    return next(
      Object.assign(
        new Error(
          "Your account password and a new kiosk password are required",
        ),
        { statusCode: 400 },
      ),
    );
  if (kioskPassword.length < 6)
    return next(
      Object.assign(new Error("Kiosk password must be at least 6 characters"), {
        statusCode: 400,
      }),
    );

  const superAdmin = await SuperAdminModel.findById(req.superAdmin._id);
  const isValid = await superAdmin.isValidPassword(currentPassword);
  if (!isValid)
    return next(
      Object.assign(new Error("Your account password is incorrect"), {
        statusCode: 400,
      }),
    );

  superAdmin.kiosk_password = kioskPassword;
  await superAdmin.save();
  res.status(200).json({
    success: true,
    message:
      "Kiosk password saved. Use your Organisation ID and this password to sign in kiosk devices.",
  });
};

const getKioskPasswordStatus = async (req, res, next) => {
  const superAdmin = await SuperAdminModel.findById(req.superAdmin._id).select(
    "organisation_id organisation_name kiosk_password",
  );
  res.status(200).json({
    success: true,
    organisation_id: superAdmin.organisation_id,
    organisation_name: superAdmin.organisation_name,
    kiosk_password_set: !!superAdmin.kiosk_password,
  });
};

const forgotPassword = async (req, res, next) => {
  const { email } = req.body;
  if (!email)
    return next(
      Object.assign(new Error("Email is required"), { statusCode: 400 }),
    );
  const superAdmin = await SuperAdminModel.findOne({
    email: email.toLowerCase().trim(),
  })
    .select("_id f_name")
    .lean();
  if (!superAdmin)
    return next(
      Object.assign(new Error("No account found with this email"), {
        statusCode: 404,
      }),
    );
  const otp = generateOTP();
  await OtpModel.findOneAndUpdate(
    { email },
    { otp: String(otp), expiresAt: new Date(Date.now() + 5 * 60 * 1000) },
    { upsert: true, new: true },
  );
  sendEmail({
    to: email,
    subject: "Password Reset OTP",
    html: `<!DOCTYPE html><html><head><meta charset="UTF-8"/></head><body style="margin:0;padding:0;background:#F9F8F2;font-family:'Segoe UI',sans-serif;"><table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 0;"><tr><td align="center"><table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,0.08);"><tr><td style="background:linear-gradient(135deg,#730042,#CD166E);padding:30px;text-align:center;color:white;"><h1 style="margin:0;">Password Reset</h1></td></tr><tr><td style="padding:40px;color:#333;"><h2 style="color:#730042;">Hello ${superAdmin.f_name},</h2><p>Your password reset OTP is:</p><div style="text-align:center;margin:30px 0;"><span style="font-size:40px;font-weight:700;letter-spacing:10px;color:#730042;">${otp}</span></div><p style="font-size:14px;color:#666;text-align:center;">Expires in <strong>5 minutes</strong>.</p></td></tr><tr><td style="background:#F9F8F2;padding:20px;text-align:center;font-size:12px;color:#888;">© 2026 HRMS Platform</td></tr></table></td></tr></table></body></html>`,
  });
  res.status(200).json({ success: true, message: "OTP sent to your email" });
};

const verifyOtp = async (req, res, next) => {
  const { email, otp } = req.body;
  if (!email || !otp)
    return next(
      Object.assign(new Error("Email and OTP are required"), {
        statusCode: 400,
      }),
    );

  const otpRecord = await OtpModel.findOne({ email });
  if (!otpRecord)
    return next(
      Object.assign(new Error("OTP not found. Please request a new one"), {
        statusCode: 404,
      }),
    );
  if (otpRecord.isExpired()) {
    await OtpModel.deleteOne({ email });
    return next(
      Object.assign(new Error("OTP has expired. Please request a new one"), {
        statusCode: 400,
      }),
    );
  }
  if (!otpRecord.compareOtp(String(otp)))
    return next(Object.assign(new Error("Invalid OTP"), { statusCode: 400 }));

  const superAdmin = await SuperAdminModel.findOne({ email })
    .select("_id f_name email role")
    .lean();
  if (!superAdmin)
    return next(
      Object.assign(new Error("Account not found"), { statusCode: 404 }),
    );

  await OtpModel.deleteOne({ email });

  const isProduction = process.env.NODE_ENV === "production";
  const cookieOpts = {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
  };

  const token = jwt.sign(
    {
      superadminid: superAdmin._id,
      role: superAdmin.role,
      email: superAdmin.email,
    },
    process.env.JWT_SECRET,
    { expiresIn: "15d" },
  );

  const resetToken = jwt.sign(
    {
      superadminid: superAdmin._id,
      email: superAdmin.email,
      purpose: "password_reset",
    },
    process.env.JWT_SECRET,
    { expiresIn: "15m" },
  );

  res.cookie("token", token, {
    ...cookieOpts,
    maxAge: 15 * 24 * 60 * 60 * 1000,
  });
  res.cookie("superResetToken", resetToken, {
    ...cookieOpts,
    maxAge: 15 * 60 * 1000,
  });

  SuperAdminModel.findByIdAndUpdate(superAdmin._id, {
    status: "active",
    last_login: new Date(),
  }).exec();

  sendEmail({
    to: email,
    subject: "Optional Password Reset",
    html: `
      <div style="font-family:Arial,sans-serif;padding:20px">
        <h2>Hello ${superAdmin.f_name},</h2>
        <p>Your OTP login was successful.</p>
        <p>If you want to reset your password, click the button below. This link expires in <strong>15 minutes</strong>.</p>
        <a href="${process.env.BASE_URL}talent/api/superadmin/reset-password"
           style="display:inline-block;padding:12px 24px;background:#730042;color:#fff;border-radius:6px;text-decoration:none;">
          Reset Password
        </a>
        <p style="color:#999;font-size:12px;">If you didn't request this, ignore this email.</p>
      </div>
    `,
  }).catch((err) => console.error("Reset email failed:", err.message));

  res.status(200).json({
    success: true,
    message: "OTP verified successfully",
    role: superAdmin.role,
    passwordResetOptional: true,
  });
};

const resetPassword = async (req, res, next) => {
  const { newPassword, confirmPassword } = req.body;

  if (!newPassword || !confirmPassword)
    return next(
      Object.assign(new Error("Both password fields are required"), {
        statusCode: 400,
      }),
    );

  if (newPassword !== confirmPassword)
    return next(
      Object.assign(new Error("Passwords do not match"), { statusCode: 400 }),
    );

  if (newPassword.length < 8)
    return next(
      Object.assign(new Error("Password must be at least 8 characters"), {
        statusCode: 400,
      }),
    );

  const resetToken = req.cookies?.superResetToken;
  if (!resetToken)
    return next(
      Object.assign(
        new Error("Reset session expired. Please verify OTP again."),
        { statusCode: 401 },
      ),
    );

  let decoded;
  try {
    decoded = jwt.verify(resetToken, process.env.JWT_SECRET);
  } catch (err) {
    return next(
      Object.assign(new Error("Invalid or expired reset token"), {
        statusCode: 401,
      }),
    );
  }

  if (decoded.purpose !== "password_reset" && decoded.purpose !== "first_login")
    return next(
      Object.assign(new Error("Invalid reset token"), { statusCode: 401 }),
    );

  const superAdmin = await SuperAdminModel.findById(decoded.superadminid);
  if (!superAdmin)
    return next(
      Object.assign(new Error("Account not found"), { statusCode: 404 }),
    );

  superAdmin.password = newPassword;
  if (decoded.purpose === "first_login") superAdmin.isFirstLogin = false;
  await superAdmin.save();

  const isProduction = process.env.NODE_ENV === "production";
  res.clearCookie("superResetToken", {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
  });

  res
    .status(200)
    .json({ success: true, message: "Password updated successfully" });
};

const createAdmin = async (req, res, next) => {
  try {
    if (!req.superAdmin)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );

    const {
      empid,
      f_name,
      l_name,
      work_email,
      password,
      gender,
      designation,
      department,
      office_location,
      personal_contact,
      e_contact,
      role,
      marital_status,
      is_fresher,
      total_experience,
      previous_company,
      previous_designation,
      aadhaar_number,
      pan_number,
      address,
      city,
      state,
      pincode,
      reporting_manager,
      reporting_manager_model,
      bank_name,
      account_holder_name,
      account_number,
      ifsc_code,
      country,
      permissions,
    } = req.body;

    if (
      !empid ||
      !f_name ||
      !l_name ||
      !work_email ||
      !password ||
      !gender ||
      !designation ||
      !department ||
      !office_location ||
      !personal_contact ||
      !e_contact
    )
      return next(
        Object.assign(
          new Error(
            "empid, f_name, l_name, work_email, password, gender, designation, department, office_location, personal_contact and e_contact are required",
          ),
          { statusCode: 400 },
        ),
      );

    const email = work_email.toLowerCase().trim();
    const organisation_id = req.superAdmin._id;

    const emailCheck = await isEmailTaken(email);
    if (emailCheck.taken)
      return next(
        Object.assign(new Error("An account with this email already exists"), {
          statusCode: 400,
        }),
      );

    const empidTaken = await isEmpidTaken(empid, organisation_id);
    if (empidTaken)
      return next(
        Object.assign(new Error("This Employee ID is already in use"), {
          statusCode: 400,
        }),
      );

    const licenseCheck = await canOnboardUser(organisation_id);
    if (!licenseCheck.allowed)
      return next(
        Object.assign(new Error(licenseCheck.message), { statusCode: 403 }),
      );

    const uid = await generateUID(department, organisation_id);

    let resolvedReportingManager = reporting_manager || undefined;
    let resolvedReportingManagerModel = reporting_manager_model || undefined;

    if (resolvedReportingManager && !resolvedReportingManagerModel) {
      resolvedReportingManagerModel =
        resolvedReportingManager.toString() === organisation_id.toString()
          ? "SuperAdmin"
          : undefined;
    }

    if (!resolvedReportingManager || !resolvedReportingManagerModel) {
      // Default to the SuperAdmin as the reporting manager when none is provided
      resolvedReportingManager = organisation_id;
      resolvedReportingManagerModel = "SuperAdmin";
    }

    if (resolvedReportingManagerModel === "Admin") {
      const reportingAdmin = await AdminModel.findOne({
        _id: resolvedReportingManager,
        organisation_id,
        working_status: "working",
      })
        .select("_id")
        .lean();
      if (!reportingAdmin)
        return next(
          Object.assign(
            new Error("Reporting admin was not found in this organisation"),
            { statusCode: 400 },
          ),
        );
    } else if (resolvedReportingManagerModel === "SuperAdmin") {
      if (String(resolvedReportingManager) !== String(organisation_id))
        return next(
          Object.assign(new Error("Invalid Super Admin reporting manager"), {
            statusCode: 400,
          }),
        );
    } else if (resolvedReportingManagerModel === "Manager") {
      const reportingManager = await Managermodel.findOne({
        _id: resolvedReportingManager,
        organisation_id,
        working_status: "working",
      })
        .select("_id")
        .lean();
      if (!reportingManager)
        return next(
          Object.assign(
            new Error("Reporting manager was not found in this organisation"),
            { statusCode: 400 },
          ),
        );
    } else {
      return next(
        Object.assign(new Error("Choose a valid reporting manager"), {
          statusCode: 400,
        }),
      );
    }

    const admin = await AdminModel.create({
      organisation_id,
      empid,
      uid,
      f_name,
      l_name,
      work_email: email,
      password,
      gender,
      designation,
      department,
      office_location,
      personal_contact,
      e_contact,
      role: role || "admin",
      marital_status: marital_status || "single",
      is_fresher: is_fresher !== undefined ? is_fresher : true,
      total_experience: total_experience || 0,
      previous_company: previous_company || undefined,
      previous_designation: previous_designation || undefined,
      aadhaar_number: aadhaar_number || undefined,
      pan_number: pan_number || undefined,
      address: address || undefined,
      city: city || undefined,
      state: state || undefined,
      country: country || undefined,
      pincode: pincode || undefined,
      reporting_manager: resolvedReportingManager,
      reporting_manager_model: resolvedReportingManagerModel,
      bank_name: bank_name || undefined,
      account_holder_name: account_holder_name || undefined,
      account_number: account_number || undefined,
      ifsc_code: ifsc_code || undefined,
      created_by: req.superAdmin._id,
    });

    await incrementActiveUserCount(organisation_id);

    await assignDefaultLeave({ ...admin.toObject(), role: "admin" }, true);

    // Once an Admin exists under this organisation, the leave policy is
    // locked for good — whether or not the SuperAdmin ever customized it.
    // If no policy document exists yet, this also creates one at the
    // defaults so getLeavePolicy always has something to return.
    await LeavePolicy.findOneAndUpdate(
      { organisation_id },
      { $set: { locked: true } },
      { upsert: true },
    );

    const verifyToken = jwt.sign(
      { adminid: admin._id },
      process.env.JWT_SECRET,
      { expiresIn: "15d" },
    );
    const verifyLink = `${process.env.BASE_URL}/talent/api/admin/verify/${verifyToken}`;

    await sendEmail({
      to: email,
      subject: "Activate Your Admin Account",
      html: `
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>Admin Account Activation</title>
</head>
<body style="margin:0;padding:0;background:#F4F6F9;font-family:Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" style="padding:40px 0;">
<tr>
<td align="center">
<table width="650" cellpadding="0" cellspacing="0" border="0"
style="background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,0.08);">
<tr>
<td style="background:linear-gradient(135deg,#730042,#CD166E);padding:35px;text-align:center;color:#ffffff;">
<h1 style="margin:0;font-size:28px;">Welcome to HRMS Platform</h1>
<p style="margin-top:10px;font-size:15px;opacity:0.9;">Your admin account has been successfully created</p>
</td>
</tr>
<tr>
<td style="padding:40px;color:#333333;">
<h2 style="margin-top:0;color:#730042;">Hello ${f_name} ${l_name},</h2>
<p style="font-size:15px;line-height:1.8;color:#555;">
Your admin account is now ready. Please verify your email address to activate your account and access the HRMS dashboard.
</p>
<table width="100%" cellpadding="0" cellspacing="0"
style="margin:30px 0;background:#F9F8F2;border-radius:10px;padding:20px;">
<tr><td style="padding:8px 0;"><strong>Employee ID:</strong> ${empid}</td></tr>
<tr><td style="padding:8px 0;"><strong>UID:</strong> ${uid}</td></tr>
<tr><td style="padding:8px 0;"><strong>Role:</strong> ${role || "Admin"}</td></tr>
<tr><td style="padding:8px 0;"><strong>Designation:</strong> ${designation}</td></tr>
<tr><td style="padding:8px 0;"><strong>Department:</strong> ${department}</td></tr>
<tr><td style="padding:8px 0;"><strong>Office Location:</strong> ${office_location}</td></tr>
<tr><td style="padding:8px 0;"><strong>Email:</strong> ${email}</td></tr>
<tr><td style="padding:8px 0;"><strong>Temporary Password:</strong> ${password}</td></tr>
<tr><td style="padding:8px 0;"><strong>Default Leave Balance:</strong> Assigned Successfully</td></tr>
</table>
<div style="text-align:center;margin:40px 0;">
<a href="${verifyLink}"
style="background:#CD166E;color:#ffffff;padding:15px 35px;text-decoration:none;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">
Verify &amp; Activate Account
</a>
</div>
<p style="font-size:14px;color:#666;line-height:1.7;">This verification link will expire in <strong>7 days</strong>.</p>
<p style="font-size:14px;color:#666;line-height:1.7;">For security, please log in and change this password immediately after verifying your account.</p>
<p style="font-size:14px;color:#666;line-height:1.7;">If the button above does not work, copy and paste the following link into your browser:</p>
<p style="word-break:break-all;font-size:13px;color:#CD166E;background:#F9F8F2;padding:12px;border-radius:6px;">${verifyLink}</p>
</td>
</tr>
<tr>
<td style="background:#F4F6F9;padding:25px;text-align:center;font-size:12px;color:#888888;">
© 2026 HRMS Platform. All rights reserved.
</td>
</tr>
</table>
</td>
</tr>
</table>
</body>
</html>`,
    });

    await assignPermissions(
      admin._id,
      admin.role || "admin",
      organisation_id,
      req.superAdmin._id,
      "SuperAdmin",
      permissions,
    );

    res.status(201).json({
      success: true,
      message: "Admin created successfully. Verification email sent.",
      admin: {
        id: admin._id,
        empid: admin.empid,
        uid: admin.uid,
        f_name: admin.f_name,
        l_name: admin.l_name,
        work_email: admin.work_email,
        designation: admin.designation,
        department: admin.department,
        office_location: admin.office_location,
        role: admin.role,
        status: admin.status,
      },
    });
  } catch (error) {
    next(error);
  }
};

const addmanager = async (req, res, next) => {
  try {
    if (!req.superAdmin)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );

    const {
      f_name,
      l_name,
      work_email,
      gender,
      marital_status,
      password,
      personal_contact,
      e_contact,
      role,
      office_location,
      designation,
      department,
      permissions,
    } = req.body;

    if (
      !f_name ||
      !work_email ||
      !password ||
      !department ||
      !gender ||
      !office_location ||
      !designation ||
      !personal_contact ||
      !e_contact
    )
      return next(
        Object.assign(new Error("Required fields missing"), {
          statusCode: 400,
        }),
      );

    const organisation_id = req.superAdmin._id;

    const emailCheck = await isEmailTaken(work_email);
    if (emailCheck.taken)
      return next(
        Object.assign(new Error("An account with this email already exists"), {
          statusCode: 400,
        }),
      );

    const licenseCheck = await canOnboardUser(organisation_id);
    if (!licenseCheck.allowed)
      return next(
        Object.assign(new Error(licenseCheck.message), { statusCode: 403 }),
      );

    const uid = await generateUID(department, organisation_id);

    const newmanager = await Managermodel.create({
      organisation_id,
      uid,
      department,
      f_name,
      l_name,
      work_email: work_email.toLowerCase().trim(),
      gender,
      marital_status,
      password,
      personal_contact,
      e_contact,
      role,
      office_location,
      designation,
      date_of_joining: new Date(),
    });

    await incrementActiveUserCount(organisation_id);

    const token = jwt.sign(
      { managerid: newmanager._id },
      process.env.JWT_SECRET,
      { expiresIn: "7d" },
    );
    const verifyLink = `${process.env.BASE_URL}talent/api/manager/verify/${token}`;

    await Promise.all([
      assignDefaultLeave(newmanager, false),
      assignPermissions(
        newmanager._id,
        newmanager.role || "manager",
        organisation_id,
        req.superAdmin._id,
        "SuperAdmin",
        permissions,
      ),
      sendEmail({
        to: work_email,
        subject: "Activate Your Manager Account",
        html: `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#F9F8F2;font-family:Segoe UI,sans-serif;"><table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 0;"><tr><td align="center"><table width="600" style="background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,0.08);"><tr><td style="background:linear-gradient(135deg,#730042,#CD166E);padding:30px;text-align:center;color:white;"><h1 style="margin:0;">Manager Onboarding</h1></td></tr><tr><td style="padding:40px;color:#333;"><h2 style="color:#730042;">Hi ${f_name},</h2><p>Your <strong>Manager Account</strong> has been successfully created.</p><div style="background:#F9F8F2;padding:15px;border-radius:8px;margin:20px 0;"><p style="margin:0;"><strong>Role:</strong> ${designation}</p><p style="margin:5px 0;"><strong>Department:</strong> ${department}</p><p style="margin:0;"><strong>Location:</strong> ${office_location}</p></div><div style="text-align:center;margin:30px 0;"><a href="${verifyLink}" style="background:#CD166E;color:white;padding:14px 30px;text-decoration:none;border-radius:8px;font-weight:600;display:inline-block;">Verify & Activate</a></div><p style="font-size:13px;color:#777;">Or copy: <span style="color:#CD166E;">${verifyLink}</span></p><p style="font-size:13px;color:#777;">Link expires in 7 days.</p></td></tr><tr><td style="background:#F9F8F2;padding:20px;text-align:center;font-size:12px;color:#888;">© 2026 Your Company</td></tr></table></td></tr></table></body></html>`,
      }),
    ]);

    res.status(201).json({
      success: true,
      message: "Manager added successfully. Verification email sent.",
      manager: {
        id: newmanager._id,
        uid: newmanager.uid,
        f_name: newmanager.f_name,
        l_name: newmanager.l_name,
        work_email: newmanager.work_email,
        department: newmanager.department,
        designation: newmanager.designation,
        role: newmanager.role,
      },
    });
  } catch (error) {
    next(error);
  }
};

const updateAdmin = async (req, res, next) => {
  const { id } = req.params;
  const organisation_id = req.superAdmin._id;

  const admin = await AdminModel.findOne({ _id: id, organisation_id });
  if (!admin)
    return next(
      Object.assign(new Error("Admin not found"), { statusCode: 404 }),
    );
  [
    "f_name",
    "l_name",
    "phone",
    "gender",
    "designation",
    "profile_image",
    "department",
    "office_location",
  ].forEach((field) => {
    if (req.body[field] !== undefined) admin[field] = req.body[field];
  });
  if (
    req.body.reporting_manager !== undefined ||
    req.body.reporting_manager_model !== undefined
  ) {
    const managerId = req.body.reporting_manager;
    const managerModel = req.body.reporting_manager_model;
    if (managerModel === "Admin") {
      if (String(managerId) === String(id))
        return next(
          Object.assign(new Error("An admin cannot report to themselves"), {
            statusCode: 400,
          }),
        );
      const allAdmins = await AdminModel.find({ organisation_id })
        .select("_id reporting_manager reporting_manager_model")
        .lean();
      const descendantIds = new Set();
      let frontier = [String(id)];
      while (frontier.length) {
        const next = allAdmins
          .filter(
            (candidate) =>
              candidate.reporting_manager_model === "Admin" &&
              frontier.includes(String(candidate.reporting_manager)),
          )
          .map((candidate) => String(candidate._id))
          .filter(
            (candidateId) =>
              candidateId !== String(id) && !descendantIds.has(candidateId),
          );
        next.forEach((candidateId) => descendantIds.add(candidateId));
        frontier = next;
      }
      if (descendantIds.has(String(managerId)))
        return next(
          Object.assign(
            new Error(
              "An admin cannot report to one of their own reporting admins",
            ),
            { statusCode: 400 },
          ),
        );
      const reportingAdmin = await AdminModel.findOne({
        _id: managerId,
        organisation_id,
        working_status: "working",
      })
        .select("_id")
        .lean();
      if (!reportingAdmin)
        return next(
          Object.assign(
            new Error("Reporting admin was not found in this organisation"),
            { statusCode: 400 },
          ),
        );
      admin.reporting_manager = reportingAdmin._id;
      admin.reporting_manager_model = "Admin";
    } else if (managerModel === "Manager") {
      const reportingManager = await Managermodel.findOne({
        _id: managerId,
        organisation_id,
        working_status: "working",
      })
        .select("_id")
        .lean();
      if (!reportingManager)
        return next(
          Object.assign(
            new Error("Reporting manager was not found in this organisation"),
            { statusCode: 400 },
          ),
        );
      admin.reporting_manager = reportingManager._id;
      admin.reporting_manager_model = "Manager";
    } else if (
      managerModel === "SuperAdmin" &&
      String(managerId) === String(organisation_id)
    ) {
      admin.reporting_manager = organisation_id;
      admin.reporting_manager_model = "SuperAdmin";
    } else {
      return next(
        Object.assign(new Error("Choose a valid reporting manager"), {
          statusCode: 400,
        }),
      );
    }
  }
  await admin.save();
  res.status(200).json({
    success: true,
    message: "Admin updated successfully",
    admin: {
      id: admin._id,
      f_name: admin.f_name,
      l_name: admin.l_name,
      work_email: admin.work_email,
      phone: admin.phone,
      gender: admin.gender,
      designation: admin.designation,
      department: admin.department,
      office_location: admin.office_location,
      status: admin.status,
    },
  });
};

const deleteAdmin = async (req, res, next) => {
  const { id } = req.params;
  const organisation_id = req.superAdmin._id;

  const admin = await AdminModel.findOne({ _id: id, organisation_id });
  if (!admin)
    return next(
      Object.assign(new Error("Admin not found"), { statusCode: 404 }),
    );

  const wasWorking = admin.working_status === "working";

  await AdminModel.findByIdAndDelete(id);

  if (wasWorking) {
    await decrementActiveUserCount(organisation_id);
  }

  res
    .status(200)
    .json({ success: true, message: "Admin deleted successfully" });
};

const promoteAdminToSuperAdmin = async (req, res, next) => {
  const { id } = req.params;
  const organisation_id = req.superAdmin._id;

  const admin = await AdminModel.findOne({ _id: id, organisation_id });
  if (!admin)
    return next(
      Object.assign(new Error("Admin not found"), { statusCode: 404 }),
    );

  if (admin.role === "super_admin")
    return next(
      Object.assign(new Error("Admin is already a Super Admin"), {
        statusCode: 400,
      }),
    );

  const previousRole = admin.role;
  admin.role = "super_admin";
  await admin.save();

  await assignPermissions(
    admin._id,
    "super_admin",
    organisation_id,
    req.superAdmin._id,
    "SuperAdmin",
  );

  res.status(200).json({
    success: true,
    message: `${admin.f_name} ${admin.l_name} has been promoted to Super Admin`,
    admin: {
      _id: admin._id,
      empid: admin.empid,
      f_name: admin.f_name,
      l_name: admin.l_name,
      work_email: admin.work_email,
      role: admin.role,
      previous_role: previousRole,
    },
  });
};

const demoteSuperAdminToAdmin = async (req, res, next) => {
  const { id } = req.params;
  const organisation_id = req.superAdmin._id;

  const admin = await AdminModel.findOne({ _id: id, organisation_id });
  if (!admin)
    return next(
      Object.assign(new Error("Admin not found"), { statusCode: 404 }),
    );

  if (admin.role !== "super_admin")
    return next(
      Object.assign(new Error("Admin is not a Super Admin"), {
        statusCode: 400,
      }),
    );

  const previousRole = admin.role;
  admin.role = "manager";
  await admin.save();

  await assignPermissions(
    admin._id,
    "manager",
    organisation_id,
    req.superAdmin._id,
    "SuperAdmin",
  );

  res.status(200).json({
    success: true,
    message: `${admin.f_name} ${admin.l_name} has been demoted from Super Admin to Manager`,
    admin: {
      _id: admin._id,
      empid: admin.empid,
      f_name: admin.f_name,
      l_name: admin.l_name,
      work_email: admin.work_email,
      role: admin.role,
      previous_role: previousRole,
    },
  });
};

const demoteAdminToManager = async (req, res, next) => {
  const { id } = req.params;
  const organisation_id = req.superAdmin._id;

  const admin = await AdminModel.findOne({ _id: id, organisation_id }).lean();
  if (!admin)
    return next(
      Object.assign(new Error("Admin not found"), { statusCode: 404 }),
    );

  if (admin.role === "super_admin")
    return next(
      Object.assign(
        new Error("Use the demote Super Admin option for Super Admins"),
        { statusCode: 400 },
      ),
    );

  if ((admin.working_status || "working") !== "working")
    return next(
      Object.assign(
        new Error("Cannot demote an admin who is not currently working"),
        { statusCode: 400 },
      ),
    );

  // Manager collection mein duplicate check (empid global unique, uid/email org ke andar)
  const clash = await Managermodel.findOne({
    $or: [
      { _id: admin._id },
      { empid: admin.empid },
      { uid: admin.uid, organisation_id },
      { work_email: admin.work_email, organisation_id },
    ],
  }).lean();
  if (clash)
    return next(
      Object.assign(
        new Error("A Manager with the same ID, UID or email already exists"),
        { statusCode: 409 },
      ),
    );

  const ROLE_MAP = {
    admin: "manager",
    senior_admin: "senior_manager",
    official: "official",
  };
  const newRole = ROLE_MAP[admin.role] || "manager";

  // Manager schema ka reporting_manager_model sirf "Admin" ya "Manager" allow karta hai
  const keepReporting =
    admin.reporting_manager_model === "Manager" && admin.reporting_manager;

  const managerDoc = {
    _id: admin._id, // same _id: leaves, attendance, assets ke references na tootein
    empid: admin.empid,
    organisation_id,
    profile_image: admin.profile_image,
    uid: admin.uid,
    department: admin.department,
    f_name: admin.f_name,
    l_name: admin.l_name,
    work_email: admin.work_email,
    password: admin.password, // already hashed, isliye raw insert (pre-save hook double hash karta)
    gender: admin.gender,
    marital_status: admin.marital_status,
    personal_contact: admin.personal_contact,
    e_contact: admin.e_contact,
    aadhaar_number: admin.aadhaar_number,
    pan_number: admin.pan_number,
    address: admin.address,
    city: admin.city,
    state: admin.state,
    pincode: admin.pincode,
    country: admin.country,
    role: newRole,
    designation: admin.designation,
    office_location: admin.office_location,
    shift: admin.shift || null,
    reporting_manager: keepReporting ? admin.reporting_manager : null,
    reporting_manager_model: keepReporting ? "Manager" : null,
    is_fresher: admin.is_fresher,
    total_experience: admin.total_experience,
    previous_company: admin.previous_company,
    previous_designation: admin.previous_designation,
    bank_name: admin.bank_name,
    account_holder_name: admin.account_holder_name,
    account_number: admin.account_number,
    ifsc_code: admin.ifsc_code,
    resume: admin.resume,
    aadhaar_card: admin.aadhaar_card,
    pan_card: admin.pan_card,
    experience_letter: admin.experience_letter,
    status: admin.status === "active" ? "active" : "inactive", // Manager enum mein "suspended" nahi hai
    working_status: "working",
    noticePeriod: admin.noticePeriod,
    isVerified: admin.isVerified,
    isFirstLogin: admin.isFirstLogin,
    date_of_joining: admin.date_of_joining,
    date_of_birth: admin.date_of_birth,
    lastBirthdayWishYear: admin.lastBirthdayWishYear,
    createdAt: admin.createdAt,
    updatedAt: new Date(),
  };

  // undefined fields hata do
  Object.keys(managerDoc).forEach(
    (k) => managerDoc[k] === undefined && delete managerDoc[k],
  );

  // Pehle Manager banao, phir Admin delete. Insert fail hua to Admin safe rahega.
  await Managermodel.collection.insertOne(managerDoc);
  await AdminModel.deleteOne({ _id: admin._id, organisation_id });

  // Jo Managers is person ko "Admin" ke roop mein report karte the, unka model update karo
  await Managermodel.updateMany(
    { reporting_manager: admin._id, reporting_manager_model: "Admin" },
    { $set: { reporting_manager_model: "Manager" } },
  );

  await assignPermissions(
    admin._id,
    "manager",
    organisation_id,
    req.superAdmin._id,
    "SuperAdmin",
  );

  res.status(200).json({
    success: true,
    message: `${admin.f_name} ${admin.l_name} has been demoted from Admin to Manager`,
    manager: {
      _id: admin._id,
      empid: admin.empid,
      f_name: admin.f_name,
      l_name: admin.l_name,
      work_email: admin.work_email,
      role: newRole,
      previous_role: admin.role,
    },
  });
};
const getAllAdmins = async (req, res, next) => {
  try {
    if (!req.superAdmin) {
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    }

    const organisation_id = req.superAdmin._id;

    const admins = await AdminModel.find({ organisation_id })
      .select("-password -__v")
      .lean();

    res.status(200).json({
      success: true,
      organisation_id,
      count: admins.length,
      admins,
    });
  } catch (error) {
    next(error);
  }
};

const addemployee = async (req, res, next) => {
  try {
    if (!req.superAdmin)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );

    const {
      f_name,
      l_name,
      work_email,
      password,
      gender,
      marital_status,
      personal_contact,
      e_contact,
      office_location,
      designation,
      department,
      Under_manager,
      permissions,
      employeeType,
      teamLeadId,
    } = req.body;

    if (
      !f_name ||
      !work_email ||
      !password ||
      !department ||
      !gender ||
      !office_location ||
      !designation ||
      !personal_contact ||
      !e_contact
    ) {
      return next(
        Object.assign(new Error("Required fields missing"), {
          statusCode: 400,
        }),
      );
    }

    const organisation_id = req.superAdmin._id;

    let reportingManagerId = null;
    if (Under_manager) {
      const reportingManager = await Managermodel.findOne({
        _id: Under_manager,
        organisation_id,
        status: "active",
        working_status: "working",
      }).select("_id");

      if (!reportingManager) {
        return next(
          Object.assign(new Error("Invalid or inactive reporting Manager"), {
            statusCode: 400,
          }),
        );
      }

      reportingManagerId = reportingManager._id;
    }

    // Team Lead is a sub-role of Employee
    const normalizedEmployeeType = employeeType || "Regular Employee";

    if (!["Regular Employee", "Team Lead"].includes(normalizedEmployeeType)) {
      return next(
        Object.assign(new Error("Invalid employee type"), { statusCode: 400 }),
      );
    }

    // A Team Lead cannot be assigned another Team Lead
    if (normalizedEmployeeType === "Team Lead" && teamLeadId) {
      return next(
        Object.assign(
          new Error("A Team Lead cannot be assigned to another Team Lead"),
          { statusCode: 400 },
        ),
      );
    }

    // Validate assigned Team Lead
    let assignedTeamLead = null;

    if (teamLeadId) {
      assignedTeamLead = await Usermodel.findOne({
        _id: teamLeadId,
        organisation_id,
        role: "employee",
        employeeType: "Team Lead",
        working_status: "working",
        status: "active",
      });

      if (!assignedTeamLead) {
        return next(
          Object.assign(
            new Error(
              "Invalid Team Lead or Team Lead does not belong to this organisation",
            ),
            { statusCode: 400 },
          ),
        );
      }
    }

    const emailCheck = await isEmailTaken(work_email);

    if (emailCheck.taken) {
      return next(
        Object.assign(new Error("An account with this email already exists"), {
          statusCode: 400,
        }),
      );
    }

    const licenseCheck = await canOnboardUser(organisation_id);

    if (!licenseCheck.allowed) {
      return next(
        Object.assign(new Error(licenseCheck.message), { statusCode: 403 }),
      );
    }

    const uid = await generateUID(department, organisation_id);

    const newuser = await Usermodel.create({
      organisation_id,
      uid,
      f_name,
      l_name,
      work_email: work_email.toLowerCase().trim(),
      gender,
      marital_status,
      password,
      personal_contact,
      e_contact,

      // Main role always remains employee
      role: "employee",

      // Employee sub-role
      employeeType: normalizedEmployeeType,

      // Team Lead assignment
      teamLeadId: assignedTeamLead ? assignedTeamLead._id : null,

      office_location,
      designation,
      department,

      // Official Manager reporting remains unchanged
      Under_manager: reportingManagerId,

      date_of_joining: new Date(),
    });

    await incrementActiveUserCount(organisation_id);

    const token = jwt.sign({ userid: newuser._id }, process.env.JWT_SECRET, {
      expiresIn: "7d",
    });

    const verifyLink = `${process.env.BASE_URL}talent/api/user/verify/${token}`;

    await Promise.all([
      assignDefaultLeave(newuser, false),

      assignPermissions(
        newuser._id,
        newuser.role || "employee",
        organisation_id,
        req.superAdmin._id,
        "SuperAdmin",
        permissions,
      ),

      sendEmail({
        to: work_email,
        subject: "Welcome! Verify Your Employee Account",
        html: `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#F9F8F2;font-family:Segoe UI,sans-serif;"><table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 0;"><tr><td align="center"><table width="600" style="background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,0.08);"><tr><td style="background:linear-gradient(135deg,#730042,#CD166E);padding:30px;text-align:center;color:white;"><h1 style="margin:0;">Welcome Aboard</h1></td></tr><tr><td style="padding:40px;color:#333;"><h2 style="color:#730042;">Hello ${f_name},</h2><p>Your employee account has been successfully created.</p><div style="background:#F9F8F2;padding:15px;border-radius:8px;margin:20px 0;"><p style="margin:0;"><strong>Department:</strong> ${department}</p><p style="margin:5px 0;"><strong>Manager:</strong> ${Under_manager || "Assigned Soon"}</p><p style="margin:0;"><strong>Location:</strong> ${office_location}</p></div><div style="text-align:center;margin:30px 0;"><a href="${verifyLink}" style="background:#730042;color:white;padding:14px 30px;text-decoration:none;border-radius:8px;font-weight:600;display:inline-block;">Verify Account</a></div><p style="font-size:13px;color:#777;">Or copy: <span style="color:#CD166E;">${verifyLink}</span></p><p style="font-size:13px;color:#777;">Link valid for 1 hour only.</p></td></tr><tr><td style="background:#F9F8F2;padding:20px;text-align:center;font-size:12px;color:#888;">© 2026 Your Company</td></tr></table></td></tr></table></body></html>`,
      }),
    ]);

    res.status(201).json({
      success: true,
      message: "Employee added successfully. Verification email sent.",
      employee: {
        id: newuser._id,
        uid: newuser.uid,
        f_name: newuser.f_name,
        l_name: newuser.l_name,
        work_email: newuser.work_email,
        department: newuser.department,
        designation: newuser.designation,
        role: newuser.role,
        employeeType: newuser.employeeType,
        teamLeadId: newuser.teamLeadId,
        Under_manager: newuser.Under_manager,
      },
    });
  } catch (error) {
    next(error);
  }
};

const findallmanagers = async (req, res, next) => {
  try {
    if (!req.superAdmin) {
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    }

    const organisation_id = req.superAdmin._id;

    const managers = await Managermodel.find({ organisation_id })
      .select(EXCLUDE)
      .lean();

    res.status(200).json({
      success: true,
      organisation_id,
      count: managers.length,
      managers,
    });
  } catch (error) {
    next(error);
  }
};

const getallemployee = async (req, res, next) => {
  try {
    if (!req.superAdmin) {
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    }

    const organisation_id = req.superAdmin._id;

    const [admins, managers, users] = await Promise.all([
      AdminModel.find({
        organisation_id,
        working_status: "working",
      })
        .select(
          "empid uid f_name l_name work_email role department designation office_location organisation_id gender personal_contact marital_status Under_manager teamLeadId employeeType profile_image",
        )
        .lean(),

      Managermodel.find({
        organisation_id,
        working_status: "working",
      })
        .select(
          "empid uid f_name l_name work_email role department designation office_location organisation_id gender personal_contact marital_status profile_image",
        )
        .lean(),

      Usermodel.find({
        organisation_id,
        working_status: "working",
      })
        .select(
          "empid uid f_name l_name work_email role department designation office_location organisation_id gender personal_contact marital_status Under_manager teamLeadId employeeType profile_image",
        )
        .populate({
          path: "Under_manager",
          select: "uid f_name l_name work_email role",
        })
        .populate({
          path: "teamLeadId",
          match: {
            organisation_id,
            role: "employee",
            employeeType: "Team Lead",
            working_status: "working",
            status: "active",
          },
          select:
            "uid f_name l_name work_email empid department designation employeeType profile_image",
        })
        .lean(),
    ]);

    const all = [
      ...admins.map((a) => ({ type: "admin", ...a })),
      ...managers.map((m) => ({ type: "manager", ...m })),
      ...users.map((u) => ({
        type: "employee",
        employeeType: u.employeeType || "Regular Employee",
        ...u,
      })),
    ];

    return res.status(200).json({
      success: true,
      organisation_id,
      admins: admins.length,
      managers: managers.length,
      employees: users.length,
      teamLeads: users.filter(
        (u) => u.role === "employee" && u.employeeType === "Team Lead",
      ).length,
      regularEmployees: users.filter(
        (u) =>
          u.role === "employee" &&
          (!u.employeeType || u.employeeType === "Regular Employee"),
      ).length,
      count: all.length,
      users: all,
    });
  } catch (error) {
    next(error);
  }
};


const editemployee = async (req, res, next) => {
  try {
    const { uid } = req.params;
    const organisation_id = req.superAdmin._id;

    // 1. Find existing user in the same organization
    const existingUser = await Usermodel.findOne({
      _id: uid,
      organisation_id,
    });

    if (!existingUser) {
      return next(
        Object.assign(new Error("User not found"), { statusCode: 404 }),
      );
    }

    // 2. Build update data only from supplied fields
    const allowedFields = [
      "f_name",
      "l_name",
      "work_email",
      "gender",
      "marital_status",
      "personal_contact",
      "e_contact",
      "office_location",
      "designation",
      "department",
    ];

    const updateData = {};

    allowedFields.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        updateData[field] = req.body[field];
      }
    });

    const newRole = req.body.role || existingUser.role;

    // Only allow supported role transitions through this function
    if (!["employee", "manager"].includes(newRole)) {
      return next(
        Object.assign(new Error("Invalid role"), { statusCode: 400 }),
      );
    }

    updateData.role = newRole;

    // 3. Update official reporting Manager only when explicitly supplied
    if (Object.prototype.hasOwnProperty.call(req.body, "Under_manager")) {
      if (req.body.Under_manager) {
        const reportingManager = await Managermodel.findOne({
          _id: req.body.Under_manager,
          organisation_id,
          status: "active",
          working_status: "working",
        }).select("_id");

        if (!reportingManager) {
          return next(
            Object.assign(new Error("Invalid or inactive reporting Manager"), {
              statusCode: 400,
            }),
          );
        }

        updateData.Under_manager = reportingManager._id;
      } else {
        updateData.Under_manager = null;
      }
    }

    // 4. Determine employee type
    const newEmployeeType =
      req.body.employeeType !== undefined
        ? req.body.employeeType
        : existingUser.employeeType || "Regular Employee";

    if (
      newRole === "employee" &&
      !["Regular Employee", "Team Lead"].includes(newEmployeeType)
    ) {
      return next(
        Object.assign(new Error("Invalid employee type"), {
          statusCode: 400,
        }),
      );
    }

    // 5. Prevent demoting a Team Lead who still has assigned members
    const willRemainTeamLead =
      newRole === "employee" && newEmployeeType === "Team Lead";

    if (
      existingUser.role === "employee" &&
      existingUser.employeeType === "Team Lead" &&
      !willRemainTeamLead
    ) {
      const assignedMembers = await Usermodel.countDocuments({
        organisation_id,
        teamLeadId: existingUser._id,
      });

      if (assignedMembers > 0) {
        return next(
          Object.assign(
            new Error(
              "Please reassign or remove all Team Lead members before demoting this Team Lead.",
            ),
            { statusCode: 400 },
          ),
        );
      }
    }

    // 6. Handle Team Lead relationships
    if (newRole === "employee") {
      updateData.employeeType = newEmployeeType;

      if (newEmployeeType === "Team Lead") {
        // A Team Lead cannot report to another Team Lead
        if (req.body.teamLeadId) {
          return next(
            Object.assign(
              new Error("A Team Lead cannot be assigned to another Team Lead"),
              { statusCode: 400 },
            ),
          );
        }

        updateData.teamLeadId = null;
      } else {
        // Change assignment only when explicitly supplied
        if (Object.prototype.hasOwnProperty.call(req.body, "teamLeadId")) {
          if (req.body.teamLeadId) {
            // Prevent self-assignment
            if (String(req.body.teamLeadId) === String(uid)) {
              return next(
                Object.assign(
                  new Error("An employee cannot be their own Team Lead"),
                  { statusCode: 400 },
                ),
              );
            }

            const assignedTeamLead = await Usermodel.findOne({
              _id: req.body.teamLeadId,
              organisation_id,
              role: "employee",
              employeeType: "Team Lead",
              working_status: "working",
              status: "active",
            }).select("_id");

            if (!assignedTeamLead) {
              return next(
                Object.assign(
                  new Error(
                    "Invalid or inactive Team Lead, or Team Lead belongs to another organization",
                  ),
                  { statusCode: 400 },
                ),
              );
            }

            updateData.teamLeadId = assignedTeamLead._id;
          } else {
            // Explicit null or empty string removes assignment
            updateData.teamLeadId = null;
          }
        }
      }
    } else {
      // Manager must not retain Team Lead relationships
      updateData.employeeType = "Regular Employee";
      updateData.teamLeadId = null;
    }

    // 7. Update User document
    const user = await Usermodel.findOneAndUpdate(
      { _id: uid, organisation_id },
      { $set: updateData },
      {
        new: true,
        runValidators: true,
      },
    );

    // 8. Preserve existing Manager document synchronization
    let manager = null;

    if (newRole === "manager") {
      const managerUpdateData = {};

      const managerFields = [
        "f_name",
        "l_name",
        "work_email",
        "gender",
        "marital_status",
        "personal_contact",
        "e_contact",
        "office_location",
        "designation",
        "department",
      ];

      managerFields.forEach((field) => {
        if (Object.prototype.hasOwnProperty.call(updateData, field)) {
          managerUpdateData[field] = updateData[field];
        }
      });

      manager = await Managermodel.findOneAndUpdate(
        { _id: uid, organisation_id },
        { $set: managerUpdateData },
        {
          new: true,
          upsert: true,
          runValidators: true,
        },
      );
    }

    return res.status(200).json({
      success: true,
      message: "Employee updated successfully",
      user,
      manager,
    });
  } catch (error) {
    next(error);
  }
};


const getperticularemployee = async (req, res, next) => {
  try {
    if (!req.superAdmin) {
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    }

    const { uid } = req.params;
    const organisation_id = req.superAdmin._id;

    const [user, leaveBalance, reviews] = await Promise.all([
      Usermodel.findOne({ _id: uid, organisation_id })
        .populate({
          path: "Under_manager",
          select: "uid f_name l_name work_email role",
        })
        .populate({
          path: "teamLeadId",
          select: "f_name l_name work_email role employeeType profile_image",
        })
        .select(PROFILE_EXCLUDE)
        .lean(),

      leavebalanceModel.findOne({ employee: uid, organisation_id }).lean(),

      reviewModel
        .find({ reviewee: uid, organisation_id })
        .populate({
          path: "reviewer",
          select: "f_name l_name work_email role profile_image",
        })
        .lean(),
    ]);

    if (!user) {
      return next(
        Object.assign(new Error("User not found"), { statusCode: 404 }),
      );
    }

    // Get the employee's actual Manager
    const managerId = user.Under_manager?._id || user.Under_manager || null;

    const manager = managerId
      ? await Managermodel.findOne({
          _id: managerId,
          organisation_id,
        })
          .select(EXCLUDE)
          .lean()
      : null;

    // Resolve Admin through the official reporting hierarchy
    const admin = manager
      ? await resolveAdminInChain(manager, organisation_id)
      : null;

    // If this employee is a Team Lead, fetch assigned team members
    let teamMembers = [];

    if (user.role === "employee" && user.employeeType === "Team Lead") {
      teamMembers = await Usermodel.find({
        teamLeadId: uid,
        organisation_id,
        role: "employee",
        employeeType: { $ne: "Team Lead"},
      })
        .select(PROFILE_EXCLUDE)
        .lean();
    }

    return res.status(200).json({
      success: true,
      user,
      manager: manager || null,
      admin: admin || null,
      teamLead: user.teamLeadId || null,
      teamMembers,
      leaveBalance: leaveBalance || null,
      reviews: reviews || [],
    });
  } catch (error) {
    next(error);
  }
};

const deleteemployee = async (req, res, next) => {
  const { uid } = req.params;
  const organisation_id = req.superAdmin._id;

  const [user, manager] = await Promise.all([
    Usermodel.findOneAndDelete({ _id: uid, organisation_id }),
    Managermodel.findOneAndDelete({ _id: uid, organisation_id }),
  ]);

  if (!user && !manager)
    return next(
      Object.assign(new Error("User not found"), { statusCode: 404 }),
    );

  const deleted = user || manager;
  if (deleted.working_status === "working") {
    await decrementActiveUserCount(organisation_id);
  }

  res.status(200).json({ message: "User deleted successfully" });
};

const showallleaves = async (req, res, next) => {
  const organisation_id = req.superAdmin._id;

  const [employeeLeaves, managerLeaves, adminLeaves] = await Promise.all([
    Leave.find({ organisation_id })
      .populate(
        "employee",
        "f_name l_name work_email empid department designation",
      )
      .populate(
        "manager",
        "f_name l_name work_email empid department designation",
      )
      .populate("approvedBy", "f_name l_name designation")
      .populate("rejectedBy", "f_name l_name designation")
      .sort({ createdAt: -1 })
      .lean(),

    ManagerLeave.find({ organisation_id })
      .populate(
        "manager",
        "f_name l_name work_email empid department designation",
      )
      .populate("approvedBy", "f_name l_name designation")
      .populate("rejectedBy", "f_name l_name designation")
      .sort({ createdAt: -1 })
      .lean(),

    AdminLeave.find({ organisation_id })
      .populate("admin", "f_name l_name work_email designation")
      .populate("approvedBy", "f_name l_name")
      .populate("rejectedBy", "f_name l_name")
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  res.status(200).json({
    employeeLeaves: { count: employeeLeaves.length, leaves: employeeLeaves },
    managerLeaves: { count: managerLeaves.length, leaves: managerLeaves },
    adminLeaves: { count: adminLeaves.length, leaves: adminLeaves },
  });
};

const acceptleavebyadmin = async (req, res, next) => {
  const { id } = req.params;
  const { leaveFor } = req.query;
  const organisation_id = req.superAdmin._id;

  // Employee leaves reach SuperAdmin when an Admin forwards them or when they
  // are auto-forwarded after the escalation window.
  if (leaveFor === "employee") {
    const leave = await Leave.findOne({
      _id: id,
      organisation_id,
      status: "pending_superadmin",
      directed_to_model: "SuperAdmin",
    });
    if (!leave)
      return next(
        Object.assign(new Error("Pending employee leave not found"), {
          statusCode: 404,
        }),
      );

    if (leave.leaveType === "ml") {
      const leaveBalance = await LeaveBalance.findOne({
        employee: leave.employee,
        organisation_id,
      });
      if (leaveBalance) {
        const start = new Date(leave.startDate);
        const end = new Date(start);
        end.setDate(end.getDate() + 181);
        leaveBalance.mlStartDate = start;
        leaveBalance.mlEndDate = end;
        await leaveBalance.save();
      }
    }

    leave.status = "approved_superadmin";
    leave.approvedBy = req.superAdmin._id;
    leave.approvedByModel = "SuperAdmin";
    leave.remarks = req.body?.remarks || "Approved by SuperAdmin";
    await leave.save();

    try {
      await processLeaveDeduction(leave);
    } catch (deductionError) {
      console.error(
        "Leave approved but balance deduction failed:",
        deductionError.message,
      );
    }

    notifyLeaveDecision({
      recipientModel: "User",
      recipientId: leave.employee,
      leaveType: leave.leaveType,
      startDate: leave.startDate,
      endDate: leave.endDate,
      days: leave.days,
      decision: "approved",
      decidedByName:
        `${req.superAdmin.f_name || ""} ${req.superAdmin.l_name || ""}`.trim() ||
        "SuperAdmin",
      remarks: leave.remarks,
    });

    return res
      .status(200)
      .json({ message: "Employee leave approved successfully", leave });
  }

  // Direct-to-SuperAdmin Managers can submit leaves directly to SuperAdmin.
  if (leaveFor === "manager") {
    const leave = await ManagerLeave.findOne({
      _id: id,
      organisation_id,
      status: "pending_superadmin",
      directed_to_model: "SuperAdmin",
    });
    if (!leave)
      return next(
        Object.assign(new Error("Pending direct manager leave not found"), {
          statusCode: 404,
        }),
      );

    await processLeaveDeduction(leave);

    leave.status = "approved_superadmin";
    leave.approvedBy = req.superAdmin._id;
    leave.approvedByModel = "SuperAdmin";
    leave.remarks = req.body?.remarks || "Approved by SuperAdmin";
    await leave.save();

    notifyLeaveDecision({
      recipientModel: "Manager",
      recipientId: leave.manager,
      leaveType: leave.leaveType,
      startDate: leave.startDate,
      endDate: leave.endDate,
      days: leave.days,
      decision: "approved",
      decidedByName:
        `${req.superAdmin.f_name || ""} ${req.superAdmin.l_name || ""}`.trim() ||
        "SuperAdmin",
      remarks: leave.remarks,
    });

    return res.status(200).json({ message: "Manager leave approved", leave });
  }

  const leave = await AdminLeave.findOne({
    _id: id,
    organisation_id,
    status: "pending_superadmin",
  });
  if (!leave)
    return next(
      Object.assign(new Error("Leave not found"), { statusCode: 404 }),
    );

  if (
    leave.status.startsWith("approved") ||
    leave.status.startsWith("rejected")
  )
    return next(
      Object.assign(new Error("Leave already processed"), { statusCode: 400 }),
    );

  const leaveBalance = await LeaveBalance.findOne({
    employee: leave.admin,
    organisation_id,
  });
  if (!leaveBalance)
    return next(
      Object.assign(new Error("Admin leave balance not found"), {
        statusCode: 404,
      }),
    );

  if (leave.leaveType === "ml") {
    const start = new Date(leave.startDate);
    const end = new Date(start);
    end.setDate(end.getDate() + 181);
    leaveBalance.mlStartDate = start;
    leaveBalance.mlEndDate = end;
    await leaveBalance.save();
  }

  await processLeaveDeduction(leave);

  leave.status = "approved_superadmin";
  leave.approvedBy = req.superAdmin._id;
  leave.approvedByModel = "SuperAdmin";
  leave.approvedAt = new Date();
  await leave.save();

  notifyLeaveDecision({
    recipientModel: "Admin",
    recipientId: leave.admin,
    leaveType: leave.leaveType,
    startDate: leave.startDate,
    endDate: leave.endDate,
    days: leave.days,
    decision: "approved",
    decidedByName:
      `${req.superAdmin.f_name || ""} ${req.superAdmin.l_name || ""}`.trim() ||
      "SuperAdmin",
    remarks: `Approved by SuperAdmin`,
  });

  res.status(200).json({ message: "Leave approved", leave });
};

const rejectleavebyadmin = async (req, res, next) => {
  const { id } = req.params;
  const { leaveFor } = req.query;
  const organisation_id = req.superAdmin._id;
  const { reason: rejectReason, error: reasonError } = parseRejectionReason(req);
  if (reasonError) return next(reasonError);

  if (leaveFor === "employee") {
    const leave = await Leave.findOne({
      _id: id,
      organisation_id,
      status: "pending_superadmin",
      directed_to_model: "SuperAdmin",
    });
    if (!leave)
      return next(
        Object.assign(new Error("Pending employee leave not found"), {
          statusCode: 404,
        }),
      );

    leave.status = "rejected_superadmin";
    leave.rejectedBy = req.superAdmin._id;
    leave.rejectedByModel = "SuperAdmin";
    leave.remarks = rejectReason;
    leave.deleteAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await leave.save();

    notifyLeaveDecision({
      recipientModel: "User",
      recipientId: leave.employee,
      leaveType: leave.leaveType,
      startDate: leave.startDate,
      endDate: leave.endDate,
      days: leave.days,
      decision: "rejected",
      decidedByName:
        `${req.superAdmin.f_name || ""} ${req.superAdmin.l_name || ""}`.trim() ||
        "SuperAdmin",
      remarks: leave.remarks,
    });

    return res
      .status(200)
      .json({ message: "Employee leave rejected successfully", leave });
  }

  if (leaveFor === "manager") {
    const leave = await ManagerLeave.findOne({
      _id: id,
      organisation_id,
      status: "pending_superadmin",
      directed_to_model: "SuperAdmin",
    });
    if (!leave)
      return next(
        Object.assign(new Error("Pending direct manager leave not found"), {
          statusCode: 404,
        }),
      );

    leave.status = "rejected_superadmin";
    leave.rejectedBy = req.superAdmin._id;
    leave.rejectedByModel = "SuperAdmin";
    leave.remarks = rejectReason;
    leave.deleteAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await leave.save();

    notifyLeaveDecision({
      recipientModel: "Manager",
      recipientId: leave.manager,
      leaveType: leave.leaveType,
      startDate: leave.startDate,
      endDate: leave.endDate,
      days: leave.days,
      decision: "rejected",
      decidedByName:
        `${req.superAdmin.f_name || ""} ${req.superAdmin.l_name || ""}`.trim() ||
        "SuperAdmin",
      remarks: leave.remarks,
    });

    return res
      .status(200)
      .json({ message: "Manager leave rejected successfully", leave });
  }

  const leave = await AdminLeave.findOne({
    _id: id,
    organisation_id,
    status: "pending_superadmin",
  });
  if (!leave)
    return next(
      Object.assign(new Error("Leave not found"), { statusCode: 404 }),
    );

  if (
    leave.status.startsWith("approved") ||
    leave.status.startsWith("rejected")
  )
    return next(
      Object.assign(new Error("Leave already processed"), { statusCode: 400 }),
    );

  leave.status = "rejected_superadmin";
  leave.rejectedBy = req.superAdmin._id;
  leave.rejectedByModel = "SuperAdmin";
  leave.rejectedAt = new Date();
  leave.remarks = rejectReason;
  leave.deleteAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await leave.save();

  notifyLeaveDecision({
    recipientModel: "Admin",
    recipientId: leave.admin,
    leaveType: leave.leaveType,
    startDate: leave.startDate,
    endDate: leave.endDate,
    days: leave.days,
    decision: "rejected",
    decidedByName:
      `${req.superAdmin.f_name || ""} ${req.superAdmin.l_name || ""}`.trim() ||
      "SuperAdmin",
    remarks: rejectReason,
  });

  res.status(200).json({ message: "Leave rejected successfully", leave });
};

const noofemployee = async (req, res, next) => {
  try {
    if (!req.superAdmin) {
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    }

    const orgDoc = await uidmodel
      .findOne(
        { organisation_id: req.superAdmin._id },
        { departments: 1, _id: 0 },
      )
      .lean();

    if (!orgDoc) {
      return res.status(200).json({ departments: {}, totalEmployees: 0 });
    }

    const departmentList = Object.entries(orgDoc.departments).map(
      ([name, data]) => ({
        department: name,
        lastNumber: data.lastNumber,
      }),
    );

    const total = departmentList.reduce((sum, dep) => sum + dep.lastNumber, 0);

    res.status(200).json({
      success: true,
      departments: departmentList,
      totalEmployees: total,
    });
  } catch (error) {
    next(error);
  }
};

const createannouncement = async (req, res, next) => {
  try {
    if (!req.superAdmin)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );

    const { title, message, audience, priority, notice_image, expiresAt } =
      req.body;

    if (!title || !message)
      return next(
        Object.assign(new Error("Title and message are required"), {
          statusCode: 400,
        }),
      );

    const announcement = await announcementmodel.create({
      organisation_id: req.superAdmin._id,
      title,
      message,
      audience,
      priority,
      notice_image,
      expiresAt,
      createdBy: req.superAdmin._id,
      createdByModel: "SuperAdmin",
    });

    // bell notification for everyone in the audience (never blocks the response)
    notifyAnnouncement({
      announcement,
      creatorId: req.superAdmin._id,
      creatorModel: "SuperAdmin",
    });

    res.status(201).json({
      success: true,
      message: "Announcement created successfully",
      announcement,
    });
  } catch (error) {
    next(error);
  }
};

const getallannouncement = async (req, res, next) => {
  const organisation_id = req.superAdmin._id;

  const announcements = await announcementmodel
    .find({ organisation_id })
    .lean();

  res
    .status(200)
    .json({ success: true, count: announcements.length, announcements });
};

const updateAnnouncement = async (req, res, next) => {
  const { id } = req.params;
  const organisation_id = req.superAdmin._id;

  const announcement = await announcementmodel
    .findOne({ _id: id, organisation_id })
    .select("createdBy")
    .lean();
  if (!announcement)
    return next(
      Object.assign(new Error("Announcement not found"), { statusCode: 404 }),
    );
  if (announcement.createdBy.toString() !== req.superAdmin._id.toString())
    return next(
      Object.assign(
        new Error("You are not allowed to edit this announcement"),
        { statusCode: 403 },
      ),
    );

  const { title, message, audience, priority, notice_image, expiresAt } =
    req.body;
  const $set = {};
  if (title) $set.title = title;
  if (message) $set.message = message;
  if (audience) $set.audience = audience;
  if (priority) $set.priority = priority;
  if (notice_image !== undefined) $set.notice_image = notice_image;
  if (expiresAt) $set.expiresAt = expiresAt;

  const updated = await announcementmodel
    .findByIdAndUpdate(id, { $set }, { new: true })
    .lean();

  res.status(200).json({
    success: true,
    message: "Announcement updated successfully",
    announcement: updated,
  });
};

const deleteAnnouncement = async (req, res, next) => {
  const { id } = req.params;
  const organisation_id = req.superAdmin._id;

  const announcement = await announcementmodel
    .findOne({ _id: id, organisation_id })
    .select("createdBy")
    .lean();
  if (!announcement)
    return next(
      Object.assign(new Error("Announcement not found"), { statusCode: 404 }),
    );
  if (announcement.createdBy.toString() !== req.superAdmin._id.toString())
    return next(
      Object.assign(
        new Error("You are not allowed to delete this announcement"),
        { statusCode: 403 },
      ),
    );

  await announcementmodel.findByIdAndDelete(id);
  res
    .status(200)
    .json({ success: true, message: "Announcement deleted successfully" });
};

const reviewtoadmin = async (req, res, next) => {
  const { adminid } = req.body;
  const organisation_id = req.superAdmin._id;

  if (!adminid)
    return next(
      Object.assign(new Error("adminid is required"), { statusCode: 400 }),
    );

  const admin = await AdminModel.findOne({ _id: adminid, organisation_id })
    .select("role designation department")
    .lean();
  if (!admin)
    return next(
      Object.assign(
        new Error("Admin not found or does not belong to your organisation"),
        { statusCode: 404 },
      ),
    );

  try {
    const fields = buildReviewFields(req.body);

    const review = await createReviewOrThrow(
      Review,
      {
        organisation_id,
        reviewerRole: "super_admin",
        reviewer: req.superAdmin._id,
        reviewerRoleModel: "SuperAdmin",
        revieweeRole: admin.role || "admin",
        reviewee: adminid,
        revieweeRoleModel: "Admin",
        revieweeDepartment: fields.revieweeDepartment || admin.department || "",
        revieweeDesignation:
          fields.revieweeDesignation || admin.designation || "",
        ...fields,
      },
      "You have already reviewed this admin this month.",
    );

    res
      .status(201)
      .json({
        success: true,
        message: "Review submitted successfully",
        review,
      });
  } catch (err) {
    next(err);
  }
};

// SuperAdmin grants/revokes the HR flag on an Admin. Any number of Admins
// can hold isHR = true; each one can independently give the final HR
// acknowledgement on any review in the organisation.
const setAdminHRRole = async (req, res, next) => {
  const { adminid, isHR } = req.body;
  const organisation_id = req.superAdmin._id;

  if (!adminid || typeof isHR !== "boolean")
    return next(
      Object.assign(new Error("adminid and isHR (boolean) are required"), {
        statusCode: 400,
      }),
    );

  const admin = await AdminModel.findOneAndUpdate(
    { _id: adminid, organisation_id },
    { $set: { isHR } },
    { new: true },
  ).select("f_name l_name work_email role designation isHR");

  if (!admin)
    return next(
      Object.assign(
        new Error("Admin not found or does not belong to your organisation"),
        { statusCode: 404 },
      ),
    );

  res.status(200).json({
    success: true,
    message: isHR
      ? "Admin granted HR approval rights"
      : "Admin's HR approval rights revoked",
    admin,
  });
};

// List every Admin currently flagged as HR — for the SuperAdmin's HR
// management screen and for other UIs that need to show "who can approve".
const getHRAdmins = async (req, res, next) => {
  const organisation_id = req.superAdmin._id;
  const admins = await AdminModel.find({ organisation_id, isHR: true })
    .select("f_name l_name work_email role designation department isHR")
    .lean();
  res.status(200).json({ success: true, count: admins.length, admins });
};

// SuperAdmin owns the organisation, so it can also give the final review
// acknowledgement directly (equivalent to an HR admin's approval), without
// needing to be flagged isHR itself.
const superAdminAcknowledgeReview = async (req, res, next) => {
  const { reviewId, decision, comment } = req.body;
  if (!reviewId)
    return next(
      Object.assign(new Error("reviewId is required"), { statusCode: 400 }),
    );

  try {
    const review = await hrAcknowledgeReview(Review, {
      reviewId,
      hrAdminId: req.superAdmin._id,
      hrAdminModel: "SuperAdmin",
      organisation_id: req.superAdmin._id,
      decision,
      comment,
    });
    res
      .status(200)
      .json({ success: true, message: `Review ${decision}`, review });
  } catch (err) {
    next(err);
  }
};

const getAllReviewsForSuperAdmin = async (req, res, next) => {
  if (!req.superAdmin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const organisation_id = req.superAdmin._id;
  const { revieweeRoleModel, monthYear } = req.query;

  const filter = { organisation_id };
  if (revieweeRoleModel) filter.revieweeRoleModel = revieweeRoleModel;
  if (monthYear) filter.monthYear = monthYear;

  const reviews = await Review.find(filter)
    .populate({
      path: "reviewer",
      select: "f_name l_name work_email role profile_image",
    })
    .populate({
      path: "reviewee",
      select:
        "f_name l_name work_email role designation department profile_image",
    })
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json({ success: true, count: reviews.length, reviews });
};

const getTodayCheckins = async (req, res, next) => {
  const organisation_id = req.superAdmin._id;

  // Use the same IST-based day boundary that attendance.controller.js stores
  // `date` with. new Date().setHours(0,0,0,0) reads the server process's OS
  // timezone, which differs between localhost (usually IST) and the live
  // server (usually UTC) - that mismatch is why check-ins showed up locally
  // but not on production.
  const today = startOfDay(new Date());

  const checkins = await Attendance.find({
    organisation_id,
    date: today,
    checkIn: { $exists: true },
    latitude: { $exists: true, $ne: null },
    longitude: { $exists: true, $ne: null },
  })
    // onModel drives the refPath on `employee` - it must be selected or
    // populate can't tell which collection (User/Manager/Admin) to resolve
    // against, and silently returns employee: null (-> "Unknown").
    .populate(
      "employee",
      "f_name l_name work_email department designation profile_image",
    )
    .select("employee onModel role latitude longitude checkIn checkOut")
    .lean();

  const payload = checkins.map((c) => ({
    id: c._id,
    name:
      [c.employee?.f_name, c.employee?.l_name].filter(Boolean).join(" ") ||
      "Unknown",
    email: c.employee?.work_email || "",
    dept: c.employee?.department || c.employee?.designation || "",
    avatar: c.employee?.profile_image || null,
    role: c.role,
    lat: c.latitude,
    lng: c.longitude,
    checkIn: c.checkIn,
    checkedOut: !!c.checkOut,
  }));

  res.json({ checkins: payload, total: payload.length });
};

// Powers the "Attendance Details" button on the Live Attendance Map card.
// Org-wide (admins + managers + employees), unlike admin.controller.js's
// version which is scoped to one admin's own team.
// type=today   -> live check-in/out status for everyone today.
// type=monthly -> rolled-up AttendanceSummary counts for the requested
// month+year.
const getAttendanceOverview = async (req, res, next) => {
  try {
    const organisation_id = req.superAdmin._id;
    const type = req.query.type === "monthly" ? "monthly" : "today";

    // Use the assigned reporting manager for admins with a configured chain;
    // older admins without one still display the organisation Super Admin.
    const superAdminName =
      [req.superAdmin.f_name, req.superAdmin.l_name]
        .filter(Boolean)
        .join(" ") || "Superadmin";

    const [admins, managers, employees] = await Promise.all([
      AdminModel.find({ organisation_id, working_status: "working" })
        .select(
          "empid f_name l_name work_email role designation department office_location profile_image reporting_manager reporting_manager_model",
        )
        .populate({ path: "reporting_manager", select: "f_name l_name empid" })
        .lean(),
      Managermodel.find({ organisation_id, working_status: "working" })
        .select(
          "empid f_name l_name work_email role designation department office_location profile_image reporting_manager reporting_manager_model",
        )
        .populate({ path: "reporting_manager", select: "f_name l_name empid" })
        .lean(),
      Usermodel.find({ organisation_id, working_status: "working" })
        .select(
          "empid f_name l_name work_email role designation department office_location profile_image Under_manager",
        )
        .populate({ path: "Under_manager", select: "f_name l_name empid" })
        .lean(),
    ]);

    const people = [
      ...admins.map((a) => ({
        id: String(a._id),
        roleKey: "admin",
        empid: a.empid,
        name: [a.f_name, a.l_name].filter(Boolean).join(" "),
        email: a.work_email,
        role: a.role || "admin",
        designation: a.designation,
        department: a.department,
        office_location: a.office_location,
        avatar: a.profile_image || null,
        reportingManager: a.reporting_manager
          ? [a.reporting_manager.f_name, a.reporting_manager.l_name]
              .filter(Boolean)
              .join(" ")
          : superAdminName,
      })),
      ...managers.map((m) => ({
        id: String(m._id),
        roleKey: "manager",
        empid: m.empid,
        name: [m.f_name, m.l_name].filter(Boolean).join(" "),
        email: m.work_email,
        role: m.role || "manager",
        designation: m.designation,
        department: m.department,
        office_location: m.office_location,
        avatar: m.profile_image || null,
        reportingManager: m.reporting_manager
          ? [m.reporting_manager.f_name, m.reporting_manager.l_name]
              .filter(Boolean)
              .join(" ")
          : "—",
      })),
      ...employees.map((u) => ({
        id: String(u._id),
        roleKey: "employee",
        empid: u.empid,
        name: [u.f_name, u.l_name].filter(Boolean).join(" "),
        email: u.work_email,
        role: u.role || "employee",
        designation: u.designation,
        department: u.department,
        office_location: u.office_location,
        avatar: u.profile_image || null,
        reportingManager: u.Under_manager
          ? [u.Under_manager.f_name, u.Under_manager.l_name]
              .filter(Boolean)
              .join(" ")
          : "—",
      })),
    ];

    if (!people.length)
      return res.json({ success: true, type, total: 0, data: [] });

    const peopleIds = people.map((p) => p.id);

    if (type === "today") {
      const today = startOfDay(new Date());
      const records = await Attendance.find({
        organisation_id,
        date: today,
        employee: { $in: peopleIds },
      })
        .select(
          "employee checkIn checkOut latitude longitude source activeMinutes idleMinutes status",
        )
        .lean();

      const byEmp = new Map(records.map((r) => [String(r.employee), r]));
      // Approved leave for today outranks check-in state (see admin controller).
      const leaveMap = await fetchLeaveMapForDate({
        organisation_id,
        people,
        date: today,
      });
      const data = people.map((p) => {
        const r = byEmp.get(p.id);
        const checkedIn = !!r?.checkIn;
        const checkedOut = !!r?.checkOut;
        const lv = leaveMap.get(p.id) || null;
        const onLeave = !!lv && (!lv.isHalfDay || !checkedIn);
        // Once checked out, trust the stored `status` (present/half_day/absent)
        // instead of re-deriving it from checkIn/checkOut presence. `status`
        // is computed at checkout time from activeMinutes vs the shift's
        // thresholds (see attendance.controller.js checkout()), so a punch
        // in+out with too little active time is correctly "absent" or
        // "half_day" even though both timestamps are set. The old logic
        // treated any checkIn+checkOut pair as "present" regardless of how
        // little time was actually worked.
        const status = onLeave
          ? "on_leave"
          : checkedIn
            ? checkedOut
              ? r.status || "absent"
              : "on_duty"
            : "absent";
        return {
          ...p,
          leaveType: lv?.leaveType || null,
          isLwpLeave: !!lv?.isLwp,
          isHalfDayLeave: !!lv?.isHalfDay,
          checkIn: r?.checkIn || null,
          checkOut: r?.checkOut || null,
          status,
          source: r?.source === "face" ? "face" : r ? "live" : null,
          lat: r?.latitude ?? null,
          lng: r?.longitude ?? null,
          activeMinutes: r?.activeMinutes ?? 0,
          idleMinutes: r?.idleMinutes ?? 0,
        };
      });

      return res.json({
        success: true,
        type,
        date: today,
        total: data.length,
        data,
      });
    }

    // monthly — not filtered by organisation_id (see admin.controller.js's
    // version for why); peopleIds already scopes this to the org.
    const now = new Date();
    const month = Math.min(
      Math.max(parseInt(req.query.month, 10) || now.getMonth() + 1, 1),
      12,
    );
    const year = parseInt(req.query.year, 10) || now.getFullYear();

    const summaries = await AttendanceSummary.find({
      employee: { $in: peopleIds },
      month,
      year,
    }).lean();
    const summaryByEmp = new Map(summaries.map((s) => [String(s.employee), s]));

    const paidByEmp = await computeMonthPaidDays({
      organisation_id,
      people,
      month,
      year,
    });

    const data = people.map(({ roleKey, ...p }) => {
      const s = summaryByEmp.get(p.id);
      const paid = paidByEmp.get(p.id);
      const presentDays = s?.presentDays ?? 0;
      const halfDays = s?.halfDays ?? 0;
      const absentDays = s?.absentDays ?? 0;
      const weekOffHolidayDays = s?.weekOffHolidayDays ?? 0;
      const leaveDays = s?.leaveDays ?? 0;
      const totalWorkingMinutes = s?.totalWorkingMinutes ?? 0;
      const markedDays = presentDays + halfDays + absentDays;
      return {
        ...p,
        presentDays,
        halfDays,
        absentDays,
        weekOffHolidayDays,
        leaveDays,
        paidDays: paid?.paidDays ?? null,
        totalDays: paid?.totalDays ?? null,
        timesheetDays: paid?.timesheetDays ?? 0,
        markedDays,
        totalWorkingMinutes,
        attendancePercent:
          markedDays > 0
            ? Math.round(((presentDays + halfDays * 0.5) / markedDays) * 100)
            : 0,
      };
    });

    return res.json({
      success: true,
      type,
      month,
      year,
      total: data.length,
      data,
    });
  } catch (error) {
    next(error);
  }
};

// Day-wise attendance history for one employee (any role) — powers the
// "History" button on the Monthly tab of AttendanceDetailsModal. Accepts an
// optional startDate/endDate range (YYYY-MM-DD); defaults to the current
// calendar month when neither is passed.
const getAttendanceHistory = async (req, res, next) => {
  try {
    const organisation_id = req.superAdmin._id;
    const { employeeId } = req.params;

    if (!employeeId)
      return res
        .status(400)
        .json({ success: false, message: "employeeId is required" });

    const [admin, manager, employee] = await Promise.all([
      AdminModel.findOne({ _id: employeeId, organisation_id })
        .select(
          "empid f_name l_name work_email role designation department office_location",
        )
        .lean(),
      Managermodel.findOne({ _id: employeeId, organisation_id })
        .select(
          "empid f_name l_name work_email role designation department office_location",
        )
        .lean(),
      Usermodel.findOne({ _id: employeeId, organisation_id })
        .select(
          "empid f_name l_name work_email role designation department office_location",
        )
        .lean(),
    ]);
    const person = admin || manager || employee;
    if (!person)
      return res
        .status(404)
        .json({
          success: false,
          message: "Employee not found in your organisation",
        });

    const now = new Date();
    let { startDate, endDate } = req.query;
    let rangeStart, rangeEnd;
    if (startDate && endDate) {
      rangeStart = startOfDay(new Date(startDate));
      rangeEnd = startOfDay(new Date(endDate));
    } else {
      rangeStart = new Date(now.getFullYear(), now.getMonth(), 1);
      rangeEnd = startOfDay(now);
    }

    const records = await Attendance.find({
      organisation_id,
      employee: employeeId,
      date: { $gte: rangeStart, $lte: rangeEnd },
    })
      .select(
        "date checkIn checkOut source status activeMinutes idleMinutes isLate lateMinutes lateCountInMonth latePenalty overtimeMinutes checkoutRemark checkInGate checkOutGate",
      )
      .sort({ date: -1 })
      .lean();

    const data = records.map((r) => ({
      id: String(r._id),
      date: r.date,
      checkIn: r.checkIn || null,
      checkOut: r.checkOut || null,
      source:
        r.source === "face"
          ? "face"
          : r.source === "agent"
            ? "agent"
            : "system",
      status: r.status || "absent",
      activeMinutes: r.activeMinutes ?? 0,
      idleMinutes: r.idleMinutes ?? 0,
      isLate: !!r.isLate,
      lateMinutes: r.lateMinutes ?? 0,
      lateCountInMonth: r.lateCountInMonth ?? 0,
      latePenalty: !!r.latePenalty,
      overtimeMinutes: r.overtimeMinutes ?? 0,
      checkoutRemark: r.checkoutRemark || null,
      checkInGate: r.checkInGate || null,
      checkOutGate: r.checkOutGate || null,
    }));

    const roleKey = admin ? "admin" : manager ? "manager" : "employee";
    const filled = await fillHistoryGaps({
      organisation_id,
      personId: person._id,
      roleKey,
      rows: data,
      rangeStart,
      rangeEnd,
    });

    return res.json({
      success: true,
      employee: {
        id: String(person._id),
        empid: person.empid,
        name: [person.f_name, person.l_name].filter(Boolean).join(" "),
        email: person.work_email,
        role: person.role,
        designation: person.designation,
        department: person.department,
        office_location: person.office_location,
      },
      startDate: rangeStart,
      endDate: rangeEnd,
      total: filled.length,
      data: filled,
    });
  } catch (error) {
    next(error);
  }
};

// ─── Helper: recursively build manager hierarchy ──────────────────────────────
const buildManagerTree = (managers, parentId, parentModel, employees) => {
  return managers
    .filter((mgr) => {
      if (!mgr.reporting_manager) return false;
      return (
        mgr.reporting_manager.toString() === parentId.toString() &&
        mgr.reporting_manager_model === parentModel
      );
    })
    .map((mgr) => ({
      id: mgr._id,
      name: `${mgr.f_name} ${mgr.l_name}`,
      email: mgr.work_email,
      designation: mgr.designation,
      department: mgr.department,
      office_location: mgr.office_location,
      employees: employees
        .filter((emp) => emp.Under_manager?.toString() === mgr._id.toString())
        .map((emp) => ({
          id: emp._id,
          name: `${emp.f_name} ${emp.l_name}`,
          email: emp.work_email,
          designation: emp.designation,
          department: emp.department,
          office_location: emp.office_location,
        })),
      subManagers: buildManagerTree(managers, mgr._id, "Manager", employees),
    }));
};

function buildManagerNode(manager, allManagers, allEmployees) {
  const directReports = allManagers.filter(
    (m) =>
      m.reporting_manager &&
      m.reporting_manager.toString() === manager._id.toString() &&
      m.reporting_manager_model === "Manager",
  );

  const directEmployees = allEmployees.filter(
    (emp) =>
      emp.Under_manager &&
      emp.Under_manager.toString() === manager._id.toString(),
  );

  return {
    id: manager._id,
    empid: manager.empid,
    name: `${manager.f_name} ${manager.l_name}`,
    email: manager.work_email,
    designation: manager.designation,
    department: manager.department,
    office_location: manager.office_location,
    profile_image: manager.profile_image || null,
    role: manager.role,
    reportsTo: manager.reporting_manager_model,
    employees: directEmployees.map((emp) => ({
      id: emp._id,
      empid: emp.empid,
      name: `${emp.f_name} ${emp.l_name}`,
      email: emp.work_email,
      designation: emp.designation,
      department: emp.department,
      office_location: emp.office_location,
      profile_image: emp.profile_image || null,
    })),
    subManagers: directReports.map((sub) =>
      buildManagerNode(sub, allManagers, allEmployees),
    ),
    employeeCount: directEmployees.length,
    teamSize: 0,
  };
}

function countTeamSize(node) {
  let count = node.employees.length;
  for (const sub of node.subManagers) {
    count += countTeamSize(sub) + 1;
  }
  node.teamSize = count;
  return count;
}

const getOrgInfo = async (req, res, next) => {
  try {
    if (!req.superAdmin) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const superAdmin = await SuperAdminModel.findById(req.superAdmin._id)
      .select("f_name l_name email organisation_name profile_image")
      .lean();

    if (!superAdmin) {
      return res.status(404).json({
        success: false,
        message: "Organization not found",
      });
    }

    const organisation_id = superAdmin._id;

    const [admins, managers, employees] = await Promise.all([
      AdminModel.find({ organisation_id })
        .select(
          "empid f_name l_name work_email designation department office_location role reporting_manager reporting_manager_model profile_image",
        )
        .lean(),
      Managermodel.find({ organisation_id })
        .select(
          "empid f_name l_name work_email designation department office_location role reporting_manager reporting_manager_model profile_image",
        )
        .lean(),
      Usermodel.find({ organisation_id })
        .select(
          "empid f_name l_name work_email designation department office_location Under_manager profile_image",
        )
        .lean(),
    ]);

    const unassignedEmployees = employees.filter((emp) => !emp.Under_manager);

    const adminTree = admins.map((admin) => {
      const directManagers = managers.filter(
        (mgr) =>
          mgr.reporting_manager &&
          mgr.reporting_manager.toString() === admin._id.toString() &&
          mgr.reporting_manager_model === "Admin",
      );

      const node = {
        id: admin._id,
        empid: admin.empid,
        name: `${admin.f_name} ${admin.l_name}`,
        email: admin.work_email,
        designation: admin.designation,
        department: admin.department,
        office_location: admin.office_location,
        profile_image: admin.profile_image || null,
        role: admin.role,
        managers: directManagers.map((mgr) =>
          buildManagerNode(mgr, managers, employees),
        ),
        teamSize: 0,
      };

      let total = node.managers.length;
      for (const mgr of node.managers) {
        total += countTeamSize(mgr);
      }
      node.teamSize = total;

      return node;
    });

    const orphanManagers = managers.filter((mgr) => {
      if (!mgr.reporting_manager) return true;
      if (mgr.reporting_manager_model === "Admin") {
        const parentExists = admins.some(
          (a) => a._id.toString() === mgr.reporting_manager.toString(),
        );
        return !parentExists;
      }
      if (mgr.reporting_manager_model === "Manager") {
        const parentExists = managers.some(
          (m) => m._id.toString() === mgr.reporting_manager.toString(),
        );
        return !parentExists;
      }
      return false;
    });

    const orphanManagerTree = orphanManagers.map((mgr) =>
      buildManagerNode(mgr, managers, employees),
    );

    return res.status(200).json({
      success: true,

      organisation_id,
      organisation_name: superAdmin.organisation_name,
      organisation_logo: superAdmin.profile_image || null,

      super_admin: {
        id: superAdmin._id,
        name: `${superAdmin.f_name} ${superAdmin.l_name}`,
        email: superAdmin.email,
        profile_image: superAdmin.profile_image || null,
      },

      totals: {
        admins: admins.length,
        managers: managers.length,
        employees: employees.length,
      },

      admins: adminTree,

      unassignedManagers: orphanManagerTree,
      unassignedEmployees: unassignedEmployees.map((emp) => ({
        id: emp._id,
        empid: emp.empid,
        name: `${emp.f_name} ${emp.l_name}`,
        email: emp.work_email,
        designation: emp.designation,
        department: emp.department,
        office_location: emp.office_location,
        profile_image: emp.profile_image || null,
      })),
    });
  } catch (error) {
    next(error);
  }
};

const getAllPersonalDocumentsSuperAdmin = async (req, res, next) => {
  if (!req.superAdmin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const organisation_id = req.superAdmin._id;

  const documents = await Document.find({
    organisation_id,
    fileType: "personal",
  })
    .populate(
      "uploader",
      "f_name l_name work_email personal_contact department designation profile_image",
    )
    .sort({ uploadedAt: -1 })
    .lean();

  Document.updateMany(
    { organisation_id, fileType: "personal", viewedBySuperAdmin: false },
    { $set: { viewedBySuperAdmin: true } },
  ).exec();

  res.status(200).json({
    message: "All personal documents fetched successfully",
    total: documents.length,
    documents: documents.map((doc) => ({
      id: doc._id,
      title: doc.title,
      fileUrl: doc.fileUrl,
      fileType: doc.fileType,
      sizeKB: doc.size,
      uploadedAt: doc.uploadedAt,
      viewedByAdmin: doc.viewedByAdmin,
      viewedBySuperAdmin: doc.viewedBySuperAdmin,
      uploaderModel: doc.uploaderModel,
      uploader: doc.uploader
        ? {
            id: doc.uploader._id,
            name: `${doc.uploader.f_name} ${doc.uploader.l_name}`,
            email: doc.uploader.work_email,
            contact: doc.uploader.personal_contact,
            department: doc.uploader.department,
            designation: doc.uploader.designation,
            profile_image: doc.uploader.profile_image,
          }
        : null,
    })),
  });
};

const getAllExpenseDocumentsSuperAdmin = async (req, res, next) => {
  if (!req.superAdmin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const organisation_id = req.superAdmin._id;

  const documents = await Document.find({
    organisation_id,
    fileType: "expense",
  })
    .populate(
      "uploader",
      "f_name l_name work_email personal_contact department designation profile_image",
    )
    .sort({ uploadedAt: -1 })
    .lean();

  Document.updateMany(
    { organisation_id, fileType: "expense", viewedBySuperAdmin: false },
    { $set: { viewedBySuperAdmin: true } },
  ).exec();

  res.status(200).json({
    message: "All expense documents fetched successfully",
    total: documents.length,
    documents: documents.map((doc) => ({
      id: doc._id,
      title: doc.title,
      fileUrl: doc.fileUrl,
      fileType: doc.fileType,
      sizeKB: doc.size,
      uploadedAt: doc.uploadedAt,
      viewedByAdmin: doc.viewedByAdmin,
      viewedBySuperAdmin: doc.viewedBySuperAdmin,
      uploaderModel: doc.uploaderModel,
      uploader: doc.uploader
        ? {
            id: doc.uploader._id,
            name: `${doc.uploader.f_name} ${doc.uploader.l_name}`,
            email: doc.uploader.work_email,
            contact: doc.uploader.personal_contact,
            department: doc.uploader.department,
            designation: doc.uploader.designation,
            profile_image: doc.uploader.profile_image,
            role: doc.uploader.role,
          }
        : null,
    })),
  });
};

const getDocumentDetailsSuperAdmin = async (req, res, next) => {
  if (!req.superAdmin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { id } = req.params;
  const organisation_id = req.superAdmin._id;

  if (!id)
    return next(
      Object.assign(new Error("Document ID is required"), { statusCode: 400 }),
    );

  const document = await Document.findOne({
    _id: id,
    organisation_id,
  }).populate(
    "uploader",
    "f_name l_name work_email personal_contact department designation profile_image",
  );

  if (!document)
    return next(
      Object.assign(new Error("Document not found"), { statusCode: 404 }),
    );

  document.viewedBySuperAdmin = true;
  await document.save();

  res.status(200).json({
    message: "Document details fetched successfully",
    document: {
      id: document._id,
      title: document.title,
      fileUrl: document.fileUrl,
      fileType: document.fileType,
      sizeKB: document.size,
      uploadedAt: document.uploadedAt,
      viewedByAdmin: document.viewedByAdmin,
      viewedBySuperAdmin: document.viewedBySuperAdmin,
      uploaderModel: document.uploaderModel,
      uploader: document.uploader
        ? {
            id: document.uploader._id,
            name: `${document.uploader.f_name} ${document.uploader.l_name}`,
            email: document.uploader.work_email,
            department: document.uploader.department,
            designation: document.uploader.designation,
            profile_image: document.uploader.profile_image,
            role: document.uploader.role,
          }
        : null,
    },
  });
};

const updatePermissions = async (req, res, next) => {
  try {
    if (!req.superAdmin)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );

    const { id: user_id } = req.params;
    const organisation_id = req.superAdmin._id;
    const { user_model, announcements, documents, tickets, recruitment } =
      req.body;

    if (!user_model)
      return next(
        Object.assign(new Error("user_model is required"), { statusCode: 400 }),
      );

    if (!["Admin", "Manager", "User"].includes(user_model))
      return next(
        Object.assign(new Error("user_model must be Admin, Manager, or User"), {
          statusCode: 400,
        }),
      );

    if (!announcements && !documents && !tickets && !recruitment)
      return next(
        Object.assign(new Error("At least one permission group is required"), {
          statusCode: 400,
        }),
      );

    const existing = await PermissionModel.findOne({
      user_id,
      user_model,
      organisation_id,
    });
    if (!existing)
      return next(
        Object.assign(new Error("Permission record not found for this user"), {
          statusCode: 404,
        }),
      );

    const $set = {
      granted_by: req.superAdmin._id,
      granted_by_model: "SuperAdmin",
    };

    if (announcements) {
      if (announcements.can_view_announcements !== undefined)
        $set["announcements.can_view_announcements"] =
          announcements.can_view_announcements;
      if (announcements.can_create_announcement !== undefined)
        $set["announcements.can_create_announcement"] =
          announcements.can_create_announcement;
      if (announcements.can_edit_announcement !== undefined)
        $set["announcements.can_edit_announcement"] =
          announcements.can_edit_announcement;
      if (announcements.can_delete_announcement !== undefined)
        $set["announcements.can_delete_announcement"] =
          announcements.can_delete_announcement;
    }

    if (documents) {
      if (documents.can_upload_documents !== undefined)
        $set["documents.can_upload_documents"] = documents.can_upload_documents;
      if (documents.can_view_all_documents !== undefined)
        $set["documents.can_view_all_documents"] =
          documents.can_view_all_documents;
    }

    if (tickets) {
      if (tickets.can_raise_ticket !== undefined)
        $set["tickets.can_raise_ticket"] = tickets.can_raise_ticket;
      if (tickets.can_view_all_tickets !== undefined)
        $set["tickets.can_view_all_tickets"] = tickets.can_view_all_tickets;
      if (tickets.can_resolve_ticket !== undefined)
        $set["tickets.can_resolve_ticket"] = tickets.can_resolve_ticket;
      if (tickets.can_rate_ticket !== undefined)
        $set["tickets.can_rate_ticket"] = tickets.can_rate_ticket;
    }

    if (recruitment) {
      if (recruitment.can_view_hiring_requisitions !== undefined)
        $set["recruitment.can_view_hiring_requisitions"] =
          recruitment.can_view_hiring_requisitions;
      if (recruitment.can_create_hiring_requisition !== undefined)
        $set["recruitment.can_create_hiring_requisition"] =
          recruitment.can_create_hiring_requisition;
      if (recruitment.can_view_candidates !== undefined)
        $set["recruitment.can_view_candidates"] =
          recruitment.can_view_candidates;
      if (recruitment.can_add_candidate !== undefined)
        $set["recruitment.can_add_candidate"] = recruitment.can_add_candidate;
    }

    const updated = await PermissionModel.findOneAndUpdate(
      { user_id, user_model, organisation_id },
      { $set },
      { new: true, runValidators: true },
    ).lean();

    return res.status(200).json({
      success: true,
      message: "Permissions updated successfully",
      permissions: updated,
    });
  } catch (error) {
    next(error);
  }
};

const getPermissions = async (req, res, next) => {
  try {
    if (!req.superAdmin)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );

    const { id: user_id } = req.params;
    const { user_model } = req.query;
    const organisation_id = req.superAdmin._id;

    if (!user_model || !["Admin", "Manager", "User"].includes(user_model))
      return next(
        Object.assign(
          new Error("user_model query param must be Admin, Manager, or User"),
          { statusCode: 400 },
        ),
      );

    const permissions = await PermissionModel.findOne({
      user_id,
      user_model,
      organisation_id,
    }).lean();
    if (!permissions)
      return next(
        Object.assign(new Error("Permission record not found for this user"), {
          statusCode: 404,
        }),
      );

    return res.status(200).json({ success: true, permissions });
  } catch (error) {
    next(error);
  }
};

const setAdminWorkingStatus = async (req, res, next) => {
  try {
    if (!req.superAdmin)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );

    const { id } = req.params;
    const {
      working_status,
      noticePeriodAllowed,
      noticePeriodMonths,
      lastWorkingDay,
    } = req.body;
    const organisation_id = req.superAdmin._id;

    if (!working_status)
      return next(
        Object.assign(new Error("working_status is required"), {
          statusCode: 400,
        }),
      );

    const allowedStatuses = ["working", "resigned", "fired", "terminated"];
    if (!allowedStatuses.includes(working_status))
      return next(
        Object.assign(
          new Error(
            `Invalid working_status. Must be one of: ${allowedStatuses.join(", ")}`,
          ),
          { statusCode: 400 },
        ),
      );

    const existingAdmin = await AdminModel.findOne({ _id: id, organisation_id })
      .select("_id f_name l_name work_email")
      .lean();

    if (!existingAdmin)
      return next(
        Object.assign(new Error("Admin not found"), { statusCode: 404 }),
      );

    if (working_status !== "working" && noticePeriodAllowed) {
      if (!noticePeriodMonths || !lastWorkingDay)
        return next(
          Object.assign(
            new Error(
              "noticePeriodMonths and lastWorkingDay are required when noticePeriodAllowed is true",
            ),
            { statusCode: 400 },
          ),
        );

      const updated = await AdminModel.findOneAndUpdate(
        { _id: id, organisation_id },
        {
          $set: {
            noticePeriod: {
              active: true,
              exitType: working_status,
              months: Number(noticePeriodMonths),
              initiatedOn: new Date(),
              lastWorkingDay: new Date(lastWorkingDay),
              initiatedBy: req.superAdmin._id,
              initiatedByModel: "SuperAdmin",
            },
          },
        },
        { new: true, runValidators: true },
      )
        .select(
          "_id uid f_name l_name work_email role department designation working_status status noticePeriod",
        )
        .lean();

      return res.status(200).json({
        success: true,
        message: `Notice period started. ${existingAdmin.f_name} ${existingAdmin.l_name} will be marked '${working_status}' automatically on ${new Date(lastWorkingDay).toDateString()}.`,
        admin: updated,
      });
    }

    if (working_status !== "working") {
      const pendingAssets = await AssetModel.find({
        organisation_id,
        assignments: {
          $elemMatch: {
            assigned_to: id,
            assigned_to_model: "Admin",
            is_returned: false,
          },
        },
      })
        .select(
          "_id asset_id asset_name asset_type serial_number brand assignments",
        )
        .lean();

      if (pendingAssets.length > 0) {
        return res.status(409).json({
          success: false,
          message: `Cannot mark ${existingAdmin.f_name} ${existingAdmin.l_name} as '${working_status}'. Please revoke all assigned assets first.`,
          asset_return_check: {
            has_pending_assets: true,
            pending_asset_count: pendingAssets.length,
            assets: pendingAssets,
            message: `⚠️ Warning: ${pendingAssets.length} asset(s) are still assigned to this admin and must be returned before offboarding.`,
          },
        });
      }
    }

    const admin = await AdminModel.findOneAndUpdate(
      { _id: id, organisation_id },
      {
        $set: {
          working_status,
          "noticePeriod.active": false,
          ...(working_status !== "working" && { status: "inactive" }),
          ...(working_status === "working" && { status: "active" }),
        },
      },
      { new: true, runValidators: true },
    )
      .select(
        "_id uid f_name l_name work_email role department designation working_status status",
      )
      .lean();

    if (working_status !== "working") {
      await decrementActiveUserCount(organisation_id);
    } else {
      await incrementActiveUserCount(organisation_id);
    }

    return res.status(200).json({
      success: true,
      message: `Admin working status updated to '${working_status}' successfully`,
      admin,
    });
  } catch (error) {
    next(error);
  }
};

const getInactiveUsers = async (req, res, next) => {
  try {
    if (!req.superAdmin)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );

    const organisation_id = req.superAdmin._id;
    const inactiveStatuses = ["resigned", "fired", "terminated"];

    const [admins, managers, employees] = await Promise.all([
      AdminModel.find({
        organisation_id,
        working_status: { $in: inactiveStatuses },
      })
        .select(
          "uid f_name l_name work_email role department designation working_status status",
        )
        .lean(),
      Managermodel.find({
        organisation_id,
        working_status: { $in: inactiveStatuses },
      })
        .select(
          "uid f_name l_name work_email role department designation working_status status",
        )
        .lean(),
      Usermodel.find({
        organisation_id,
        working_status: { $in: inactiveStatuses },
      })
        .select(
          "uid f_name l_name work_email role department designation working_status status",
        )
        .lean(),
    ]);

    const all = [
      ...admins.map((a) => ({ type: "admin", ...a })),
      ...managers.map((m) => ({ type: "manager", ...m })),
      ...employees.map((e) => ({ type: "employee", ...e })),
    ];

    return res.status(200).json({
      success: true,
      count: all.length,
      admins: admins.length,
      managers: managers.length,
      employees: employees.length,
      users: all,
    });
  } catch (error) {
    next(error);
  }
};

const getActiveUserCount = async (req, res, next) => {
  try {
    if (!req.superAdmin)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );

    const superAdmin = await SuperAdminModel.findById(req.superAdmin._id)
      .select("active_user_count licenses is_trial_active trial_expires_at")
      .lean();

    if (!superAdmin)
      return next(
        Object.assign(new Error("Organisation not found"), { statusCode: 404 }),
      );

    const license = superAdmin.licenses?.find(
      (l) =>
        l.product === "torchx_talent" &&
        l.isActive &&
        new Date(l.expiresAt) > new Date(),
    );

    const trialActive =
      superAdmin.is_trial_active &&
      new Date() < new Date(superAdmin.trial_expires_at);

    const activeCount = superAdmin.active_user_count || 0;
    const allowedUsers = trialActive
      ? TRIAL_USER_LIMIT
      : license?.users || FREE_USER_LIMIT;

    // false  → activeCount < allowedUsers  (can still add more)
    // true   → activeCount >= allowedUsers (limit reached, cannot add)
    const isLimitReached =
      allowedUsers > 0 ? activeCount >= allowedUsers : false;

    return res.status(200).json({
      success: true,
      active_user_count: activeCount,
      allowed_users: allowedUsers,
      remaining_slots: Math.max(0, allowedUsers - activeCount), // bonus: useful on frontend
      is_limit_reached: isLimitReached,
      plan: trialActive ? "trial" : license?.plan || null,
      plan_type: license?.plan_type || null,
    });
  } catch (error) {
    next(error);
  }
};

// --- Leave policy: view current org policy (falls back to defaults if never customized) ---
const getLeavePolicy = async (req, res, next) => {
  if (!req.superAdmin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const policy = await LeavePolicy.findOne({
    organisation_id: req.superAdmin._id,
  }).lean();

  return res.status(200).json({
    success: true,
    policy: policy || {
      EL: assignDefaultLeave.DEFAULT_POLICY.EL,
      SL: assignDefaultLeave.DEFAULT_POLICY.SL,
      locked: false,
    },
  });
};

// --- Leave policy: customize EL/SL per role tier. One-time — locked forever
// once the org has an Admin. ---
const setLeavePolicy = async (req, res, next) => {
  if (!req.superAdmin)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { EL, SL } = req.body;
  if (!EL && !SL)
    return next(
      Object.assign(new Error("Provide EL and/or SL values to update"), {
        statusCode: 400,
      }),
    );

  const organisation_id = req.superAdmin._id;
  const existing = await LeavePolicy.findOne({ organisation_id });

  if (existing?.locked)
    return next(
      Object.assign(
        new Error(
          "Leave policy is locked and can no longer be changed because this organisation already has an Admin.",
        ),
        { statusCode: 403 },
      ),
    );

  const $set = {};
  if (EL?.admin != null) $set["EL.admin"] = EL.admin;
  if (EL?.default != null) $set["EL.default"] = EL.default;
  if (SL?.admin != null) $set["SL.admin"] = SL.admin;
  if (SL?.default != null) $set["SL.default"] = SL.default;

  const policy = await LeavePolicy.findOneAndUpdate(
    { organisation_id },
    { $set },
    { upsert: true, new: true },
  );

  return res
    .status(200)
    .json({ success: true, message: "Leave policy updated", policy });
};

const getperticularadmin = async (req, res, next) => {
  const { uid } = req.params;
  const organisation_id = req.superAdmin._id;

  const [admin, leaveBalance, reviews] = await Promise.all([
    AdminModel.findOne({ _id: uid, organisation_id }).select(EXCLUDE).lean(),
    leavebalanceModel.findOne({ employee: uid, organisation_id }).lean(),
    reviewModel
      .find({ reviewee: uid, organisation_id, revieweeRoleModel: "Admin" })
      .populate({
        path: "reviewer",
        select: "f_name l_name work_email role profile_image",
      })
      .lean(),
  ]);

  if (!admin)
    return next(
      Object.assign(new Error("Admin not found"), { statusCode: 404 }),
    );

  res.status(200).json({
    success: true,
    admin,
    leaveBalance: leaveBalance || null,
    reviews: reviews || [],
  });
};

// Powers the "Storage" tab in SuperAdmin Settings — how much MongoDB data
// and ImageKit file storage THIS organisation is using, broken down by
// collection / folder so nothing is a black box.
const getStorageUsage = async (req, res, next) => {
  try {
    if (!req.superAdmin) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const usage = await getOrganisationStorageUsage(req.superAdmin, {
      force: req.query.refresh === "1",
    });

    return res.status(200).json({
      success: true,
      ...usage,
    });
  } catch (error) {
    next(error);
  }
};

const getStorageFiles = async (req, res, next) => {
  try {
    if (!req.superAdmin) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const { module = "", search = "", page = 1, limit = 10 } = req.query;
    const result = await getOrganisationStorageFiles(req.superAdmin, {
      module,
      search,
      page,
      limit,
    });

    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};

// ── Rewards & Gamification master switch (SuperAdmin only) ────────────────
const getGamificationToggle = async (req, res) => {
  const org = await SuperAdminModel.findById(req.superAdmin._id)
    .select("gamification")
    .lean();
  return res.json({
    success: true,
    enabled: org?.gamification?.enabled === true,
    enabled_at: org?.gamification?.enabled_at || null,
  });
};

const setGamificationToggle = async (req, res) => {
  if (typeof req.body?.enabled !== "boolean") {
    return res
      .status(400)
      .json({ success: false, message: "`enabled` must be true or false." });
  }
  const enabled = req.body.enabled;
  await SuperAdminModel.updateOne(
    { _id: req.superAdmin._id },
    {
      $set: {
        "gamification.enabled": enabled,
        "gamification.enabled_at": enabled ? new Date() : null,
        "gamification.enabled_by": String(req.superAdmin._id),
      },
    },
  );
  require("../utils/gamification/settings").invalidateSettings(
    req.superAdmin._id,
  );
  return res.json({
    success: true,
    enabled,
    message: enabled
      ? "Rewards & Gamification is now ON for your organisation."
      : "Rewards & Gamification is now OFF. Existing points and badges are kept.",
  });
};

// 1. Promote an existing employee to Team Lead
const promoteEmployeeToTeamLead = async (req, res, next) => {
  try {
    // 1. Authorization
    if (!req.superAdmin?._id) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const organisation_id = req.superAdmin._id;
    const { employeeId } = req.params;

    // 2. Validate Employee ID
    if (!mongoose.Types.ObjectId.isValid(employeeId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employee ID",
      });
    }

    // 3. Find active employee within organization
    const employee = await Usermodel.findOne({
      _id: employeeId,
      organisation_id,
      role: "employee",
      working_status: "working",
      status: "active",
    });

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Active employee not found",
      });
    }

    // 4. Prevent duplicate promotion
    if (employee.employeeType === "Team Lead") {
      return res.status(400).json({
        success: false,
        message: "Employee is already a Team Lead",
      });
    }

    // 5. Promote employee to Team Lead
    employee.employeeType = "Team Lead";
    employee.teamLeadId = null;

    await employee.save();

    // 6. Response
    return res.status(200).json({
      success: true,
      message: "Employee promoted to Team Lead successfully",
      employee,
    });
  } catch (error) {
    next(error);
  }
};

// 2. Assign an employee to a Team Lead
const assignEmployeeToTeamLead = async (req, res, next) => {
  try {
    const organisation_id = req.superAdmin._id;
    const { employeeId, teamLeadId } = req.body;

    if (!employeeId) {
      return res.status(400).json({
        success: false,
        message: "Employee ID is required",
      });
    }

    const employee = await Usermodel.findOne({
      _id: employeeId,
      organisation_id,
      role: "employee",
      working_status: "working",
    });

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Active employee not found",
      });
    }

    if (employee.employeeType === "Team Lead") {
      return res.status(400).json({
        success: false,
        message: "A Team Lead cannot be assigned under another Team Lead",
      });
    }

    // Pass null to remove the current Team Lead assignment
    if (!teamLeadId) {
      employee.teamLeadId = null;
      await employee.save();

      return res.status(200).json({
        success: true,
        message: "Team Lead assignment removed successfully",
        employee,
      });
    }

    if (employeeId.toString() === teamLeadId.toString()) {
      return res.status(400).json({
        success: false,
        message: "An employee cannot be assigned to themselves",
      });
    }

    const teamLead = await Usermodel.findOne({
      _id: teamLeadId,
      organisation_id,
      role: "employee",
      employeeType: "Team Lead",
      working_status: "working",
    });

    if (!teamLead) {
      return res.status(404).json({
        success: false,
        message: "Active Team Lead not found",
      });
    }

    employee.teamLeadId = teamLead._id;
    await employee.save();

    return res.status(200).json({
      success: true,
      message: "Employee assigned to Team Lead successfully",
      employee,
    });
  } catch (error) {
    next(error);
  }
};

// 3. Remove an employee from their Team Lead
const removeEmployeeFromTeamLead = async (req, res, next) => {
  try {
    if (!req.superAdmin?._id) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const organisation_id = req.superAdmin._id;
    const { employeeId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(employeeId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employee ID",
      });
    }

    const employee = await Usermodel.findOne({
      _id: employeeId,
      organisation_id,
      role: "employee",
      employeeType: { $ne: "Team Lead" },
      working_status: "working",
      status: "active",
    });

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Active employee not found",
      });
    }

    if (!employee.teamLeadId) {
      return res.status(400).json({
        success: false,
        message: "Employee is not assigned to any Team Lead",
      });
    }

    employee.teamLeadId = null;
    await employee.save();

    return res.status(200).json({
      success: true,
      message: "Employee removed from Team Lead successfully",
      employee,
    });
  } catch (error) {
    next(error);
  }
};


const demoteTeamLeadToEmployee = async (req, res, next) => {
  try {
    const organisation_id = req.superAdmin._id;
    const { employeeId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(employeeId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employee ID",
      });
    }

    const tl = await Usermodel.findOne({
      _id: employeeId,
      organisation_id,
      role: "employee",
      employeeType: "Team Lead",
    });

    if (!tl) {
      return res.status(404).json({
        success: false,
        message: "Team Lead not found",
      });
    }

    // Check whether this TL still has active assigned members
    const count = await Usermodel.countDocuments({
      organisation_id,
      teamLeadId: tl._id,
      working_status: "working",
      status: "active",
    });

    if (count > 0) {
      return res.status(400).json({
        success: false,
        message: `Reassign or remove ${count} member(s) before demoting this Team Lead.`,
      });
    }

    // Demote TL to Regular Employee
    tl.employeeType = "Regular Employee";
    tl.teamLeadId = null;

    await tl.save();

    return res.status(200).json({
      success: true,
      message: "Team Lead removed successfully",
      employee: tl,
    });
  } catch (e) {
    next(e);
  }
};


// 4. Get all employees assigned to a Team Lead

const getTeamLeadMembers = async (req, res, next) => {
  try {
    // 1. Authorization
    if (!req.superAdmin?._id) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const organisation_id = req.superAdmin._id;
    const { teamLeadId } = req.params;

    // 2. Validate Team Lead ID
    if (!mongoose.Types.ObjectId.isValid(teamLeadId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Team Lead ID",
      });
    }

    // 3. Verify Team Lead belongs to this organization
    const teamLead = await Usermodel.findOne({
      _id: teamLeadId,
      organisation_id,
      role: "employee",
      employeeType: "Team Lead",
      working_status: "working",
      status: "active",
    })
      .select(
        "f_name l_name work_email empid department designation employeeType",
      )
      .lean();

    if (!teamLead) {
      return res.status(404).json({
        success: false,
        message: "Team Lead not found",
      });
    }

    // 4. Fetch active team members assigned to this Team Lead
    const members = await Usermodel.find({
      organisation_id,
      role: "employee",
      teamLeadId: teamLead._id,
      employeeType: "Regular Employee",
      working_status: "working",
      status: "active",
    })
      .select(
        "f_name l_name work_email empid department designation Under_manager employeeType",
      )
      .populate({
        path: "Under_manager",
        select: "f_name l_name work_email empid",
      })
      .sort({ f_name: 1, l_name: 1 })
      .lean();

    // 5. Response
    return res.status(200).json({
      success: true,
      message: "Team Lead members fetched successfully",
      teamLead,
      totalMembers: members.length,
      members,
    });
  } catch (error) {
    next(error);
  }
};


const getperticularemanager = async (req, res, next) => {
  try {
    if (!req.superAdmin) {
      return next(
        Object.assign(new Error("Unauthorized"), {
          statusCode: 401,
        }),
      );
    }

    const { uid } = req.params;
    const organisation_id = req.superAdmin._id;

    const [manager, leaveBalance, reviews, teamLeads] = await Promise.all([
      Managermodel.findOne({
        _id: uid,
        organisation_id,
      })
        .select(PROFILE_EXCLUDE)
        .lean(),

      leavebalanceModel
        .findOne({
          employee: uid,
          organisation_id,
        })
        .lean(),

      reviewModel
        .find({
          reviewee: uid,
          organisation_id,
        })
        .populate({
          path: "reviewer",
          select: "f_name l_name work_email role profile_image",
        })
        .lean(),

      Usermodel.find({
        organisation_id,
        role: "employee",
        employeeType: "Team Lead",
        Under_manager: uid,
      })
        .select(PROFILE_EXCLUDE)
        .lean(),
    ]);

    if (!manager) {
      return next(
        Object.assign(new Error("Manager not found"), {
          statusCode: 404,
        }),
      );
    }

    const admin = await resolveAdminInChain(manager, organisation_id);

    return res.status(200).json({
      success: true,
      manager,
      admin: admin || null,
      teamLeads: teamLeads || [],
      leaveBalance: leaveBalance || null,
      reviews: reviews || [],
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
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

  // Team Lead
  promoteEmployeeToTeamLead,
  assignEmployeeToTeamLead,
  removeEmployeeFromTeamLead,
  getTeamLeadMembers,
  demoteTeamLeadToEmployee,
};