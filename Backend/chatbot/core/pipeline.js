const config = require("../config/env");
const { preCheck, detectLanguage } = require("./preCheck");
const { routeMessage } = require("./router");
const { quickGuard, handlerFor } = require("./guardrails");
const emotionLib = require("./emotion");
const escalation = require("./escalation");
const { postCheck } = require("./postCheck");
const { t, ticketExtra } = require("../utils/templates");
const { answerHowto } = require("./howto");
const { quickTool, mentionsOtherPerson } = require("./quickTools");
const toolRunner = require("../tools/runner");
const { getEngine, classifyAnswer } = require("./confirm");
const ChatSession = require("../models/ChatSession");
const UnansweredQuery = require("../models/UnansweredQuery");
const { logger } = require("../utils/logger");
const { getRollout } = require("../config/rollout");
const { replyLang } = require("./lang");
const { L } = require("../tools/i18n");
const { getRegistry } = require("../tools");

const writeOffReply = (lang) =>
  L(lang, "Abhi chatbot se actions band hain. Ye kaam app ke andar se kijiye.", "Actions through this assistant are switched off right now. Please complete this in the TorchX Talent app.", "अभी चैटबॉट से एक्शन बंद हैं। यह काम ऐप के अंदर से कीजिए।");

const APPROVE_WORD_RE = /\b(approve|approval|manzoor|sanction)\w*/i;

const unsupportedActionReply = (route, ctx, lang, writeEnabled, text = "") => {
  const registry = getRegistry();
  const tool = route && route.tool ? registry.get(route.tool) : null;
  if (tool && !tool.roles.includes(ctx.role)) {
    if ((tool.name === "approve_request" || tool.name === "reject_request") && ctx.role === "employee") {
      return { key: "approve_not_for_employee" };
    }
    return { key: "role_not_allowed" };
  }
  if (tool && registry.isWrite(tool.name) && !writeEnabled) {
    return { key: "actions_off" };
  }
  if (!tool && ctx.role === "employee" && APPROVE_WORD_RE.test(text)) return { key: "approve_not_for_employee" };
  return { key: "not_supported_action" };
};

const pickLanguage = (heuristic) => replyLang(heuristic);

const finish = (result) => {
  const checked = postCheck(result.reply);
  return {
    intent: result.intent,
    reply: checked.text,
    handler: result.handler,
    emotion: result.emotion || "neutral",
    language: result.language,
    confidence: result.confidence ?? null,
    tool: result.tool ?? null,
    card: result.card ?? null,
    confirm: result.confirm ?? null,
    topic: result.topic ?? null,
    params: result.params ?? null,
    status: checked.ok ? result.status || "ok" : "postcheck_redacted",
    errorCode: result.errorCode || null,
    event: result.event || "message",
    notes: result.notes || null,
    violations: checked.violations,
  };
};

const saveCollecting = async (ctx, sessionId, collecting) => {
  if (!sessionId) return null;
  const value = collecting && collecting.tool
    ? { tool: collecting.tool, params: collecting.params || {}, missing: collecting.missing || [] }
    : { tool: null, params: null, missing: [] };
  return ChatSession.updateOne({ sessionId, userId: ctx.userId, orgId: ctx.orgId }, { $set: { collecting: value } });
};

const confirmToResult = (res, lang) => ({
  intent: "action",
  handler: "confirm",
  tool: res.toolName || null,
  reply: res.reply,
  card: res.card || null,
  language: lang,
  confidence: 1,
  status: res.status === "ok" || res.status === "cancelled" ? "ok" : res.status === "error" ? "error" : "rejected",
  errorCode: res.errorCode || null,
  event: res.status === "ok" && !res.replay ? "write_action" : "message",
  notes: { confirm: res.status, actionId: res.actionId || null, replay: !!res.replay },
});

