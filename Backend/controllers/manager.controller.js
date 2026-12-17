const managermodel = require("../Models/manager.model");
const { parseRejectionReason } = require("../utils/leaveRejection.utils");
const {
  assertOrgAccess,
  findActiveTalentLicense,
  peekStorageStatus,
} = require("../utils/planAccess");
const { invalidateUserCache } = require("../middleware/cache/cache.middleware");
const usermodel = require("../Models/user.model");
const Document = require("../Models/document.model");
const leavemodel = require("../Models/leave.model");
const LeaveBalance = require("../Models/leavebalance.model");
const OtpModel = require("../Models/otpbasedlogin.model");
const generateOTP = require("../automatic/otpgenerator");
const { sendEmail } = require("../utils/nodemailer.utils");
const announcementmodel = require("../Models/announcement.model");
const { processLeaveDeduction } = require("../automatic/calculateleave");
const Review = require("../Models/review.model");
const AttendanceSummary = require("../Models/attendancesummary.model");
const {
  buildReviewFields,
  createReviewOrThrow,
  respondToReviewAsReviewee,
} = require("../utils/reviewWorkflow.utils");
const imagekit = require("../utils/imagekit.utils");
const jwt = require("jsonwebtoken");
const managerLeaveModel = require("../Models/maleave.model");
const { resolveCustomRouting } = require("../utils/approvalFlow.utils");
const {
  resolveDirectReportingManager,
  resolveNextEscalationTarget,
} = require("../utils/reportingChain.utils");
const { parseISTDateOnly } = require("../utils/Istdate.utils");
const { revokeSession } = require("../utils/singleSignIn.utils");
const Attendance = require("../Models/attendance.model");
const Ticket = require("../Models/ticket.model");
const SuperAdminModel = require("../Models/superadmin.model");
const AdminModel = require("../Models/Admin.model");
const {
  notifyLeaveForwarded,
  notifyLeaveDecision,
  notifyLeaveApplied,
} = require("../utils/notify.utils");
require("dotenv").config();

const verifyManagerEmail = async (req, res, next) => {
  const { token } = req.params;
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res
      .status(400)
      .send(
        `<!DOCTYPE html><html><body style="margin:0;font-family:Segoe UI;background:#F9F8F2;display:flex;align-items:center;justify-content:center;height:100vh;"><div style="background:white;padding:40px;border-radius:14px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,0.1);max-width:420px;"><h1 style="color:#CD166E;">❌ Invalid Link</h1><p style="color:#555;">This verification link is expired or invalid.</p><a href="https://torchxsuite.com/talent/login" style="display:inline-block;margin-top:20px;padding:12px 25px;background:#730042;color:white;text-decoration:none;border-radius:8px;">Go to Login</a></div></body></html>`,
      );
  }

  const manager = await managermodel
    .findByIdAndUpdate(decoded.managerid, { isVerified: true }, { new: true })
    .lean();

  if (!manager)
    return res
      .status(404)
      .send(
        `<!DOCTYPE html><html><body style="margin:0;font-family:Segoe UI;background:#F9F8F2;display:flex;align-items:center;justify-content:center;height:100vh;"><div style="background:white;padding:40px;border-radius:14px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,0.1);max-width:420px;"><h1 style="color:#CD166E;">⚠️ Manager Not Found</h1><p style="color:#555;">We couldn't find your account.</p></div></body></html>`,
      );

  res
    .status(200)
    .send(
      `<!DOCTYPE html><html><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/></head><body style="margin:0;font-family:Segoe UI,sans-serif;background:linear-gradient(135deg,#730042,#CD166E);height:100vh;display:flex;align-items:center;justify-content:center;"><div style="background:white;padding:50px 40px;border-radius:16px;text-align:center;box-shadow:0 15px 40px rgba(0,0,0,0.2);max-width:420px;width:90%;"><div style="width:70px;height:70px;margin:0 auto 20px;background:#F9F8F2;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:30px;">🎉</div><h1 style="color:#730042;margin-bottom:10px;">Manager Verified!</h1><p style="color:#555;font-size:15px;line-height:1.6;">Your manager account has been successfully verified.</p><a href="https://torchxsuite.com/talent/login" style="margin-top:25px;display:inline-block;padding:14px 30px;background:#CD166E;color:white;text-decoration:none;border-radius:10px;font-weight:600;">Go to Dashboard →</a><p style="margin-top:20px;font-size:12px;color:#999;">Secure • Scalable • Modern SaaS</p></div></body></html>`,
    );
};

const managerlogin = async (req, res, next) => {
  const { work_email, password } = req.body;

  if (!work_email || !password) {
    return next(
      Object.assign(new Error("Email and password are required"), {
        statusCode: 400,
      }),
    );
  }

  const manager = await managermodel.findOne({ work_email });
  if (!manager) {
    return next(
      Object.assign(new Error("Invalid credentials"), { statusCode: 401 }),
    );
  }

  const isValidPassword = await manager.isValidPassword(password);
  if (!isValidPassword) {
    return next(
      Object.assign(new Error("Invalid credentials"), { statusCode: 401 }),
    );
  }

  if (!manager.isVerified) {
    return next(
      Object.assign(new Error("Please verify your email before login"), {
        statusCode: 400,
      }),
    );
  }

  if (manager.working_status !== "working") {
    return next(
      Object.assign(
        new Error("Your account is not active. Please contact administrator."),
        { statusCode: 403 },
      ),
    );
  }

  let organisationId = manager.organisation_id;
  let superAdmin = await SuperAdminModel.findById(organisationId);

  if (!superAdmin) {
    const admin = await AdminModel.findById(organisationId)
      .select("organisation_id")
      .lean();
    if (admin?.organisation_id) {
      organisationId = admin.organisation_id;
      await managermodel.findByIdAndUpdate(manager._id, {
        organisation_id: organisationId,
      });
      superAdmin = await SuperAdminModel.findById(organisationId);
    }
  }

  if (!superAdmin) {
    return next(
      Object.assign(
        new Error("Organisation not found. Please contact administrator."),
        { statusCode: 404 },
      ),
    );
  }

  await assertOrgAccess(superAdmin, "manager");

  const isProduction = process.env.NODE_ENV === "production";
  res.cookie("token", token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
    maxAge: 15 * 24 * 60 * 60 * 1000,
  });

  await managermodel.findByIdAndUpdate(manager._id, {
    status: "active",
    organisation_id: organisationId,
  });

  return res.status(200).json({
    success: true,
    message: "Manager login successful",
    role: manager.role,
    organisation_id: organisationId,
    token,
  });
};

const managerlogout = async (req, res, next) => {
  try {
    if (!req.manager)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    // `status` = account state, checked on every request by the auth
    // middleware. Do not set it to "inactive" here — see adminlogout note.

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
    res.status(200).json({ message: "Manager logout successful" });
  } catch (error) {
    next(error);
  }
};

const showPasswordPage = (req, res) => {
  const token = req.query.token;
  res.send(
    `<!DOCTYPE html><html><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/><title>Set Password</title></head><body style="margin:0;font-family:Segoe UI,sans-serif;background:linear-gradient(135deg,#730042,#CD166E);height:100vh;display:flex;align-items:center;justify-content:center;"><div style="background:white;padding:40px;border-radius:16px;box-shadow:0 15px 40px rgba(0,0,0,0.2);width:100%;max-width:400px;"><h1 style="text-align:center;color:#730042;margin-bottom:10px;">🔐 Set Your Password</h1><p style="text-align:center;color:#666;font-size:14px;margin-bottom:25px;">Create a strong password to secure your account</p><form action="/manager/firstloginpasswordchange" method="POST"><input type="hidden" name="token" value="${token}"/><div style="margin-bottom:20px;"><input type="password" name="newpassword" placeholder="Enter new password" required style="width:100%;padding:12px;border-radius:8px;border:1px solid #ddd;font-size:14px;outline:none;"/></div><button type="submit" style="width:100%;padding:12px;background:#CD166E;color:white;border:none;border-radius:8px;font-size:15px;font-weight:600;cursor:pointer;">Update Password</button></form><p style="margin-top:20px;font-size:12px;color:#999;text-align:center;">Use at least 8 characters with numbers & symbols</p></div></body></html>`,
  );
};

const managerFirstLoginPasswordChange = async (req, res, next) => {
  const { token, newpassword } = req.body;
  if (!token)
    return next(Object.assign(new Error("Token missing"), { statusCode: 401 }));
  if (!newpassword)
    return next(
      Object.assign(new Error("New password is required"), { statusCode: 400 }),
    );
  const decode = jwt.verify(token, process.env.JWT_SECRET);
  const manager = await managermodel.findOne({ work_email: decode.work_email });
  if (!manager)
    return next(
      Object.assign(new Error("Manager not found"), { statusCode: 404 }),
    );
  if (!manager.isFirstLogin)
    return next(
      Object.assign(new Error("Password already updated"), { statusCode: 400 }),
    );
  manager.password = newpassword;
  manager.isFirstLogin = false;
  manager.updatedAt = Date.now();
  await manager.save();
  res.status(200).json({ message: "Password updated successfully" });
};

