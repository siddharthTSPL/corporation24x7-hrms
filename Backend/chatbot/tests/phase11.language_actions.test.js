const test = require("node:test");
const assert = require("node:assert");

process.env.CHATBOT_ENABLED = "true";
process.env.SUPPORT_EMAIL = "support@example.com";
delete process.env.CHATBOT_HINGLISH_REPLY;

const { replyLang } = require("../core/lang");
const { processMessage } = require("../core/pipeline");
const { buildReplyMessages } = require("../llm/prompts");
const { createRollout } = require("../config/rollout");
const { loadDocs } = require("../rag/docs");
const rag = require("../rag/search");

const NOW = new Date("2026-12-15T05:30:00Z");
const makeCtx = (over = {}) => ({ userId: "507f1f77bcf86cd799439011", orgId: "507f1f77bcf86cd799439012", empId: "x", role: "employee", accountType: "User", sessionId: "s1", lang: "english", now: () => NOW, ...over });

const makeDeps = (over = {}) => ({
  bump: async () => 1, reset: async () => {}, saveCollecting: async () => {}, logUnanswered: async () => null,
  runTool: async (a) => ({ status: "ok", reply: `TOOL ${a.toolName} lang=${a.lang}` }),
  route: async () => ({ ok: true, route: { intent: "smalltalk", tool: null, topic: null, params: {}, emotion: "neutral", language: "hindi", confidence: 0.9, lowConfidence: false } }),
  ...over,
});

test("reply language: English by default, Hindi only for Devanagari", () => {
  assert.strictEqual(replyLang("english"), "english");
  assert.strictEqual(replyLang("hinglish"), "english");
  assert.strictEqual(replyLang("hindi"), "hindi");
  assert.strictEqual(replyLang(undefined), "english");
  process.env.CHATBOT_HINGLISH_REPLY = "hinglish";
  assert.strictEqual(replyLang("hinglish"), "hinglish");
  process.env.CHATBOT_HINGLISH_REPLY = "bogus";
  assert.strictEqual(replyLang("hinglish"), "english");
  delete process.env.CHATBOT_HINGLISH_REPLY;
});

test("pipeline: Hinglish questions are answered in English, Devanagari in Hindi", async () => {
  const hing = await processMessage(makeCtx(), null, "mera leave balance kitna hai", makeDeps());
  assert.strictEqual(hing.language, "english");
  assert.ok(hing.reply.includes("lang=english"));

  const eng = await processMessage(makeCtx(), null, "what is my leave balance", makeDeps());
  assert.strictEqual(eng.language, "english");

  const hi = await processMessage(makeCtx(), null, "मेरी छुट्टी का बैलेंस कितना है", makeDeps());
  assert.strictEqual(hi.language, "hindi");

  const refusal = await processMessage(makeCtx(), null, "aaj mausam kaisa hai", makeDeps());
  assert.ok(/I can only help/.test(refusal.reply), refusal.reply);
  assert.ok(!/Main sirf/.test(refusal.reply));
});

test("router-reported language cannot force Hinglish or Hindi replies", async () => {
  const deps = makeDeps({ route: async () => ({ ok: true, route: { intent: "smalltalk", tool: null, topic: null, params: {}, emotion: "neutral", language: "hindi", confidence: 0.9, lowConfidence: false } }) });
  const res = await processMessage(makeCtx(), null, "hello there", deps);
  assert.strictEqual(res.language, "english");
});

test("reply prompt demands English, professional tone and never Hinglish", () => {
  const msgs = buildReplyMessages({ question: "doj kaha badlu", context: "x", lang: "hinglish" });
  assert.ok(msgs[0].content.includes("professional"));
  assert.ok(msgs[0].content.includes("Never reply in Hinglish"));
  assert.ok(msgs[1].content.startsWith("Reply language: english"));
  assert.ok(buildReplyMessages({ question: "q", lang: "hindi" })[1].content.startsWith("Reply language: hindi"));
});

