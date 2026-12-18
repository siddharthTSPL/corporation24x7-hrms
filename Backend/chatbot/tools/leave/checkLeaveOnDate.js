const { z, PERSONAL_ROLES, dateKey, repoFrom } = require("./common");
const { extractDates } = require("./extract");
const { typeLabel, statusLabel, bucketOf, rangeText } = require("./text");
const { dayNameOf, formatKey, diffDays, addDays } = require("../../core/dateParser");
const { L } = require("../i18n");

const MAX_RANGE_DAYS = 31;

const dayNameLocalized = (key, lang) => {
  const en = dayNameOf(key);
  if (lang === "english") return en;
  const map = {
    hinglish: { Sunday: "Ravivar", Monday: "Somvar", Tuesday: "Mangalvar", Wednesday: "Budhvar", Thursday: "Guruvar", Friday: "Shukravar", Saturday: "Shanivar" },
    hindi: { Sunday: "रविवार", Monday: "सोमवार", Tuesday: "मंगलवार", Wednesday: "बुधवार", Thursday: "गुरुवार", Friday: "शुक्रवार", Saturday: "शनिवार" },
  };
  return (map[lang] || map.hinglish)[en] || en;
};

const buildDays = (startKey, endKey, { leaves, wfh, dayTypes }) => {
  const total = diffDays(startKey, endKey) + 1;
  const out = [];
  for (let i = 0; i < total; i += 1) {
    const key = addDays(startKey, i);
    const leave = leaves.find((l) => l.startKey <= key && l.endKey >= key) || null;
    const wfhHit = wfh.find((w) => w.startKey <= key && w.endKey >= key) || null;
    const info = dayTypes[key] || { type: "working", name: null };
    out.push({ key, leave, wfh: wfhHit, dayType: info.type, holidayName: info.name });
  }
  return out;
};

const describeDay = (d, lang) => {
  const parts = [];
  if (d.leave) parts.push(`${typeLabel(d.leave.leaveType, lang)} - ${statusLabel(d.leave.status, lang)}`);
  if (d.dayType === "holiday") parts.push(L(lang, `Holiday${d.holidayName ? ` (${d.holidayName})` : ""}`, `Holiday${d.holidayName ? ` (${d.holidayName})` : ""}`, `छुट्टी${d.holidayName ? ` (${d.holidayName})` : ""}`));
  else if (d.dayType === "week_off") parts.push(L(lang, "Weekly off", "Weekly off", "साप्ताहिक अवकाश"));
  if (d.wfh) parts.push(L(lang, `WFH - ${statusLabel(d.wfh.status, lang)}`, `WFH - ${statusLabel(d.wfh.status, lang)}`, `WFH - ${statusLabel(d.wfh.status, lang)}`));
  if (!parts.length) parts.push(d.dayType === "unconfigured" ? L(lang, "Working day (week-off schedule set nahi hai)", "Working day (week-off schedule not set)", "कार्य दिवस (वीक-ऑफ शेड्यूल सेट नहीं है)") : L(lang, "Working day", "Working day", "कार्य दिवस"));
  return parts.join(" | ");
};

