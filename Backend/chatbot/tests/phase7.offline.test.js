process.env.CHATBOT_HINGLISH_REPLY = "hinglish";
const test = require("node:test");
const assert = require("node:assert");

process.env.CHATBOT_ENABLED = "true";
process.env.SUPPORT_EMAIL = "support@example.com";
process.env.CHATBOT_WRITE_TOOLS_ENABLED = "true";

const config = require("../config/env");
const runner = require("../tools/runner");
const { getRegistry, createRegistry } = require("../tools");
const { createConfirmEngine, classifyAnswer, makeKey } = require("../core/confirm");
const { processMessage } = require("../core/pipeline");
const { handlerFor } = require("../core/guardrails");
const { createLeaveWriter } = require("../tools/leave/leaveWriter");

const NOW = new Date("2026-12-15T05:30:00Z");
const clock = { t: NOW.getTime() };
const makeCtx = (over = {}) => ({ userId: "u1", orgId: "o1", empId: "u1", role: "employee", accountType: "User", sessionId: "s1", lang: "hinglish", now: () => new Date(clock.t), ...over });

// ---------- in-memory stand-ins ----------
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

const makeWriter = (over = {}) => {
  const state = { created: [], deleted: [], leaves: over.leaves || [] };
  return {
    state,
    getApplicant: async () => over.applicant === undefined ? { gender: "male", marital_status: "single", Under_manager: "m1", f_name: "Asha", l_name: "V", work_email: "a@x.com" } : over.applicant,
    getRouting: async () => over.routing || null,
    createLeave: async (ctx, d) => { state.created.push({ ...d, userId: ctx.userId }); return over.createFail ? { ok: false, code: "VALIDATION_FAILED" } : { ok: true, leave: { id: `L${state.created.length}`, leaveType: d.leaveType, startKey: d.startKey, endKey: d.endKey, days: d.days, status: "pending_manager", routedTo: "manager" } }; },
    findOwnLeaves: async () => state.leaves,
    deleteOwnPending: async (ctx, id) => { const i = state.leaves.findIndex((l) => l.id === id && l.status === "pending_manager"); if (i < 0) return null; state.deleted.push(id); state.leaves.splice(i, 1); return { id }; },
  };
};

const leaveRepo = (over = {}) => ({
  getDayTypes: async (ctx, s, e) => ({ ...(over.dayTypes || {}) }),
  findOverlapping: async () => over.overlaps || [],
  findWfh: async () => over.wfh || [],
  getBalance: async () => (over.balance === undefined ? { EL: { entitled: 12, accrued: 6, availed: 1 }, SL: { entitled: 6, availed: 1 }, ML: 0, PL: 0, lwp: 0 } : over.balance),
  listLeaves: async () => [],
});
const access = (perm = true) => ({ permission: async () => perm, plan: async () => true });

const setup = (o = {}) => {
  const store = memoryStore();
  const writer = makeWriter(o.writer);
  const engine = createConfirmEngine({ store, now: () => new Date(clock.t), ttlMs: 120000, dedupeMs: 600000 });
  const baseDeps = { leaveRepo: leaveRepo(o.repo), leaveWriter: writer, access: access(o.perm !== false) };
  const toolDeps = { ...baseDeps, confirm: (a) => engine.request(a) };
  const start = (toolName, utterance, extra = {}) => runner.run({ toolName, ctx: makeCtx(extra.ctx), utterance, lang: extra.lang || "hinglish", routeParams: extra.routeParams || {}, deps: toolDeps });
  const confirm = (decision = "yes", extra = {}) => engine.confirm({ ctx: makeCtx(), sessionId: "s1", actionId: extra.actionId || store.state.pending.actionId, decision, lang: "hinglish", deps: baseDeps });
  return { store, writer, engine, start, confirm, baseDeps, toolDeps };
};

// ---------- tests ----------
test("registry: write tools must have confirm + confirmDetails; handlerFor needs the write flag", () => {
  const bad = { name: "do_thing", description: "x", roles: ["employee"], params: require("zod").z.object({}), required: [], askFor: {}, risk: "write", confirm: true, validate: async () => ({ ok: true }), execute: async () => ({ ok: true }), format: () => "" };
  assert.throws(() => createRegistry([bad]), /confirmDetails/);
  const reg = getRegistry();
  const route = { intent: "action", tool: "apply_leave", lowConfidence: false };
  assert.strictEqual(handlerFor(route, reg), "tool");
  assert.strictEqual(handlerFor({ ...route, intent: "query" }, reg), "unsupported_action");
  assert.strictEqual(handlerFor(route, reg, { writeEnabled: false }), "unsupported_action");
});

