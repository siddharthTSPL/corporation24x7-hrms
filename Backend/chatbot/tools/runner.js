const { getRegistry } = require("./index");
const { pick, L } = require("./i18n");
const { logger } = require("../utils/logger");

const TOOL_TIMEOUT_MS = 8000;
const WRITE_TIMEOUT_MS = 12000;
const COLLECT_TTL_MS = 10 * 60 * 1000;
const CANCEL_RE = /^\s*(cancel|nahi|nahin|no|rehne\s*do|rehne\s*de|chhod\s*do|chod\s*do|skip|stop|mat\s*karo|never\s*mind|nevermind|koi\s*baat\s*nahi)\s*[.!]*\s*$/i;

const isBlank = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);

const withTimeout = (promise, ms) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error("TOOL_TIMEOUT"), { code: "TOOL_TIMEOUT" })), ms);
    Promise.resolve(promise).then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });

const stringValues = (obj) =>
  Object.values(obj || {})
    .filter((v) => typeof v === "string" && v.trim())
    .map((v) => v.slice(0, 200));

const safeExtract = (tool, text, ctx, hint) => {
  if (typeof tool.extract !== "function" || !text) return {};
  try {
    const out = tool.extract(text, ctx, hint);
    return out && typeof out === "object" ? out : {};
  } catch (err) {
    logger.warn(`tool ${tool.name} extract failed: ${err.message}`);
    return {};
  }
};

const mergeMissing = (base, patch) => {
  const out = { ...base };
  Object.entries(patch).forEach(([k, v]) => {
    if (isBlank(out[k]) && !isBlank(v)) out[k] = v;
  });
  return out;
};

const missingOf = (tool, params) => (tool.required || []).filter((k) => isBlank(params[k]));

const askText = (tool, key, lang) => pick(lang, tool.askFor && tool.askFor[key]);

const deniedReply = (tool, ctx, lang) =>
  L(
    lang,
    `Ye option aapke role (${ctx.role}) ke liye available nahi hai.`,
    `This option isn't available for your role (${ctx.role}).`,
    `यह विकल्प आपके रोल (${ctx.role}) के लिए उपलब्ध नहीं है।`,
  );

const errorReply = (lang) =>
  L(
    lang,
    "Abhi data nahi la paya. Thodi der baad dobara try kijiye.",
    "I couldn't fetch the data right now. Please try again in a little while.",
    "अभी डेटा नहीं ला पाया। थोड़ी देर बाद दोबारा कोशिश करें।",
  );

const cancelledReply = (lang) =>
  L(lang, "Theek hai, rehne dete hain. Aur kuch chahiye to bataiye.", "Okay, let's leave it. Tell me if you need anything else.", "ठीक है, रहने देते हैं। और कुछ चाहिए तो बताइए।");

const runCore = async ({ tool, ctx, params, lang, deps }) => {
  const parsed = tool.params.safeParse(params);
  if (!parsed.success) {
    const issue = parsed.error && parsed.error.issues ? parsed.error.issues[0] : null;
    const key = issue && issue.path && issue.path.length ? String(issue.path[0]) : null;
    if (key && tool.askFor && tool.askFor[key]) {
      const next = { ...params };
      delete next[key];
      return { status: "ask", reply: askText(tool, key, lang), collecting: { tool: tool.name, params: next, missing: [key] }, errorCode: "VALIDATION_FAILED" };
    }
    return {
      status: "invalid",
      reply: L(lang, "Details samajh nahi aayi. Dobara likhiye, jaise: '15 Dec ko leave hai kya'.", "I couldn't understand the details. Please rephrase, for example: 'do I have leave on 15 Dec'.", "विवरण समझ नहीं आया। दोबारा लिखिए।"),
      errorCode: "VALIDATION_FAILED",
    };
  }
  const clean = parsed.data;

  let verdict;
  try {
    verdict = await withTimeout(tool.validate(ctx, clean, deps), TOOL_TIMEOUT_MS);
  } catch (err) {
    logger.error(`tool ${tool.name} validate failed: ${err.message}`);
    return { status: "error", reply: errorReply(lang), errorCode: err.code || "TOOL_FAILED" };
  }
  if (!verdict || verdict.ok === false) {
    const message = verdict && verdict.message ? pick(lang, verdict.message) : errorReply(lang);
    const code = (verdict && verdict.code) || "VALIDATION_FAILED";
    if (verdict && verdict.askAgain && verdict.askKey) {
      const next = { ...clean };
      delete next[verdict.askKey];
      return { status: "ask", reply: message, collecting: { tool: tool.name, params: next, missing: [verdict.askKey] }, errorCode: code };
    }
    return { status: "rejected", reply: message, errorCode: code };
  }

  if (tool.risk !== "read") {
    if (typeof deps.confirm === "function") return deps.confirm({ tool, ctx, params: clean, lang, data: verdict.data });
    return { status: "not_enabled", reply: "", errorCode: "NOT_ENABLED" };
  }

  let result;
  try {
    result = await withTimeout(tool.execute(ctx, clean, { ...deps, validated: verdict.data }), TOOL_TIMEOUT_MS);
  } catch (err) {
    logger.error(`tool ${tool.name} execute failed: ${err.message}`);
    return { status: "error", reply: errorReply(lang), errorCode: err.code || "TOOL_FAILED" };
  }
  if (!result || result.ok === false) {
    const message = result && result.message ? pick(lang, result.message) : errorReply(lang);
    return { status: "rejected", reply: message, errorCode: (result && result.code) || "NOT_FOUND" };
  }

  let formatted;
  try {
    formatted = tool.format(result, lang, ctx);
  } catch (err) {
    logger.error(`tool ${tool.name} format failed: ${err.message}`);
    return { status: "error", reply: errorReply(lang), errorCode: "FORMAT_FAILED" };
  }
  const text = typeof formatted === "string" ? formatted : formatted && formatted.text ? formatted.text : "";
  const card = formatted && typeof formatted === "object" && formatted.card ? formatted.card : null;
  return { status: "ok", reply: text, card, data: result.data || null, collecting: null };
};

