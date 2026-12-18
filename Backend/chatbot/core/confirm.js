const crypto = require("crypto");
const config = require("../config/env");
const { L } = require("../tools/i18n");

const YES_RE = /^\s*(yes|y|haan|han|ha|haa|ji|ji\s*haan|ok|okay|kar\s*do|karo|theek\s*hai|thik\s*hai|confirm|confirmed|sahi\s*hai|done)\s*[.!]*\s*$/i;
const NO_RE = /^\s*(no|n|nahi|nahin|na|mat\s*karo|cancel|rehne\s*do|rehne\s*de|ruko|stop|galat\s*hai)\s*[.!]*\s*$/i;

const EMPTY_PENDING = { actionId: null, tool: null, params: null, data: null, title: null, details: [], key: null, lang: null, expiresAt: null };

const classifyAnswer = (text) => {
  const s = String(text || "");
  if (YES_RE.test(s)) return "yes";
  if (NO_RE.test(s)) return "no";
  return null;
};

const stable = (value) => {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
};

const makeKey = (ctx, tool, params, data) =>
  crypto.createHash("sha256").update(`${ctx.orgId}|${ctx.userId}|${tool.name}|${stable(params)}|${data && data.key ? String(data.key) : ""}`).digest("hex");

const detailLines = (details) =>
  (Array.isArray(details) ? details : [])
    .map((d) => (typeof d === "string" ? d : d && d.label ? `${d.label}: ${d.value}` : d && d.value ? String(d.value) : ""))
    .filter(Boolean)
    .slice(0, 12);

const messages = {
  prompt: (lang, minutes) =>
    L(lang, `Neeche details check kijiye aur "Yes" bolkar confirm kijiye. Ye ${minutes} min me expire ho jayega.`, `Please check the details below and confirm with "Yes". This expires in ${minutes} min.`, `नीचे की जानकारी जाँचिए और "Yes" बोलकर कन्फ़र्म कीजिए। यह ${minutes} मिनट में एक्सपायर हो जाएगा।`),
  expired: (lang) =>
    L(lang, "Ye confirmation expire ho gaya ya pehle hi use ho chuka hai. Dobara request bhejiye.", "This confirmation has expired or was already used. Please send the request again.", "यह कन्फ़र्मेशन एक्सपायर हो गया या पहले ही इस्तेमाल हो चुका है। कृपया रिक्वेस्ट दोबारा भेजिए।"),
  cancelled: (lang) => L(lang, "Theek hai, kuch nahi kiya gaya. Aur kuch chahiye to bataiye.", "Okay, nothing was done. Tell me if you need anything else.", "ठीक है, कुछ नहीं किया गया। और कुछ चाहिए तो बताइए।"),
  busy: (lang) => L(lang, "Aapki request abhi process ho rahi hai. Thodi der baad history dekhiye.", "Your request is still being processed. Please check back in a moment.", "आपकी रिक्वेस्ट अभी प्रोसेस हो रही है। थोड़ी देर बाद देखिए।"),
  duplicate: (lang) => L(lang, "Ye request abhi hi ho chuki hai, dobara nahi banayi gayi.", "This request was just completed, so it was not created again.", "यह रिक्वेस्ट अभी हो चुकी है, इसलिए दोबारा नहीं बनाई गई।"),
  notAllowed: (lang) => L(lang, "Ye action aapke account ke liye available nahi hai.", "This action isn't available for your account.", "यह एक्शन आपके अकाउंट के लिए उपलब्ध नहीं है।"),
  failedBefore: (lang) => L(lang, "Pichli koshish poori nahi ho payi. Dobara request bhejiye.", "The earlier attempt did not complete. Please send the request again.", "पिछली कोशिश पूरी नहीं हो पाई। कृपया रिक्वेस्ट दोबारा भेजिए।"),
};

const createMongoStore = () => {
  const ChatSession = require("../models/ChatSession");
  const ChatAction = require("../models/ChatAction");
  const { ChatActionLock } = ChatAction;
  const scope = (ctx, sessionId) => ({ sessionId, userId: ctx.userId, orgId: ctx.orgId });
  const isDup = (err) => err && (err.code === 11000 || /E11000/.test(String(err.message)));

  return {
    savePending: (ctx, sessionId, pending) => ChatSession.updateOne(scope(ctx, sessionId), { $set: { pending } }),
    claimPending: async (ctx, sessionId, actionId) => {
      const before = await ChatSession.findOneAndUpdate({ ...scope(ctx, sessionId), "pending.actionId": actionId }, { $set: { pending: EMPTY_PENDING } }, { returnDocument: "before" }).lean();
      return before && before.pending && before.pending.actionId === actionId ? before.pending : null;
    },
    clearPending: (ctx, sessionId) => ChatSession.updateOne(scope(ctx, sessionId), { $set: { pending: EMPTY_PENDING } }),
    findAction: (ctx, actionId) => ChatAction.findOne({ actionId, orgId: ctx.orgId, userId: ctx.userId }).lean(),
    createAction: async (doc) => {
      try {
        await ChatAction.create(doc);
        return true;
      } catch (err) {
        if (isDup(err)) return false;
        throw err;
      }
    },
    updateAction: (actionId, patch) => ChatAction.updateOne({ actionId }, { $set: patch }),
    acquireLock: async (key, actionId, expiresAt, now) => {
      try {
        await ChatActionLock.create({ key, actionId, expiresAt });
        return true;
      } catch (err) {
        if (!isDup(err)) throw err;
        const taken = await ChatActionLock.findOneAndUpdate({ key, expiresAt: { $lt: now } }, { $set: { actionId, expiresAt } }, { returnDocument: "after" }).lean();
        return !!(taken && taken.actionId === actionId);
      }
    },
    releaseLock: (key, actionId) => ChatActionLock.deleteOne({ key, actionId }),
  };
};

