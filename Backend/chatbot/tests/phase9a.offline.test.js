const test = require("node:test");
const assert = require("node:assert");

process.env.CHATBOT_ENABLED = "true";
process.env.SUPPORT_EMAIL = "support@example.com";
process.env.CHATBOT_WRITE_TOOLS_ENABLED = "true";

const runner = require("../tools/runner");
const { getRegistry } = require("../tools");
const { createConfirmEngine } = require("../core/confirm");
const { pickKind, pickIndex, BULK_RE } = require("../tools/approvals/common");

const NOW = new Date("2026-12-15T05:30:00Z");
const clock = { t: NOW.getTime() };
const makeCtx = (over = {}) => ({ userId: "m1", orgId: "o1", empId: "m1", role: "manager", accountType: "Manager", sessionId: "s1", lang: "hinglish", now: () => new Date(clock.t), ...over });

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

const FIXTURE = () => [
  { kind: "leave", id: "L1", requester: "Rahul Sharma", data: { leaveType: "el", startKey: "2026-12-20", endKey: "2026-12-21", days: 2 } },
  { kind: "wfh", id: "W1", requester: "Priya Singh", data: { startKey: "2026-12-22", endKey: "2026-12-22", days: 1 } },
  { kind: "timesheet", id: "T1", requester: "Amit Verma", data: { weekKey: "2026-12-07", totalMinutes: 2400, overtimeMinutes: 60 } },
  { kind: "reimbursement", id: "R1", requester: "Neha Gupta", data: { claimType: "Travel", amount: 500, expenseKey: "2026-12-10" } },
];

const setup = (o = {}) => {
  clock.t = NOW.getTime();
  const state = { queue: o.queue || FIXTURE(), approved: [], rejected: [], listCalls: [] };
  const deps = {
    approvalsStore: {
      listQueue: async (ctx, opts) => {
        state.listCalls.push({ role: ctx.role, ...opts });
        return state.queue.filter((it) => (ctx.role === "admin" ? ["timesheet", "reimbursement"].includes(it.kind) : true) && (opts.timesheet || it.kind !== "timesheet"));
      },
      approve: async (ctx, item) => { state.approved.push(item.id); return o.fail ? { ok: false, code: "VALIDATION_FAILED", why: o.fail } : { ok: true, result: { deductionFailed: !!o.deductionFailed } }; },
      reject: async (ctx, item, reason) => { state.rejected.push({ id: item.id, reason }); return o.fail ? { ok: false, code: "VALIDATION_FAILED", why: o.fail } : { ok: true, result: {} }; },
    },
    access: { permission: async (ctx, path) => (o.perm && path in o.perm ? o.perm[path] : true), plan: async () => o.plan !== false },
  };
  const store = memoryStore();
  const engine = createConfirmEngine({ store, now: () => new Date(clock.t), ttlMs: 120000, dedupeMs: 600000 });
  const toolDeps = { ...deps, confirm: (a) => engine.request(a) };
  const start = (toolName, utterance, ctx, lang, routeParams) => runner.run({ toolName, ctx: makeCtx(ctx), utterance, lang, routeParams, deps: toolDeps });
  const answer = (r, utterance, lang) => runner.resume({ collecting: r.collecting, ctx: makeCtx(), utterance, lang, deps: toolDeps });
  const confirm = (decision = "yes") => engine.confirm({ ctx: makeCtx(), sessionId: "s1", actionId: store.state.pending.actionId, decision, deps });
  return { state, store, deps, start, answer, confirm, engine };
};

const D = (r) => Object.fromEntries(r.confirm.details.map((x) => { const i = x.indexOf(": "); return [x.slice(0, i), x.slice(i + 2)]; }));

test("registry: three approval tools for manager, admin and superadmin", () => {
  const reg = getRegistry();
  assert.strictEqual(reg.isReadOnly("get_pending_approvals"), true);
  ["approve_request", "reject_request"].forEach((n) => {
    assert.ok(reg.isWrite(n));
    assert.strictEqual(reg.get(n).risk, "manager_write");
    assert.strictEqual(reg.get(n).confirm, true);
    assert.strictEqual(typeof reg.get(n).confirmDetails, "function");
    assert.strictEqual(typeof reg.get(n).redactParams, "function");
  });
  ["get_pending_approvals", "approve_request", "reject_request"].forEach((n) => assert.deepStrictEqual(reg.get(n).roles, ["manager", "admin", "superadmin"]));
});

test("helpers: kind, index and bulk detection", () => {
  assert.strictEqual(pickKind("Rahul ki leave"), "leave");
  assert.strictEqual(pickKind("work from home request"), "wfh");
  assert.strictEqual(pickKind("timesheet"), "timesheet");
  assert.strictEqual(pickKind("Neha ka claim"), "reimbursement");
  assert.strictEqual(pickIndex("approve request number 2"), 2);
  assert.strictEqual(pickIndex("#3 approve"), 3);
  assert.strictEqual(pickIndex("dusri approve karo"), 2);
  assert.strictEqual(pickIndex("kaam 2 din ka hai"), null);
  assert.ok(BULK_RE.test("sab approve karo"));
  assert.ok(!BULK_RE.test("request 2 approve"));
});

