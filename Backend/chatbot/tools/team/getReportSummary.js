const { z, nowFrom, dateKey, leaveRepoFrom, TEAM_ROLES, repoFrom, emptyTeamText, scopeNote, L } = require("./common");
const { accessFrom } = require("../access");
const { extractRange } = require("../attendance/extractDates");
const { checkRange, resolveRange } = require("../attendance/range");
const { minutesText } = require("../attendance/text");
const { formatKey } = require("../../core/dateParser");

const REPORTS = ["headcount", "late", "absent"];
const TOP = 10;
const PERMISSION = { headcount: "reports.can_view_hr_reports", late: "reports.can_view_attendance_reports", absent: "reports.can_view_attendance_reports" };

const pickReport = (text) => {
  const s = String(text || "");
  if (/\b(late|lateness|latecomers?|late-?comers?|der\s*se)\b|देर\s*से|लेट/i.test(s)) return "late";
  if (/\b(absent|absentees?|absence|gair\s*hazir|anupasthit)\b|अनुपस्थित|गैर\s*हाज़िर/i.test(s)) return "absent";
  if (/\b(head\s*count|headcount|strength|total\s*(?:employees?|people|staff)|kitne\s*(?:log|employees?|karmchari))\b|कर्मचारियों\s*की\s*संख्या|कितने\s*लोग/i.test(s)) return "headcount";
  return "";
};

const dayLabelKey = (key) => formatKey(key, { withDay: false });