const createConfirmEngine = ({ store, runConfirmed, registry, now = () => new Date(), ttlMs = config.confirmTtlMs, dedupeMs = config.dedupeWindowMs } = {}) => {
  let st = store || null;
  let run = runConfirmed || null;
  let reg = registry || null;
  const S = () => (st = st || createMongoStore());
  const R = () => (run = run || require("../tools/runner").runConfirmed);
  const G = () => (reg = reg || require("../tools").getRegistry());

  const request = async ({ tool, ctx, params, lang = "hinglish", data = null }) => {
    if (!ctx.sessionId) return { status: "error", reply: "", errorCode: "SESSION_FAILED" };
    const shaped = tool.confirmDetails(ctx, params, lang, data) || {};
    const details = detailLines(shaped.details);
    const actionId = crypto.randomUUID();
    const expiresAt = new Date(now().getTime() + ttlMs);
    const title = shaped.title || L(lang, "Kripya confirm kijiye", "Please confirm", "कृपया कन्फ़र्म कीजिए");
    const pending = { actionId, tool: tool.name, params, data, title, details, key: makeKey(ctx, tool, params, data), lang, expiresAt };
    await S().savePending(ctx, ctx.sessionId, pending);
    return {
      status: "confirm",
      reply: messages.prompt(lang, Math.round(ttlMs / 60000)),
      confirm: { actionId, title, details, expiresAt: expiresAt.toISOString() },
      errorCode: null,
      toolName: tool.name,
    };
  };

  const confirm = async ({ ctx, sessionId, actionId, decision, lang = "hinglish", deps = {} }) => {
    if (typeof actionId !== "string" || !actionId || !sessionId || !["yes", "no"].includes(decision)) {
      return { status: "invalid", reply: "", errorCode: "VALIDATION_FAILED" };
    }

    const existing = await S().findAction(ctx, actionId);
    if (existing) {
      if (existing.status === "executed") return { status: "ok", replay: true, reply: existing.resultReply || messages.duplicate(lang), card: existing.resultCard || null, errorCode: "DUPLICATE_REQUEST", toolName: existing.tool, actionId };
      if (existing.status === "started") return { status: "busy", reply: messages.busy(lang), errorCode: "DUPLICATE_REQUEST", toolName: existing.tool, actionId };
      return { status: "expired", reply: messages.failedBefore(lang), errorCode: "EXPIRED_CONFIRMATION", toolName: existing.tool, actionId };
    }

    const claimed = await S().claimPending(ctx, sessionId, actionId);
    if (!claimed) return { status: "expired", reply: messages.expired(lang), errorCode: "EXPIRED_CONFIRMATION", actionId };
    const useLang = claimed.lang || lang;

    if (decision === "no") return { status: "cancelled", reply: messages.cancelled(useLang), errorCode: null, toolName: claimed.tool, actionId };
    if (!claimed.expiresAt || new Date(claimed.expiresAt).getTime() < now().getTime()) {
      return { status: "expired", reply: messages.expired(useLang), errorCode: "EXPIRED_CONFIRMATION", toolName: claimed.tool, actionId };
    }

    const tool = G().get(claimed.tool);
    if (!tool || tool.risk === "read" || !tool.roles.includes(ctx.role)) {
      return { status: "rejected", reply: messages.notAllowed(useLang), errorCode: "ROLE_NOT_ALLOWED", toolName: claimed.tool, actionId };
    }

    const locked = await S().acquireLock(claimed.key, actionId, new Date(now().getTime() + dedupeMs), now());
    if (!locked) return { status: "rejected", reply: messages.duplicate(useLang), errorCode: "DUPLICATE_REQUEST", toolName: tool.name, actionId };

    const created = await S().createAction({ actionId, orgId: ctx.orgId, userId: ctx.userId, sessionId, tool: tool.name, key: claimed.key, status: "started", params: tool.redactParams ? tool.redactParams(claimed.params) : claimed.params });
    if (!created) {
      await S().releaseLock(claimed.key, actionId);
      return { status: "busy", reply: messages.busy(useLang), errorCode: "DUPLICATE_REQUEST", toolName: tool.name, actionId };
    }

    const outcome = await R()({ tool, ctx, params: claimed.params, data: claimed.data, lang: useLang, deps });

    if (outcome.status === "ok") {
      await S().updateAction(actionId, { status: "executed", resultReply: outcome.reply, resultCard: outcome.card || null });
      return { ...outcome, toolName: tool.name, actionId };
    }
    await S().updateAction(actionId, { status: outcome.status === "rejected" ? "rejected" : "failed", errorCode: outcome.errorCode || null, resultReply: outcome.reply || null });
    await S().releaseLock(claimed.key, actionId);
    return { ...outcome, toolName: tool.name, actionId };
  };

  const clearPending = (ctx, sessionId) => (sessionId ? S().clearPending(ctx, sessionId) : null);

  const isActive = (pending) => !!(pending && pending.actionId && pending.expiresAt && new Date(pending.expiresAt).getTime() > now().getTime());

  return { request, confirm, clearPending, isActive };
};

let defaultEngine = null;
const getEngine = () => {
  if (!defaultEngine) defaultEngine = createConfirmEngine();
  return defaultEngine;
};

module.exports = { createConfirmEngine, getEngine, classifyAnswer, makeKey, EMPTY_PENDING, YES_RE, NO_RE };
