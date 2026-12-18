const { z, nowFrom, leaveRepoFrom, TEAM_ROLES, repoFrom, emptyTeamText, scopeNote, L } = require("./common");
const { istTodayKey, formatKey, dayNameOf } = require("../../core/dateParser");
const { fmtTime } = require("../attendance/text");
const { typeLabel } = require("../leave/text");

const LABELS = {
  not_in: { hinglish: "Check-in nahi", english: "Not checked in", hindi: "चेक-इन नहीं" },
  leave: { hinglish: "Leave par", english: "On leave", hindi: "छुट्टी पर" },
  late: { hinglish: "Late aaye", english: "Came late", hindi: "देर से आए" },
};
const label = (key, lang) => LABELS[key][lang] || LABELS[key].hinglish;
const MAX_ROWS = 20;

module.exports = {
  name: "get_team_attendance_today",
  description: "Shows today's attendance summary of the manager's team or the admin's scope: how many checked in, came late, are on leave or haven't checked in, with names of those who need attention.",
  roles: TEAM_ROLES,
  params: z.object({}).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  validate: async () => ({ ok: true }),
  execute: async (ctx, p, deps) => {
    const repo = repoFrom(deps);
    const today = istTodayKey(nowFrom(ctx));
    const { people, truncated } = await repo.getPeople(ctx);
    if (!people.length) return { ok: true, data: { empty: true } };
    const [{ rows, leaves }, dayTypes] = await Promise.all([repo.dayRecords(ctx, people, today), leaveRepoFrom(deps).getDayTypes(ctx, today, today)]);
    const dayType = dayTypes[today] || { type: "working", name: null };
    const nonWorking = dayType.type === "holiday" || dayType.type === "week_off";

    const counts = { total: people.length, checkedIn: 0, late: 0, onLeave: 0, notIn: 0 };
    const attention = [];
    people.forEach((person) => {
      const rec = rows.get(person.id);
      const lv = leaves.get(person.id) || null;
      const checkedIn = !!(rec && rec.checkIn);
      const onLeave = !!lv && (!lv.isHalfDay || !checkedIn);
      if (onLeave) {
        counts.onLeave += 1;
        attention.push({ order: 1, name: person.name, status: "leave", detail: typeLabel(lv.leaveType, "english"), leaveType: lv.leaveType });
      } else if (checkedIn) {
        counts.checkedIn += 1;
        if (rec.isLate) {
          counts.late += 1;
          attention.push({ order: 2, name: person.name, status: "late", checkIn: rec.checkIn, lateMinutes: rec.lateMinutes || 0 });
        }
      } else if (!nonWorking) {
        counts.notIn += 1;
        attention.push({ order: 0, name: person.name, status: "not_in" });
      }
    });
    attention.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    return { ok: true, data: { key: today, counts, dayType, nonWorking, attention: attention.slice(0, MAX_ROWS), more: Math.max(0, attention.length - MAX_ROWS), truncated } };
  },
  format: (result, lang, ctx) => {
    const d = result.data;
    if (d.empty) return { text: emptyTeamText(ctx, lang) };
    const c = d.counts;
    const dateText = `${formatKey(d.key, { withDay: false })} (${dayNameOf(d.key)})`;
    let text;
    if (d.nonWorking) {
      const why = d.dayType.type === "holiday" ? `${L(lang, "holiday", "a holiday", "अवकाश")}${d.dayType.name ? `: ${d.dayType.name}` : ""}` : L(lang, "week off", "a week off", "साप्ताहिक अवकाश");
      text = L(lang, `Aaj ${dateText} ${why} hai. ${c.total} logon me se ${c.checkedIn} ne check-in kiya, ${c.onLeave} leave par hain.`, `Today ${dateText} is ${why}. Out of ${c.total} people, ${c.checkedIn} checked in and ${c.onLeave} are on leave.`, `आज ${dateText} ${why} है। ${c.total} लोगों में से ${c.checkedIn} ने चेक-इन किया और ${c.onLeave} छुट्टी पर हैं।`);
    } else {
      text = L(
        lang,
        `Aaj (${dateText}) ${c.total} logon me se ${c.checkedIn} ne check-in kiya (${c.late} late), ${c.onLeave} leave par hain aur ${c.notIn} ka abhi check-in nahi hua.`,
        `Today (${dateText}) out of ${c.total} people, ${c.checkedIn} checked in (${c.late} late), ${c.onLeave} are on leave and ${c.notIn} haven't checked in yet.`,
        `आज (${dateText}) ${c.total} लोगों में से ${c.checkedIn} ने चेक-इन किया (${c.late} देर से), ${c.onLeave} छुट्टी पर हैं और ${c.notIn} का अभी चेक-इन नहीं हुआ।`,
      );
    }
    if (!d.attention.length) return { text };
    const columns = [L(lang, "Name", "Name", "नाम"), L(lang, "Status", "Status", "स्थिति"), L(lang, "Details", "Details", "जानकारी")];
    const rows = d.attention.map((r) => [r.name, label(r.status, lang), r.status === "leave" ? typeLabel(r.leaveType, lang) : r.status === "late" ? `${fmtTime(r.checkIn)}${r.lateMinutes ? ` (+${r.lateMinutes} min)` : ""}` : "-"]);
    const note = scopeNote(ctx, d.truncated, lang);
    const footnote = d.more ? `${L(lang, `Aur ${d.more} log hain.`, `${d.more} more.`, `और ${d.more} लोग हैं।`)} ${note}` : note;
    return { text, card: { type: "table", data: { title: L(lang, "Team attendance today", "Team attendance today", "आज की टीम अटेंडेंस"), columns, rows, footnote } } };
  },
};
