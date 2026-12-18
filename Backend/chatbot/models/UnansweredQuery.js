const mongoose = require("mongoose");
const config = require("../config/env");
const { logger, maskText } = require("../utils/logger");

const unansweredSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, default: null },
    role: { type: String, default: null },
    sessionId: { type: String, default: null },
    query: { type: String, required: true },
    queryKey: { type: String, required: true, index: true },
    intent: { type: String, default: null },
    topic: { type: String, default: null },
    language: { type: String, default: null },
    bestDocId: { type: String, default: null },
    bestScore: { type: Number, default: null },
    reason: { type: String, default: "no_match" },
    status: { type: String, enum: ["open", "resolved", "ignored"], default: "open", index: true },
    createdAt: {
      type: Date,
      default: Date.now,
      index: true,
      expires: Math.max(config.retentionDays, 180) * 24 * 60 * 60,
    },
  },
  { versionKey: false, collection: "chatbot_unanswered" },
);

const keyOf = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

unansweredSchema.statics.record = async function record(entry) {
  try {
    const query = maskText(String(entry.query || ""), 300);
    if (!query) return null;
    return await this.create({
      orgId: entry.orgId || null,
      userId: entry.userId || null,
      role: entry.role || null,
      sessionId: entry.sessionId || null,
      query,
      queryKey: keyOf(query),
      intent: entry.intent || null,
      topic: entry.topic || null,
      language: entry.language || null,
      bestDocId: entry.bestDocId || null,
      bestScore: typeof entry.bestScore === "number" ? Math.round(entry.bestScore * 1000) / 1000 : null,
      reason: entry.reason || "no_match",
    });
  } catch (err) {
    logger.error("unanswered write failed:", err.message);
    return null;
  }
};

unansweredSchema.statics.weeklyReport = async function weeklyReport({ days = 7, limit = 50, orgId = null, status = "open" } = {}) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const match = { createdAt: { $gte: since }, status };
  if (orgId) match.orgId = new mongoose.Types.ObjectId(orgId);
  return this.aggregate([
    { $match: match },
    {
      $group: {
        _id: "$queryKey",
        sample: { $first: "$query" },
        count: { $sum: 1 },
        roles: { $addToSet: "$role" },
        bestDocId: { $first: "$bestDocId" },
        bestScore: { $max: "$bestScore" },
        reasons: { $addToSet: "$reason" },
        lastSeen: { $max: "$createdAt" },
      },
    },
    { $sort: { count: -1, lastSeen: -1 } },
    { $limit: limit },
    {
      $project: {
        _id: 0,
        queryKey: "$_id",
        sample: 1,
        count: 1,
        roles: 1,
        bestDocId: 1,
        bestScore: 1,
        reasons: 1,
        lastSeen: 1,
      },
    },
  ]);
};

unansweredSchema.statics.markResolved = async function markResolved(queryKey, status = "resolved", orgId = null) {
  const filter = { queryKey, status: "open" };
  if (orgId) filter.orgId = new mongoose.Types.ObjectId(orgId);
  return this.updateMany(filter, { $set: { status } });
};

module.exports = mongoose.models.ChatbotUnanswered || mongoose.model("ChatbotUnanswered", unansweredSchema);