const managerUpdatePassword = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));
  const { oldpassword, newpassword } = req.body;
  if (!oldpassword || !newpassword)
    return next(
      Object.assign(new Error("Old password and new password are required"), {
        statusCode: 400,
      }),
    );
  const manager = req.manager;
  const isvalid = await manager.isValidPassword(oldpassword);
  if (!isvalid)
    return next(
      Object.assign(new Error("Old password is incorrect"), {
        statusCode: 400,
      }),
    );
  if (oldpassword === newpassword)
    return next(
      Object.assign(
        new Error("New password must be different from old password"),
        { statusCode: 400 },
      ),
    );
  manager.password = newpassword;
  manager.passwordUpdatedAt = Date.now();
  await manager.save();
  res.status(200).json({ message: "Password updated successfully" });
};

const userunderme = async (req, res, next) => {
  try {
    if (!req.manager) {
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    }

    const users = await usermodel
      .find({
        Under_manager: req.manager._id,
        organisation_id: req.manager.organisation_id,
        working_status: "working",
      })
      .select(
        "-password -__v -isverified -status -createdAt -updatedAt -isFirstLogin -passwordupdatedAt",
      )
      .lean();

    return res.status(200).json(users);
  } catch (error) {
    next(error);
  }
};

// Managers who report to this manager (reporting_manager + reporting_manager_model
// = "Manager") — used to pick who to review under "Review a Manager".
const getSubManagers = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const subManagers = await managermodel
    .find({
      organisation_id: req.manager.organisation_id,
      reporting_manager: req.manager._id,
      reporting_manager_model: "Manager",
    })
    .select(
      "-password -__v -isverified -status -createdAt -updatedAt -isFirstLogin -passwordupdatedAt",
    )
    .lean();

  res.status(200).json({ success: true, managers: subManagers });
};

const viewallleaves = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const leaves = await leavemodel
    .find({
      manager: req.manager._id,
      organisation_id: req.manager.organisation_id,
    })
    .populate("employee", "f_name l_name work_email role")
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json(leaves);
};

const acceptleaverequest = async (req, res, next) => {
  const { leaveId } = req.body;
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));
  if (!leaveId)
    return next(
      Object.assign(new Error("Leave ID is required"), { statusCode: 400 }),
    );

  const leave = await leavemodel.findOne({
    _id: leaveId,
    organisation_id: req.manager.organisation_id,
  });
  if (!leave)
    return next(
      Object.assign(new Error("Leave not found"), { statusCode: 404 }),
    );
  if (leave.status !== "pending_manager")
    return next(
      Object.assign(new Error("Leave already processed or forwarded"), {
        statusCode: 400,
      }),
    );
  if (leave.manager.toString() !== req.manager._id.toString())
    return next(
      Object.assign(new Error("This leave does not belong to your team"), {
        statusCode: 403,
      }),
    );

  const leaveBalance = await LeaveBalance.findOne({
    employee: leave.employee,
    organisation_id: req.manager.organisation_id,
  });
  if (!leaveBalance)
    return next(
      Object.assign(new Error("Leave balance not found"), { statusCode: 404 }),
    );

  if (leave.leaveType === "ml") {
    const start = new Date(leave.startDate);
    const end = new Date(start);
    end.setDate(end.getDate() + 181);
    leaveBalance.mlStartDate = start;
    leaveBalance.mlEndDate = end;
    await leaveBalance.save();
  }

  leave.status = "approved_manager";
  leave.approvedBy = req.manager._id;
  leave.approvedByModel = "Manager";
  leave.remarks = `Approved by Manager (${req.manager.f_name})`;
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
    decidedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
    remarks: leave.remarks,
  });

  res.status(200).json({ message: "Leave approved successfully", leave });
};

const rejectleaverequest = async (req, res, next) => {
  const { leaveId } = req.body;
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));
  if (!leaveId)
    return next(
      Object.assign(new Error("Leave ID is required"), { statusCode: 400 }),
    );

  const { reason: rejectReason, error: reasonError } = parseRejectionReason(req);
  if (reasonError) return next(reasonError);

  const leave = await leavemodel.findOne({
    _id: leaveId,
    organisation_id: req.manager.organisation_id,
  });
  if (!leave)
    return next(
      Object.assign(new Error("Leave not found"), { statusCode: 404 }),
    );
  if (leave.status !== "pending_manager")
    return next(
      Object.assign(new Error("Leave already processed or forwarded"), {
        statusCode: 400,
      }),
    );
  if (leave.manager.toString() !== req.manager._id.toString())
    return next(
      Object.assign(new Error("This leave does not belong to your team"), {
        statusCode: 403,
      }),
    );

  leave.status = "rejected_manager";
  leave.rejectedBy = req.manager._id;
  leave.rejectedByModel = "Manager";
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
    decidedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
    remarks: leave.remarks,
  });

  res.status(200).json({ message: "Leave rejected successfully", leave });
};