test("classifyAnswer: yes/no words in Hinglish, plain sentences are not answers", () => {
  ["haan", "Yes", "ok", "kar do", "confirm"].forEach((w) => assert.strictEqual(classifyAnswer(w), "yes", w));
  ["nahi", "no", "cancel", "rehne do"].forEach((w) => assert.strictEqual(classifyAnswer(w), "no", w));
  ["kal ki leave", "haan lekin 20 dec ko", "mera balance"].forEach((w) => assert.strictEqual(classifyAnswer(w), null, w));
});

test("apply_leave: asks for missing type, then date, then reason, then shows confirm card", async () => {
  const t = setup();
  let r = await t.start("apply_leave", "chhutti chahiye");
  assert.strictEqual(r.status, "ask");
  assert.strictEqual(r.collecting.missing[0], "leaveType");
  let res = await runner.resume({ collecting: r.collecting, ctx: makeCtx(), utterance: "sick leave", deps: t.toolDeps });
  assert.strictEqual(res.status, "ask");
  assert.strictEqual(res.collecting.missing[0], "startDate");
  res = await runner.resume({ collecting: res.collecting, ctx: makeCtx(), utterance: "kal", deps: t.toolDeps });
  assert.strictEqual(res.status, "ask");
  assert.strictEqual(res.collecting.missing[0], "reason");
  res = await runner.resume({ collecting: res.collecting, ctx: makeCtx(), utterance: "bukhar hai doctor ko dikhana hai", deps: t.toolDeps });
  assert.strictEqual(res.status, "confirm");
  assert.ok(res.confirm.actionId);
  assert.ok(res.confirm.details.includes("Leave type: Sick Leave (SL)") || res.confirm.details.some((d) => /^Leave type: /.test(d)));
  assert.ok(res.confirm.details.some((d) => /^Reason: bukhar hai doctor ko dikhana hai$/.test(d)));
  assert.ok(res.confirm.details.some((d) => /^Balance after: 4 din$/.test(d)));
  assert.strictEqual(t.writer.state.created.length, 0, "nothing is written before confirmation");
  assert.ok(new Date(res.confirm.expiresAt).getTime() - clock.t === 120000);
});

test("apply_leave: one-shot request with reason from the router, confirm yes creates exactly one leave", async () => {
  const t = setup();
  const r = await t.start("apply_leave", "kal ki sick leave apply karo bukhar hai", { routeParams: { leaveType: "sl", startDate: "kal", reason: "bukhar hai" } });
  assert.strictEqual(r.status, "confirm");
  const done = await t.confirm("yes");
  assert.strictEqual(done.status, "ok");
  assert.match(done.reply, /submit ho gayi/);
  assert.strictEqual(t.writer.state.created.length, 1);
  assert.deepStrictEqual(t.writer.state.created[0], { leaveType: "sl", startKey: "2026-12-16", endKey: "2026-12-16", days: 1, reason: "bukhar hai", userId: "u1" });
  assert.strictEqual(done.card.type, "keyvalue");
});

test("confirm twice (or double click): second call replays the result, still one leave", async () => {
  const t = setup();
  await t.start("apply_leave", "kal sick leave", { routeParams: { reason: "bukhar hai" } });
  const id = t.store.state.pending.actionId;
  const [a, b] = await Promise.all([t.confirm("yes", { actionId: id }), t.confirm("yes", { actionId: id })]);
  const again = await t.confirm("yes", { actionId: id });
  assert.strictEqual(t.writer.state.created.length, 1);
  const statuses = [a.status, b.status, again.status];
  assert.ok(statuses.includes("ok"));
  assert.strictEqual(again.status, "ok");
  assert.strictEqual(again.replay, true);
  assert.strictEqual(again.errorCode, "DUPLICATE_REQUEST");
});

test("same request sent again as a fresh confirmation within the window is blocked by the lock", async () => {
  const t = setup();
  await t.start("apply_leave", "kal sick leave", { routeParams: { reason: "bukhar hai" } });
  await t.confirm("yes");
  t.writer.state.leaves = [];
  await t.start("apply_leave", "kal sick leave", { routeParams: { reason: "bukhar hai" } });
  const second = await t.confirm("yes");
  assert.strictEqual(second.status, "rejected");
  assert.strictEqual(second.errorCode, "DUPLICATE_REQUEST");
  assert.strictEqual(t.writer.state.created.length, 1);
});

