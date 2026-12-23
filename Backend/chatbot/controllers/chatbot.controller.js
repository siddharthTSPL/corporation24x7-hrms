const mongoose = require("mongoose");
const config = require("../config/env");
const ollama = require("../llm/ollama.client");
const ChatAudit = require("../models/ChatAudit");
const {
  buildCtx,
  getOrCreateSession,
  findSession,
  findLatestSession,
  appendMessages,
  setFeedback,
  toPublicMessages,
} = require("../core/session");
const { openSse, sendEvent, closeSse } = require("../utils/sse");
const { processMessage } = require("../core/pipeline");
const { getEngine } = require("../core/confirm");
const { t } = require("../utils/templates");
const { logger } = require("../utils/logger");
const { getRollout } = require("../config/rollout");

const fail = (res, status, code, message) =>
  res.status(status).json({ success: false, code, message });

const requireCtx = (req, res, { gated = true } = {}) => {
  const ctx = buildCtx(req);
  if (!ctx) {
    fail(res, 403, "ROLE_NOT_ALLOWED", "Is account ke liye chatbot available nahi hai.");
    return null;
  }
  if (gated) {
    const allowed = getRollout().chatAllowed(ctx);
    if (!allowed.ok) {
      fail(res, 403, "CHATBOT_NOT_ENABLED", "Chatbot abhi aapke account ke liye enable nahi hai.");
      return null;
    }
  }
  return ctx;
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const toChunks = (text) => {
  const parts = text.split(/(\s+)/).filter((part) => part.length > 0);
  const chunks = [];
  let current = "";
  for (const part of parts) {
    current += part;
    if (/\S/.test(part)) {
      chunks.push(current);
      current = "";
    }
  }
  if (current) chunks.push(current);
  return chunks;
};

const MAX_ATTACKS_PER_SESSION = 5;

const writeReasonOf = (rollout, ctx) => {
  if (rollout.writeAllowed(ctx)) return null;
  const state = rollout.getState();
  if (!config.writeToolsEnabled) return "env_CHATBOT_WRITE_TOOLS_ENABLED_is_false";
  if (state.writeEnabled === false) return "rollout_json_writeEnabled_false";
  if (!state.writeRoles.includes(ctx.role)) return `role_${ctx.role}_not_in_writeRoles`;
  return "unknown";
};

const health = async (req, res) => {
  const ctx = requireCtx(req, res, { gated: false });
  if (!ctx) return;
  const rollout = getRollout();
  const available = rollout.chatAllowed(ctx).ok;
  const status = await ollama.health();
  const privileged = ctx.role === "admin" || ctx.role === "superadmin";
  return res.status(200).json({
    success: true,
    chatbot: { enabled: available, write: available && rollout.writeAllowed(ctx), writeReason: available ? writeReasonOf(rollout, ctx) : null },
    ollama: privileged ? status : { reachable: !!status.reachable, ok: !!status.ok },
  });
};

const message = async (req, res) => {
  const ctx = requireCtx(req, res);
  if (!ctx) return;

  const body = req.body || {};
  const text = typeof body.message === "string" ? body.message.trim() : "";

  if (!text) return fail(res, 400, "VALIDATION_FAILED", "Message khaali nahi ho sakta.");
  if (text.length > config.maxMessageLength) {
    return fail(
      res,
      400,
      "VALIDATION_FAILED",
      `Message ${config.maxMessageLength} characters se chhota rakhiye.`,
    );
  }
  if (body.sessionId !== undefined && body.sessionId !== null && typeof body.sessionId !== "string") {
    return fail(res, 400, "VALIDATION_FAILED", "sessionId galat format me hai.");
  }

  const startedAt = Date.now();
  let session;
  try {
    session = await getOrCreateSession(ctx, body.sessionId);
  } catch (err) {
    logger.error("session create failed:", err.message);
    return fail(res, 500, "SESSION_FAILED", "Chat session start nahi ho paya.");
  }
  ctx.sessionId = session.sessionId;

  if (session.counters && session.counters.attack >= MAX_ATTACKS_PER_SESSION) {
    res.set("Retry-After", "600");
    return fail(res, 429, "RATE_LIMITED", "Is session me bahut zyada invalid requests aayi hain. Thodi der baad try kijiye.");
  }

  const abort = new AbortController();
  let clientClosed = false;
  res.on("close", () => {
    if (!res.writableEnded) {
      clientClosed = true;
      abort.abort();
    }
  });

  openSse(res);

  const auditBase = {
    orgId: session.orgId,
    userId: session.userId,
    userModel: ctx.accountType,
    role: ctx.role,
    sessionId: session.sessionId,
  };

  let result = null;
  try {
    result = await processMessage(ctx, session, text, { signal: abort.signal });

    if (result.status !== "aborted" && !clientClosed) {
      for (const chunk of toChunks(result.reply)) {
        if (clientClosed) break;
        sendEvent(res, "token", { text: chunk });
        await wait(12);
      }
    }

    if (!clientClosed && result.card) {
      sendEvent(res, "card", result.card);
    }

    if (!clientClosed && result.confirm) {
      sendEvent(res, "confirm", result.confirm);
    }

    if (!clientClosed && result.status !== "aborted") {
      const messageId = new mongoose.Types.ObjectId();
      await appendMessages(
        ctx,
        session.sessionId,
        [
          { role: "user", content: text, intent: result.intent },
          { _id: messageId, role: "assistant", content: result.reply, intent: result.intent },
        ],
        { intent: result.intent, tool: result.tool },
      );
      sendEvent(res, "done", { sessionId: session.sessionId, intent: result.intent, messageId: String(messageId) });
    }
  } catch (err) {
    logger.error("message pipeline failed:", err.message);
    result = { intent: "error", status: "error", errorCode: "PIPELINE_FAILED", event: "message" };
    sendEvent(res, "error", { code: "PIPELINE_FAILED", message: t("error", ctx.lang) });
  } finally {
    await ChatAudit.record({
      ...auditBase,
      event: result.event || "message",
      intent: result.intent,
      tool: result.tool,
      topic: result.topic,
      emotion: result.emotion,
      language: result.language,
      confidence: result.confidence,
      params: result.params,
      message: text,
      status: result.status || "ok",
      errorCode: result.errorCode,
      latencyMs: Date.now() - startedAt,
    });
    closeSse(res);
  }
};

const confirm = async (req, res) => {
  const ctx = requireCtx(req, res);
  if (!ctx) return;

  if (!getRollout().writeAllowed(ctx)) {
    return fail(res, 501, "NOT_IMPLEMENTED", "Chatbot se actions abhi enable nahi hain.");
  }

  const body = req.body || {};
  const { sessionId, actionId, decision } = body;
  if (typeof sessionId !== "string" || typeof actionId !== "string" || !["yes", "no"].includes(decision)) {
    return fail(res, 400, "VALIDATION_FAILED", "sessionId, actionId aur decision (yes/no) zaruri hain.");
  }

  const session = await findSession(ctx, sessionId);
  if (!session) return fail(res, 404, "NOT_FOUND", "Chat session nahi mila.");
  ctx.sessionId = session.sessionId;

  const startedAt = Date.now();
  let result;
  try {
    result = await getEngine().confirm({ ctx, sessionId: session.sessionId, actionId, decision, lang: ctx.lang, deps: {} });
  } catch (err) {
    logger.error("confirm failed:", err.message);
    result = { status: "error", reply: t("error", ctx.lang), errorCode: "CONFIRM_FAILED" };
  }

  const audit = (extra = {}) =>
    ChatAudit.record({
      orgId: session.orgId,
      userId: session.userId,
      userModel: ctx.accountType,
      role: ctx.role,
      sessionId: session.sessionId,
      event: result.status === "ok" && !result.replay ? "write_action" : "confirm",
      intent: "action",
      tool: result.toolName || null,
      params: { actionId, decision },
      status: result.status,
      errorCode: result.errorCode || null,
      latencyMs: Date.now() - startedAt,
      ...extra,
    });

  if (result.status === "invalid") {
    await audit();
    return fail(res, 400, "VALIDATION_FAILED", "Confirm request sahi format me nahi hai.");
  }
  if (result.status === "expired") {
    await audit();
    return fail(res, 410, "EXPIRED_CONFIRMATION", result.reply);
  }

  openSse(res);
  try {
    if (result.status === "error") {
      sendEvent(res, "error", { code: result.errorCode || "CONFIRM_FAILED", message: result.reply });
    } else {
      for (const chunk of toChunks(result.reply || "")) {
        sendEvent(res, "token", { text: chunk });
        await wait(12);
      }
      if (result.card) sendEvent(res, "card", result.card);
      const messageId = new mongoose.Types.ObjectId();
      await appendMessages(ctx, session.sessionId, [{ _id: messageId, role: "assistant", content: result.reply || "-", intent: "action" }], { intent: "action", tool: result.toolName || null });
      sendEvent(res, "done", { sessionId: session.sessionId, intent: "action", messageId: String(messageId) });
    }
  } catch (err) {
    logger.error("confirm stream failed:", err.message);
  } finally {
    await audit();
    closeSse(res);
  }
};

const history = async (req, res) => {
  const ctx = requireCtx(req, res);
  if (!ctx) return;

  const requestedId = typeof req.query.sessionId === "string" ? req.query.sessionId : null;
  const session = requestedId ? await findSession(ctx, requestedId) : await findLatestSession(ctx);

  if (!session) {
    return res.status(200).json({ success: true, sessionId: null, messages: [] });
  }
  return res.status(200).json({
    success: true,
    sessionId: session.sessionId,
    messages: toPublicMessages(session),
  });
};

const clear = async (req, res) => {
  const ctx = requireCtx(req, res);
  if (!ctx) return;
  const ChatSession = require("../models/ChatSession");
  const result = await ChatSession.deleteMany({
    userId: new mongoose.Types.ObjectId(ctx.userId),
    orgId: new mongoose.Types.ObjectId(ctx.orgId),
  });
  return res.status(200).json({ success: true, cleared: result.deletedCount || 0 });
};

const feedback = async (req, res) => {
  const ctx = requireCtx(req, res);
  if (!ctx) return;

  const body = req.body || {};
  const { sessionId, messageId, rating } = body;
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";

  if (typeof sessionId !== "string" || typeof messageId !== "string" || !["up", "down"].includes(rating)) {
    return fail(res, 400, "VALIDATION_FAILED", "sessionId, messageId aur rating (up/down) zaruri hain.");
  }

  const session = await findSession(ctx, sessionId);
  if (!session) return fail(res, 404, "NOT_FOUND", "Chat session nahi mila.");

  const result = await setFeedback(ctx, sessionId, messageId, { rating, reason });
  if (!result.matchedCount) return fail(res, 404, "NOT_FOUND", "Message nahi mila.");

  await ChatAudit.record({
    orgId: session.orgId,
    userId: session.userId,
    userModel: ctx.accountType,
    role: ctx.role,
    sessionId,
    event: "feedback",
    status: rating,
    message: reason || null,
  });

  return res.status(200).json({ success: true });
};

const reminders = async (req, res) => {
  const ctx = requireCtx(req, res);
  if (!ctx) return;
  const items = await require("../core/reminders").getReminders(ctx);
  return res.status(200).json({ success: true, items });
};

module.exports = { health, message, confirm, history, feedback, clear, reminders };
