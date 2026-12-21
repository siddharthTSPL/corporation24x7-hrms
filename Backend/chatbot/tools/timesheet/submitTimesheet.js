const { z, reject } = require("../leave/writeCommon");
const { nowFrom } = require("../leave/common");
const { pickDates } = require("../leave/writeExtract");
const { accessFrom } = require("../access");
const { minutesText } = require("../attendance/text");
const { istTodayKey, addDays } = require("../../core/dateParser");
const { getDefaultWriter } = require("./timesheetWriter");
const { mondayOf, weekRange, statusText, approverText } = require("./text");
const { L } = require("../i18n");

const writerFrom = (deps) => (deps && deps.timesheetWriter) || getDefaultWriter();
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const LAST_WEEK_RE = /\b(pichle|pichhle|pichla|pichhla|last|previous|prev)\b.{0,12}\b(week|hafte|hafta|saptah)\b|पिछले\s*(हफ़्ते|हफ्ते|सप्ताह)/i;
const THIS_WEEK_RE = /\b(is|this|current|chalu)\b.{0,6}\b(week|hafte|hafta)\b|इस\s*(हफ़्ते|हफ्ते|सप्ताह)/i;

const noAccess = () => reject("ROLE_NOT_ALLOWED", "Timesheet aapke account ya organisation ke plan me available nahi hai. Zarurat ho to apne admin se baat kijiye.", "Timesheet isn't available for your account or your organisation's plan. Please talk to your admin if you need it.", "टाइमशीट आपके अकाउंट या ऑर्गनाइज़ेशन के प्लान में उपलब्ध नहीं है। ज़रूरत हो तो अपने एडमिन से बात कीजिए।");

const noDrafts = (weekKey, existingStatus, lastWeekHasDrafts) => {
  const range = weekRange(weekKey);
  if (lastWeekHasDrafts) {
    return reject("VALIDATION_FAILED", `Is hafte (${range}) me submit karne layak draft hours nahi hain, par pichle hafte ke draft hours hain. 'pichle hafte ka timesheet submit karo' bolkar submit kar sakte hain.`, `There are no draft hours to submit for this week (${range}), but last week has draft hours. Say 'submit last week's timesheet' to submit those.`, `इस हफ़्ते (${range}) सबमिट करने लायक ड्राफ्ट घंटे नहीं हैं, पर पिछले हफ़्ते के ड्राफ्ट घंटे हैं। 'पिछले हफ़्ते की टाइमशीट सबमिट करो' बोलकर सबमिट कर सकते हैं।`);
  }
  const already = existingStatus && existingStatus !== "draft" ? ` Is hafte ki timesheet abhi ${statusText(existingStatus, "hinglish")} hai.` : "";
  const alreadyEn = existingStatus && existingStatus !== "draft" ? ` This week's timesheet is currently: ${statusText(existingStatus, "english")}.` : "";
  const alreadyHi = existingStatus && existingStatus !== "draft" ? ` इस हफ़्ते की टाइमशीट अभी: ${statusText(existingStatus, "hindi")}।` : "";
  return reject("VALIDATION_FAILED", `${range} ke liye submit karne layak draft hours nahi mile.${already} Pehle app me Timesheet > My Work me hours log kijiye.`, `I couldn't find draft hours to submit for ${range}.${alreadyEn} Please log your hours first in the app under Timesheet > My Work.`, `${range} के लिए सबमिट करने लायक ड्राफ्ट घंटे नहीं मिले।${alreadyHi} पहले ऐप में Timesheet > My Work में घंटे लॉग कीजिए।`);
};