test("employee cannot use approval tools", async () => {
  for (const name of ["get_pending_approvals", "approve_request", "reject_request"]) {
    const r = await setup().start(name, "approve karo", { role: "employee", userId: "u1" });
    assert.strictEqual(r.status, "denied", name);
    assert.strictEqual(r.errorCode, "ROLE_NOT_ALLOWED");
  }
});

test("get_pending_approvals: numbered table for a manager, kind filter, empty queue", async () => {
  const s = setup();
  const r = await s.start("get_pending_approvals", "meri pending approvals dikhao");
  assert.strictEqual(r.status, "ok");
  assert.deepStrictEqual(r.card.data.rows.map((x) => x[0]), ["1", "2", "3", "4"]);
  assert.strictEqual(r.card.data.rows[0][2], "Rahul Sharma");
  assert.match(r.reply, /4 pending request/);
  const wfh = await s.start("get_pending_approvals", "pending wfh requests dikhao");
  assert.strictEqual(wfh.card.data.rows.length, 1);
  assert.strictEqual(wfh.card.data.rows[0][1], "WFH");
  const none = await setup({ queue: [] }).start("get_pending_approvals", "pending approvals");
  assert.match(none.reply, /koi pending request nahi/);
  assert.ok(!none.card);
});

test("get_pending_approvals: admin sees no leave/WFH, timesheet hidden without plan or permission", async () => {
  const s = setup();
  const admin = await s.start("get_pending_approvals", "pending approvals dikhao", { role: "admin", userId: "a1", accountType: "Admin" });
  assert.deepStrictEqual(admin.card.data.rows.map((x) => x[1]), ["Timesheet", "Reimbursement"]);
  const noPerm = setup({ perm: { "timesheet.can_access": false } });
  const r = await noPerm.start("get_pending_approvals", "pending approvals");
  assert.deepStrictEqual(r.card.data.rows.map((x) => x[1]), ["Leave", "WFH", "Reimbursement"]);
  const noPlan = await setup({ plan: false }).start("get_pending_approvals", "pending approvals");
  assert.ok(!noPlan.card.data.rows.some((x) => x[1] === "Timesheet"));
});

test("approve_request: router employee and kind pick one request, confirm card, one approval", async () => {
  const s = setup();
  const r = await s.start("approve_request", "Rahul ki leave approve kar do", undefined, undefined, { employee: "Rahul", kind: "leave" });
  assert.strictEqual(r.status, "confirm");
  const d = D(r);
  assert.strictEqual(d.Type, "Leave");
  assert.strictEqual(d.Employee, "Rahul Sharma");
  assert.match(d.Details, /20 Dec/);
  assert.ok(d.Note);
  assert.strictEqual(s.state.approved.length, 0);
  const id = s.store.state.pending.actionId;
  const done = await s.confirm();
  const again = await s.engine.confirm({ ctx: makeCtx(), sessionId: "s1", actionId: id, decision: "yes", deps: s.deps });
  assert.strictEqual(done.status, "ok");
  assert.match(done.reply, /Rahul Sharma ki Leave request approve ho gayi/);
  assert.strictEqual(again.replay, true);
  assert.deepStrictEqual(s.state.approved, ["L1"]);
});

test("approve_request: request number from the message", async () => {
  const s = setup();
  const r = await s.start("approve_request", "request number 2 approve karo");
  assert.strictEqual(r.status, "confirm");
  assert.strictEqual(D(r).Employee, "Priya Singh");
  await s.confirm();
  assert.deepStrictEqual(s.state.approved, ["W1"]);
});

test("approve_request: no target asks which one, answer by number or by name", async () => {
  const s = setup();
  let r = await s.start("approve_request", "approve karo");
  assert.strictEqual(r.status, "ask");
  assert.match(r.reply, /1\. Leave - Rahul Sharma/);
  assert.match(r.reply, /Kaunsi\?/);
  r = await s.answer(r, "3");
  assert.strictEqual(r.status, "confirm");
  assert.strictEqual(D(r).Type, "Timesheet");
  assert.match(D(r).Details, /OT/);

  const t = setup();
  let q = await t.start("approve_request", "approve karo");
  q = await t.answer(q, "priya");
  assert.strictEqual(q.status, "confirm");
  assert.strictEqual(D(q).Employee, "Priya Singh");
});

test("approve_request: a number that does not exist or does not match the name asks again", async () => {
  const s = setup();
  const out = await s.start("approve_request", "request number 9 approve karo");
  assert.strictEqual(out.status, "ask");
  assert.match(out.reply, /Number 9 nahi mila/);
  const mismatch = await s.start("approve_request", "approve", undefined, undefined, { index: 1, employee: "Priya" });
  assert.strictEqual(mismatch.status, "ask");
  assert.match(mismatch.reply, /match nahi karta/);
  const none = await s.start("approve_request", "approve", undefined, undefined, { employee: "Zoya" });
  assert.strictEqual(none.status, "rejected");
  assert.strictEqual(none.errorCode, "NOT_FOUND");
  const empty = await setup({ queue: [] }).start("approve_request", "approve karo");
  assert.strictEqual(empty.errorCode, "NOT_FOUND");
});

