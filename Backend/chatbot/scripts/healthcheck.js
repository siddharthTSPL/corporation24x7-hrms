require("dotenv").config();
const config = require("../config/env");

const backend = process.env.CHATBOT_HEALTH_BACKEND_URL || "http://127.0.0.1:5000/";

const get = async (url, ms = 5000) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { signal: ctrl.signal }); } finally { clearTimeout(timer); }
};

(async () => {
  const problems = [];
  try {
    const ollama = require("../llm/ollama.client");
    const h = await ollama.health();
    if (!h.reachable) problems.push("ollama unreachable");
    else Object.entries(h.required).forEach(([role, v]) => { if (!v.installed) problems.push(`model missing (${role}): ${v.model}`); });
  } catch (err) { problems.push(`ollama check failed: ${err.message}`); }
  try {
    const res = await get(backend);
    if (res.status >= 500) problems.push(`backend HTTP ${res.status}`);
  } catch (err) { problems.push(`backend unreachable: ${err.message}`); }
  if (problems.length) { console.error(`UNHEALTHY: ${problems.join("; ")}`); process.exit(1); }
  console.log("HEALTHY");
})();