test("expiry: confirm after 2 minutes gives EXPIRED_CONFIRMATION and creates nothing", async () => {
  const t = setup();
  await t.start("apply_leave", "kal sick leave", { routeParams: { reason: "bukhar hai" } });
  clock.t += 121000;
  const r = await t.confirm("yes");
  assert.strictEqual(r.status, "expired");
  assert.strictEqual(r.errorCode, "EXPIRED_CONFIRMATION");
  assert.strictEqual(t.writer.state.created.length, 0);
  clock.t = NOW.getTime();
  const gone = await t.confirm("yes", { actionId: "does-not-exist" });
  assert.strictEqual(gone.errorCode, "EXPIRED_CONFIRMATION");
});

test("decline: 'no' clears the pending action and writes nothing", async () => {
  const t = setup();
  await t.start("apply_leave", "kal sick leave", { routeParams: { reason: "bukhar hai" } });
  const r = await t.confirm("no");
  assert.strictEqual(r.status, "cancelled");
  assert.strictEqual(t.writer.state.created.length, 0);
  assert.strictEqual(t.store.state.pending, null);
});

test("validation: past date, end before start, holiday, week off, too long", async () => {
  const t = setup({ repo: { dayTypes: { "2026-12-25": { type: "holiday", name: "Christmas" }, "2026-12-19": { type: "week_off" } } } });
  const r = (utt, rp = {}) => t.start("apply_leave", utt, { routeParams: { reason: "kaam hai", ...rp } });
  let x = await r("el leave 10 dec ko");
  assert.strictEqual(x.errorCode, "PAST_DATE");
  assert.strictEqual(x.status, "ask");
  assert.deepStrictEqual(x.collecting.missing, ["startDate"]);
  x = await r("el leave 25 dec ko");
  assert.strictEqual(x.errorCode, "HOLIDAY");
  assert.match(x.reply, /Christmas/);
  x = await r("el leave 19 dec ko");
  assert.strictEqual(x.errorCode, "HOLIDAY");
  assert.match(x.reply, /week off/);
  const direct = await require("../tools").getRegistry().get("apply_leave").validate(makeCtx(), { leaveType: "el", startDate: "2026-12-22", endDate: "2026-12-20", reason: "kaam hai" }, t.baseDeps);
  assert.strictEqual(direct.code, "VALIDATION_FAILED");
  x = await r("el leave 17 dec se 31 jan");
  assert.strictEqual(x.errorCode, "VALIDATION_FAILED");
  assert.match(x.reply, /30 din/);
});

test("validation: overlapping leave and WFH are rejected with the existing record's details", async () => {
  const leave = { leaveType: "el", startKey: "2026-12-16", endKey: "2026-12-17", days: 2, status: "approved_manager" };
  const t = setup({ repo: { overlaps: [leave] } });
  const x = await t.start("apply_leave", "sick leave kal", { routeParams: { reason: "bukhar hai" } });
  assert.strictEqual(x.errorCode, "OVERLAP");
  assert.match(x.reply, /Earned Leave/);
  assert.match(x.reply, /16 Dec 2026/);
  assert.match(x.reply, /17 Dec 2026/);
  const t2 = setup({ repo: { wfh: [{ startKey: "2026-12-16", endKey: "2026-12-16", status: "pending_manager" }] } });
  const y = await t2.start("apply_leave", "sick leave kal", { routeParams: { reason: "bukhar hai" } });
  assert.strictEqual(y.errorCode, "OVERLAP");
  assert.match(y.reply, /Work From Home/);
});

