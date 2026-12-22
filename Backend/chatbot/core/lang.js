const MODES = ["english", "hindi", "hinglish"];

const hinglishMode = () => {
  const v = String(process.env.CHATBOT_HINGLISH_REPLY || "english").trim().toLowerCase();
  return MODES.includes(v) ? v : "english";
};

const replyLang = (detected) => {
  const l = String(detected || "").toLowerCase();
  if (l === "hindi") return "hindi";
  if (l === "hinglish") return hinglishMode();
  return "english";
};

module.exports = { replyLang, hinglishMode };
