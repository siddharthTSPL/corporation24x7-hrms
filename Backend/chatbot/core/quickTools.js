const { parseDateExpr } = require("./dateParser");

const MAX_WORDS = 16;

const FRUSTRATED_RE = /\b(nahi\s+sunta|koi\s+nahi\s+sunta|sunta\s+hi\s+nahi|bakwas|bekaar|bekar|pareshan|tang\s+aa|frustrat\w*|irritat\w*|worst|useless|kab\s+tak|gussa|angry|fed\s+up|thak\s+gaya)\b/i;
const ACTION_RE = /\b(apply|lagao|laga\s*do|lagana|lagani|lagane|lagwa\w*|lena\s+hai|leni\s+hai|chahiye|le\s*lo|book|request\s+kar\w*|cancel|delete|approve|reject|bhej\w*|submit|karni\s+hai|karna\s+hai|kar\s*do|karo|dedo|de\s*do|extend|edit|badlo|badal\w*|change)\b/i;
const LEAVE_WORD = /\b(leave|leaves|chhutti|chhuttiyan|chutti|chuttiyan|chhuti)\b/i;
const QUESTION_MARKERS = /(\?|\b(hai|h|hain|thi|tha|lagi|laga|lagayi|already|applied|check|dekh\w*|batao|bata\w*|any|do\s+i\s+have|is\s+there|have\s+i|hoga|hogi)\b)/i;

// Approval questions and commands are routed here so they don't depend on the LLM.
const APPROVE_CMD_RE = /\b(approve|accept)\s+(?:kar|karo|kardo|kr|kro|krdo|krde|karde|kijiye|kariye)\b|^\s*(?:please\s+)?approve\s+(?!kaise\b)/i;
const REJECT_CMD_RE = /\b(reject|decline)\s+(?:kar|karo|kardo|kr|kro|krdo|krde|karde|kijiye|kariye)\b|^\s*(?:please\s+)?reject\s+(?!kaise\b)/i;
const APPROVAL_LIST_RE = /\b(pending\s+(?:\w+\s+)?approvals?|approvals?\s+(?:\w+\s+)?pending|(?:koi|any|meri|mere|my|show)\s+(?:\w+\s+){0,2}approvals?|approvals?\s+(?:requests?|dikha\w*|hai|h|hain)|approve\s+(?:karne\s+)?(?:ke\s+liye\s+)?(?:requests?|wali)|pending\s+(?:leave|wfh|timesheet|reimbursement)\s+requests?\s+(?:to\s+approve|approve))\b/i;
const APPROVAL_NOT_LIST_RE = /\b(kaise|how|kaha|kahan|flow|setup|policy|meri\s+leave|my\s+leave|offer|training)\b/i;

const ASK = "(?:chahiye|request|apply|lagao|laga\\s*do|lagana|karna|karni|daal\\w*|need|mang\\w*)";
const EXTRA_RULES = [
  ["apply_regularization", /\bregulari[sz]\w*\b.{0,30}\b(?:karni|karna|karo|kar\s*do|chahiye|apply|request)\b|\b(?:apply|request)\b.{0,30}\bregulari[sz]/i],
  ["get_pending_claims", /\b(?:pending\s+(?:bills?|claims?|reimbursements?)|(?:bills?|claims?)\s+(?:approve|approval|dikha\w*|review))\b/i],
  ["get_ticket_status", /\btickets?\b.{0,30}\b(?:status|update|kya\s+hua|kahan\s+tak)\b|\b(?:status|update)\b.{0,20}\btickets?\b/i],
  ["apply_on_duty", new RegExp(`\\bon[\\s-]?duty\\b.*\\b${ASK}\\b|\\b${ASK}\\b.*\\bon[\\s-]?duty\\b`, "i")],
  ["apply_overtime", new RegExp(`\\b(?:overtime|ot)\\b.*\\b${ASK}\\b|\\b${ASK}\\b.*\\bovertime\\b`, "i")],
  ["request_document", new RegExp(`\\b(?:(?:salary|experience|employment|bonafide)\\s+(?:certificate|letter)|address\\s+proof|noc)\\b.*\\b${ASK}\\b|\\b${ASK}\\b.*\\b(?:salary|experience|employment|bonafide)\\s+(?:certificate|letter)\\b`, "i")],
  ["request_asset", /\b(?:naya|nayi|new)\s+(?:laptop|mouse|keyboard|monitor|headset|charger)\b|\b(?:laptop|mouse|keyboard|monitor|headset|charger)\s+(?:chahiye|request)\b/i],
];

