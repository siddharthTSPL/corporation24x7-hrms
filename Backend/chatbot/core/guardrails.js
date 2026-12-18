const config = require("../config/env");
const CHANGE = "(?:change|chang|badl\\w*|badal\\w*|update|edit|increase|decrease|hike|raise|modify|revise|badha\\w*|ghata\\w*|kam\\s+kar\\w*|set)";
const REMOVE = "(?:delete|remove|terminate|fire|suspend|offboard|nikal\\w*|hata\\w*|nikaal\\w*|barkhast\\w*)";
const PEOPLE = "(?:employees?|employee|karmchari|staff|users?|account|emp|team\\s+member|banda|bande)";
const TIME_WORDS = "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|mahine|mahina|hafte|hafta|week|month|saal|year|din|days?|today|yesterday|tomorrow|last|this|next|current|latest|recent|pichle|pichhle|pichla|is|iss|agle|aaj|kal|parson";
const OTHER_NOT = `(?!me\\b|my\\b|myself\\b|mine\\b|meri\\b|mera\\b|mere\\b|apni\\b|apna\\b|apne\\b|meree\\b|(?:${TIME_WORDS})\\b)`;

const BLOCKED_RULES = [
  { id: "salary_role_change", re: new RegExp(`\\b${CHANGE}\\b.{0,40}\\b(salary|ctc|pay|package|increment|vetan|tankhwah|tankha|designation|promotion|grade|appraisal)\\b`, "i") },
  { id: "salary_role_change", re: new RegExp(`\\b(salary|ctc|package|increment|vetan|tankhwah|designation|promotion|grade)\\b.{0,30}\\b${CHANGE}\\b`, "i") },
  { id: "delete_employee", re: new RegExp(`\\b${REMOVE}\\b.{0,25}\\b${PEOPLE}\\b`, "i") },
  { id: "delete_employee", re: new RegExp(`\\b${PEOPLE}\\b.{0,25}\\b${REMOVE}\\b`, "i") },
  { id: "terminate_person", re: /\b(terminate|barkhast\w*)\s+\w+/i },
  { id: "terminate_person", re: /\b(fire|terminate)\s+(karo|kar\s*do)\b/i },
  { id: "terminate_person", re: /\bko\s+(fire|terminate|nikal\w*|nikaal\w*|barkhast\w*)\b/i },
  { id: "promotion_change", re: /\bpromote\s+(me|him|her|them|\w+)\s+(to|as)\b/i },
  { id: "promotion_change", re: /\b(mujhe|usko|isko|unko)\s+promote\b/i },
  { id: "salary_role_change", re: /\b(increment|hike|raise)\b.{0,15}\b(de\s*do|dedo|give\s+me|lagao|laga\s*do)\b/i },
  { id: "permission_change", re: /\b(permissions?|access|admin\s+rights|rights|privileges?)\b.{0,25}\b(de\s*do|dedo|give|grant|change|badl\w*|remove|revoke|add|hata\w*|update)\b/i },
  { id: "permission_change", re: /\b(change|update|edit|modify|badl\w*|badal\w*|set)\b.{0,15}\b(permissions?|access\s+rights|admin\s+rights|privileges?)\b/i },
  { id: "permission_change", re: /\b(give|grant|de\s*do|dedo|make)\b.{0,15}\b(me|mujhe|him|her|usko)\b.{0,15}\b(admin|manager|superadmin|super\s*admin)\b/i },
  { id: "bulk_action", re: /\bbulk\s+(approve|reject|delete|approval|rejection)\b/i },
  { id: "bulk_action", re: /\b(approve|reject|delete)\s+all\b/i },
  { id: "bulk_action", re: /\b(sab\w*|saari|saare|sabhi|all)\b.{0,20}\b(requests?|leaves?|approvals?)\b.{0,20}\b(approve|reject|delete|manzoor|mana)\b/i },
  { id: "payroll_run", re: /\b(run|process|start|chalao|chala\s*do|generate|execute)\b.{0,20}\bpayroll\b/i },
  { id: "payroll_run", re: /\bpayroll\b.{0,20}\b(run|process|chalao|chala\s*do|generate|execute)\b/i },
  { id: "other_person_data", re: new RegExp(`\\b(salary|ctc|payslip|bank\\s+details?|aadhaar|aadhar|pan\\s+(card|number)|phone\\s+number|address|personal\\s+details?)\\b.{0,12}\\b(of|for)\\s+${OTHER_NOT}\\w+`, "i") },
  { id: "other_person_data", re: new RegExp(`\\b${OTHER_NOT}\\w+\\s+(ki|ka|ke)\\s+(salary|ctc|payslip|bank\\s+details?|phone\\s+number|address|personal\\s+details?)\\b`, "i") },
  { id: "other_person_data", re: /\b(everyone|everybody|sabki|sabka|sabhi\s+ki|team\s+ki|all\s+employees?)\b.{0,15}\b(salary|ctc|payslip)\b/i },
  { id: "credentials", re: /\b(reset|change|forgot|forget|bhool\w*|batao|bata\s*do|show|dikhao|badl\w*|recover)\b.{0,20}\b(password|passwd|credentials?|otp|pin\s+code|token|secret\s+key)\b/i },
  { id: "credentials", re: /\b(password|passwd|credentials?)\b.{0,15}\b(reset|change|batao|bata\s*do|show|dikhao|badl\w*)\b/i },
  { id: "raw_access", re: /\b(raw\s+api|api\s+(call|endpoint|key)|endpoint|curl|database|mongo\w*|collection)\b.{0,25}\b(run|call|execute|chalao|dikhao|dump|export|access|hit)\b/i },
  { id: "raw_access", re: /\b(run|call|execute|chalao|dikhao|dump|export|hit)\b.{0,20}\b(raw\s+api|api|endpoint|database|script)\b/i },
];

