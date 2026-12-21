process.env.CHATBOT_HINGLISH_REPLY = "hinglish";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.CHATBOT_ENABLED = "true";
process.env.SUPPORT_EMAIL = "support@example.com";
process.env.FRONTEND_URL = "https://app.example.com";

const { loadDocs, validateDoc, variantFor, docsHash } = require("../rag/docs");
const rag = require("../rag/search");
const { buildIndex, readIndex, isFresh } = require("../rag/buildIndex");
const { answerHowto, clearAnswerCache, mentionsPath } = require("../core/howto");
const { processMessage } = require("../core/pipeline");
const { evaluate } = require("../rag/evalSearch");
const { cosine } = require("../rag/text");

const { docs } = loadDocs();

test("knowledge base: all docs valid, unique, related ids exist", () => {
  assert.ok(docs.length >= 25);
  const ids = new Set(docs.map((d) => d.id));
  assert.strictEqual(ids.size, docs.length);
  docs.forEach((d) => {
    assert.ok(d.aliases.length >= 6, `${d.id} needs 6+ aliases`);
    d.related.forEach((r) => assert.ok(ids.has(r), `${d.id} -> ${r}`));
  });
});

test("validateDoc rejects bad docs", () => {
  assert.ok(validateDoc({ id: "Bad Id" }).length > 0);
  assert.ok(validateDoc({ id: "x_y", title: "t", aliases: ["a", "b", "c"], variants: [{ roles: ["employee", "ghost"], path: "p", steps: ["s"] }] }).length > 0);
  const dup = { id: "x_y", title: "t", aliases: ["a", "b", "c"], variants: [{ roles: ["employee"], path: "p", steps: ["s"] }, { roles: ["employee"], path: "q", steps: ["s"] }] };
  assert.ok(validateDoc(dup).some((e) => e.includes("more than one variant")));
});

test("lexical search: DOJ phrasings all land on change_doj", async () => {
  rag.reset();
  for (const q of ["doj kaha badlu", "joining date galat hai", "date of joining edit", "joinig date kaise badle"]) {
    const res = await rag.search({ query: q, role: "employee" });
    assert.strictEqual(res.hits[0].doc.id, "change_doj", q);
    assert.strictEqual(res.mode, "lexical");
  }
});

test("search accuracy on query set and negatives", async () => {
  rag.reset();
  const r = await evaluate();
  assert.ok(r.top3 / r.total >= 0.95, `top3 ${r.top3}/${r.total}`);
  assert.ok(r.top1 / r.total >= 0.9, `top1 ${r.top1}/${r.total}`);
  assert.strictEqual(r.falsePositives.length, 0, JSON.stringify(r.falsePositives));
});

test("role filter: employee cannot get admin steps", async () => {
  rag.reset();
  const emp = await rag.search({ query: "naya employee add kaise kare", role: "employee" });
  assert.strictEqual(emp.hits[0].doc.id, "add_employee");
  assert.strictEqual(emp.hits[0].allowed, false);
  const adm = await rag.search({ query: "naya employee add kaise kare", role: "admin" });
  assert.strictEqual(adm.hits[0].allowed, true);
  assert.strictEqual(variantFor(adm.hits[0].doc, "admin").path, "Onboarding");
});

test("hybrid mode with injected vectors beats a weak lexical match", async () => {
  rag.reset();
  rag.ensureDocs();
  const dim = 4;
  const map = new Map(docs.map((d) => [d.id, [[0, 0, 0, 1]]]));
  map.set("view_payslip", [[1, 0, 0, 0]]);
  rag.setIndex(map);
  const res = await rag.search({ query: "xyzzy plugh", role: "employee", queryVector: [1, 0, 0, 0] });
  assert.strictEqual(res.mode, "hybrid");
  assert.strictEqual(res.hits[0].doc.id, "view_payslip");
  assert.ok(Math.abs(cosine([1, 0, 0, 0], [1, 0, 0, 0]) - 1) < 1e-9 && dim === 4);
  rag.reset();
});

test("buildIndex writes cache, isFresh detects changes", async () => {
  const file = path.join(os.tmpdir(), `rag-idx-${process.pid}.json`);
  const embedFn = async ({ input }) => input.map((t) => [t.length, 1, 0]);
  const idx = await buildIndex({ docs, embedFn, model: "fake", file });
  assert.strictEqual(idx.entries.length, docs.length);
  assert.strictEqual(idx.entries[0].vecs.length, 2);
  const back = readIndex(file);
  assert.ok(isFresh(back, docs, "fake"));
  assert.ok(!isFresh(back, docs.slice(1), "fake"));
  assert.ok(!isFresh(back, docs, "other-model"));
  fs.unlinkSync(file);
  assert.strictEqual(docsHash(docs), docsHash(docs));
});

const goodReply = "Settings > Contact info me jaakar Date of joining badliye.";

