const { z, PERSONAL_ROLES, repoFrom, monthParams, extractMonth, checkPayslipAccess, checkMonthNotFuture, payslipsLink, notAvailableText } = require("./common");
const { fmtINR } = require("./lineItems");
const { formatKey, monthName } = require("../../core/dateParser");
const { L } = require("../i18n");

const LIST_LIMIT = 6;

module.exports = {
  name: "get_payslip",
  description: "Shows the user's own paid payslips (latest, or a given month) with net pay and a link to view or download them in the app. Only paid payslips exist for the user.",
  roles: PERSONAL_ROLES,
  params: z.object(monthParams).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text, ctx) => extractMonth(text, ctx),
  validate: async (ctx, p, deps) => {
    const access = await checkPayslipAccess(ctx, deps);
    return access.ok ? checkMonthNotFuture(p, ctx) : access;
  },
  execute: async (ctx, p, deps) => {
    const requested = p.month && p.year ? { month: p.month, year: p.year } : null;
    const rows = await repoFrom(deps).listPaid(ctx, { month: p.month || null, year: p.year || null, limit: requested ? 1 : LIST_LIMIT });
    return { ok: true, data: { payslips: rows, requested } };
  },
  format: (result, lang) => {
    const { payslips, requested } = result.data;
    if (!payslips.length) return { text: notAvailableText(requested, lang) };
    const link = payslipsLink();
    const where = link
      ? L(lang, `Dekhne aur download karne ke liye: ${link} (My Payslip).`, `To view and download it: ${link} (My Payslip).`, `देखने और डाउनलोड करने के लिए: ${link} (My Payslip)।`)
      : L(lang, "Dekhne aur download karne ke liye Self Service Portal me My Payslip kholiye.", "To view and download it, open My Payslip in the Self Service Portal.", "देखने और डाउनलोड करने के लिए सेल्फ सर्विस पोर्टल में My Payslip खोलिए।");
    const first = payslips[0];
    const label = `${monthName(first.month)} ${first.year}`;
    const text = payslips.length === 1
      ? L(lang, `Aapki ${label} ki payslip ready hai. Net pay: ${fmtINR(first.netSalary)}. ${where}`, `Your ${label} payslip is ready. Net pay: ${fmtINR(first.netSalary)}. ${where}`, `आपकी ${label} की पेस्लिप तैयार है। नेट पे: ${fmtINR(first.netSalary)}। ${where}`)
      : L(lang, `Aapki latest paid payslip ${label} ki hai (net pay ${fmtINR(first.netSalary)}). Pichli ${payslips.length} payslips neeche hain. ${where}`, `Your latest paid payslip is ${label} (net pay ${fmtINR(first.netSalary)}). Your last ${payslips.length} payslips are below. ${where}`, `आपकी सबसे नई पेड पेस्लिप ${label} की है (नेट पे ${fmtINR(first.netSalary)})। पिछली ${payslips.length} पेस्लिप नीचे हैं। ${where}`);
    const columns = [L(lang, "Month", "Month", "महीना"), L(lang, "Net pay", "Net pay", "नेट पे"), L(lang, "Paid on", "Paid on", "भुगतान तिथि")];
    const rows = payslips.map((x) => [`${monthName(x.month)} ${x.year}`, fmtINR(x.netSalary), x.paidOnKey ? formatKey(x.paidOnKey, { withDay: false }) : "-"]);
    return { text, card: { type: "table", data: { title: L(lang, "My payslips", "My payslips", "मेरी पेस्लिप"), columns, rows } } };
  },
};