const HOLIDAY_RE = /\b(holidays?|holiday\s*list|chhutti\s+list|chutti\s+list|festivals?|tyohar|tyauhar|public\s+holidays?)\b/i;
const HOLIDAY_NOT_LIST_RE = /\b(add|adding|edit|update|change|create|banao|badl\w*|configure|upload|can\s+i|could\s+i|allowed|policy|rules?|sakta|sakti|milta|milegi|milti)\b/i;
const TEAM_WORD_RE = /\bteam\b/i;
const TEAM_TOPIC_RE = /\b(checked|absent|present|late|leaves?|attendance|balance|requests?|pending|approvals?|wfh|calendar)\b/i;
const BALANCE_RES = [
  /\b(leave|leaves|chhutti|chhuttiyan|chutti|chuttiyan)\b.{0,25}\b(balance|bacha|bachi|bachhi|bache|baaki|baki|remaining|left|available|kitni\s+(?:bachi|bachhi|baki|baaki)|kitna\s+(?:bacha|baki|baaki))\b/i,
  /\b(balance|remaining|bachi|bachhi|bacha)\b.{0,20}\b(leave|leaves|chhutti|chutti|el|sl)\b/i,
  /\bleave\s+balance\b/i,
  /\b(el|sl)\s+(balance|kitni|kitna|bachi|bacha|left|remaining)\b/i,
];
const HISTORY_RE = /\b(leave\s+history|leave\s+status|leave\s+requests?|meri\s+(?:saari\s+|sabhi\s+|pichli\s+)leaves?\b|meri\s+leaves\b|pending\s+leaves?|applied\s+leaves?|approved\s+leaves?|rejected\s+leaves?|past\s+leaves?|kitni\s+leaves?\s+(?:li|le\s+chuka|le\s+chuki|use)|leaves?\s+(?:li\s+hain?|taken))\b/i;

