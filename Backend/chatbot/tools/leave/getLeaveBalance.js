const { z, PERSONAL_ROLES, leaveTypeEnum, repoFrom, round2, unsupportedTypeMessage, mapTypeToBucket } = require("./common");
const { extractLeaveType } = require("./extract");
const { buildBalances } = require("./balance");
const { typeLabel, daysText } = require("./text");
const { L } = require("../i18n");

module.exports = {
  name: "get_leave_balance",
  description: "Shows the user's own remaining leave balance (EL, SL, ML, PL) and LWP taken.",
  roles: PERSONAL_ROLES,
  params: z.object({ leaveType: leaveTypeEnum.optional(), unsupportedType: z.string().max(30).optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text) => extractLeaveType(text),
  validate: async (ctx, p) => {
    if (p.unsupportedType) return { ok: false, code: "VALIDATION_FAILED", message: (lang) => unsupportedTypeMessage(p.unsupportedType, lang) };
    return { ok: true };
  },
  execute: async (ctx, p, deps) => {
    const doc = await repoFrom(deps).getBalance(ctx);
    if (!doc) {
      return {
        ok: false,
        code: "NOT_FOUND",
        message: { hinglish: "Aapka leave balance record nahi mila. Please HR se sampark kijiye.", english: "I couldn't find your leave balance record. Please contact HR.", hindi: "आपका लीव बैलेंस रिकॉर्ड नहीं मिला। कृपया HR से संपर्क करें।" },
      };
    }
    return { ok: true, data: { balances: buildBalances(doc), filter: p.leaveType || null } };
  },
  format: (result, lang) => {
    const { balances: b, filter } = result.data;
    const bucket = filter ? mapTypeToBucket(filter) : null;
    const rows = [];
    const wants = (code) => !bucket || bucket === code;

    if (wants("el")) rows.push({ type: typeLabel("el", lang), total: b.el.total, used: b.el.used, available: b.el.available });
    if (wants("sl")) rows.push({ type: typeLabel("sl", lang), total: b.sl.total, used: b.sl.used, available: b.sl.available });
    if (wants("ml") && (b.ml > 0 || bucket === "ml")) rows.push({ type: typeLabel("ml", lang), total: null, used: null, available: b.ml });
    if (wants("pl") && (b.pl > 0 || bucket === "pl")) rows.push({ type: typeLabel("pl", lang), total: null, used: null, available: b.pl });

    if (bucket === "lwp") {
      return {
        text: L(lang, `Ab tak aapne ${daysText(b.lwp, lang)} LWP (bina salary ki leave) li hai.`, `So far you have taken ${daysText(b.lwp, lang)} of LWP (leave without pay).`, `अब तक आपने ${daysText(b.lwp, lang)} LWP ली है।`),
      };
    }
    if (bucket === "comp_off") {
      return {
        text: L(lang, "Comp off ka alag balance nahi hota. Off-din par kaam karne par comp off leave apply ki jaati hai, aur wo paid din ginta hai.", "Comp off has no separate balance. It is applied for after working on an off day and counts as a paid day.", "कम्पेनसेटरी ऑफ का अलग बैलेंस नहीं होता। ऑफ-डे पर काम करने के बाद इसे अप्लाई किया जाता है और यह पेड दिन गिना जाता है।"),
      };
    }

    const parts = rows.map((r) => `${r.type}: ${daysText(r.available, lang)}`);
    let text = L(lang, `Aapka leave balance: ${parts.join(", ")}.`, `Your leave balance: ${parts.join(", ")}.`, `आपका लीव बैलेंस: ${parts.join(", ")}।`);
    if (wants("el") && b.el.total > 0 && b.el.accrued < b.el.total) {
      text += L(lang, ` EL har mahine thoda thoda credit hota hai (abhi tak ${daysText(b.el.accrued, lang)} credit hue).`, ` EL is credited a little every month (${daysText(b.el.accrued, lang)} credited so far).`, ` EL हर महीने थोड़ा-थोड़ा जुड़ता है (अब तक ${daysText(b.el.accrued, lang)} जुड़े)।`);
    }
    if (!bucket && b.lwp > 0) {
      text += L(lang, ` LWP: ${daysText(b.lwp, lang)} li hui hai.`, ` LWP taken: ${daysText(b.lwp, lang)}.`, ` LWP: ${daysText(b.lwp, lang)}।`);
    }
    return { text, card: { type: "leave_balance", data: { title: L(lang, "Leave balance", "Leave balance", "लीव बैलेंस"), balances: rows } } };
  },
};
