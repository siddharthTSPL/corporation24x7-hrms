const { z, PERSONAL_ROLES, dateKey, repoFrom } = require("./common");
const { extractRange } = require("./extractDates");
const { checkRange, resolveRange } = require("./range");
const { formatKey, dayNameOf, monthName, parseKey } = require("../../core/dateParser");
const { fmtTime, dayLabel } = require("./text");
const { L } = require("../i18n");

const MAX_ROWS = 31;

const classify = (row, today) => {
  if (row.key >= today) return null;
  if (row.status === "week_off" || row.status === "holiday" || row.status === "leave") return null;
  if (row.source === "timesheet") return null;
  if (row.checkIn && !row.checkOut) return "missed_checkout";
  if (!row.checkIn && row.checkOut) return "missed_checkin";
  if (!row.checkIn && !row.checkOut && row.synthetic && row.status === "absent") return "no_punch";
  return null;
};

const issueLabel = (issue, lang) =>
  ({
    missed_checkout: L(lang, "Check-out nahi hua", "No check-out", "चेक-आउट नहीं हुआ"),
    missed_checkin: L(lang, "Check-in nahi hua", "No check-in", "चेक-इन नहीं हुआ"),
    no_punch: L(lang, "Koi punch nahi", "No punch at all", "कोई पंच नहीं"),
  })[issue];

module.exports = {
  name: "get_missing_punches",
  description: "Lists the user's own days with a missing punch: check-out not recorded, check-in not recorded, or no punch at all on a working day. Default period: this month up to yesterday.",
  roles: PERSONAL_ROLES,
  params: z.object({ startDate: dateKey.optional(), endDate: dateKey.optional(), dateInvalid: z.boolean().optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text, ctx) => extractRange(text, ctx),
  validate: async (ctx, p) => checkRange(p, ctx),
  execute: async (ctx, p, deps) => {
    const { today, from, to } = resolveRange(p, ctx, { defaultFrom: "month", defaultTo: "yesterday" });
    if (to < from) return { ok: true, data: { from, to, today, items: [], counts: { missed_checkout: 0, missed_checkin: 0, no_punch: 0 }, empty: true } };
    const rows = await repoFrom(deps).getHistory(ctx, from, to);
    const items = [];
    const counts = { missed_checkout: 0, missed_checkin: 0, no_punch: 0 };
    rows.forEach((r) => {
      if (r.key < from || r.key > to) return;
      const issue = classify(r, today);
      if (!issue) return;
      counts[issue] += 1;
      items.push({ key: r.key, issue, checkIn: r.checkIn, checkOut: r.checkOut });
    });
    return { ok: true, data: { from, to, today, items, counts, explicit: !!p.startDate } };
  },
  format: (result, lang) => {
    const { from, to, items, counts, empty } = result.data;
    const f = parseKey(from);
    const name = f.d === 1 && parseKey(to).m === f.m ? `${monthName(f.m)} ${f.y}` : `${formatKey(from, { withDay: false })} - ${formatKey(to, { withDay: false })}`;
    if (empty || !items.length) {
      return { text: L(lang, `${name} me koi missing punch nahi mila.`, `No missing punches found for ${name}.`, `${name} में कोई मिसिंग पंच नहीं मिला।`) };
    }
    const parts = [];
    if (counts.missed_checkout) parts.push(L(lang, `${counts.missed_checkout} din check-out nahi hua`, `${counts.missed_checkout} day${counts.missed_checkout === 1 ? "" : "s"} without check-out`, `${counts.missed_checkout} दिन चेक-आउट नहीं हुआ`));
    if (counts.missed_checkin) parts.push(L(lang, `${counts.missed_checkin} din check-in nahi hua`, `${counts.missed_checkin} day${counts.missed_checkin === 1 ? "" : "s"} without check-in`, `${counts.missed_checkin} दिन चेक-इन नहीं हुआ`));
    if (counts.no_punch) parts.push(L(lang, `${counts.no_punch} din koi punch nahi`, `${counts.no_punch} working day${counts.no_punch === 1 ? "" : "s"} with no punch`, `${counts.no_punch} दिन कोई पंच नहीं`));
    const text = L(
      lang,
      `${name} me ${items.length} din punch missing hai: ${parts.join(", ")}. Detail neeche hai. Sahi karwane ka tareeka jaanna ho to likhiye: "attendance sahi kaise karwau".`,
      `${items.length} day${items.length === 1 ? "" : "s"} with a missing punch in ${name}: ${parts.join(", ")}. Details are below. To learn how to get it corrected, ask: "how to correct my attendance".`,
      `${name} में ${items.length} दिन पंच मिसिंग है: ${parts.join(", ")}। विवरण नीचे है। सही करवाने का तरीका जानने के लिए लिखिए: "attendance सही कैसे करवाऊँ"।`,
    );
    const shown = items.slice(0, MAX_ROWS);
    const columns = [L(lang, "Date", "Date", "तारीख"), L(lang, "Issue", "Issue", "समस्या"), L(lang, "Check-in", "Check-in", "चेक-इन"), L(lang, "Check-out", "Check-out", "चेक-आउट")];
    const rows = shown.map((i) => [dayLabel(i.key), issueLabel(i.issue, lang), i.checkIn ? fmtTime(i.checkIn) : "-", i.checkOut ? fmtTime(i.checkOut) : "-"]);
    const footnote = items.length > MAX_ROWS ? L(lang, `Sirf pehle ${MAX_ROWS} din dikha rahe hain.`, `Showing the first ${MAX_ROWS} days only.`, `सिर्फ़ पहले ${MAX_ROWS} दिन दिखा रहे हैं।`) : undefined;
    return { text, card: { type: "table", data: { title: L(lang, `Missing punches: ${name}`, `Missing punches: ${name}`, `मिसिंग पंच: ${name}`), columns, rows, footnote } } };
  },
};
