const { z } = require("zod");
const { getDefaultRepo } = require("./leaveRepo");
const { LEAVE_TYPES, supportedTypesText } = require("./text");
const { L } = require("../i18n");

const PERSONAL_ROLES = ["employee", "manager", "admin"];
const ALL_ROLES = ["employee", "manager", "admin", "superadmin"];

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const leaveTypeEnum = z.enum(LEAVE_TYPES);

const repoFrom = (deps) => (deps && deps.leaveRepo) || getDefaultRepo();
const nowFrom = (ctx) => (ctx && typeof ctx.now === "function" ? ctx.now() : new Date());
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const unsupportedTypeMessage = (name, lang) =>
  L(
    lang,
    `Aapke TorchX Talent me "${name}" leave nahi hoti. Available types: ${supportedTypesText(lang)}.`,
    `"${name}" leave isn't available in your TorchX Talent. Available types: ${supportedTypesText(lang)}.`,
    `आपके TorchX Talent में "${name}" छुट्टी नहीं होती। उपलब्ध प्रकार: ${supportedTypesText(lang)}।`,
  );

const noPersonalLeaveMessage = (lang) =>
  L(lang, "Is account ke liye personal leave record nahi hota.", "This account type doesn't have personal leave records.", "इस अकाउंट के लिए व्यक्तिगत छुट्टी रिकॉर्ड नहीं होता।");

const mapTypeToBucket = (code) => {
  if (code === "half_day_el") return "el";
  if (code === "half_day_sl") return "sl";
  return code;
};

module.exports = { z, PERSONAL_ROLES, ALL_ROLES, dateKey, leaveTypeEnum, repoFrom, nowFrom, round2, unsupportedTypeMessage, noPersonalLeaveMessage, mapTypeToBucket };
