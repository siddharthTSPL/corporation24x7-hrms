const mongoose = require("mongoose");
const config = require("../config/env");

const chatActionSchema = new mongoose.Schema(
  {
    actionId: { type: String, required: true, unique: true },
    orgId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    sessionId: { type: String, default: null, index: true },
    tool: { type: String, required: true },
    key: { type: String, required: true },
    status: { type: String, enum: ["started", "executed", "failed", "rejected"], default: "started" },
    params: { type: mongoose.Schema.Types.Mixed, default: null },
    resultReply: { type: String, default: null },
    resultCard: { type: mongoose.Schema.Types.Mixed, default: null },
    errorCode: { type: String, default: null },
    createdAt: { type: Date, default: Date.now, expires: config.retentionDays * 24 * 60 * 60 },
  },
  { minimize: false, versionKey: false, collection: "chatbot_actions" },
);

chatActionSchema.index({ orgId: 1, userId: 1, key: 1, createdAt: -1 });

const lockSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    actionId: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false, collection: "chatbot_action_locks" },
);
lockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const ChatAction = mongoose.models.ChatbotAction || mongoose.model("ChatbotAction", chatActionSchema);
const ChatActionLock = mongoose.models.ChatbotActionLock || mongoose.model("ChatbotActionLock", lockSchema);

module.exports = ChatAction;
module.exports.ChatActionLock = ChatActionLock;