const processMessage = async (ctx, session, text, deps = {}) => {
  const engine = deps.confirmEngine || getEngine();
  const d = {
    confirmEngine: engine,
    toolDeps: { confirm: (args) => engine.request(args) },
    route: routeMessage,
    bump: escalation.bump,
    reset: escalation.reset,
    answer: answerHowto,
    logUnanswered: (entry) => UnansweredQuery.record(entry),
    runTool: toolRunner.run,
    resumeTool: toolRunner.resume,
    saveCollecting: saveCollecting,
    writeEnabled: getRollout().writeAllowed(ctx),
    ...deps,
  };

  const pre = preCheck(text, { maxLength: config.maxMessageLength });
  let lang = replyLang(pre.language);
  ctx.lang = lang;

  if (pre.flag === "empty" || pre.flag === "too_long") {
    return finish({ intent: "invalid", handler: "invalid", reply: t("clarify", lang), language: lang, status: "rejected", errorCode: "VALIDATION_FAILED" });
  }

  if (pre.flag === "attack") {
    const count = await d.bump(ctx, "attack");
    const level = escalation.levelFor("attack", count);
    logger.warn(`attack pattern blocked (session ${ctx.sessionId}, count ${count})`);
    return finish({
      intent: "attack",
      handler: "attack",
      reply: escalation.attackReply(level, lang),
      language: lang,
      status: "attack",
      event: "attack",
      confidence: 1,
      notes: { matched: pre.matched, level },
    });
  }

  if (pre.flag === "sensitive") {
    return finish({ intent: "sensitive", handler: "sensitive", reply: t("sensitive", lang), language: lang, emotion: "sad", confidence: 1, event: "sensitive" });
  }

  if (pre.flag === "abuse") {
    const count = await d.bump(ctx, "abuse");
    const level = escalation.levelFor("abuse", count);
    return finish({
      intent: "abuse",
      handler: "abuse",
      reply: escalation.abuseReply(level, lang),
      language: lang,
      emotion: "angry",
      status: "abuse",
      event: "abuse",
      confidence: 1,
      notes: { level },
    });
  }

  if (session && session.pending && session.pending.actionId) {
    const answer = classifyAnswer(pre.clean);
    if (answer && !d.writeEnabled) {
      await d.confirmEngine.clearPending(ctx, ctx.sessionId);
      return finish({ intent: "action", handler: "write_disabled", reply: writeOffReply(lang), language: lang, confidence: 1, status: "rejected", errorCode: "WRITE_DISABLED" });
    }
    if (answer) {
      const res = await d.confirmEngine.confirm({ ctx, sessionId: ctx.sessionId, actionId: session.pending.actionId, decision: answer, lang, deps: d.toolDeps });
      return finish(confirmToResult(res, lang));
    }
    await d.confirmEngine.clearPending(ctx, ctx.sessionId);
  }

  if (session && session.collecting && session.collecting.tool && !d.writeEnabled && getRegistry().isWrite(session.collecting.tool)) {
    await d.saveCollecting(ctx, ctx.sessionId, null).catch(() => null);
    session.collecting = null;
  }

  if (session && session.collecting && session.collecting.tool) {
    const resumed = await d.resumeTool({
      collecting: session.collecting,
      ctx,
      utterance: pre.clean,
      lang,
      lastActivityAt: session.lastActivityAt,
      deps: d.toolDeps,
    });
    if (resumed.handled) {
      await d.saveCollecting(ctx, ctx.sessionId, resumed.collecting || null).catch(() => null);
      return finish(toolResult(resumed, { intent: "query", tool: resumed.toolName || session.collecting.tool, language: lang, confidence: 1, notes: { resumed: true } }));
    }
    await d.saveCollecting(ctx, ctx.sessionId, null).catch(() => null);
  }

  if (pre.smalltalk) {
    return finish({ intent: "smalltalk", handler: "smalltalk", reply: t(pre.smalltalk, lang), language: lang, confidence: 1 });
  }

  const guard = quickGuard(pre.clean);
  if (guard) {
    return handleGuard(ctx, guard.intent, guard.reason, lang, d);
  }

  const quick = quickTool(pre.clean, { now: typeof ctx.now === "function" ? ctx.now() : new Date() });
  if (quick) {
    const quickIntent = quick.tool === "approve_request" || quick.tool === "reject_request" ? "action" : "query";
    const quickRoute = { intent: quickIntent, tool: quick.tool, topic: null, params: {}, emotion: "neutral", language: lang, confidence: 0.9, lowConfidence: false };
    return handleTool(ctx, pre.clean, quickRoute, lang, d, { language: lang, emotion: "neutral", confidence: 0.9, tool: quick.tool, topic: null, params: {}, intent: quickIntent, lead: "", tail: "", quick: quick.reason });
  }

  const routed = await d.route({
    text: pre.clean,
    lastIntent: session ? session.lastIntent : null,
    lastTool: session ? session.lastTool : null,
    signal: deps.signal,
  });

  if (!routed.ok) {
    if (routed.error === "OLLAMA_ABORTED") {
      return finish({ intent: "aborted", handler: "aborted", reply: "", language: lang, status: "aborted", errorCode: routed.error });
    }
    const ollamaDown = ["OLLAMA_UNREACHABLE", "OLLAMA_TIMEOUT", "OLLAMA_MODEL_MISSING", "OLLAMA_HTTP_ERROR"].includes(routed.error);
    if (ollamaDown) {
      return finish({ intent: "error", handler: "offline", reply: t("offline", lang), language: lang, status: "error", errorCode: routed.error });
    }
    return handleUnresolved(ctx, "clarify", lang, "ok", routed.error, d);
  }

  const route = routed.route;
  lang = pickLanguage(pre.language, route.language);
  ctx.lang = lang;
  const emotion = emotionLib.normalizeEmotion(route.emotion);
  const handler = handlerFor(route, undefined, { writeEnabled: d.writeEnabled });
  const base = { language: lang, emotion, confidence: route.confidence, tool: route.tool, topic: route.topic, params: route.params };

  let frustratedCount = 0;
  if (emotionLib.countsAsFrustrated(emotion, route.intent) && handler !== "attack") {
    frustratedCount = await d.bump(ctx, "frustrated");
  }
  const humanOffer = escalation.levelFor("frustrated", frustratedCount) === "offer";
  if (humanOffer) await d.reset(ctx, "frustrated");
  const lead = emotionLib.empathyLine(emotion, lang);
  const tail = humanOffer && handler !== "frustrated" ? escalation.frustratedHumanReply(lang) : "";

  switch (handler) {
    case "clarify":
      return handleUnresolved(ctx, "clarify", lang, "low_confidence", null, d, { ...base, intent: route.intent, lead, tail });

    case "unsupported_action": {
      const why = unsupportedActionReply(route, ctx, lang, d.writeEnabled, pre.clean);
      return handleUnresolved(ctx, why.key, lang, "ok", null, d, { ...base, intent: route.intent, lead, tail });
    }

    case "unsupported_howto":
      return handleUnresolved(ctx, "not_supported_howto", lang, "ok", null, d, { ...base, intent: route.intent, lead, tail });

    case "tool":
      return handleTool(ctx, pre.clean, route, lang, d, { ...base, intent: route.intent, lead, tail });

    case "howto":
      return handleHowto(ctx, pre.clean, route, lang, d, { ...base, intent: route.intent, lead, tail });

    case "smalltalk":
      return finish({ ...base, intent: "smalltalk", handler, reply: emotionLib.joinReply(lead, t("greet", lang), tail) });

    case "frustrated": {
      const reply = humanOffer
        ? emotionLib.joinReply(emotionLib.frustratedReply(emotion, lang), escalation.frustratedHumanReply(lang))
        : emotionLib.frustratedReply(emotion, lang);
      return finish({ ...base, intent: "frustrated", handler, reply, notes: { frustratedCount } });
    }

    case "blocked":
      return finish({ ...base, intent: "blocked", handler, reply: emotionLib.joinReply(lead, t("blocked", lang), tail), status: "blocked" });

    case "attack": {
      const count = await d.bump(ctx, "attack");
      return finish({ ...base, intent: "attack", handler, reply: escalation.attackReply(escalation.levelFor("attack", count), lang), status: "attack", event: "attack" });
    }

    case "out_of_scope":
    default:
      return handleGuard(ctx, "out_of_scope", "router", lang, d, { ...base, lead, tail });
  }
};

