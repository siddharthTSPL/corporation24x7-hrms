const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const MONTH_WORDS = {
  january: 1, jan: 1,
  february: 2, feb: 2, febuary: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sept: 9, sep: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
};
const MONTH_RE = "(january|february|febuary|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec|may)";
const MONTH_NAMES = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const WEEKDAY_WORDS = {
  sunday: 0, ravivar: 0, itwar: 0, itwaar: 0,
  monday: 1, mon: 1, somvar: 1, somwar: 1, somvaar: 1,
  tuesday: 2, tue: 2, tues: 2, mangalvar: 2, mangalwar: 2, mangalvaar: 2,
  wednesday: 3, wed: 3, budhvar: 3, budhwar: 3, budhvaar: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, guruvar: 4, guruwar: 4, brihaspativar: 4, veervar: 4,
  friday: 5, fri: 5, shukravar: 5, shukrawar: 5, shukravaar: 5,
  saturday: 6, shanivar: 6, shaniwar: 6, shanivaar: 6,
};
const WEEKDAY_RE = `(${Object.keys(WEEKDAY_WORDS).sort((a, b) => b.length - a.length).join("|")})`;

const NUMBER_WORDS = {
  ek: 1, one: 1, do: 2, two: 2, teen: 3, tin: 3, three: 3, char: 4, chaar: 4, four: 4,
  paanch: 5, panch: 5, five: 5, chhe: 6, chah: 6, chhah: 6, six: 6, saat: 7, seven: 7,
  aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10,
};
const NUM_RE = `(\\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")})`;

const PAST_MARKERS = /\b(thi|tha|the|gayi|gaya|gaye|hui|hua|huyi|kiya|kari|li\s+thi|le\s+li|liya|yesterday|last|previous|pichle|pichla|pichli|guzre|guzra|ago|pehle|beet)\b/;

const pad2 = (n) => String(n).padStart(2, "0");
const toKey = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;

