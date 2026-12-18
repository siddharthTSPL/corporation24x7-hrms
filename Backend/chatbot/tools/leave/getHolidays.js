const { z, ALL_ROLES, dateKey, repoFrom, nowFrom } = require("./common");
const { extractDates, parseYear } = require("./extract");
const { istTodayKey, addDays, diffDays, formatKey, dayNameOf, monthName, parseKey } = require("../../core/dateParser");
const { L } = require("../i18n");

const UPCOMING_LIMIT = 8;
const RANGE_LIMIT = 40;
const MAX_RANGE_DAYS = 366;

module.exports = {
  name: "get_holidays",
  description: "Lists the organisation's holidays: upcoming ones, or for a month, date range or year.",
  roles: ALL_ROLES,
  params: z.object({ startDate: dateKey.optional(), endDate: dateKey.optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text, ctx) => {
    const d = extractDates(text, ctx);
    if (d.startDate) return { startDate: d.startDate, endDate: d.endDate };
    const y = parseYear(text, { now: nowFrom(ctx) });
    if (y.ok) return { startDate: `${y.year}-01-01`, endDate: `${y.year}-12-31` };
    return {};
  },
  validate: async (ctx, p) => {
    if (p.startDate && p.endDate && (p.endDate < p.startDate || diffDays(p.startDate, p.endDate) + 1 > MAX_RANGE_DAYS)) {
      return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: "Date range sahi nahi hai (maximum 1 saal). Dobara batayiye.", english: "That date range isn't valid (max 1 year). Please try again.", hindi: "तारीख की रेंज सही नहीं है (अधिकतम 1 साल)। दोबारा बताइए।" } };
    }
    return { ok: true };
  },
  execute: async (ctx, p, deps) => {
    const repo = repoFrom(deps);
    const today = istTodayKey(nowFrom(ctx));
    const upcoming = !p.startDate;
    const fromKey = p.startDate || today;
    const toKey = p.endDate || (upcoming ? addDays(today, 365) : p.startDate);
    const holidays = await repo.listHolidays(ctx, fromKey, toKey, upcoming ? UPCOMING_LIMIT : RANGE_LIMIT);
    return { ok: true, data: { holidays, fromKey, toKey, upcoming } };
  },
  format: (result, lang) => {
    const { holidays, fromKey, toKey, upcoming } = result.data;
    const fromP = parseKey(fromKey);
    const wholeMonth = !upcoming && fromP.d === 1 && toKey === addDays(`${fromP.m === 12 ? fromP.y + 1 : fromP.y}-${String(fromP.m === 12 ? 1 : fromP.m + 1).padStart(2, "0")}-01`, -1);
    const wholeYear = !upcoming && fromKey.endsWith("-01-01") && toKey.endsWith("-12-31") && fromKey.slice(0, 4) === toKey.slice(0, 4);
    const periodName = wholeYear
      ? fromKey.slice(0, 4)
      : wholeMonth
        ? `${monthName(fromP.m)} ${fromP.y}`
        : `${formatKey(fromKey, { withDay: false })} - ${formatKey(toKey, { withDay: false })}`;

    if (!upcoming && fromKey === toKey) {
      const day = `${formatKey(fromKey, { withDay: false })} (${dayNameOf(fromKey)})`;
      if (!holidays.length) {
        return { text: L(lang, `${day} ko koi holiday nahi hai.`, `There is no holiday on ${day}.`, `${day} को कोई अवकाश नहीं है।`) };
      }
      const h = holidays[0];
      return { text: L(lang, `${day} ko holiday hai: ${h.name}.`, `${day} is a holiday: ${h.name}.`, `${day} को अवकाश है: ${h.name}।`) };
    }

    if (!holidays.length) {
      return {
        text: upcoming
          ? L(lang, "Aane wale time me koi holiday listed nahi hai.", "There are no upcoming holidays listed.", "आने वाले समय में कोई अवकाश सूचीबद्ध नहीं है।")
          : L(lang, `${periodName} me koi holiday listed nahi hai.`, `No holidays are listed for ${periodName}.`, `${periodName} में कोई अवकाश सूचीबद्ध नहीं है।`),
      };
    }
    const first = holidays[0];
    const text = upcoming
      ? L(lang, `Aane wali ${holidays.length} holidays ye hain. Sabse pehli: ${first.name}, ${formatKey(first.key, { withDay: false })}.`, `Here are the next ${holidays.length} holidays. The first is ${first.name} on ${formatKey(first.key, { withDay: false })}.`, `आने वाली ${holidays.length} छुट्टियाँ ये हैं। सबसे पहली: ${first.name}, ${formatKey(first.key, { withDay: false })}।`)
      : L(lang, `${periodName} me ${holidays.length} holiday${holidays.length === 1 ? "" : "s"} hain.`, `${periodName} has ${holidays.length} holiday${holidays.length === 1 ? "" : "s"}.`, `${periodName} में ${holidays.length} अवकाश हैं।`);
    const items = holidays.map((h) => ({ name: h.name, date: formatKey(h.key, { withDay: false }), day: dayNameOf(h.key) }));
    return { text, card: { type: "holidays", data: { title: upcoming ? L(lang, "Upcoming holidays", "Upcoming holidays", "आने वाली छुट्टियाँ") : L(lang, `Holidays: ${periodName}`, `Holidays: ${periodName}`, `अवकाश: ${periodName}`), items } } };
  },
};
