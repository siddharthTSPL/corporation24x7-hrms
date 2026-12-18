const PREFIX = "[chatbot]";

const SENSITIVE_KEYS = /pass(word)?|token|secret|otp|pin|salary|ctc|amount|account|ifsc|pan|aadhaar|aadhar|phone|mobile|email|address|dob|authorization|cookie/i;

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LONG_DIGITS_RE = /\b\d{9,}\b/g;
const PHONE_RE = /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g;
const PAN_RE = /\b[A-Z]{5}\d{4}[A-Z]\b/gi;

const maskText = (value, maxLength = 200) => {
  if (typeof value !== "string") return value;
  let out = value
    .replace(EMAIL_RE, "[email]")
    .replace(PAN_RE, "[pan]")
    .replace(PHONE_RE, "[phone]")
    .replace(LONG_DIGITS_RE, "[number]");
  if (out.length > maxLength) out = `${out.slice(0, maxLength)}…`;
  return out;
};

const maskParams = (value, depth = 0) => {
  if (value === null || value === undefined) return value;
  if (depth > 4) return "[truncated]";
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => maskParams(item, depth + 1));
  if (typeof value === "object") {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      out[key] = SENSITIVE_KEYS.test(key) ? "[masked]" : maskParams(val, depth + 1);
    }
    return out;
  }
  if (typeof value === "string") return maskText(value, 200);
  return value;
};

const write = (level, args) => {
  const fn = console[level] || console.log;
  fn(PREFIX, ...args);
};

const logger = {
  debug: (...args) => {
    if (process.env.CHATBOT_DEBUG === "true") write("log", args);
  },
  info: (...args) => write("log", args),
  warn: (...args) => write("warn", args),
  error: (...args) => write("error", args),
};

module.exports = { logger, maskText, maskParams };