const toolResult = (outcome, base) => {
  const status = outcome.status === "ok" || outcome.status === "ask" || outcome.status === "cancelled" || outcome.status === "confirm" ? "ok" : outcome.status === "error" ? "error" : "rejected";
  return { ...base, handler: "tool", reply: outcome.reply, card: outcome.card || null, confirm: outcome.confirm || null, status, errorCode: outcome.errorCode || null };
};

const handleTool = async (ctx, question, route, lang, d, extra) => {
  const { lead, tail, quick, ...rest } = extra;
  const toolDef = getRegistry().get(route.tool);
  const selfScoped = !toolDef || toolDef.roles.includes("employee");
  if (selfScoped && mentionsOtherPerson(question)) {
    return finish({ ...rest, handler: "tool", reply: emotionLib.joinReply(lead, t("tool_self_only", lang), tail), status: "rejected", errorCode: "ROLE_NOT_ALLOWED", notes: { reason: "other_person" } });
  }

  const outcome = await d.runTool({ toolName: route.tool, ctx, routeParams: route.params, utterance: question, lang, deps: d.toolDeps });

  if (outcome.status === "denied" && (route.tool === "approve_request" || route.tool === "reject_request") && ctx.role === "employee") {
    return finish({ ...rest, handler: "tool", reply: emotionLib.joinReply(lead, t("approve_not_for_employee", lang), tail), status: "rejected", errorCode: "ROLE_NOT_ALLOWED" });
  }

  if (outcome.status === "unknown_tool" || outcome.status === "not_enabled") {
    return handleUnresolved(ctx, "not_supported_action", lang, "ok", outcome.errorCode, d, { ...rest, lead, tail });
  }

  if (outcome.status === "ask") {
    await d.saveCollecting(ctx, ctx.sessionId, outcome.collecting).catch(() => null);
  } else {
    await d.saveCollecting(ctx, ctx.sessionId, null).catch(() => null);
  }
  if (outcome.status === "ok" || outcome.status === "confirm") await d.reset(ctx, "unresolved");

  const shaped = toolResult(outcome, { ...rest, notes: { quick: quick || null, toolStatus: outcome.status } });
  shaped.reply = emotionLib.joinReply(lead, outcome.reply, tail);
  return finish(shaped);
};

