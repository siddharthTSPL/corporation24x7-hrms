const humanizeKey = (key) => {
  const spaced = String(key).replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const EARNINGS_LABELS = { other: "Other Earnings" };
const DEDUCTIONS_LABELS = { pf: "Employee PF", esi: "ESI", professionalTax: "Professional Tax", tds: "TDS", lwf: "LWF", loan: "Loan EMI", advance: "Advance", other: "Other Deduction" };
const EARNINGS_EXCLUDE = ["gross", "benefits", "reimbursementComponents", "totalEarnings"];
const DEDUCTIONS_EXCLUDE = ["lossOfPay", "components", "totalDeductions"];

const dynamicRows = (obj, exclude, labels) =>
  Object.entries(obj || {})
    .filter(([key, value]) => !exclude.includes(key) && typeof value === "number" && value !== 0)
    .map(([key, value]) => ({ label: labels[key] || humanizeKey(key), amount: value }));

const getLineItems = (payslip) => {
  const b = payslip.breakup || {};
  const earnings = [
    { label: "Basic", amount: b.basic || 0 },
    { label: "HRA", amount: b.hra || 0 },
    ...(b.allowances || []).map((a) => ({ label: a.name, amount: a.amount })),
    ...dynamicRows(payslip.earnings, EARNINGS_EXCLUDE, EARNINGS_LABELS),
    ...(b.benefitComponents || []).map((c) => ({ label: c.name, amount: c.amount })),
    ...(b.reimbursementComponents || []).map((c) => ({ label: c.name, amount: c.amount })),
  ];
  const deductions = [
    ...dynamicRows(payslip.deductions, DEDUCTIONS_EXCLUDE, DEDUCTIONS_LABELS),
    ...(b.deductionComponents || []).map((c) => ({ label: c.name, amount: c.amount })),
  ];
  return { earnings, deductions };
};

const fmtINR = (n) => `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.round(Number(n) || 0))}`;

module.exports = { getLineItems, fmtINR };
