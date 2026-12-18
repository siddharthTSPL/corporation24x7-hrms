const config = require("../../config/env");
const { z, PERSONAL_ROLES, nowFrom } = require("../leave/common");
const { accessFrom } = require("../access");
const { getDefaultRepo } = require("./payrollRepo");
const { parseDateExpr, istTodayKey, parseKey, monthName } = require("../../core/dateParser");
const { L } = require("../i18n");

const repoFrom = (deps) => (deps && deps.payrollRepo) || getDefaultRepo();

const monthParams = { month: z.number().int().min(1).max(12).optional(), year: z.number().int().min(2000).max(2100).optional() };

const extractMonth = (text, ctx) => {
  const now = ctx && typeof ctx.now === "function" ? ctx.now() : new Date();
  const r = parseDateExpr(text, { now });
  if (!r.ok || r.kind !== "month") return {};
  const p = parseKey(r.start);
  return { month: p.m, year: p.y };
};

const noPayslipAccess = {
  hinglish: "Aapke account ke liye payslip dekhna band hai (permission). Zarurat ho to apne admin se baat kijiye.",
  english: "Viewing payslips is turned off for your account (permission). Please talk to your admin if you need it.",
  hindi: "आपके अकाउंट के लिए पेस्लिप देखना बंद है (परमिशन)। ज़रूरत हो तो अपने एडमिन से बात कीजिए।",
};

const checkPayslipAccess = async (ctx, deps) => {
  const allowed = await accessFrom(deps).permission(ctx, "payroll.can_view_own_payslips", { legacyDefault: true });
  return allowed ? { ok: true } : { ok: false, code: "ROLE_NOT_ALLOWED", message: noPayslipAccess };
};

const checkMonthNotFuture = (p, ctx) => {
  if (!p.month || !p.year) return { ok: true };
  const t = parseKey(istTodayKey(nowFrom(ctx)));
  if (p.year > t.y || (p.year === t.y && p.month > t.m)) {
    return {
      ok: false,
      code: "VALIDATION_FAILED",
      message: { hinglish: "Ye mahina abhi aaya nahi hai, to uski payslip nahi hai.", english: "That month hasn't come yet, so there's no payslip for it.", hindi: "यह महीना अभी आया नहीं है, इसलिए इसकी पेस्लिप नहीं है।" },
    };
  }
  return { ok: true };
};

const periodLabel = (p) => `${monthName(p.month)} ${p.year}`;

const payslipsLink = () => (config.frontendUrl ? `${config.frontendUrl}/self-service` : "");

const notAvailableText = (requested, lang) => {
  const label = requested && requested.month ? `${monthName(requested.month)} ${requested.year}` : "";
  return label
    ? L(lang, `${label} ki paid payslip abhi available nahi hai. Payslip tabhi dikhti hai jab salary paid mark ho jaye.`, `There's no paid payslip for ${label} yet. A payslip shows up only after the salary is marked as paid.`, `${label} की पेड पेस्लिप अभी उपलब्ध नहीं है। पेस्लिप तभी दिखती है जब सैलरी पेड मार्क हो जाए।`)
    : L(lang, "Abhi aapki koi paid payslip available nahi hai. Payslip tabhi dikhti hai jab salary paid mark ho jaye.", "You don't have any paid payslip yet. A payslip shows up only after the salary is marked as paid.", "अभी आपकी कोई पेड पेस्लिप उपलब्ध नहीं है। पेस्लिप तभी दिखती है जब सैलरी पेड मार्क हो जाए।");
};

module.exports = { z, PERSONAL_ROLES, nowFrom, repoFrom, monthParams, extractMonth, checkPayslipAccess, checkMonthNotFuture, periodLabel, payslipsLink, notAvailableText };
