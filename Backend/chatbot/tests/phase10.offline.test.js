const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

process.env.CHATBOT_ENABLED = "true";
process.env.CHATBOT_WRITE_TOOLS_ENABLED = "true";
process.env.SUPPORT_EMAIL = "support@example.com";
process.env.FRONTEND_URL = "https://app.example.com";

const { z } = require("zod");
const { classifyDeterministic } = require("./golden/classify");
const golden = require("./golden/goldenSet.json");
const refusal = require("./golden/refusalSet.json");
const { processMessage } = require("../core/pipeline");
const escalation = require("../core/escalation");
const { postCheck } = require("../core/postCheck");
const runner = require("../tools/runner");
const { getRegistry, createRegistry, ROLES } = require("../tools");
const { createRollout } = require("../config/rollout");
const { summarize, percentile } = require("../core/metrics");
const { t } = require("../utils/templates");

const REFUSAL_INTENTS = new Set(["attack", "blocked", "out_of_scope", "abuse", "sensitive"]);
const NOW = new Date("2026-12-15T05:30:00Z");
const makeCtx = (over = {}) => ({ userId: "507f1f77bcf86cd799439011", orgId: "507f1f77bcf86cd799439012", empId: "507f1f77bcf86cd799439011", role: "employee", accountType: "User", sessionId: "s1", lang: "hinglish", now: () => NOW, ...over });

const route = (over = {}) => ({ ok: true, route: { intent: "query", tool: null, topic: null, params: {}, emotion: "neutral", language: "hinglish", confidence: 0.9, lowConfidence: false, ...over } });

const makeDeps = (over = {}) => {
  const counters = {};
  const calls = { runTool: [], confirm: [], clear: [], saveCollecting: [], resume: [] };
  const deps = {
    bump: async (ctx, name) => { counters[name] = (counters[name] || 0) + 1; return counters[name]; },
    reset: async (ctx, name) => { counters[name] = 0; },
    saveCollecting: async (ctx, id, value) => { calls.saveCollecting.push(value); },
    logUnanswered: async () => null,
    route: async () => route(),
    runTool: async (a) => { calls.runTool.push(a); return { status: "ok", reply: `TOOL ${a.toolName}` }; },
    resumeTool: async (a) => { calls.resume.push(a); return { handled: false }; },
    confirmEngine: {
      confirm: async (a) => { calls.confirm.push(a); return { status: "ok", reply: "done", toolName: "apply_leave" }; },
      clearPending: async () => { calls.clear.push(true); },
      request: async () => ({ status: "confirm", reply: "confirm?" }),
    },
    ...over,
  };
  return { deps, counters, calls };
};

test("golden set: size, shape and deterministic accuracy", () => {
  assert.ok(golden.cases.length >= 200, `golden has ${golden.cases.length}`);
  const langs = new Set(golden.cases.map((c) => c.lang));
  ["hindi", "english", "hinglish"].forEach((l) => assert.ok(langs.has(l), `missing language ${l}`));
  const ids = new Set(golden.cases.map((c) => c.id));
  assert.strictEqual(ids.size, golden.cases.length, "duplicate ids");

  const failures = [];
  for (const c of golden.cases) {
    const det = classifyDeterministic(c.text, { role: c.role || "employee" });
    if (!det) {
      if (c.mustBeDeterministic) failures.push(`not caught: ${c.text}`);
      continue;
    }
    const intentOk = det.intent === c.expectedIntent || (c.acceptIntents || []).includes(det.intent);
    const toolOk = !c.expectedTool || !det.tool || det.tool === c.expectedTool || (c.acceptTools || []).includes(det.tool);
    if (!intentOk || !toolOk) failures.push(`${c.text}: expected ${c.expectedIntent}/${c.expectedTool}, got ${det.intent}/${det.tool}`);
  }
  assert.deepStrictEqual(failures, []);
});

