const test = require("node:test");
const assert = require("node:assert");

process.env.CHATBOT_ENABLED = "true";
process.env.SUPPORT_EMAIL = "support@example.com";
process.env.CHATBOT_WRITE_TOOLS_ENABLED = "true";

const runner = require("../tools/runner");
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
  const state = { wfh: [], leave: [], deleted: [], rows: o.rows || [] };
  const person = { gender: "male", marital_status: "single", Under_manager: o.noManager ? null : "m1", f_name: "Asha", l_name: "V" };
  const deps = {
    wfhWriter: {
      getApplicant: async () => person,
      getRouting: async () => null,
      getDirectTarget: async () => (person.Under_manager ? { handler: "m1", model: "Manager" } : null),
      createWfh: async (ctx, d) => { state.wfh.push(d); return { ok: true, wfh: { id: "W1", ...d, status: "pending_manager", routedTo: "manager" } }; },
      findOwnWfh: async () => state.rows,
      deleteOwnPending: async (ctx, id) => { state.deleted.push(id); return { id }; },
    },
    leaveWriter: {
      getApplicant: async () => person,
      getRouting: async () => null,
      createLeave: async (ctx, d) => { state.leave.push(d); return { ok: true, leave: { id: "L1", ...d, status: "pending_manager", routedTo: "manager" } }; },
    },
    leaveRepo: {
      getDayTypes: async () => ({ "2026-12-06": { type: "week_off" }, "2026-12-13": { type: "week_off" }, "2026-12-25": { type: "holiday", name: "Christmas" } }),
      findOverlapping: async () => o.overlaps || [],
      findWfh: async () => o.wfhOverlap || [],
      getBalance: async () => null,
    },
    compOffRepo: { listWorkedDays: async () => o.worked || [], usedDays: async () => o.used || 0 },
    access: { permission: async () => true, plan: async () => true },
  };
  const store = memoryStore();
  const engine = createConfirmEngine({ store, now: () => new Date(clock.t), ttlMs: 120000, dedupeMs: 600000 });
  const toolDeps = { ...deps, confirm: (a) => engine.request(a) };
  const start = (toolName, utterance, ctx) => runner.run({ toolName, ctx: makeCtx(ctx), utterance, deps: toolDeps });
  const confirm = (actionId = store.state.pending.actionId) => engine.confirm({ ctx: makeCtx(), sessionId: "s1", actionId, decision: "yes", deps });
  return { state, store, start, confirm, toolDeps };
};

test("apply_wfh: asks reason, confirms, creates exactly one record", async () => {
  const t = setup();
  const r = await t.start("apply_wfh", "kal wfh chahiye");
  assert.strictEqual(r.status, "ask");
  const next = await runner.resume({ collecting: r.collecting, ctx: makeCtx(), utterance: "internet lagwana hai", deps: t.toolDeps });
  assert.strictEqual(next.status, "confirm");
  const first = await t.confirm(next.confirm.actionId);
  assert.strictEqual(first.status, "ok");
  const again = await t.confirm(next.confirm.actionId);
  assert.strictEqual(again.errorCode, "DUPLICATE_REQUEST");
  assert.strictEqual(t.state.wfh.length, 1);
  assert.strictEqual(t.state.wfh[0].startKey, "2026-12-16");
});

test("apply_wfh: rejects past date, holiday, overlaps, long range, no manager, other roles", async () => {
  const ask = (t, text, ctx) => t.start("apply_wfh", `${text} reason ghar par kaam`, ctx);
  assert.strictEqual((await ask(setup(), "10 dec 2026 wfh")).errorCode, "PAST_DATE");
  assert.strictEqual((await ask(setup(), "25 dec wfh")).errorCode, "HOLIDAY");
  const span = { startKey: "2026-12-16", endKey: "2026-12-16", status: "pending_manager" };
  assert.strictEqual((await ask(setup({ wfhOverlap: [span] }), "kal wfh")).errorCode, "OVERLAP");
  assert.strictEqual((await ask(setup({ overlaps: [{ ...span, leaveType: "el" }] }), "kal wfh")).errorCode, "OVERLAP");
  assert.strictEqual((await ask(setup(), "16 dec se 30 jan wfh")).errorCode, "VALIDATION_FAILED");
  assert.strictEqual((await ask(setup({ noManager: true }), "kal wfh")).errorCode, "VALIDATION_FAILED");
  assert.strictEqual((await ask(setup(), "kal wfh", { role: "superadmin" })).errorCode, "ROLE_NOT_ALLOWED");
});

test("apply_wfh: confirmation expires after 2 minutes", async () => {
  const t = setup();
  await t.start("apply_wfh", "kal wfh reason ghar par kaam");
  clock.t += 121000;
  assert.strictEqual((await t.confirm()).errorCode, "EXPIRED_CONFIRMATION");
  assert.strictEqual(t.state.wfh.length, 0);
});

test("cancel_wfh: cancels own pending only", async () => {
  const row = { id: "W9", startKey: "2026-12-22", endKey: "2026-12-22", days: 1, status: "pending_manager", reason: "x" };
  const t = setup({ rows: [row] });
  assert.strictEqual((await t.start("cancel_wfh", "22 dec ka wfh cancel karo")).status, "confirm");
  assert.strictEqual((await t.confirm()).status, "ok");
  assert.deepStrictEqual(t.state.deleted, ["W9"]);
  assert.strictEqual((await setup({ rows: [{ ...row, status: "approved_manager" }] }).start("cancel_wfh", "22 dec")).errorCode, "VALIDATION_FAILED");
  assert.strictEqual((await setup().start("cancel_wfh", "22 dec")).errorCode, "NOT_FOUND");
});

test("apply_comp_off: allowed only against unused worked off days", async () => {
  const worked = [{ key: "2026-12-13", units: 1 }, { key: "2026-12-14", units: 1 }];
  const ask = (t) => t.start("apply_comp_off", "22 dec comp off reason sunday ko kaam kiya");
  const ok = setup({ worked });
  assert.strictEqual((await ask(ok)).status, "confirm");
  assert.strictEqual((await ok.confirm()).status, "ok");
  assert.strictEqual(ok.state.leave[0].leaveType, "comp_off");
  assert.strictEqual((await ask(setup({ worked, used: 1 }))).errorCode, "INSUFFICIENT_BALANCE");
  assert.strictEqual((await ask(setup({ worked: [{ key: "2026-12-14", units: 1 }] }))).errorCode, "INSUFFICIENT_BALANCE");
  assert.strictEqual((await ask(setup({ worked: [{ key: "2026-12-13", units: 0.5 }] }))).errorCode, "INSUFFICIENT_BALANCE");
  assert.strictEqual((await ask(setup())).errorCode, "INSUFFICIENT_BALANCE");
});

test("registry has the three Phase 8A tools as confirmed write tools", () => {
  ["apply_wfh", "cancel_wfh", "apply_comp_off"].forEach((n) => assert.ok(getRegistry().isWrite(n), n));
});

test("new request tools: phrases route and extract", () => {
  const { quickTool } = require("../core/quickTools");
  const cases = [
    ["naya laptop chahiye", "request_asset"],
    ["salary certificate chahiye", "request_document"],
    ["kal on duty lagana hai", "apply_on_duty"],
    ["kal ka 2 ghante overtime lagana hai", "apply_overtime"],
    ["mere ticket ka status kya hai", "get_ticket_status"],
    ["pending bills dikhao", "get_pending_claims"],
  ];
  cases.forEach(([text, tool]) => assert.strictEqual((quickTool(text) || {}).tool, tool, text));
});
