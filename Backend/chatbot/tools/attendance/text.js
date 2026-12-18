const { formatKey, dayNameOf } = require("../../core/dateParser");
const { L } = require("../i18n");

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const fmtTime = (value) => {
  if (!value) return "";
  const d = new Date(new Date(value).getTime() + IST_OFFSET_MS);
  if (Number.isNaN(d.getTime())) return "";
  const h24 = d.getUTCHours();
  const m = String(d.getUTCMinutes()).padStart(2, "0");
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${m} ${h24 < 12 ? "AM" : "PM"}`;
};

const hhmmTo12h = (hhmm) => {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ""));
  if (!m) return String(hhmm || "");
  const h24 = Number(m[1]);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${m[2]} ${h24 < 12 ? "AM" : "PM"}`;
};

const minutesText = (minutes, lang) => {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (lang === "english") {
    if (!h) return `${m} min`;
    return m ? `${h}h ${m}m` : `${h}h`;
  }
  if (lang === "hindi") {
    if (!h) return `${m} मिनट`;
    return m ? `${h} घंटे ${m} मिनट` : `${h} घंटे`;
  }
  if (!h) return `${m} min`;
  return m ? `${h} ghante ${m} min` : `${h} ghante`;
};

const STATUS_LABELS = {
  present: { hinglish: "Present", english: "Present", hindi: "उपस्थित" },
  half_day: { hinglish: "Half day", english: "Half day", hindi: "आधा दिन" },
  absent: { hinglish: "Absent", english: "Absent", hindi: "अनुपस्थित" },
  leave: { hinglish: "Leave", english: "Leave", hindi: "छुट्टी" },
  week_off: { hinglish: "Week off", english: "Week off", hindi: "साप्ताहिक अवकाश" },
  holiday: { hinglish: "Holiday", english: "Holiday", hindi: "अवकाश" },
  working: { hinglish: "Kaam chal raha hai", english: "Working now", hindi: "काम जारी है" },
  not_checked_in: { hinglish: "Check-in baaki", english: "Not checked in yet", hindi: "चेक-इन बाकी" },
};

const statusLabel = (status, lang) => {
  const entry = STATUS_LABELS[status];
  if (!entry) return String(status || "");
  return entry[lang] || entry.hinglish;
};

const dayLabel = (key) => `${formatKey(key, { withDay: false })} (${dayNameOf(key).slice(0, 3)})`;

const isoMinutes = (from, to) => Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000));

const workedMinutes = (rec, now) => {
  if (!rec || !rec.checkIn) return 0;
  if (rec.checkOut) {
    if (rec.source === "face") return isoMinutes(rec.checkIn, rec.checkOut);
    return Math.max(0, Math.round(rec.activeMinutes || 0));
  }
  return Math.max(0, Math.round(rec.activeMinutes || 0));
};

const sessionMinutes = (rec, now) => {
  if (!rec || !rec.checkIn) return 0;
  return isoMinutes(rec.checkIn, rec.checkOut || now);
};

const lateText = (rec, lang) => {
  if (!rec || !rec.isLate) return "";
  const mins = Math.round(rec.lateMinutes || 0);
  const base = mins
    ? L(lang, `late (${mins} min)`, `late by ${mins} min`, `देर से (${mins} मिनट)`)
    : L(lang, "late", "late", "देर से");
  return base;
};

module.exports = { fmtTime, hhmmTo12h, minutesText, statusLabel, dayLabel, workedMinutes, sessionMinutes, lateText, isoMinutes };