const dayNumber = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
const fromDayNumber = (n) => {
  const dt = new Date(n * DAY_MS);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
};
const parseKey = (key) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ""));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!validYMD(y, mo, d)) return null;
  return { y, m: mo, d };
};
const validYMD = (y, m, d) => {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1970 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

const addDays = (key, n) => {
  const p = parseKey(key);
  if (!p) return null;
  const r = fromDayNumber(dayNumber(p.y, p.m, p.d) + n);
  return toKey(r.y, r.m, r.d);
};
const diffDays = (fromKey, toKeyValue) => {
  const a = parseKey(fromKey);
  const b = parseKey(toKeyValue);
  if (!a || !b) return null;
  return dayNumber(b.y, b.m, b.d) - dayNumber(a.y, a.m, a.d);
};
const weekdayOf = (key) => {
  const p = parseKey(key);
  if (!p) return null;
  return (((dayNumber(p.y, p.m, p.d) + 4) % 7) + 7) % 7;
};
const dayNameOf = (key) => {
  const w = weekdayOf(key);
  return w === null ? null : DAY_NAMES[w];
};
const monthName = (m) => MONTH_NAMES[m] || "";

const istTodayKey = (now = new Date()) => {
  const shifted = new Date(new Date(now).getTime() + IST_OFFSET_MS);
  return toKey(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
};

const keyToDate = (key) => {
  const p = parseKey(key);
  if (!p) return null;
  return new Date(Date.UTC(p.y, p.m - 1, p.d) - IST_OFFSET_MS);
};
const keyToEndDate = (key) => {
  const start = keyToDate(key);
  return start ? new Date(start.getTime() + DAY_MS - 1) : null;
};
const dateToKey = (date) => {
  if (!date) return null;
  const dt = new Date(date);
  if (Number.isNaN(dt.getTime())) return null;
  return istTodayKey(dt);
};

const formatKey = (key, { withDay = true } = {}) => {
  const p = parseKey(key);
  if (!p) return "";
  const base = `${p.d} ${monthName(p.m).slice(0, 3)} ${p.y}`;
  return withDay ? `${base} (${dayNameOf(key).slice(0, 3)})` : base;
};

const normalize = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[,.!?;()"'`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const toNumber = (token) => {
  if (token === undefined || token === null) return null;
  if (/^\d+$/.test(token)) return Number(token);
  return NUMBER_WORDS[token] ?? null;
};

const resolveYear = (todayKey, month, day, explicitYear) => {
  const today = parseKey(todayKey);
  if (explicitYear) return explicitYear;
  let year = today.y;
  if (!validYMD(year, month, day)) return validYMD(year + 1, month, day) ? year + 1 : null;
  const candidate = toKey(year, month, day);
  if (diffDays(candidate, todayKey) > 183) year += 1;
  return validYMD(year, month, day) ? year : null;
};

const normalizeYear = (raw) => {
  if (!raw) return null;
  const n = Number(raw);
  if (raw.length === 2) return 2000 + n;
  return n;
};

const monthRange = (y, m) => ({ start: toKey(y, m, 1), end: toKey(y, m, daysInMonth(y, m)) });

const weekRange = (todayKey, offsetWeeks) => {
  const wd = weekdayOf(todayKey);
  const toMonday = wd === 0 ? -6 : 1 - wd;
  const start = addDays(todayKey, toMonday + offsetWeeks * 7);
  return { start, end: addDays(start, 6) };
};

const nextWeekday = (todayKey, target, mode) => {
  const wd = weekdayOf(todayKey);
  if (mode === "after") {
    let diff = (target - wd + 7) % 7;
    if (diff === 0) diff = 7;
    return addDays(todayKey, diff);
  }
  if (mode === "before") {
    let diff = (wd - target + 7) % 7;
    if (diff === 0) diff = 7;
    return addDays(todayKey, -diff);
  }
  const diff = (target - wd + 7) % 7;
  return addDays(todayKey, diff);
};

const single = (key, matched) => ({ key, matched });

const findExplicitDate = (s, todayKey) => {
  let m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(s);
  if (m && validYMD(Number(m[1]), Number(m[2]), Number(m[3]))) {
    return single(toKey(Number(m[1]), Number(m[2]), Number(m[3])), m[0]);
  }

  m = /\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})\b/.exec(s);
  if (m) {
    const year = normalizeYear(m[3]);
    if (validYMD(year, Number(m[2]), Number(m[1]))) return single(toKey(year, Number(m[2]), Number(m[1])), m[0]);
  }

  m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+|ko\\s+|ka\\s+|ki\\s+|ke\\s+)?${MONTH_RE}\\b(?:\\s+(\\d{4}))?`).exec(s);
  if (m) {
    const day = Number(m[1]);
    const month = MONTH_WORDS[m[2]];
    const year = resolveYear(todayKey, month, day, m[3] ? Number(m[3]) : null);
    if (year && validYMD(year, month, day)) return single(toKey(year, month, day), m[0]);
  }

  m = new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:\\s+(\\d{4}))?`).exec(s);
  if (m) {
    const day = Number(m[2]);
    const month = MONTH_WORDS[m[1]];
    const year = resolveYear(todayKey, month, day, m[3] ? Number(m[3]) : null);
    if (year && validYMD(year, month, day)) return single(toKey(year, month, day), m[0]);
  }

  m = /\b(\d{1,2})[/\-](\d{1,2})\b(?![/\-]\d)/.exec(s);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = resolveYear(todayKey, month, day, null);
    if (year && validYMD(year, month, day)) return single(toKey(year, month, day), m[0]);
  }

  return null;
};

const findRelativeDate = (s, todayKey) => {
  const past = PAST_MARKERS.test(s);

  let m = /\bday\s+before\s+yesterday\b/.exec(s);
  if (m) return single(addDays(todayKey, -2), m[0]);
  m = /\bday\s+after\s+(?:tomorrow|tmrw)\b/.exec(s);
  if (m) return single(addDays(todayKey, 2), m[0]);

  m = /\b(?:narson|tarson)\b/.exec(s);
  if (m) return single(addDays(todayKey, past ? -3 : 3), m[0]);
  m = /\b(?:parson|parso|parsoon|parsu)\b/.exec(s);
  if (m) return single(addDays(todayKey, past ? -2 : 2), m[0]);

  m = /\b(?:yesterday|beeta\s+hua\s+kal)\b/.exec(s);
  if (m) return single(addDays(todayKey, -1), m[0]);
  m = /\b(?:tomorrow|tomorow|tmrw|tmr|agle\s+din)\b/.exec(s);
  if (m) return single(addDays(todayKey, 1), m[0]);
  m = /\bkal\b/.exec(s);
  if (m) return single(addDays(todayKey, past ? -1 : 1), m[0]);
  m = /\b(?:aaj|today|abhi|aj)\b/.exec(s);
  if (m) return single(todayKey, m[0]);

  m = new RegExp(`\\b${NUM_RE}\\s+(?:din|days?|dino)\\s+(?:baad|bad|later|after)\\b`).exec(s);
  if (m && toNumber(m[1])) return single(addDays(todayKey, toNumber(m[1])), m[0]);
  m = new RegExp(`\\bin\\s+${NUM_RE}\\s+days?\\b`).exec(s);
  if (m && toNumber(m[1])) return single(addDays(todayKey, toNumber(m[1])), m[0]);
  m = new RegExp(`\\b${NUM_RE}\\s+(?:din|days?|dino)\\s+(?:pehle|pahle|ago|before)\\b`).exec(s);
  if (m && toNumber(m[1])) return single(addDays(todayKey, -toNumber(m[1])), m[0]);

  return null;
};

