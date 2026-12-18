const { dateToKey } = require("../../core/dateParser");

const PERSON_MODEL = { employee: "User", manager: "Manager", admin: "Admin" };

const PAYSLIP_FIELDS = "month year breakup earnings deductions netSalary attendance paidOn status";

const defaultModels = () => ({
  Payroll: require("../../../Models/payroll.model"),
  PayrollPolicy: require("../../../Models/payrollpolicy.model"),
});

const clean = (n) => (typeof n === "number" && Number.isFinite(n) ? n : 0);

const toPayslip = (r) => {
  const b = r.breakup || {};
  const e = r.earnings || {};
  const d = r.deductions || {};
  const a = r.attendance || {};
  return {
    month: r.month,
    year: r.year,
    netSalary: clean(r.netSalary),
    paidOnKey: r.paidOn ? dateToKey(r.paidOn) : null,
    breakup: {
      basic: clean(b.basic),
      hra: clean(b.hra),
      allowances: (b.allowances || []).map((x) => ({ name: String(x.name || ""), amount: clean(x.amount) })),
      deductionComponents: (b.deductionComponents || []).map((x) => ({ name: String(x.name || ""), amount: clean(x.amount) })),
      benefitComponents: (b.benefitComponents || []).map((x) => ({ name: String(x.name || ""), amount: clean(x.amount) })),
      reimbursementComponents: (b.reimbursementComponents || []).map((x) => ({ name: String(x.name || ""), amount: clean(x.amount) })),
    },
    earnings: Object.fromEntries(Object.entries(e).filter(([, v]) => typeof v === "number")),
    deductions: Object.fromEntries(Object.entries(d).filter(([, v]) => typeof v === "number")),
    attendance: { paidDays: clean(a.paidDays), workingDays: clean(a.workingDays), lopDays: clean(a.lopDays) },
  };
};

const createPayrollRepo = ({ models } = {}) => {
  let m = models || null;
  const M = () => (m = m || defaultModels());

  const listPaid = async (ctx, { month = null, year = null, limit = 6 } = {}) => {
    const modelName = PERSON_MODEL[ctx.role];
    if (!modelName) return [];
    const filter = { organisation_id: ctx.orgId, employee: ctx.userId, employeeModel: modelName, status: "paid" };
    if (year) filter.year = year;
    if (month) filter.month = month;
    const rows = await M().Payroll.find(filter).select(PAYSLIP_FIELDS).sort({ year: -1, month: -1 }).limit(limit).lean();
    return rows.map(toPayslip);
  };

  const getPaySchedule = async (ctx) => {
    const policy = await M().PayrollPolicy.findOne({ organisation_id: ctx.orgId }).select("paySchedule").lean();
    const s = policy && policy.paySchedule ? policy.paySchedule : null;
    return s && Number.isInteger(s.payDay) ? { payDay: s.payDay, frequency: s.payFrequency || "Monthly" } : null;
  };

  return { listPaid, getPaySchedule };
};

let defaultRepo = null;
const getDefaultRepo = () => {
  if (!defaultRepo) defaultRepo = createPayrollRepo();
  return defaultRepo;
};

module.exports = { createPayrollRepo, getDefaultRepo, PERSON_MODEL };