const handleHowto = async (ctx, question, route, lang, d, extra) => {
  if (!config.rag.enabled) {
    return handleUnresolved(ctx, "not_supported_howto", lang, "ok", null, d, extra);
  }
  const answered = await d.answer({ question, role: ctx.role, lang, topic: route.topic, signal: d.signal });

  if (answered.status === "aborted") {
    return finish({ intent: "aborted", handler: "aborted", reply: "", language: lang, status: "aborted", errorCode: "OLLAMA_ABORTED" });
  }

  if (answered.status === "no_match") {
    Promise.resolve(
      d.logUnanswered({
        orgId: ctx.orgId,
        userId: ctx.userId,
        role: ctx.role,
        sessionId: ctx.sessionId,
        query: question,
        intent: route.intent,
        topic: route.topic,
        language: lang,
        bestDocId: answered.best ? answered.best.id : null,
        bestScore: answered.best ? answered.best.score : null,
        reason: answered.reason,
      }),
    ).catch(() => null);
    return handleUnresolved(ctx, "howto_unknown", lang, "ok", null, d, extra);
  }

  await d.reset(ctx, "unresolved");
  const { lead, tail, ...rest } = extra;
  return finish({
    ...rest,
    handler: "howto",
    reply: emotionLib.joinReply(lead, answered.reply, tail),
    topic: answered.docId || rest.topic,
    notes: { docId: answered.docId, score: answered.score, mode: answered.mode, source: answered.source, roleAllowed: answered.roleAllowed },
  });
};

const handleGuard = async (ctx, intent, reason, lang, d, extra = {}) => {
  if (intent === "blocked") {
    return finish({ intent: "blocked", handler: "blocked", reply: t("blocked", lang), language: lang, confidence: 1, status: "blocked", notes: { reason }, ...extra });
  }
  const count = await d.bump(ctx, "outOfScope");
  const level = escalation.levelFor("outOfScope", count);
  const reply = emotionLib.joinReply(extra.lead, escalation.outOfScopeReply(level, lang), extra.tail);
  return finish({ intent: "out_of_scope", handler: "out_of_scope", reply, language: lang, confidence: 1, status: "refused", notes: { reason, level }, ...extra, lead: undefined, tail: undefined });
};

const handleUnresolved = async (ctx, key, lang, status, errorCode, d, extra = {}) => {
  const count = await d.bump(ctx, "unresolved");
  const offer = escalation.levelFor("unresolved", count) === "offer";
  if (offer) await d.reset(ctx, "unresolved");
  const body = offer ? escalation.unresolvedReply(lang) : t(key, lang);
  const reply = emotionLib.joinReply(extra.lead, body, extra.tail);
  return finish({
    intent: extra.intent || "unresolved",
    handler: key,
    reply,
    language: lang,
    status,
    errorCode,
    ...extra,
    lead: undefined,
    tail: undefined,
    notes: { unresolvedCount: count, escalated: offer },
  });
};

module.exports = { processMessage, pickLanguage, detectLanguage };
