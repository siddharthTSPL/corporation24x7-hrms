const { z, TEAM_ROLES, repoFrom, emptyTeamText, scopeNote, nameMatches, cleanName, L } = require("./common");
const { buildBalances } = require("../leave/balance");

const MAX_ROWS = 20;
const MAX_MATCHES = 5;

module.exports = {
  name: "get_team_balance",
  description: "Shows leave balances (EL, SL, ML, PL, LWP) of people in the manager's team or the admin's scope. Pass employee to look at one person by name; without it a team table is shown.",
  roles: TEAM_ROLES,
  params: z.object({ employee: z.string().max(60).optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  fromRoute: (routeParams) => {
    const name = routeParams && typeof routeParams.employee === "string" ? cleanName(routeParams.employee) : "";
    return name.length >= 2 ? { employee: name } : {};
  },
  validate: async () => ({ ok: true }),
  execute: async (ctx, p, deps) => {
    const repo = repoFrom(deps);
    const { people, truncated } = await repo.getPeople(ctx);
    if (!people.length) return { ok: true, data: { empty: true } };
    let pool = people;
    if (p.employee) {
      pool = people.filter((x) => nameMatches(x, p.employee));
      if (!pool.length) {
        return { ok: false, code: "NOT_FOUND", message: { hinglish: `"${p.employee}" naam ka koi member aapki team/scope me nahi mila.`, english: `I couldn't find anyone named "${p.employee}" in your team or scope.`, hindi: `"${p.employee}" नाम का कोई सदस्य आपकी टीम/दायरे में नहीं मिला।` } };
      }
      pool = pool.slice(0, MAX_MATCHES);
    } else {
      pool = pool.slice(0, MAX_ROWS);
    }
    const docs = await repo.listBalances(ctx, pool);
    const byEmp = new Map(docs.map((x) => [String(x.employee), x]));
    const rows = pool.map((x) => {
      const doc = byEmp.get(x.id);
      return { name: x.name, balances: doc ? buildBalances(doc) : null };
    });
    return { ok: true, data: { rows, single: !!p.employee, more: !p.employee && people.length > MAX_ROWS, total: people.length, truncated } };
  },
  format: (result, lang, ctx) => {
    const d = result.data;
    if (d.empty) return { text: emptyTeamText(ctx, lang) };
    const withData = d.rows.filter((r) => r.balances);
    const dash = "-";
    if (d.single && d.rows.length === 1) {
      const r = d.rows[0];
      if (!r.balances) return { text: L(lang, `${r.name} ka leave balance record nahi mila.`, `I couldn't find a leave balance record for ${r.name}.`, `${r.name} का लीव बैलेंस रिकॉर्ड नहीं मिला।`) };
      const b = r.balances;
      const text = L(lang, `${r.name}: EL ${b.el.available} din bacha hai (${b.el.used} liya), SL ${b.sl.available} din bacha hai (${b.sl.used} liya).`, `${r.name}: EL ${b.el.available} days left (${b.el.used} used), SL ${b.sl.available} days left (${b.sl.used} used).`, `${r.name}: EL ${b.el.available} दिन बचे (${b.el.used} लिए), SL ${b.sl.available} दिन बचे (${b.sl.used} लिए)।`);
      const items = [
        { label: "EL", value: `${b.el.available} / ${b.el.total}` },
        { label: "SL", value: `${b.sl.available} / ${b.sl.total}` },
        ...(b.ml ? [{ label: "ML", value: String(b.ml) }] : []),
        ...(b.pl ? [{ label: "PL", value: String(b.pl) }] : []),
        { label: "LWP", value: String(b.lwp) },
      ];
      return { text, card: { type: "keyvalue", data: { title: L(lang, `Leave balance: ${r.name}`, `Leave balance: ${r.name}`, `लीव बैलेंस: ${r.name}`), items } } };
    }
    if (!withData.length) return { text: L(lang, "In logon ka leave balance record nahi mila.", "I couldn't find leave balance records for these people.", "इन लोगों का लीव बैलेंस रिकॉर्ड नहीं मिला।") };
    const columns = [L(lang, "Name", "Name", "नाम"), "EL", "SL", "ML", "PL", "LWP"];
    const rows = d.rows.map((r) => (r.balances ? [r.name, String(r.balances.el.available), String(r.balances.sl.available), r.balances.ml ? String(r.balances.ml) : dash, r.balances.pl ? String(r.balances.pl) : dash, String(r.balances.lwp)] : [r.name, dash, dash, dash, dash, dash]));
    const text = d.single
      ? L(lang, `${d.rows.length} log is naam se mile. EL aur SL me bache hue din dikha raha hoon.`, `${d.rows.length} people match that name. Showing the remaining EL and SL days.`, `${d.rows.length} लोग इस नाम से मिले। EL और SL के बचे दिन दिखा रहा हूँ।`)
      : L(lang, `Aapki team ke ${d.rows.length} logon ka leave balance (bache hue din).`, `Leave balance (days left) of ${d.rows.length} people in your team.`, `आपकी टीम के ${d.rows.length} लोगों का लीव बैलेंस (बचे दिन)।`);
    const footnote = d.more ? `${L(lang, `Sirf pehle ${MAX_ROWS} log dikha rahe hain. Kisi ek ka dekhne ke liye naam batayiye.`, `Showing the first ${MAX_ROWS} only. Give a name to see one person.`, `सिर्फ़ पहले ${MAX_ROWS} लोग दिखा रहे हैं। किसी एक को देखने के लिए नाम बताइए।`)} ${scopeNote(ctx, d.truncated, lang)}` : scopeNote(ctx, d.truncated, lang);
    return { text, card: { type: "table", data: { title: L(lang, "Team leave balance", "Team leave balance", "टीम लीव बैलेंस"), columns, rows, footnote } } };
  },
};
