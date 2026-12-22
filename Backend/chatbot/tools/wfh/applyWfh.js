const config = require("../../config/env");
const { z, reject, sanitizeReason, dateLabel } = require("../leave/writeCommon");
const { repoFrom, nowFrom } = require("../leave/common");
const { extractReason, reasonFromRoute, pickDates } = require("../leave/writeExtract");
const { typeLabel, statusLabel, daysText } = require("../leave/text");
const { getDefaultWriter } = require("./wfhWriter");
const { istTodayKey, diffDays } = require("../../core/dateParser");
const { L } = require("../i18n");

const writerFrom = (deps) => (deps && deps.wfhWriter) || getDefaultWriter();
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const span = (a, b) => (a === b ? dateLabel(a) : `${dateLabel(a)} - ${dateLabel(b)}`);

const overlapMessage = (kind, x) =>
  reject(
    "OVERLAP",
    `In dates par aapki ${kind} pehle se hai: ${span(x.startKey, x.endKey)} (${statusLabel(x.status, "hinglish")}).`,
    `You already have ${kind} on these dates: ${span(x.startKey, x.endKey)} (${statusLabel(x.status, "english")}).`,
    `इन तारीखों पर आपकी ${kind} पहले से है: ${span(x.startKey, x.endKey)} (${statusLabel(x.status, "hindi")})।`,
  );

const validate = async (ctx, p, deps) => {
  if (p.dateInvalid) return reject("VALIDATION_FAILED", "Ye date sahi nahi lag rahi. Dobara likhiye, jaise '20 Dec'.", "That date doesn't look valid. Please try again, e.g. '20 Dec'.", "यह तारीख सही नहीं लग रही। दोबारा लिखिए, जैसे '20 Dec'।");

  const reason = sanitizeReason(p.reason);
  if (reason.length < 3) return reject("VALIDATION_FAILED", "Reason thoda detail me likhiye (kam se kam 3 akshar).", "Please give a slightly longer reason (at least 3 characters).", "कारण थोड़ा विस्तार से लिखिए (कम से कम 3 अक्षर)।", { askAgain: true, askKey: "reason" });

  const startKey = p.startDate;
  const endKey = p.endDate || p.startDate;
  if (endKey < startKey) return reject("VALIDATION_FAILED", "End date start date se pehle nahi ho sakti.", "The end date can't be before the start date.", "अंतिम तारीख शुरू की तारीख से पहले नहीं हो सकती।");
  if (startKey < istTodayKey(nowFrom(ctx))) return reject("PAST_DATE", `${dateLabel(startKey)} beet chuki hai. Aaj ya aage ki date batayiye.`, `${dateLabel(startKey)} has already passed. Please give today's or a future date.`, `${dateLabel(startKey)} बीत चुकी है। आज या आगे की तारीख बताइए।`, { askAgain: true, askKey: "startDate" });

  const days = diffDays(startKey, endKey) + 1;
  const max = config.wfh.maxDaysPerRequest;
  if (days > max) return reject("VALIDATION_FAILED", `Ek request me maximum ${max} din ka WFH apply hota hai. Lambe WFH ke liye app use kijiye.`, `WFH of more than ${max} days can't be applied through the chatbot. Please use the app.`, `${max} दिन से लंबा WFH चैटबॉट से अप्लाई नहीं होता। कृपया ऐप इस्तेमाल कीजिए।`);

  const writer = writerFrom(deps);
  const applicant = await writer.getApplicant(ctx);
  if (!applicant) return reject("NOT_FOUND", "Aapki profile nahi mili. Please HR se sampark kijiye.", "I couldn't find your profile. Please contact HR.", "आपकी प्रोफ़ाइल नहीं मिली। कृपया HR से संपर्क करें।");
  const routing = await writer.getRouting(ctx);
  const target = routing ? { model: "Admin" } : await writer.getDirectTarget(ctx, applicant);
  if (!target) return reject("VALIDATION_FAILED", "Aapke liye reporting manager assign nahi hai, isliye WFH apply nahi ho sakta. HR se baat kijiye.", "No reporting manager is assigned to you, so WFH can't be applied. Please talk to HR.", "आपके लिए रिपोर्टिंग मैनेजर असाइन नहीं है, इसलिए WFH अप्लाई नहीं हो सकता। HR से बात कीजिए।");

  const repo = repoFrom(deps);
  const dayTypes = await repo.getDayTypes(ctx, startKey, endKey);
  for (const key of new Set([startKey, endKey])) {
    const info = dayTypes[key];
    if (info && (info.type === "holiday" || info.type === "week_off")) {
      const what = info.type === "holiday" ? `holiday${info.name ? ` (${info.name})` : ""}` : "week off";
      return reject("HOLIDAY", `${dateLabel(key)} ko ${what} hai, us din WFH ki zarurat nahi.`, `${dateLabel(key)} is a ${what}, so WFH isn't needed.`, `${dateLabel(key)} को ${what} है, उस दिन WFH की ज़रूरत नहीं।`, key === startKey ? { askAgain: true, askKey: "startDate" } : {});
    }
  }

  const [wfh, leaves] = await Promise.all([repo.findWfh(ctx, startKey, endKey), repo.findOverlapping(ctx, startKey, endKey)]);
  if (wfh.length) return overlapMessage("WFH request", wfh[0]);
  if (leaves.length) return overlapMessage(typeLabel(leaves[0].leaveType, "english"), leaves[0]);

  return { ok: true, data: { startKey, endKey, days, reason, routedTo: target.model.toLowerCase() } };
};

