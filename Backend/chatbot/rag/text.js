const STOP = new Set([
  "hai", "hain", "ho", "hota", "hoti", "hote", "tha", "thi", "the", "h", "hu", "hoon", "hun",
  "ka", "ki", "ke", "ko", "se", "me", "mein", "mai", "main", "par", "pe", "per", "tak", "bhi", "hi", "to", "toh", "aur", "ya",
  "kaha", "kahan", "kahaan", "kidhar", "kaise", "kese", "kaisey", "kaisa", "kya", "kyu", "kyun", "kab", "kaun", "kitna", "kitne",
  "karu", "karun", "kare", "karen", "karna", "karne", "karte", "karti", "karo", "kijiye", "kr", "krna", "krne", "kru",
  "badlu", "badle", "badlna", "badalna", "badal", "badlni", "badalni", "badalu", "badlun",
  "dekhu", "dekhun", "dekhe", "dekhna", "dekhne", "dikhega", "dikhta", "dikhata",
  "mujhe", "mujhko", "mera", "meri", "mere", "apna", "apni", "apne", "hum", "humara", "humari", "aap", "aapka", "aapki", "mai",
  "chahiye", "chahta", "chahti", "chahte", "chahun", "chaahiye", "sakta", "sakti", "sakte", "sakun", "paunga", "paaunga",
  "bata", "batao", "batana", "bataiye", "bataye", "btao", "bta", "samjhao", "samjha", "bolo", "puchna", "poochna",
  "nahi", "nhi", "na", "mat", "koi", "kuch", "sab", "wo", "woh", "ye", "yeh", "is", "us", "iska", "uska", "isme", "usme", "jab", "jahan", "yahan",
  "a", "an", "the", "is", "are", "am", "was", "were", "be", "do", "does", "did", "how", "where", "what", "which", "when", "why", "who",
  "can", "could", "should", "would", "will", "shall", "may", "might", "i", "me", "my", "mine", "we", "our", "you", "your", "it", "its",
  "to", "of", "in", "on", "at", "for", "from", "by", "with", "and", "or", "if", "so", "this", "that", "there", "here", "about",
  "please", "pls", "plz", "tell", "show", "want", "need", "know", "find", "get", "give", "sir", "madam", "mam", "bhai", "bro",
  "hello", "hi", "hey", "thanks", "thank", "yaar", "option", "feature", "section", "page", "kahan", "milega", "milta", "milti", "mile",
]);

const normalize = (value) =>
  String(value || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const singular = (token) => (token.length > 3 && token.endsWith("s") && !token.endsWith("ss") ? token.slice(0, -1) : token);

const tokenize = (value) => normalize(value).split(" ").filter(Boolean).map(singular);

const contentTokens = (value) => tokenize(value).filter((t) => !STOP.has(t) && !STOP.has(`${t}s`));

const levenshtein = (a, b, max) => {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
};

const fuzzyEq = (a, b) => {
  if (a === b) return true;
  const min = Math.min(a.length, b.length);
  if (min < 5) return false;
  const allowed = min >= 8 ? 2 : 1;
  return levenshtein(a, b, allowed) <= allowed;
};

const cosine = (a, b) => {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
};

module.exports = { STOP, normalize, tokenize, contentTokens, fuzzyEq, levenshtein, cosine };