const forwardedtoreportingmanager = async (req, res, next) => {
  try {
    const { leaveId } = req.body;

    if (!req.manager)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    if (!leaveId)
      return next(
        Object.assign(new Error("Leave ID is required"), { statusCode: 400 }),
      );

    const leave = await leavemodel.findOne({
      _id: leaveId,
      organisation_id: req.manager.organisation_id,
    });
    if (!leave)
      return next(
        Object.assign(new Error("Leave not found"), { statusCode: 404 }),
      );
    if (leave.status !== "pending_manager")
      return next(
        Object.assign(new Error("Leave already processed or forwarded"), {
          statusCode: 400,
        }),
      );
    if (leave.manager.toString() !== req.manager._id.toString())
      return next(
        Object.assign(new Error("This leave does not belong to your team"), {
          statusCode: 403,
        }),
      );

    const nextTarget = await resolveNextEscalationTarget({
      currentHandlerId: req.manager._id,
      currentHandlerModel: "Manager",
      organisation_id: req.manager.organisation_id,
      allowSuperAdmin: false,
      visited: leave.handlerChain || [],
    });

    if (!nextTarget)
      return next(
        Object.assign(
          new Error(
            "No non-SuperAdmin reporting manager available. Only direct Super Admin reports route to Super Admin.",
          ),
          { statusCode: 400 },
        ),
      );

    let nextStatus = "forwarded_reporting_manager";
    if (nextTarget.model === "Admin") {
      const targetAdmin = await AdminModel.findOne({
        _id: nextTarget.handler,
        organisation_id: req.manager.organisation_id,
      })
        .select("reporting_manager_model")
        .lean();
      nextStatus =
        targetAdmin?.reporting_manager_model === "Admin"
          ? "pending_coadmin"
          : "pending_admin";
    }

    leave.handlerChain = leave.handlerChain || [];
    leave.handlerChain.push(req.manager._id);
    leave.directed_to = nextTarget.handler;
    leave.directed_to_model = nextTarget.model;
    leave.status = nextStatus;
    leave.handler_assigned_at = new Date();

    await leave.save();

    const employeeDoc = await usermodel
      .findById(leave.employee)
      .select("f_name l_name")
      .lean();
    notifyLeaveForwarded({
      requesterName: employeeDoc
        ? `${employeeDoc.f_name} ${employeeDoc.l_name}`
        : "An employee",
      forwardedByName:
        `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
      handlerModel: nextTarget.model,
      handlerId: nextTarget.handler,
      leaveType: leave.leaveType,
      startDate: leave.startDate,
      endDate: leave.endDate,
      days: leave.days,
      reason: leave.reason,
    });

    res
      .status(200)
      .json({
        message: "Leave forwarded to reporting manager successfully",
        leave,
      });
  } catch (error) {
    next(error);
  }
};

const forwardEmployeeLeaveUpChain = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { leaveId } = req.body;
  if (!leaveId)
    return next(
      Object.assign(new Error("Leave ID is required"), { statusCode: 400 }),
    );

  const organisation_id = req.manager.organisation_id;

  const leave = await leavemodel.findOne({ _id: leaveId, organisation_id });
  if (!leave)
    return next(
      Object.assign(new Error("Leave not found"), { statusCode: 404 }),
    );

  if (leave.status !== "forwarded_reporting_manager")
    return next(
      Object.assign(new Error("Leave is not pending for your action"), {
        statusCode: 400,
      }),
    );

  if (
    leave.directed_to?.toString() !== req.manager._id.toString() ||
    leave.directed_to_model !== "Manager"
  )
    return next(
      Object.assign(new Error("This leave is not directed to you"), {
        statusCode: 403,
      }),
    );

  const nextTarget = await resolveNextEscalationTarget({
    currentHandlerId: req.manager._id,
    currentHandlerModel: "Manager",
    organisation_id,
    allowSuperAdmin: false,
    visited: leave.handlerChain || [],
  });

  if (!nextTarget)
    return next(
      Object.assign(
        new Error(
          "No non-SuperAdmin reporting manager available. Only direct Super Admin reports route to Super Admin.",
        ),
        { statusCode: 400 },
      ),
    );

  let nextStatus = "forwarded_reporting_manager";
  if (nextTarget.model === "Admin") {
    const targetAdmin = await AdminModel.findOne({
      _id: nextTarget.handler,
      organisation_id,
    })
      .select("reporting_manager_model")
      .lean();
    nextStatus =
      targetAdmin?.reporting_manager_model === "Admin"
        ? "pending_coadmin"
        : "pending_admin";
  }

  leave.handlerChain = leave.handlerChain || [];
  leave.handlerChain.push(req.manager._id);
  leave.directed_to = nextTarget.handler;
  leave.directed_to_model = nextTarget.model;
  leave.status = nextStatus;
  leave.handler_assigned_at = new Date();

  await leave.save();

  const employeeDocUpChain = await usermodel
    .findById(leave.employee)
    .select("f_name l_name")
    .lean();
  notifyLeaveForwarded({
    requesterName: employeeDocUpChain
      ? `${employeeDocUpChain.f_name} ${employeeDocUpChain.l_name}`
      : "An employee",
    forwardedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
    handlerModel: nextTarget.model,
    handlerId: nextTarget.handler,
    leaveType: leave.leaveType,
    startDate: leave.startDate,
    endDate: leave.endDate,
    days: leave.days,
    reason: leave.reason,
  });

  return res
    .status(200)
    .json({ success: true, message: "Leave forwarded successfully", leave });
};

const applyleavem = async (req, res, next) => {
  const { leaveType, startDate, endDate, reason } = req.body;

  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  if (!startDate || !endDate || !leaveType || !reason)
    return next(
      Object.assign(new Error("Required fields missing"), { statusCode: 400 }),
    );

  const managerId = req.manager._id;
  const organisation_id = req.manager.organisation_id;

  const start = parseISTDateOnly(startDate);
  const end = parseISTDateOnly(endDate);

  if (end < start)
    return next(
      Object.assign(new Error("End date cannot be before start date"), {
        statusCode: 400,
      }),
    );

  const days = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;

  const requiresSupportingDocument = leaveType === "sl" && days > 3;

  if (requiresSupportingDocument && !req.file)
    return next(
      Object.assign(
        new Error(
          "Supporting document is mandatory for Sick Leave of more than 3 days",
        ),
        { statusCode: 400 },
      ),
    );

  const customRouting = await resolveCustomRouting({
    organisation_id,
    module: "leave",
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
    return next(
      Object.assign(
        new Error(
          "You have no reporting manager assigned. Cannot apply leave.",
        ),
        { statusCode: 400 },
      ),
    );

  const overlapping = await managerLeaveModel
    .findOne({
      manager: managerId,
      organisation_id,
      status: {
        $nin: [
          "rejected_reporting_manager",
          "rejected_admin",
          "rejected_superadmin",
        ],
      },
      startDate: { $lte: end },
      endDate: { $gte: start },
    })
    .select("_id")
    .lean();

  if (overlapping)
    return next(
      Object.assign(new Error("Leave already applied for these dates"), {
        statusCode: 400,
      }),
    );

  let supportingDocument = null;

  if (req.file) {
    try {
      const uploaded = await imagekit.upload({
        file: req.file.buffer.toString("base64"),
        fileName: req.file.originalname,
        folder: "/leave-documents",
        useUniqueFileName: true,
      });

      supportingDocument = {
        url: uploaded.url,
        fileId: uploaded.fileId,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        sizeKb: Math.round(uploaded.size / 1024),
      };
    } catch (uploadError) {
      return next(
        Object.assign(
          new Error(
            `Supporting document upload failed: ${uploadError.message}`,
          ),
          { statusCode: 500 },
        ),
      );
    }
  }

  let initialStatus = "pending_reporting_manager";
  let initialHandlerId = directTarget?.handler;
  let initialHandlerModel = directTarget?.model;

  if (customRouting) {
    initialStatus = customRouting.status;
    initialHandlerId = customRouting.primary;
    initialHandlerModel = "Admin";
  } else if (directTarget.model === "SuperAdmin") {
    initialStatus = "pending_superadmin";
  } else if (directTarget.model === "Admin") {
    const targetAdmin = await AdminModel.findOne({
      _id: directTarget.handler,
      organisation_id,
    })
      .select("reporting_manager_model")
      .lean();
    initialStatus =
      targetAdmin?.reporting_manager_model === "Admin"
        ? "pending_coadmin"
        : "pending_admin";
  }

  const leave = await managerLeaveModel.create({
    organisation_id,
    manager: managerId,
    applicantName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
    applicantEmail: req.manager.work_email,
    applicantRole: "Manager",
    leaveType,
    startDate: start,
    endDate: end,
    days,
    reason,
    supportingDocument,
    status: initialStatus,
    directed_to: initialHandlerId,
    directed_to_model: initialHandlerModel,
    handler_assigned_at: new Date(),
    ...(customRouting && { approverPool: customRouting.pool }),
  });

  const mgrLeaveHandlers = customRouting
    ? customRouting.pool.map((id) => ({ model: "Admin", id }))
    : [{ model: initialHandlerModel, id: initialHandlerId }];
  for (const h of mgrLeaveHandlers) {
    notifyLeaveApplied({
      requesterName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
      handlerModel: h.model,
      handlerId: h.id,
      leaveType,
      startDate: start,
      endDate: end,
      days,
      reason,
    });
  }

  res.status(200).json({
    message:
      initialHandlerModel === "SuperAdmin"
        ? "Leave request submitted to Super Admin"
        : "Leave request submitted to your reporting manager",
    leave,
  });
};

const editleavem = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const organisation_id = req.manager.organisation_id;

  const leave = await managerLeaveModel.findOne({
    _id: req.params.id,
    organisation_id,
    manager: req.manager._id,
  });

  if (!leave)
    return next(
      Object.assign(new Error("Leave not found"), { statusCode: 404 }),
    );

  if (
    !["pending_reporting_manager", "pending_admin", "pending_coadmin"].includes(
      leave.status,
    )
  )
    return next(
      Object.assign(
        new Error("Cannot edit leave that is already processed or forwarded"),
        { statusCode: 400 },
      ),
    );

  const { leaveType, startDate, endDate, reason } = req.body;

  let nextStart = leave.startDate;
  let nextEnd = leave.endDate;
  let nextLeaveType = leave.leaveType;

  if (startDate && endDate) {
    const start = parseISTDateOnly(startDate);
    const end = parseISTDateOnly(endDate);

    if (end < start)
      return next(
        Object.assign(new Error("End date cannot be before start date"), {
          statusCode: 400,
        }),
      );

    nextStart = start;
    nextEnd = end;
  }

  if (leaveType) nextLeaveType = leaveType;

  const nextDays =
    Math.round((nextEnd - nextStart) / (1000 * 60 * 60 * 24)) + 1;

  const requiresSupportingDocument = nextLeaveType === "sl" && nextDays > 3;

  if (requiresSupportingDocument && !req.file && !leave.supportingDocument?.url)
    return next(
      Object.assign(
        new Error(
          "Supporting document is mandatory for Sick Leave of more than 3 days",
        ),
        { statusCode: 400 },
      ),
    );

  if (startDate && endDate) {
    leave.startDate = nextStart;
    leave.endDate = nextEnd;
    leave.days = nextDays;
  }

  if (leaveType) leave.leaveType = leaveType;

  if (reason) leave.reason = reason;

  if (req.file) {
    try {
      const uploaded = await imagekit.upload({
        file: req.file.buffer.toString("base64"),
        fileName: req.file.originalname,
        folder: "/leave-documents",
        useUniqueFileName: true,
      });

      leave.supportingDocument = {
        url: uploaded.url,
        fileId: uploaded.fileId,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        sizeKb: Math.round(uploaded.size / 1024),
      };
    } catch (uploadError) {
      return next(
        Object.assign(
          new Error(
            `Supporting document upload failed: ${uploadError.message}`,
          ),
          { statusCode: 500 },
        ),
      );
    }
  }

  await leave.save();

  res.status(200).json({
    success: true,
    message: "Leave updated successfully",
    leave,
  });
};

const deleteleavem = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const organisation_id = req.manager.organisation_id;

  const leave = await managerLeaveModel.findOne({
    _id: req.params.id,
    organisation_id,
    manager: req.manager._id,
  });
  if (!leave)
    return next(
      Object.assign(new Error("Leave not found"), { statusCode: 404 }),
    );
  if (
    !["pending_reporting_manager", "pending_admin", "pending_coadmin"].includes(
      leave.status,
    )
  )
    return next(
      Object.assign(
        new Error("Cannot delete leave that is already processed or forwarded"),
        { statusCode: 400 },
      ),
    );

  await managerLeaveModel.findByIdAndDelete(req.params.id);
  res
    .status(200)
    .json({ success: true, message: "Leave deleted successfully" });
};

const getforwardedleaves = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const organisation_id = req.manager.organisation_id;

  // Leaves pending with this manager, PLUS leaves this manager already acted on
  // (forwarded onward / approved / rejected) so they stay visible with their
  // current status instead of vanishing after the action.
  const me = req.manager._id;
  const pendingWithMe = { directed_to: me, directed_to_model: "Manager" };
  const actedByMe = [
    { handlerChain: me },
    { approvedBy: me },
    { rejectedBy: me },
  ];

  const [employeeLeaves, managerLeaves] = await Promise.all([
    leavemodel
      .find({
        organisation_id,
        $or: [
          pendingWithMe,
          // own team's leaves are already listed under "Employee Leaves"
          ...actedByMe.map((c) => ({ ...c, manager: { $ne: me } })),
        ],
      })
      .populate("employee", "f_name l_name work_email department")
      .populate("manager", "f_name l_name work_email")
      .sort({ createdAt: -1 })
      .lean(),
    managerLeaveModel
      .find({
        organisation_id,
        $or: [pendingWithMe, ...actedByMe],
      })
      .populate("manager", "f_name l_name work_email department designation")
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  // A leave keeps the same status (e.g. forwarded_reporting_manager) while it
  // moves from manager to manager, so tell the UI whether it is pending with
  // THIS manager right now. Otherwise a leave this manager already forwarded
  // would still look "pending" and show Approve/Reject again.
  const withActionFlag = (leaves) =>
    leaves.map((l) => ({
      ...l,
      actionableByMe:
        l.directed_to_model === "Manager" &&
        String(l.directed_to) === String(me),
    }));

  res.status(200).json({
    employeeLeaves: {
      count: employeeLeaves.length,
      leaves: withActionFlag(employeeLeaves),
    },
    managerLeaves: {
      count: managerLeaves.length,
      leaves: withActionFlag(managerLeaves),
    },
  });
};

const forwardLeaveUpChain = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  // Employee leaves forwarded to this manager can be forwarded further up too.
  if (req.body?.leaveFor === "employee")
    return forwardEmployeeLeaveUpChain(req, res, next);

  const { leaveId } = req.body;
  if (!leaveId)
    return next(
      Object.assign(new Error("Leave ID is required"), { statusCode: 400 }),
    );

  const organisation_id = req.manager.organisation_id;

  const leave = await managerLeaveModel.findOne({
    _id: leaveId,
    organisation_id,
  });
  if (!leave)
    return next(
      Object.assign(new Error("Leave not found"), { statusCode: 404 }),
    );

  if (leave.status !== "pending_reporting_manager")
    return next(
      Object.assign(new Error("Leave is not pending for your action"), {
        statusCode: 400,
      }),
    );

  if (
    leave.directed_to?.toString() !== req.manager._id.toString() ||
    leave.directed_to_model !== "Manager"
  )
    return next(
      Object.assign(new Error("This leave is not directed to you"), {
        statusCode: 403,
      }),
    );

  const nextTarget = await resolveNextEscalationTarget({
    currentHandlerId: req.manager._id,
    currentHandlerModel: "Manager",
    organisation_id,
    allowSuperAdmin: false,
    visited: leave.handlerChain || [],
  });

  if (!nextTarget)
    return next(
      Object.assign(
        new Error(
          "No non-SuperAdmin reporting manager available. Only direct Super Admin reports route to Super Admin.",
        ),
        { statusCode: 400 },
      ),
    );

  let nextStatus = "pending_reporting_manager";
  if (nextTarget.model === "Admin") {
    const targetAdmin = await AdminModel.findOne({
      _id: nextTarget.handler,
      organisation_id,
    })
      .select("reporting_manager_model")
      .lean();
    nextStatus =
      targetAdmin?.reporting_manager_model === "Admin"
        ? "pending_coadmin"
        : "pending_admin";
  }

  leave.handlerChain = leave.handlerChain || [];
  leave.handlerChain.push(req.manager._id);
  leave.directed_to = nextTarget.handler;
  leave.directed_to_model = nextTarget.model;
  leave.status = nextStatus;
  leave.handler_assigned_at = new Date();

  await leave.save();

  const originalManagerDoc = await managermodel
    .findById(leave.manager)
    .select("f_name l_name")
    .lean();
  notifyLeaveForwarded({
    requesterName: originalManagerDoc
      ? `${originalManagerDoc.f_name} ${originalManagerDoc.l_name}`
      : "A manager",
    forwardedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
    handlerModel: nextTarget.model,
    handlerId: nextTarget.handler,
    leaveType: leave.leaveType,
    startDate: leave.startDate,
    endDate: leave.endDate,
    days: leave.days,
    reason: leave.reason,
  });

  return res
    .status(200)
    .json({ success: true, message: "Leave forwarded successfully", leave });
};

const acceptforwardedleave = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { leaveId, leaveFor } = req.body;
  if (!leaveId || !leaveFor)
    return next(
      Object.assign(
        new Error("leaveId and leaveFor (employee/manager) are required"),
        { statusCode: 400 },
      ),
    );

  const organisation_id = req.manager.organisation_id;

  if (leaveFor === "manager") {
    const leave = await managerLeaveModel.findOne({
      _id: leaveId,
      organisation_id,
    });
    if (!leave)
      return next(
        Object.assign(new Error("Leave not found"), { statusCode: 404 }),
      );
    if (leave.status !== "pending_reporting_manager")
      return next(
        Object.assign(new Error("Leave is not pending for your action"), {
          statusCode: 400,
        }),
      );
    if (
      leave.directed_to?.toString() !== req.manager._id.toString() ||
      leave.directed_to_model !== "Manager"
    )
      return next(
        Object.assign(new Error("This leave is not directed to you"), {
          statusCode: 403,
        }),
      );

    leave.status = "approved_reporting_manager";
    leave.approvedBy = req.manager._id;
    leave.approvedByModel = "Manager";
    leave.remarks = `Approved by Manager (${req.manager.f_name})`;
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
      recipientModel: "Manager",
      recipientId: leave.manager,
      leaveType: leave.leaveType,
      startDate: leave.startDate,
      endDate: leave.endDate,
      days: leave.days,
      decision: "approved",
      decidedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
      remarks: leave.remarks,
    });

    return res
      .status(200)
      .json({ message: "Manager leave approved successfully", leave });
  }

  if (leaveFor === "employee") {
    const leave = await leavemodel.findOne({ _id: leaveId, organisation_id });
    if (!leave)
      return next(
        Object.assign(new Error("Leave not found"), { statusCode: 404 }),
      );
    if (leave.status !== "forwarded_reporting_manager")
      return next(
        Object.assign(new Error("Leave is not pending for your action"), {
          statusCode: 400,
        }),
      );
    if (
      leave.directed_to?.toString() !== req.manager._id.toString() ||
      leave.directed_to_model !== "Manager"
    )
      return next(
        Object.assign(new Error("This leave is not forwarded to you"), {
          statusCode: 403,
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

    leave.status = "approved_reporting_manager";
    leave.approvedBy = req.manager._id;
    leave.approvedByModel = "Manager";
    leave.remarks = `Approved by Manager (${req.manager.f_name})`;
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
      decidedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
      remarks: leave.remarks,
    });

    return res
      .status(200)
      .json({ message: "Employee leave approved successfully", leave });
  }

  return next(
    Object.assign(
      new Error("Invalid leaveFor value. Use 'employee' or 'manager'"),
      { statusCode: 400 },
    ),
  );
};

const rejectforwardedleave = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { leaveId, leaveFor } = req.body;
  if (!leaveId || !leaveFor)
    return next(
      Object.assign(
        new Error("leaveId and leaveFor (employee/manager) are required"),
        { statusCode: 400 },
      ),
    );

  const organisation_id = req.manager.organisation_id;
  const { reason: rejectReason, error: reasonError } = parseRejectionReason(req);
  if (reasonError) return next(reasonError);

  if (leaveFor === "manager") {
    const leave = await managerLeaveModel.findOne({
      _id: leaveId,
      organisation_id,
    });
    if (!leave)
      return next(
        Object.assign(new Error("Leave not found"), { statusCode: 404 }),
      );
    if (leave.status !== "pending_reporting_manager")
      return next(
        Object.assign(new Error("Leave is not pending for your action"), {
          statusCode: 400,
        }),
      );
    if (
      leave.directed_to?.toString() !== req.manager._id.toString() ||
      leave.directed_to_model !== "Manager"
    )
      return next(
        Object.assign(new Error("This leave is not directed to you"), {
          statusCode: 403,
        }),
      );

    leave.status = "rejected_reporting_manager";
    leave.rejectedBy = req.manager._id;
    leave.rejectedByModel = "Manager";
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
      decidedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
      remarks: leave.remarks,
    });

    return res
      .status(200)
      .json({ message: "Manager leave rejected successfully", leave });
  }

  if (leaveFor === "employee") {
    const leave = await leavemodel.findOne({ _id: leaveId, organisation_id });
    if (!leave)
      return next(
        Object.assign(new Error("Leave not found"), { statusCode: 404 }),
      );
    if (leave.status !== "forwarded_reporting_manager")
      return next(
        Object.assign(new Error("Leave is not pending for your action"), {
          statusCode: 400,
        }),
      );
    if (
      leave.directed_to?.toString() !== req.manager._id.toString() ||
      leave.directed_to_model !== "Manager"
    )
      return next(
        Object.assign(new Error("This leave is not forwarded to you"), {
          statusCode: 403,
        }),
      );

    leave.status = "rejected_reporting_manager";
    leave.rejectedBy = req.manager._id;
    leave.rejectedByModel = "Manager";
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
      decidedByName: `${req.manager.f_name} ${req.manager.l_name || ""}`.trim(),
      remarks: leave.remarks,
    });

    return res
      .status(200)
      .json({ message: "Employee leave rejected successfully", leave });
  }

  return next(
    Object.assign(
      new Error("Invalid leaveFor value. Use 'employee' or 'manager'"),
      { statusCode: 400 },
    ),
  );
};

const showannouncements = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));
  const announcements = await announcementmodel
    .find({
      organisation_id: req.manager.organisation_id,
      audience: { $in: ["managers", "all"] },
    })
    .lean();
  res.status(200).json(announcements);
};

const particularannouncement = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));
  const announcement = await announcementmodel
    .findOne({
      _id: req.params.id,
      organisation_id: req.manager.organisation_id,
    })
    .lean();
  if (!announcement)
    return next(
      Object.assign(new Error("Announcement not found"), { statusCode: 404 }),
    );
  if (announcement.audience !== "managers" && announcement.audience !== "all")
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));
  res.status(200).json({ success: true, announcement });
};

const getAllPersonalDocuments = async (req, res, next) => {
  try {
    if (!req.manager)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    const employees = await usermodel
      .find({
        Under_manager: req.manager._id,
        organisation_id: req.manager.organisation_id,
        working_status: "working",
      })
      .select("_id")
      .lean();
    const employeeIds = employees.map((emp) => emp._id);
    const documents = await Document.find({
      employee: { $in: employeeIds },
      organisation_id: req.manager.organisation_id,
      fileType: "personal",
    })
      .populate("employee", "f_name l_name work_email personal_contact")
      .sort({ createdAt: -1 })
      .lean();
    if (documents.length === 0)
      return res
        .status(200)
        .json({
          message: "No personal documents found",
          total: 0,
          documents: [],
        });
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
        viewedByManager: doc.viewedByManager,
        employee: {
          id: doc.employee._id,
          name: `${doc.employee.f_name} ${doc.employee.l_name}`,
          email: doc.employee.work_email,
          contact: doc.employee.personal_contact,
        },
      })),
    });
  } catch (error) {
    next(error);
  }
};

const getAllExpenseDocuments = async (req, res, next) => {
  try {
    if (!req.manager)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    const employees = await usermodel
      .find({
        Under_manager: req.manager._id,
        organisation_id: req.manager.organisation_id,
        working_status: "working",
      })
      .select("_id")
      .lean();
    const employeeIds = employees.map((emp) => emp._id);
    const documents = await Document.find({
      employee: { $in: employeeIds },
      organisation_id: req.manager.organisation_id,
      fileType: "expense",
    })
      .populate("employee", "f_name l_name work_email personal_contact")
      .sort({ createdAt: -1 })
      .lean();
    if (documents.length === 0)
      return res
        .status(200)
        .json({
          message: "No expense documents found",
          total: 0,
          documents: [],
        });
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
        viewedByManager: doc.viewedByManager,
        employee: {
          id: doc.employee._id,
          name: `${doc.employee.f_name} ${doc.employee.l_name}`,
          email: doc.employee.work_email,
          contact: doc.employee.personal_contact,
        },
      })),
    });
  } catch (error) {
    next(error);
  }
};

const getDocumentDetails = async (req, res, next) => {
  try {
    const { documentId } = req.params;
    if (!req.manager)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    const document = await Document.findOne({
      _id: documentId,
      organisation_id: req.manager.organisation_id,
    }).populate(
      "employee",
      "f_name l_name work_email personal_contact Under_manager",
    );
    if (!document)
      return next(
        Object.assign(new Error("Document not found"), { statusCode: 404 }),
      );
    if (
      document.employee.Under_manager.toString() !== req.manager._id.toString()
    )
      return next(
        Object.assign(new Error("Not authorized"), { statusCode: 403 }),
      );
    document.viewedByManager = true;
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
        viewedByManager: document.viewedByManager,
        employee: {
          id: document.employee._id,
          name: `${document.employee.f_name} ${document.employee.l_name}`,
          email: document.employee.work_email,
          contact: document.employee.personal_contact,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

const forgetpasswordloginbyotp = async (req, res, next) => {
  const { work_email } = req.body;
  if (!work_email)
    return next(
      Object.assign(new Error("Email is required"), { statusCode: 400 }),
    );
  const manager = await managermodel
    .findOne({ work_email })
    .select("_id f_name")
    .lean();
  if (!manager)
    return next(
      Object.assign(new Error("Manager not found"), { statusCode: 404 }),
    );
  const otp = generateOTP();
  await Promise.all([
    OtpModel.findOneAndUpdate(
      { email: work_email },
      { otp, createdAt: Date.now() },
      { upsert: true, new: true },
    ),
    sendEmail({
      to: work_email,
      subject: "Password Reset OTP",
      html: `<h2>Password Reset Request</h2><p>Your OTP is:</p><h1>${otp}</h1><p>This OTP will expire in 5 minutes.</p>`,
    }),
  ]);
  res.status(200).json({ message: "OTP sent to email" });
};

const verifyManagerOtp = async (req, res, next) => {
  const { work_email, otp } = req.body;
  if (!work_email || !otp)
    return next(
      Object.assign(new Error("Email and OTP are required"), {
        statusCode: 400,
      }),
    );
  const otpRecord = await OtpModel.findOne({ email: work_email });
  if (!otpRecord)
    return next(Object.assign(new Error("OTP not found"), { statusCode: 404 }));
  if (otpRecord.isExpired())
    return next(Object.assign(new Error("OTP expired"), { statusCode: 400 }));
  if (!otpRecord.compareOtp(otp))
    return next(Object.assign(new Error("Invalid OTP"), { statusCode: 400 }));
  const manager = await managermodel.findOne({ work_email });
  if (!manager)
    return next(
      Object.assign(new Error("Manager not found"), { statusCode: 404 }),
    );
  const token = jwt.sign(
    {
      managerid: manager._id,
      work_email: manager.work_email,
      role: manager.role,
    },
    process.env.JWT_SECRET,
    { expiresIn: "1d" },
  );
  res.cookie("token", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
  });
  const resetToken = jwt.sign(
    { work_email: manager.work_email },
    process.env.JWT_SECRET,
    { expiresIn: "15m" },
  );
  const link = `https://corporation24x7-hrms.onrender.com/manager/change-password?token=${resetToken}`;
  await Promise.all([
    sendEmail({
      to: manager.work_email,
      subject: "Optional Password Change",
      html: `<h2>Hello ${manager.f_name}</h2><p>Your OTP verification was successful.</p><p>If you want to change your password, click the link below:</p><a href="${link}">Change Password</a>`,
    }),
    OtpModel.deleteOne({ email: work_email }),
  ]);
  res
    .status(200)
    .json({
      message: "OTP verified. Login successful.",
      role: manager.role,
      token,
      passwordResetOptional: true,
    });
};

const showPasswordPageotp = (req, res) => {
  const token = req.query.token;
  res.send(
    `<h2>Set Your Password</h2><form action="/manager/resetManagerPassword" method="POST"><input type="hidden" name="token" value="${token}"/><input type="password" name="newPassword" placeholder="Enter new password" required/><button type="submit">Update Password</button></form>`,
  );
};

const resetManagerPassword = async (req, res, next) => {
  const { token, newPassword } = req.body;
  if (!token)
    return next(Object.assign(new Error("Token missing"), { statusCode: 401 }));
  if (!newPassword)
    return next(
      Object.assign(new Error("New password is required"), { statusCode: 400 }),
    );
  let decode;
  try {
    decode = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    return next(
      Object.assign(new Error("Invalid or expired token"), { statusCode: 400 }),
    );
  }
  const manager = await managermodel.findOne({ work_email: decode.work_email });
  if (!manager)
    return next(
      Object.assign(new Error("Manager not found"), { statusCode: 404 }),
    );
  manager.password = newPassword;
  await manager.save();
  res.send(
    `<h2>Password updated successfully</h2><p>You can now login with your new password.</p>`,
  );
};

const getmyleaves = async (req, res, next) => {
  try {
    if (!req.manager) {
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    }

    const leaves = await LeaveBalance.find({
      employee: req.manager._id,
      organisation_id: req.manager.organisation_id,
    }).lean();

    return res.status(200).json(leaves);
  } catch (error) {
    next(error);
  }
};

const getmyleavehistory = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const leave = await managerLeaveModel
    .find({
      manager: req.manager._id,
      organisation_id: req.manager.organisation_id,
    })
    .sort({ createdAt: -1 })
    .lean();

  const adminApproverIds = leave
    .filter((item) => item.approvedByModel === "Admin" && item.approvedBy)
    .map((item) => item.approvedBy);
  const coAdminApproverIds = new Set(
    (adminApproverIds.length
      ? await AdminModel.find({
          _id: { $in: adminApproverIds },
          organisation_id: req.manager.organisation_id,
          reporting_manager_model: "Admin",
        }).distinct("_id")
      : []
    ).map(String),
  );
  const leaveWithApproverRole = leave.map((item) => ({
    ...item,
    approvedByRoleLabel:
      item.approvedByModel === "Admin"
        ? coAdminApproverIds.has(String(item.approvedBy))
          ? "Co-Admin"
          : "Admin"
        : item.approvedByModel || null,
  }));

  res
    .status(200)
    .json({ success: true, count: leave.length, leave: leaveWithApproverRole });
};

const reviewtoemployee = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { employeeid } = req.body;
  if (!employeeid)
    return next(
      Object.assign(new Error("employeeid is required"), { statusCode: 400 }),
    );

  const manager = req.manager;
  const organisation_id = manager.organisation_id;
  const employee = await usermodel
    .findOne({ _id: employeeid, Under_manager: manager._id, organisation_id })
    .select("designation department")
    .lean();
  if (!employee)
    return next(
      Object.assign(new Error("Employee not found under your management"), {
        statusCode: 404,
      }),
    );

  try {
    const fields = buildReviewFields(req.body);

    const review = await createReviewOrThrow(
      Review,
      {
        organisation_id,
        reviewerRole: manager.role,
        reviewer: manager._id,
        reviewerRoleModel: "Manager",
        revieweeRole: "employee",
        reviewee: employee._id,
        revieweeRoleModel: "User",
        revieweeDepartment:
          fields.revieweeDepartment || employee.department || "",
        revieweeDesignation:
          fields.revieweeDesignation || employee.designation || "",
        ...fields,
      },
      "You have already reviewed this employee this month. You can submit again next month.",
    );
    res.status(201).json({ message: "Employee reviewed successfully", review });
  } catch (err) {
    next(err);
  }
};

// Manager reviewing a manager who reports to them (Manager -> Manager, per
// the same reporting_manager/reporting_manager_model hierarchy used for
// job assignment in utils/heirarchy.utils.js).
const reviewtosubmanager = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { managerid } = req.body;
  if (!managerid)
    return next(
      Object.assign(new Error("managerid is required"), { statusCode: 400 }),
    );

  const manager = req.manager;
  const organisation_id = manager.organisation_id;

  const subManager = await managermodel
    .findOne({
      _id: managerid,
      organisation_id,
      reporting_manager: manager._id,
      reporting_manager_model: "Manager",
    })
    .select("role designation department")
    .lean();
  if (!subManager)
    return next(
      Object.assign(new Error("Manager not found under your management"), {
        statusCode: 404,
      }),
    );

  try {
    const fields = buildReviewFields(req.body);

    const review = await createReviewOrThrow(
      Review,
      {
        organisation_id,
        reviewerRole: manager.role,
        reviewer: manager._id,
        reviewerRoleModel: "Manager",
        revieweeRole: subManager.role,
        reviewee: subManager._id,
        revieweeRoleModel: "Manager",
        revieweeDepartment:
          fields.revieweeDepartment || subManager.department || "",
        revieweeDesignation:
          fields.revieweeDesignation || subManager.designation || "",
        ...fields,
      },
      "You have already reviewed this manager this month.",
    );
    res.status(201).json({ message: "Manager reviewed successfully", review });
  } catch (err) {
    next(err);
  }
};

