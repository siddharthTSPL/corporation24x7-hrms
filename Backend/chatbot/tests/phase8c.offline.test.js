const test = require("node:test");
const assert = require("node:assert");

process.env.CHATBOT_ENABLED = "true";
process.env.SUPPORT_EMAIL = "support@example.com";
process.env.CHATBOT_WRITE_TOOLS_ENABLED = "true";

const runner = require("../tools/runner");
const { getRegistry } = require("../tools");
const { createConfirmEngine } = require("../core/confirm");
const { pickCategory, isSensitiveTopic } = require("../tools/tickets/common");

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

const D = (r) => Object.fromEntries(r.confirm.details.map((x) => { const i = x.indexOf(": "); return [x.slice(0, i), x.slice(i + 2)]; }));
const DEFAULT_WEEK = { existingStatus: null, draftCount: 5, totalMinutes: 2400, overtimeMinutes: 0 };

const setup = (o = {}) => {
  clock.t = NOW.getTime();
  const state = { tickets: [], dupChecks: [], submits: [] };
  const deps = {
    ticketWriter: {
      findOpenDuplicate: async (ctx, d) => { state.dupChecks.push(d); return o.dup || null; },
      createTicket: async (ctx, d) => {
        state.tickets.push(d);
        if (o.createFails) return { ok: false, code: "NOT_FOUND" };
        return { ok: true, ticket: { ticketNumber: `HRMS-${d.type.slice(0, 4).toUpperCase()}-2026-000${state.tickets.length}`, type: d.type, status: "open", slaDeadline: new Date("2027-01-05T00:00:00Z") } };
      },
    },
    timesheetWriter: {
      weekState: async (ctx, weekKey) => (o.weeks && o.weeks[weekKey]) || (o.weeks ? { existingStatus: null, draftCount: 0, totalMinutes: 0, overtimeMinutes: 0 } : DEFAULT_WEEK),
      getRouting: async () => (o.routing === undefined ? { status: "pending_manager" } : o.routing),
      submitWeek: async (ctx, weekKey) => {
        state.submits.push(weekKey);
        const w = (o.weeks && o.weeks[weekKey]) || DEFAULT_WEEK;
        return { ok: true, timesheet: { id: "T1", weekKey, status: o.routing === null ? "approved" : "pending_manager", totalMinutes: w.totalMinutes, overtimeMinutes: w.overtimeMinutes, entriesAdded: w.draftCount, merged: !!w.existingStatus } };
      },
    },
    access: { permission: async (ctx, path) => (o.perm && path in o.perm ? o.perm[path] : true), plan: async () => o.plan !== false },
  };
  const store = memoryStore();
  const engine = createConfirmEngine({ store, now: () => new Date(clock.t), ttlMs: 120000, dedupeMs: 600000 });
  const toolDeps = { ...deps, confirm: (a) => engine.request(a) };
  const start = (toolName, utterance, ctx, lang) => runner.run({ toolName, ctx: makeCtx(ctx), utterance, lang, deps: toolDeps });
  const answer = (r, utterance, lang) => runner.resume({ collecting: r.collecting, ctx: makeCtx(), utterance, lang, deps: toolDeps });
  const flow = async (toolName, first, ...answers) => {
    let r = await start(toolName, first);
    for (const a of answers) r = await answer(r, a);
    return r;
  };
  const confirm = (decision = "yes") => engine.confirm({ ctx: makeCtx(), sessionId: "s1", actionId: store.state.pending.actionId, decision, deps });
  return { state, store, deps, start, answer, flow, confirm, engine, toolDeps };
};

test("registry: ticket, feedback and timesheet are write tools with confirm and redaction", () => {
  const reg = getRegistry();
  ["create_ticket", "submit_feedback", "submit_timesheet"].forEach((n) => {
    assert.ok(reg.isWrite(n), n);
    assert.strictEqual(reg.get(n).confirm, true);
    assert.deepStrictEqual(reg.get(n).roles, n !== "submit_feedback" ? ["employee", "manager", "admin"] : ["employee"]);
    assert.strictEqual(typeof reg.get(n).confirmDetails, "function");
  });
  assert.strictEqual(typeof reg.get("create_ticket").redactParams, "function");
  assert.strictEqual(typeof reg.get("submit_feedback").redactParams, "function");
});

