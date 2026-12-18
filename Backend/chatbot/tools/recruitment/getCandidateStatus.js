const { z, L, STAGES, RECRUIT_ROLES, repoFrom, gate, stageLabel, stageFromText, cleanName, istText } = require("./common");

const MAX_MATCHES = 5;
const MAX_ROWS = 20;

module.exports = {
  name: "get_candidate_status",
  description: "Shows a candidate's hiring stage and interview rounds by name, or a count of candidates per stage (optionally the people in one stage). Summary only: no contact details, resume, feedback or scores.",
  roles: RECRUIT_ROLES,
  params: z.object({ candidate: z.string().max(60).optional(), stage: z.enum(STAGES).optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  fromRoute: (routeParams) => {
    const out = {};
    const raw = routeParams && (routeParams.candidate || routeParams.name || routeParams.employee);
    const name = typeof raw === "string" ? cleanName(raw) : "";
    if (name.length >= 2) out.candidate = name;
    const stage = routeParams && typeof routeParams.stage === "string" ? routeParams.stage.toUpperCase().replace(/\s+/g, "_") : "";
    if (STAGES.includes(stage)) out.stage = stage;
    return out;
  },
  extract: (text) => {
    const stage = stageFromText(text);
    return stage ? { stage } : {};
  },
  validate: async (ctx, p, deps) => gate(ctx, deps),
  execute: async (ctx, p, deps) => {
    const repo = repoFrom(deps);
    if (p.candidate) {
      const rows = await repo.findCandidates(ctx, { name: p.candidate, stage: p.stage }, MAX_MATCHES);
      if (!rows.length) return { ok: false, code: "NOT_FOUND", message: { hinglish: `"${p.candidate}" naam ka koi candidate nahi mila.`, english: `I couldn't find a candidate named "${p.candidate}".`, hindi: `"${p.candidate}" नाम का कोई कैंडिडेट नहीं मिला।` } };
      return { ok: true, data: { mode: "people", rows } };
    }
    if (p.stage) {
      const rows = await repo.findCandidates(ctx, { stage: p.stage }, MAX_ROWS + 1);
      return { ok: true, data: { mode: "stage", stage: p.stage, rows: rows.slice(0, MAX_ROWS), more: rows.length > MAX_ROWS } };
    }
    return { ok: true, data: { mode: "counts", rows: await repo.countByStage(ctx) } };
  },
  format: (result, lang) => {
    const d = result.data;
    if (d.mode === "counts") {
      const total = d.rows.reduce((n, r) => n + r.count, 0);
      if (!total) return { text: L(lang, "Abhi koi candidate nahi hai.", "There are no candidates yet.", "अभी कोई कैंडिडेट नहीं है।") };
      const rows = d.rows.sort((a, b) => b.count - a.count).map((r) => [stageLabel(r.stage, lang), String(r.count)]);
      return { text: L(lang, `Total ${total} candidates hain. Stage ke hisaab se neeche hai.`, `There are ${total} candidates in total. Breakdown by stage below.`, `कुल ${total} कैंडिडेट हैं। स्टेज के हिसाब से नीचे है।`), card: { type: "table", data: { title: L(lang, "Candidates by stage", "Candidates by stage", "स्टेज के अनुसार कैंडिडेट"), columns: [L(lang, "Stage", "Stage", "स्टेज"), L(lang, "Count", "Count", "संख्या")], rows } } };
    }
    if (d.mode === "stage") {
      if (!d.rows.length) return { text: L(lang, `${stageLabel(d.stage, lang)} stage me koi candidate nahi hai.`, `No candidates are in the ${stageLabel(d.stage, lang)} stage.`, `${stageLabel(d.stage, lang)} स्टेज में कोई कैंडिडेट नहीं है।`) };
      const rows = d.rows.map((r) => [r.name, r.job || "-"]);
      return { text: L(lang, `${stageLabel(d.stage, lang)} stage me ${d.rows.length}${d.more ? "+" : ""} candidate hain.`, `${d.rows.length}${d.more ? "+" : ""} candidate${d.rows.length === 1 ? " is" : "s are"} in the ${stageLabel(d.stage, lang)} stage.`, `${stageLabel(d.stage, lang)} स्टेज में ${d.rows.length}${d.more ? "+" : ""} कैंडिडेट हैं।`), card: { type: "table", data: { title: stageLabel(d.stage, lang), columns: [L(lang, "Candidate", "Candidate", "कैंडिडेट"), L(lang, "Job", "Job", "पद")], rows } } };
    }
    const lines = d.rows.map((r) => {
      const next = r.rounds.length ? r.rounds.map((x) => `${x.type || "Round"} #${x.number || "-"}: ${x.outcome}${x.outcome === "Pending" && x.at ? ` (${istText(x.at, lang)})` : ""}`).join("; ") : L(lang, "koi round nahi", "no rounds yet", "अभी कोई राउंड नहीं");
      return `${r.name}${r.job ? ` (${r.job})` : ""}: ${stageLabel(r.stage, lang)}. ${next}`;
    });
    const text = d.rows.length === 1 ? lines[0] : L(lang, `${d.rows.length} candidates is naam se mile.`, `${d.rows.length} candidates match that name.`, `${d.rows.length} कैंडिडेट इस नाम से मिले।`);
    const rows = d.rows.map((r) => [r.name, r.job || "-", stageLabel(r.stage, lang), String(r.rounds.length)]);
    return { text, card: { type: "table", data: { title: L(lang, "Candidate status", "Candidate status", "कैंडिडेट स्टेटस"), columns: [L(lang, "Candidate", "Candidate", "कैंडिडेट"), L(lang, "Job", "Job", "पद"), L(lang, "Stage", "Stage", "स्टेज"), L(lang, "Rounds", "Rounds", "राउंड")], rows } } };
  },
};
