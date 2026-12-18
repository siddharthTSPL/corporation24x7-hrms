const config = require("../../config/env");
const { z, nowFrom, repoFrom: leaveRepoFrom, mapTypeToBucket } = require("./common");
const { accessFrom } = require("../access");
const { getDefaultWriter } = require("./leaveWriter");
const { buildBalances } = require("./balance");
const { typeLabel, statusLabel, daysText } = require("./text");
const { istTodayKey, diffDays, formatKey, dayNameOf } = require("../../core/dateParser");
const { L } = require("../i18n");

const writerFrom = (deps) => (deps && deps.leaveWriter) || getDefaultWriter();

const reject = (code, hinglish, english, hindi, extra = {}) => ({ ok: false, code, message: { hinglish, english, hindi }, ...extra });

const sanitizeReason = (value) =>
  String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);

const reasonProblem = (reason) => {
  if (reason.length < 3) return reject("VALIDATION_FAILED", "Reason thoda detail me likhiye (kam se kam 3 akshar).", "Please give a slightly longer reason (at least 3 characters).", "कारण थोड़ा विस्तार से लिखिए (कम से कम 3 अक्षर)।", { askAgain: true, askKey: "reason" });
  return null;
};

const dateLabel = (key) => `${formatKey(key, { withDay: false })} (${dayNameOf(key).slice(0, 3)})`;

const existingText = (x, lang) => `${typeLabel(x.leaveType, lang)}, ${dateLabel(x.startKey)}${x.endKey !== x.startKey ? ` - ${dateLabel(x.endKey)}` : ""}, ${statusLabel(x.status, lang)}`;

