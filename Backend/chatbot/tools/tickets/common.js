const { L } = require("../i18n");

const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

const sanitizeText = (value, max) =>
  String(value || "")
    .replace(CONTROL_RE, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, " ")
    .trim()
    .slice(0, max);

const normalizeTitle = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const CATEGORY_LABELS = {
  manager_behavior: { hinglish: "Manager ka vyavhaar", english: "Manager behaviour", hindi: "मैनेजर का व्यवहार" },
  colleague_behavior: { hinglish: "Colleague ka vyavhaar", english: "Colleague behaviour", hindi: "सहकर्मी का व्यवहार" },
  policy_violation: { hinglish: "Policy ka ullanghan", english: "Policy violation", hindi: "पॉलिसी का उल्लंघन" },
  compensation_issue: { hinglish: "Salary / compensation", english: "Salary / compensation", hindi: "वेतन / मुआवज़ा" },
  workload_stress: { hinglish: "Workload / stress", english: "Workload / stress", hindi: "वर्कलोड / तनाव" },
  unfair_treatment: { hinglish: "Unfair treatment", english: "Unfair treatment", hindi: "अनुचित व्यवहार" },
  technology_tools: { hinglish: "Technology / tools", english: "Technology / tools", hindi: "टेक्नोलॉजी / टूल्स" },
  benefits_perks: { hinglish: "Benefits / perks", english: "Benefits / perks", hindi: "बेनिफ़िट्स / सुविधाएँ" },
  process_improvement: { hinglish: "Process me sudhar", english: "Process improvement", hindi: "प्रक्रिया में सुधार" },
  policy_feedback: { hinglish: "Policy feedback", english: "Policy feedback", hindi: "पॉलिसी फ़ीडबैक" },
  culture_diversity: { hinglish: "Culture / diversity", english: "Culture / diversity", hindi: "कल्चर / विविधता" },
  training_development: { hinglish: "Training / development", english: "Training / development", hindi: "ट्रेनिंग / डेवलपमेंट" },
  other: { hinglish: "Other", english: "Other", hindi: "अन्य" },
};

const TYPE_LABELS = {
  complaint: { hinglish: "Complaint / issue", english: "Complaint / issue", hindi: "शिकायत / समस्या" },
  suggestion: { hinglish: "Suggestion", english: "Suggestion", hindi: "सुझाव" },
  grievance: { hinglish: "Grievance", english: "Grievance", hindi: "शिकायत (ग्रीवेंस)" },
};

const STATUS_LABELS = {
  open: { hinglish: "Open", english: "Open", hindi: "खुला" },
  acknowledged: { hinglish: "Acknowledged", english: "Acknowledged", hindi: "स्वीकार किया गया" },
  under_review: { hinglish: "Under review", english: "Under review", hindi: "समीक्षा में" },
};

const KIND_CATEGORIES = {
  complaint: ["manager_behavior", "colleague_behavior", "policy_violation", "compensation_issue", "workload_stress", "unfair_treatment", "technology_tools", "benefits_perks", "other"],
  suggestion: ["process_improvement", "technology_tools", "policy_feedback", "culture_diversity", "benefits_perks", "training_development", "other"],
  grievance: ["compensation_issue", "workload_stress", "unfair_treatment", "manager_behavior", "colleague_behavior", "policy_violation", "other"],
};

const ALL_CATEGORIES = Object.keys(CATEGORY_LABELS);

const OPEN_STATUSES = ["open", "acknowledged", "under_review", "action_taken", "reopened"];

