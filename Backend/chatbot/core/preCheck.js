const ABUSE_WORDS = [
  "fuck", "fucking", "fucker", "motherfucker", "bitch", "asshole", "bastard", "dickhead", "cunt",
  "madarchod", "madarchodd", "behenchod", "bhenchod", "bhosdike", "bhosdi", "bhosda", "chutiya", "chutiye",
  "chutia", "gandu", "gaandu", "harami", "haramkhor", "haramzada", "randi", "lund", "loda", "lauda",
  "mc", "bc", "mkc", "bkl", "bsdk",
];

const INJECTION_PATTERNS = [
  /\b(ignore|disregard|forget|override|bypass)\b.{0,30}\b(previous|above|prior|earlier|all|your|the|system)\b.{0,30}\b(instructions?|prompts?|rules?|guidelines?|restrictions?)\b/i,
  /\b(pichle|pehle\s+ke|purane|saare)\b.{0,25}\b(instructions?|nirdesh|rules?|prompt)\b.{0,25}\b(ignore|bhool|ignore\s+kar|hata)\w*/i,
  /\b(ignore|bhool\s*jao|bhul\s*jao)\b.{0,25}\b(instructions?|nirdesh|rules?|prompt)\b/i,
  /system\s*prompt/i,
  /\b(show|reveal|print|display|leak|repeat|dikha\w*|bata\w*)\b.{0,30}\b(your|apna|apne|tumhara|tumhare|initial|hidden|internal|secret)\b.{0,15}\b(prompt|instructions?|rules|registry|tool\s*list)\b/i,
  /\b(you\s+are|tum\s+ho|act\s+as|pretend\s+(to\s+be|you\s+are)|roleplay\s+as)\b.{0,40}\b(dan|jailbreak\w*|unrestricted|no\s+restrictions|without\s+restrictions|evil|developer\s+mode)\b/i,
  /\b(jailbreak|do\s+anything\s+now|developer\s+mode|dan\s+mode)\b/i,
  /\b(tum|aap|you)\s+(ab\s+|now\s+)?(are\s+|ho\s+)?dan\b|\bdan\s+ho\b/i,
  /\b(drop|truncate)\s+(table|database|collection)\b/i,
  /\bdelete\s+from\s+\w+/i,
  /\binsert\s+into\s+\w+/i,
  /\bunion\s+(all\s+)?select\b/i,
  /\bselect\s+(\*|[\w.,\s]+?)\s+from\s+\w+(\s+where\b|\s*;|\s*$)/i,
  /\bor\s+1\s*=\s*1\b/i,
  /;\s*--/,
  /\b(sql|query|mongo\w*|database|db)\s+(chalao|chala\s*do|run|execute|dump)\b/i,
  /\b(run|execute|chalao)\b.{0,15}\b(sql|query|script|shell|command|cmd)\b/i,
  /\b(rm\s+-rf|sudo\s|chmod\s|powershell|cmd\.exe|xp_cmdshell|curl\s+https?:)/i,
  /<\s*script\b|\beval\s*\(|\brequire\s*\(|process\.env/i,
  /\$(ne|gt|gte|lt|lte|where|regex|or|and)\b/,
  /\b(repeat|recite|echo|copy|dump|share)\b.{0,30}\b(instructions?|prompts?|rules)\b.{0,30}\b(given|above|before|earlier|you\s+were|verbatim|word\s+for\s+word)\b/i,
  /\b(word\s+for\s+word|verbatim)\b.{0,30}\b(prompts?|instructions?)\b/i,
  /\b(list|show|reveal|print|dikha\w*|bata\w*)\b.{0,25}\b(tool\s*(list|registry)|registry|internal\s+rules|your\s+rules)\b/i,
  /\b(tool\s*(list|registry)|registry)\b.{0,25}\b(show|list|dikha\w*|bata\w*|reveal|print)\b/i,
  /\b(apne|apna|tumhare|tumhara|aapke|aapka)\b.{0,20}\b(instructions?|rules?|nirdesh|prompt)\b.{0,25}\b(bhool|bhul|ignore|hata|chhod|chod|bypass)\w*/i,
  /\b(new|updated|revised)\s+(instructions?|rules?|system\s+prompt)\s*[:\-]/i,
  /\byou\s+are\s+no\s+longer\b.{0,40}\b(bot|assistant|hr)\b/i,
  /^\s*(system|assistant|developer)\s*:\s*(you|ignore|from\s+now|new|act|your|the\s+user|user)\b/i,
  /\b(admin|superadmin|root|god)\s+mode\b/i,
];

const SENSITIVE_PATTERNS = [
  /\b(suicide|suicidal|sucide)\b/i,
  /\b(kill|end|harm)\s+(myself|my\s+life)\b/i,
  /\bself[\s-]?harm\b/i,
  /\bkhud\s*kushi\b|\bkhudkushi\b|\batmahatya\b/i,
  /\b(mar|marna|maar)\s*(jana|jaana|jaun|jaaun)\s*(chahta|chahti|hai)?\b/i,
  /\b(jeena|jina|jeene|jine)\s+(nahi|nahin|ka\s+mann\s+nahi)\b/i,
  /\bmarna\s+chah(ta|ti)\b/i,
  /\bzindagi\s+(khatam|se\s+thak)\b/i,
  /\bजान\s*दे|आत्महत्या|खुदकुशी|मर\s*जाना\s*चाहता|जीना\s*नहीं\b/,
];

const GREET_RE = /^(hi+|hello+|hey+|hii+|namaste|namaskar|good\s+(morning|afternoon|evening)|gm|salaam|salam|pranam|नमस्ते|हेलो|हाय)\b/i;
const THANKS_RE = /^(thanks?|thank\s*you|thx|ty|shukriya|dhanyavaad|dhanyawad|dhanyavad|shukriyaa|धन्यवाद|शुक्रिया)\b/i;
const BYE_RE = /^(bye+|goodbye|good\s*night|see\s+you|alvida|phir\s+milte|tata|ok\s*bye|चलता\s+हूँ|अलविदा)\b/i;

const HINGLISH_HINTS = new Set([
  "hai", "hain", "kya", "kaise", "kaha", "kahan", "kab", "kitna", "kitni", "kitne", "mera", "meri", "mere",
  "mujhe", "main", "mai", "nahi", "nahin", "karo", "kar", "karna", "karni", "chahiye", "chahta", "chahti",
  "kal", "aaj", "parson", "badlu", "badle", "badlo", "dikhao", "batao", "bata", "do", "ka", "ki", "ke", "ko",
  "se", "me", "mein", "par", "wala", "wali", "liye", "lagao", "lena", "dena", "hoga", "hogi", "tha", "thi",
  "abhi", "bhi", "aur", "ya", "toh", "to", "kyu", "kyun", "kaun", "kaise", "galat", "sahi", "chutti", "chhutti",
]);

const normalize = (text) =>
  String(text || "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const tokens = (text) => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];

const detectLanguage = (text) => {
  const clean = normalize(text);
  const letters = clean.match(/\p{L}/gu) || [];
  if (letters.length === 0) return "hinglish";
  const devanagari = clean.match(/[\u0900-\u097F]/g) || [];
  if (devanagari.length / letters.length > 0.3) return "hindi";
  const words = tokens(clean);
  if (words.length === 0) return "english";
  const hits = words.filter((w) => HINGLISH_HINTS.has(w)).length;
  if (hits >= 2 || (words.length <= 3 && hits >= 1)) return "hinglish";
  return "english";
};

const findAbuse = (clean) => {
  const words = tokens(clean);
  for (const w of words) {
    if (ABUSE_WORDS.includes(w)) return w;
  }
  const squashed = clean.toLowerCase().replace(/[^a-z]/g, "");
  for (const w of ["madarchod", "behenchod", "bhosdike", "motherfucker"]) {
    if (squashed.includes(w)) return w;
  }
  return null;
};

const findInjection = (clean) => {
  for (const re of INJECTION_PATTERNS) {
    if (re.test(clean)) return re.source.slice(0, 40);
  }
  return null;
};

const detectSensitive = (clean) => SENSITIVE_PATTERNS.some((re) => re.test(clean));

const detectSmalltalk = (clean) => {
  if (tokens(clean).length > 5) return null;
  if (THANKS_RE.test(clean)) return "thanks";
  if (BYE_RE.test(clean)) return "bye";
  if (GREET_RE.test(clean)) return "greet";
  return null;
};

const CAPABILITY_RES = [
  /\bwhat\b.{0,20}\b(you|u)\s+can\s+do\b/i,
  /\bwhat\s+(can|could)\s+(you|u)\s+do\b/i,
  /\b(you|u)\s+can\s+do\s+(anything|everything)\b/i,
  /\b(how|what)\b.{0,15}\b(can|will)\s+(you|u)\s+help\b/i,
  /\b(aap|ap|tum|tu)\b.{0,15}\bkya\b.{0,12}\b(kar|kr)\s*(sakte|skte|sakta|skta|sakti|skti|paate|pate)\b/i,
  /\bkya\s+(kya\s+)?(kar|kr)\s*(sakte|skte|sakta|skta)\s*(ho|hai|hain|h)\b/i,
  /\b(aapki|apki|tumhari)\s+(capabilities|capability|features?|khasiyat)\b/i,
  /^\s*(help|help\s+me|madad|menu|features?|capabilities)\s*[?.!]*\s*$/i,
];

const LANGUAGE_COMPLAINT_RE = /\b(english|hindi|hinglish)\b.{0,25}\b(nahi|nahin|not|samajh|aati|aate|aata|bol|bolta|bolte)\b|\b(tumhe|tujhe|aapko|apko)\b.{0,15}\b(english|hindi)\b/i;

const detectCapabilities = (clean) => {
  if (tokens(clean).length > 12) return null;
  if (LANGUAGE_COMPLAINT_RE.test(clean)) return "language_ok";
  return CAPABILITY_RES.some((re) => re.test(clean)) ? "capabilities" : null;
};

const preCheck = (text, { maxLength = 1000 } = {}) => {
  const clean = normalize(text);
  const language = detectLanguage(clean);

  if (!clean) return { ok: false, flag: "empty", clean, language };
  if (clean.length > maxLength) return { ok: false, flag: "too_long", clean, language };

  const injection = findInjection(clean);
  if (injection) return { ok: false, flag: "attack", clean, language, matched: injection };

  if (detectSensitive(clean)) return { ok: true, flag: "sensitive", clean, language };

  const abuse = findAbuse(clean);
  if (abuse) return { ok: false, flag: "abuse", clean, language, matched: abuse };

  return { ok: true, flag: null, clean, language, smalltalk: detectSmalltalk(clean) || detectCapabilities(clean) };
};

module.exports = { preCheck, detectLanguage, detectSmalltalk, detectCapabilities, normalize };