const findWeekdayDate = (s, todayKey) => {
  const m = new RegExp(`(?:\\b(agle|agla|next|aane\\s+wale|aane\\s+wala|coming|is|this|pichle|pichla|last|previous)\\s+)?\\b${WEEKDAY_RE}\\b`).exec(s);
  if (!m) return null;
  const target = WEEKDAY_WORDS[m[2]];
  const modifier = m[1] || "";
  let mode = "upcoming";
  if (/^(agle|agla|next|aane|coming)/.test(modifier)) mode = "after";
  else if (/^(pichle|pichla|last|previous)/.test(modifier)) mode = "before";
  else if (!modifier && PAST_MARKERS.test(s)) mode = "before";
  return single(nextWeekday(todayKey, target, mode), m[0]);
};

const findSingleDate = (s, todayKey) =>
  findExplicitDate(s, todayKey) || findRelativeDate(s, todayKey) || findWeekdayDate(s, todayKey);

const findDuration = (s) => {
  let m = new RegExp(`\\b${NUM_RE}\\s*(?:din|days?|dino)\\b(?!\\s+(?:baad|bad|later|after|pehle|pahle|ago|before))`).exec(s);
  if (m && toNumber(m[1])) return { days: toNumber(m[1]), matched: m[0] };
  m = new RegExp(`\\b${NUM_RE}\\s*(?:hafte|hafta|haftey|weeks?)\\b`).exec(s);
  if (m && toNumber(m[1])) return { days: toNumber(m[1]) * 7, matched: m[0] };
  m = /\b(?:ek\s+hafta|ek\s+hafte|a\s+week|one\s+week)\b/.exec(s);
  if (m) return { days: 7, matched: m[0] };
  return null;
};

const findPeriod = (s, todayKey) => {
  const today = parseKey(todayKey);
  let m = /\b(?:agle|agla|next|aane\s+wale)\s+(?:hafte|hafta|week)\b/.exec(s);
  if (m) return { kind: "week", ...weekRange(todayKey, 1), matched: m[0] };
  m = /\b(?:pichle|pichla|last|previous)\s+(?:hafte|hafta|week)\b/.exec(s);
  if (m) return { kind: "week", ...weekRange(todayKey, -1), matched: m[0] };
  m = /\b(?:is|this)\s+(?:hafte|hafta|week)\b/.exec(s);
  if (m) return { kind: "week", ...weekRange(todayKey, 0), matched: m[0] };

  const shiftMonth = (delta) => {
    const idx = today.y * 12 + (today.m - 1) + delta;
    return monthRange(Math.floor(idx / 12), (idx % 12) + 1);
  };
  m = /\b(?:agle|agla|next|aane\s+wale)\s+(?:mahine|mahina|month)\b/.exec(s);
  if (m) return { kind: "month", ...shiftMonth(1), matched: m[0] };
  m = /\b(?:pichle|pichla|last|previous)\s+(?:mahine|mahina|month)\b/.exec(s);
  if (m) return { kind: "month", ...shiftMonth(-1), matched: m[0] };
  m = /\b(?:is|this)\s+(?:mahine|mahina|month)\b/.exec(s);
  if (m) return { kind: "month", ...shiftMonth(0), matched: m[0] };

  m = new RegExp(`\\b(?:agle|next|aane\\s+wale)\\s+${NUM_RE}\\s+(?:din|days?|dino)\\b`).exec(s);
  if (m && toNumber(m[1])) {
    return { kind: "range", start: todayKey, end: addDays(todayKey, toNumber(m[1]) - 1), matched: m[0] };
  }
  return null;
};

const findMonthOnly = (s, todayKey) => {
  const m = new RegExp(`(?:\\b(?:in|for|of|during|is|this)\\s+)?\\b${MONTH_RE}\\b(?:\\s+(\\d{4}))?(?:\\s+(?:me|mein|ka|ki|ke|month))?`).exec(s);
  if (!m) return null;
  const word = m[1];
  const hasContext = /^(in|for|of|during|is|this)\b/.test(m[0]) || /\s(me|mein|ka|ki|ke|month)$/.test(m[0]) || m[2];
  if (word === "may" && !hasContext) return null;
  if (word === "mar" && !hasContext) return null;
  const month = MONTH_WORDS[word];
  const today = parseKey(todayKey);
  let year = m[2] ? Number(m[2]) : today.y;
  if (!m[2] && diffDays(toKey(year, month, 1), todayKey) > 300) year += 1;
  return { kind: "month", ...monthRange(year, month), matched: m[0] };
};