test("helpers: category keywords, sensitive topics", () => {
  assert.strictEqual(pickCategory("laptop bahut slow hai"), "technology_tools");
  assert.strictEqual(pickCategory("meri salary me galti hai"), "compensation_issue");
  assert.strictEqual(pickCategory("workload bahut zyada hai"), "workload_stress");
  assert.strictEqual(pickCategory("process_improvement"), "process_improvement");
  assert.strictEqual(pickCategory("kuch aur", {}), "");
  assert.strictEqual(pickCategory("other", { asking: true }), "other");
  assert.strictEqual(pickCategory("other"), "");
  assert.ok(isSensitiveTopic("mere manager ne harassment kiya"));
  assert.ok(isSensitiveTopic("unhone dhamki di"));
  assert.ok(isSensitiveTopic("उत्पीड़न हो रहा है"));
  assert.ok(!isSensitiveTopic("laptop slow hai"));
});

test("create_ticket: asks category, title and description one by one, then confirm card", async () => {
  const s = setup();
  let r = await s.start("create_ticket", "ticket banana hai");
  assert.strictEqual(r.status, "ask");
  assert.match(r.reply, /Kis tarah ki problem/);
  r = await s.answer(r, "technology tools");
  assert.strictEqual(r.status, "ask");
  assert.match(r.reply, /title/i);
  r = await s.answer(r, "Laptop bahut slow hai");
  assert.strictEqual(r.status, "ask");
  assert.match(r.reply, /poori detail/);
  r = await s.answer(r, "Laptop 3 din se bahut slow chal raha hai, kaam nahi ho pa raha.");
  assert.strictEqual(r.status, "confirm");
  assert.deepStrictEqual(Object.keys(D(r)), ["Type", "Category", "Title", "Details", "Priority", "Note"]);
  assert.match(D(r).Priority, /Medium/);
  assert.strictEqual(s.state.tickets.length, 0);
});

test("create_ticket: category taken from the first message, confirm creates one complaint ticket", async () => {
  const s = setup();
  let r = await s.flow("create_ticket", "wifi nahi chal raha ticket raise karo", "Office wifi down hai", "Pichle 2 din se office me wifi nahi chal raha hai.");
  assert.strictEqual(r.status, "confirm");
  const done = await s.confirm();
  assert.strictEqual(done.status, "ok");
  assert.strictEqual(s.state.tickets.length, 1);
  assert.deepStrictEqual(s.state.tickets[0], { type: "complaint", category: "technology_tools", title: "Office wifi down hai", description: "Pichle 2 din se office me wifi nahi chal raha hai.", anonymous: false });
  assert.match(done.reply, /HRMS-COMP-2026-0001/);
  assert.ok(done.card.data.items.some((i) => i.label === "Target date" && /Jan/.test(i.value)));
});

test("create_ticket: router params fill title and description; priority is never taken from the user", async () => {
  const s = setup();
  const r = await s.start("create_ticket", "laptop kharab hai", undefined);
  assert.strictEqual(r.status, "ask");
  const routed = await runner.run({ toolName: "create_ticket", ctx: makeCtx(), utterance: "laptop kharab hai", routeParams: { title: "Laptop kharab hai", description: "Laptop start hi nahi hota subah se", severity: "critical", category: "technology_tools" }, deps: s.toolDeps });
  assert.strictEqual(routed.status, "confirm");
  await s.confirm();
  assert.strictEqual(s.state.tickets[0].title, "Laptop kharab hai");
  assert.ok(!("severity" in s.state.tickets[0]));
});

test("create_ticket: sensitive matters are refused at the first message and never stored", async () => {
  const s = setup();
  const r = await s.start("create_ticket", "mere manager ne harassment kiya hai ticket banao");
  assert.strictEqual(r.status, "rejected");
  assert.match(r.reply, /sensitive/);
  assert.strictEqual(s.state.tickets.length, 0);
  const late = await s.flow("create_ticket", "ticket banana hai", "workload", "Kaam ka dabav", "Mujhe dhamki di ja rahi hai office me");
  assert.strictEqual(late.status, "rejected");
  assert.strictEqual(s.state.tickets.length, 0);
  const en = await setup().start("create_ticket", "I want to report fraud in my team", undefined);
  assert.strictEqual(en.status, "rejected");
});

