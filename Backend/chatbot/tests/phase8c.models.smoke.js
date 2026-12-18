const assert = require("node:assert");
const mongoose = require("mongoose");

const Ticket = require("../../Models/ticket.model");
const User = require("../../Models/user.model");
const Timesheet = require("../../Models/Timesheet.model");
const TimeLog = require("../../Models/Timelog.model");
const { createTicketWriter } = require("../tools/tickets/ticketWriter");
const { createTimesheetWriter } = require("../tools/timesheet/timesheetWriter");
const { KIND_CATEGORIES, OPEN_STATUSES, ALL_CATEGORIES } = require("../tools/tickets/common");

const id = () => new mongoose.Types.ObjectId();
const ctx = { userId: String(id()), orgId: String(id()) };
const fields = [];

const query = (Model, rows = []) => (filter) => {
  Model.find(filter).cast(Model);
  const chain = {
    select: (s) => {
      fields.push(...s.split(" ").map((f) => [Model, f]));
      return chain;
    },
    sort: () => chain,
    limit: () => chain,
    lean: async () => rows,
  };
  return chain;
};

(async () => {
  const created = [];
  const TicketStub = {
    find: query(Ticket, [{ ticketNumber: "HRMS-CMPL-2026-0001", title: "Laptop slow hai", status: "open" }]),
    create: async (doc) => {
      const d = new Ticket(doc);
      await d.validate();
      created.push(d);
      return { ticketNumber: "X", type: d.type, status: d.status, slaDeadline: null };
    },
  };
  const UserStub = { findOne: query(User, null) };
  UserStub.findOne = (filter) => {
    User.find(filter).cast(User);
    return { select: (s) => { fields.push(...s.split(" ").map((f) => [User, f])); return { lean: async () => ({ department: "Engineering" }) }; } };
  };

  const tw = createTicketWriter({ models: { Ticket: TicketStub, User: UserStub } });
  const dup = await tw.findOpenDuplicate(ctx, { type: "complaint", title: "laptop SLOW hai!" });
  assert.strictEqual(dup.ticketNumber, "HRMS-CMPL-2026-0001");
  assert.strictEqual(await tw.findOpenDuplicate(ctx, { type: "complaint", title: "kuch aur" }), null);

  const cases = [];
  Object.entries(KIND_CATEGORIES).forEach(([type, cats]) => cats.forEach((category) => cases.push({ type, category })));
  for (const c of cases) {
    await tw.createTicket(ctx, { ...c, title: "Test title", description: "Test description text", anonymous: false });
  }
  await tw.createTicket(ctx, { type: "suggestion", category: "process_improvement", title: "Anon title", description: "Anon description text", anonymous: true });
  assert.strictEqual(created.length, cases.length + 1);
  assert.ok(created.every((d) => d.severity === "medium" && d.submitterRole === "employee" && d.status === "open"));
  assert.strictEqual(created[created.length - 1].submittedBy, null);
  assert.strictEqual(created[created.length - 1].isAnonymous, true);
  KIND_CATEGORIES.complaint.concat(KIND_CATEGORIES.suggestion, KIND_CATEGORIES.grievance).forEach((c) => assert.ok(ALL_CATEGORIES.includes(c), c));
  const enumValues = Ticket.schema.path("category").enumValues;
  ALL_CATEGORIES.forEach((c) => assert.ok(enumValues.includes(c), `category ${c}`));
  const statusEnum = Ticket.schema.path("status").enumValues;
  OPEN_STATUSES.forEach((s) => assert.ok(statusEnum.includes(s), `status ${s}`));

  const bounds = (key) => {
    const start = new Date(`${key}T00:00:00+05:30`);
    return { start, end: new Date(start.getTime() + 7 * 86400000) };
  };
  const logs = [{ duration_minutes: 480, overtime_minutes: 0 }, { duration_minutes: 120, overtime_minutes: 30 }];
  const TimeLogStub = { find: query(TimeLog, logs) };
  const TimesheetStub = { findOne: query(Timesheet, { status: "pending_manager" }) };
  TimesheetStub.findOne = (filter) => {
    Timesheet.find(filter).cast(Timesheet);
    return { select: (s) => { fields.push(...s.split(" ").map((f) => [Timesheet, f])); return { lean: async () => ({ status: "pending_manager" }) }; } };
  };
  const sw = createTimesheetWriter({ models: { Timesheet: TimesheetStub, TimeLog: TimeLogStub }, utils: { getWeekBounds: bounds } });
  const state = await sw.weekState(ctx, "2026-12-14");
  assert.deepStrictEqual(state, { existingStatus: "pending_manager", draftCount: 2, totalMinutes: 600, overtimeMinutes: 30 });

  const sheet = new Timesheet({ organisation_id: id(), owner: id(), owner_model: "User", week_start: new Date(), week_end: new Date(), status: "pending_manager", currentHandler: id(), currentHandlerModel: "Manager", total_minutes: 600, working_minutes: 570, overtime_minutes: 30, submitted_at: new Date() });
  await sheet.validate();
  ["draft", "pending_manager", "pending_reporting_manager", "pending_coadmin", "pending_admin", "pending_superadmin", "approved", "rejected"].forEach((s) => assert.ok(Timesheet.schema.path("status").enumValues.includes(s), s));
  assert.deepStrictEqual(TimeLog.schema.path("status").enumValues.filter((s) => ["draft", "submitted", "approved"].includes(s)).length, 3);

  fields.forEach(([Model, f]) => assert.ok(Model.schema.path(f), `${Model.modelName}.${f}`));
  console.log("phase8c models smoke: OK");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
