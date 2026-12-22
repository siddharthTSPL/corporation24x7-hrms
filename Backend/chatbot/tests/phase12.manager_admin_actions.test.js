const test = require("node:test");
const assert = require("node:assert");
const { createWfhWriter } = require("../tools/wfh/wfhWriter");
const { createLeaveWriter } = require("../tools/leave/leaveWriter");
const { createTicketWriter } = require("../tools/tickets/ticketWriter");

const ctx = (role) => ({ userId: "p1", orgId: "o1", role });
const found = (row) => ({ findOne: () => ({ select: () => ({ lean: async () => row }) }) });

const wfhSetup = ({ direct = null, custom = null } = {}) => {
  const created = [];
  const person = found({ f_name: "Asha", l_name: "V" });
  const writer = createWfhWriter({
    models: { Manager: person, Admin: person, WFH: { create: async (d) => { created.push(d); return { _id: "w1", status: d.status }; } } },
    utils: { parseISTDateOnly: (k) => new Date(k), resolveCustomRouting: async () => custom, resolveDirectReportingManager: async () => direct, notifyWFHApplied: async () => null },
  });
  const run = async (role) => ({ res: await writer.createWfh(ctx(role), { startKey: "2026-12-22", endKey: "2026-12-22", days: 1, reason: "kaam" }), doc: created[0] });
  return run;
};

test("manager WFH goes to the reporting person with the app's status", async () => {
  const { doc } = await wfhSetup({ direct: { handler: "a1", model: "Admin" } })("manager");
  assert.deepStrictEqual([doc.requesterModel, doc.currentHandler, doc.status], ["Manager", "a1", "pending_admin"]);
});

test("manager with no reporting person cannot apply", async () => {
  const { res, doc } = await wfhSetup()("manager");
  assert.strictEqual(res.ok, false);
  assert.strictEqual(doc, undefined);
});

test("admin with no reporting manager goes to super admin", async () => {
  const { doc } = await wfhSetup()("admin");
  assert.deepStrictEqual([doc.requesterModel, doc.currentHandlerModel, doc.status, doc.superadmin], ["Admin", "SuperAdmin", "pending_superadmin", "o1"]);
});

test("leave cancel uses the role's own collection and allowed statuses", async () => {
  for (const [role, model, field] of [["manager", "ManagerLeave", "manager"], ["admin", "AdminLeave", "admin"]]) {
    let filter;
    const writer = createLeaveWriter({ models: { [model]: { findOneAndDelete: (f) => { filter = f; return { lean: async () => ({ _id: "l1" }) }; } } } });
    await writer.deleteOwnPending(ctx(role), "l1");
    assert.strictEqual(filter[field], "p1");
    assert.ok(filter.status.$in.includes("pending_reporting_manager"));
    assert.ok(!filter.status.$in.includes("pending_manager"));
  }
});

test("manager ticket is stored as a manager's", async () => {
  let doc;
  const writer = createTicketWriter({ models: { Manager: found({ department: "IT" }), Ticket: { create: async (d) => { doc = d; return { ticketNumber: "T1" }; } } } });
  await writer.createTicket(ctx("manager"), { type: "complaint", category: "x", title: "t", description: "d" });
  assert.deepStrictEqual([doc.submitterModel, doc.submitterRole], ["Manager", "manager"]);
});