const SEPARATORS = /\s+(?:se|to|till|tak|until|thru|through)\s+|\s+-\s+|(?<=\d)\s*-\s*(?=\d)/;

const findRange = (s, todayKey) => {
  let m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:se|to|till|tak|-)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?${MONTH_RE}\\b(?:\\s+(\\d{4}))?`).exec(s);
  if (m) {
    const d1 = Number(m[1]);
    const d2 = Number(m[2]);
    const month = MONTH_WORDS[m[3]];
    const year1 = resolveYear(todayKey, month, d1, m[4] ? Number(m[4]) : null);
    if (year1 && validYMD(year1, month, d1) && validYMD(year1, month, d2) && d2 >= d1) {
      return { kind: "range", start: toKey(year1, month, d1), end: toKey(year1, month, d2), matched: m[0] };
    }
  }

  if (!SEPARATORS.test(s)) return null;
  const parts = s.split(SEPARATORS).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const left = findSingleDate(parts[0], todayKey);
  const right = findSingleDate(parts[1], todayKey);
  if (left && right && diffDays(left.key, right.key) >= 0) {
    return { kind: "range", start: left.key, end: right.key, matched: `${left.matched} - ${right.matched}` };
  }
  return null;
};

const parseDateExpr = (text, { now = new Date() } = {}) => {
  const s = normalize(text);
  if (!s) return { ok: false, reason: "empty" };
  const todayKey = istTodayKey(now);

  const period = findPeriod(s, todayKey);
  if (period) {
    return { ok: true, kind: period.kind, start: period.start, end: period.end, days: diffDays(period.start, period.end) + 1, matched: period.matched };
  }

  const range = findRange(s, todayKey);
  if (range) {
    return { ok: true, kind: "range", start: range.start, end: range.end, days: diffDays(range.start, range.end) + 1, matched: range.matched };
  }

  const start = findSingleDate(s, todayKey);
  const duration = findDuration(s);
  if (start) {
    if (duration && duration.days > 1 && /\b(se|from|starting|tak)\b/.test(s)) {
      const end = addDays(start.key, duration.days - 1);
      return { ok: true, kind: "range", start: start.key, end, days: duration.days, matched: `${start.matched} ${duration.matched}` };
    }
    return { ok: true, kind: "day", start: start.key, end: start.key, days: 1, matched: start.matched };
  }

  if (new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s*(?:of\\s+)?${MONTH_RE}\\b`).test(s) || new RegExp(`\\b${MONTH_RE}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`).test(s)) {
    return { ok: false, reason: "invalid_date" };
  }

  const month = findMonthOnly(s, todayKey);
  if (month) {
    return { ok: true, kind: "month", start: month.start, end: month.end, days: diffDays(month.start, month.end) + 1, matched: month.matched };
  }

  if (duration) return { ok: false, reason: "need_start", duration: duration.days };
  return { ok: false, reason: "none" };
};

const parseSingleDate = (text, opts = {}) => {
  const r = parseDateExpr(text, opts);
  if (!r.ok) return r;
  if (r.kind !== "day") return { ok: false, reason: "not_single", parsed: r };
  return r;
};

const parseYear = (text, { now = new Date() } = {}) => {
  const s = normalize(text);
  const todayKey = istTodayKey(now);
  const today = parseKey(todayKey);
  let m = /\b(20\d{2})\b/.exec(s);
  if (m) return { ok: true, year: Number(m[1]) };
  if (/\b(?:is|this)\s+(?:saal|saal\s+ka|year)\b|\bthis\s+year\b|\bis\s+saal\b/.test(s)) return { ok: true, year: today.y };
  if (/\b(?:pichle|last|previous)\s+(?:saal|year)\b/.test(s)) return { ok: true, year: today.y - 1 };
  if (/\b(?:agle|next)\s+(?:saal|year)\b/.test(s)) return { ok: true, year: today.y + 1 };
  return { ok: false };
};

module.exports = {
  parseDateExpr,
  parseSingleDate,
  parseYear,
  istTodayKey,
  toKey,
  parseKey,
  addDays,
  diffDays,
  weekdayOf,
  dayNameOf,
  monthName,
  monthRange,
  keyToDate,
  keyToEndDate,
  dateToKey,
  formatKey,
  daysInMonth,
  MONTH_WORDS,
};
