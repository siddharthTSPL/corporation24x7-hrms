const { z, PERSONAL_ROLES, repoFrom } = require("./common");
const { repoFrom: attendanceRepoFrom } = require("../attendance/common");
const { repoFrom: leaveRepoFrom, nowFrom } = require("../leave/common");
const { istTodayKey, addDays, formatKey, dayNameOf } = require("../../core/dateParser");
const { hhmmTo12h, minutesText } = require("../attendance/text");
const { L } = require("../i18n");

const LOOKAHEAD_DAYS = 13;
const WEEKOFF_SHOWN = 3;

const addMinutesToHHMM = (hhmm, minutes) => {
  const [h, m] = hhmm.split(":").map(Number);
  const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

module.exports = {
  name: "get_shift_timing",
  description: "Shows the user's own shift: name, start and end time, grace period, check-in window and upcoming week-offs.",
  roles: PERSONAL_ROLES,
  params: z.object({}).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  validate: async () => ({ ok: true }),
  execute: async (ctx, p, deps) => {
    const today = istTodayKey(nowFrom(ctx));
    const [shift, dayTypes] = await Promise.all([attendanceRepoFrom(deps).getShift(ctx), leaveRepoFrom(deps).getDayTypes(ctx, today, addDays(today, LOOKAHEAD_DAYS))]);
    const weekOffs = Object.keys(dayTypes)
      .filter((k) => dayTypes[k] && dayTypes[k].type === "week_off")
      .sort()
      .slice(0, WEEKOFF_SHOWN);
    return { ok: true, data: { shift, weekOffs, today } };
  },
  format: (result, lang) => {
    const { shift, weekOffs } = result.data;
    const start = hhmmTo12h(shift.startTime);
    const end = hhmmTo12h(shift.endTime);
    const overnight = shift.endTime <= shift.startTime;
    const onTimeUntil = hhmmTo12h(addMinutesToHHMM(shift.startTime, shift.graceMinutes));
    const opensAt = hhmmTo12h(addMinutesToHHMM(shift.startTime, -shift.earlyBufferMinutes));
    const weekOffText = weekOffs.length ? weekOffs.map((k) => `${formatKey(k, { withDay: false })} (${dayNameOf(k).slice(0, 3)})`).join(", ") : "";

    let text = L(
      lang,
      `Aapki shift: ${shift.name}, ${start} se ${end}${overnight ? " (agle din tak)" : ""}. ${onTimeUntil} tak check-in on time maana jaata hai, uske baad late.`,
      `Your shift: ${shift.name}, ${start} to ${end}${overnight ? " (next day)" : ""}. Check-in up to ${onTimeUntil} counts as on time; after that it's late.`,
      `आपकी शिफ्ट: ${shift.name}, ${start} से ${end}${overnight ? " (अगले दिन तक)" : ""}। ${onTimeUntil} तक चेक-इन समय पर माना जाता है, उसके बाद लेट।`,
    );
    if (weekOffText) text += L(lang, ` Aane wale week off: ${weekOffText}.`, ` Upcoming week offs: ${weekOffText}.`, ` आने वाले साप्ताहिक अवकाश: ${weekOffText}।`);

    const items = [
      { label: L(lang, "Shift", "Shift", "शिफ्ट"), value: shift.name },
      { label: L(lang, "Timing", "Timing", "समय"), value: `${start} - ${end}${overnight ? L(lang, " (agle din)", " (next day)", " (अगले दिन)") : ""}` },
      { label: L(lang, "On-time check-in till", "On-time check-in till", "समय पर चेक-इन तक"), value: onTimeUntil },
      { label: L(lang, "Check-in opens", "Check-in opens", "चेक-इन खुलता है"), value: `${opensAt} (${minutesText(shift.earlyBufferMinutes, lang)} ${L(lang, "pehle", "before", "पहले")})` },
    ];
    if (weekOffText) items.push({ label: L(lang, "Upcoming week offs", "Upcoming week offs", "आने वाले साप्ताहिक अवकाश"), value: weekOffText });
    return { text, card: { type: "keyvalue", data: { title: L(lang, "My shift", "My shift", "मेरी शिफ्ट"), items } } };
  },
};