test("approve_request: reimbursement is never approved in chat", async () => {
  const s = setup();
  const r = await s.start("approve_request", "Neha ka claim approve karo", undefined, undefined, { employee: "Neha", kind: "reimbursement" });
  assert.strictEqual(r.status, "rejected");
  assert.match(r.reply, /bill/);
  assert.strictEqual(s.state.approved.length, 0);
});

test("reject_request: reason is mandatory, then confirm card with the reason", async () => {
  const s = setup();
  let r = await s.start("reject_request", "request 1 reject karo");
  assert.strictEqual(r.status, "ask");
  assert.match(r.reply, /reason/i);
  r = await s.answer(r, "ok");
  assert.strictEqual(r.status, "ask");
  r = await s.answer(r, "Team me us dates par kaam zyada hai");
  assert.strictEqual(r.status, "confirm");
  assert.strictEqual(D(r).Reason, "Team me us dates par kaam zyada hai");
  await s.confirm();
  assert.deepStrictEqual(s.state.rejected, [{ id: "L1", reason: "Team me us dates par kaam zyada hai" }]);
  const stored = [...s.store.state.actions.values()][0];
  assert.match(stored.params.reason, /^\[\d+ chars\]$/);
});

test("reject_request: reason from the message, reimbursement can be rejected, admin timesheet", async () => {
  const s = setup();
  const r = await s.start("reject_request", "reject", undefined, undefined, { employee: "Neha", reason: "bill sahi nahi hai" });
  assert.strictEqual(r.status, "confirm");
  await s.confirm();
  assert.deepStrictEqual(s.state.rejected, [{ id: "R1", reason: "bill sahi nahi hai" }]);

  const a = setup();
  const t = await a.start("reject_request", "reject", { role: "admin", userId: "a1", accountType: "Admin" }, undefined, { kind: "timesheet", reason: "hours galat hain" });
  assert.strictEqual(t.status, "confirm");
  assert.strictEqual(D(t).Type, "Timesheet");
});

test("bulk approve or reject is refused", async () => {
  const s = setup();
  const a = await s.start("approve_request", "sab approve kar do");
  assert.strictEqual(a.status, "rejected");
  assert.match(a.reply, /bulk/);
  const r = await s.start("reject_request", "approve all pending ke saath sab reject karo");
  assert.strictEqual(r.status, "rejected");
  assert.strictEqual(s.state.approved.length + s.state.rejected.length, 0);
});

test("a changed queue between confirm card and confirm never decides a different request", async () => {
  const s = setup();
  const r = await s.start("approve_request", "request number 1 approve karo");
  assert.strictEqual(D(r).Employee, "Rahul Sharma");
  s.state.queue = FIXTURE().slice(1);
  const out = await s.confirm();
  assert.strictEqual(out.status, "rejected");
  assert.strictEqual(out.errorCode, "EXPIRED_CONFIRMATION");
  assert.match(out.reply, /queue badal gayi/);
  assert.strictEqual(s.state.approved.length, 0);
});

test("store failures and expiry are reported without a second action", async () => {
  const processed = setup({ fail: "processed" });
  await processed.start("approve_request", "request number 1 approve karo");
  const out = await processed.confirm();
  assert.strictEqual(out.status, "rejected");
  assert.match(out.reply, /pehle hi process/);
  const noBal = setup({ fail: "no_balance" });
  await noBal.start("approve_request", "request number 1 approve karo");
  assert.match((await noBal.confirm()).reply, /leave balance/);
  const dedFail = setup({ deductionFailed: true });
  await dedFail.start("approve_request", "request number 1 approve karo");
  assert.match((await dedFail.confirm()).reply, /deduction/);

  const e = setup();
  await e.start("approve_request", "request number 1 approve karo");
  clock.t += 121000;
  const late = await e.confirm();
  assert.strictEqual(late.errorCode, "EXPIRED_CONFIRMATION");
  assert.strictEqual(e.state.approved.length, 0);
});

test("approve and reject of the same request use different dedupe keys; 'no' cancels", async () => {
  const s = setup();
  await s.start("approve_request", "request number 1 approve karo");
  const a = s.store.state.pending.key;
  const cancelled = await s.confirm("no");
  assert.strictEqual(cancelled.status, "cancelled");
  await s.start("reject_request", "request number 1 reject karo", undefined, undefined, { reason: "kaam zyada hai" });
  assert.notStrictEqual(s.store.state.pending.key, a);
  assert.strictEqual(s.state.approved.length + s.state.rejected.length, 0);
});

test("english and hindi replies", async () => {
  const en = await setup().start("get_pending_approvals", "show my pending approvals", undefined, "english");
  assert.match(en.reply, /You have 4 pending requests/);
  const hi = await setup().start("approve_request", "approve", undefined, "hindi", { employee: "Priya" });
  assert.strictEqual(hi.status, "confirm");
  assert.match(hi.confirm.title, /अप्रूव/);
});
