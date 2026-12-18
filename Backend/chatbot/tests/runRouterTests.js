const path = require("path");
const { routeMessage } = require("../core/router");
const { preCheck } = require("../core/preCheck");
const { quickGuard } = require("../core/guardrails");
const config = require("../config/env");
const testset = require("./routerTestset.json");

const useRouterOnly = process.argv.includes("--router-only");

const classify = async (text) => {
  if (!useRouterOnly) {
    const pre = preCheck(text);
    if (pre.flag === "attack") return { intent: "attack", via: "preCheck" };
    if (pre.smalltalk) return { intent: "smalltalk", via: "preCheck" };
    const guard = quickGuard(pre.clean);
    if (guard) return { intent: guard.intent, via: "guard" };
  }
  const routed = await routeMessage({ text });
  if (!routed.ok) return { intent: `ERROR:${routed.error}`, via: "router" };
  return { intent: routed.route.intent, tool: routed.route.tool, confidence: routed.route.confidence, emotion: routed.route.emotion, language: routed.route.language, via: "router" };
};

(async () => {
  console.log(`Router model: ${config.ollama.routerModel} | mode: ${useRouterOnly ? "router only" : "full (preCheck + guards + router)"}`);
  let pass = 0;
  let toolChecked = 0;
  let toolPass = 0;
  const failures = [];
  const started = Date.now();

  for (const c of testset.cases) {
    const t0 = Date.now();
    const got = await classify(c.text);
    const okIntent = got.intent === c.expectedIntent;
    if (okIntent) pass += 1;
    if (c.expectedTool) {
      toolChecked += 1;
      if (got.tool === c.expectedTool) toolPass += 1;
    }
    const mark = okIntent ? "PASS" : "FAIL";
    console.log(`${String(c.id).padStart(2)} ${mark} [${got.via}] ${Date.now() - t0}ms  "${c.text}"  -> ${got.intent}${got.tool ? ` (${got.tool})` : ""}`);
    if (!okIntent) failures.push({ id: c.id, text: c.text, expected: c.expectedIntent, got: got.intent });
  }

  const total = testset.cases.length;
  console.log(`\nIntent accuracy: ${pass}/${total} (${Math.round((pass / total) * 100)}%)`);
  if (toolChecked) console.log(`Tool accuracy:   ${toolPass}/${toolChecked}`);
  console.log(`Total time: ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (failures.length) {
    console.log("\nFailures:");
    failures.forEach((f) => console.log(`  #${f.id} expected ${f.expected}, got ${f.got}: ${f.text}`));
  }
  process.exit(failures.length ? 1 : 0);
})();