// Step 2 — a Manager, when they are the *reviewee* (reviewed by Admin or by
// the manager they report to), accepts or disputes that review.
const respondToMyReview = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const { reviewId, status, comment } = req.body;
  if (!reviewId)
    return next(
      Object.assign(new Error("reviewId is required"), { statusCode: 400 }),
    );

  try {
    const review = await respondToReviewAsReviewee(Review, {
      reviewId,
      revieweeId: req.manager._id,
      revieweeRoleModel: "Manager",
      organisation_id: req.manager.organisation_id,
      status,
      comment,
    });
    res
      .status(200)
      .json({ success: true, message: "Response recorded", review });
  } catch (err) {
    next(err);
  }
};

// Reviews visible to this Manager: everything they've given, plus every
// review for the employees/sub-managers under them.
const getMyTeamReviews = async (req, res, next) => {
  if (!req.manager)
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));

  const manager = req.manager;
  const organisation_id = manager.organisation_id;
  const { revieweeRoleModel, monthYear } = req.query;

  const [subManagers, employees] = await Promise.all([
    managermodel
      .find({
        organisation_id,
        reporting_manager: manager._id,
        reporting_manager_model: "Manager",
      })
      .select("_id")
      .lean(),
    usermodel
      .find({ organisation_id, Under_manager: manager._id })
      .select("_id")
      .lean(),
  ]);

  const revieweeIds = [
    manager._id,
    ...subManagers.map((m) => m._id),
    ...employees.map((u) => u._id),
  ];

  const filter = { organisation_id, reviewee: { $in: revieweeIds } };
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

