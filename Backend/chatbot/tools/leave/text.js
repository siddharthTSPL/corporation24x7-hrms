const { formatKey, diffDays } = require("../../core/dateParser");
const { L } = require("../i18n");

const TYPE_LABELS = {
  el: { hinglish: "Earned Leave (EL)", english: "Earned Leave (EL)", hindi: "अर्जित अवकाश (EL)" },
  sl: { hinglish: "Sick Leave (SL)", english: "Sick Leave (SL)", hindi: "बीमारी अवकाश (SL)" },
  ml: { hinglish: "Maternity Leave", english: "Maternity Leave", hindi: "मातृत्व अवकाश" },
  pl: { hinglish: "Paternity Leave", english: "Paternity Leave", hindi: "पितृत्व अवकाश" },
  half_day_el: { hinglish: "Half Day EL", english: "Half Day EL", hindi: "आधा दिन EL" },
  half_day_sl: { hinglish: "Half Day SL", english: "Half Day SL", hindi: "आधा दिन SL" },
  lwp: { hinglish: "Leave Without Pay (LWP)", english: "Leave Without Pay (LWP)", hindi: "बिना वेतन अवकाश (LWP)" },
  comp_off: { hinglish: "Compensatory Off", english: "Compensatory Off", hindi: "कम्पेनसेटरी ऑफ" },
};
const LEAVE_TYPES = Object.keys(TYPE_LABELS);

const typeLabel = (code, lang) => {
  const entry = TYPE_LABELS[code];
  if (!entry) return String(code || "");
  return entry[lang] || entry.hinglish;
};

const ACTOR_LABELS = {
  manager: { hinglish: "Manager", english: "Manager", hindi: "मैनेजर" },
  reporting_manager: { hinglish: "Reporting Manager", english: "Reporting Manager", hindi: "रिपोर्टिंग मैनेजर" },
  admin: { hinglish: "Admin", english: "Admin", hindi: "एडमिन" },
  coadmin: { hinglish: "Co-Admin", english: "Co-Admin", hindi: "को-एडमिन" },
  superadmin: { hinglish: "Super Admin", english: "Super Admin", hindi: "सुपर एडमिन" },
};

const bucketOf = (status = "") => {
  if (/^(pending|forwarded)/.test(status)) return "pending";
  if (/^approved/.test(status)) return "approved";
  if (/^rejected/.test(status)) return "rejected";
  return "other";
};

const statusLabel = (status, lang) => {
  const bucket = bucketOf(status);
  const actorKey = String(status || "").replace(/^(pending|forwarded|approved|rejected)_/, "");
  const actor = ACTOR_LABELS[actorKey];
  const who = actor ? actor[lang] || actor.hinglish : "";
  if (bucket === "pending") return L(lang, who ? `Pending (${who})` : "Pending", who ? `Pending (${who})` : "Pending", who ? `लंबित (${who})` : "लंबित");
  if (bucket === "approved") return L(lang, who ? `Approved (${who})` : "Approved", who ? `Approved (${who})` : "Approved", who ? `मंज़ूर (${who})` : "मंज़ूर");
  if (bucket === "rejected") return L(lang, who ? `Rejected (${who})` : "Rejected", who ? `Rejected (${who})` : "Rejected", who ? `अस्वीकृत (${who})` : "अस्वीकृत");
  return String(status || "");
};

const daysText = (n, lang) => {
  const v = Number(n);
  const shown = Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  if (lang === "english") return `${shown} ${v === 1 ? "day" : "days"}`;
  if (lang === "hindi") return `${shown} दिन`;
  return `${shown} din`;
};

const rangeText = (startKey, endKey) =>
  startKey === endKey ? formatKey(startKey, { withDay: false }) : `${formatKey(startKey, { withDay: false })} - ${formatKey(endKey, { withDay: false })}`;

const spanDays = (startKey, endKey) => diffDays(startKey, endKey) + 1;

const supportedTypesText = (lang) => LEAVE_TYPES.map((c) => typeLabel(c, lang)).join(", ");

module.exports = { TYPE_LABELS, LEAVE_TYPES, typeLabel, bucketOf, statusLabel, daysText, rangeText, spanDays, supportedTypesText };