test("create_ticket: duplicate open ticket, permission and plan gates", async () => {
  const dup = await setup({ dup: { ticketNumber: "HRMS-CMPL-2026-0009", status: "open" } }).flow("create_ticket", "ticket banana hai", "technology", "Laptop slow hai", "Laptop bahut slow chal raha hai.");
  assert.strictEqual(dup.status, "rejected");
  assert.strictEqual(dup.errorCode, "DUPLICATE_REQUEST");
  assert.match(dup.reply, /HRMS-CMPL-2026-0009/);

  const noPerm = await setup({ perm: { "tickets.can_raise_ticket": false } }).flow("create_ticket", "ticket banana hai", "technology", "Laptop slow hai", "Laptop bahut slow chal raha hai.");
  assert.strictEqual(noPerm.errorCode, "ROLE_NOT_ALLOWED");
  const noPlan = await setup({ plan: false }).flow("create_ticket", "ticket banana hai", "technology", "Laptop slow hai", "Laptop bahut slow chal raha hai.");
  assert.strictEqual(noPlan.errorCode, "ROLE_NOT_ALLOWED");
  assert.match(noPlan.reply, /TorchX Voice/);
});

test("create_ticket: too short title or description is asked again", async () => {
  const s = setup();
  let r = await s.flow("create_ticket", "ticket banana hai", "technology", "ok", "slow");
  assert.strictEqual(r.status, "ask");
  assert.match(r.reply, /Title/);
  r = await s.answer(r, "Laptop slow");
  assert.strictEqual(r.status, "ask");
  assert.match(r.reply, /Detail/);
  r = await s.answer(r, "Laptop bahut slow chal raha hai");
  assert.strictEqual(r.status, "confirm");
});

test("create_ticket: superadmin cannot use it, confirm twice makes one ticket, expiry works", async () => {
  const s = setup();
  const denied = await s.start("create_ticket", "ticket banana hai", { role: "superadmin" });
  assert.strictEqual(denied.status, "denied");

  await s.flow("create_ticket", "wifi issue ticket", "Wifi down", "Wifi 2 din se down hai office me.");
  const id = s.store.state.pending.actionId;
  const first = await s.confirm();
  const second = await s.engine.confirm({ ctx: makeCtx(), sessionId: "s1", actionId: id, decision: "yes", deps: s.deps });
  assert.strictEqual(first.status, "ok");
  assert.strictEqual(second.replay, true);
  assert.strictEqual(s.state.tickets.length, 1);

  const e = setup();
  await e.flow("create_ticket", "wifi issue ticket", "Wifi down", "Wifi 2 din se down hai office me.");
  clock.t += 121000;
  const late = await e.confirm();
  assert.strictEqual(late.errorCode, "EXPIRED_CONFIRMATION");
  assert.strictEqual(e.state.tickets.length, 0);
});

test("create_ticket: stored action params are redacted and writer failure is reported", async () => {
  const s = setup();
  await s.flow("create_ticket", "wifi issue ticket", "Wifi down", "Wifi 2 din se down hai office me bahut dikkat hai.");
  await s.confirm();
  const stored = [...s.store.state.actions.values()][0];
  assert.match(stored.params.description, /^\[\d+ chars\]$/);
  assert.ok(!JSON.stringify(stored.params).includes("bahut dikkat"));

  const f = setup({ createFails: true });
  await f.flow("create_ticket", "wifi issue ticket", "Wifi down", "Wifi 2 din se down hai office me.");
  const out = await f.confirm();
  assert.strictEqual(out.status, "rejected");
  assert.match(out.reply, /Ticket nahi ban paya/);
});