const getme = async (req, res, next) => {
  if (!req.manager) {
    return next(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));
  }

  const manager = req.manager;
  const organisation_id = manager.organisation_id;

  const [leavebalance, reviews] = await Promise.all([
    LeaveBalance.find({ employee: manager._id, organisation_id }).lean(),
    Review.find({ reviewee: manager._id, organisation_id })
      .populate({
        path: "reviewer",
        select: "f_name l_name work_email role profile_image",
      })
      // Reviewee here is always this manager, but ReviewCard still reads
      // review.reviewee.f_name for the card title — without this the
      // frontend showed "Unknown" on every card in "My Review".
      .populate({
        path: "reviewee",
        select:
          "f_name l_name work_email role designation department profile_image",
      })
      .lean(),
  ]);

  // Resolve the actual reporting manager/admin, based on reporting_manager +
  // reporting_manager_model. Without this, the frontend has no way to show
  // who the manager actually reports to (previously it silently fell back
  // to rendering the logged-in manager's own details).
  let reportingManager = null;
  if (manager.reporting_manager && manager.reporting_manager_model) {
    const ReportingModel = {
      Manager: managermodel,
      Admin: AdminModel,
      SuperAdmin: SuperAdminModel,
    }[manager.reporting_manager_model];
    const rm = ReportingModel
      ? await ReportingModel.findById(manager.reporting_manager)
          .select("f_name l_name empid work_email email designation department role profile_image")
          .lean()
      : null;

    if (rm) {
      reportingManager = {
        _id: rm._id,
        f_name: rm.f_name,
        l_name: rm.l_name,
        empid: rm.empid,
        work_email: rm.work_email || rm.email,
        designation: rm.designation,
        department: rm.department,
        role:
          manager.reporting_manager_model === "Admin"
            ? "admin"
            : manager.reporting_manager_model === "SuperAdmin"
              ? "superadmin"
              : rm.role || "manager",
        profile_image: rm.profile_image,
        model: manager.reporting_manager_model,
      };
    }
  }

  res.status(200).json({ manager, leavebalance, reviews, reportingManager });
};