module.exports = {
  name: "apply_wfh",
  description: "Applies a Work From Home request for the user after they confirm. Needs start date, optional end date and a reason.",
  roles: ["employee", "manager", "admin"],
  params: z
    .object({
      startDate: dateKey.optional(),
      endDate: dateKey.optional(),
      reason: z.string().max(300).optional(),
      dateInvalid: z.boolean().optional(),
    })
    .strict(),
  required: ["startDate", "reason"],
  askFor: {
    startDate: { hinglish: "Kis date ke liye WFH chahiye? (jaise 'kal' ya '20 Dec'; kai din ho to '21 se 23 Dec')", english: "For which date do you need WFH? (e.g. 'tomorrow' or '20 Dec'; for several days, '21 to 23 Dec')", hindi: "किस तारीख के लिए WFH चाहिए? (जैसे 'कल' या '20 Dec'; कई दिन हों तो '21 से 23 Dec')" },
    reason: { hinglish: "WFH ka reason kya likhoon?", english: "What reason should I write for the WFH?", hindi: "WFH का कारण क्या लिखूँ?" },
  },
  risk: "write",
  confirm: true,
  extract: (text, ctx, hint) => {
    const out = pickDates(text, ctx);
    const reason = extractReason(text, hint);
    if (reason) out.reason = reason;
    return out;
  },
  fromRoute: (routeParams) => reasonFromRoute(routeParams),
  validate,
  confirmDetails: (ctx, p, lang, data) => ({
    title: L(lang, "WFH apply karna hai?", "Apply for Work From Home?", "WFH अप्लाई करना है?"),
    details: [
      { label: L(lang, "Dates", "Dates", "तारीखें"), value: span(data.startKey, data.endKey) },
      { label: L(lang, "Days", "Days", "दिन"), value: daysText(data.days, lang) },
      { label: L(lang, "Reason", "Reason", "कारण"), value: data.reason },
      { label: L(lang, "Goes to", "Goes to", "किसके पास जाएगी"), value: data.routedTo === "superadmin" ? "Super Admin" : data.routedTo === "admin" ? L(lang, "Approving admin(s)", "Approving admin(s)", "अप्रूविंग एडमिन") : L(lang, "Your reporting manager", "Your reporting manager", "आपके रिपोर्टिंग मैनेजर") },
    ],
  }),
  execute: async (ctx, p, deps) => {
    const v = deps.validated;
    const res = await writerFrom(deps).createWfh(ctx, { startKey: v.startKey, endKey: v.endKey, days: v.days, reason: v.reason });
    if (!res.ok) return { ok: false, code: res.code, message: { hinglish: "WFH apply nahi ho paya. Please app se try kijiye ya HR se baat kijiye.", english: "I couldn't apply the WFH. Please try from the app or talk to HR.", hindi: "WFH अप्लाई नहीं हो पाया। कृपया ऐप से कोशिश कीजिए या HR से बात कीजिए।" } };
    return { ok: true, data: { wfh: res.wfh } };
  },
  format: (result, lang) => {
    const w = result.data.wfh;
    const when = span(w.startKey, w.endKey);
    const who = w.routedTo === "superadmin" ? "Super Admin approval" : w.routedTo === "admin" ? "admin approval" : "manager approval";
    return {
      text: L(lang, `Aapki WFH request submit ho gayi: ${when}. Ab ${who} ka intezaar hai, decision par notification milega.`, `Your WFH request has been submitted for ${when}. It is waiting for ${who}; you'll be notified of the decision.`, `आपकी WFH रिक्वेस्ट ${when} के लिए सबमिट हो गई। अब ${who} का इंतज़ार है, फ़ैसले पर नोटिफ़िकेशन मिलेगा।`),
      card: { type: "keyvalue", data: { title: L(lang, "WFH request submitted", "WFH request submitted", "WFH रिक्वेस्ट सबमिट"), items: [{ label: L(lang, "Dates", "Dates", "तारीखें"), value: when }, { label: L(lang, "Days", "Days", "दिन"), value: daysText(w.days, lang) }, { label: L(lang, "Status", "Status", "स्थिति"), value: statusLabel(w.status, lang) }] } },
    };
  },
};
