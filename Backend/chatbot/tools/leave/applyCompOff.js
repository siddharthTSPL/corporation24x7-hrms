const config = require("../../config/env");
const { z, writerFrom, reject, validateLeaveRequest, buildDetails, formatCreated } = require("./writeCommon");
const { repoFrom, nowFrom } = require("./common");
const { extractReason, reasonFromRoute, pickDates } = require("./writeExtract");
const { getDefaultRepo } = require("./compOffRepo");
const { daysText } = require("./text");
const { istTodayKey, diffDays, keyToDate, dateToKey } = require("../../core/dateParser");
const { L } = require("../i18n");

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const compRepoFrom = (deps) => (deps && deps.compOffRepo) || getDefaultRepo();

const earnedBalance = async (ctx, deps) => {
  const today = istTodayKey(nowFrom(ctx));
  const fromKey = dateToKey(new Date(keyToDate(today).getTime() - config.compOff.windowDays * 86400000));
  const repo = compRepoFrom(deps);
  const [worked, used] = await Promise.all([repo.listWorkedDays(ctx, fromKey, today), repo.usedDays(ctx, fromKey)]);
  const past = worked.filter((w) => w.key < today);
  if (!past.length) return 0 - used;
  const keys = past.map((w) => w.key).sort();
  const dayTypes = await repoFrom(deps).getDayTypes(ctx, keys[0], keys[keys.length - 1]);
  const earned = past.filter((w) => dayTypes[w.key] && (dayTypes[w.key].type === "holiday" || dayTypes[w.key].type === "week_off")).reduce((sum, w) => sum + w.units, 0);
  return earned - used;
};

module.exports = {
  name: "apply_comp_off",
  description: "Applies a compensatory off leave against week offs or holidays the user already worked, after they confirm. Needs start date, optional end date and a reason.",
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
    startDate: { hinglish: "Comp off kis date ko chahiye? (jaise 'kal' ya '20 Dec')", english: "For which date do you need the comp off? (e.g. 'tomorrow' or '20 Dec')", hindi: "कम्पेनसेटरी ऑफ किस तारीख को चाहिए? (जैसे 'कल' या '20 Dec')" },
    reason: { hinglish: "Reason kya likhoon? (kis off-din par kaam kiya tha)", english: "What reason should I write? (which off day did you work?)", hindi: "कारण क्या लिखूँ? (किस ऑफ-डे पर काम किया था)" },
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
  validate: async (ctx, p, deps) => {
    if (p.dateInvalid) return reject("VALIDATION_FAILED", "Ye date sahi nahi lag rahi. Dobara likhiye, jaise '20 Dec'.", "That date doesn't look valid. Please try again, e.g. '20 Dec'.", "यह तारीख सही नहीं लग रही। दोबारा लिखिए, जैसे '20 Dec'।");
    const base = await validateLeaveRequest(ctx, { ...p, leaveType: "comp_off" }, deps, { half: false });
    if (!base.ok) return base;

    const available = await earnedBalance(ctx, deps);
    const needed = diffDays(base.data.startKey, base.data.endKey) + 1;
    if (needed > available) {
      const left = Math.max(available, 0);
      const window = config.compOff.windowDays;
      return reject(
        "INSUFFICIENT_BALANCE",
        `Pichhle ${window} din me off-din par kiye kaam se ${daysText(left, "hinglish")} comp off bacha hai, aap ${daysText(needed, "hinglish")} maang rahe hain. Attendance galat ho to HR se baat kijiye.`,
        `From off days worked in the last ${window} days you have ${daysText(left, "english")} of comp off left, and you asked for ${daysText(needed, "english")}. If your attendance is wrong, please talk to HR.`,
        `पिछले ${window} दिनों में ऑफ-डे पर किए काम से ${daysText(left, "hindi")} कम्पेनसेटरी ऑफ बचा है, आप ${daysText(needed, "hindi")} माँग रहे हैं। अटेंडेंस गलत हो तो HR से बात कीजिए।`,
      );
    }
    return { ok: true, data: { ...base.data, available } };
  },
  confirmDetails: (ctx, p, lang, data) => ({
    title: L(lang, "Comp off apply karna hai?", "Apply for this comp off?", "यह कम्पेनसेटरी ऑफ अप्लाई करना है?"),
    details: [
      ...buildDetails({ ...p, leaveType: "comp_off" }, data, lang),
      { label: L(lang, "Comp off left after", "Comp off left after", "बाद में बचा कम्प ऑफ"), value: daysText(data.available - data.needed, lang) },
    ],
  }),
  execute: async (ctx, p, deps) => {
    const v = deps.validated;
    const res = await writerFrom(deps).createLeave(ctx, { leaveType: "comp_off", startKey: v.startKey, endKey: v.endKey, days: diffDays(v.startKey, v.endKey) + 1, reason: v.reason });
    if (!res.ok) return { ok: false, code: res.code, message: { hinglish: "Comp off apply nahi ho paya. Please app se try kijiye ya HR se baat kijiye.", english: "I couldn't apply the comp off. Please try from the app or talk to HR.", hindi: "कम्पेनसेटरी ऑफ अप्लाई नहीं हो पाया। कृपया ऐप से कोशिश कीजिए या HR से बात कीजिए।" } };
    return { ok: true, data: { leave: res.leave, counted: v.needed } };
  },
  format: (result, lang) => formatCreated(result, lang),
};