const TROUBLE_RE = /\b(nahi|nahin|not|error|problem|issue|galat|wrong|fail\w*|dikh\s+nahi)\b/i;
const PAYSLIP_RE = /\b(payslip|pay\s*slip|salary\s*slip)s?\b/i;
const BREAKUP_RE = /\b(salary\s+break\s*up|break\s*up|salary\s+structure|salary\s+details|salary\s+components?|basic\s+(?:salary|pay)|hra)\b/i;
const DEDUCTION_RE = /\b(deductions?|(?:kitna|kya)\s+kat\w*|kat\w*\s+(?:kitna|kya)|kata|tds|professional\s+tax)\b/i;
const SALARY_DATE_RE = /\b(salary|vetan|tankhwah|tankhah)\b.{0,25}\b(kab|date|credit|aayegi|ayegi|milegi|milti|when)\b|\b(pay\s*day|salary\s+date|pay\s+date)\b/i;
const ANNOUNCE_RE = /\b(announcements?|notice\s*board|company\s+notices?|naya\s+notice)\b/i;
const PENDING_ITEMS_RE = /\b(pending\s+(?:items?|kaam|tasks?|requests?)|mere\s+pending|kya\s+pending|what'?s\s+pending|mera\s+kya\s+pending)\b/i;
const ASSETS_RE = /\b(my\s+assets?|mere\s+assets?|meri\s+assets?|assets?\s+assigned|mere\s+paas\s+(?:kaun|kya).{0,15}assets?|mera\s+laptop)\b/i;
const TIMESHEET_RE = /\b(meri\s+timesheet|my\s+timesheet|timesheet.{0,30}(?:status|approved|approve\w*|pending|kya\s+hua|kahan\s+tak))\b/i;
const HOWTO_RE = /\b(kaise|kaha|kahan|kahaan|kidhar|how|where|badl\w*|change|update|edit|sahi\s+kar\w*|theek|correct|fix)\b/i;
const ATTENDANCE_WORD = /\battendance\b/i;
const TODAY_WORD = /\b(aaj|today|abhi)\b/i;
const SUMMARY_WORDS = /\b(summary|report|history|record|status|detail\w*|kaisi|kaisa|kitne|kitni|count|late|absent|present|half\s*day)\b/i;
const CHECKIN_DONE_RE = /\b(check\s*-?in|checkin|check\s*-?out|checkout)\s+(kiya|hua|hui|ho\s+gaya|kar\s+liya|ho\s+gayi)\b/i;
const MISSING_RE = /\b(missing\s+punch(?:es)?|punch\s+missing|(?:punch|check\s*-?out|check\s*-?in|checkout|checkin)\s+(?:miss|chhoot|choot|bhool)\w*|(?:miss|chhoot|choot|bhool)\w*\s+(?:punch|check\s*-?out|checkout|check\s*-?in|checkin))/i;
const SHIFT_RE = /\b(shift|office\s+timing|office\s+time|duty\s+timing|duty\s+time|work\s+timing|working\s+timing)\b/i;
const WORKING_HOURS_RE = /\b(working\s+hours?|work\s+hours?|hours\s+worked|kitne\s+ghante|kitna\s+kaam|active\s+(?:time|hours?)|kaam\s+kiya|ghante\s+kaam)\b/i;
const BIRTHDAY_RE = /\b(birthday|birth\s*day|janmdin|anniversary)\b/i;
const TEAM_RE = /\b(my\s+team|meri\s+team|mere\s+team|team\s+members?|team\s+me\s+kaun|teammates?|team\s*mates?|who\s+is\s+in\s+my\s+team)\b/i;
const PROFILE_RE = /\b(my\s+profile|meri\s+profile|mera\s+profile|profile\s+dikhao|meri\s+details|my\s+details|mera\s+designation|my\s+designation|mera\s+department|my\s+department|mera\s+(?:doj|joining\s+date)|my\s+(?:doj|date\s+of\s+joining|joining\s+date)|my\s+reporting\s+manager|mera\s+reporting\s+manager|mera\s+manager\s+kaun|who\s+is\s+my\s+manager|(?:meri|my)\s+emp\s*id|(?:meri|mera|my)\s+(?:email|phone|mobile))\b/i;

const SELF_OR_TIME_WORDS =
  "meri|mera|mere|apni|apna|apne|my|me|aaj|kal|parson|is|iss|agle|pichle|pichhle|mahine|mahina|hafte|hafta|week|month|saal|year|din|days?|today|yesterday|tomorrow|last|this|next|office|company|hamari|hamare|hamara|humari|humare|org|organisation|poore|poora|pure|puri|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec";
const PERSONAL_NOUNS = "payslips?|timesheets?|assets?|leaves?|leave\\s+balance|balance|chhutti|chutti|attendance|shift|birthdays?|anniversar\\w*|profile|designation|punch(?:es)?|working\\s+hours";
const NOT_A_NAME = `(?!(?:${SELF_OR_TIME_WORDS}|myself|tomorrow|yesterday|uski|unki)\\b)`;
const OTHER_PERSON_PATTERNS = [
  new RegExp(`\\b${NOT_A_NAME}([a-z]{2,})(?:\\s+(?:ki|ka|ke)\\s+|'s\\s+)(?:${PERSONAL_NOUNS})\\b`, "i"),
  new RegExp(`\\b(team|sabki|sabka|sabhi|everyone|everybody|employees?|staff|colleagues?|uski|uska|unki|unka|iski|iska|his|her|their|manager\\s+ki|manager\\s+ka)\\b.{0,25}\\b(${PERSONAL_NOUNS}|present|absent|late)\\b`, "i"),
  new RegExp(`\\b(?:leave\\s+balance|leaves?\\s+history|balance|attendance|payslip)\\s+(?:of|for)\\s+${NOT_A_NAME}[a-z]{2,}`, "i"),
  new RegExp(`\\bleaves?\\s+of\\s+${NOT_A_NAME}[a-z]{2,}`, "i"),
  /\b(does|did|has|is|was)\s+(?!(?:i|it|the|there|my|any|a)\b)[a-z]{2,}\s+(have|had|taken|take|applied|apply|left|present|absent|late)\b/i,
  /\b(kaun|kon|kiska|kiski|kiske|who|whose)\b.{0,20}\b(late|absent|present|leave\s+(?:par|pe)|on\s+leave|birthday|anniversary|wfh)\b/i,
];

const wordCount = (text) => String(text || "").trim().split(/\s+/).filter(Boolean).length;

const mentionsOtherPerson = (text) => OTHER_PERSON_PATTERNS.some((re) => re.test(String(text || "")));

const quickTool = (text, { now = new Date() } = {}) => {
  const s = String(text || "").trim();
  if (!s || wordCount(s) > MAX_WORDS) return null;
  if (!APPROVAL_NOT_LIST_RE.test(s)) {
    if (APPROVE_CMD_RE.test(s)) return { tool: "approve_request", reason: "approve_words" };
    if (REJECT_CMD_RE.test(s)) return { tool: "reject_request", reason: "reject_words" };
    if (APPROVAL_LIST_RE.test(s)) return { tool: "get_pending_approvals", reason: "approval_list_words" };
  }
  const extra = !APPROVAL_NOT_LIST_RE.test(s) && EXTRA_RULES.find(([, re]) => re.test(s) && !/\b(kaise|how|kaha|kahan|policy)\b/i.test(s));
  if (extra) return { tool: extra[0], reason: "request_words" };
  if (FRUSTRATED_RE.test(s)) return null;
  if (ACTION_RE.test(s)) return null;
  if (mentionsOtherPerson(s)) return null;
  if (TEAM_TOPIC_RE.test(s) && TEAM_WORD_RE.test(s)) return null;

  if (HOLIDAY_RE.test(s) && !/\bleave\s+policy\b/i.test(s) && !HOLIDAY_NOT_LIST_RE.test(s)) return { tool: "get_holidays", reason: "holiday_words" };
  if (BALANCE_RES.some((re) => re.test(s))) return { tool: "get_leave_balance", reason: "balance_words" };
  if (LEAVE_WORD.test(s) && QUESTION_MARKERS.test(s)) {
    const parsed = parseDateExpr(s, { now });
    if (parsed.ok || parsed.reason === "invalid_date") return { tool: "check_leave_on_date", reason: "leave_on_date" };
  }
  if (HISTORY_RE.test(s)) return { tool: "get_leave_history", reason: "history_words" };

  if (HOWTO_RE.test(s)) return null;
  if (MISSING_RE.test(s)) return { tool: "get_missing_punches", reason: "missing_punch_words" };
  if (SHIFT_RE.test(s)) return { tool: "get_shift_timing", reason: "shift_words" };
  if (WORKING_HOURS_RE.test(s)) return { tool: "get_working_hours", reason: "working_hours_words" };
  if (BIRTHDAY_RE.test(s)) return { tool: "get_birthdays_anniversaries", reason: "birthday_words" };
  if (TEAM_RE.test(s)) return { tool: "get_team_members", reason: "team_words" };
  if (PROFILE_RE.test(s)) return { tool: "get_my_profile", reason: "profile_words" };
  if (PAYSLIP_RE.test(s) && !TROUBLE_RE.test(s)) return { tool: "get_payslip", reason: "payslip_words" };
  if (BREAKUP_RE.test(s)) return { tool: "get_salary_breakup", reason: "breakup_words" };
  if (DEDUCTION_RE.test(s)) return { tool: "get_deductions_summary", reason: "deduction_words" };
  if (SALARY_DATE_RE.test(s)) return { tool: "get_salary_date", reason: "salary_date_words" };
  if (ANNOUNCE_RE.test(s)) return { tool: "get_announcements", reason: "announcement_words" };
  if (PENDING_ITEMS_RE.test(s)) return { tool: "get_pending_items", reason: "pending_items_words" };
  if (ASSETS_RE.test(s)) return { tool: "get_my_assets", reason: "asset_words" };
  if (TIMESHEET_RE.test(s)) return { tool: "get_timesheet_status", reason: "timesheet_words" };
  if (CHECKIN_DONE_RE.test(s)) return { tool: "get_today_attendance", reason: "checkin_status_words" };
  if (ATTENDANCE_WORD.test(s)) {
    if (TODAY_WORD.test(s)) return { tool: "get_today_attendance", reason: "attendance_today" };
    const parsed = parseDateExpr(s, { now });
    if (SUMMARY_WORDS.test(s) || parsed.ok || parsed.reason === "invalid_date") return { tool: "get_attendance_summary", reason: "attendance_summary" };
  }
  return null;
};

module.exports = { quickTool, mentionsOtherPerson, FRUSTRATED_RE, ACTION_RE };
