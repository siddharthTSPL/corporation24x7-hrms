const LANGS = ["hinglish", "english", "hindi"];

const pick = (lang, value) => {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "function") return value(LANGS.includes(lang) ? lang : "hinglish");
  const chosen = LANGS.includes(lang) ? lang : "hinglish";
  return value[chosen] || value.hinglish || value.english || "";
};

const fmt = (text, vars = {}) =>
  String(text).replace(/\{(\w+)\}/g, (m, name) => (name in vars && vars[name] !== undefined && vars[name] !== null ? vars[name] : m));

const L = (lang, hinglish, english, hindi) => pick(lang, { hinglish, english, hindi: hindi || hinglish });

module.exports = { LANGS, pick, fmt, L };