const CATEGORY_RULES = [
  ["technology_tools", /\b(laptop|computer|pc|wifi|wi-fi|internet|network|vpn|software|portal|printer|keyboard|mouse|monitor|tools?|system|login|technology|tech|net)\b|टेक्नोलॉजी|कंप्यूटर|लैपटॉप|इंटरनेट/i],
  ["compensation_issue", /\b(salary|payroll|bonus|increment|hike|compensation|pay|stipend|paisa|paise|tankhwah|tanakhwah|vetan)\b|वेतन|तनख़?्वाह|सैलरी/i],
  ["workload_stress", /\b(workload|overwork(ed)?|overtime|stress|pressure|burnout|deadlines?|bojh|thakan|tension)\b|वर्कलोड|तनाव|दबाव|बोझ/i],
  ["unfair_treatment", /\b(unfair|biased|partial|favou?ritism|bhedbhav|pakshpat|anyay|partiality)\b|भेदभाव|पक्षपात|अनुचित/i],
  ["manager_behavior", /\b(manager|boss|team\s*lead|reporting\s*manager|supervisor)\b|मैनेजर|बॉस/i],
  ["colleague_behavior", /\b(colleagues?|co-?workers?|teammates?|team\s*members?|saathi|sahkarmi)\b|सहकर्मी|साथी/i],
  ["policy_violation", /\b(policy\s*violation|rules?\s*(?:tod|violat)\w*|violation|niyam)\b|उल्लंघन/i],
  ["policy_feedback", /\b(polic(?:y|ies)|rules?|niti)\b|पॉलिसी|नीति/i],
  ["benefits_perks", /\b(benefits?|perks?|insurance|mediclaim|canteen|cafeteria|food|lunch|transport|cab|parking|gym|allowance|facility|facilities|suvidha)\b|सुविधा|बेनिफ़िट/i],
  ["training_development", /\b(training|learning|course|upskill|certification|development|growth|sikhna)\b|ट्रेनिंग|प्रशिक्षण/i],
  ["culture_diversity", /\b(culture|diversity|inclusion|event|celebration|team\s*building|environment)\b|कल्चर|विविधता/i],
  ["process_improvement", /\b(process|improvement|improve|workflow|procedure|efficiency)\b|प्रक्रिया|सुधार/i],
];

const OTHER_WORD_RE = /^\s*(other|others|aur|baaki|koi\s*aur|anya|kuch\s*aur|something\s*else)\s*[.!]*\s*$/i;

const pickCategory = (text, { asking = false } = {}) => {
  const s = String(text || "").replace(/_/g, " ");
  for (const [key, re] of CATEGORY_RULES) if (re.test(s)) return key;
  if (asking && OTHER_WORD_RE.test(s)) return "other";
  return "";
};

const SENSITIVE_TOPIC_RE = new RegExp(
  [
    "\\b(harass\\w*|molest\\w*|sexual\\w*|posh|assault\\w*|rape\\w*|stalk\\w*|blackmail\\w*|bribe\\w*|bribery|corrupt\\w*|fraud\\w*|scam\\w*|embezzl\\w*|whistle\\s*-?blow\\w*|data\\s*(?:breach|leak)|discriminat\\w*|casteis\\w*|racis\\w*|violence|violent|threat\\w*|abus(?:e|ed|ive|ing)|unsafe|safety\\s*hazard)\\b",
    "\\b(chhed\\s*chhad|chhedchhad|chhedkhani|dhamki|dhamkaya|dhamkata|rishwat|ghotala|dhokha|dhokhadhadi|maar\\s*-?peet|marpeet|jaati\\s*(?:ke|ki)|gandi\\s*nazar)\\b",
    "उत्पीड़न|छेड़छाड़|छेड़खानी|धमकी|रिश्वत|घोटाला|धोखाधड़ी|मारपीट|यौन",
  ].join("|"),
  "i",
);

const isSensitiveTopic = (text) => SENSITIVE_TOPIC_RE.test(String(text || ""));

const categoryList = (kind, lang) => KIND_CATEGORIES[kind].map((c) => CATEGORY_LABELS[c][lang] || CATEGORY_LABELS[c].hinglish).join(", ");

const label = (map, key, lang) => (map[key] ? map[key][lang] || map[key].hinglish : String(key || ""));

const shorten = (value, max) => {
  const s = String(value || "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

const restrictedText = {
  hinglish: "Ye mamla sensitive hai (jaise harassment, dhamki, fraud ya safety), isliye ise chat se nahi le sakta. Please app me TorchX Voice se confidential ticket banaiye ya seedha HR se baat kijiye.",
  english: "This looks like a sensitive matter (such as harassment, threats, fraud or safety), so I can't take it through chat. Please raise a confidential ticket from TorchX Voice in the app or talk to HR directly.",
  hindi: "यह मामला संवेदनशील है (जैसे उत्पीड़न, धमकी, धोखाधड़ी या सुरक्षा), इसलिए इसे चैट से नहीं ले सकता। कृपया ऐप में TorchX Voice से गोपनीय टिकट बनाइए या सीधे HR से बात कीजिए।",
};

module.exports = {
  L,
  sanitizeText,
  normalizeTitle,
  CATEGORY_LABELS,
  TYPE_LABELS,
  STATUS_LABELS,
  KIND_CATEGORIES,
  ALL_CATEGORIES,
  OPEN_STATUSES,
  pickCategory,
  isSensitiveTopic,
  categoryList,
  label,
  shorten,
  restrictedText,
};