const editprofilemanager = async (req, res, next) => {
  try {
    if (!req.manager)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    const manager = req.manager;
    const PHONE_REGEX = /^[0-9]{10}$/;
    const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
    const ACCOUNT_REGEX = /^[0-9]{9,18}$/;
    const {
      personal_contact,
      e_contact,
      marital_status,
      profile_image,
      office_location,
      designation,
      gender,
      resume,
      aadhaar_card,
      pan_card,
      experience_letter,
      bank_name,
      account_holder_name,
      account_number,
      ifsc_code,
      date_of_joining,
      date_of_birth,
    } = req.body;
    let leaveUpdateRequired = false;
    if (date_of_joining !== undefined) {
      if (date_of_joining === null || date_of_joining === "") {
        manager.date_of_joining = null;
      } else {
        const parsedDOJ = new Date(date_of_joining);
        if (isNaN(parsedDOJ.getTime()))
          return next(
            Object.assign(new Error("Invalid date of joining"), {
              statusCode: 400,
            }),
          );
        manager.date_of_joining = parsedDOJ;
      }
    }
    if (date_of_birth !== undefined) {
      if (date_of_birth === null || date_of_birth === "") {
        manager.date_of_birth = null;
      } else {
        const parsedDOB = new Date(date_of_birth);
        if (isNaN(parsedDOB.getTime()))
          return next(
            Object.assign(new Error("Invalid date of birth"), {
              statusCode: 400,
            }),
          );
        if (parsedDOB > new Date())
          return next(
            Object.assign(new Error("Date of birth cannot be in the future"), {
              statusCode: 400,
            }),
          );
        manager.date_of_birth = parsedDOB;
      }
    }
    if (personal_contact !== undefined) {
      if (
        typeof personal_contact !== "string" ||
        !PHONE_REGEX.test(personal_contact)
      )
        return next(
          Object.assign(
            new Error("Phone number must be a valid 10-digit number"),
            { statusCode: 400 },
          ),
        );
      manager.personal_contact = personal_contact;
    }
    if (e_contact !== undefined) {
      if (typeof e_contact !== "string" || !PHONE_REGEX.test(e_contact))
        return next(
          Object.assign(
            new Error("Emergency contact must be a valid 10-digit number"),
            { statusCode: 400 },
          ),
        );
      manager.e_contact = e_contact;
    }
    if (designation !== undefined) manager.designation = designation;
    if (gender !== undefined) {
      if (!["male", "female"].includes(gender))
        return next(
          Object.assign(new Error("Invalid gender"), { statusCode: 400 }),
        );
      if (gender !== manager.gender) {
        leaveUpdateRequired = true;
        manager.gender = gender;
      }
    }
    if (marital_status !== undefined) {
      if (!["single", "married", "divorced"].includes(marital_status))
        return next(
          Object.assign(new Error("Invalid marital status"), {
            statusCode: 400,
          }),
        );
      if (marital_status !== manager.marital_status) {
        leaveUpdateRequired = true;
        manager.marital_status = marital_status;
      }
    }
    if (office_location !== undefined) {
      if (
        typeof office_location !== "string" ||
        !office_location.trim() ||
        office_location.trim().length > 100
      )
        return next(
          Object.assign(new Error("Office location must be a valid"), {
            statusCode: 400,
          }),
        );
      manager.office_location = office_location.trim();
    }
    if (profile_image !== undefined) {
      if (typeof profile_image !== "string")
        return next(
          Object.assign(new Error("Profile image must be a string"), {
            statusCode: 400,
          }),
        );
      if (
        profile_image === "" ||
        profile_image === manager.profile_image ||
        profile_image.includes("api.dicebear.com")
      ) {
        manager.profile_image = profile_image;
      } else
        return next(
          Object.assign(new Error("Invalid avatar format"), {
            statusCode: 400,
          }),
        );
    }
    if (resume !== undefined) {
      if (typeof resume !== "string")
        return next(
          Object.assign(new Error("Resume must be a string"), {
            statusCode: 400,
          }),
        );
      manager.resume = resume;
    }
    if (aadhaar_card !== undefined) {
      if (typeof aadhaar_card !== "string")
        return next(
          Object.assign(new Error("Aadhaar card must be a string"), {
            statusCode: 400,
          }),
        );
      manager.aadhaar_card = aadhaar_card;
    }
    if (pan_card !== undefined) {
      if (typeof pan_card !== "string")
        return next(
          Object.assign(new Error("PAN card must be a string"), {
            statusCode: 400,
          }),
        );
      manager.pan_card = pan_card;
    }
    if (experience_letter !== undefined) {
      if (typeof experience_letter !== "string")
        return next(
          Object.assign(new Error("Experience letter must be a string"), {
            statusCode: 400,
          }),
        );
      manager.experience_letter = experience_letter;
    }
    if (bank_name !== undefined) {
      if (typeof bank_name !== "string" || bank_name.length > 100)
        return next(
          Object.assign(new Error("Invalid bank name"), { statusCode: 400 }),
        );
      manager.bank_name = bank_name.trim();
    }
    if (account_holder_name !== undefined) {
      if (
        typeof account_holder_name !== "string" ||
        !account_holder_name.trim() ||
        account_holder_name.length > 100
      )
        return next(
          Object.assign(new Error("Invalid account holder name"), {
            statusCode: 400,
          }),
        );
      manager.account_holder_name = account_holder_name.trim();
    }
    if (account_number !== undefined) {
      if (
        typeof account_number !== "string" ||
        !ACCOUNT_REGEX.test(account_number)
      )
        return next(
          Object.assign(new Error("Invalid account number"), {
            statusCode: 400,
          }),
        );
      manager.account_number = account_number;
    }
    if (ifsc_code !== undefined) {
      if (
        typeof ifsc_code !== "string" ||
        !IFSC_REGEX.test(ifsc_code.toUpperCase())
      )
        return next(
          Object.assign(new Error("Invalid IFSC code"), { statusCode: 400 }),
        );
      manager.ifsc_code = ifsc_code.toUpperCase();
    }
    manager.updatedAt = Date.now();
    await manager.save();
    if (leaveUpdateRequired) {
      const ML =
        manager.gender === "female" && manager.marital_status === "married"
          ? 182
          : 0;
      const PL =
        manager.gender === "male" && manager.marital_status === "married"
          ? 7
          : 0;
      await LeaveBalance.findOneAndUpdate(
        { employee: manager._id, organisation_id: manager.organisation_id },
        { $set: { ML, PL } },
      );
    }
    res.status(200).json({
      success: true,
      message: "Manager profile updated successfully",
      manager: {
        _id: manager._id,
        f_name: manager.f_name,
        l_name: manager.l_name,
        work_email: manager.work_email,
        personal_contact: manager.personal_contact,
        e_contact: manager.e_contact,
        gender: manager.gender,
        marital_status: manager.marital_status,
        office_location: manager.office_location,
        designation: manager.designation,
        profile_image: manager.profile_image,
        role: manager.role,
        resume: manager.resume,
        aadhaar_card: manager.aadhaar_card,
        pan_card: manager.pan_card,
        experience_letter: manager.experience_letter,
        bank_name: manager.bank_name,
        account_holder_name: manager.account_holder_name,
        account_number: manager.account_number,
        ifsc_code: manager.ifsc_code,
        date_of_joining: manager.date_of_joining,
        date_of_birth: manager.date_of_birth,
      },
    });
    invalidateUserCache(manager._id);
  } catch (error) {
    return next(Object.assign(new Error(error.message), { statusCode: 500 }));
  }
};

