const { z, PERSONAL_ROLES, repoFrom } = require("./common");
const { istTodayKey, parseKey, toKey, diffDays, monthName, dayNameOf } = require("../../core/dateParser");
const { nowFrom } = require("../leave/common");
const { L } = require("../i18n");

const OTHERS_RE = /\b(kiska|kiski|kiske|kiska\s+hai|team|colleagues?|co-?workers?|sabka|sabki|sabke|sab\s+ke|everyone|everybody|whose|saathi|employees?|staff|sab\s+logo|logon)\b/i;

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

const nextOccurrence = (key, todayKey) => {
  const { m, d } = parseKey(key);
  const make = (y) => toKey(y, m, m === 2 && d === 29 && !isLeap(y) ? 28 : d);
  const y0 = parseKey(todayKey).y;
  const first = make(y0);
  return first >= todayKey ? first : make(y0 + 1);
};

const dayMonth = (key) => {
  const { m, d } = parseKey(key);
  return `${d} ${monthName(m)}`;
};

const whenText = (days, lang) => {
  if (days === 0) return L(lang, "aaj hi hai", "is today", "आज ही है");
  if (days === 1) return L(lang, "kal hai", "is tomorrow", "कल है");
  return L(lang, `${days} din baad hai`, `is in ${days} days`, `${days} दिन बाद है`);
};

module.exports = {
  name: "get_birthdays_anniversaries",
  description: "Shows the user's own next birthday and work anniversary. Colleagues' birthdays and anniversaries are not shown.",
  roles: PERSONAL_ROLES,
  params: z.object({ scope: z.enum(["others"]).optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text) => (OTHERS_RE.test(String(text || "")) ? { scope: "others" } : {}),
  validate: async (ctx, p) => {
    if (p.scope === "others") {
      return {
        ok: false,
        code: "ROLE_NOT_ALLOWED",
        message: {
          hinglish: "Doosre logon ke birthday ya work anniversary chatbot se nahi dikhte (privacy). Aap apna birthday ya anniversary pooch sakte hain.",
          english: "Other people's birthdays and work anniversaries aren't shown through the chatbot (privacy). You can ask about your own birthday or anniversary.",
          hindi: "दूसरों के बर्थडे या वर्क एनिवर्सरी चैटबॉट से नहीं दिखते (प्राइवेसी)। आप अपना बर्थडे या एनिवर्सरी पूछ सकते हैं।",
        },
      };
    }
    return { ok: true };
  },
  execute: async (ctx, p, deps) => {
    const dates = await repoFrom(deps).getDates(ctx);
    if (!dates) {
      return {
        ok: false,
        code: "NOT_FOUND",
        message: { hinglish: "Aapki profile nahi mili. Please HR se sampark kijiye.", english: "I couldn't find your profile. Please contact HR.", hindi: "आपकी प्रोफ़ाइल नहीं मिली। कृपया HR से संपर्क करें।" },
      };
    }
    const todayKey = istTodayKey(nowFrom(ctx));
    let birthday = null;
    if (dates.birthKey) {
      const next = nextOccurrence(dates.birthKey, todayKey);
      birthday = { next, days: diffDays(todayKey, next) };
    }
    let anniversary = null;
    if (dates.joiningKey && dates.joiningKey < todayKey) {
      const next = nextOccurrence(dates.joiningKey, todayKey);
      const years = parseKey(next).y - parseKey(dates.joiningKey).y;
      if (years >= 1) anniversary = { next, days: diffDays(todayKey, next), years };
    }
    return { ok: true, data: { name: dates.name, birthday, anniversary, hasBirthday: !!dates.birthKey, hasJoining: !!dates.joiningKey } };
  },
  format: (result, lang) => {
    const { birthday, anniversary, hasBirthday, hasJoining } = result.data;
    const lines = [];
    const items = [];
    if (birthday) {
      lines.push(L(lang, `Aapka birthday ${dayMonth(birthday.next)} ko ${whenText(birthday.days, lang)}.`, `Your birthday on ${dayMonth(birthday.next)} ${whenText(birthday.days, lang)}.`, `आपका बर्थडे ${dayMonth(birthday.next)} को ${whenText(birthday.days, lang)}।`));
      items.push({ label: L(lang, "Next birthday", "Next birthday", "अगला बर्थडे"), value: `${dayMonth(birthday.next)} (${dayNameOf(birthday.next).slice(0, 3)})` });
    } else if (!hasBirthday) {
      lines.push(L(lang, "Profile me aapki date of birth nahi hai.", "Your date of birth isn't set in your profile.", "प्रोफ़ाइल में आपकी जन्मतिथि नहीं है।"));
    }
    if (anniversary) {
      lines.push(L(lang, `Work anniversary ${dayMonth(anniversary.next)} ko ${whenText(anniversary.days, lang)}, ${anniversary.years} saal poore honge.`, `Your work anniversary on ${dayMonth(anniversary.next)} ${whenText(anniversary.days, lang)}, completing ${anniversary.years} year${anniversary.years === 1 ? "" : "s"}.`, `वर्क एनिवर्सरी ${dayMonth(anniversary.next)} को ${whenText(anniversary.days, lang)}, ${anniversary.years} साल पूरे होंगे।`));
      items.push({ label: L(lang, "Next work anniversary", "Next work anniversary", "अगली वर्क एनिवर्सरी"), value: `${dayMonth(anniversary.next)} (${anniversary.years} ${L(lang, "saal", anniversary.years === 1 ? "year" : "years", "साल")})` });
    } else if (!hasJoining) {
      lines.push(L(lang, "Profile me aapki joining date nahi hai.", "Your joining date isn't set in your profile.", "प्रोफ़ाइल में आपकी जॉइनिंग की तारीख नहीं है।"));
    } else {
      lines.push(L(lang, "Aapki pehli work anniversary abhi baaki hai.", "Your first work anniversary is still to come.", "आपकी पहली वर्क एनिवर्सरी अभी बाकी है।"));
    }
    const text = lines.join(" ");
    if (!items.length) return { text };
    return { text, card: { type: "keyvalue", data: { title: L(lang, "My special dates", "My special dates", "मेरी ख़ास तारीखें"), items } } };
  },
};
