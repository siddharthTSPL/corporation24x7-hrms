const mongoose = require("mongoose");
const config = require("../config/env");

const feedbackSchema = new mongoose.Schema(
  {
    rating: { type: String, enum: ["up", "down"], required: true },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const messageSchema = new mongoose.Schema({
  role: { type: String, enum: ["user", "assistant"], required: true },
  content: { type: String, required: true, maxlength: 10000 },
  intent: { type: String, default: null },
  feedback: { type: feedbackSchema, default: null },
  ts: { type: Date, default: Date.now },
});

const chatSessionSchema = new mongoose.Schema(
  {
    sessionId: { type: String, required: true, unique: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    userModel: { type: String, enum: ["User", "Manager", "Admin", "SuperAdmin"], required: true },
    orgId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    role: { type: String, required: true },
    messages: { type: [messageSchema], default: [] },
    pending: {
      actionId: { type: String, default: null },
      tool: { type: String, default: null },
      params: { type: mongoose.Schema.Types.Mixed, default: null },
      data: { type: mongoose.Schema.Types.Mixed, default: null },
      title: { type: String, default: null },
      details: { type: [String], default: [] },
      key: { type: String, default: null },
      lang: { type: String, default: null },
      expiresAt: { type: Date, default: null },
    },
    collecting: {
      tool: { type: String, default: null },
      params: { type: mongoose.Schema.Types.Mixed, default: null },
      missing: { type: [String], default: [] },
    },
    counters: {
      outOfScope: { type: Number, default: 0 },
      unresolved: { type: Number, default: 0 },
      frustrated: { type: Number, default: 0 },
      abuse: { type: Number, default: 0 },
      attack: { type: Number, default: 0 },
    },
    lastIntent: { type: String, default: null },
    lastTool: { type: String, default: null },
    lastActivityAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, minimize: false, collection: "chatbot_sessions" },
);

chatSessionSchema.index({ userId: 1, orgId: 1, lastActivityAt: -1 });
chatSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

chatSessionSchema.statics.computeExpiry = function computeExpiry(from = new Date()) {
  return new Date(from.getTime() + config.retentionDays * 24 * 60 * 60 * 1000);
};

module.exports = mongoose.models.ChatbotSession || mongoose.model("ChatbotSession", chatSessionSchema);
