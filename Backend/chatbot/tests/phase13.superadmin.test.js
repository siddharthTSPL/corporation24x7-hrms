const test = require("node:test");
const assert = require("node:assert");
const { createApprovalsStore } = require("../tools/approvals/approvalsStore");

const run = async (decision, item, status = 200) => {
  const calls = [];
  const handler = (name) => async (req, res) => { calls.push([name, req.params.id, req.query.leaveFor]); res.status(status).json({}); };
  const store = createApprovalsStore({
    models: { SuperAdmin: { findById: () => ({ select: async () => ({ _id: "o1" }) }) } },
    utils: { superadminHandlers: { acceptLeave: handler("acceptLeave"), rejectLeave: handler("rejectLeave"), approveWfh: handler("approveWfh"), rejectWfh: handler("rejectWfh") } },
  });
  const ctx = { role: "superadmin", orgId: "o1", userId: "o1" };
  return { res: await store[decision](ctx, item, "kaam"), calls };
};

test("super admin decisions call the app's own handlers", async () => {
  const leave = { kind: "leave", id: "l1", data: { source: "manager" } };
  assert.deepStrictEqual((await run("approve", leave)).calls, [["acceptLeave", "l1", "manager"]]);
  assert.strictEqual((await run("reject", leave)).calls[0][0], "rejectLeave");
  assert.strictEqual((await run("approve", { kind: "wfh", id: "w1" })).calls[0][0], "approveWfh");
  assert.strictEqual((await run("approve", leave, 404)).res.ok, false);
});