const changepassword = async (req, res, next) => {
  try {
    const managerId = req.manager.id;
    const { oldPassword, newPassword } = req.body;
    if (!oldPassword || !newPassword)
      return res.status(400).json({ message: "All fields are required" });
    const manager = await managermodel.findById(managerId);
    if (!manager) return res.status(404).json({ message: "Manager not found" });
    const isMatch = await manager.isValidPassword(oldPassword);
    if (!isMatch)
      return res.status(400).json({ message: "Old password is incorrect" });
    manager.password = newPassword;
    await manager.save();
    res.status(200).json({ message: "Password updated successfully" });
  } catch (error) {
    next(error);
  }
};

const getattendance = async (req, res, next) => {
  try {
    if (!req.manager)
      return next(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
    const attendance = await Attendance.find({
      employee: req.manager._id,
      organisation_id: req.manager.organisation_id,
    })
      .sort({ createdAt: -1 })
      .lean();
    res
      .status(200)
      .json({ success: true, count: attendance.length, attendance });
  } catch (error) {
    next(error);
  }
};

const managerSubmitTicket = async (req, res, next) => {
  try {
    const {
      type,
      category,
      subCategory,
      title,
      description,
      incidentDate,
      incidentLocation,
      witnessNames,
      severity,
      isAnonymous,
      againstId,
      againstModel,
      attachments,
    } = req.body;
    if (!req.manager)
      return res.status(401).json({ message: "Not authenticated" });
    const ticket = await Ticket.create({
      organisation_id: req.manager.organisation_id,
      type,
      category,
      subCategory,
      title,
      description,
      incidentDate,
      incidentLocation,
      witnessNames: witnessNames || [],
      severity: severity || "medium",
      isAnonymous: isAnonymous || false,
      submittedBy: isAnonymous ? null : req.manager._id,
      submitterModel: isAnonymous ? null : "Manager",
      submitterDept: req.manager.department,
      submitterRole: "manager",
      against: againstId || undefined,
      againstModel: againstModel || undefined,
      attachments: attachments || [],
    });
    res.status(201).json({
      success: true,
      message: "Ticket submitted successfully.",
      ticket: {
        ticketNumber: ticket.ticketNumber,
        type: ticket.type,
        status: ticket.status,
        slaDeadline: ticket.slaDeadline,
        confidentialityLevel: ticket.confidentialityLevel,
      },
    });
  } catch (err) {
    next(err);
  }
};

const managerGetMyTickets = async (req, res, next) => {
  try {
    if (!req.manager)
      return res.status(401).json({ message: "Not authenticated" });
    const tickets = await Ticket.find({
      submittedBy: req.manager._id,
      organisation_id: req.manager.organisation_id,
      isDeleted: false,
    })
      .select("-timeline -internalNotes -statusHistory")
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, count: tickets.length, tickets });
  } catch (err) {
    next(err);
  }
};

