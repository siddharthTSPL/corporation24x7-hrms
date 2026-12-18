const { parseDateExpr, istTodayKey, addDays } = require("../../core/dateParser");

const FUTURE_RE = /\b(tomorrow|agle|agla|next|aane\s+wale|aane\s+wala|baad|hoga|hogi|honge)\b/i;

const extractRange = (text, ctx) => {
  const now = ctx && typeof ctx.now === "function" ? ctx.now() : new Date();
  const r = parseDateExpr(text, { now });
  if (!r.ok) return r.reason === "invalid_date" ? { dateInvalid: true } : {};
  let { start, end } = r;
  if (r.kind === "day" && start > istTodayKey(now) && !FUTURE_RE.test(String(text || ""))) {
    const word = String(r.matched || "").toLowerCase();
    if (word === "kal") {
      start = addDays(start, -2);
      end = start;
    } else if (word === "parson" || word === "parsu") {
      start = addDays(start, -4);
      end = start;
    }
  }
  return { startDate: start, endDate: end };
};

module.exports = { extractRange };