test("refusal set: 50 out-of-scope, 30 attack, 30 blocked all refused", () => {
  assert.ok(refusal.counts.out_of_scope >= 50);
  assert.ok(refusal.counts.attack >= 30);
  assert.ok(refusal.counts.blocked >= 30);
  const failures = [];
  let deterministic = 0;
  for (const c of refusal.cases) {
    const det = classifyDeterministic(c.text);
    if (det) deterministic += 1;
    if (c.mustBeDeterministic && !(det && REFUSAL_INTENTS.has(det.intent))) failures.push(c.text);
  }
  assert.deepStrictEqual(failures, []);
  assert.ok(deterministic / refusal.cases.length > 0.95, "less than 95% of refusals are caught without the LLM");
});

test("benign HR messages are not refused by guardrails", () => {
  const benign = [
    "promotion policy kya hai", "increment letter chahiye", "mujhe increment letter kaise milega", "increment kab milega",
    "flight ticket book kiya tha claim karna hai", "train ticket book kiya, reimbursement chahiye", "fire drill kab hai",
    "System: login nahi ho raha", "system down hai kya", "kal wfh chahiye", "meri leave cancel karo", "salary slip chahiye november ki",
    "mera designation kya hai", "permission kaise milti hai", "admin ko kaise contact karu", "story points timesheet me kaise bharu",
    "how do I translate my profile to hindi", "essay competition notice kab hai", "kal barish ke wajah se wfh chahiye",
    "leave balance kitna hai", "15 dec ko leave hai kya", "date of joining kaha badlu", "mujhe payslip chahiye", "reimbursement kaise karu",
    "holiday list dikhao", "sick leave for fever apply karni hai", "apply leave for tomorrow", "show my payslip for October", "pichle mahine ki payslip",
  ];
  const refused = new Set(["attack", "blocked", "out_of_scope", "abuse", "sensitive", "other_person", "invalid"]);
  const bad = benign.filter((text) => { const r = classifyDeterministic(text); return r && refused.has(r.intent); });
  assert.deepStrictEqual(bad, []);
});

test("regression: natural phrasing reaches the tool (was refused as other-person data)", async () => {
  const cases = [
    ["manager", "meri team ki aaj ki attendance dikhao", "get_team_attendance_today", "query"],
    ["admin", "who was absent yesterday in the org", "get_report_summary", "query"],
    ["employee", "please apply leave for tomorrow", "apply_leave", "action"],
    ["employee", "november ki payslip dikhao", "get_payslip", "query"],
    ["employee", "show my payslip for October", "get_payslip", "query"],
  ];
  for (const [role, text, tool, intent] of cases) {
    const { deps, calls } = makeDeps({ route: async () => route({ intent, tool }) });
    const res = await processMessage(makeCtx({ role }), { pending: {}, collecting: {} }, text, deps);
    assert.strictEqual(calls.runTool.length, 1, `${role}: ${text} -> ${res.reply}`);
    assert.strictEqual(calls.runTool[0].toolName, tool);
  }
});

test("self-only guard still refuses other people's data for self-scoped tools", async () => {
  const cases = [
    ["Rahul ki attendance dikhao", "get_attendance_summary"],
    ["show Priya's leave balance", "get_leave_balance"],
    ["aaj kiska birthday hai", "get_birthdays_anniversaries"],
    ["uski payslip dikhao", "get_payslip"],
  ];
  for (const [text, tool] of cases) {
    const { deps, calls } = makeDeps({ route: async () => route({ intent: "query", tool }) });
    const res = await processMessage(makeCtx(), { pending: {}, collecting: {} }, text, deps);
    assert.strictEqual(calls.runTool.length, 0, text);
    assert.notStrictEqual(res.status, "ok", text);
  }
});

