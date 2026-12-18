const { z, PERSONAL_ROLES, dateKey, nowFrom, repoFrom } = require("./common");
const { extractRange } = require("./extractDates");
const { checkRange, resolveRange } = require("./range");
const { formatKey, dayNameOf, monthName, parseKey } = require("../../core/dateParser");
const { fmtTime, minutesText, workedMinutes, sessionMinutes, dayLabel } = require("./text");
const { L } = require("../i18n");

const kv = (label, value) => ({ label, value });

module.exports = {
  name: "get_working_hours",
  description: "Shows the user's own worked hours (active time) for today or a period: total, average per day and overtime.",
  roles: PERSONAL_ROLES,
  params: z.object({ startDate: dateKey.optional(), endDate: dateKey.optional(), dateInvalid: z.boolean().optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text, ctx) => extractRange(text, ctx),
  validate: async (ctx, p) => checkRange(p, ctx),
  execute: async (ctx, p, deps) => {
    const now = nowFrom(ctx);
    const { today, from, to } = resolveRange(p, ctx, { defaultFrom: "today" });
    const records = await repoFrom(deps).listRecords(ctx, from, to);
    return { ok: true, data: { from, to, today, nowIso: now.toISOString(), records } };
  },
  format: (result, lang) => {
    const { from, to, today, nowIso, records } = result.data;
    const now = new Date(nowIso);

    if (from === to) {
      const rec = records.find((r) => r.key === from) || null;
      const dateText = from === today ? L(lang, "Aaj", "Today", "आज") : `${formatKey(from, { withDay: false })} (${dayNameOf(from)})`;
      if (!rec || !rec.checkIn) {
        return { text: L(lang, `${dateText} ka koi check-in record nahi hai, isliye working hours nahi hain.`, `There's no check-in record for ${dateText.toLowerCase() === "today" ? "today" : dateText}, so there are no working hours.`, `${dateText} का कोई चेक-इन रिकॉर्ड नहीं है, इसलिए वर्किंग ऑवर्स नहीं हैं।`) };
      }
      const worked = workedMinutes(rec, now);
      const span = sessionMinutes(rec, now);
      const open = !rec.checkOut;
      const items = [
        kv(L(lang, "Check-in", "Check-in", "चेक-इन"), fmtTime(rec.checkIn)),
        kv(L(lang, "Check-out", "Check-out", "चेक-आउट"), rec.checkOut ? fmtTime(rec.checkOut) : L(lang, "Baaki hai", "Pending", "बाकी है")),
        kv(L(lang, "Active time", "Active time", "सक्रिय समय"), minutesText(worked, lang)),
        kv(L(lang, "Total time", "Total time", "कुल समय"), minutesText(span, lang)),
      ];
      if (rec.idleMinutes > 0) items.push(kv(L(lang, "Idle time", "Idle time", "निष्क्रिय समय"), minutesText(rec.idleMinutes, lang)));
      if (rec.overtimeMinutes > 0) items.push(kv(L(lang, "Overtime", "Overtime", "ओवरटाइम"), minutesText(rec.overtimeMinutes, lang)));
      const text = open
        ? L(lang, `${dateText} ab tak aapka active time ${minutesText(worked, lang)} hai (check-in ${fmtTime(rec.checkIn)} se ${minutesText(span, lang)} ho gaye).`, `${dateText} your active time so far is ${minutesText(worked, lang)} (${minutesText(span, lang)} since check-in at ${fmtTime(rec.checkIn)}).`, `${dateText} अब तक आपका सक्रिय समय ${minutesText(worked, lang)} है (${fmtTime(rec.checkIn)} के चेक-इन से ${minutesText(span, lang)} हो गए)।`)
        : L(lang, `${dateText} aapka active time ${minutesText(worked, lang)} raha (${fmtTime(rec.checkIn)} se ${fmtTime(rec.checkOut)} tak).`, `${dateText} your active time was ${minutesText(worked, lang)} (from ${fmtTime(rec.checkIn)} to ${fmtTime(rec.checkOut)}).`, `${dateText} आपका सक्रिय समय ${minutesText(worked, lang)} रहा (${fmtTime(rec.checkIn)} से ${fmtTime(rec.checkOut)} तक)।`);
      return { text, card: { type: "keyvalue", data: { title: L(lang, `Working hours: ${dayLabel(from)}`, `Working hours: ${dayLabel(from)}`, `वर्किंग ऑवर्स: ${dayLabel(from)}`), items } } };
    }

    const f = parseKey(from);
    const name = f.d === 1 && parseKey(to).m === f.m ? `${monthName(f.m)} ${f.y}` : `${formatKey(from, { withDay: false })} - ${formatKey(to, { withDay: false })}`;
    if (!records.length) {
      return { text: L(lang, `${name} me koi check-in record nahi mila.`, `No check-in records found for ${name}.`, `${name} में कोई चेक-इन रिकॉर्ड नहीं मिला।`) };
    }
    const closed = records.filter((r) => r.checkOut);
    const total = closed.reduce((sum, r) => sum + workedMinutes(r, now), 0);
    const overtime = records.reduce((sum, r) => sum + (r.overtimeMinutes || 0), 0);
    const avg = closed.length ? Math.round(total / closed.length) : 0;
    const openCount = records.length - closed.length;
    let text = L(
      lang,
      `${name} me aapka total active time ${minutesText(total, lang)} raha (${closed.length} din), average ${minutesText(avg, lang)} per din.`,
      `For ${name}, your total active time was ${minutesText(total, lang)} over ${closed.length} day${closed.length === 1 ? "" : "s"}, averaging ${minutesText(avg, lang)} per day.`,
      `${name} में आपका कुल सक्रिय समय ${minutesText(total, lang)} रहा (${closed.length} दिन), औसत ${minutesText(avg, lang)} प्रति दिन।`,
    );
    if (overtime > 0) text += L(lang, ` Overtime: ${minutesText(overtime, lang)}.`, ` Overtime: ${minutesText(overtime, lang)}.`, ` ओवरटाइम: ${minutesText(overtime, lang)}।`);
    if (openCount > 0) text += L(lang, ` ${openCount} din ka check-out record nahi hai, wo total me nahi gine gaye.`, ` ${openCount} day${openCount === 1 ? " has" : "s have"} no check-out and ${openCount === 1 ? "isn't" : "aren't"} counted.`, ` ${openCount} दिन का चेक-आउट दर्ज नहीं है, वे कुल में नहीं गिने गए।`);
    const items = [
      kv(L(lang, "Days counted", "Days counted", "गिने गए दिन"), closed.length),
      kv(L(lang, "Total active time", "Total active time", "कुल सक्रिय समय"), minutesText(total, lang)),
      kv(L(lang, "Average per day", "Average per day", "औसत प्रति दिन"), minutesText(avg, lang)),
    ];
    if (overtime > 0) items.push(kv(L(lang, "Overtime", "Overtime", "ओवरटाइम"), minutesText(overtime, lang)));
    return { text, card: { type: "keyvalue", data: { title: L(lang, `Working hours: ${name}`, `Working hours: ${name}`, `वर्किंग ऑवर्स: ${name}`), items } } };
  },
};