const runConfirmed = async ({ tool, ctx, params, data, lang = "hinglish", deps = {} }) => {
  let verdict;
  try {
    verdict = await withTimeout(tool.validate(ctx, params, deps), TOOL_TIMEOUT_MS);
  } catch (err) {
    logger.error(`tool ${tool.name} re-validate failed: ${err.message}`);
    return { status: "error", reply: errorReply(lang), errorCode: err.code || "TOOL_FAILED" };
  }
  if (!verdict || verdict.ok === false) {
    const message = verdict && verdict.message ? pick(lang, verdict.message) : errorReply(lang);
    return { status: "rejected", reply: message, errorCode: (verdict && verdict.code) || "VALIDATION_FAILED" };
  }

  let result;
  try {
    result = await withTimeout(tool.execute(ctx, params, { ...deps, validated: verdict.data || data, confirmed: data }), WRITE_TIMEOUT_MS);
  } catch (err) {
    logger.error(`tool ${tool.name} execute failed: ${err.message}`);
    return { status: "error", reply: errorReply(lang), errorCode: err.code || "TOOL_FAILED" };
  }
  if (!result || result.ok === false) {
    const message = result && result.message ? pick(lang, result.message) : errorReply(lang);
    return { status: "rejected", reply: message, errorCode: (result && result.code) || "NOT_FOUND" };
  }

  let formatted;
  try {
    formatted = tool.format(result, lang, ctx);
  } catch (err) {
    logger.error(`tool ${tool.name} format failed: ${err.message}`);
    return { status: "ok", reply: L(lang, "Aapka kaam ho gaya hai.", "Your request has been completed.", "आपका काम हो गया है।"), card: null, errorCode: null };
  }
  const text = typeof formatted === "string" ? formatted : formatted && formatted.text ? formatted.text : "";
  const card = formatted && typeof formatted === "object" && formatted.card ? formatted.card : null;
  return { status: "ok", reply: text, card, errorCode: null };
};

const gatherParams = ({ tool, ctx, routeParams, utterance, existing, asking }) => {
  let params = { ...(existing || {}) };
  if (typeof tool.fromRoute === "function" && routeParams && typeof routeParams === "object") {
    try {
      const fromRoute = tool.fromRoute(routeParams, ctx);
      if (fromRoute && typeof fromRoute === "object") params = mergeMissing(params, fromRoute);
    } catch (err) {
      logger.warn(`tool ${tool.name} fromRoute failed: ${err.message}`);
    }
  }
  const phrases = stringValues(routeParams);
  if (phrases.length) params = mergeMissing(params, safeExtract(tool, phrases.join(" "), ctx, { asking, source: "router" }));
  if (utterance) params = mergeMissing(params, safeExtract(tool, utterance, ctx, { asking, source: "user" }));
  return params;
};

const run = async ({ toolName, ctx, routeParams = {}, utterance = "", lang = "hinglish", deps = {}, registry = getRegistry() }) => {
  const tool = registry.get(toolName);
  if (!tool) return { status: "unknown_tool", reply: "", errorCode: "UNKNOWN_TOOL" };
  if (!tool.roles.includes(ctx.role)) return { status: "denied", reply: deniedReply(tool, ctx, lang), errorCode: "ROLE_NOT_ALLOWED" };

  const params = gatherParams({ tool, ctx, routeParams, utterance, existing: {}, asking: null });
  const missing = missingOf(tool, params);
  if (missing.length) {
    return { status: "ask", reply: askText(tool, missing[0], lang), collecting: { tool: tool.name, params, missing }, errorCode: null };
  }
  return runCore({ tool, ctx, params, lang, deps });
};

const resume = async ({ collecting, ctx, utterance, lang = "hinglish", lastActivityAt = null, deps = {}, registry = getRegistry() }) => {
  if (!collecting || !collecting.tool) return { handled: false };
  const tool = registry.get(collecting.tool);
  if (!tool) return { handled: false, clear: true };
  if (lastActivityAt && Date.now() - new Date(lastActivityAt).getTime() > COLLECT_TTL_MS) return { handled: false, clear: true };
  if (!tool.roles.includes(ctx.role)) return { handled: false, clear: true };

  if (CANCEL_RE.test(String(utterance || ""))) {
    return { handled: true, status: "cancelled", reply: cancelledReply(lang), collecting: null, errorCode: null };
  }

  const existing = collecting.params && typeof collecting.params === "object" ? collecting.params : {};
  const asking = Array.isArray(collecting.missing) && collecting.missing.length ? collecting.missing[0] : null;
  const params = gatherParams({ tool, ctx, routeParams: {}, utterance, existing, asking });

  const changed = JSON.stringify(params) !== JSON.stringify(existing);
  if (!changed) return { handled: false, clear: true };

  const missing = missingOf(tool, params);
  if (missing.length) {
    return { handled: true, status: "ask", reply: askText(tool, missing[0], lang), collecting: { tool: tool.name, params, missing }, errorCode: null, toolName: tool.name };
  }
  const outcome = await runCore({ tool, ctx, params, lang, deps });
  return { handled: true, toolName: tool.name, ...outcome };
};

module.exports = { run, resume, runConfirmed, CANCEL_RE, COLLECT_TTL_MS, TOOL_TIMEOUT_MS };
