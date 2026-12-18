const mongoose = require("mongoose");

const TURN_EVENTS = new Set(["message", "attack", "abuse", "sensitive"]);
const REFUSAL_STATUSES = new Set(["refused", "blocked", "attack", "abuse"]);
const ERROR_STATUSES = new Set(["error", "postcheck_redacted"]);

const percentile = (sorted, p) => {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
};

const bump = (map, key) => {
  const k = key === null || key === undefined || key === "" ? "none" : String(key);
  map[k] = (map[k] || 0) + 1;
};

const topOf = (map, limit) =>
  Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));

const summarize = (rows, { hours = 24, now = Date.now() } = {}) => {
  const byIntent = {};
  const byStatus = {};
  const byRole = {};
  const tools = {};
  const errors = {};
  const latencies = [];
  const totals = { turns: 0, writes: 0, attacks: 0, abuse: 0, sensitive: 0, confirms: 0, feedbackUp: 0, feedbackDown: 0, refused: 0, errors: 0 };

  for (const row of rows) {
    const event = row.event || "message";
    if (event === "feedback") {
      if (row.status === "up") totals.feedbackUp += 1;
      if (row.status === "down") totals.feedbackDown += 1;
      continue;
    }
    if (event === "write_action") totals.writes += 1;
    if (event === "confirm") totals.confirms += 1;
    if (event === "attack") totals.attacks += 1;
    if (event === "abuse") totals.abuse += 1;
    if (event === "sensitive") totals.sensitive += 1;
    if (!TURN_EVENTS.has(event)) continue;

    totals.turns += 1;
    bump(byIntent, row.intent);
    bump(byStatus, row.status);
    bump(byRole, row.role);
    if (row.tool) bump(tools, row.tool);
    if (row.errorCode) bump(errors, row.errorCode);
    if (REFUSAL_STATUSES.has(row.status)) totals.refused += 1;
    if (ERROR_STATUSES.has(row.status)) totals.errors += 1;
    if (typeof row.latencyMs === "number") latencies.push(row.latencyMs);
  }

  latencies.sort((a, b) => a - b);
  const rate = (n) => (totals.turns ? Math.round((n / totals.turns) * 1000) / 10 : 0);

  return {
    window: { hours, since: new Date(now - hours * 3600 * 1000).toISOString() },
    totals,
    rates: { refusalPct: rate(totals.refused), errorPct: rate(totals.errors) },
    latency: { count: latencies.length, p50: percentile(latencies, 50), p95: percentile(latencies, 95), max: latencies.length ? latencies[latencies.length - 1] : null },
    byIntent,
    byStatus,
    byRole,
    topTools: topOf(tools, 10),
    topErrors: topOf(errors, 10),
  };
};

const collect = async ({ orgId, hours = 24, Audit = require("../models/ChatAudit"), Unanswered = require("../models/UnansweredQuery"), now = Date.now() }) => {
  const since = new Date(now - hours * 3600 * 1000);
  const org = new mongoose.Types.ObjectId(orgId);
  const rows = await Audit.find({ orgId: org, createdAt: { $gte: since } })
    .select("event intent tool status errorCode latencyMs role")
    .limit(50000)
    .lean();
  const summary = summarize(rows, { hours, now });
  summary.truncated = rows.length >= 50000;
  summary.unansweredOpen = await Unanswered.countDocuments({ orgId: org, status: "open" });
  return summary;
};

module.exports = { summarize, collect, percentile };