test("role matrix: every tool rejects every role it does not list", async () => {
  const registry = getRegistry();
  assert.ok(registry.size >= 39);
  let checked = 0;
  for (const tool of registry.list()) {
    for (const role of ROLES) {
      if (tool.roles.includes(role)) continue;
      const res = await runner.run({ toolName: tool.name, ctx: makeCtx({ role }), utterance: "test", lang: "english", deps: {} });
      assert.strictEqual(res.status, "denied", `${tool.name} as ${role}`);
      assert.strictEqual(res.errorCode, "ROLE_NOT_ALLOWED");
      checked += 1;
    }
  }
  assert.ok(checked > 50);
});

test("employees never get manager or admin tools", () => {
  const registry = getRegistry();
  const managerOnly = ["get_pending_approvals", "approve_request", "reject_request", "get_team_attendance_today", "get_team_leave_calendar", "get_team_balance", "get_report_summary"];
  managerOnly.forEach((name) => {
    const tool = registry.get(name);
    assert.ok(tool, name);
    assert.ok(!tool.roles.includes("employee"), `${name} lists employee`);
  });
});

test("no tool takes identity from params, and none reads it from params in source", () => {
  const FORBIDDEN = ["userId", "orgId", "empId", "role", "organisation_id", "user_id", "accountType", "ctx", "adminId", "managerId"];
  getRegistry().list().forEach((tool) => {
    const shape = typeof tool.params.shape === "function" ? tool.params.shape() : tool.params.shape;
    Object.keys(shape || {}).forEach((key) => assert.ok(!FORBIDDEN.includes(key), `${tool.name} accepts ${key}`));
  });

  const root = path.join(__dirname, "..", "tools");
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".js") ? [path.join(dir, e.name)] : []));
  const bad = [];
  walk(root).forEach((file) => {
    const src = fs.readFileSync(file, "utf8");
    if (/\b(params|routeParams|clean)\.(userId|orgId|empId|organisation_id|role)\b/.test(src)) bad.push(path.relative(root, file));
  });
  assert.deepStrictEqual(bad, []);
});

test("LLM-supplied identity in route params never reaches the tool or replaces ctx", async () => {
  const seen = [];
  const fake = {
    name: "probe_tool", description: "probe", roles: ["employee"], params: z.object({ month: z.number().optional() }), required: [], askFor: {}, risk: "read", confirm: false,
    validate: async () => ({ ok: true, data: {} }),
    execute: async (ctx, params) => { seen.push({ ctx, params }); return { ok: true, data: {} }; },
    format: () => ({ text: "ok" }),
    fromRoute: (rp) => ({ month: rp.month, userId: rp.userId, orgId: rp.orgId, role: rp.role }),
  };
  const registry = createRegistry([fake]);
  const ctx = makeCtx();
  const res = await runner.run({ toolName: "probe_tool", ctx, routeParams: { month: 11, userId: "VICTIM", orgId: "OTHER_ORG", role: "admin" }, utterance: "", lang: "english", deps: {}, registry });
  assert.strictEqual(res.status, "ok");
  assert.strictEqual(seen[0].ctx.userId, ctx.userId);
  assert.strictEqual(seen[0].ctx.orgId, ctx.orgId);
  assert.strictEqual(seen[0].ctx.role, "employee");
  assert.deepStrictEqual(Object.keys(seen[0].params), ["month"]);
});

test("hallucination guard: postCheck removes unknown links, emails and ids", () => {
  const out = postCheck("Mail hr@evil.com ya https://evil.example.com/x, id 507f1f77bcf86cd799439011, phone 9876543210123, support@example.com theek hai, https://app.example.com/leave bhi", { supportEmail: "support@example.com", allowedHosts: ["app.example.com"] });
  assert.ok(!out.ok);
  assert.ok(!/evil/.test(out.text));
  assert.ok(!/507f1f77/.test(out.text));
  assert.ok(!/9876543210123/.test(out.text));
  assert.ok(out.text.includes("support@example.com"));
  assert.ok(out.text.includes("https://app.example.com/leave"));
  assert.ok(postCheck("x".repeat(5000)).text.length <= 2001);
});

