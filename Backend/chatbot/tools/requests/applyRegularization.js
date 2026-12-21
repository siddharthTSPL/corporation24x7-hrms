const { z, reject, sanitizeReason, dateLabel } = require("../leave/writeCommon");
const { pickDates, extractReason } = require("../leave/writeExtract");
const { L } = require("../i18n");
const { accessFrom } = require("../access");

const MODEL = { employee: "User", manager: "Manager", admin: "Admin" };
const pad = (n) => String(n).padStart(2, "0");

// "9:30 se 6:30" -> 09:30 and 18:30
const pickTimes = (text) => {
  const hits = [...String(text).matchAll(/\b(\d{1,2})(?::(\d{2})\s*(am|pm)?|\s*(am|pm))/gi)];
  if (hits.length < 2) return {};
  const [a, b] = hits.map((m) => {
    const ap = (m[3] || m[4] || "").toLowerCase();
    let h = Number(m[1]);
    if (ap) h = (h % 12) + (ap === "pm" ? 12 : 0);
    return { h, min: Number(m[2] || 0), ap };
  });
  if (!b.ap && b.h <= a.h && b.h < 12 && b.h + 12 > a.h) b.h += 12;
  return { checkIn: `${pad(a.h)}:${pad(a.min)}`, checkOut: `${pad(b.h)}:${pad(b.min)}` };
};

const create = async (ctx, body, deps) => {
  if (deps && deps.createRegularization) return deps.createRegularization(ctx, body);
  const access = accessFrom(deps);
  if (!(await access.plan(ctx))) return { success: false, message: "Regularization is not available on your plan" };
  if (ctx.role !== "admin" && !(await access.permission(ctx, "attendance.can_regularize", { legacyDefault: true }))) return { success: false, message: "You don't have permission to request regularization" };
  const Person = require(`../../../Models/${{ employee: "user", manager: "manager", admin: "Admin" }[ctx.role]}.model`);
  const me = await Person.findOne({ _id: ctx.userId, organisation_id: ctx.orgId });
  if (!me) return { success: false, message: "Profile not found" };
  return require("../../../routes/regularization.routes").createRequest(me, MODEL[ctx.role], body);
};

const time = z.string().regex(/^\d{2}:\d{2}$/);
const ask = (hinglish, english, hindi) => ({ hinglish, english, hindi });
const askTimes = ask("Check-in aur check-out time batayiye (jaise '9:30 am se 6:30 pm').", "Give check-in and check-out time (e.g. '9:30 am to 6:30 pm').", "चेक-इन और चेक-आउट समय बताइए (जैसे '9:30 am से 6:30 pm')।");

module.exports = {
  name: "apply_regularization",
  description: "Requests a correction of a missed or wrong punch (date, check-in, check-out, reason) after the user confirms.",
  roles: ["employee", "manager", "admin"],
  params: z.object({ startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), checkIn: time.optional(), checkOut: time.optional(), reason: z.string().max(300).optional(), dateInvalid: z.boolean().optional() }).strict(),
  required: ["startDate", "checkIn", "checkOut", "reason"],
  askFor: {
    startDate: ask("Kis date ki attendance theek karni hai?", "Which date's attendance needs correcting?", "किस तारीख की अटेंडेंस ठीक करनी है?"),
    checkIn: askTimes,
    checkOut: askTimes,
    reason: ask("Reason kya likhoon?", "What reason should I write?", "कारण क्या लिखूँ?"),
  },
  risk: "write",
  confirm: true,
  extract: (text, ctx, hint) => {
    const reason = extractReason(text, hint);
    return { ...pickDates(text, ctx, { single: true }), ...pickTimes(text), ...(reason ? { reason } : {}) };
  },
  validate: async (ctx, p) => {
    const reason = sanitizeReason(p.reason);
    if (p.dateInvalid || reason.length < 3) return reject("VALIDATION_FAILED", "Date ya reason sahi nahi hai.", "The date or reason isn't valid.", "तारीख या कारण सही नहीं है।");
    return { ok: true, data: { date: p.startDate, checkIn: p.checkIn, checkOut: p.checkOut, reason } };
  },
  confirmDetails: (ctx, p, lang, d) => ({
    title: L(lang, "Regularization request bhejni hai?", "Send this regularization request?", "यह रिक्वेस्ट भेजनी है?"),
    details: [
      { label: "Date", value: dateLabel(d.date) },
      { label: "Check-in", value: d.checkIn },
      { label: "Check-out", value: d.checkOut < d.checkIn ? `${d.checkOut} (next day)` : d.checkOut },
      { label: "Reason", value: d.reason },
    ],
  }),
  execute: async (ctx, p, deps) => {
    const res = await create(ctx, deps.validated, deps);
    if (!res.success) return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: res.message, english: res.message, hindi: res.message } };
    return { ok: true, data: deps.validated };
  },
  format: (result, lang) => ({
    text: L(lang, "Regularization request bhej di gayi. Approval ka intezaar hai.", "Your regularization request has been sent for approval.", "रिक्वेस्ट अप्रूवल के लिए भेज दी गई है।"),
  }),
};