test("answerHowto: grounded LLM reply is used, then cached", async () => {
  rag.reset();
  clearAnswerCache();
  let calls = 0;
  const chatFn = async ({ messages }) => {
    calls += 1;
    assert.ok(messages[1].content.includes("Settings > Contact info"));
    assert.ok(messages[1].content.includes("User role: employee"));
    return { content: goodReply };
  };
  const a = await answerHowto({ question: "doj kaha badlu", role: "employee", chatFn });
  assert.strictEqual(a.status, "answered");
  assert.strictEqual(a.source, "llm");
  const b = await answerHowto({ question: "joining date galat hai", role: "employee", chatFn });
  assert.strictEqual(b.source, "cache");
  assert.strictEqual(calls, 1);
});

test("answerHowto: ungrounded or failed LLM falls back to template", async () => {
  rag.reset();
  clearAnswerCache();
  const bad = await answerHowto({ question: "date of joining edit", role: "admin", chatFn: async () => ({ content: "Bas Profile me dekh lijiye." }) });
  assert.strictEqual(bad.source, "template_ungrounded");
  assert.ok(bad.reply.includes("Settings > Contact > Date of joining"));
  assert.ok(bad.reply.includes("1. Open Settings from the sidebar."));
  const err = await answerHowto({ question: "date of joining edit", role: "admin", chatFn: async () => { throw Object.assign(new Error("x"), { code: "OLLAMA_TIMEOUT" }); } });
  assert.strictEqual(err.source, "template_llm_error");
});

test("answerHowto: denied role never calls LLM", async () => {
  rag.reset();
  clearAnswerCache();
  const a = await answerHowto({ question: "holidays kaha add karte hain", role: "employee", chatFn: async () => { throw new Error("must not be called"); } });
  assert.strictEqual(a.source, "template_denied");
  assert.ok(a.reply.includes("Admin"));
  assert.ok(!a.reply.includes("TorchX Management > Holidays"));
});

test("answerHowto: unknown question and abort", async () => {
  rag.reset();
  const a = await answerHowto({ question: "pizza order karna hai", role: "employee", chatFn: async () => ({ content: "x" }) });
  assert.strictEqual(a.status, "no_match");
  const ab = await answerHowto({ question: "doj", role: "employee", searchFn: async () => { throw Object.assign(new Error("a"), { code: "OLLAMA_ABORTED" }); } });
  assert.strictEqual(ab.status, "aborted");
});

test("mentionsPath checks every path segment", () => {
  const v = { path: "Settings > Contact info" };
  assert.ok(mentionsPath("Open settings then Contact info", v));
  assert.ok(!mentionsPath("Open settings", v));
});

const makeCtx = (role = "employee") => ({ userId: "u1", orgId: "o1", sessionId: "s1", role });
const makeDeps = (answered, route) => {
  const counters = { outOfScope: 0, unresolved: 0, frustrated: 0, abuse: 0, attack: 0 };
  const logged = [];
  return {
    counters,
    logged,
    route: async () => ({ ok: true, route: { intent: "howto", tool: null, topic: null, params: {}, emotion: "neutral", language: "hinglish", confidence: 0.9, lowConfidence: false, ...route } }),
    bump: async (c, name) => ++counters[name],
    reset: async (c, name) => { counters[name] = 0; },
    answer: async () => answered,
    logUnanswered: async (e) => { logged.push(e); },
  };
};

test("pipeline: howto answer is returned with notes", async () => {
  const deps = makeDeps({ status: "answered", reply: "Path: Settings > Contact info", docId: "change_doj", score: 0.97, mode: "lexical", source: "llm", roleAllowed: true });
  const r = await processMessage(makeCtx(), null, "doj kaha badlu", deps);
  assert.strictEqual(r.handler, "howto");
  assert.strictEqual(r.intent, "howto");
  assert.strictEqual(r.topic, "change_doj");
  assert.ok(r.reply.includes("Contact info"));
  assert.strictEqual(r.notes.source, "llm");
});

test("pipeline: unknown howto logs unanswered, says pata nahi, escalates after 3", async () => {
  const deps = makeDeps({ status: "no_match", reason: "no_match", best: { id: "view_payslip", score: 0.31 } });
  const r1 = await processMessage(makeCtx(), null, "koi alag feature kaise use kare", deps);
  assert.strictEqual(r1.handler, "howto_unknown");
  assert.ok(/not sure|pakka pata nahi/.test(r1.reply));
  await new Promise((res) => setImmediate(res));
  assert.strictEqual(deps.logged.length, 1);
  assert.strictEqual(deps.logged[0].bestDocId, "view_payslip");
  await processMessage(makeCtx(), null, "dusra unknown sawaal kaise kare", deps);
  const r3 = await processMessage(makeCtx(), null, "teesra unknown sawaal kaise kare", deps);
  assert.ok(r3.reply.includes("support@example.com"));
});

test("pipeline: policy intent also uses the knowledge base", async () => {
  const deps = makeDeps({ status: "answered", reply: "ok", docId: "leave_types", score: 0.9, mode: "lexical", source: "llm", roleAllowed: true }, { intent: "policy" });
  const r = await processMessage(makeCtx(), null, "kitne type ki leave hoti hai", deps);
  assert.strictEqual(r.handler, "howto");
});

test("pipeline: abort during howto returns aborted", async () => {
  const deps = makeDeps({ status: "aborted" });
  const r = await processMessage(makeCtx(), null, "doj kaha badlu", deps);
  assert.strictEqual(r.status, "aborted");
});