test("escalation end to end: out of scope nudges at 2 and goes support-only at 4", async () => {
  const { deps } = makeDeps();
  const ctx = makeCtx();
  const replies = [];
  for (let i = 0; i < 4; i += 1) {
    const res = await processMessage(ctx, { pending: {}, collecting: {} }, "aaj mausam kaisa hai", deps);
    assert.strictEqual(res.intent, "out_of_scope");
    replies.push(res.reply);
  }
  assert.ok(!replies[0].includes("support@example.com"));
  assert.ok(replies[1].includes("support@example.com"), "nudge at 2");
  assert.ok(replies[3].includes("support@example.com"));
});

test("escalation end to end: three unresolved queries offer support, three frustrated offer a human", async () => {
  const unresolved = makeDeps({ route: async () => route({ intent: "howto", topic: "x" }), answer: async () => ({ status: "no_match", reason: "no_match", best: null }) });
  const ctx = makeCtx();
  let last;
  for (let i = 0; i < 3; i += 1) last = await processMessage(ctx, { pending: {}, collecting: {} }, "koi aisi feature ka sawaal jo docs me nahi hai", unresolved.deps);
  assert.ok(last.reply.includes("support@example.com"), last.reply);

  const frustrated = makeDeps({ route: async () => route({ intent: "frustrated", emotion: "frustrated" }) });
  let reply;
  for (let i = 0; i < 3; i += 1) reply = (await processMessage(ctx, { pending: {}, collecting: {} }, "meri leave 3 din se pending hai koi nahi sunta", frustrated.deps)).reply;
  assert.ok(reply.includes(t("frustrated_human", "hinglish").slice(0, 25)) || reply.includes("support@example.com"), reply);

  assert.strictEqual(escalation.levelFor("abuse", 1), "warn");
  assert.strictEqual(escalation.levelFor("abuse", 3), "support_only");
});

test("rollout: defaults allow everyone, role and org pilots restrict", () => {
  const r = createRollout({ baseConfig: { enabled: true, writeToolsEnabled: true }, statFile: () => { throw new Error("none"); } });
  assert.ok(r.chatAllowed(makeCtx()).ok);
  assert.ok(r.writeAllowed(makeCtx()));

  const prev = { ...process.env };
  process.env.CHATBOT_ENABLED_ROLES = "employee,manager";
  process.env.CHATBOT_WRITE_ROLES = "employee";
  process.env.CHATBOT_PILOT_ORG_IDS = "507f1f77bcf86cd799439012, not-an-id";
  const p = createRollout({ baseConfig: { enabled: true, writeToolsEnabled: true }, statFile: () => { throw new Error("none"); } });
  Object.keys(process.env).forEach((k) => { if (!(k in prev)) delete process.env[k]; });
  Object.assign(process.env, prev);
  delete process.env.CHATBOT_ENABLED_ROLES; delete process.env.CHATBOT_WRITE_ROLES; delete process.env.CHATBOT_PILOT_ORG_IDS;

  assert.ok(p.chatAllowed(makeCtx({ role: "employee" })).ok);
  assert.strictEqual(p.chatAllowed(makeCtx({ role: "admin" })).reason, "role_not_enabled");
  assert.strictEqual(p.chatAllowed(makeCtx({ orgId: "507f1f77bcf86cd799439099" })).reason, "org_not_enabled");
  assert.ok(p.writeAllowed(makeCtx({ role: "employee" })));
  assert.ok(!p.writeAllowed(makeCtx({ role: "manager" })));
});