test("submit_feedback: suggestion flow asks kind, category, title, description and stores type suggestion", async () => {
  const s = setup();
  let r = await s.start("submit_feedback", "kuch bolna hai hr se");
  assert.strictEqual(r.status, "ask");
  assert.match(r.reply, /suggestion/);
  r = await s.answer(r, "suggestion");
  assert.match(r.reply, /kis bare me/i);
  r = await s.answer(r, "canteen");
  assert.match(r.reply, /title/i);
  r = await s.answer(r, "Canteen me variety badhao");
  r = await s.answer(r, "Canteen me roz same khana milta hai, menu me variety honi chahiye.");
  assert.strictEqual(r.status, "confirm");
  assert.strictEqual(D(r).Anonymous, "Nahi");
  const done = await s.confirm();
  assert.strictEqual(done.status, "ok");
  assert.strictEqual(s.state.tickets[0].type, "suggestion");
  assert.strictEqual(s.state.tickets[0].category, "benefits_perks");
  assert.strictEqual(s.state.dupChecks.length, 2);
});

test("submit_feedback: grievance, anonymous flag skips duplicate check and warns about My Tickets", async () => {
  const s = setup();
  let r = await s.start("submit_feedback", "anonymous grievance darj karni hai workload ke bare me");
  assert.strictEqual(r.status, "ask");
  r = await s.answer(r, "Workload bahut zyada");
  r = await s.answer(r, "Pichle 2 mahine se roz 12 ghante kaam karna pad raha hai.");
  assert.strictEqual(r.status, "confirm");
  assert.strictEqual(D(r).Anonymous, "Haan");
  const done = await s.confirm();
  assert.strictEqual(s.state.tickets[0].type, "grievance");
  assert.strictEqual(s.state.tickets[0].anonymous, true);
  assert.strictEqual(s.state.dupChecks.length, 0);
  assert.match(done.reply, /My Tickets/);
});

test("submit_feedback: a category that does not belong to the type is asked again", async () => {
  const s = setup();
  let r = await s.flow("submit_feedback", "suggestion dena hai salary ke bare me", "Salary badhao", "Salary structure me badlav ki zarurat hai.");
  assert.strictEqual(r.status, "ask");
  assert.match(r.reply, /categories/);
  r = await s.answer(r, "process");
  assert.strictEqual(r.status, "confirm");
});

test("submit_feedback: sensitive feedback, english reply and hindi reply", async () => {
  const s = setup();
  const r = await s.start("submit_feedback", "I want to file a grievance about sexual harassment", undefined, "english");
  assert.strictEqual(r.status, "rejected");
  assert.match(r.reply, /confidential ticket/);
  const hi = await setup().start("submit_feedback", "मुझे उत्पीड़न की शिकायत करनी है", undefined, "hindi");
  assert.strictEqual(hi.status, "rejected");
  assert.match(hi.reply, /संवेदनशील/);
});

test("submit_timesheet: current week default shows confirm card and submits once", async () => {
  const s = setup();
  const r = await s.start("submit_timesheet", "timesheet submit karo");
  assert.strictEqual(r.status, "confirm");
  const d = D(r);
  assert.match(d.Week, /14 Dec/);
  assert.strictEqual(d.Entries, "5");
  assert.match(d.Hours, /40/);
  assert.match(d["Goes to"], /reporting manager/);
  const id = s.store.state.pending.actionId;
  const done = await s.confirm();
  const again = await s.engine.confirm({ ctx: makeCtx(), sessionId: "s1", actionId: id, decision: "yes", deps: s.deps });
  assert.strictEqual(done.status, "ok");
  assert.strictEqual(again.replay, true);
  assert.deepStrictEqual(s.state.submits, ["2026-12-14"]);
  assert.match(done.reply, /submit ho gayi/);
});

test("submit_timesheet: last week phrases and a date inside the week map to that week's Monday", async () => {
  const s = setup();
  const last = await s.start("submit_timesheet", "pichle hafte ka timesheet submit karo");
  assert.match(D(last).Week, /7 Dec/);
  const en = await setup().start("submit_timesheet", "submit my timesheet for last week", undefined, "english");
  assert.match(D(en).Week, /7 Dec/);
  const byDate = await setup().start("submit_timesheet", "9 dec wale hafte ka timesheet submit karo");
  assert.match(D(byDate).Week, /7 Dec/);
  const thisWeek = await setup().start("submit_timesheet", "is hafte ki timesheet submit karo");
  assert.match(D(thisWeek).Week, /14 Dec/);
});

