const config = require("../config/env");

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const OBJECT_ID_RE = /\b[0-9a-f]{24}\b/gi;
const LONG_NUMBER_RE = /\b\d{9,}\b/g;
const MAX_REPLY_LENGTH = 2000;

const hostOf = (raw) => {
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
  } catch (err) {
    return null;
  }
};

const postCheck = (text, { supportEmail = config.supportEmail, allowedHosts = config.allowedHosts } = {}) => {
  const violations = [];
  let out = typeof text === "string" ? text : "";

  out = out.replace(EMAIL_RE, (match) => {
    if (supportEmail && match.toLowerCase() === supportEmail.toLowerCase()) return match;
    violations.push("email");
    return "[email removed]";
  });

  out = out.replace(URL_RE, (match) => {
    const host = hostOf(match);
    if (host && allowedHosts.includes(host)) return match;
    violations.push("url");
    return "[link removed]";
  });

  out = out.replace(OBJECT_ID_RE, () => {
    violations.push("id");
    return "[id removed]";
  });

  out = out.replace(LONG_NUMBER_RE, () => {
    violations.push("number");
    return "[number removed]";
  });

  if (out.length > MAX_REPLY_LENGTH) {
    out = `${out.slice(0, MAX_REPLY_LENGTH).trimEnd()}…`;
    violations.push("length");
  }

  return { ok: violations.length === 0, text: out, violations };
};

module.exports = { postCheck };