const validateLeaveRequest = async (ctx, p, deps, { half = false } = {}) => {
  const access = accessFrom(deps);
  const allowed = await access.permission(ctx, "leave.can_apply_leave", { legacyDefault: true });
  if (!allowed) {
    return reject("ROLE_NOT_ALLOWED", "Aapke account ko leave apply karne ki permission nahi hai. Admin se baat kijiye.", "Your account doesn't have permission to apply for leave. Please talk to your admin.", "आपके अकाउंट को छुट्टी अप्लाई करने की परमिशन नहीं है। एडमिन से बात कीजिए।");
  }

  const reason = sanitizeReason(p.reason);
  const bad = reasonProblem(reason);
  if (bad) return bad;

  const startKey = p.startDate;
  const endKey = half ? p.startDate : p.endDate || p.startDate;
  const today = istTodayKey(nowFrom(ctx));
  const type = p.leaveType;

  if (endKey < startKey) return reject("VALIDATION_FAILED", "End date start date se pehle nahi ho sakti.", "The end date can't be before the start date.", "अंतिम तारीख शुरू की तारीख से पहले नहीं हो सकती।");
  if (startKey < today) return reject("PAST_DATE", `${dateLabel(startKey)} beet chuki hai. Aaj ya aage ki date batayiye.`, `${dateLabel(startKey)} has already passed. Please give today's or a future date.`, `${dateLabel(startKey)} बीत चुकी है। आज या आगे की तारीख बताइए।`, { askAgain: true, askKey: "startDate" });

  const days = diffDays(startKey, endKey) + 1;
  if (days > config.leave.maxDaysPerRequest) {
    return reject("VALIDATION_FAILED", `Ek baar me maximum ${config.leave.maxDaysPerRequest} din ki leave chatbot se apply hoti hai. Lambi leave ke liye app use kijiye.`, `Leave of more than ${config.leave.maxDaysPerRequest} days can't be applied through the chatbot. Please use the app.`, `${config.leave.maxDaysPerRequest} दिन से लंबी छुट्टी चैटबॉट से अप्लाई नहीं होती। कृपया ऐप इस्तेमाल कीजिए।`);
  }

  const bucket = mapTypeToBucket(type);
  if (bucket === "el" && config.leave.minNoticeDaysEl > 0 && diffDays(today, startKey) < config.leave.minNoticeDaysEl) {
    const n = config.leave.minNoticeDaysEl;
    return reject("VALIDATION_FAILED", `EL ke liye kam se kam ${n} din pehle apply karna hota hai.`, `Earned leave needs at least ${n} days' notice.`, `EL के लिए कम से कम ${n} दिन पहले अप्लाई करना होता है।`);
  }

  const writer = writerFrom(deps);
  const applicant = await writer.getApplicant(ctx);
  if (!applicant) return reject("NOT_FOUND", "Aapki profile nahi mili. Please HR se sampark kijiye.", "I couldn't find your profile. Please contact HR.", "आपकी प्रोफ़ाइल नहीं मिली। कृपया HR से संपर्क करें।");
  const routing = await writer.getRouting(ctx);
  if (!applicant.Under_manager && !routing) {
    return reject("VALIDATION_FAILED", "Aapke liye reporting manager assign nahi hai, isliye leave apply nahi ho sakti. HR se baat kijiye.", "No reporting manager is assigned to you, so leave can't be applied. Please talk to HR.", "आपके लिए रिपोर्टिंग मैनेजर असाइन नहीं है, इसलिए छुट्टी अप्लाई नहीं हो सकती। HR से बात कीजिए।");
  }
  if (type === "ml" && (applicant.gender !== "female" || applicant.marital_status !== "married")) {
    return reject("VALIDATION_FAILED", "Aap maternity leave ke liye eligible nahi hain.", "You're not eligible for maternity leave.", "आप मातृत्व अवकाश के लिए पात्र नहीं हैं।");
  }
  if (type === "pl" && (applicant.gender !== "male" || applicant.marital_status !== "married")) {
    return reject("VALIDATION_FAILED", "Aap paternity leave ke liye eligible nahi hain.", "You're not eligible for paternity leave.", "आप पैटरनिटी लीव के लिए पात्र नहीं हैं।");
  }
  if (bucket === "sl" && !half && days > 4) {
    return reject("VALIDATION_FAILED", "4 din se zyada ki Sick Leave ke liye medical document zaroori hai, jo chat se upload nahi hota. Please app se apply kijiye.", "Sick leave of more than 4 days needs a medical document, which can't be uploaded in chat. Please apply from the app.", "4 दिन से ज़्यादा की सिक लीव के लिए मेडिकल डॉक्यूमेंट ज़रूरी है, जो चैट से अपलोड नहीं होता। कृपया ऐप से अप्लाई कीजिए।");
  }

  const leaveRepo = leaveRepoFrom(deps);
  const dayTypes = await leaveRepo.getDayTypes(ctx, startKey, endKey);
  for (const key of new Set([startKey, endKey])) {
    const info = dayTypes[key];
    if (info && info.type === "holiday") {
      return reject("HOLIDAY", `${dateLabel(key)} ko holiday hai${info.name ? ` (${info.name})` : ""}, us din leave ki zarurat nahi.`, `${dateLabel(key)} is a holiday${info.name ? ` (${info.name})` : ""}, so no leave is needed.`, `${dateLabel(key)} को अवकाश है${info.name ? ` (${info.name})` : ""}, उस दिन छुट्टी की ज़रूरत नहीं।`, (half || key === startKey ? { askAgain: true, askKey: "startDate" } : {}));
    }
    if (info && info.type === "week_off") {
      return reject("HOLIDAY", `${dateLabel(key)} ko aapka week off hai, us din leave ki zarurat nahi.`, `${dateLabel(key)} is your week off, so no leave is needed.`, `${dateLabel(key)} को आपका साप्ताहिक अवकाश है, उस दिन छुट्टी की ज़रूरत नहीं।`, (half || key === startKey ? { askAgain: true, askKey: "startDate" } : {}));
    }
  }

  const [overlaps, wfh] = await Promise.all([leaveRepo.findOverlapping(ctx, startKey, endKey), leaveRepo.findWfh(ctx, startKey, endKey)]);
  if (overlaps.length) {
    const x = overlaps[0];
    return reject("OVERLAP", `In dates par aapki leave pehle se hai: ${existingText(x, "hinglish")}.`, `You already have leave on these dates: ${existingText(x, "english")}.`, `इन तारीखों पर आपकी छुट्टी पहले से है: ${existingText(x, "hindi")}।`);
  }
  if (wfh.length) {
    const x = wfh[0];
    const range = `${dateLabel(x.startKey)}${x.endKey !== x.startKey ? ` - ${dateLabel(x.endKey)}` : ""}`;
    return reject("OVERLAP", `In dates par aapki Work From Home request pehle se hai: ${range} (${statusLabel(x.status, "hinglish")}).`, `You already have a Work From Home request on these dates: ${range} (${statusLabel(x.status, "english")}).`, `इन तारीखों पर आपकी वर्क फ्रॉम होम रिक्वेस्ट पहले से है: ${range} (${statusLabel(x.status, "hindi")})।`);
  }

  const needed = half ? 0.5 : days;
  let balanceBefore = null;
  if (type !== "lwp" && type !== "comp_off") {
    const doc = await leaveRepo.getBalance(ctx);
    if (!doc) return reject("NOT_FOUND", "Aapka leave balance record nahi mila. Please HR se sampark kijiye.", "I couldn't find your leave balance record. Please contact HR.", "आपका लीव बैलेंस रिकॉर्ड नहीं मिला। कृपया HR से संपर्क करें।");
    const b = buildBalances(doc);
    balanceBefore = bucket === "el" ? b.el.available : bucket === "sl" ? b.sl.available : bucket === "ml" ? b.ml : bucket === "pl" ? b.pl : 0;
    if (needed > balanceBefore) {
      return reject(
        "INSUFFICIENT_BALANCE",
        `${typeLabel(type, "hinglish")} ka balance kam hai: ${daysText(balanceBefore, "hinglish")} bache hain, aap ${daysText(needed, "hinglish")} maang rahe hain. Chahein to LWP (unpaid) leave apply kar sakte hain.`,
        `Not enough ${typeLabel(type, "english")} balance: ${daysText(balanceBefore, "english")} left, you asked for ${daysText(needed, "english")}. You can apply for LWP (unpaid) leave instead.`,
        `${typeLabel(type, "hindi")} का बैलेंस कम है: ${daysText(balanceBefore, "hindi")} बचे हैं, आप ${daysText(needed, "hindi")} माँग रहे हैं। चाहें तो LWP (बिना वेतन) छुट्टी अप्लाई कर सकते हैं।`,
      );
    }
  }

  return { ok: true, data: { startKey, endKey, days, needed, reason, balanceBefore, balanceAfter: balanceBefore === null ? null : Math.round((balanceBefore - needed) * 100) / 100, routedTo: routing ? "admin" : "manager" } };
};

