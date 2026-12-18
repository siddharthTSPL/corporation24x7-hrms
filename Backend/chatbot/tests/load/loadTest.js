const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const base = opt("url", "http://127.0.0.1:5000").replace(/\/+$/, "");
const users = Number(opt("users", "20"));
const rounds = Number(opt("rounds", "5"));
const thinkMs = Number(opt("think", "1500"));
const maxP95 = Number(opt("max-p95", "8000"));
const tokenFile = opt("tokens", "");
const mode = opt("mode", "mixed");

const tokens = (tokenFile ? fs.readFileSync(tokenFile, "utf8") : process.env.LOAD_TOKENS || "")
  .split(/[\r\n,]+/)
  .map((v) => v.trim())
  .filter(Boolean);

if (!tokens.length) {
  console.error("Need JWTs of test users: --tokens tokens.txt (one per line) or LOAD_TOKENS=a,b,c");
  process.exit(2);
}

const FAST = ["mera leave balance kitna hai", "holiday list dikhao", "aaj meri attendance kaisi hai", "salary kab aayegi", "hello"];
const LLM = ["doj kaha badlu", "kal ki sick leave laga do", "payslip kaha se download karu", "meri leave 3 din se pending hai koi nahi sunta", "attendance galat lagi hai kaise sahi karwau"];
const pool = mode === "fast" ? FAST : mode === "llm" ? LLM : [...FAST, ...LLM];

const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.max(0, Math.ceil((p / 100) * arr.length) - 1))] : null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const send = async (token, message, sessionId) => {
  const t0 = Date.now();
  const out = { ok: false, status: 0, ttfbMs: null, totalMs: null, events: 0, error: null, sessionId };
  try {
    const res = await fetch(`${base}/chatbot/message`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message, sessionId }),
    });
    out.status = res.status;
    if (!res.ok || !res.body) {
      out.error = `HTTP ${res.status}`;
      out.totalMs = Date.now() - t0;
      return out;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const ev = (block.match(/^event: (.+)$/m) || [])[1];
        const dataLine = (block.match(/^data: (.+)$/m) || [])[1];
        if (!ev) continue;
        out.events += 1;
        if (ev === "token" && out.ttfbMs === null) out.ttfbMs = Date.now() - t0;
        if (ev === "error") out.error = dataLine || "error event";
        if (ev === "done") {
          out.ok = !out.error;
          try { out.sessionId = JSON.parse(dataLine).sessionId || sessionId; } catch (e) { /* ignore */ }
        }
      }
    }
    out.totalMs = Date.now() - t0;
    if (!out.ok && !out.error) out.error = "stream ended without done event";
  } catch (err) {
    out.error = err.message;
    out.totalMs = Date.now() - t0;
  }
  return out;
};

const runUser = async (index, all) => {
  const token = tokens[index % tokens.length];
  let sessionId;
  await sleep(Math.floor(Math.random() * 500));
  for (let r = 0; r < rounds; r += 1) {
    const message = pool[(index + r) % pool.length];
    const res = await send(token, message, sessionId);
    sessionId = res.sessionId || sessionId;
    all.push({ user: index, message, ...res });
    await sleep(thinkMs);
  }
};

(async () => {
  console.log(`Load test: ${users} concurrent users x ${rounds} messages, mode=${mode}, target ${base}`);
  if (tokens.length < users) console.log(`Note: only ${tokens.length} token(s) for ${users} users; users share accounts, so per-user rate limit (CHAT_RATE_LIMIT_PER_MIN) may trigger 429.`);
  const all = [];
  const started = Date.now();
  await Promise.all(Array.from({ length: users }, (_, i) => runUser(i, all)));
  const wall = (Date.now() - started) / 1000;

  const okRows = all.filter((r) => r.ok);
  const ttfb = okRows.map((r) => r.ttfbMs).filter((v) => v !== null).sort((a, b) => a - b);
  const total = okRows.map((r) => r.totalMs).sort((a, b) => a - b);
  const errors = {};
  all.filter((r) => !r.ok).forEach((r) => { const k = r.status === 429 ? "429 rate limited" : r.error || "unknown"; errors[k] = (errors[k] || 0) + 1; });

  const summary = {
    users, rounds, mode, requests: all.length, ok: okRows.length, failed: all.length - okRows.length,
    wallSeconds: Math.round(wall * 10) / 10,
    throughputPerMin: Math.round((all.length / wall) * 60),
    firstTokenMs: { p50: pct(ttfb, 50), p95: pct(ttfb, 95), max: ttfb.length ? ttfb[ttfb.length - 1] : null },
    totalMs: { p50: pct(total, 50), p95: pct(total, 95), max: total.length ? total[total.length - 1] : null },
    errors,
  };
  const byMsg = {};
  okRows.forEach((r) => { (byMsg[r.message] = byMsg[r.message] || []).push(r.totalMs); });
  const perMessage = Object.entries(byMsg).map(([m, v]) => { v.sort((a, b) => a - b); return { message: m, n: v.length, p50: pct(v, 50), p95: pct(v, 95) }; });

  console.log(JSON.stringify(summary, null, 2));
  console.table(perMessage);

  const dir = path.join(__dirname, "reports");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const md = [
    `# Chatbot load report (${new Date().toISOString()})`, "",
    `- Users: ${users}, messages per user: ${rounds}, mode: ${mode}`,
    `- Requests: ${summary.requests}, ok: ${summary.ok}, failed: ${summary.failed}`,
    `- Wall time: ${summary.wallSeconds}s, throughput: ${summary.throughputPerMin}/min`,
    `- First token ms: p50 ${summary.firstTokenMs.p50}, p95 ${summary.firstTokenMs.p95}, max ${summary.firstTokenMs.max}`,
    `- Total ms: p50 ${summary.totalMs.p50}, p95 ${summary.totalMs.p95}, max ${summary.totalMs.max}`,
    `- Errors: ${Object.keys(errors).length ? JSON.stringify(errors) : "none"}`, "",
    "| message | n | p50 ms | p95 ms |", "|---|---|---|---|",
    ...perMessage.map((r) => `| ${r.message} | ${r.n} | ${r.p50} | ${r.p95} |`),
  ].join("\n");
  fs.writeFileSync(path.join(dir, `load-${stamp}.md`), `${md}\n`);
  fs.writeFileSync(path.join(dir, `load-${stamp}.json`), JSON.stringify({ summary, perMessage, rows: all }, null, 2));
  console.log(`Report written to ${dir}`);

  const failRate = all.length ? (all.length - okRows.length) / all.length : 1;
  const bad = failRate > 0.02 || (summary.totalMs.p95 !== null && summary.totalMs.p95 > maxP95);
  if (bad) console.log(`FAIL: failure rate ${(failRate * 100).toFixed(1)}% (limit 2%) or p95 ${summary.totalMs.p95}ms over ${maxP95}ms`);
  else console.log("PASS");
  process.exit(bad ? 1 : 0);
})();
