const config = require("../config/env");
const ollama = require("../llm/ollama.client");
const { INTENTS, EMOTIONS, LANGUAGES, PLANNED_TOOLS, buildRouterMessages } = require("../llm/prompts");

const CONFIDENCE_THRESHOLD = 0.6;
const MAX_PARAMS = 10;

const extractJson = (raw) => {
  if (typeof raw !== "string") return null;
  let text = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  text = text.slice(start, end + 1);

  const attempts = [
    text,
    text.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'"),
    text.replace(/,\s*([}\]])/g, "$1"),
    text
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/,\s*([}\]])/g, "$1")
      .replace(/([{,]\s*)'([^']+?)'\s*:/g, '$1"$2":')
      .replace(/:\s*'([^']*?)'/g, ': "$1"'),
  ];
  for (const candidate of attempts) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch (err) {
      continue;
    }
  }
  return null;
};

const cleanParams = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out = {};
  for (const [key, val] of Object.entries(value).slice(0, MAX_PARAMS)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(key)) continue;
    if (typeof val === "string") out[key] = val.slice(0, 200);
    else if (typeof val === "number" && Number.isFinite(val)) out[key] = val;
    else if (typeof val === "boolean") out[key] = val;
  }
  return out;
};

const validateRoute = (obj, { allowedTools = PLANNED_TOOLS } = {}) => {
  if (!obj || typeof obj !== "object") return { ok: false, issues: ["not an object"] };
  const issues = [];

  let intent = typeof obj.intent === "string" ? obj.intent.trim().toLowerCase() : "";
  if (!INTENTS.includes(intent)) {
    issues.push(`unknown intent: ${String(obj.intent).slice(0, 30)}`);
    intent = "out_of_scope";
  }

  let tool = typeof obj.tool === "string" && obj.tool.trim() && obj.tool.trim().toLowerCase() !== "null" ? obj.tool.trim() : null;
  let rejectedTool = null;
  if (tool && !allowedTools.includes(tool)) {
    rejectedTool = tool.slice(0, 60);
    tool = null;
    issues.push("tool not in registry");
  }

  const topicRaw = typeof obj.topic === "string" ? obj.topic.trim().toLowerCase() : "";
  const topic = /^[a-z0-9_]{1,60}$/.test(topicRaw) && topicRaw !== "null" ? topicRaw : null;

  const emotionRaw = typeof obj.emotion === "string" ? obj.emotion.trim().toLowerCase() : "";
  const emotion = EMOTIONS.includes(emotionRaw) ? emotionRaw : "neutral";

  const languageRaw = typeof obj.language === "string" ? obj.language.trim().toLowerCase() : "";
  const language = LANGUAGES.includes(languageRaw) ? languageRaw : null;

  let confidence = typeof obj.confidence === "string" ? Number.parseFloat(obj.confidence) : obj.confidence;
  if (typeof confidence !== "number" || !Number.isFinite(confidence)) {
    confidence = 0.5;
    issues.push("confidence missing");
  }
  confidence = Math.min(Math.max(confidence, 0), 1);

  return {
    ok: true,
    issues,
    route: {
      intent,
      tool,
      rejectedTool,
      topic,
      params: cleanParams(obj.params),
      emotion,
      language,
      confidence,
      lowConfidence: confidence < CONFIDENCE_THRESHOLD,
    },
  };
};

const routeMessage = async ({
  text,
  lastIntent = null,
  lastTool = null,
  allowedTools = PLANNED_TOOLS,
  signal,
  chatFn = ollama.chat,
}) => {
  let lastRaw = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let result;
    try {
      result = await chatFn({
        model: config.ollama.routerModel,
        messages: buildRouterMessages({ text, lastIntent, lastTool, allowedTools, strict: attempt > 1 }),
        format: "json",
        temperature: 0,
        numPredict: 200,
        timeoutMs: config.ollama.routerTimeoutMs,
        signal,
      });
    } catch (err) {
      // First call after idle can time out while the model loads into memory. The model keeps
      // loading, so one more try usually succeeds instead of showing "assistant not available".
      if (err.code === "OLLAMA_TIMEOUT" && attempt < 2) continue;
      return { ok: false, error: err.code || "ROUTER_FAILED", attempts: attempt };
    }

    lastRaw = result.content;
    const parsed = extractJson(result.content);
    if (!parsed) continue;
    const checked = validateRoute(parsed, { allowedTools });
    if (checked.ok) {
      return { ok: true, route: checked.route, issues: checked.issues, attempts: attempt, durationMs: result.durationMs };
    }
  }
  return { ok: false, error: "ROUTER_BAD_JSON", attempts: 2, raw: typeof lastRaw === "string" ? lastRaw.slice(0, 200) : null };
};

module.exports = { routeMessage, extractJson, validateRoute, CONFIDENCE_THRESHOLD };
