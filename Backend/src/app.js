const express = require("express");
const cookieparser = require("cookie-parser");
const morgan = require("morgan");
const cors = require("cors");
const compression = require("compression");
const allowedOrigins = require("../config/allowedOrigins");
const realtimeEmit = require("../middleware/realtime/realtimeEmit.middleware");
const { dpdpMask } = require("../middleware/security/dpdp.middleware");
const requestMonitor = require("../middleware/errorhandling/requestmonitor.middleware");

require("../automatic/autoelcredit");
require("../automatic/timerautopause");
require("../automatic/Timesheetescalation");
require("../automatic/Timesheetfixautoforward"); // timesheet fix requests: auto-forward after 7 days
require("../automatic/Requestescalation"); // leave, WFH, reimbursement & overtime auto-escalation after 7 days (never into SuperAdmin)
require("../automatic/Timesheetreminders");
require("../automatic/Birthdaynotify");
require("../automatic/Noticeperiodautoexit");
require("../automatic/fieldOperationsRetention");
require("../automatic/Subscriptionexpiryreminder");
require("../automatic/Offerlifecycle");
require("../automatic/Contractorlifecycle");
require("../automatic/Trainingreminders");
require("../automatic/Featurelaunchnotify");
require("../automatic/Hourlyleavesync");
require("../automatic/Healthmonitor"); // health checks + alert mails
require("../automatic/Meetingreminders");
require("../automatic/Meetingactionreminders");
require("../automatic/Chatjobs"); // scheduled chat messages + disappearing messages
require("../automatic/Gamificationjobs"); // rewards: seasons, celebrations, weekly/monthly winners
const { catchUpMissedRuns } = require("../automatic/Marknoshowabsent");
catchUpMissedRuns().catch((err) =>
  console.error("[Startup] catchUpMissedRuns failed:", err.message),
);

// Same reasoning as catchUpMissedRuns above: if the nightly 2 AM reconcile
// cron was missed (server asleep/restarting), also do one recompute pass
// on boot so a missed night doesn't leave stale numbers until the next
// scheduled run.
const { recomputeSummaries } = require("../automatic/Nightlyreconcile");
recomputeSummaries(true).catch((err) =>
  console.error("[Startup] recomputeSummaries failed:", err.message),
);

const app = express();

app.enable("trust proxy");

app.use((req, res, next) => {
  if (
    req.hostname === "localhost" ||
    req.hostname === "146.101.46.205" ||
    req.method === "OPTIONS" ||
    req.secure
  ) {
    return next();
  }
  res.redirect(`https://${req.headers.host}${req.url}`);
});

app.use(morgan("dev"));
app.use(requestMonitor); // reports every 5xx by mail
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(cookieparser());
// Per-tab sessions: a browser tab may send its OWN login token in X-Tab-Token.
// It wins over the shared "token" cookie, so two accounts can be logged in at
// the same time in different tabs of one browser (every auth middleware reads
// req.cookies.token, so this single line covers all of them).
app.use((req, _res, next) => {
  const tabToken = req.headers["x-tab-token"];
  if (
    typeof tabToken === "string" &&
    tabToken.length > 20 &&
    tabToken.length < 4096
  ) {
    req.cookies = req.cookies || {};
    req.cookies.token = tabToken;
  }
  next();
});
app.use(compression());

const corsOptions = {
  origin: allowedOrigins,
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Tab-Token",
    "X-Dpdp-Token",
  ],
  exposedHeaders: ["X-Dpdp-Masked"],
};

app.use(cors(corsOptions));

// Socket.IO: after any successful write, tell the org's connected clients which
// module changed so their lists refresh live (see middleware/realtime).
app.use(realtimeEmit);
app.use(dpdpMask);

