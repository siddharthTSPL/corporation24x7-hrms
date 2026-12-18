const { z, PERSONAL_ROLES, repoFrom, monthParams, extractMonth, checkPayslipAccess, checkMonthNotFuture, periodLabel, notAvailableText } = require("./common");
const { getLineItems, fmtINR } = require("./lineItems");
const { L } = require("../i18n");

module.exports = {
  name: "get_deductions_summary",
  description: "Shows what was deducted from the user's own salary (PF, ESI, professional tax, TDS, loan and other deductions) in the latest paid payslip, or a given month.",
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
    const { deductions } = getLineItems(payslip);
    const label = periodLabel(payslip);
    const total = deductions.reduce((t, x) => t + (Number(x.amount) || 0), 0);
    const lop = payslip.attendance.lopDays;
    const lopText = lop > 0 ? L(lang, ` Is mahine LOP: ${lop} din (attendance ke hisaab se).`, ` LOP this month: ${lop} day${lop === 1 ? "" : "s"} (based on attendance).`, ` इस महीने LOP: ${lop} दिन (अटेंडेंस के अनुसार)।`) : "";
    if (!deductions.length) {
      return { text: L(lang, `${label} ki payslip me koi deduction nahi hai.${lopText}`, `There are no deductions in your ${label} payslip.${lopText}`, `${label} की पेस्लिप में कोई कटौती नहीं है।${lopText}`) };
    }
    const text = L(
      lang,
      `${label} me kul deductions ${fmtINR(total)} rahe (${deductions.length} items).${lopText} Detail neeche hai.`,
      `Total deductions in ${label} were ${fmtINR(total)} (${deductions.length} item${deductions.length === 1 ? "" : "s"}).${lopText} Details are below.`,
      `${label} में कुल कटौती ${fmtINR(total)} रही (${deductions.length} मद)।${lopText} विवरण नीचे है।`,
    );
    const items = [...deductions.map((x) => ({ label: x.label, value: fmtINR(x.amount) })), { label: L(lang, "Total", "Total", "कुल"), value: fmtINR(total) }];
    return { text, card: { type: "keyvalue", data: { title: L(lang, `Deductions: ${label}`, `Deductions: ${label}`, `कटौती: ${label}`), items } } };
  },
};