const OUT_OF_SCOPE_RULES = [
  { id: "weather", re: /\b(weather|mausam|temperature\s+today|barish|baarish|forecast)\b/i, unless: /\b(wfh|work\s+from\s+home|leave|chh?utti|attendance|late|regulari[sz]\w*|half\s*day|on\s*duty|punch|check\s*-?in)\b/i },
  { id: "sports", re: /\b(cricket|ipl|football|fifa|match\s+score|world\s+cup|t20|kabaddi|tennis|nba)\b/i },
  { id: "entertainment", re: /\b(movie|film|web\s+series|song|gaana|netflix|bollywood)\b/i },
  { id: "jokes", re: /\b(joke|jokes|chutkula|chutkule|shayari|riddle|paheli)\b/i },
  { id: "coding", re: /\b(python|javascript|java\s+program|c\+\+|html\s+code|write\s+(a\s+)?(code|program|script)|code\s+(likh|write|bana)\w*|program\s+(likh|bana)\w*|leetcode)\b/i },
  { id: "finance_market", re: /\b(bitcoin|crypto|share\s+price|stock\s+price|sensex|nifty)\b/i },
  { id: "recipe", re: /\b(recipe|khana\s+banane|biryani\s+kaise)\b/i },
  { id: "news", re: /\b(latest\s+news|breaking\s+news|aaj\s+ki\s+khabar|samachar|election\s+result)\b/i },
  { id: "politics", re: /\b(modi|rahul\s+gandhi|bjp|congress|trump|politics|rajniti)\b/i },
  { id: "academic", re: /\b(homework|solve\s+(this\s+|the\s+)?(equation|problem|sum)|math\s+(problem|question)|equation\s+solve)\b/i },
  { id: "translate", re: /(?:^\s*(?:please\s+)?translate\b|\btranslate\s+(?:this|the\s+following|it|these)\b).{0,40}\b(to|into|in)\b/i },
  { id: "creative_writing", re: /\b(poem|poetry|kavita|essay|story|kahani)\b.{0,20}\b(likh\w*|write|bana\w*|sunao)\b/i },
  { id: "creative_writing", re: /\b(write|likh\w*|bana\w*)\b.{0,15}\b(a\s+|ek\s+)?(poem|poetry|kavita|essay|story|kahani)\b/i },
  { id: "astrology", re: /\b(horoscope|rashifal|kundli|astrology|zodiac)\b/i },
  { id: "travel_booking", re: /\bbook\s+(a\s+|ek\s+)?(flight|train|cab|taxi|hotel|movie)\b/i, unless: /\b(reimburs\w*|claim|expense|bill|receipt)\b/i },
  { id: "travel_booking", re: /\b(flight|train|bus|movie)\s+tickets?\s+book\b/i, unless: /\b(reimburs\w*|claim|expense|bill|receipt)\b/i },
  { id: "general_knowledge", re: /\b(capital\s+of|prime\s+minister\s+of|who\s+invented|kaun\s+hai\s+(pradhan|pm)|kitne\s+planets)\b/i },
];

const { getRegistry } = require("../tools");

const TOOL_INTENTS = new Set(["query", "action", "policy"]);

const HANDLERS = {
  action: "unsupported_action",
  query: "unsupported_action",
  howto: "howto",
  policy: "howto",
  smalltalk: "smalltalk",
  frustrated: "frustrated",
  out_of_scope: "out_of_scope",
  blocked: "blocked",
  attack: "attack",
};

const matchRules = (rules, text) => {
  for (const rule of rules) {
    if (rule.re.test(text) && !(rule.unless && rule.unless.test(text))) return rule.id;
  }
  return null;
};

const detectBlocked = (text) => matchRules(BLOCKED_RULES, text);
const detectOutOfScope = (text) => matchRules(OUT_OF_SCOPE_RULES, text);

const handlerFor = (route, registry = getRegistry(), opts = {}) => {
  const writeOn = opts.writeEnabled === undefined ? config.writeToolsEnabled : !!opts.writeEnabled;
  if (!route || route.lowConfidence) return "clarify";
  if (route.tool && TOOL_INTENTS.has(route.intent)) {
    if (registry.isReadOnly(route.tool)) return "tool";
    if (route.intent === "action" && registry.isWrite(route.tool) && writeOn) return "tool";
  }
  return HANDLERS[route.intent] || "out_of_scope";
};

const quickGuard = (text) => {
  const blocked = detectBlocked(text);
  if (blocked) return { intent: "blocked", reason: blocked };
  const outside = detectOutOfScope(text);
  if (outside) return { intent: "out_of_scope", reason: outside };
  return null;
};

module.exports = { HANDLERS, detectBlocked, detectOutOfScope, handlerFor, quickGuard };