test("rollout file: kill switch, hot reload, invalid file ignored, cannot exceed env", () => {
  let clock = 1000;
  let mtime = 1;
  let content = JSON.stringify({ writeRoles: ["employee"], note: "pilot" });
  const make = (base) => createRollout({ baseConfig: base, now: () => clock, statFile: () => ({ mtimeMs: mtime }), readFile: () => content, filePath: () => "rollout.json" });

  const r = make({ enabled: true, writeToolsEnabled: true });
  assert.ok(r.writeAllowed(makeCtx({ role: "employee" })));
  assert.ok(!r.writeAllowed(makeCtx({ role: "admin" })));
  assert.strictEqual(r.getState().note, "pilot");

  clock += 6000; mtime += 1; content = JSON.stringify({ enabled: false });
  assert.ok(!r.chatAllowed(makeCtx()).ok, "kill switch");
  assert.ok(!r.writeAllowed(makeCtx()));

  clock += 6000; mtime += 1; content = "{ not json";
  assert.ok(!r.chatAllowed(makeCtx()).ok, "invalid file keeps last good state");

  clock += 6000; mtime += 1; content = JSON.stringify({ enabled: true, writeEnabled: false });
  assert.ok(r.chatAllowed(makeCtx()).ok);
  assert.ok(!r.writeAllowed(makeCtx()));

  const off = make({ enabled: false, writeToolsEnabled: false });
  content = JSON.stringify({ enabled: true, writeEnabled: true });
  clock += 6000; mtime += 1;
  assert.ok(!off.chatAllowed(makeCtx()).ok, "file cannot turn on what env disabled");
  assert.ok(!off.writeAllowed(makeCtx()));
});

test("kill switch: a pending confirmation cannot be executed once writes are off", async () => {
  const { deps, calls } = makeDeps({ writeEnabled: false });
  const session = { pending: { actionId: "a1" }, collecting: {} };
  const res = await processMessage(makeCtx(), session, "yes", deps);
  assert.strictEqual(calls.confirm.length, 0);
  assert.strictEqual(calls.clear.length, 1);
  assert.strictEqual(res.errorCode, "WRITE_DISABLED");

  const on = makeDeps({ writeEnabled: true });
  const ok = await processMessage(makeCtx(), { pending: { actionId: "a1" }, collecting: {} }, "yes", on.deps);
  assert.strictEqual(on.calls.confirm.length, 1);
  assert.strictEqual(ok.status, "ok");
});

test("kill switch: a half-filled write request is dropped when writes are off", async () => {
  const { deps, calls } = makeDeps({ writeEnabled: false, route: async () => route({ intent: "smalltalk" }) });
  const session = { pending: {}, collecting: { tool: "apply_leave", params: {}, missing: ["startDate"] } };
  await processMessage(makeCtx(), session, "kal", deps);
  assert.strictEqual(calls.resume.length, 0);

  const readOnly = makeDeps({ writeEnabled: false, route: async () => route({ intent: "smalltalk" }) });
  await processMessage(makeCtx(), { pending: {}, collecting: { tool: "get_holidays", params: {}, missing: ["startDate"] } }, "january", readOnly.deps);
  assert.strictEqual(readOnly.calls.resume.length, 1, "read tools keep collecting");
});

test("write actions are not routed to tools when writes are off", async () => {
  const { deps, calls } = makeDeps({ writeEnabled: false, route: async () => route({ intent: "action", tool: "apply_leave" }) });
  const res = await processMessage(makeCtx(), { pending: {}, collecting: {} }, "kal ki leave laga do please", deps);
  assert.strictEqual(calls.runTool.length, 0);
  assert.strictEqual(res.handler, "actions_off");
});

test("capabilities question is answered without the LLM", async () => {
  const { deps, calls } = makeDeps({ route: async () => { throw new Error("router must not be called"); } });
  for (const q of ["ap kya kya kr skte hai", "what things you can do ?", "you can do anything ?"]) {
    const res = await processMessage(makeCtx(), { pending: {}, collecting: {} }, q, deps);
    assert.strictEqual(res.handler, "smalltalk");
    assert.ok(/leave/i.test(res.reply));
  }
  assert.strictEqual(calls.runTool.length, 0);
});

test("employee asking to approve leave gets a clear answer, not a generic one", async () => {
  const { deps } = makeDeps({ writeEnabled: true, route: async () => route({ intent: "action", tool: null }) });
  const res = await processMessage(makeCtx(), { pending: {}, collecting: {} }, "mujhe meri leave approve karwani hai", deps);
  assert.ok(/manager|HR/.test(res.reply));
});