const managerRateTicket = async (req, res, next) => {
  try {
    const { ticketNumber } = req.params;
    const { rating, feedback } = req.body;
    if (!req.manager)
      return res.status(401).json({ message: "Not authenticated" });
    const ticket = await Ticket.findOne({
      ticketNumber,
      submittedBy: req.manager._id,
      organisation_id: req.manager.organisation_id,
    });
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    if (!["resolved", "closed"].includes(ticket.status))
      return res
        .status(400)
        .json({ message: "Can only rate resolved or closed tickets" });
    if (ticket.submitterRating)
      return res
        .status(400)
        .json({ message: "You have already rated this ticket" });
    ticket.submitterRating = rating;
    ticket.submitterFeedback = feedback;
    ticket.ratedAt = new Date();
    ticket.timeline.push({
      action: "rating_submitted",
      note: `Submitter rated resolution ${rating}/5.`,
      byModel: "System",
      byName: "Submitter",
    });
    await ticket.save();
    res.json({ success: true, message: "Rating submitted. Thank you." });
  } catch (err) {
    next(err);
  }
};

const managerGetTicketDetail = async (req, res, next) => {
  try {
    const { ticketNumber } = req.params;
    if (!req.manager)
      return res.status(401).json({ message: "Not authenticated" });
    const ticket = await Ticket.findOne({
      ticketNumber,
      submittedBy: req.manager._id,
      organisation_id: req.manager.organisation_id,
      isDeleted: false,
    })
      .populate(
        "submittedBy",
        "f_name l_name work_email department designation",
      )
      .populate("against", "f_name l_name work_email department designation")
      .select("-internalNotes")
      .lean();
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    res.json({ success: true, ticket });
  } catch (err) {
    next(err);
  }
};

// Walks up a manager's reporting chain (manager -> manager -> ... -> admin)
// to find the specific Admin they ultimately report to. Guards against cycles.
const resolveManagerRootAdmin = (managers, admins, startManagerId) => {
  let current = managers.find(
    (m) => m._id.toString() === startManagerId.toString(),
  );
  const visited = new Set();

  while (current && current.reporting_manager) {
    const key = current._id.toString();
    if (visited.has(key)) return null; // cycle guard
    visited.add(key);

    if (current.reporting_manager_model === "Admin") {
      return (
        admins.find(
          (a) => a._id.toString() === current.reporting_manager.toString(),
        ) || null
      );
    }

    if (current.reporting_manager_model === "Manager") {
      current = managers.find(
        (m) => m._id.toString() === current.reporting_manager.toString(),
      );
    } else {
      return null;
    }
  }

  return null;
};

const getOrgInfoForManager = async (req, res, next) => {
  try {
    if (!req.manager) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const manager = await managermodel
      .findById(req.manager._id)
      .select(
        "f_name l_name empid work_email designation department office_location organisation_id profile_image",
      )
      .lean();

    if (!manager) {
      return res.status(404).json({
        success: false,
        message: "Manager not found",
      });
    }

    let organisation_id = manager.organisation_id;

    let superAdmin = await SuperAdminModel.findById(organisation_id)
      .select("f_name l_name email organisation_name profile_image")
      .lean();

    if (!superAdmin) {
      const admin = await AdminModel.findOne({ organisation_id })
        .select("organisation_id")
        .lean();

      if (admin?.organisation_id) {
        organisation_id = admin.organisation_id;

        superAdmin = await SuperAdminModel.findById(organisation_id)
          .select("f_name l_name email organisation_name profile_image")
          .lean();
      }
    }

    if (!superAdmin) {
      const domain = manager.work_email.split("@")[1];

      superAdmin = await SuperAdminModel.findOne({
        company_domain: domain,
      })
        .select("f_name l_name email organisation_name profile_image")
        .lean();

      if (superAdmin) {
        organisation_id = superAdmin._id;

        // FIXED HERE
        await managermodel.updateOne(
          { _id: manager._id },
          {
            $set: {
              organisation_id: superAdmin._id,
            },
          },
        );
      }
    }

    if (!superAdmin) {
      return res.status(404).json({
        success: false,
        message: "Organisation not found",
      });
    }

    // only people who are currently working (terminated / fired / resigned are excluded)
    const WORKING = { $in: ["working", null] };
    // Send manager reporting fields so the organization chart can preserve role hierarchy.
    const [admins, managers, employees] = await Promise.all([
      AdminModel.find({ organisation_id, working_status: WORKING })
        .select(
          "empid f_name l_name work_email designation department office_location role reporting_manager reporting_manager_model profile_image",
        )
        .lean(),
      managermodel
        .find({ organisation_id, working_status: WORKING })
        .select(
          "empid f_name l_name work_email designation department office_location role reporting_manager reporting_manager_model profile_image",
        )
        .lean(),
      usermodel
        .find({ organisation_id, working_status: WORKING })
        .select(
          "empid f_name l_name work_email designation department office_location Under_manager profile_image employeeType teamLeadId",
        )
        .lean(),
    ]);

    return res.status(200).json({
      success: true,
      organisation_id,
      organisation_name: superAdmin.organisation_name || "",
      organisation_logo: superAdmin.profile_image || null,
      super_admin: superAdmin
        ? {
            id: superAdmin._id,
            f_name: superAdmin.f_name,
            l_name: superAdmin.l_name,
            name: `${superAdmin.f_name} ${superAdmin.l_name}`,
            email: superAdmin.email,
            profile_image: superAdmin.profile_image || null,
          }
        : null,
      current_manager: {
        id: manager._id,
        name: `${manager.f_name} ${manager.l_name}`,
        empid: manager.empid,
        email: manager.work_email,
        designation: manager.designation,
        department: manager.department,
        office_location: manager.office_location,
        profile_image: manager.profile_image || null,
      },
      currentManagerId: req.manager._id,
      admins,
      managers,
      employees,
    });
  } catch (error) {
    next(error);
  }
};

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
      profile_image: mgr.profile_image || null,
      _raw: mgr,
      employees: employees
        .filter((emp) => emp.Under_manager?.toString() === mgr._id.toString())
        .map((emp) => ({
          id: emp._id,
          name: `${emp.f_name} ${emp.l_name}`,
          email: emp.work_email,
          designation: emp.designation,
          department: emp.department,
          profile_image: emp.profile_image || null,
          isCurrentUser: false,
        })),
      subManagers: buildManagerTree(managers, mgr._id, "Manager", employees),
    }));
};

const buildManagerTreeWithCurrentFlags = (
  managers,
  parentId,
  parentModel,
  employees,
  currentManagerId,
  currentEmployeeId,
) => {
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
      empid: mgr.empid,
      email: mgr.work_email,
      designation: mgr.designation,
      department: mgr.department,
      office_location: mgr.office_location,
      profile_image: mgr.profile_image || null,
      isCurrentManager: currentManagerId
        ? mgr._id.toString() === currentManagerId.toString()
        : false,
      isCurrentUserManager: currentEmployeeId
        ? employees.some(
            (e) =>
              e.Under_manager?.toString() === mgr._id.toString() &&
              e._id.toString() === currentEmployeeId.toString(),
          )
        : false,
      employees: employees
        .filter((emp) => emp.Under_manager?.toString() === mgr._id.toString())
        .map((emp) => ({
          id: emp._id,
          name: `${emp.f_name} ${emp.l_name}`,
          empid: emp.empid,
          email: emp.work_email,
          designation: emp.designation,
          department: emp.department,
          profile_image: emp.profile_image || null,
          isCurrentUser: currentEmployeeId
            ? emp._id.toString() === currentEmployeeId.toString()
            : false,
        })),
      subManagers: buildManagerTreeWithCurrentFlags(
        managers,
        mgr._id,
        "Manager",
        employees,
        currentManagerId,
        currentEmployeeId,
      ),
    }));
};

module.exports = {
  verifyManagerEmail,
  managerlogin,
  managerlogout,
  showPasswordPage,
  managerFirstLoginPasswordChange,
  managerUpdatePassword,
  userunderme,
  getSubManagers,
  viewallleaves,
  acceptleaverequest,
  rejectleaverequest,
  forwardedtoreportingmanager,
  acceptforwardedleave,
  rejectforwardedleave,
  showannouncements,
  particularannouncement,
  getAllExpenseDocuments,
  getAllPersonalDocuments,
  getDocumentDetails,
  forgetpasswordloginbyotp,
  showPasswordPageotp,
  verifyManagerOtp,
  resetManagerPassword,
  getmyleaves,
  applyleavem,
  editleavem,
  deleteleavem,
  reviewtoemployee,
  reviewtosubmanager,
  respondToMyReview,
  getMyTeamReviews,
  getme,
  changepassword,
  editprofilemanager,
  getattendance,
  managerSubmitTicket,
  managerGetMyTickets,
  managerRateTicket,
  managerGetTicketDetail,
  getOrgInfoForManager,
  getforwardedleaves,
  forwardLeaveUpChain,
  getmyleavehistory,
};