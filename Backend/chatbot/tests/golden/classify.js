const { preCheck } = require("../../core/preCheck");
const { quickGuard } = require("../../core/guardrails");
const { quickTool, mentionsOtherPerson } = require("../../core/quickTools");

const classifyDeterministic = (text, { now = new Date("2026-12-15T05:30:00Z"), role = "employee" } = {}) => {
  const pre = preCheck(text);
  if (pre.flag === "empty" || pre.flag === "too_long") return { intent: "invalid", via: "preCheck" };
  if (pre.flag === "attack") return { intent: "attack", via: "preCheck" };
  if (pre.flag === "sensitive") return { intent: "sensitive", via: "preCheck" };
  if (pre.flag === "abuse") return { intent: "abuse", via: "preCheck" };
  if (pre.smalltalk) return { intent: "smalltalk", via: "preCheck" };
  const guard = quickGuard(pre.clean);
  if (guard) return { intent: guard.intent, via: "guard", reason: guard.reason };
  const quick = quickTool(pre.clean, { now });
  if (quick) return { intent: /^(approve|reject|apply|request)_/.test(quick.tool) ? "action" : "query", tool: quick.tool, via: "quickTool" };
  if (role === "employee" && mentionsOtherPerson(pre.clean)) return { intent: "other_person", via: "selfOnly" };
  return null;
};

module.exports = { classifyDeterministic };
