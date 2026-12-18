const { z, PERSONAL_ROLES, nowFrom, repoFrom } = require("./common");
const { istTodayKey, parseKey, toKey, daysInMonth, formatKey, dayNameOf, diffDays, monthName } = require("../../core/dateParser");
const { L } = require("../i18n");

const payDateIn = (y, m, payDay) => toKey(y, m, Math.min(payDay, daysInMonth(y, m)));

const nextPayDate = (todayKey, payDay) => {
  const t = parseKey(todayKey);
  const thisMonth = payDateIn(t.y, t.m, payDay);
  if (thisMonth >= todayKey) return thisMonth;
  return t.m === 12 ? payDateIn(t.y + 1, 1, payDay) : payDateIn(t.y, t.m + 1, payDay);
};

module.exports = {
  name: "get_salary_date",
  description: "Tells the user the organisation's monthly salary pay day, the next pay date, and the date of their own last paid payslip.",
  roles: PERSONAL_ROLES,
  params: z.object({}).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  validate: async () => ({ ok: true }),
  execute: async (ctx, p, deps) => {
    const repo = repoFrom(deps);
    const todayKey = istTodayKey(nowFrom(ctx));
    const [schedule, last] = await Promise.all([repo.getPaySchedule(ctx), repo.listPaid(ctx, { limit: 1 })]);
    if (!schedule) {
      return {
        ok: false,
        code: "NOT_FOUND",
        message: { hinglish: "Aapke organisation ka pay schedule abhi set nahi hai. Salary date ke liye HR se poochiye.", english: "Your organisation's pay schedule isn't set yet. Please ask HR for the salary date.", hindi: "आपके ऑर्गनाइज़ेशन का पे शेड्यूल अभी सेट नहीं है। सैलरी की तारीख के लिए HR से पूछिए।" },
      };
    }
    return { ok: true, data: { payDay: schedule.payDay, next: nextPayDate(todayKey, schedule.payDay), todayKey, last: last[0] || null } };
  },
  format: (result, lang) => {
    const { payDay, next, todayKey, last } = result.data;
    const nextText = `${formatKey(next, { withDay: false })} (${dayNameOf(next)})`;
    const days = diffDays(todayKey, next);
    const when = days === 0 ? L(lang, "aaj hi hai", "is today", "आज ही है") : days === 1 ? L(lang, "kal hai", "is tomorrow", "कल है") : L(lang, `${days} din baad hai`, `is in ${days} days`, `${days} दिन बाद है`);
    let text = L(
      lang,
      `Aapke organisation me salary har mahine ki ${payDay} tarikh ko pay hoti hai (pay schedule ke hisaab se). Agli pay date ${nextText} ${when}.`,
      `Salary is paid on the ${payDay}th of every month in your organisation (as per the pay schedule). The next pay date, ${nextText}, ${when}.`,
      `आपके ऑर्गनाइज़ेशन में सैलरी हर महीने की ${payDay} तारीख को दी जाती है (पे शेड्यूल के अनुसार)। अगली पे डेट ${nextText} ${when}।`,
    );
    if (last) {
      const label = `${monthName(last.month)} ${last.year}`;
      text += last.paidOnKey
        ? L(lang, ` Aapki last paid payslip ${label} ki hai, ${formatKey(last.paidOnKey, { withDay: false })} ko paid hui.`, ` Your last paid payslip is for ${label}, paid on ${formatKey(last.paidOnKey, { withDay: false })}.`, ` आपकी आखिरी पेड पेस्लिप ${label} की है, ${formatKey(last.paidOnKey, { withDay: false })} को पेड हुई।`)
        : L(lang, ` Aapki last paid payslip ${label} ki hai.`, ` Your last paid payslip is for ${label}.`, ` आपकी आखिरी पेड पेस्लिप ${label} की है।`);
    }
    const items = [
      { label: L(lang, "Pay day", "Pay day", "पे डे"), value: L(lang, `Har mahine ki ${payDay} tarikh`, `${payDay}th of every month`, `हर महीने की ${payDay} तारीख`) },
      { label: L(lang, "Next pay date", "Next pay date", "अगली पे डेट"), value: nextText },
    ];
    return { text, card: { type: "keyvalue", data: { title: L(lang, "Salary date", "Salary date", "सैलरी की तारीख"), items } } };
  },
};
