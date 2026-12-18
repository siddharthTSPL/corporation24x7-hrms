const { z, PERSONAL_ROLES, nowFrom, repoFrom, leaveRepoFrom } = require("./common");
const { istTodayKey, formatKey, dayNameOf } = require("../../core/dateParser");
const { typeLabel } = require("../leave/text");
const { fmtTime, hhmmTo12h, minutesText, statusLabel, workedMinutes, sessionMinutes, lateText } = require("./text");
const { L } = require("../i18n");

const kv = (label, value) => ({ label, value });

module.exports = {
  name: "get_today_attendance",
  description: "Shows the user's own attendance for today: check-in, check-out, worked time, late status, or why there is no attendance (holiday, week off, leave).",
  roles: PERSONAL_ROLES,
  params: z.object({}).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  validate: async () => ({ ok: true }),
  execute: async (ctx, p, deps) => {
    const repo = repoFrom(deps);
    const leaveRepo = leaveRepoFrom(deps);
    const now = nowFrom(ctx);
    const today = istTodayKey(now);
    const [record, dayTypes, leaves, shift] = await Promise.all([
      repo.getRecord(ctx, today),
      leaveRepo.getDayTypes(ctx, today, today),
      leaveRepo.listLeaves(ctx, { fromKey: today, toKey: today, bucket: "approved", limit: 3 }),
      repo.getShift(ctx),
    ]);
    return {
      ok: true,
      data: { key: today, nowIso: now.toISOString(), record: record && record.checkIn ? record : null, dayType: dayTypes[today] || { type: "working", name: null }, leave: leaves[0] || null, shift },
    };
  },
  format: (result, lang) => {
    const { key, nowIso, record, dayType, leave, shift } = result.data;
    const now = new Date(nowIso);
    const dateText = `${formatKey(key, { withDay: false })} (${dayNameOf(key)})`;
    const title = L(lang, `Aaj ki attendance: ${dateText}`, `Today's attendance: ${dateText}`, `आज की अटेंडेंस: ${dateText}`);
    const shiftText = `${shift.name}, ${hhmmTo12h(shift.startTime)} - ${hhmmTo12h(shift.endTime)}`;
    const shiftLabel = L(lang, "Shift", "Shift", "शिफ्ट");

    if (record) {
      const late = lateText(record, lang);
      const penalty = record.latePenalty
        ? L(lang, " Is mahine ki late limit cross hone se aaj half day count hoga.", " Because the monthly late limit is crossed, today will count as a half day.", " इस महीने की लेट लिमिट पार होने से आज आधा दिन गिना जाएगा।")
        : "";
      const items = [kv(L(lang, "Check-in", "Check-in", "चेक-इन"), `${fmtTime(record.checkIn)}${late ? ` (${late})` : ""}`)];
      let text;
      if (record.checkOut) {
        const worked = workedMinutes(record, now);
        const status = record.status === "present" || record.status === "half_day" || record.status === "absent" ? record.status : "present";
        items.push(kv(L(lang, "Check-out", "Check-out", "चेक-आउट"), fmtTime(record.checkOut)));
        items.push(kv(L(lang, "Active time", "Active time", "सक्रिय समय"), minutesText(worked, lang)));
        items.push(kv(L(lang, "Status", "Status", "स्थिति"), statusLabel(status, lang)));
        if (record.overtimeMinutes > 0) items.push(kv(L(lang, "Overtime", "Overtime", "ओवरटाइम"), minutesText(record.overtimeMinutes, lang)));
        text = L(
          lang,
          `Aaj aapne ${fmtTime(record.checkIn)} par check-in${late ? ` (${late})` : ""} aur ${fmtTime(record.checkOut)} par check-out kiya. Active time: ${minutesText(worked, lang)}. Status: ${statusLabel(status, lang)}.${penalty}`,
          `Today you checked in at ${fmtTime(record.checkIn)}${late ? ` (${late})` : ""} and checked out at ${fmtTime(record.checkOut)}. Active time: ${minutesText(worked, lang)}. Status: ${statusLabel(status, lang)}.${penalty}`,
          `आज आपने ${fmtTime(record.checkIn)} पर चेक-इन${late ? ` (${late})` : ""} और ${fmtTime(record.checkOut)} पर चेक-आउट किया। सक्रिय समय: ${minutesText(worked, lang)}। स्थिति: ${statusLabel(status, lang)}।${penalty}`,
        );
      } else {
        const since = sessionMinutes(record, now);
        items.push(kv(L(lang, "Check-out", "Check-out", "चेक-आउट"), L(lang, "Baaki hai", "Pending", "बाकी है")));
        items.push(kv(L(lang, "Office me", "Time since check-in", "चेक-इन के बाद"), minutesText(since, lang)));
        items.push(kv(L(lang, "Status", "Status", "स्थिति"), statusLabel("working", lang)));
        text = L(
          lang,
          `Aap ${fmtTime(record.checkIn)} par check-in${late ? ` (${late})` : ""} ho chuke hain, ab tak ${minutesText(since, lang)} ho gaye. Check-out abhi baaki hai.${penalty}`,
          `You checked in at ${fmtTime(record.checkIn)}${late ? ` (${late})` : ""}, ${minutesText(since, lang)} so far. Check-out is still pending.${penalty}`,
          `आप ${fmtTime(record.checkIn)} पर चेक-इन${late ? ` (${late})` : ""} हो चुके हैं, अब तक ${minutesText(since, lang)} हो गए। चेक-आउट अभी बाकी है।${penalty}`,
        );
      }
      items.push(kv(shiftLabel, shiftText));
      return { text, card: { type: "keyvalue", data: { title, items } } };
    }

    let reasonText;
    let statusKey = "not_checked_in";
    if (dayType.type === "holiday") {
      statusKey = "holiday";
      reasonText = L(lang, `Aaj holiday hai${dayType.name ? `: ${dayType.name}` : ""}, isliye check-in ki zarurat nahi.`, `Today is a holiday${dayType.name ? `: ${dayType.name}` : ""}, so no check-in is needed.`, `आज अवकाश है${dayType.name ? `: ${dayType.name}` : ""}, इसलिए चेक-इन की ज़रूरत नहीं।`);
    } else if (dayType.type === "week_off") {
      statusKey = "week_off";
      reasonText = L(lang, "Aaj aapka week off hai, isliye check-in ki zarurat nahi.", "Today is your week off, so no check-in is needed.", "आज आपका साप्ताहिक अवकाश है, इसलिए चेक-इन की ज़रूरत नहीं।");
    } else if (leave) {
      statusKey = "leave";
      reasonText = L(lang, `Aaj aap approved leave par hain (${typeLabel(leave.leaveType, lang)}).`, `You are on approved leave today (${typeLabel(leave.leaveType, lang)}).`, `आज आप स्वीकृत छुट्टी पर हैं (${typeLabel(leave.leaveType, lang)})।`);
    } else {
      reasonText = L(
        lang,
        `Aaj abhi tak aapka check-in nahi hua hai. Aapki shift: ${shiftText}.`,
        `You haven't checked in yet today. Your shift: ${shiftText}.`,
        `आज अभी तक आपका चेक-इन नहीं हुआ है। आपकी शिफ्ट: ${shiftText}।`,
      );
    }
    const items = [kv(L(lang, "Status", "Status", "स्थिति"), statusLabel(statusKey, lang)), kv(shiftLabel, shiftText)];
    if (dayType.type === "holiday" && dayType.name) items.splice(1, 0, kv(L(lang, "Holiday", "Holiday", "अवकाश"), dayType.name));
    if (statusKey === "leave") items.splice(1, 0, kv(L(lang, "Leave type", "Leave type", "छुट्टी का प्रकार"), typeLabel(leave.leaveType, lang)));
    return { text: reasonText, card: { type: "keyvalue", data: { title, items } } };
  },
};