test("knowledge base is English and covers approving requests and chatbot help", async () => {
  const { docs } = loadDocs();
  assert.ok(docs.length >= 51);
  const hinglish = /\b(kholiye|kijiye|dabaiye|chuniye|bhariye|dikhega|dikhte|karein|badaliye|banaiye|jodiye)\b/i;
  docs.forEach((d) => {
    assert.ok(!hinglish.test(d.title), `${d.id} title`);
    d.variants.forEach((v) => {
      v.steps.forEach((s) => assert.ok(!hinglish.test(s), `${d.id}: ${s}`));
      if (v.notes) assert.ok(!hinglish.test(v.notes), `${d.id} note`);
    });
    if (d.not_allowed_note) assert.ok(!hinglish.test(d.not_allowed_note), `${d.id} not_allowed_note`);
  });

  rag.reset();
  const mgr = await rag.search({ query: "how do I approve a leave request", role: "manager" });
  assert.strictEqual(mgr.hits[0].doc.id, "approve_leave");
  assert.ok(mgr.hits[0].allowed);
  const chat = await rag.search({ query: "approve request in chat", role: "admin" });
  assert.strictEqual(chat.hits[0].doc.id, "chatbot_approvals");
  const hindi = await rag.search({ query: "approve kaise kare", role: "manager" });
  assert.strictEqual(hindi.hits[0].doc.id, "approve_leave");
});

test("rollout.updateFile merges known keys only and reloads", () => {
  let stored = JSON.stringify({ writeRoles: ["employee"], secret: "keep-out" });
  let mtime = 1;
  const r = createRollout({
    baseConfig: { enabled: true, writeToolsEnabled: true },
    now: () => Date.now(), statFile: () => ({ mtimeMs: mtime }), readFile: () => stored, filePath: () => "rollout.json",
  });
  const state = r.updateFile({ writeEnabled: false, evil: true, writeRoles: ["manager", "hacker"], note: "n" }, { writeFile: (p, d) => { stored = d; mtime += 1; }, renameFile: () => {} });
  const saved = JSON.parse(stored);
  assert.strictEqual(saved.writeEnabled, false);
  assert.deepStrictEqual(saved.writeRoles, ["manager"]);
  assert.strictEqual(saved.evil, undefined);
  assert.strictEqual(saved.secret, "keep-out");
  assert.strictEqual(state.writeEnabled, false);

  const on = r.updateFile({ writeEnabled: true }, { writeFile: (p, d) => { stored = d; mtime += 1; }, renameFile: () => {} });
  assert.strictEqual(on.writeEnabled, true);
  const locked = createRollout({ baseConfig: { enabled: true, writeToolsEnabled: false }, statFile: () => ({ mtimeMs: 1 }), readFile: () => stored, filePath: () => "x" });
  assert.strictEqual(locked.getState().writeEnabled, false, "file cannot override a disabled .env");
});

test("admin toggle endpoint: view for admins, change only for super admin", async () => {
  const rolloutMod = require("../config/rollout");
  const ChatAudit = require("../models/ChatAudit");
  ChatAudit.record = async () => null;
  const calls = [];
  const fake = { getState: () => ({ enabled: true, writeEnabled: true, writeRoles: ["employee"], roles: [] }), updateFile: (p) => { calls.push(p); return { enabled: true, writeEnabled: p.writeEnabled, writeRoles: [], roles: [] }; } };
  const orig = rolloutMod.getRollout;
  rolloutMod.getRollout = () => fake;
  delete require.cache[require.resolve("../controllers/chatbot.admin.controller")];
  const admin = require("../controllers/chatbot.admin.controller");

  const mkRes = () => ({ code: null, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
  const mkReq = (role, body = {}) => ({ actor: { id: "507f1f77bcf86cd799439011", organisation_id: "507f1f77bcf86cd799439012", role, recipientModel: "X" }, query: {}, body });

  const emp = mkRes(); await admin.getRolloutState(mkReq("employee"), emp); assert.strictEqual(emp.code, 200); assert.strictEqual(emp.body.rollout, undefined);
  const adm = mkRes(); await admin.getRolloutState(mkReq("admin"), adm); assert.strictEqual(adm.code, 200); assert.strictEqual(adm.body.canEdit, false);
  const sup = mkRes(); await admin.getRolloutState(mkReq("superadmin"), sup); assert.strictEqual(sup.body.canEdit, true);

  const denied = mkRes(); await admin.setRolloutState(mkReq("admin", { writeEnabled: false }), denied); assert.strictEqual(denied.code, 403); assert.strictEqual(calls.length, 0);
  const bad = mkRes(); await admin.setRolloutState(mkReq("superadmin", { writeEnabled: "no" }), bad); assert.strictEqual(bad.code, 400);
  const empty = mkRes(); await admin.setRolloutState(mkReq("superadmin", {}), empty); assert.strictEqual(empty.code, 400);
  const ok = mkRes(); await admin.setRolloutState(mkReq("superadmin", { writeEnabled: false, role: "x" }), ok);
  assert.strictEqual(ok.code, 200);
  assert.strictEqual(calls[0].writeEnabled, false);
  assert.strictEqual(calls[0].role, undefined);
  rolloutMod.getRollout = orig;
});