module.exports = {
  name: "get_report_summary",
  description: "Gives a summary-only report for the manager's team or the admin's scope: headcount (by department), late-comers in a period, or absentees for a day or a month. Needs reports permission for managers.",
  roles: TEAM_ROLES,
  params: z.object({ report: z.enum(REPORTS).optional(), startDate: dateKey.optional(), endDate: dateKey.optional(), dateInvalid: z.boolean().optional() }).strict(),
  required: ["report"],
  askFor: { report: { hinglish: "Kaunsi report chahiye? Headcount, late-comers ya absentees?", english: "Which report do you need? Headcount, late-comers or absentees?", hindi: "कौन सी रिपोर्ट चाहिए? हेडकाउंट, लेट-कमर्स या अनुपस्थित?" } },
  risk: "read",
  confirm: false,
  extract: (text, ctx, hint) => {
    const out = {};
    const report = pickReport(text);
    if (report) out.report = report;
    if (!(hint && hint.asking === "report")) Object.assign(out, extractRange(text, ctx));
    return out;
  },
  fromRoute: (routeParams) => {
    const report = routeParams && typeof routeParams.report === "string" ? pickReport(routeParams.report) || (REPORTS.includes(routeParams.report) ? routeParams.report : "") : "";
    return report ? { report } : {};
  },
  validate: async (ctx, p, deps) => {
    if (ctx.role !== "admin") {
      const access = accessFrom(deps);
      const [general, specific] = await Promise.all([access.permission(ctx, "reports.can_view_reports", { legacyDefault: false }), access.permission(ctx, PERMISSION[p.report], { legacyDefault: false })]);
      if (!general || !specific) {
        return { ok: false, code: "ROLE_NOT_ALLOWED", message: { hinglish: "Is report ka access aapko abhi nahi mila hai. Apne admin se Reports permission maangiye.", english: "You don't have access to this report yet. Please ask your admin for the Reports permission.", hindi: "इस रिपोर्ट का एक्सेस आपको अभी नहीं मिला है। अपने एडमिन से Reports परमिशन माँगिए।" } };
      }
    }
    if (p.report === "headcount") return { ok: true };
    const range = checkRange(p, ctx, { maxDays: 31 });
    if (!range.ok) return range;
    if (p.report === "absent") {
      const { from, to } = resolveRange(p, ctx, { defaultFrom: "today" });
      if (from !== to && from.slice(0, 7) !== to.slice(0, 7)) {
        return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: "Absent report ek din ya ek poore mahine ki hoti hai. Ek din ya 'is mahine' / 'pichle mahine' batayiye.", english: "The absent report covers one day or one whole month. Please give a single day or 'this month' / 'last month'.", hindi: "अनुपस्थित रिपोर्ट एक दिन या एक पूरे महीने की होती है। एक दिन या 'इस महीने' / 'पिछले महीने' बताइए।" } };
      }
    }
    return { ok: true };
  },
  execute: async (ctx, p, deps) => {
    const repo = repoFrom(deps);
    const { people, truncated } = await repo.getPeople(ctx);
    if (!people.length) return { ok: true, data: { empty: true } };
    const byId = new Map(people.map((x) => [x.id, x]));

    if (p.report === "headcount") {
      const byDept = new Map();
      const byRole = { employee: 0, manager: 0, admin: 0 };
      people.forEach((x) => {
        byRole[x.roleKey] += 1;
        const dept = x.department || "-";
        byDept.set(dept, (byDept.get(dept) || 0) + 1);
      });
      const departments = [...byDept.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP);
      return { ok: true, data: { report: "headcount", total: people.length, byRole, departments, otherDepartments: Math.max(0, byDept.size - TOP), truncated } };
    }

    if (p.report === "late") {
      const { from, to } = resolveRange(p, ctx, { defaultFrom: "month" });
      const rows = await repo.lateRows(ctx, people, from, to);
      const per = new Map();
      rows.forEach((r) => {
        const cur = per.get(String(r.employee)) || { days: 0, minutes: 0 };
        cur.days += 1;
        cur.minutes += r.lateMinutes || 0;
        per.set(String(r.employee), cur);
      });
      const list = [...per.entries()].filter(([id]) => byId.has(id)).map(([id, v]) => ({ name: byId.get(id).name, ...v })).sort((a, b) => b.days - a.days || b.minutes - a.minutes || a.name.localeCompare(b.name));
      return { ok: true, data: { report: "late", from, to, total: people.length, lateMarks: list.reduce((s, x) => s + x.days, 0), people: list.length, top: list.slice(0, TOP), more: Math.max(0, list.length - TOP), truncated } };
    }

    const { today, from, to } = resolveRange(p, ctx, { defaultFrom: "today" });
    if (from === to) {
      const [{ rows, leaves }, dayTypes] = await Promise.all([repo.dayRecords(ctx, people, from), leaveRepoFrom(deps).getDayTypes(ctx, from, from)]);
      const dayType = dayTypes[from] || { type: "working", name: null };
      if (dayType.type === "holiday" || dayType.type === "week_off") return { ok: true, data: { report: "absent", mode: "day", key: from, nonWorking: dayType, absent: [], total: people.length, truncated } };
      const absent = people
        .filter((x) => {
          const rec = rows.get(x.id);
          const lv = leaves.get(x.id) || null;
          const checkedIn = !!(rec && rec.checkIn);
          const onLeave = !!lv && (!lv.isHalfDay || !checkedIn);
          return !checkedIn && !onLeave;
        })
        .map((x) => x.name);
      return { ok: true, data: { report: "absent", mode: "day", key: from, isToday: from === today, absent: absent.slice(0, TOP), count: absent.length, more: Math.max(0, absent.length - TOP), total: people.length, truncated } };
    }
    const month = Number(from.slice(5, 7));
    const year = Number(from.slice(0, 4));
    const sums = await repo.absentSummaries(ctx, people, month, year);
    const list = sums.filter((s) => byId.has(String(s.employee)) && s.absentDays > 0).map((s) => ({ name: byId.get(String(s.employee)).name, days: s.absentDays })).sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
    return { ok: true, data: { report: "absent", mode: "month", monthKey: from.slice(0, 7), total: people.length, count: list.length, totalDays: list.reduce((s, x) => s + x.days, 0), top: list.slice(0, TOP), more: Math.max(0, list.length - TOP), truncated } };
  },
  format: (result, lang, ctx) => {
    const d = result.data;
    if (d.empty) return { text: emptyTeamText(ctx, lang) };
    const note = scopeNote(ctx, d.truncated, lang);

    if (d.report === "headcount") {
      const text = L(lang, `Aapke scope me ${d.total} active log hain: ${d.byRole.employee} employees, ${d.byRole.manager} managers, ${d.byRole.admin} admins.`, `There are ${d.total} active people in your scope: ${d.byRole.employee} employees, ${d.byRole.manager} managers, ${d.byRole.admin} admins.`, `आपके दायरे में ${d.total} सक्रिय लोग हैं: ${d.byRole.employee} कर्मचारी, ${d.byRole.manager} मैनेजर, ${d.byRole.admin} एडमिन।`);
      const rows = d.departments.map(([dept, n]) => [dept, String(n)]);
      const footnote = `${d.otherDepartments ? `${L(lang, `Aur ${d.otherDepartments} departments.`, `${d.otherDepartments} more departments.`, `और ${d.otherDepartments} विभाग।`)} ` : ""}${note}`;
      return { text, card: { type: "table", data: { title: L(lang, "Headcount by department", "Headcount by department", "विभाग के अनुसार हेडकाउंट"), columns: [L(lang, "Department", "Department", "विभाग"), L(lang, "People", "People", "लोग")], rows, footnote } } };
    }

    if (d.report === "late") {
      const period = d.from === d.to ? dayLabelKey(d.from) : `${dayLabelKey(d.from)} - ${dayLabelKey(d.to)}`;
      if (!d.people) return { text: L(lang, `${period} me aapki team me koi late nahi aaya.`, `Nobody in your team came late during ${period}.`, `${period} में आपकी टीम में कोई देर से नहीं आया।`) };
      const text = L(lang, `${period} me ${d.total} logon me se ${d.people} log late aaye (kul ${d.lateMarks} late entries).`, `During ${period}, ${d.people} of ${d.total} people came late (${d.lateMarks} late entries in total).`, `${period} में ${d.total} लोगों में से ${d.people} देर से आए (कुल ${d.lateMarks} लेट एंट्री)।`);
      const rows = d.top.map((x) => [x.name, String(x.days), minutesText(x.minutes, lang)]);
      const footnote = `${d.more ? `${L(lang, `Aur ${d.more} log hain.`, `${d.more} more.`, `और ${d.more} लोग हैं।`)} ` : ""}${note}`;
      return { text, card: { type: "table", data: { title: L(lang, "Late-comers", "Late-comers", "देर से आने वाले"), columns: [L(lang, "Name", "Name", "नाम"), L(lang, "Late days", "Late days", "लेट दिन"), L(lang, "Total late", "Total late", "कुल देरी")], rows, footnote } } };
    }

    if (d.mode === "day") {
      const dateText = dayLabelKey(d.key);
      if (d.nonWorking) {
        const why = d.nonWorking.type === "holiday" ? `${L(lang, "holiday", "a holiday", "अवकाश")}${d.nonWorking.name ? `: ${d.nonWorking.name}` : ""}` : L(lang, "week off", "a week off", "साप्ताहिक अवकाश");
        return { text: L(lang, `${dateText} ko ${why} tha, isliye absent report nahi banti.`, `${dateText} is ${why}, so there is no absent report.`, `${dateText} को ${why} है, इसलिए अनुपस्थित रिपोर्ट नहीं बनती।`) };
      }
      if (!d.count) return { text: L(lang, `${dateText} ko aapki team me koi absent nahi hai (leave par wale alag gine jaate hain).`, `Nobody in your team is absent on ${dateText} (people on leave are counted separately).`, `${dateText} को आपकी टीम में कोई अनुपस्थित नहीं है (छुट्टी वाले अलग गिने जाते हैं)।`) };
      const text = d.isToday
        ? L(lang, `Aaj ${d.total} logon me se ${d.count} ka abhi tak check-in nahi hua (leave par wale nahi gine).`, `Today ${d.count} of ${d.total} people haven't checked in yet (people on leave aren't counted).`, `आज ${d.total} लोगों में से ${d.count} का अभी तक चेक-इन नहीं हुआ (छुट्टी वाले नहीं गिने)।`)
        : L(lang, `${dateText} ko ${d.total} logon me se ${d.count} absent the (leave par wale nahi gine).`, `On ${dateText}, ${d.count} of ${d.total} people were absent (people on leave aren't counted).`, `${dateText} को ${d.total} लोगों में से ${d.count} अनुपस्थित थे (छुट्टी वाले नहीं गिने)।`);
      const rows = d.absent.map((n) => [n]);
      const footnote = `${d.more ? `${L(lang, `Aur ${d.more} log hain.`, `${d.more} more.`, `और ${d.more} लोग हैं।`)} ` : ""}${note}`;
      return { text, card: { type: "table", data: { title: L(lang, "Absentees", "Absentees", "अनुपस्थित"), columns: [L(lang, "Name", "Name", "नाम")], rows, footnote } } };
    }

    if (!d.count) return { text: L(lang, `${d.monthKey} me aapki team me kisi ka absent din nahi hai.`, `Nobody in your team has absent days in ${d.monthKey}.`, `${d.monthKey} में आपकी टीम में किसी का अनुपस्थित दिन नहीं है।`) };
    const text = L(lang, `${d.monthKey} me ${d.total} logon me se ${d.count} log absent rahe (kul ${d.totalDays} din).`, `In ${d.monthKey}, ${d.count} of ${d.total} people had absent days (${d.totalDays} days in total).`, `${d.monthKey} में ${d.total} लोगों में से ${d.count} अनुपस्थित रहे (कुल ${d.totalDays} दिन)।`);
    const rows = d.top.map((x) => [x.name, String(x.days)]);
    const footnote = `${d.more ? `${L(lang, `Aur ${d.more} log hain.`, `${d.more} more.`, `और ${d.more} लोग हैं।`)} ` : ""}${note}`;
    return { text, card: { type: "table", data: { title: L(lang, "Absent days this month", "Absent days this month", "इस महीने अनुपस्थित दिन"), columns: [L(lang, "Name", "Name", "नाम"), L(lang, "Absent days", "Absent days", "अनुपस्थित दिन")], rows, footnote } } };
  },
};
