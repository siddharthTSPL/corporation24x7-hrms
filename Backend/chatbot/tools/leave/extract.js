const { parseDateExpr, parseYear } = require("../../core/dateParser");

const TYPE_RULES = [
  { code: "half_day_sl", re: /\b(half\s*day|aadha\s*din|adha\s*din|half-day)\b.{0,25}\b(sick|sl|bimar\w*|medical)\b|\b(sick|sl|bimar\w*)\b.{0,25}\b(half\s*day|aadha\s*din|adha\s*din)\b/ },
  { code: "half_day_el", re: /\b(half\s*day|aadha\s*din|adha\s*din|half-day)\b.{0,25}\b(earned|el|privilege|paid)\b|\b(earned|el)\b.{0,25}\b(half\s*day|aadha\s*din|adha\s*din)\b/ },
  { code: "ml", re: /\b(maternity|ml)\b/ },
  { code: "pl", re: /\b(paternity|pl)\b/ },
  { code: "comp_off", re: /\b(comp\s*-?\s*off|compensatory|comp\s+leave)\b/ },
  { code: "lwp", re: /\b(lwp|without\s+pay|unpaid|bina\s+(salary|vetan|pay)\s*(ki|ke)?\s*leave)\b/ },
  { code: "sl", re: /\b(sick|sl|bimar\w*|bimari|medical|beemar\w*)\b/ },
  { code: "el", re: /\b(earned|el|privilege|paid\s+leave)\b/ },
];
const UNSUPPORTED_RE = /\b(casual|cl|annual|vacation|personal\s+leave|bereavement)\b/;

const extractLeaveType = (text) => {
  const s = String(text || "").toLowerCase();
  for (const rule of TYPE_RULES) {
    if (rule.re.test(s)) return { leaveType: rule.code };
  }
  const m = UNSUPPORTED_RE.exec(s);
  if (m) return { unsupportedType: m[1] };
  return {};
};

const extractStatus = (text) => {
  const s = String(text || "").toLowerCase();
  if (/\b(pending|baaki|baki|intezaar|wait\w*|abhi\s+tak\s+approve\s+nahi)\b/.test(s)) return { status: "pending" };
  if (/\b(approved?|manzoor|sweekar|mil\s+gayi|ho\s+gayi)\b/.test(s)) return { status: "approved" };
  if (/\b(reject\w*|decline\w*|mana\s+kar|asweekar)\b/.test(s)) return { status: "rejected" };
  return {};
};

const extractDates = (text, ctx) => {
  const r = parseDateExpr(text, { now: ctx && typeof ctx.now === "function" ? ctx.now() : new Date() });
  if (!r.ok) {
    if (r.reason === "invalid_date") return { dateInvalid: true };
    return {};
  }
  return { startDate: r.start, endDate: r.end, dateKind: r.kind };
};

module.exports = { extractLeaveType, extractStatus, extractDates, parseYear };
