const mongoose = require("mongoose");
const config = require("../config/env");
const { logger, maskText, maskParams } = require("../utils/logger");

const chatAuditSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    userModel: { type: String, default: null },
    role: { type: String, default: null },
    sessionId: { type: String, default: null, index: true },
    event: { type: String, default: "message", index: true },
    intent: { type: String, default: null },
    tool: { type: String, default: null },
    topic: { type: String, default: null },
    emotion: { type: String, default: null },
    language: { type: String, default: null },
    confidence: { type: Number, default: null },
    params: { type: mongoose.Schema.Types.Mixed, default: null },
    messagePreview: { type: String, default: null },
    status: { type: String, default: "ok", index: true },
    errorCode: { type: String, default: null },
    latencyMs: { type: Number, default: null },
    createdAt: {
      type: Date,
      default: Date.now,
      index: true,
      expires: config.retentionDays * 24 * 60 * 60,
    },
  },
  { minimize: false, versionKey: false, collection: "chatbot_audits" },
);

chatAuditSchema.index({ orgId: 1, createdAt: -1 });

chatAuditSchema.statics.record = async function record(entry) {
  try {
    const doc = {
      orgId: entry.orgId,
      userId: entry.userId,
      userModel: entry.userModel ?? null,
      role: entry.role ?? null,
      sessionId: entry.sessionId ?? null,
      event: entry.event ?? "message",
      intent: entry.intent ?? null,
      tool: entry.tool ?? null,
      topic: entry.topic ?? null,
      emotion: entry.emotion ?? null,
      language: entry.language ?? null,
      confidence: typeof entry.confidence === "number" ? entry.confidence : null,
      params: entry.params ? maskParams(entry.params) : null,
      messagePreview: entry.message ? maskText(entry.message, 200) : null,
      status: entry.status ?? "ok",
      errorCode: entry.errorCode ?? null,
      latencyMs: typeof entry.latencyMs === "number" ? Math.round(entry.latencyMs) : null,
    };
    return await this.create(doc);
  } catch (err) {
    logger.error("audit write failed:", err.message);
    return null;
  }
};

module.exports = mongoose.models.ChatbotAudit || mongoose.model("ChatbotAudit", chatAuditSchema);
