const { EMOTIONS } = require("../llm/prompts");
const { empathy, t } = require("../utils/templates");

const DISTRESSED = new Set(["frustrated", "angry", "sad", "confused"]);
const COUNTS_AS_FRUSTRATED = new Set(["frustrated", "angry"]);

const normalizeEmotion = (value) => (EMOTIONS.includes(value) ? value : "neutral");

const isDistressed = (emotion) => DISTRESSED.has(emotion);

const countsAsFrustrated = (emotion, intent) => COUNTS_AS_FRUSTRATED.has(emotion) || intent === "frustrated";

const empathyLine = (emotion, lang) => (isDistressed(emotion) ? empathy(emotion, lang) : "");

const frustratedReply = (emotion, lang) => {
  const lead = empathy(emotion === "angry" ? "angry" : "frustrated", lang);
  return `${lead} ${t("help_prompt", lang)}`;
};

const joinReply = (...parts) => parts.filter((p) => typeof p === "string" && p.trim()).join(" ");

module.exports = { normalizeEmotion, isDistressed, countsAsFrustrated, empathyLine, frustratedReply, joinReply };
