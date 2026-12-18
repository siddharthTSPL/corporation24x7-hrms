const { z, nowFrom, dateKey, L, RECRUIT_ROLES, repoFrom, gate, istText } = require("./common");
const { extractRange } = require("../attendance/extractDates");
const { istTodayKey, addDays, diffDays } = require("../../core/dateParser");
const { rangeText } = require("../leave/text");

const MAX_DAYS = 31;
const MAX_ROWS = 25;

module.exports = {
  name: "get_interview_schedule",
  description: "Shows upcoming pending interview rounds of candidates in the organisation (candidate, job, round, time, mode, interviewer). Default: next 7 days. No contact details or links.",
  roles: RECRUIT_ROLES,
  params: z.object({ startDate: dateKey.optional(), endDate: dateKey.optional(), dateInvalid: z.boolean().optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text, ctx) => extractRange(text, ctx),
  validate: async (ctx, p, deps) => {
    const g = await gate(ctx, deps);
    if (!g.ok) return g;
    if (p.dateInvalid) return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: "Ye date sahi nahi lag rahi. Dobara likhiye, jaise '15 Dec' ya 'agle hafte'.", english: "That date doesn't look valid. Please try again, e.g. '15 Dec' or 'next week'.", hindi: "यह तारीख सही नहीं लग रही। दोबारा लिखिए।" } };
    if (p.startDate && p.endDate && p.endDate < p.startDate) return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: "End date start date se pehle nahi ho sakti.", english: "The end date can't be before the start date.", hindi: "अंतिम तारीख शुरू की तारीख से पहले नहीं हो सकती।" } };
    if (p.startDate && p.endDate && diffDays(p.startDate, p.endDate) + 1 > MAX_DAYS) return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: "Ek baar me maximum 31 din ka schedule dikha sakta hoon.", english: "I can show at most 31 days at a time.", hindi: "एक बार में अधिकतम 31 दिन का शेड्यूल दिखा सकता हूँ।" } };
    return { ok: true };
  },
  execute: async (ctx, p, deps) => {
    const today = istTodayKey(nowFrom(ctx));
    const from = p.startDate || today;
    const to = p.endDate || (p.startDate ? p.startDate : addDays(today, 6));
    const rows = await repoFrom(deps).upcomingRounds(ctx, from, to, MAX_ROWS + 1);
    return { ok: true, data: { from, to, rows: rows.slice(0, MAX_ROWS), more: rows.length > MAX_ROWS } };
  },
  format: (result, lang) => {
    const d = result.data;
    const period = rangeText(d.from, d.to);
    if (!d.rows.length) return { text: L(lang, `${period} me koi interview scheduled nahi hai.`, `There are no interviews scheduled for ${period}.`, `${period} में कोई इंटरव्यू शेड्यूल नहीं है।`) };
    const text = L(lang, `${period} me ${d.rows.length}${d.more ? "+" : ""} interview scheduled hain.`, `${d.rows.length}${d.more ? "+" : ""} interview${d.rows.length === 1 ? " is" : "s are"} scheduled for ${period}.`, `${period} में ${d.rows.length}${d.more ? "+" : ""} इंटरव्यू शेड्यूल हैं।`);
    const columns = [L(lang, "Candidate", "Candidate", "कैंडिडेट"), L(lang, "Job", "Job", "पद"), L(lang, "Round", "Round", "राउंड"), L(lang, "When (IST)", "When (IST)", "समय (IST)"), L(lang, "Mode", "Mode", "मोड"), L(lang, "Interviewer", "Interviewer", "इंटरव्यूअर")];
    const rows = d.rows.map((r) => [r.candidate, r.job || "-", `${r.round || "-"}${r.number ? ` #${r.number}` : ""}`, istText(r.at, lang), r.mode || "-", r.interviewer || "-"]);
    return { text, card: { type: "table", data: { title: L(lang, "Interview schedule", "Interview schedule", "इंटरव्यू शेड्यूल"), columns, rows } } };
  },
};
