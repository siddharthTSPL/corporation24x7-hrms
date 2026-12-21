const config = require("../config/env");
const ollama = require("../llm/ollama.client");
const { buildReplyMessages } = require("../llm/prompts");
const { t } = require("../utils/templates");
const { logger } = require("../utils/logger");
const rag = require("../rag/search");
const { docsHash } = require("../rag/docs");

const ROLE_LABEL = { employee: "Employee", manager: "Manager", admin: "Admin / HR", superadmin: "Super Admin" };
const HIGH_CONFIDENCE = 0.85;
const CACHE_MAX = 200;
const answerCache = new Map();

const INSTRUCTIONS = [
  "Answer the user's question using ONLY the documents inside <context>.",
  "Use the exact Path and menu names from CONTEXT, do not translate or rename them.",
  "Write one polite opening sentence that says where the feature is (the exact Path), then the numbered steps, then the Note from CONTEXT if there is one. Include every step from CONTEXT; do not skip or merge steps.",
  "Do not add steps, buttons, menus or policies that are not in CONTEXT.",
  "If a document says the feature is not available for the user's role, say that and give the note, nothing more.",
].join(" ");

const roleList = (roles) => roles.map((r) => ROLE_LABEL[r] || r).join(" / ");

const renderAllowed = (hit, lang) => {
  const { doc, variant } = hit;
  const lines = [`**${doc.title}**`, `**${t("howto_label_path", lang)}:** ${variant.path}`, ""];
  variant.steps.forEach((step, i) => lines.push(`${i + 1}. ${step}`));
  if (variant.notes) lines.push("", `**${t("howto_label_note", lang)}:** ${variant.notes}`);
  return lines.join("\n");
};

const renderSections = (hit, lang) => {
  const out = [`### ${hit.doc.title}`, `**${t("howto_label_path", lang)}:** ${hit.variant.path}`];
  hit.doc.sections.forEach((s) => {
    out.push("");
    if (s.heading) out.push(`**${s.heading}**`);
    if (s.type === "steps") s.items.forEach((x, i) => out.push(`${i + 1}. ${x}`));
    else if (s.items) s.items.forEach((x) => out.push(`• ${x}`));
    else out.push(s.type === "note" ? `**${t("howto_label_note", lang)}:** ${s.text}` : s.text);
  });
  return out.join("\n");
};

const renderDenied = (hit, lang) => {
  const note = hit.doc.not_allowed_note ? ` ${hit.doc.not_allowed_note}` : t("howto_denied_ticket", lang);
  return t("howto_denied", lang, { title: hit.doc.title, roles: roleList(hit.roles), note });
};

const renderDeterministic = (hits, lang) => {
  const top = hits[0];
  return top.allowed ? renderAllowed(top, lang) : renderDenied(top, lang);
};

const buildContext = (hits, role) => {
  const blocks = hits.map((hit) => {
    const { doc, variant } = hit;
    if (!hit.allowed) {
      return [
        `[${doc.id}] ${doc.title}`,
        `Not available for role "${role}". Available only for: ${roleList(hit.roles)}.`,
        doc.not_allowed_note ? `Note: ${doc.not_allowed_note}` : "",
      ].filter(Boolean).join("\n");
    }
    return [
      `[${doc.id}] ${doc.title}`,
      `Path: ${variant.path}`,
      "Steps:",
      ...variant.steps.map((s, i) => `${i + 1}. ${s}`),
      variant.notes ? `Note: ${variant.notes}` : "",
    ].filter(Boolean).join("\n");
  });
  return `User role: ${role}\n\n${blocks.join("\n\n")}`;
};

const pickContextHits = (hits) => {
  if (hits.length === 1) return hits;
  const [first, second] = hits;
  if (first.score >= HIGH_CONFIDENCE && second.score < first.score - 0.2) return [first];
  return hits;
};

const mentionsPath = (reply, variant) => {
  const lower = reply.toLowerCase();
  return variant.path
    .split(">")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean)
    .every((segment) => lower.includes(segment));
};

const cacheKey = (hits, role, lang) => `${docsHash(rag.ensureDocs())}|${hits.map((h) => h.doc.id).join(",")}|${role}|${lang}`;

const cacheGet = (key) => {
  if (config.rag.answerCacheTtlMs <= 0) return null;
  const entry = answerCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > config.rag.answerCacheTtlMs) {
    answerCache.delete(key);
    return null;
  }
  return entry.reply;
};

const cacheSet = (key, reply) => {
  if (config.rag.answerCacheTtlMs <= 0) return;
  if (answerCache.size >= CACHE_MAX) answerCache.delete(answerCache.keys().next().value);
  answerCache.set(key, { reply, at: Date.now() });
};

const answerHowto = async ({ question, role, lang = "english", topic = null, signal, searchFn = rag.search, chatFn = ollama.chat }) => {
  let result;
  try {
    result = await searchFn({ query: question, role, topic, signal });
  } catch (err) {
    if (err && err.code === "OLLAMA_ABORTED") return { status: "aborted" };
    logger.error("rag search failed:", err.message);
    return { status: "no_match", reason: "search_error", best: null, mode: "none" };
  }

  if (!result.hits.length) {
    return { status: "no_match", reason: "no_match", best: result.best, mode: result.mode };
  }

  const hits = result.hits;
  const top = hits[0];
  const meta = { docId: top.doc.id, score: Math.round(top.score * 1000) / 1000, mode: result.mode, roleAllowed: top.allowed };

  if (!top.allowed) {
    return { status: "answered", reply: renderDenied(top, lang), source: "template_denied", ...meta };
  }

  // Documentation articles are shown in full, without the LLM, so nothing gets cut or rewritten.
  if (top.doc.sections) {
    return { status: "answered", reply: renderSections(top, lang), source: "documentation", ...meta };
  }

  const contextHits = pickContextHits(hits);
  const single = contextHits.length === 1 && top.score >= HIGH_CONFIDENCE;
  const key = single ? cacheKey(contextHits, role, lang) : null;
  if (key) {
    const cached = cacheGet(key);
    if (cached) return { status: "answered", reply: cached, source: "cache", ...meta };
  }

  try {
    const out = await chatFn({
      model: config.ollama.replyModel,
      messages: buildReplyMessages({ question, context: buildContext(contextHits, role), lang, instructions: INSTRUCTIONS }),
      temperature: 0.3,
      numPredict: config.rag.replyMaxTokens,
      timeoutMs: config.ollama.timeoutMs,
      signal,
    });
    const reply = String(out.content || "").trim();
    if (reply && mentionsPath(reply, top.variant)) {
      if (key) cacheSet(key, reply);
      return { status: "answered", reply, source: "llm", ...meta };
    }
    return { status: "answered", reply: renderDeterministic(hits, lang), source: "template_ungrounded", ...meta };
  } catch (err) {
    if (err && err.code === "OLLAMA_ABORTED") return { status: "aborted" };
    logger.warn(`rag reply LLM failed, using template: ${err && err.code ? err.code : err.message}`);
    return { status: "answered", reply: renderDeterministic(hits, lang), source: "template_llm_error", ...meta };
  }
};

const clearAnswerCache = () => answerCache.clear();

module.exports = { answerHowto, renderAllowed, renderDenied, buildContext, mentionsPath, clearAnswerCache };