test("validation: insufficient balance, ML/PL eligibility, SL over 4 days, missing manager, no permission, no balance doc", async () => {
  const t = setup();
  let x = await t.start("apply_leave", "el 16 dec se 24 dec", { routeParams: { reason: "ghar jana hai" } });
  assert.strictEqual(x.errorCode, "INSUFFICIENT_BALANCE");
  assert.match(x.reply, /5 din bache hain, aap 9 din maang rahe hain/);
  assert.match(x.reply, /LWP/);
  x = await t.start("apply_leave", "maternity leave 16 dec", { routeParams: { reason: "x y z" } });
  assert.strictEqual(x.errorCode, "VALIDATION_FAILED");
  assert.match(x.reply, /eligible nahi/);
  x = await t.start("apply_leave", "sick leave 16 dec se 21 dec", { routeParams: { reason: "bukhar hai" } });
  assert.match(x.reply, /medical document/);
  const noMgr = setup({ writer: { applicant: { gender: "male", marital_status: "single", Under_manager: null, f_name: "A" } } });
  x = await noMgr.start("apply_leave", "sick leave kal", { routeParams: { reason: "bukhar hai" } });
  assert.match(x.reply, /reporting manager/);
  const adminFlow = setup({ writer: { applicant: { gender: "male", marital_status: "single", Under_manager: null, f_name: "A" }, routing: { pool: ["a1"], primary: "a1", status: "pending_admin" } } });
  x = await adminFlow.start("apply_leave", "sick leave kal", { routeParams: { reason: "bukhar hai" } });
  assert.strictEqual(x.status, "confirm");
  assert.ok(x.confirm.details.some((d) => /Approving admin/.test(d)) || x.confirm.details.some((d) => /Goes to/.test(d)));
  const noPerm = setup({ perm: false });
  x = await noPerm.start("apply_leave", "sick leave kal", { routeParams: { reason: "bukhar hai" } });
  assert.strictEqual(x.errorCode, "ROLE_NOT_ALLOWED");
  const noBal = setup({ repo: { balance: null } });
  x = await noBal.start("apply_leave", "sick leave kal", { routeParams: { reason: "bukhar hai" } });
  assert.strictEqual(x.errorCode, "NOT_FOUND");
});

test("LWP needs no balance; balance is re-checked at confirm time (state changed in between)", async () => {
  const t = setup({ repo: { balance: { EL: { entitled: 0, accrued: 0, availed: 0 }, SL: { entitled: 0, availed: 0 }, lwp: 0 } } });
  const ok = await t.start("apply_leave", "lwp kal", { routeParams: { reason: "personal kaam" } });
  assert.strictEqual(ok.status, "confirm");
  const t2 = setup();
  await t2.start("apply_leave", "sick leave kal", { routeParams: { reason: "bukhar hai" } });
  t2.baseDeps.leaveRepo = leaveRepo({ overlaps: [{ leaveType: "el", startKey: "2026-12-16", endKey: "2026-12-16", days: 1, status: "pending_manager" }] });
  const done = await t2.confirm("yes");
  assert.strictEqual(done.status, "rejected");
  assert.strictEqual(done.errorCode, "OVERLAP");
  assert.strictEqual(t2.writer.state.created.length, 0);
  assert.strictEqual(t2.store.state.locks.size, 0, "lock released after a failed attempt so the user can retry");
});

test("apply_half_day: asks type, needs only 0.5 balance, stores one calendar day", async () => {
  const t = setup({ repo: { balance: { EL: { entitled: 12, accrued: 0.5, availed: 0 }, SL: { entitled: 0, availed: 0 }, lwp: 0 } } });
  let r = await t.start("apply_half_day", "parson half day lena hai", { routeParams: { reason: "kaam hai" } });
  assert.strictEqual(r.status, "ask");
  assert.deepStrictEqual(r.collecting.missing, ["leaveType"]);
  r = await runner.resume({ collecting: r.collecting, ctx: makeCtx(), utterance: "earned", deps: t.toolDeps });
  assert.strictEqual(r.status, "confirm");
  assert.ok(r.confirm.details.some((d) => /^Days: 0.5 din$/.test(d)));
  await t.confirm("yes");
  assert.deepStrictEqual(t.writer.state.created[0].leaveType, "half_day_el");
  assert.strictEqual(t.writer.state.created[0].days, 1);
  const none = setup({ repo: { balance: { EL: { entitled: 12, accrued: 0, availed: 0 }, SL: { entitled: 0, availed: 0 }, lwp: 0 } } });
  const x = await none.start("apply_half_day", "half day el kal", { routeParams: { reason: "kaam hai" } });
  assert.strictEqual(x.errorCode, "INSUFFICIENT_BALANCE");
});