module.exports = {
  name: "check_leave_on_date",
  description: "Checks whether the user already has a leave, WFH, holiday or week-off on a date or date range.",
  roles: PERSONAL_ROLES,
  params: z.object({ startDate: dateKey, endDate: dateKey.optional(), dateInvalid: z.boolean().optional() }).strict(),
  required: ["startDate"],
  askFor: {
    startDate: { hinglish: "Kis date ke liye check karun? Jaise: kal, 15 Dec ya agle Monday.", english: "Which date should I check? For example: tomorrow, 15 Dec or next Monday.", hindi: "किस तारीख के लिए चेक करूँ? जैसे: कल, 15 Dec या अगला सोमवार।" },
  },
  risk: "read",
  confirm: false,
  extract: (text, ctx) => {
    const d = extractDates(text, ctx);
    if (d.dateInvalid) return { dateInvalid: true };
    if (!d.startDate) return {};
    const out = { startDate: d.startDate };
    if (d.endDate && d.endDate !== d.startDate) out.endDate = d.endDate;
    return out;
  },
  validate: async (ctx, p) => {
    if (p.dateInvalid && !p.startDate) {
      return { ok: false, code: "VALIDATION_FAILED", askAgain: true, askKey: "startDate", message: { hinglish: "Ye date valid nahi lag rahi. Sahi date batayiye, jaise 15 Dec.", english: "That doesn't look like a valid date. Please give a correct one, like 15 Dec.", hindi: "यह तारीख सही नहीं लग रही। सही तारीख बताइए, जैसे 15 Dec।" } };
    }
    const end = p.endDate || p.startDate;
    if (end < p.startDate) return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: "End date start date se pehle nahi ho sakti.", english: "The end date can't be before the start date.", hindi: "अंतिम तारीख शुरू की तारीख से पहले नहीं हो सकती।" } };
    if (diffDays(p.startDate, end) + 1 > MAX_RANGE_DAYS) {
      return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: `Ek baar me maximum ${MAX_RANGE_DAYS} din check kar sakta hoon. Chhoti range batayiye.`, english: `I can check at most ${MAX_RANGE_DAYS} days at a time. Please give a shorter range.`, hindi: `एक बार में अधिकतम ${MAX_RANGE_DAYS} दिन चेक कर सकता हूँ। छोटी रेंज बताइए।` } };
    }
    return { ok: true };
  },
  execute: async (ctx, p, deps) => {
    const repo = repoFrom(deps);
    const startKey = p.startDate;
    const endKey = p.endDate || p.startDate;
    const [leaves, wfh, dayTypes] = await Promise.all([repo.findOverlapping(ctx, startKey, endKey), repo.findWfh(ctx, startKey, endKey), repo.getDayTypes(ctx, startKey, endKey)]);
    const days = buildDays(startKey, endKey, { leaves, wfh, dayTypes });
    return { ok: true, data: { startKey, endKey, days, leaves } };
  },
  format: (result, lang) => {
    const { startKey, endKey, days } = result.data;

    if (startKey === endKey) {
      const d = days[0];
      const label = `${formatKey(d.key, { withDay: false })} (${dayNameLocalized(d.key, lang)})`;
      let text;
      if (d.leave) {
        const bucket = bucketOf(d.leave.status);
        const span = rangeText(d.leave.startKey, d.leave.endKey);
        const t = typeLabel(d.leave.leaveType, lang);
        const st = statusLabel(d.leave.status, lang);
        text = bucket === "approved"
          ? L(lang, `${label} ko aapki ${t} approved hai (${span}).`, `You have an approved ${t} on ${label} (${span}).`, `${label} को आपकी ${t} मंज़ूर है (${span})।`)
          : L(lang, `${label} ko aapki ${t} ki request hai: ${st} (${span}).`, `You have a ${t} request on ${label}: ${st} (${span}).`, `${label} को आपकी ${t} की रिक्वेस्ट है: ${st} (${span})।`);
        if (d.dayType === "holiday" || d.dayType === "week_off") {
          text += L(lang, " Dhyan rahe, is din holiday ya weekly off bhi hai.", " Note that this day is also a holiday or weekly off.", " ध्यान रहे, इस दिन छुट्टी या साप्ताहिक अवकाश भी है।");
        }
      } else if (d.dayType === "holiday") {
        text = L(lang, `${label} ko holiday hai${d.holidayName ? `: ${d.holidayName}` : ""}. Leave lagane ki zarurat nahi.`, `${label} is a holiday${d.holidayName ? `: ${d.holidayName}` : ""}. You don't need to apply for leave.`, `${label} को छुट्टी है${d.holidayName ? `: ${d.holidayName}` : ""}। छुट्टी अप्लाई करने की ज़रूरत नहीं।`);
      } else if (d.dayType === "week_off") {
        text = L(lang, `${label} aapka weekly off hai.`, `${label} is your weekly off.`, `${label} आपका साप्ताहिक अवकाश है।`);
      } else {
        text = L(lang, `${label} ko aapki koi leave nahi hai. Ye working day hai.`, `You have no leave on ${label}. It's a working day.`, `${label} को आपकी कोई छुट्टी नहीं है। यह कार्य दिवस है।`);
        if (d.dayType === "unconfigured") text += L(lang, " (Is hafte ka week-off schedule abhi set nahi hua hai.)", " (The week-off schedule for this week isn't set yet.)", " (इस हफ़्ते का वीक-ऑफ शेड्यूल अभी सेट नहीं हुआ है।)");
      }
      if (d.wfh) {
        text += L(lang, ` WFH request bhi hai (${statusLabel(d.wfh.status, lang)}).`, ` You also have a WFH request (${statusLabel(d.wfh.status, lang)}).`, ` WFH रिक्वेस्ट भी है (${statusLabel(d.wfh.status, lang)})।`);
      }
      return { text };
    }

    const leaveDays = days.filter((d) => d.leave).length;
    const holidays = days.filter((d) => d.dayType === "holiday").length;
    const weekOffs = days.filter((d) => d.dayType === "week_off").length;
    const wfhDays = days.filter((d) => d.wfh).length;
    const span = rangeText(startKey, endKey);
    let text = L(
      lang,
      `${span} ke beech: ${leaveDays} din leave, ${holidays} holiday, ${weekOffs} weekly off.`,
      `Between ${span}: ${leaveDays} leave day(s), ${holidays} holiday(s), ${weekOffs} weekly off day(s).`,
      `${span} के बीच: ${leaveDays} दिन छुट्टी, ${holidays} अवकाश, ${weekOffs} साप्ताहिक अवकाश।`,
    );
    if (wfhDays) text += L(lang, ` ${wfhDays} din WFH.`, ` ${wfhDays} WFH day(s).`, ` ${wfhDays} दिन WFH।`);
    const columns = [L(lang, "Date", "Date", "तारीख"), L(lang, "Day", "Day", "दिन"), L(lang, "Status", "Status", "स्थिति")];
    const rows = days.map((d) => [formatKey(d.key, { withDay: false }), dayNameLocalized(d.key, lang), describeDay(d, lang)]);
    return { text, card: { type: "table", data: { title: L(lang, "Day-wise status", "Day-wise status", "दिन-वार स्थिति"), columns, rows } } };
  },
};
