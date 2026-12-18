const { z, writerFrom, reject, validateLeaveRequest, buildDetails, formatCreated } = require("./writeCommon");
const { unsupportedTypeMessage } = require("./common");
const { extractReason, reasonFromRoute, pickDates, pickType } = require("./writeExtract");
const { diffDays } = require("../../core/dateParser");
const { L } = require("../i18n");

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

module.exports = {
  name: "apply_leave",
  description: "Applies a full-day leave (EL, SL, ML, PL or LWP) for the user after they confirm. Needs leave type, start date, optional end date and a reason.",
  roles: ["employee", "manager", "admin"],
  params: z
    .object({
      leaveType: z.enum(["el", "sl", "ml", "pl", "lwp"]).optional(),
      startDate: dateKey.optional(),
      endDate: dateKey.optional(),
      reason: z.string().max(300).optional(),
      dateInvalid: z.boolean().optional(),
      unsupportedType: z.string().max(30).optional(),
    })
    .strict(),
  required: ["leaveType", "startDate", "reason"],
  askFor: {
    leaveType: { hinglish: "Kaun si leave chahiye? EL (earned), Sick (SL) ya LWP (unpaid)?", english: "Which leave do you want? EL (earned), Sick (SL) or LWP (unpaid)?", hindi: "कौन सी छुट्टी चाहिए? EL (अर्जित), सिक (SL) या LWP (बिना वेतन)?" },
    startDate: { hinglish: "Kis date se leave chahiye? (jaise 'kal' ya '20 Dec'; kai din ho to '20 se 22 Dec')", english: "From which date do you need the leave? (e.g. 'tomorrow' or '20 Dec'; for several days, '20 to 22 Dec')", hindi: "किस तारीख से छुट्टी चाहिए? (जैसे 'कल' या '20 Dec'; कई दिन हों तो '20 से 22 Dec')" },
    reason: { hinglish: "Leave ka reason kya likhoon?", english: "What reason should I write for the leave?", hindi: "छुट्टी का कारण क्या लिखूँ?" },
  },
  risk: "write",
  confirm: true,
  extract: (text, ctx, hint) => {
    const out = { ...pickType(text), ...pickDates(text, ctx) };
    const reason = extractReason(text, hint);
    if (reason) out.reason = reason;
    return out;
  },
  fromRoute: (routeParams) => reasonFromRoute(routeParams),
  validate: async (ctx, p, deps) => {
    if (p.unsupportedType) return reject("VALIDATION_FAILED", unsupportedTypeMessage(p.unsupportedType, "hinglish"), unsupportedTypeMessage(p.unsupportedType, "english"), unsupportedTypeMessage(p.unsupportedType, "hindi"));
    if (p.dateInvalid) return reject("VALIDATION_FAILED", "Ye date sahi nahi lag rahi. Dobara likhiye, jaise '20 Dec'.", "That date doesn't look valid. Please try again, e.g. '20 Dec'.", "यह तारीख सही नहीं लग रही। दोबारा लिखिए, जैसे '20 Dec'।");
    return validateLeaveRequest(ctx, p, deps, { half: false });
  },
  confirmDetails: (ctx, p, lang, data) => ({
    title: L(lang, "Leave apply karni hai?", "Apply for this leave?", "यह छुट्टी अप्लाई करनी है?"),
    details: buildDetails(p, data, lang),
  }),
  execute: async (ctx, p, deps) => {
    const v = deps.validated;
    const res = await writerFrom(deps).createLeave(ctx, { leaveType: p.leaveType, startKey: v.startKey, endKey: v.endKey, days: diffDays(v.startKey, v.endKey) + 1, reason: v.reason });
    if (!res.ok) return { ok: false, code: res.code, message: { hinglish: "Leave apply nahi ho payi. Please app se try kijiye ya HR se baat kijiye.", english: "I couldn't apply the leave. Please try from the app or talk to HR.", hindi: "छुट्टी अप्लाई नहीं हो पाई। कृपया ऐप से कोशिश कीजिए या HR से बात कीजिए।" } };
    return { ok: true, data: { leave: res.leave, counted: v.needed } };
  },
  format: (result, lang) => formatCreated(result, lang),
};