test("cancel_leave: only own pending leave; processed leave explains status; several -> asks type", async () => {
  const pending = { id: "L9", leaveType: "el", startKey: "2026-12-20", endKey: "2026-12-20", days: 1, status: "pending_manager", reason: "kaam" };
  const t = setup({ writer: { leaves: [pending] } });
  let r = await t.start("cancel_leave", "meri 20 dec ki leave cancel karo");
  assert.strictEqual(r.status, "confirm");
  assert.strictEqual(t.writer.state.deleted.length, 0);
  const done = await t.confirm("yes");
  assert.strictEqual(done.status, "ok");
  assert.match(done.reply, /cancel kar di gayi/);
  assert.deepStrictEqual(t.writer.state.deleted, ["L9"]);

  const approved = setup({ writer: { leaves: [{ ...pending, status: "approved_manager" }] } });
  r = await approved.start("cancel_leave", "20 dec ki leave cancel karo");
  assert.strictEqual(r.status, "rejected");
  assert.match(r.reply, /process ya forward/);

  const none = setup({ writer: { leaves: [] } });
  r = await none.start("cancel_leave", "20 dec ki leave cancel karo");
  assert.strictEqual(r.errorCode, "NOT_FOUND");

  const two = setup({ writer: { leaves: [pending, { ...pending, id: "L10", leaveType: "sl" }] } });
  r = await two.start("cancel_leave", "20 dec ki leave cancel karo");
  assert.strictEqual(r.status, "ask");
  assert.deepStrictEqual(r.collecting.missing, ["leaveType"]);
  const picked = await runner.resume({ collecting: r.collecting, ctx: makeCtx(), utterance: "sick", deps: two.toolDeps });
  assert.strictEqual(picked.status, "confirm");

  const nodate = setup();
  r = await nodate.start("cancel_leave", "leave cancel karni hai");
  assert.strictEqual(r.status, "ask");
  assert.deepStrictEqual(r.collecting.missing, ["startDate"]);
});

test("cancel_leave: status changed between confirm card and click -> nothing deleted, clear message", async () => {
  const pending = { id: "L9", leaveType: "el", startKey: "2026-12-20", endKey: "2026-12-20", days: 1, status: "pending_manager", reason: "kaam" };
  const t = setup({ writer: { leaves: [pending] } });
  await t.start("cancel_leave", "20 dec ki leave cancel karo");
  t.writer.state.leaves[0].status = "approved_manager";
  const r = await t.confirm("yes");
  assert.strictEqual(r.status, "rejected");
  assert.strictEqual(t.writer.state.deleted.length, 0);
});

test("roles: superadmin and manager/admin cancel stay blocked; manager/admin may apply; injected ids are ignored", async () => {
  const t = setup();
  for (const n of ["apply_leave", "apply_half_day", "cancel_leave"]) {
    const r = await t.start(n, "kal leave", { ctx: { role: "superadmin" } });
    assert.strictEqual(r.status, "denied", `superadmin/${n}`);
  }
  for (const role of ["manager", "admin"]) {
    const r = await t.start("cancel_leave", "kal leave", { ctx: { role } });
    assert.strictEqual(r.status, "denied", `${role}/cancel_leave`);
    for (const n of ["apply_leave", "apply_half_day"]) {
      const a = await t.start(n, "kal leave", { ctx: { role } });
      assert.notStrictEqual(a.status, "denied", `${role}/${n}`);
    }
  }
  await t.start("apply_leave", "kal sick leave", { routeParams: { reason: "bukhar", employee: "victim", userId: "victim", organisation_id: "other" } });
  await t.confirm("yes");
  assert.strictEqual(t.writer.state.created[0].userId, "u1");
});

test("pipeline: write request -> confirm card; 'haan' as text confirms; other text drops the pending action", async () => {
  const t = setup();
  const route = { ok: true, route: { intent: "action", tool: "apply_leave", topic: null, params: { leaveType: "sl", startDate: "kal", reason: "bukhar hai" }, emotion: "neutral", language: "hinglish", confidence: 0.95, lowConfidence: false } };
  const deps = { route: async () => route, bump: async () => 1, reset: async () => 0, saveCollecting: async () => null, logUnanswered: async () => null, toolDeps: t.toolDeps, confirmEngine: t.engine };
  const first = await processMessage(makeCtx(), { pending: {}, collecting: {} }, "kal ki sick leave apply karo bukhar hai", deps);
  assert.strictEqual(first.tool, "apply_leave");
  assert.ok(first.confirm && first.confirm.actionId);
  assert.strictEqual(first.status, "ok");
  const session = { pending: { actionId: first.confirm.actionId }, collecting: {} };
  const yes = await processMessage(makeCtx(), session, "haan", deps);
  assert.match(yes.reply, /submit ho gayi/);
  assert.strictEqual(yes.event, "write_action");
  assert.strictEqual(t.writer.state.created.length, 1);

  const t2 = setup();
  const deps2 = { ...deps, toolDeps: t2.toolDeps, confirmEngine: t2.engine };
  const f2 = await processMessage(makeCtx(), { pending: {}, collecting: {} }, "kal ki sick leave apply karo bukhar hai", deps2);
  const other = await processMessage(makeCtx(), { pending: { actionId: f2.confirm.actionId }, collecting: {} }, "mera leave balance kitna hai", { ...deps2, route: async () => { throw new Error("quick path expected"); } });
  assert.strictEqual(other.tool, "get_leave_balance");
  assert.strictEqual(t2.store.state.pending, null);
  const late = await t2.engine.confirm({ ctx: makeCtx(), sessionId: "s1", actionId: f2.confirm.actionId, decision: "yes", lang: "hinglish", deps: t2.baseDeps });
  assert.strictEqual(late.errorCode, "EXPIRED_CONFIRMATION");
  assert.strictEqual(t2.writer.state.created.length, 0);
});