module.exports = {
  name: "submit_timesheet",
  description: "Submits the user's own draft time logs for this week or last week as a timesheet for approval, after they confirm. It does not fill or change hours; those are logged in the app.",
  roles: ["employee", "manager", "admin"],
  params: z.object({ weekStart: dateKey.optional(), dateInvalid: z.boolean().optional() }).strict(),
  required: [],
  askFor: {},
  risk: "write",
  confirm: true,
  extract: (text, ctx) => {
    const s = String(text || "");
    const thisMonday = mondayOf(istTodayKey(nowFrom(ctx)));
    if (LAST_WEEK_RE.test(s)) return { weekStart: addDays(thisMonday, -7) };
    if (THIS_WEEK_RE.test(s)) return { weekStart: thisMonday };
    const d = pickDates(s, ctx, { single: true });
    if (d.dateInvalid) return { dateInvalid: true };
    return d.startDate ? { weekStart: mondayOf(d.startDate) } : {};
  },
  validate: async (ctx, p, deps) => {
    const access = accessFrom(deps);
    const [perm, plan] = await Promise.all([access.permission(ctx, "timesheet.can_access", { legacyDefault: true }), access.plan(ctx)]);
    if (!perm || !plan) return noAccess();
    if (p.dateInvalid) return reject("VALIDATION_FAILED", "Ye date sahi nahi lag rahi. Dobara likhiye, jaise 'is hafte' ya 'pichle hafte'.", "That date doesn't look valid. Please try again, e.g. 'this week' or 'last week'.", "यह तारीख सही नहीं लग रही। दोबारा लिखिए, जैसे 'इस हफ़्ते' या 'पिछले हफ़्ते'।");

    const thisMonday = mondayOf(istTodayKey(nowFrom(ctx)));
    const lastMonday = addDays(thisMonday, -7);
    const weekKey = p.weekStart ? mondayOf(p.weekStart) : thisMonday;

    if (weekKey > thisMonday) return reject("VALIDATION_FAILED", "Aane wale hafte ka timesheet abhi submit nahi ho sakta.", "A future week's timesheet can't be submitted yet.", "आने वाले हफ़्ते की टाइमशीट अभी सबमिट नहीं हो सकती।");
    if (weekKey < lastMonday) return reject("VALIDATION_FAILED", "Chatbot se sirf is hafte ya pichle hafte ka timesheet submit hota hai. Purane hafte ke liye app me Timesheet use kijiye.", "Only this week's or last week's timesheet can be submitted through the chatbot. For older weeks please use Timesheet in the app.", "चैटबॉट से सिर्फ़ इस हफ़्ते या पिछले हफ़्ते की टाइमशीट सबमिट होती है। पुराने हफ़्ते के लिए ऐप में Timesheet इस्तेमाल कीजिए।");

    const writer = writerFrom(deps);
    const state = await writer.weekState(ctx, weekKey);
    if (!state.draftCount || state.totalMinutes <= 0) {
      let lastWeekHasDrafts = false;
      if (!p.weekStart && weekKey === thisMonday) {
        const last = await writer.weekState(ctx, lastMonday);
        lastWeekHasDrafts = last.draftCount > 0 && last.totalMinutes > 0;
      }
      return noDrafts(weekKey, state.existingStatus, lastWeekHasDrafts);
    }

    let mode = "new";
    if (state.existingStatus === "approved") mode = "resubmit";
    else if (state.existingStatus && state.existingStatus !== "draft" && state.existingStatus !== "rejected") mode = "merge";

    const routing = await writer.getRouting(ctx);
    return {
      ok: true,
      data: {
        weekKey,
        draftCount: state.draftCount,
        totalMinutes: state.totalMinutes,
        overtimeMinutes: state.overtimeMinutes,
        existingStatus: state.existingStatus,
        mode,
        routeStatus: routing ? routing.status : "approved",
        key: `${weekKey}|${state.draftCount}|${state.totalMinutes}|${state.existingStatus || ""}`,
      },
    };
  },
  confirmDetails: (ctx, p, lang, data) => {
    const lines = [
      { label: L(lang, "Week", "Week", "हफ़्ता"), value: weekRange(data.weekKey) },
      { label: L(lang, "Entries", "Entries", "एंट्रियाँ"), value: String(data.draftCount) },
      { label: L(lang, "Hours", "Hours", "घंटे"), value: minutesText(data.totalMinutes, lang) },
    ];
    if (data.overtimeMinutes > 0) lines.push({ label: L(lang, "Overtime", "Overtime", "ओवरटाइम"), value: minutesText(data.overtimeMinutes, lang) });
    lines.push({ label: L(lang, "Goes to", "Goes to", "किसके पास जाएगी"), value: data.mode === "merge" ? L(lang, "Wahi approver (pehle se pending)", "The same approver (already pending)", "वही अप्रूवर (पहले से लंबित)") : approverText(data.routeStatus, lang) });
    if (data.mode === "merge") lines.push({ label: L(lang, "Note", "Note", "ध्यान दें"), value: L(lang, "Is hafte ki timesheet pehle se submit hai; ye naye entries usi me jud jayengi.", "This week's timesheet is already submitted; these new entries will be added to it.", "इस हफ़्ते की टाइमशीट पहले से सबमिट है; ये नई एंट्रियाँ उसी में जुड़ जाएँगी।") });
    if (data.mode === "resubmit") lines.push({ label: L(lang, "Note", "Note", "ध्यान दें"), value: L(lang, "Ye hafta approved tha; naye entries ke saath dobara approval ke liye jayega.", "This week was approved; with the new entries it will go for approval again.", "यह हफ़्ता अप्रूव्ड था; नई एंट्रियों के साथ दोबारा अप्रूवल के लिए जाएगा।") });
    return { title: L(lang, "Timesheet submit karni hai?", "Submit this timesheet?", "टाइमशीट सबमिट करनी है?"), details: lines };
  },
  execute: async (ctx, p, deps) => {
    const v = deps.validated;
    const res = await writerFrom(deps).submitWeek(ctx, v.weekKey);
    if (!res.ok) {
      return { ok: false, code: res.code || "NOT_FOUND", message: { hinglish: "Timesheet submit nahi ho payi. Please app me Timesheet se try kijiye.", english: "I couldn't submit the timesheet. Please try from Timesheet in the app.", hindi: "टाइमशीट सबमिट नहीं हो पाई। कृपया ऐप में Timesheet से कोशिश कीजिए।" } };
    }
    return { ok: true, data: { timesheet: res.timesheet } };
  },
  format: (result, lang) => {
    const t = result.data.timesheet;
    const range = weekRange(t.weekKey);
    const status = statusText(t.status, lang);
    const text = t.status === "approved"
      ? L(lang, `Aapki ${range} ki timesheet submit ho gayi aur approved hai (koi approver set nahi tha).`, `Your timesheet for ${range} has been submitted and is approved (no approver is set).`, `आपकी ${range} की टाइमशीट सबमिट हो गई और अप्रूव्ड है (कोई अप्रूवर सेट नहीं था)।`)
      : L(lang, `Aapki ${range} ki timesheet submit ho gayi. Ab approval ka intezaar hai, decision par notification milega.`, `Your timesheet for ${range} has been submitted. It is waiting for approval; you'll be notified of the decision.`, `आपकी ${range} की टाइमशीट सबमिट हो गई। अब अप्रूवल का इंतज़ार है, फ़ैसले पर नोटिफ़िकेशन मिलेगा।`);
    const items = [
      { label: L(lang, "Week", "Week", "हफ़्ता"), value: range },
      { label: L(lang, "Total hours", "Total hours", "कुल घंटे"), value: minutesText(t.totalMinutes, lang) },
      { label: L(lang, "Entries added", "Entries added", "जुड़ी एंट्रियाँ"), value: String(t.entriesAdded) },
      { label: L(lang, "Status", "Status", "स्थिति"), value: status },
    ];
    if (t.overtimeMinutes > 0) items.splice(2, 0, { label: L(lang, "Overtime", "Overtime", "ओवरटाइम"), value: minutesText(t.overtimeMinutes, lang) });
    return { text, card: { type: "keyvalue", data: { title: L(lang, "Timesheet submitted", "Timesheet submitted", "टाइमशीट सबमिट"), items } } };
  },
};