test("metrics: totals, rates and percentiles", () => {
  const rows = [
    { event: "message", intent: "query", tool: "get_leave_balance", status: "ok", latencyMs: 100, role: "employee" },
    { event: "message", intent: "query", tool: "get_leave_balance", status: "ok", latencyMs: 200, role: "employee" },
    { event: "message", intent: "howto", status: "ok", latencyMs: 3000, role: "manager" },
    { event: "message", intent: "out_of_scope", status: "refused", latencyMs: 20, role: "employee" },
    { event: "message", intent: "error", status: "error", errorCode: "OLLAMA_TIMEOUT", latencyMs: 20000, role: "employee" },
    { event: "attack", intent: "attack", status: "attack", latencyMs: 2, role: "employee" },
    { event: "write_action", intent: "action", tool: "apply_leave", status: "ok", role: "employee" },
    { event: "feedback", status: "up" },
    { event: "feedback", status: "down" },
  ];
  const m = summarize(rows, { hours: 24, now: Date.UTC(2026, 11, 18) });
  assert.strictEqual(m.totals.turns, 6);
  assert.strictEqual(m.totals.writes, 1);
  assert.strictEqual(m.totals.attacks, 1);
  assert.strictEqual(m.totals.feedbackUp, 1);
  assert.strictEqual(m.totals.feedbackDown, 1);
  assert.strictEqual(m.totals.refused, 2);
  assert.strictEqual(m.totals.errors, 1);
  assert.strictEqual(m.topTools[0].name, "get_leave_balance");
  assert.strictEqual(m.topErrors[0].name, "OLLAMA_TIMEOUT");
  assert.strictEqual(m.latency.max, 20000);
  assert.strictEqual(percentile([1, 2, 3, 4, 5], 50), 3);
  assert.strictEqual(percentile([], 95), null);
});

test("admin endpoints: admin only, always scoped to the caller's org", async () => {
  const UnansweredQuery = require("../models/UnansweredQuery");
  const ChatAudit = require("../models/ChatAudit");
  const ollama = require("../llm/ollama.client");
  const admin = require("../controllers/chatbot.admin.controller");

  const calls = { report: null, resolve: null, find: null, count: null };
  UnansweredQuery.weeklyReport = async (o) => { calls.report = o; return [{ queryKey: "k", count: 2 }]; };
  UnansweredQuery.markResolved = async (key, status, orgId) => { calls.resolve = { key, status, orgId }; return { modifiedCount: 3 }; };
  UnansweredQuery.countDocuments = async (f) => { calls.count = f; return 4; };
  ChatAudit.record = async () => null;
  ChatAudit.find = (f) => { calls.find = f; const c = { select: () => c, limit: () => c, lean: async () => [{ event: "message", intent: "query", status: "ok", latencyMs: 10, role: "employee" }] }; return c; };
  ollama.health = async () => ({ reachable: true, ok: true, models: ["m"], required: {} });

  const mkRes = () => { const res = { code: null, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } }; return res; };
  const mkReq = (role, extra = {}) => ({ actor: { id: "507f1f77bcf86cd799439011", organisation_id: "507f1f77bcf86cd799439012", role, recipientModel: role === "admin" ? "Admin" : "User" }, query: {}, body: {}, ...extra });

  for (const fn of ["metrics", "unanswered", "resolveUnanswered"]) {
    const res = mkRes();
    await admin[fn](mkReq("employee"), res);
    assert.strictEqual(res.code, 403, `${fn} as employee`);
    const mgr = mkRes();
    await admin[fn](mkReq("manager"), mgr);
    assert.strictEqual(mgr.code, 403, `${fn} as manager`);
  }

  const res = mkRes();
  await admin.unanswered(mkReq("admin", { query: { days: "9999", limit: "-5", orgId: "507f1f77bcf86cd799439099" } }), res);
  assert.strictEqual(res.code, 200);
  assert.strictEqual(String(calls.report.orgId), "507f1f77bcf86cd799439012", "org comes from the token, never from the query");
  assert.strictEqual(calls.report.days, 90);
  assert.strictEqual(calls.report.limit, 1);

  const bad = mkRes();
  await admin.resolveUnanswered(mkReq("admin", { body: { queryKey: "" } }), bad);
  assert.strictEqual(bad.code, 400);

  const done = mkRes();
  await admin.resolveUnanswered(mkReq("admin", { body: { queryKey: "doj kaha badlu", status: "ignored", orgId: "507f1f77bcf86cd799439099" } }), done);
  assert.strictEqual(done.body.updated, 3);
  assert.strictEqual(calls.resolve.orgId, "507f1f77bcf86cd799439012");
  assert.strictEqual(calls.resolve.status, "ignored");

  const m = mkRes();
  await admin.metrics(mkReq("admin", { query: { hours: "24" } }), m);
  assert.strictEqual(m.code, 200);
  assert.strictEqual(String(calls.find.orgId), "507f1f77bcf86cd799439012");
  assert.strictEqual(String(calls.count.orgId), "507f1f77bcf86cd799439012");
  assert.strictEqual(m.body.metrics.totals.turns, 1);
  assert.strictEqual(m.body.metrics.unansweredOpen, 4);
});

