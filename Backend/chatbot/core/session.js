const crypto = require("crypto");
const mongoose = require("mongoose");
const config = require("../config/env");
const ChatSession = require("../models/ChatSession");
const { maskText } = require("../utils/logger");

const ROLE_MAP = {
  employee: "employee",
  manager: "manager",
  senior_manager: "manager",
  official: "manager",
  admin: "admin",
  senior_admin: "admin",
  super_admin: "superadmin",
  superadmin: "superadmin",
};

const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const normalizeRole = (rawRole) => ROLE_MAP[String(rawRole || "").toLowerCase()] || null;

const buildCtx = (req, { sessionId = null, lang = "hinglish" } = {}) => {
  const actor = req.actor;
  if (!actor || !actor.id || !actor.organisation_id) return null;
  const role = normalizeRole(actor.role);
  if (!role) return null;

  return {
    userId: String(actor.id),
    orgId: String(actor.organisation_id),
    empId: String(actor.id),
    role,
    rawRole: actor.role,
    accountType: actor.recipientModel,
    timezone: "Asia/Kolkata",
    now: () => new Date(),
    lang,
    sessionId,
  };
};

const isValidSessionId = (value) => typeof value === "string" && SESSION_ID_RE.test(value);

const scopeFilter = (ctx) => ({
  userId: new mongoose.Types.ObjectId(ctx.userId),
  orgId: new mongoose.Types.ObjectId(ctx.orgId),
});

const getOrCreateSession = async (ctx, requestedId) => {
  if (isValidSessionId(requestedId)) {
    const existing = await ChatSession.findOne({ sessionId: requestedId, ...scopeFilter(ctx) });
    if (existing) return existing;
  }

  return ChatSession.create({
    sessionId: crypto.randomUUID(),
    ...scopeFilter(ctx),
    userModel: ctx.accountType,
    role: ctx.role,
    messages: [],
    expiresAt: ChatSession.computeExpiry(),
  });
};

const findSession = async (ctx, sessionId) => {
  if (!isValidSessionId(sessionId)) return null;
  return ChatSession.findOne({ sessionId, ...scopeFilter(ctx) });
};

const findLatestSession = async (ctx) =>
  ChatSession.findOne(scopeFilter(ctx)).sort({ lastActivityAt: -1 });

const appendMessages = async (ctx, sessionId, messages, { intent = null, tool = null } = {}) => {
  const now = new Date();
  const set = { lastActivityAt: now, expiresAt: ChatSession.computeExpiry(now) };
  if (intent) set.lastIntent = intent;
  if (tool) set.lastTool = tool;

  return ChatSession.updateOne(
    { sessionId, ...scopeFilter(ctx) },
    {
      $push: { messages: { $each: messages.map((m) => (m.role === "user" ? { ...m, content: maskText(m.content, 100000) } : m)), $slice: -config.historyLimit } },
      $set: set,
    },
  );
};

const setFeedback = async (ctx, sessionId, messageId, feedback) => {
  if (!mongoose.isValidObjectId(messageId)) return { matchedCount: 0 };
  return ChatSession.updateOne(
    {
      sessionId,
      ...scopeFilter(ctx),
      messages: { $elemMatch: { _id: new mongoose.Types.ObjectId(messageId), role: "assistant" } },
    },
    { $set: { "messages.$.feedback": { ...feedback, at: new Date() } } },
  );
};

const toPublicMessages = (session) =>
  (session.messages || []).map((m) => ({
    messageId: String(m._id),
    role: m.role,
    content: m.content,
    intent: m.intent || null,
    feedback: m.feedback ? { rating: m.feedback.rating } : null,
    ts: m.ts,
  }));

module.exports = {
  normalizeRole,
  buildCtx,
  isValidSessionId,
  getOrCreateSession,
  findSession,
  findLatestSession,
  appendMessages,
  setFeedback,
  toPublicMessages,
};
