const { L } = require("../i18n");
const { typeLabel, rangeText, daysText } = require("../leave/text");
const { minutesText } = require("../attendance/text");
const { weekRange } = require("../timesheet/text");
const { formatKey } = require("../../core/dateParser");

const KINDS = ["leave", "wfh", "timesheet", "reimbursement", "regularization", "on_duty", "asset", "document"];
const MAX_ITEMS = 15;

const KIND_LABELS = {
  leave: { hinglish: "Leave", english: "Leave", hindi: "छुट्टी" },
  wfh: { hinglish: "WFH", english: "WFH", hindi: "WFH" },
  timesheet: { hinglish: "Timesheet", english: "Timesheet", hindi: "टाइमशीट" },
  reimbursement: { hinglish: "Reimbursement", english: "Reimbursement", hindi: "रीइंबर्समेंट" },
  regularization: { hinglish: "Regularization", english: "Regularization", hindi: "रेगुलराइज़ेशन" },
  on_duty: { hinglish: "On-duty", english: "On-duty", hindi: "ऑन-ड्यूटी" },
  asset: { hinglish: "Asset", english: "Asset", hindi: "एसेट" },
  document: { hinglish: "Document", english: "Document", hindi: "दस्तावेज़" },
};

const KIND_RULES = [
  ["regularization", /regulari[sz]\w*|punch\s*correction|रेगुलराइ/i],
  ["on_duty", /\bon[\s_-]?duty\b|ऑन\s*ड्यूटी/i],
  ["wfh", /\bwfh\b|work\s*from\s*home|वर्क\s*फ्रॉम\s*होम/i],
  ["timesheet", /timesheets?|टाइमशीट/i],
  ["reimbursement", /reimburse\w*|\bclaims?\b|\bexpenses?\b|\bbills?\b|रीइंबर्समेंट|क्लेम/i],
  ["leave", /\bleaves?\b|chhutti|chutti|छुट्टी|अवकाश/i],
  ["asset", /\bassets?\b|\blaptops?\b/i],
  ["document", /\bdocuments?\b|\bcertificates?\b|\bletter\b/i],
];

const ORDINALS = { pehli: 1, pehla: 1, first: 1, "1st": 1, dusri: 2, dusra: 2, second: 2, "2nd": 2, teesri: 3, teesra: 3, third: 3, "3rd": 3 };
const BULK_RE = /\b(all|sab|saare|saari|sabhi|bulk|everything|sabko)\b|सभी|सारे/i;
const CANCEL_RE = /^\s*(cancel|nahi|nahin|no|rehne\s*do|skip|stop)\s*[.!]*\s*$/i;

const pickKind = (text) => {
  const s = String(text || "").replace(/_/g, " ");
  for (const [kind, re] of KIND_RULES) if (re.test(s)) return kind;
  return "";
};

const pickIndex = (text) => {
  const s = String(text || "").toLowerCase();
  const m = /(?:\b(?:number|no\.?|request|req)\s*|#)(\d{1,2})\b/.exec(s) || /\b(\d{1,2})\s*(?:number|no\.?|wali|wala|waali|nambar)\b/.exec(s);
  if (m) return Number(m[1]);
  for (const [w, n] of Object.entries(ORDINALS)) if (new RegExp(`\\b${w}\\b`).test(s)) return n;
  return null;
};

const kindLabel = (kind, lang) => (KIND_LABELS[kind] ? KIND_LABELS[kind][lang] || KIND_LABELS[kind].hinglish : String(kind || ""));

const describe = (item, lang) => {
  const d = item.data || {};
  if (item.kind === "leave") return `${typeLabel(d.leaveType, lang)}, ${rangeText(d.startKey, d.endKey)} (${daysText(d.days, lang)})`;
  if (item.kind === "wfh") return `${rangeText(d.startKey, d.endKey)} (${daysText(d.days, lang)})`;
  if (item.kind === "timesheet") return `${weekRange(d.weekKey)}, ${minutesText(d.totalMinutes, lang)}${d.overtimeMinutes > 0 ? ` (OT ${minutesText(d.overtimeMinutes, lang)})` : ""}`;
  if (item.kind === "reimbursement") return `${d.claimType}, ₹${d.amount}${d.expenseKey ? `, ${formatKey(d.expenseKey, { withDay: false })}` : ""}`;
  if (item.kind === "regularization") return `${formatKey(d.dateKey, { withDay: false })}, ${d.checkIn}-${d.checkOut}, ${d.reason}`;
  if (item.kind === "on_duty") return `${rangeText(d.startKey, d.endKey)}, ${d.reason}`;
  if (item.kind === "asset" || item.kind === "document") return d.reason ? `${d.item}, ${d.reason}` : d.item;
  return "";
};

const listLines = (items, lang) => items.map((it) => `${it.n}. ${kindLabel(it.kind, lang)} - ${it.requester || "-"} - ${describe(it, lang)}`).join("\n");

module.exports = { L, KINDS, MAX_ITEMS, KIND_LABELS, BULK_RE, CANCEL_RE, pickKind, pickIndex, kindLabel, describe, listLines };
