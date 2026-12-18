require("dotenv").config();
const config = require("../config/env");
const ollama = require("../llm/ollama.client");

(async () => {
  const started = Date.now();
  const health = await ollama.health();
  if (!health.reachable) { console.error("Ollama is not reachable at", config.ollama.url); process.exit(1); }
  console.log("models installed:", health.models.join(", "));
  const missing = Object.entries(health.required || {}).filter(([, v]) => v && v.installed === false);
  if (missing.length) { console.error("MISSING models:", missing.map(([k, v]) => `${k}=${v.model}`).join(", "), "-> run: ollama pull <model>"); process.exit(1); }

  const steps = [
    ["router", () => ollama.chat({ model: config.ollama.routerModel, messages: [{ role: "user", content: "ping" }], numPredict: 1, retries: 0, timeoutMs: 120000 })],
    ["reply", () => ollama.chat({ model: config.ollama.replyModel, messages: [{ role: "user", content: "ping" }], numPredict: 1, retries: 0, timeoutMs: 180000 })],
    ["embed", () => ollama.embedOne("ping")],
  ];
  let failed = 0;
  for (const [name, fn] of steps) {
    const t0 = Date.now();
    try { await fn(); console.log(`${name}: loaded in ${Date.now() - t0}ms`); } catch (err) { failed += 1; console.log(`${name}: FAILED ${err.code || err.message}`); }
  }
  console.log(`warmup done in ${Date.now() - started}ms`);
  process.exit(failed ? 1 : 0);
})();
