const config = require("../config/env");
const ollama = require("../llm/ollama.client");
const UnansweredQuery = require("../models/UnansweredQuery");
const ChatAudit = require("../models/ChatAudit");
const { buildCtx } = require("../core/session");
const { collect } = require("../core/metrics");
const { getRollout } = require("../config/rollout");
const { logger } = require("../utils/logger");

const ADMIN_ROLES = new Set(["admin", "superadmin"]);

const fail = (res, status, code, message) => res.status(status).json({ success: false, code, message });

const requireAdmin = (req, res) => {
  const ctx = buildCtx(req);
  if (!ctx || !ADMIN_ROLES.has(ctx.role)) {
    fail(res, 403, "ROLE_NOT_ALLOWED", "Ye sirf admin ke liye hai.");
    return null;
  }
  return ctx;
};

const intParam = (value, fallback, min, max) => {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

const metrics = async (req, res) => {
  const ctx = requireAdmin(req, res);
  if (!ctx) return;
  const hours = intParam(req.query.hours, 24, 1, 720);
  const [summary, ollamaStatus] = await Promise.all([collect({ orgId: ctx.orgId, hours }), ollama.health()]);
  return res.status(200).json({
    success: true,
    metrics: summary,
    ollama: { reachable: !!ollamaStatus.reachable, ok: !!ollamaStatus.ok, models: ollamaStatus.models || [], required: ollamaStatus.required || {} },
    rollout: getRollout().getState(),
    config: { retentionDays: config.retentionDays, rateLimitPerMin: config.rateLimitPerMin },
  });
};

const unanswered = async (req, res) => {
  const ctx = requireAdmin(req, res);
  if (!ctx) return;
  const days = intParam(req.query.days, 7, 1, 90);
  const limit = intParam(req.query.limit, 50, 1, 200);
  const status = ["open", "resolved", "ignored"].includes(req.query.status) ? req.query.status : "open";
  const items = await UnansweredQuery.weeklyReport({ days, limit, orgId: ctx.orgId, status });
  return res.status(200).json({ success: true, days, status, items });
};

const resolveUnanswered = async (req, res) => {
  const ctx = requireAdmin(req, res);
  if (!ctx) return;
  const body = req.body || {};
  const status = body.status === "ignored" ? "ignored" : "resolved";
  if (typeof body.queryKey !== "string" || !body.queryKey.trim() || body.queryKey.length > 200) {
    return fail(res, 400, "VALIDATION_FAILED", "queryKey zaruri hai.");
  }
  const result = await UnansweredQuery.markResolved(body.queryKey.trim(), status, ctx.orgId);
  await ChatAudit.record({
    orgId: ctx.orgId,
    userId: ctx.userId,
    userModel: ctx.accountType,
    role: ctx.role,
    event: "admin_unanswered",
    status,
    message: body.queryKey.slice(0, 100),
  });
  logger.info(`unanswered ${status} by ${ctx.role} (${result.modifiedCount || 0} rows)`);
  return res.status(200).json({ success: true, updated: result.modifiedCount || 0 });
};

module.exports = { metrics, unanswered, resolveUnanswered };
