const { z, PERSONAL_ROLES, dateKey, repoFrom } = require("./common");
const { extractRange } = require("./extractDates");
const { checkRange, resolveRange } = require("./range");
const { formatKey, dayNameOf, monthName, parseKey } = require("../../core/dateParser");
const { typeLabel } = require("../leave/text");
const { fmtTime, minutesText, statusLabel, dayLabel, workedMinutes, lateText } = require("./text");
const { L } = require("../i18n");

const kv = (label, value) => ({ label, value });
const SHOWN_DAYS = 6;

const countRows = (rows) => {
  const c = { present: 0, half_day: 0, absent: 0, leave: 0, week_off: 0, holiday: 0, late: 0, latePenalty: 0, activeMinutes: 0, overtimeMinutes: 0, absentKeys: [], halfKeys: [], lateKeys: [] };
  rows.forEach((r) => {
    if (r.status in c && typeof c[r.status] === "number") c[r.status] += 1;
    if (r.status === "absent") c.absentKeys.push(r.key);
    if (r.status === "half_day") c.halfKeys.push(r.key);
    if (r.isLate) {
      c.late += 1;
      c.lateKeys.push(r.key);
    }
    if (r.latePenalty) c.latePenalty += 1;
    c.activeMinutes += workedMinutes(r, null);
    c.overtimeMinutes += r.overtimeMinutes || 0;
  });
  return c;
};

const periodName = (from, to) => {
  const f = parseKey(from);
  const t = parseKey(to);
  if (f.d === 1 && t.y === f.y && t.m === f.m) return `${monthName(f.m)} ${f.y}`;
  return from === to ? formatKey(from, { withDay: false }) : `${formatKey(from, { withDay: false })} - ${formatKey(to, { withDay: false })}`;
};

const datesList = (keys) => {
  const shown = keys.slice(0, SHOWN_DAYS).map((k) => formatKey(k, { withDay: false }));
  const extra = keys.length > SHOWN_DAYS ? ` +${keys.length - SHOWN_DAYS}` : "";
  return `${shown.join(", ")}${extra}`;
};

const singleDay = (row, key, lang) => {
  const title = L(lang, `Attendance: ${dayLabel(key)}`, `Attendance: ${dayLabel(key)}`, `अटेंडेंस: ${dayLabel(key)}`);
  const dateText = `${formatKey(key, { withDay: false })} (${dayNameOf(key)})`;
  if (!row) {
    return { text: L(lang, `${dateText} ka koi attendance record nahi mila.`, `I couldn't find an attendance record for ${dateText}.`, `${dateText} का कोई अटेंडेंस रिकॉर्ड नहीं मिला।`), card: null };
  }
  const items = [kv(L(lang, "Status", "Status", "स्थिति"), statusLabel(row.status, lang))];
  let text;
  if (row.status === "holiday") {
    text = L(lang, `${dateText} ko holiday tha${row.holidayName ? `: ${row.holidayName}` : ""}.`, `${dateText} was a holiday${row.holidayName ? `: ${row.holidayName}` : ""}.`, `${dateText} को अवकाश था${row.holidayName ? `: ${row.holidayName}` : ""}।`);
    if (row.holidayName) items.push(kv(L(lang, "Holiday", "Holiday", "अवकाश"), row.holidayName));
  } else if (row.status === "week_off") {
    text = L(lang, `${dateText} ko aapka week off tha.`, `${dateText} was your week off.`, `${dateText} को आपका साप्ताहिक अवकाश था।`);
  } else if (row.status === "leave") {
    const lt = row.leaveType ? typeLabel(row.leaveType, lang) : "";
    text = L(lang, `${dateText} ko aap leave par the${lt ? ` (${lt})` : ""}.`, `You were on leave on ${dateText}${lt ? ` (${lt})` : ""}.`, `${dateText} को आप छुट्टी पर थे${lt ? ` (${lt})` : ""}।`);
    if (lt) items.push(kv(L(lang, "Leave type", "Leave type", "छुट्टी का प्रकार"), lt));
  } else if (row.checkIn) {
    const late = lateText(row, lang);
    const worked = workedMinutes(row, null);
    items.push(kv(L(lang, "Check-in", "Check-in", "चेक-इन"), `${fmtTime(row.checkIn)}${late ? ` (${late})` : ""}`));
    items.push(kv(L(lang, "Check-out", "Check-out", "चेक-आउट"), row.checkOut ? fmtTime(row.checkOut) : L(lang, "Record nahi", "Not recorded", "दर्ज नहीं")));
    if (row.checkOut) items.push(kv(L(lang, "Active time", "Active time", "सक्रिय समय"), minutesText(worked, lang)));
    const leaveNote = row.leaveType ? ` (${typeLabel(row.leaveType, lang)})` : "";
    text = row.checkOut
      ? L(lang, `${dateText} ko aap ${statusLabel(row.status, lang)} the${leaveNote}: check-in ${fmtTime(row.checkIn)}${late ? ` (${late})` : ""}, check-out ${fmtTime(row.checkOut)}, active time ${minutesText(worked, lang)}.`, `On ${dateText} you were ${statusLabel(row.status, lang)}${leaveNote}: check-in ${fmtTime(row.checkIn)}${late ? ` (${late})` : ""}, check-out ${fmtTime(row.checkOut)}, active time ${minutesText(worked, lang)}.`, `${dateText} को आप ${statusLabel(row.status, lang)} थे${leaveNote}: चेक-इन ${fmtTime(row.checkIn)}${late ? ` (${late})` : ""}, चेक-आउट ${fmtTime(row.checkOut)}, सक्रिय समय ${minutesText(worked, lang)}।`)
      : L(lang, `${dateText} ko check-in ${fmtTime(row.checkIn)} par hua tha, lekin check-out record nahi hai.`, `On ${dateText} you checked in at ${fmtTime(row.checkIn)}, but no check-out was recorded.`, `${dateText} को चेक-इन ${fmtTime(row.checkIn)} पर हुआ था, लेकिन चेक-आउट दर्ज नहीं है।`);
  } else if (row.source === "timesheet") {
    text = L(lang, `${dateText} ko attendance record nahi tha, lekin approved timesheet ke hisaab se ${statusLabel(row.status, lang)} gina gaya.`, `There was no check-in on ${dateText}, but it was counted as ${statusLabel(row.status, lang)} based on your approved timesheet.`, `${dateText} को चेक-इन नहीं था, लेकिन अप्रूव्ड टाइमशीट के आधार पर ${statusLabel(row.status, lang)} गिना गया।`);
  } else {
    text = L(lang, `${dateText} ko aapka koi check-in record nahi hai, isliye ${statusLabel(row.status, lang)} dikh raha hai.`, `There is no check-in record for ${dateText}, so it shows as ${statusLabel(row.status, lang)}.`, `${dateText} को आपका कोई चेक-इन रिकॉर्ड नहीं है, इसलिए ${statusLabel(row.status, lang)} दिख रहा है।`);
  }
  return { text, card: { type: "keyvalue", data: { title, items } } };
};