test("submit_timesheet: future week and older weeks are rejected", async () => {
  const future = await setup().start("submit_timesheet", "22 dec wale hafte ka timesheet submit karo");
  assert.strictEqual(future.status, "rejected");
  assert.match(future.reply, /Aane wale hafte/);
  const old = await setup().start("submit_timesheet", "30 nov wale hafte ka timesheet submit karo");
  assert.strictEqual(old.status, "rejected");
  assert.match(old.reply, /pichle hafte/);
});

test("submit_timesheet: no draft hours gives the app path, or hints at last week", async () => {
  const none = await setup({ weeks: {} }).start("submit_timesheet", "timesheet submit karo");
  assert.strictEqual(none.status, "rejected");
  assert.match(none.reply, /Timesheet > My Work/);
  const lastOnly = await setup({ weeks: { "2026-12-07": { existingStatus: null, draftCount: 3, totalMinutes: 1200, overtimeMinutes: 0 } } }).start("submit_timesheet", "timesheet submit karo");
  assert.strictEqual(lastOnly.status, "rejected");
  assert.match(lastOnly.reply, /pichle hafte ke draft hours hain/);
  const pending = await setup({ weeks: { "2026-12-14": { existingStatus: "pending_manager", draftCount: 0, totalMinutes: 0, overtimeMinutes: 0 } } }).start("submit_timesheet", "is hafte ka timesheet submit karo");
  assert.match(pending.reply, /Manager approval pending/);
});

test("submit_timesheet: already pending week merges, approved week resubmits, overtime shown", async () => {
  const merge = await setup({ weeks: { "2026-12-14": { existingStatus: "pending_manager", draftCount: 2, totalMinutes: 600, overtimeMinutes: 60 } } }).start("submit_timesheet", "timesheet submit karo");
  assert.strictEqual(merge.status, "confirm");
  const md = D(merge);
  assert.match(md["Goes to"], /Wahi approver/);
  assert.match(md.Note, /jud jayengi/);
  assert.ok(md.Overtime);
  const re = await setup({ weeks: { "2026-12-14": { existingStatus: "approved", draftCount: 1, totalMinutes: 300, overtimeMinutes: 0 } } }).start("submit_timesheet", "timesheet submit karo");
  assert.match(D(re).Note, /dobara approval/);
});

test("submit_timesheet: no approver set is shown as auto-approved; gates; role", async () => {
  const auto = await setup({ routing: null }).start("submit_timesheet", "timesheet submit karo");
  assert.match(D(auto)["Goes to"], /Auto-approved/);
  const noPerm = await setup({ perm: { "timesheet.can_access": false } }).start("submit_timesheet", "timesheet submit karo");
  assert.strictEqual(noPerm.errorCode, "ROLE_NOT_ALLOWED");
  const noPlan = await setup({ plan: false }).start("submit_timesheet", "timesheet submit karo");
  assert.strictEqual(noPlan.errorCode, "ROLE_NOT_ALLOWED");
  const mgr = await setup().start("submit_timesheet", "timesheet submit karo", { role: "superadmin" });
  assert.strictEqual(mgr.status, "denied");
});

test("submit_timesheet: changed draft state gets a new dedupe key, same state does not", async () => {
  const s = setup();
  await s.start("submit_timesheet", "timesheet submit karo");
  const first = s.store.state.pending.key;
  await s.confirm();
  await s.start("submit_timesheet", "timesheet submit karo");
  const sameState = s.store.state.pending.key;
  assert.strictEqual(first, sameState);
  const blocked = await s.confirm();
  assert.strictEqual(blocked.errorCode, "DUPLICATE_REQUEST");
  const changed = setup({ weeks: { "2026-12-14": { existingStatus: null, draftCount: 6, totalMinutes: 2700, overtimeMinutes: 0 } } });
  await changed.start("submit_timesheet", "timesheet submit karo");
  assert.notStrictEqual(changed.store.state.pending.key, first);
});
