const { z, nowFrom, dateKey, TEAM_ROLES, repoFrom, emptyTeamText, scopeNote, L } = require("./common");
const { extractRange } = require("../attendance/extractDates");
const { istTodayKey, addDays, diffDays } = require("../../core/dateParser");
const { typeLabel, rangeText, daysText } = require("../leave/text");

const MAX_DAYS = 62;
const MAX_ROWS = 25;

module.exports = {
  name: "get_team_leave_calendar",
  description: "Shows who in the manager's team or the admin's scope is on approved or pending leave in a date range (default: the next 14 days).",
  roles: TEAM_ROLES,
  params: z.object({ startDate: dateKey.optional(), endDate: dateKey.optional(), dateInvalid: z.boolean().optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text, ctx) => extractRange(text, ctx),
  validate: async (ctx, p) => {
    if (p.dateInvalid) return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: "Ye date sahi nahi lag rahi. Dobara likhiye, jaise '15 Dec' ya 'agle hafte'.", english: "That date doesn't look valid. Please try again, e.g. '15 Dec' or 'next week'.", hindi: "यह तारीख सही नहीं लग रही। दोबारा लिखिए, जैसे '15 Dec' या 'अगले हफ़्ते'।" } };
    if (p.startDate && p.endDate && p.endDate < p.startDate) return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: "End date start date se pehle nahi ho sakti.", english: "The end date can't be before the start date.", hindi: "अंतिम तारीख शुरू की तारीख से पहले नहीं हो सकती।" } };
    if (p.startDate && p.endDate && diffDays(p.startDate, p.endDate) + 1 > MAX_DAYS) return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: "Ek baar me maximum 2 mahine (62 din) ka calendar dikha sakta hoon.", english: "I can show at most 2 months (62 days) at a time.", hindi: "एक बार में अधिकतम 2 महीने (62 दिन) का कैलेंडर दिखा सकता हूँ।" } };
    return { ok: true };
  },
  execute: async (ctx, p, deps) => {
    const today = istTodayKey(nowFrom(ctx));
    const from = p.startDate || today;
    const to = p.endDate || (p.startDate ? p.startDate : addDays(today, 13));
    const repo = repoFrom(deps);
    const { people, truncated } = await repo.getPeople(ctx);
    if (!people.length) return { ok: true, data: { empty: true } };
    const byId = new Map(people.map((x) => [x.id, x]));
    const leaves = await repo.listLeaves(ctx, people, from, to, MAX_ROWS + 1);
    const rows = leaves.filter((l) => byId.has(l.personId)).map((l) => ({ name: byId.get(l.personId).name, leaveType: l.leaveType, startKey: l.startKey, endKey: l.endKey, days: l.days, pending: /^(pending|forwarded)/.test(String(l.status)) }));
    return { ok: true, data: { from, to, rows: rows.slice(0, MAX_ROWS), more: rows.length > MAX_ROWS, truncated } };
  },
  format: (result, lang, ctx) => {
    const d = result.data;
    if (d.empty) return { text: emptyTeamText(ctx, lang) };
    const period = d.from === d.to ? rangeText(d.from, d.to) : `${rangeText(d.from, d.to)}`;
    if (!d.rows.length) return { text: L(lang, `${period} me aapki team me kisi ki leave nahi hai.`, `Nobody in your team is on leave during ${period}.`, `${period} में आपकी टीम में किसी की छुट्टी नहीं है।`) };
    const pendingCount = d.rows.filter((r) => r.pending).length;
    const text = L(lang, `${period} me ${d.rows.length}${d.more ? "+" : ""} leave entries hain${pendingCount ? ` (${pendingCount} pending approval)` : ""}.`, `There ${d.rows.length === 1 ? "is" : "are"} ${d.rows.length}${d.more ? "+" : ""} leave ${d.rows.length === 1 ? "entry" : "entries"} during ${period}${pendingCount ? ` (${pendingCount} pending approval)` : ""}.`, `${period} में ${d.rows.length}${d.more ? "+" : ""} छुट्टी एंट्री हैं${pendingCount ? ` (${pendingCount} अप्रूवल लंबित)` : ""}।`);
    const columns = [L(lang, "Name", "Name", "नाम"), L(lang, "Type", "Type", "प्रकार"), L(lang, "Dates", "Dates", "तारीख"), L(lang, "Days", "Days", "दिन"), L(lang, "Status", "Status", "स्थिति")];
    const rows = d.rows.map((r) => [r.name, typeLabel(r.leaveType, lang), rangeText(r.startKey, r.endKey), daysText(r.days, lang), r.pending ? L(lang, "Pending", "Pending", "लंबित") : L(lang, "Approved", "Approved", "मंज़ूर")]);
    return { text, card: { type: "table", data: { title: L(lang, "Team leave calendar", "Team leave calendar", "टीम लीव कैलेंडर"), columns, rows, footnote: scopeNote(ctx, d.truncated, lang) } } };
  },
};
