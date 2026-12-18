const { istTodayKey, addDays, diffDays } = require("../../core/dateParser");
const { nowFrom } = require("./common");

const MAX_SUMMARY_DAYS = 62;

const monthStartKey = (todayKey) => `${todayKey.slice(0, 7)}-01`;

const futureMessage = {
  hinglish: "Ye date abhi aayi nahi hai, to attendance record bhi nahi hai. Aaj ya pichli date poochiye.",
  english: "That date hasn't come yet, so there's no attendance record. Please ask about today or an earlier date.",
  hindi: "यह तारीख अभी आई नहीं है, इसलिए अटेंडेंस रिकॉर्ड नहीं है। आज या पिछली तारीख पूछिए।",
};

const badRangeMessage = {
  hinglish: "End date start date se pehle nahi ho sakti. Dobara batayiye.",
  english: "The end date can't be before the start date. Please try again.",
  hindi: "अंतिम तारीख शुरू की तारीख से पहले नहीं हो सकती। दोबारा बताइए।",
};

const tooLongMessage = {
  hinglish: "Ek baar me maximum 2 mahine (62 din) ki attendance dikha sakta hoon. Chhota period batayiye.",
  english: "I can show at most 2 months (62 days) of attendance at a time. Please choose a shorter period.",
  hindi: "एक बार में अधिकतम 2 महीने (62 दिन) की अटेंडेंस दिखा सकता हूँ। छोटा समय बताइए।",
};

const invalidDateMessage = {
  hinglish: "Ye date sahi nahi lag rahi. Dobara likhiye, jaise: '15 Dec' ya 'is mahine'.",
  english: "That date doesn't look valid. Please try again, for example: '15 Dec' or 'this month'.",
  hindi: "यह तारीख सही नहीं लग रही। दोबारा लिखिए, जैसे: '15 Dec' या 'इस महीने'।",
};

const checkRange = (p, ctx, { maxDays = MAX_SUMMARY_DAYS } = {}) => {
  const today = istTodayKey(nowFrom(ctx));
  if (p.dateInvalid) return { ok: false, code: "VALIDATION_FAILED", message: invalidDateMessage };
  if (p.startDate && p.endDate && p.endDate < p.startDate) return { ok: false, code: "VALIDATION_FAILED", message: badRangeMessage };
  if (p.startDate && p.startDate > today) return { ok: false, code: "VALIDATION_FAILED", message: futureMessage };
  if (p.startDate) {
    const end = p.endDate && p.endDate < today ? p.endDate : today;
    if (diffDays(p.startDate, end) + 1 > maxDays) return { ok: false, code: "VALIDATION_FAILED", message: tooLongMessage };
  }
  return { ok: true };
};

const resolveRange = (p, ctx, { defaultFrom = "month", defaultTo = "today" } = {}) => {
  const today = istTodayKey(nowFrom(ctx));
  const from = p.startDate || (defaultFrom === "today" ? today : monthStartKey(today));
  let to = p.endDate || (p.startDate ? p.startDate : defaultTo === "yesterday" ? addDays(today, -1) : today);
  if (to > today) to = today;
  return { today, from, to };
};

module.exports = { MAX_SUMMARY_DAYS, monthStartKey, checkRange, resolveRange };
