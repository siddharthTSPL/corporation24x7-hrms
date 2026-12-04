const assert = require("node:assert/strict");
const test = require("node:test");

const Timesheet = require("../../Models/Timesheet.model");
const Manager = require("../../Models/manager.model");
const User = require("../../Models/user.model");
const Admin = require("../../Models/Admin.model");
const TimesheetNotificationSettings = require("../../Models/Timesheetnotificationsettings.model");
const Notification = require("../../Models/Notification.model");
const {
  notifyTimesheetPending,
  notifyTimesheetDecision,
} = require("../Timesheetnotify.utils");

const query = (value) => ({
  select() {
    return this;
  },
  lean: async () => value,
});

const setupMocks = (t, timesheet, { owner, approver }) => {
  const originals = [
    [Timesheet, "findById"],
    [TimesheetNotificationSettings, "findOne"],
    [Manager, "findOne"],
    [User, "findOne"],
    [Admin, "findOne"],
    [Notification, "create"],
  ].map(([model, method]) => [model, method, model[method]]);

  t.after(() => {
    originals.forEach(([model, method, original]) => {
      model[method] = original;
    });
  });

  const notifications = [];
  Timesheet.findById = () => query(timesheet);
  TimesheetNotificationSettings.findOne = () =>
    query({ alerts: { approver_on_submit: true, decision_to_employee: true } });
  Manager.findOne = () => query(approver);
  User.findOne = () => query(owner);
  Admin.findOne = () => query(null);
  Notification.create = async (notification) => {
    notifications.push(notification);
    return notification;
  };

  return notifications;
};

const baseTimesheet = {
  _id: "timesheet-1",
  organisation_id: "org-1",
  owner: "employee-1",
  owner_model: "User",
  currentHandler: "senior-manager-1",
  currentHandlerModel: "Manager",
  status: "pending_reporting_manager",
  week_start: new Date("2026-11-30T00:00:00.000Z"),
  week_end: new Date("2026-12-07T00:00:00.000Z"),
  total_minutes: 480,
  submitted_at: new Date("2026-12-01T00:00:00.000Z"),
  handlerChain: ["manager-1"],
};

const employee = {
  f_name: "Rahul",
  l_name: "Sharma",
  work_email: "",
  working_status: "working",
};

const seniorManager = {
  f_name: "Priya",
  l_name: "Verma",
  role: "senior_manager",
  work_email: "",
  working_status: "working",
};

test("sends an in-app pending alert to a Senior Manager without requiring email", async (t) => {
  const notifications = setupMocks(t, baseTimesheet, {
    owner: employee,
    approver: seniorManager,
  });

  await notifyTimesheetPending({ timesheetId: baseTimesheet._id });

  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].recipientModel, "Manager");
  assert.equal(notifications[0].recipient, baseTimesheet.currentHandler);
  assert.equal(notifications[0].title, "Timesheet Awaiting Approval");
  assert.equal(notifications[0].link, "/manager-timesheet");
  assert.equal(notifications[0].meta.event, "submitted");
});

test("sends the rejection reason to the employee in-app notification", async (t) => {
  const rejectedTimesheet = {
    ...baseTimesheet,
    status: "rejected",
    currentHandler: null,
    currentHandlerModel: null,
    rejected_by: "senior-manager-1",
    rejected_by_model: "Manager",
    remarks: "Please correct the logged hours.",
  };
  const notifications = setupMocks(t, rejectedTimesheet, {
    owner: employee,
    approver: seniorManager,
  });

  await notifyTimesheetDecision({ timesheetId: rejectedTimesheet._id });

  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].recipientModel, "User");
  assert.equal(notifications[0].title, "Timesheet Rejected");
  assert.match(notifications[0].message, /Please correct the logged hours\./);
  assert.equal(notifications[0].link, "/employee-timesheet");
});
