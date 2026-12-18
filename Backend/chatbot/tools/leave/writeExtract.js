const { extractLeaveType, extractDates } = require("./extract");
const { sanitizeReason } = require("./writeCommon");

const REASON_LABEL_RE = /\b(?:reason|karan|kaaran|kyunki|kyuki|because)\b\s*(?:hai|ye|yeh|ki|:|-|=)?\s*(.{3,300})$/i;
const CANCEL_WORD_RE = /^\s*(cancel|nahi|nahin|no|rehne\s*do|skip|stop)\s*[.!]*\s*$/i;

const extractReason = (text, hint) => {
  const s = String(text || "");
  const labelled = REASON_LABEL_RE.exec(s);
  if (labelled) return sanitizeReason(labelled[1]);
  if (hint && hint.asking === "reason" && hint.source === "user" && !CANCEL_WORD_RE.test(s)) return sanitizeReason(s);
  return "";
};

const reasonFromRoute = (routeParams) => {
  const v = routeParams && typeof routeParams.reason === "string" ? sanitizeReason(routeParams.reason) : "";
  return v.length >= 3 ? { reason: v } : {};
};

const pickDates = (text, ctx, { single = false } = {}) => {
  const d = extractDates(text, ctx);
  if (d.dateInvalid) return { dateInvalid: true };
  if (!d.startDate) return {};
  return single || !d.endDate || d.endDate === d.startDate ? { startDate: d.startDate } : { startDate: d.startDate, endDate: d.endDate };
};

const pickType = (text, { half = false } = {}) => {
  const t = extractLeaveType(text);
  if (t.unsupportedType) return { unsupportedType: t.unsupportedType };
  if (!t.leaveType) return {};
  if (half) {
    if (t.leaveType === "el") return { leaveType: "half_day_el" };
    if (t.leaveType === "sl") return { leaveType: "half_day_sl" };
  }
  return { leaveType: t.leaveType };
};

module.exports = { extractReason, reasonFromRoute, pickDates, pickType };
