const test = require("node:test");
const assert = require("node:assert");

process.env.CHATBOT_ENABLED = "true";
process.env.SUPPORT_EMAIL = "support@example.com";
process.env.CHATBOT_WRITE_TOOLS_ENABLED = "true";

const runner = require("../tools/runner");
const { quickGuard, handlerFor } = require("../core/guardrails");
const { getRegistry } = require("../tools");
const { createConfirmEngine } = require("../core/confirm");

const NOW = new Date("2026-12-15T05:30:00Z");
const clock = { t: NOW.getTime() };
const makeCtx = (over = {}) => ({ userId: "u1", orgId: "o1", empId: "u1", role: "employee", accountType: "User", sessionId: "s1", lang: "hinglish", now: () => new Date(clock.t), ...over });

const memoryStore = () => {
  const s = { pending: null, actions: new Map(), locks: new Map() };
  return {
    state: s,
    savePending: async (ctx, sid, p) => { s.pending = { ...p }; },
    claimPending: async (ctx, sid, actionId) => { if (s.pending && s.pending.actionId === actionId) { const p = s.pending; s.pending = null; return p; } return null; },
    clearPending: async () => { s.pending = null; },
    findAction: async (ctx, id) => s.actions.get(id) || null,
    createAction: async (doc) => { if (s.actions.has(doc.actionId)) return false; s.actions.set(doc.actionId, { ...doc }); return true; },
    updateAction: async (id, patch) => { Object.assign(s.actions.get(id), patch); },
    acquireLock: async (key, actionId, expiresAt, now) => { const l = s.locks.get(key); if (l && l.expiresAt > now) return false; s.locks.set(key, { actionId, expiresAt }); return true; },
    releaseLock: async (key, actionId) => { const l = s.locks.get(key); if (l && l.actionId === actionId) s.locks.delete(key); },
  };
};

const setup = (o = {}) => {
  clock.t = NOW.getTime();
  const state = { updates: [], contacts: { personal: "9000000001", emergency: "9000000002" } };
  const deps = {
    requestRepo: {
      hasBankDetails: async () => o.bank !== false,
      findDuplicateClaim: async () => o.duplicate || null,
      getContacts: async () => state.contacts,
      updateContact: async (ctx, field, mobile) => { state.updates.push({ field, mobile }); return { field }; },
    },
    access: { permission: async () => o.perm !== false, plan: async () => true },
  };
  const store = memoryStore();
  const engine = createConfirmEngine({ store, now: () => new Date(clock.t), ttlMs: 120000, dedupeMs: 600000 });
  const toolDeps = { ...deps, confirm: (a) => engine.request(a) };
  const start = (toolName, utterance) => runner.run({ toolName, ctx: makeCtx(), utterance, deps: toolDeps });
  const confirm = () => engine.confirm({ ctx: makeCtx(), sessionId: "s1", actionId: store.state.pending.actionId, decision: "yes", deps });
  return { state, store, start, confirm, toolDeps };
};

test("submit_reimbursement: never writes, asks to submit in the app", async () => {
  const r = await setup().start("submit_reimbursement", "kal ka 500 rs travel claim");
  assert.strictEqual(r.status, "ok");
  assert.match(r.reply, /Travel, ₹500, 14 Dec/);
  assert.match(r.reply, /koi claim ya draft nahi banaya/);
  assert.match((await setup({ bank: false }).start("submit_reimbursement", "claim karna hai")).reply, /bank details/);
});

test("submit_reimbursement: rejects duplicate, future date, zero amount, no permission", async () => {
  const code = async (o, text) => (await setup(o).start("submit_reimbursement", text)).errorCode;
  assert.strictEqual(await code({ duplicate: { claimNumber: "RB-2026-0001", status: "submitted" } }, "10 dec 2026 ka 500 rs food claim"), "DUPLICATE_REQUEST");
  assert.strictEqual(await code({}, "20 dec 2026 ka 500 rs food claim"), "VALIDATION_FAILED");
  assert.strictEqual(await code({}, "0 rs food claim"), "VALIDATION_FAILED");
  assert.strictEqual(await code({ perm: false }, "food claim"), "ROLE_NOT_ALLOWED");
});

test("request_profile_update: asks number, confirms, updates once, keeps number masked in the action record", async () => {
  const t = setup();
  const r = await t.start("request_profile_update", "mera emergency contact badalna hai");
  assert.strictEqual(r.status, "ask");
  const next = await runner.resume({ collecting: r.collecting, ctx: makeCtx(), utterance: "+91 98765 43210", deps: t.toolDeps });
  assert.strictEqual(next.status, "confirm");
  const done = await t.confirm();
  assert.strictEqual(done.status, "ok");
  assert.deepStrictEqual(t.state.updates, [{ field: "emergency", mobile: "9876543210" }]);
  assert.ok(![...t.store.state.actions.values()].some((a) => JSON.stringify(a).includes("9876543210")));
});

test("request_profile_update: ignores bank/PAN, rejects long numbers and the same number", async () => {
  const bank = await setup().start("request_profile_update", "mera bank account number 123456789012 update karo");
  assert.strictEqual(bank.status, "ask");
  assert.deepStrictEqual(bank.collecting.params, {});
  assert.strictEqual((await setup().start("request_profile_update", "mobile number 1234567890123 karo")).status, "ask");
  assert.strictEqual((await setup().start("request_profile_update", "mobile number 9000000001 karo")).errorCode, "DUPLICATE_REQUEST");
});

test("routing: requests are not blocked; reimbursement link works even with writes off", () => {
  ["mera mobile number badalna hai", "emergency contact update karo", "500 rs ka travel claim karna hai"].forEach((s) => assert.strictEqual(quickGuard(s), null, s));
  assert.strictEqual(handlerFor({ intent: "action", tool: "submit_reimbursement" }, undefined, { writeEnabled: false }), "tool");
  assert.strictEqual(handlerFor({ intent: "action", tool: "request_profile_update" }, undefined, { writeEnabled: false }), "unsupported_action");
});