const adminrouter = require("../routes/adminroutes");
const managerrouter = require("../routes/managerroutes");
const userrouter = require("../routes/userroutes");
const attendancerouter = require("../routes/attendanceroutes");
const superadminrouter = require("../routes/superadmin.route");
const ticketroute = require("../routes/ticket.routes");
const recruitmentroute = require("../routes/Recruitment.route");
const wfhroute = require("../routes/wfh.routes");
const approvalFlowRoute = require("../routes/approvalFlow.route");
const permissionroute = require("../routes/permission.route");
const timesheetroute = require("../routes/timesheet.route");
const kioskrouter = require("../routes/kiosk.routes");
const faceattendancerouter = require("../routes/faceattendance.routes");
const shiftrouter = require("../routes/shift.routes");
const departmentrouter = require("../routes/department.routes");
const holidaypolicyrouter = require("../routes/holidaypolicy.route");
const unifiedauthrouter = require("../routes/Unified.auth.route");
const payrollrouter = require("../routes/payroll.route");
const payrollpolicyrouter = require("../routes/payrollpolicy.route");
const fnfrouter = require("../routes/Fnf.route");
const reimbursementrouter = require("../routes/reimbursement.route");
const notificationrouter = require("../routes/Notification.routes");
const reviewrouter = require("../routes/review.route");
const analyticsrouter = require("../routes/Analytics.route");
const planFeatureRouter = require("../routes/planFeature.route");
const selfServiceRouter = require("../routes/selfService.route");
const fieldOperationsRouter = require("../routes/fieldOperations.route");
const singleSignInRouter = require("../routes/SingleSignIn.routes");
const ssoRouter = require("../routes/Sso.routes");
const attendanceSettingsRouter = require("../routes/AttendanceSettings.routes");
const policyrouter = require("../routes/policy.route");
const trainingRouter = require("../routes/training.routes");
const overtimeRouter = require("../routes/overtime.routes");
const orgTeamRouter = require("../routes/orgteam.routes");
const reportsRouter = require("../reports/reports.router");
const chatRouter = require("../routes/chat.routes");
const meetingRouter = require("../routes/meeting.routes");
const gamificationRouter = require("../routes/gamification.route");
const dpdprouter = require("../routes/dpdp.route");
const errorhandler = require("../middleware/errorhandling/errorhandling.middleware");

app.use("/dpdp", dpdprouter);
app.use("/auth", unifiedauthrouter);
app.use("/auth/sso", ssoRouter);
app.use("/admin", adminrouter);
app.use("/manager", managerrouter);
app.use("/user", userrouter);
app.use("/contractor", require("../routes/contractor.route"));
app.use("/attendance", attendancerouter);
app.use("/superadmin", superadminrouter);
app.use("/ticket", ticketroute);
app.use("/recruitment", recruitmentroute);
app.use("/wfh", wfhroute);
app.use("/regularization", require("../routes/regularization.routes"));
app.use("/service-requests", require("../routes/serviceRequest.routes"));
app.use("/approval-flow", approvalFlowRoute);
app.use("/permission", permissionroute);
app.use("/timesheet", timesheetroute);
app.use("/kiosk", kioskrouter);
app.use("/faceattendance", faceattendancerouter);
app.use("/admin", shiftrouter);
app.use("/admin", departmentrouter);
app.use("/admin/holiday-policy", holidaypolicyrouter); // was: app.use('/admin', holidaypolicyrouter);
app.use("/superadmin", shiftrouter);
app.use("/superadmin", departmentrouter);
app.use("/superadmin/", holidaypolicyrouter); // was: app.use('/superadmin', holidaypolicyrouter);
app.use("/admin/payroll", payrollrouter);
app.use("/admin/payroll", payrollpolicyrouter);
app.use("/superadmin/payroll", payrollrouter);
app.use("/superadmin/payroll", payrollpolicyrouter);
app.use("/admin/payroll/fnf", fnfrouter);
app.use("/superadmin/payroll/fnf", fnfrouter);
app.use("/reimbursement", reimbursementrouter);
app.use("/notifications", notificationrouter);
app.use("/review", reviewrouter);
app.use("/plan-features", planFeatureRouter);
app.use("/self-service", selfServiceRouter);
app.use("/field-operations", fieldOperationsRouter);
app.use("/single-sign-in", singleSignInRouter);
app.use("/attendance-settings", attendanceSettingsRouter);
app.use("/admin/analytics", analyticsrouter);
app.use("/superadmin/analytics", analyticsrouter);
// TorchX Policy — Policy Management (create/publish/report for
// SuperAdmin+Admin under /policy/manage, viewer+acknowledgement for every
// role under /policy/me). See routes/policy.route.js.
app.use("/policy", policyrouter);
app.use("/training", trainingRouter);
app.use("/overtime", overtimeRouter);
app.use("/org-teams", orgTeamRouter);
// Reports & Analytics (see reports/). Auth + permission + tenant scope are enforced inside the router.
app.use("/reports", reportsRouter);
// Chat (1:1 + groups), voice/video call history + ICE config, and meeting scheduling.
// Live messaging and call signalling run over Socket.IO (config/chatSocket.js).
app.use("/chat", chatRouter);
app.use("/chatbot", require("../chatbot/routes/chatbot.routes"));
app.use("/meetings", meetingRouter);
// Rewards & Gamification: XP, levels, badges, quests, streaks, leaderboards, kudos, store, seasons.
app.use("/gamification", gamificationRouter);

app.get("/favicon.ico", (req, res) => res.status(204).end());

app.use((req, res, next) => {
  const err = new Error(`Cannot find ${req.originalUrl}`);
  err.statusCode = 404;
  next(err);
});

app.use(errorhandler);

module.exports = app;
