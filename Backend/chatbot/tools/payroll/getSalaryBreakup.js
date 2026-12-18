const { z, PERSONAL_ROLES, repoFrom, monthParams, extractMonth, checkPayslipAccess, checkMonthNotFuture, periodLabel, notAvailableText } = require("./common");
const { getLineItems, fmtINR } = require("./lineItems");
const { L } = require("../i18n");

const sum = (items) => items.reduce((t, x) => t + (Number(x.amount) || 0), 0);

module.exports = {
  name: "get_salary_breakup",
  description: "Shows the user's own salary breakup (earnings, deductions, net pay) from their latest paid payslip, or a given month. Own data only.",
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
    const rows = await repoFrom(deps).listPaid(ctx, { month: p.month || null, year: p.year || null, limit: 1 });
    return { ok: true, data: { payslip: rows[0] || null, requested } };
  },
  format: (result, lang) => {
    const { payslip, requested } = result.data;
    if (!payslip) return { text: notAvailableText(requested, lang) };
    const { earnings, deductions } = getLineItems(payslip);
    const totalEarnings = sum(earnings);
    const totalDeductions = sum(deductions);
    const label = periodLabel(payslip);
    const text = L(
      lang,
      `${label} ki payslip ke hisaab se: Earnings ${fmtINR(totalEarnings)}, Deductions ${fmtINR(totalDeductions)}, Net pay ${fmtINR(payslip.netSalary)}. Poora breakup neeche hai.`,
      `As per your ${label} payslip: Earnings ${fmtINR(totalEarnings)}, Deductions ${fmtINR(totalDeductions)}, Net pay ${fmtINR(payslip.netSalary)}. The full breakup is below.`,
      `${label} की पेस्लिप के अनुसार: आय ${fmtINR(totalEarnings)}, कटौती ${fmtINR(totalDeductions)}, नेट पे ${fmtINR(payslip.netSalary)}। पूरा ब्रेकअप नीचे है।`,
    );
    const eLabel = L(lang, "Earning", "Earning", "आय");
    const dLabel = L(lang, "Deduction", "Deduction", "कटौती");
    const rows = [
      ...earnings.map((x) => [x.label, eLabel, fmtINR(x.amount)]),
      [L(lang, "Total earnings", "Total earnings", "कुल आय"), "", fmtINR(totalEarnings)],
      ...deductions.map((x) => [x.label, dLabel, fmtINR(x.amount)]),
      [L(lang, "Total deductions", "Total deductions", "कुल कटौती"), "", fmtINR(totalDeductions)],
      [L(lang, "Net pay", "Net pay", "नेट पे"), "", fmtINR(payslip.netSalary)],
    ];
    const a = payslip.attendance;
    const footnote = a.workingDays ? L(lang, `Paid days: ${a.paidDays} / ${a.workingDays}${a.lopDays ? `, LOP: ${a.lopDays}` : ""}`, `Paid days: ${a.paidDays} / ${a.workingDays}${a.lopDays ? `, LOP: ${a.lopDays}` : ""}`, `पेड दिन: ${a.paidDays} / ${a.workingDays}${a.lopDays ? `, LOP: ${a.lopDays}` : ""}`) : undefined;
    return { text, card: { type: "table", data: { title: L(lang, `Salary breakup: ${label}`, `Salary breakup: ${label}`, `सैलरी ब्रेकअप: ${label}`), columns: [L(lang, "Component", "Component", "घटक"), L(lang, "Type", "Type", "प्रकार"), L(lang, "Amount", "Amount", "राशि")], rows, footnote } } };
  },
};
