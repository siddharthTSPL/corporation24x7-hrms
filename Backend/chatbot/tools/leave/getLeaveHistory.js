const { z, PERSONAL_ROLES, dateKey, leaveTypeEnum, repoFrom, unsupportedTypeMessage } = require("./common");
const { extractLeaveType, extractStatus, extractDates } = require("./extract");
const { typeLabel, statusLabel, daysText, rangeText } = require("./text");
const { L } = require("../i18n");

const LIMIT = 10;

module.exports = {
  name: "get_leave_history",
  description: "Lists the user's own recent leave requests with their status.",
  roles: PERSONAL_ROLES,
  params: z
    .object({
      leaveType: leaveTypeEnum.optional(),
      unsupportedType: z.string().max(30).optional(),
      status: z.enum(["pending", "approved", "rejected"]).optional(),
      startDate: dateKey.optional(),
      endDate: dateKey.optional(),
    })
    .strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text, ctx) => {
    const out = { ...extractLeaveType(text), ...extractStatus(text) };
    const dates = extractDates(text, ctx);
    if (dates.startDate) {
      out.startDate = dates.startDate;
      out.endDate = dates.endDate;
    }
    return out;
  },
  validate: async (ctx, p) => {
    if (p.unsupportedType) return { ok: false, code: "VALIDATION_FAILED", message: (lang) => unsupportedTypeMessage(p.unsupportedType, lang) };
    if (p.startDate && p.endDate && p.endDate < p.startDate) {
      return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: "End date start date se pehle nahi ho sakti.", english: "The end date can't be before the start date.", hindi: "अंतिम तारीख शुरू की तारीख से पहले नहीं हो सकती।" } };
    }
    return { ok: true };
  },
  execute: async (ctx, p, deps) => {
    const rows = await repoFrom(deps).listLeaves(ctx, { fromKey: p.startDate || null, toKey: p.endDate || p.startDate || null, leaveType: p.leaveType || null, bucket: p.status || null, limit: LIMIT });
    return { ok: true, data: { rows, limit: LIMIT, filtered: !!(p.leaveType || p.status || p.startDate) } };
  },
  format: (result, lang) => {
    const { rows, limit, filtered } = result.data;
    if (!rows.length) {
      return {
        text: filtered
          ? L(lang, "Is filter ke hisaab se koi leave record nahi mila.", "I couldn't find any leave records matching that.", "इस फ़िल्टर के हिसाब से कोई लीव रिकॉर्ड नहीं मिला।")
          : L(lang, "Abhi tak aapne koi leave apply nahi ki hai.", "You haven't applied for any leave yet.", "अभी तक आपने कोई छुट्टी अप्लाई नहीं की है।"),
      };
    }
    const counts = { pending: 0, approved: 0, rejected: 0 };
    rows.forEach((r) => {
      const b = /^(pending|forwarded)/.test(r.status) ? "pending" : /^approved/.test(r.status) ? "approved" : "rejected";
      counts[b] += 1;
    });
    const text = L(
      lang,
      `Ye aapki ${rows.length} leave requests hain: ${counts.approved} approved, ${counts.pending} pending, ${counts.rejected} rejected.`,
      `Here are your ${rows.length} leave requests: ${counts.approved} approved, ${counts.pending} pending, ${counts.rejected} rejected.`,
      `ये आपकी ${rows.length} छुट्टी रिक्वेस्ट हैं: ${counts.approved} मंज़ूर, ${counts.pending} लंबित, ${counts.rejected} अस्वीकृत।`,
    );
    const columns = [L(lang, "Type", "Type", "प्रकार"), L(lang, "Dates", "Dates", "तारीख"), L(lang, "Days", "Days", "दिन"), L(lang, "Status", "Status", "स्थिति")];
    const body = rows.map((r) => [typeLabel(r.leaveType, lang), rangeText(r.startKey, r.endKey), String(r.days), statusLabel(r.status, lang)]);
    const footnote = rows.length >= limit ? L(lang, `Sirf latest ${limit} dikha rahe hain.`, `Showing the latest ${limit} only.`, `सिर्फ़ ताज़ा ${limit} दिखा रहे हैं।`) : undefined;
    return { text, card: { type: "table", data: { title: L(lang, "Leave history", "Leave history", "लीव हिस्ट्री"), columns, rows: body, footnote } } };
  },
};
