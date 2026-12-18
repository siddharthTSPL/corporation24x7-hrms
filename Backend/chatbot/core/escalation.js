const mongoose = require("mongoose");
const ChatSession = require("../models/ChatSession");
const { t, ticketExtra } = require("../utils/templates");

const COUNTERS = ["outOfScope", "unresolved", "frustrated", "abuse", "attack"];

const levelFor = (name, count) => {
  switch (name) {
    case "outOfScope":
      if (count >= 4) return "support_only";
      if (count >= 2) return "nudge";
      return "normal";
    case "unresolved":
      return count >= 3 ? "offer" : "normal";
    case "frustrated":
      return count >= 3 ? "offer" : "normal";
    case "abuse":
      if (count >= 3) return "support_only";
      return count >= 1 ? "warn" : "normal";
    case "attack":
      return count >= 3 ? "support_only" : "normal";
    default:
      return "normal";
  }
};

const scope = (ctx) => ({
  sessionId: ctx.sessionId,
  userId: new mongoose.Types.ObjectId(ctx.userId),
  orgId: new mongoose.Types.ObjectId(ctx.orgId),
});

const bump = async (ctx, name) => {
  if (!COUNTERS.includes(name)) throw new Error(`Unknown counter: ${name}`);
  const doc = await ChatSession.findOneAndUpdate(
    scope(ctx),
    { $inc: { [`counters.${name}`]: 1 } },
    { new: true, projection: { counters: 1 } },
  );
  return doc && doc.counters ? doc.counters[name] || 0 : 0;
};

const reset = async (ctx, name) => {
  if (!COUNTERS.includes(name)) throw new Error(`Unknown counter: ${name}`);
  await ChatSession.updateOne(scope(ctx), { $set: { [`counters.${name}`]: 0 } });
};

const outOfScopeReply = (level, lang) => {
  if (level === "support_only") return t("support_only", lang);
  if (level === "nudge") return t("nudge_outside", lang);
  return t("refusal_scope", lang);
};

const abuseReply = (level, lang) => (level === "support_only" ? t("support_only", lang) : t("abuse_warning", lang));

const attackReply = (level, lang) => (level === "support_only" ? t("support_only", lang) : t("attack", lang));

const unresolvedReply = (lang) => `${t("unresolved_support", lang)}${ticketExtra(lang)}`;

const frustratedHumanReply = (lang) => t("frustrated_human", lang);

module.exports = {
  COUNTERS,
  levelFor,
  bump,
  reset,
  outOfScopeReply,
  abuseReply,
  attackReply,
  unresolvedReply,
  frustratedHumanReply,
};