module.exports = {
  name: "get_attendance_summary",
  description: "Shows the user's own attendance for a day or a period (default: this month so far): present, half day, absent, leave, week off, holiday and late counts.",
  roles: PERSONAL_ROLES,
  params: z.object({ startDate: dateKey.optional(), endDate: dateKey.optional(), dateInvalid: z.boolean().optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text, ctx) => extractRange(text, ctx),
  validate: async (ctx, p) => checkRange(p, ctx),
  execute: async (ctx, p, deps) => {
    const { today, from, to } = resolveRange(p, ctx, { defaultFrom: "month" });
    const rows = await repoFrom(deps).getHistory(ctx, from, to);
    const inRange = rows.filter((r) => r.key >= from && r.key <= to);
    return { ok: true, data: { from, to, today, rows: inRange, explicit: !!p.startDate } };
  },
  format: (result, lang) => {
    const { from, to, rows } = result.data;
    if (from === to) return singleDay(rows.find((r) => r.key === from) || null, from, lang);

    const c = countRows(rows);
    const name = periodName(from, to);
    if (!rows.length) {
      return { text: L(lang, `${name} ke liye attendance record nahi mila.`, `I couldn't find any attendance records for ${name}.`, `${name} के लिए अटेंडेंस रिकॉर्ड नहीं मिला।`) };
    }
    const range = `${formatKey(from, { withDay: false })} - ${formatKey(to, { withDay: false })}`;
    let text = L(
      lang,
      `${name} (${range}) ki attendance: Present ${c.present}, Half day ${c.half_day}, Absent ${c.absent}, Leave ${c.leave}, Late ${c.late} baar.`,
      `Your attendance for ${name} (${range}): Present ${c.present}, Half day ${c.half_day}, Absent ${c.absent}, Leave ${c.leave}, Late ${c.late} time${c.late === 1 ? "" : "s"}.`,
      `${name} (${range}) की अटेंडेंस: उपस्थित ${c.present}, आधा दिन ${c.half_day}, अनुपस्थित ${c.absent}, छुट्टी ${c.leave}, देर से ${c.late} बार।`,
    );
    if (c.absentKeys.length) text += L(lang, ` Absent dates: ${datesList(c.absentKeys)}.`, ` Absent dates: ${datesList(c.absentKeys)}.`, ` अनुपस्थित तारीखें: ${datesList(c.absentKeys)}।`);
    if (c.halfKeys.length) text += L(lang, ` Half day: ${datesList(c.halfKeys)}.`, ` Half day: ${datesList(c.halfKeys)}.`, ` आधा दिन: ${datesList(c.halfKeys)}।`);
    const items = [
      kv(statusLabel("present", lang), c.present),
      kv(statusLabel("half_day", lang), c.half_day),
      kv(statusLabel("absent", lang), c.absent),
      kv(statusLabel("leave", lang), c.leave),
      kv(statusLabel("week_off", lang), c.week_off),
      kv(statusLabel("holiday", lang), c.holiday),
      kv(L(lang, "Late check-ins", "Late check-ins", "देर से चेक-इन"), c.late),
      kv(L(lang, "Total active time", "Total active time", "कुल सक्रिय समय"), minutesText(c.activeMinutes, lang)),
    ];
    if (c.overtimeMinutes > 0) items.push(kv(L(lang, "Overtime", "Overtime", "ओवरटाइम"), minutesText(c.overtimeMinutes, lang)));
    return { text, card: { type: "keyvalue", data: { title: L(lang, `Attendance: ${name}`, `Attendance: ${name}`, `अटेंडेंस: ${name}`), items } } };
  },
};
