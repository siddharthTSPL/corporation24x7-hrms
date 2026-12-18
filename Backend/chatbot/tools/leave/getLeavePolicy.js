const { z, ALL_ROLES, leaveTypeEnum, repoFrom, unsupportedTypeMessage, mapTypeToBucket } = require("./common");
const { extractLeaveType } = require("./extract");
const { typeLabel, daysText } = require("./text");
const { L } = require("../i18n");

const DEFAULT_POLICY = { EL: { admin: 18, default: 15 }, SL: { admin: 12, default: 12 } };
const ML_DAYS = 182;
const PL_DAYS = 7;
const SL_DOC_AFTER_DAYS = 4;

const WEEK_OFF = {
  sunday: { hinglish: "Sirf Sunday", english: "Sunday only", hindi: "सिर्फ़ रविवार" },
  sat_sun: { hinglish: "Saturday aur Sunday", english: "Saturday and Sunday", hindi: "शनिवार और रविवार" },
  rotational: { hinglish: "Rotational (har hafte admin set karta hai)", english: "Rotational (set weekly by admin)", hindi: "रोटेशनल (हर हफ़्ते एडमिन सेट करता है)" },
};

const buildEntries = (ctx, policy, lang) => {
  const tier = ctx.role === "admin" ? "admin" : "default";
  const el = policy.EL && policy.EL[tier] != null ? policy.EL[tier] : DEFAULT_POLICY.EL[tier];
  const sl = policy.SL && policy.SL[tier] != null ? policy.SL[tier] : DEFAULT_POLICY.SL[tier];
  const per = L(lang, "saal me", "per year", "साल में");
  return [
    { group: "el", label: typeLabel("el", lang), value: `${daysText(el, lang)} ${per}`, note: L(lang, "EL har mahine barabar hisso me credit hota hai.", "EL is credited in equal monthly parts.", "EL हर महीने बराबर हिस्सों में जुड़ता है।") },
    { group: "sl", label: typeLabel("sl", lang), value: `${daysText(sl, lang)} ${per}`, note: L(lang, `Saal ke beech me join karne par SL us hisaab se kam milti hai. ${SL_DOC_AFTER_DAYS} din se zyada ki SL par medical document upload karna padta hai.`, `If you join mid-year, SL is prorated. SL longer than ${SL_DOC_AFTER_DAYS} days needs a supporting document.`, `साल के बीच में जॉइन करने पर SL उसी हिसाब से मिलती है। ${SL_DOC_AFTER_DAYS} दिन से ज़्यादा की SL पर दस्तावेज़ अपलोड करना होता है।`) },
    { group: "ml", label: typeLabel("ml", lang), value: `${daysText(ML_DAYS, lang)}`, note: L(lang, "Sirf married female employees ke liye.", "For married female employees only.", "सिर्फ़ विवाहित महिला कर्मचारियों के लिए।") },
    { group: "pl", label: typeLabel("pl", lang), value: `${daysText(PL_DAYS, lang)}`, note: L(lang, "Sirf married male employees ke liye.", "For married male employees only.", "सिर्फ़ विवाहित पुरुष कर्मचारियों के लिए।") },
    { group: "lwp", label: typeLabel("lwp", lang), value: L(lang, "Balance khatam hone par", "When balance runs out", "बैलेंस खत्म होने पर"), note: L(lang, "Balance se zyada din lene par baaki din apne aap LWP ban jaate hain.", "Days beyond your balance automatically become LWP.", "बैलेंस से ज़्यादा दिन लेने पर बाकी दिन अपने आप LWP बन जाते हैं।") },
    { group: "comp_off", label: typeLabel("comp_off", lang), value: L(lang, "Off-din par kaam ke badle", "For work done on an off day", "ऑफ-डे पर काम के बदले"), note: L(lang, "Ye paid din ginta hai aur isme balance khatam nahi hota.", "It counts as a paid day and has no balance to run out.", "यह पेड दिन गिना जाता है और इसका बैलेंस खत्म नहीं होता।") },
  ];
};

module.exports = {
  name: "get_leave_policy",
  description: "Explains the organisation's leave entitlements and the leave rules that apply in TorchX Talent.",
  roles: ALL_ROLES,
  params: z.object({ leaveType: leaveTypeEnum.optional(), unsupportedType: z.string().max(30).optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text) => extractLeaveType(text),
  validate: async (ctx, p) => {
    if (p.unsupportedType) return { ok: false, code: "VALIDATION_FAILED", message: (lang) => unsupportedTypeMessage(p.unsupportedType, lang) };
    return { ok: true };
  },
  execute: async (ctx, p, deps) => {
    const policy = await repoFrom(deps).getLeavePolicy(ctx);
    return { ok: true, data: { policy: policy || {}, filter: p.leaveType || null } };
  },
  format: (result, lang, ctx) => {
    const { policy, filter } = result.data;
    const bucket = filter ? mapTypeToBucket(filter) : null;
    const entries = buildEntries(ctx || { role: "employee" }, policy, lang).filter((e) => !bucket || e.group === bucket);
    const items = entries.map((e) => ({ label: e.label, value: e.value }));

    let text;
    if (bucket) {
      const e = entries[0];
      text = `${e.label}: ${e.value}. ${e.note}`;
    } else {
      text = L(lang, "Aapke TorchX Talent me ye leave types milte hain. Details neeche card me hain.", "These are the leave types in your TorchX Talent. Details are in the card below.", "आपके TorchX Talent में ये छुट्टी के प्रकार मिलते हैं। विवरण नीचे कार्ड में हैं।");
      text += L(lang, " Same dates par dobara leave apply nahi hoti.", " You can't apply twice for the same dates.", " एक ही तारीख पर दोबारा छुट्टी अप्लाई नहीं होती।");
    }
    if (!bucket && policy.weekOffType && WEEK_OFF[policy.weekOffType]) {
      items.push({ label: L(lang, "Weekly off", "Weekly off", "साप्ताहिक अवकाश"), value: WEEK_OFF[policy.weekOffType][lang] || WEEK_OFF[policy.weekOffType].hinglish });
    }
    return { text, card: { type: "keyvalue", data: { title: L(lang, "Leave policy", "Leave policy", "लीव पॉलिसी"), items } } };
  },
};
