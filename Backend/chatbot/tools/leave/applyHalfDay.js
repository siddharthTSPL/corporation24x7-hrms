const { z, writerFrom, reject, validateLeaveRequest, buildDetails, formatCreated } = require("./writeCommon");
const { unsupportedTypeMessage } = require("./common");
const { extractReason, reasonFromRoute, pickDates, pickType } = require("./writeExtract");
const { L } = require("../i18n");

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

module.exports = {
  name: "apply_half_day",
  description: "Applies a half-day leave (half day EL or half day SL) for one date after the user confirms. Needs the type, the date and a reason.",
  roles: ["employee", "manager", "admin"],
  params: z
    .object({
      leaveType: z.enum(["half_day_el", "half_day_sl"]).optional(),
      startDate: dateKey.optional(),
      reason: z.string().max(300).optional(),
      dateInvalid: z.boolean().optional(),
      unsupportedType: z.string().max(30).optional(),
    })
    .strict(),
  required: ["leaveType", "startDate", "reason"],
  askFor: {
    leaveType: { hinglish: "Half day EL (earned) chahiye ya half day Sick (SL)?", english: "Do you want a half day EL (earned) or a half day Sick (SL)?", hindi: "आधे दिन की EL (अर्जित) चाहिए या सिक (SL)?" },
    startDate: { hinglish: "Kis date ka half day chahiye? (jaise 'kal' ya '20 Dec')", english: "For which date do you need the half day? (e.g. 'tomorrow' or '20 Dec')", hindi: "किस तारीख का हाफ डे चाहिए? (जैसे 'कल' या '20 Dec')" },
    reason: { hinglish: "Half day ka reason kya likhoon?", english: "What reason should I write for the half day?", hindi: "हाफ डे का कारण क्या लिखूँ?" },
  },
  risk: "write",
  confirm: true,
  extract: (text, ctx, hint) => {
    const out = { ...pickType(text, { half: true }), ...pickDates(text, ctx, { single: true }) };
    const reason = extractReason(text, hint);
    if (reason) out.reason = reason;
    return out;
  },
  fromRoute: (routeParams) => reasonFromRoute(routeParams),
  validate: async (ctx, p, deps) => {
    if (p.unsupportedType) return reject("VALIDATION_FAILED", unsupportedTypeMessage(p.unsupportedType, "hinglish"), unsupportedTypeMessage(p.unsupportedType, "english"), unsupportedTypeMessage(p.unsupportedType, "hindi"));
    if (p.dateInvalid) return reject("VALIDATION_FAILED", "Ye date sahi nahi lag rahi. Dobara likhiye, jaise '20 Dec'.", "That date doesn't look valid. Please try again, e.g. '20 Dec'.", "यह तारीख सही नहीं लग रही। दोबारा लिखिए, जैसे '20 Dec'।");
    return validateLeaveRequest(ctx, p, deps, { half: true });
  },
  confirmDetails: (ctx, p, lang, data) => ({
    title: L(lang, "Half day apply karna hai?", "Apply for this half day?", "यह हाफ डे अप्लाई करना है?"),
    details: buildDetails(p, data, lang),
  }),
  execute: async (ctx, p, deps) => {
    const v = deps.validated;
    const res = await writerFrom(deps).createLeave(ctx, { leaveType: p.leaveType, startKey: v.startKey, endKey: v.startKey, days: 1, reason: v.reason });
    if (!res.ok) return { ok: false, code: res.code, message: { hinglish: "Half day apply nahi ho paya. Please app se try kijiye ya HR se baat kijiye.", english: "I couldn't apply the half day. Please try from the app or talk to HR.", hindi: "हाफ डे अप्लाई नहीं हो पाया। कृपया ऐप से कोशिश कीजिए या HR से बात कीजिए।" } };
    return { ok: true, data: { leave: res.leave, counted: v.needed } };
  },
  format: (result, lang) => formatCreated(result, lang),
};
