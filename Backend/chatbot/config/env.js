require("dotenv").config();

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

const errors = [];
const warnings = [];

const readBool = (name, fallback) => {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  return ["true", "1", "yes", "on"].includes(String(raw).trim().toLowerCase());
};

const readInt = (name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < min || value > max) {
    errors.push(`${name} must be an integer between ${min} and ${max}`);
    return fallback;
  }
  return value;
};

const readFloat = (name, fallback, { min = 0, max = 1 } = {}) => {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    errors.push(`${name} must be a number between ${min} and ${max}`);
    return fallback;
  }
  return value;
};

const readString = (name, fallback) => {
  const raw = process.env[name];
  if (raw === undefined || String(raw).trim() === "") return fallback;
  return String(raw).trim();
};

const enabledFlag = readBool("CHATBOT_ENABLED", false);

const ollamaUrl = readString("OLLAMA_URL", "http://127.0.0.1:11434").replace(/\/+$/, "");
const allowRemoteOllama = readBool("OLLAMA_ALLOW_REMOTE", false);

try {
  const parsed = new URL(ollamaUrl);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    errors.push("OLLAMA_URL must start with http:// or https://");
  } else if (!allowRemoteOllama && !LOCAL_HOSTS.has(parsed.hostname)) {
    errors.push("OLLAMA_URL must point to localhost (set OLLAMA_ALLOW_REMOTE=true only if you really need a remote host)");
  }
} catch (err) {
  errors.push("OLLAMA_URL is not a valid URL");
}

const supportEmail = readString("SUPPORT_EMAIL", "");
if (enabledFlag && !supportEmail) {
  warnings.push("SUPPORT_EMAIL is not set; escalation messages will have no email");
}

const allowedHosts = [];
try {
  if (process.env.FRONTEND_URL) allowedHosts.push(new URL(process.env.FRONTEND_URL).hostname.toLowerCase());
} catch (err) {
  warnings.push("FRONTEND_URL is not a valid URL; links in replies will all be removed");
}
readString("CHAT_ALLOWED_LINK_HOSTS", "")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean)
  .forEach((h) => allowedHosts.push(h));

let frontendOrigin = "";
try {
  if (process.env.FRONTEND_URL) frontendOrigin = new URL(process.env.FRONTEND_URL).origin;
} catch (err) {
  frontendOrigin = "";
}

const config = {
  frontendUrl: frontendOrigin,
  enabledFlag,
  allowedHosts,
  ollama: {
    url: ollamaUrl,
    routerModel: readString("OLLAMA_ROUTER_MODEL", "qwen2.5:3b"),
    replyModel: readString("OLLAMA_REPLY_MODEL", "qwen2.5:7b"),
    embedModel: readString("OLLAMA_EMBED_MODEL", "bge-m3"),
    keepAlive: readString("OLLAMA_KEEP_ALIVE", "30m"),
    timeoutMs: readInt("OLLAMA_TIMEOUT_MS", 60000, { min: 1000, max: 600000 }),
    healthTimeoutMs: readInt("OLLAMA_HEALTH_TIMEOUT_MS", 3000, { min: 500, max: 30000 }),
    routerTimeoutMs: readInt("OLLAMA_ROUTER_TIMEOUT_MS", 20000, { min: 1000, max: 120000 }),
    retries: readInt("OLLAMA_RETRIES", 2, { min: 0, max: 5 }),
  },
  rag: {
    enabled: readBool("RAG_ENABLED", true),
    minScore: readFloat("RAG_MIN_SCORE", 0.5),
    topK: readInt("RAG_TOP_K", 3, { min: 1, max: 5 }),
    embedTimeoutMs: readInt("RAG_EMBED_TIMEOUT_MS", 8000, { min: 500, max: 60000 }),
    answerCacheTtlMs: readInt("RAG_ANSWER_CACHE_TTL_MS", 6 * 60 * 60 * 1000, { min: 0, max: 7 * 24 * 60 * 60 * 1000 }),
    replyMaxTokens: readInt("RAG_REPLY_MAX_TOKENS", 350, { min: 50, max: 1000 }),
  },
  writeToolsEnabled: readBool("CHATBOT_WRITE_TOOLS_ENABLED", false),
  confirmTtlMs: readInt("CHAT_CONFIRM_TTL_MS", 120000, { min: 30000, max: 600000 }),
  dedupeWindowMs: readInt("CHAT_WRITE_DEDUPE_MS", 600000, { min: 60000, max: 3600000 }),
  leave: {
    minNoticeDaysEl: readInt("CHAT_LEAVE_MIN_NOTICE_DAYS_EL", 0, { min: 0, max: 60 }),
    maxDaysPerRequest: readInt("CHAT_LEAVE_MAX_DAYS", 30, { min: 1, max: 365 }),
  },
  wfh: {
    maxDaysPerRequest: readInt("CHAT_WFH_MAX_DAYS", 30, { min: 1, max: 365 }),
  },
  compOff: {
    windowDays: readInt("CHAT_COMPOFF_WINDOW_DAYS", 90, { min: 7, max: 365 }),
  },
  supportEmail,
  retentionDays: readInt("CHAT_RETENTION_DAYS", 90, { min: 1, max: 3650 }),
  rateLimitPerMin: readInt("CHAT_RATE_LIMIT_PER_MIN", 20, { min: 1, max: 1000 }),
  maxMessageLength: readInt("CHAT_MAX_MESSAGE_LENGTH", 1000, { min: 50, max: 10000 }),
  historyLimit: readInt("CHAT_HISTORY_LIMIT", 20, { min: 2, max: 200 }),
  errors,
  warnings,
};

config.enabled = enabledFlag && errors.length === 0;

if (enabledFlag && errors.length) {
  console.error(`[chatbot] Disabled because of invalid config: ${errors.join("; ")}`);
}
if (enabledFlag && warnings.length) {
  console.warn(`[chatbot] Config warnings: ${warnings.join("; ")}`);
}

module.exports = Object.freeze(config);