const buildDetails = (p, data, lang) => {
  const range = data.startKey === data.endKey ? dateLabel(data.startKey) : null;
  const lines = [
    { label: L(lang, "Leave type", "Leave type", "छुट्टी का प्रकार"), value: typeLabel(p.leaveType, lang) },
    ...(range
      ? [{ label: L(lang, "Date", "Date", "तारीख"), value: range }]
      : [{ label: L(lang, "From", "From", "से"), value: dateLabel(data.startKey) }, { label: L(lang, "To", "To", "तक"), value: dateLabel(data.endKey) }]),
    { label: L(lang, "Days", "Days", "दिन"), value: daysText(data.needed, lang) },
    { label: L(lang, "Reason", "Reason", "कारण"), value: data.reason },
    { label: L(lang, "Goes to", "Goes to", "किसके पास जाएगी"), value: data.routedTo === "admin" ? L(lang, "Approving admin(s)", "Approving admin(s)", "अप्रूविंग एडमिन") : L(lang, "Your reporting manager", "Your reporting manager", "आपके रिपोर्टिंग मैनेजर") },
  ];
  if (data.balanceBefore !== null) lines.push({ label: L(lang, "Balance after", "Balance after", "बाद में बैलेंस"), value: daysText(data.balanceAfter, lang) });
  return lines;
};

const formatCreated = (result, lang) => {
  const l = result.data.leave;
  const pendingWho = l.routedTo === "admin" ? L(lang, "admin approval", "admin approval", "एडमिन अप्रूवल") : L(lang, "manager approval", "manager approval", "मैनेजर अप्रूवल");
  const when = l.startKey === l.endKey ? dateLabel(l.startKey) : `${dateLabel(l.startKey)} - ${dateLabel(l.endKey)}`;
  const text = L(
    lang,
    `Aapki ${typeLabel(l.leaveType, lang)} request submit ho gayi: ${when}. Ab ${pendingWho} ka intezaar hai, decision par notification milega.`,
    `Your ${typeLabel(l.leaveType, lang)} request has been submitted for ${when}. It is waiting for ${pendingWho}; you'll be notified of the decision.`,
    `आपकी ${typeLabel(l.leaveType, lang)} रिक्वेस्ट ${when} के लिए सबमिट हो गई। अब ${pendingWho} का इंतज़ार है, फ़ैसले पर नोटिफ़िकेशन मिलेगा।`,
  );
  const items = [
    { label: L(lang, "Leave type", "Leave type", "छुट्टी का प्रकार"), value: typeLabel(l.leaveType, lang) },
    { label: L(lang, "Dates", "Dates", "तारीखें"), value: when },
    { label: L(lang, "Days", "Days", "दिन"), value: daysText(result.data.counted, lang) },
    { label: L(lang, "Status", "Status", "स्थिति"), value: statusLabel(l.status, lang) },
  ];
  return { text, card: { type: "keyvalue", data: { title: L(lang, "Leave request submitted", "Leave request submitted", "छुट्टी रिक्वेस्ट सबमिट"), items } } };
};

module.exports = { z, writerFrom, reject, sanitizeReason, validateLeaveRequest, buildDetails, formatCreated, dateLabel, existingText };