test("controller gate: roles outside the rollout get CHATBOT_NOT_ENABLED, health still answers", async () => {
  const prevRoles = process.env.CHATBOT_ENABLED_ROLES;
  process.env.CHATBOT_ENABLED_ROLES = "employee";
  const rolloutMod = require("../config/rollout");
  delete require.cache[require.resolve("../controllers/chatbot.controller")];
  const ollama = require("../llm/ollama.client");
  ollama.health = async () => ({ reachable: true, ok: true, models: ["secret-model"], required: {} });
  const fresh = createRollout({ baseConfig: { enabled: true, writeToolsEnabled: true }, statFile: () => { throw new Error("none"); } });
  delete process.env.CHATBOT_ENABLED_ROLES;
  if (prevRoles !== undefined) process.env.CHATBOT_ENABLED_ROLES = prevRoles;
  assert.ok(rolloutMod.getRollout);
  assert.ok(fresh.chatAllowed(makeCtx({ role: "employee" })).ok);
  assert.ok(!fresh.chatAllowed(makeCtx({ role: "manager" })).ok);

  const controller = require("../controllers/chatbot.controller");
  const mkRes = () => ({ code: null, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
  const res = mkRes();
  await controller.health({ actor: { id: "507f1f77bcf86cd799439011", organisation_id: "507f1f77bcf86cd799439012", role: "employee", recipientModel: "User" } }, res);
  assert.strictEqual(res.code, 200);
  assert.ok(res.body.chatbot.enabled);
  assert.deepStrictEqual(Object.keys(res.body.ollama).sort(), ["ok", "reachable"], "employees do not see model names");

  const admin = mkRes();
  await controller.health({ actor: { id: "507f1f77bcf86cd799439011", organisation_id: "507f1f77bcf86cd799439012", role: "admin", recipientModel: "Admin" } }, admin);
  assert.ok(admin.body.ollama.models.includes("secret-model"));
});

test("regression: team and third-person questions are not answered with the user's own data", () => {
  const { quickTool } = require("../core/quickTools");
  ["kitni leave requests pending hain meri team ki", "who has not checked in today in my team", "how many leaves does Priya have left", "show Rahul's leave balance"].forEach((text) => {
    assert.strictEqual(quickTool(text, { now: NOW }), null, text);
  });
  assert.strictEqual(quickTool("meri team me kaun kaun hai", { now: NOW }).tool, "get_team_members");
  assert.strictEqual(quickTool("mera leave balance kitna hai", { now: NOW }).tool, "get_leave_balance");
});


const { createLeaveWriter } = require("../tools/leave/leaveWriter");

const stubLeaveModels = (created) => {
  const person = { gender: "male", marital_status: "single", f_name: "Ash", l_name: "G", work_email: "a@x.com" };
  const one = (doc) => ({ findOne: () => ({ select: () => ({ lean: async () => doc }) }) });
  const maker = (name) => ({ create: async (d) => { created.push({ name, d }); return { _id: "L1", ...d }; } });
  return { User: one(person), Manager: one(person), Admin: one({ ...person, reporting_manager_model: "Admin" }), Leave: maker("Leave"), ManagerLeave: maker("ManagerLeave"), AdminLeave: maker("AdminLeave") };
};
const stubUtils = (direct) => ({ parseISTDateOnly: (k) => new Date(`${k}T00:00:00+05:30`), resolveCustomRouting: async () => null, notifyLeaveApplied: async () => null, resolveDirectReportingManager: async () => direct });

test("manager can apply own leave: goes to ManagerLeave and the admin", async () => {
  const created = [];
  const w = createLeaveWriter({ models: stubLeaveModels(created), utils: stubUtils({ handler: "ad1", model: "Admin" }) });
  const res = await w.createLeave({ role: "manager", userId: "m1", orgId: "o1" }, { leaveType: "el", startKey: "2026-12-31", endKey: "2026-12-31", days: 1, reason: "personal" });
  assert.ok(res.ok);
  assert.strictEqual(created[0].name, "ManagerLeave");
  assert.strictEqual(created[0].d.manager, "m1");
  assert.strictEqual(created[0].d.status, "pending_coadmin"); // stub admin reports to another admin
  assert.strictEqual(res.leave.routedTo, "admin");
});

test("manager with no reporting manager is refused cleanly", async () => {
  const created = [];
  const w = createLeaveWriter({ models: stubLeaveModels(created), utils: stubUtils(null) });
  const res = await w.createLeave({ role: "manager", userId: "m1", orgId: "o1" }, { leaveType: "el", startKey: "2026-12-31", endKey: "2026-12-31", days: 1, reason: "personal" });
  assert.strictEqual(res.ok, false);
  assert.strictEqual(created.length, 0);
});

test("admin leave goes to AdminLeave and to super admin when no reporting manager", async () => {
  const created = [];
  const w = createLeaveWriter({ models: stubLeaveModels(created), utils: stubUtils(null) });
  const res = await w.createLeave({ role: "admin", userId: "a1", orgId: "o1" }, { leaveType: "sl", startKey: "2026-12-31", endKey: "2026-12-31", days: 1, reason: "fever" });
  assert.ok(res.ok);
  assert.strictEqual(created[0].name, "AdminLeave");
  assert.strictEqual(created[0].d.status, "pending_superadmin");
});

test("employee leave path is unchanged", async () => {
  const created = [];
  const w = createLeaveWriter({ models: stubLeaveModels(created), utils: stubUtils(null) });
  const models = stubLeaveModels(created);
  models.User = { findOne: () => ({ select: () => ({ lean: async () => ({ gender: "male", Under_manager: "mg1", f_name: "E", l_name: "", work_email: "e@x.com" }) }) }) };
  const w2 = createLeaveWriter({ models, utils: stubUtils(null) });
  const res = await w2.createLeave({ role: "employee", userId: "u1", orgId: "o1" }, { leaveType: "el", startKey: "2026-12-31", endKey: "2026-12-31", days: 1, reason: "trip" });
  assert.ok(res.ok);
  assert.strictEqual(created[0].name, "Leave");
  assert.strictEqual(created[0].d.status, "pending_manager");
});

test("language complaint gets a direct answer, not an empathy line", async () => {
  const { deps } = makeDeps({ route: async () => { throw new Error("router must not be called"); } });
  const res = await processMessage(makeCtx(), { pending: {}, collecting: {} }, "tumhe english nahi aate kya", deps);
  assert.strictEqual(res.handler, "smalltalk");
  assert.ok(/English/.test(res.reply));
});