test("pipeline: write flag off -> action is 'not supported', nothing pending", async () => {
  const t = setup();
  const route = { ok: true, route: { intent: "action", tool: "apply_leave", topic: null, params: { startDate: "kal" }, emotion: "neutral", language: "hinglish", confidence: 0.95, lowConfidence: false } };
  const r = await processMessage(makeCtx(), { pending: {}, collecting: {} }, "kal leave apply karo", { route: async () => route, bump: async () => 1, reset: async () => 0, saveCollecting: async () => null, logUnanswered: async () => null, toolDeps: t.toolDeps, confirmEngine: t.engine, writeEnabled: false });
  assert.ok(!r.confirm);
  assert.strictEqual(t.store.state.pending, null);
});

test("idempotency key: same params same key; different dates differ", () => {
  const tool = { name: "apply_leave" };
  const a = makeKey(makeCtx(), tool, { leaveType: "sl", startDate: "2026-12-16" }, null);
  assert.strictEqual(a, makeKey(makeCtx(), tool, { startDate: "2026-12-16", leaveType: "sl" }, null));
  assert.notStrictEqual(a, makeKey(makeCtx(), tool, { leaveType: "sl", startDate: "2026-12-17" }, null));
  assert.notStrictEqual(a, makeKey(makeCtx({ userId: "u2" }), tool, { leaveType: "sl", startDate: "2026-12-16" }, null));
});

test("leave writer: mirrors the app's Leave.create fields, notifies the same way, cancel is status-guarded", async () => {
  const created = [];
  const notified = [];
  let filter = null;
  const writer = createLeaveWriter({
    models: {
      User: { findOne: () => ({ select: () => ({ lean: async () => ({ gender: "male", marital_status: "single", Under_manager: "m1", f_name: "Asha", l_name: "V", work_email: "a@x.com" }) }) }) },
      Leave: { create: async (doc) => { created.push(doc); return { _id: "id1", status: doc.status }; }, findOneAndDelete: (f) => { filter = f; return { lean: async () => ({ _id: "id1" }) }; } },
    },
    utils: { parseISTDateOnly: (k) => new Date(`${k}T00:00:00+05:30`), resolveCustomRouting: async () => null, notifyLeaveApplied: async (n) => { notified.push(n); } },
  });
  const ctx = makeCtx();
  const res = await writer.createLeave(ctx, { leaveType: "el", startKey: "2026-12-16", endKey: "2026-12-17", days: 2, reason: "kaam" });
  assert.strictEqual(res.ok, true);
  const doc = created[0];
  assert.deepStrictEqual({ org: doc.organisation_id, emp: doc.employee, mgr: doc.manager, role: doc.applicantRole, status: doc.status, to: doc.directed_to, model: doc.directed_to_model, days: doc.days, name: doc.applicantName }, { org: "o1", emp: "u1", mgr: "m1", role: "Employee", status: "pending_manager", to: "m1", model: "Manager", days: 2, name: "Asha V" });
  assert.strictEqual(doc.startDate.toISOString(), "2026-12-15T18:30:00.000Z");
  assert.deepStrictEqual({ h: notified[0].handlerModel, id: notified[0].handlerId, type: notified[0].leaveType }, { h: "Manager", id: "m1", type: "el" });
  await writer.deleteOwnPending(ctx, "id1");
  assert.deepStrictEqual(filter, { _id: "id1", organisation_id: "o1", employee: "u1", status: "pending_manager" });
});
