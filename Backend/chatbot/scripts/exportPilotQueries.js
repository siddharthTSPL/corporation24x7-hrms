require("dotenv").config();
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");

const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] ? args[i + 1] : f; };
const days = Number(opt("days", "14"));
const outDir = opt("out", path.join(__dirname, "..", "tests", "golden", "reports"));
const orgId = opt("org", "");

const csv = (v) => `"${String(v === null || v === undefined ? "" : v).replace(/"/g, '""')}"`;

(async () => {
  await mongoose.connect(process.env.LINK, { serverSelectionTimeoutMS: 8000, family: 4 });
  const Unanswered = require("../models/UnansweredQuery");
  const Audit = require("../models/ChatAudit");
  const Session = require("../models/ChatSession");
  const since = new Date(Date.now() - days * 86400000);
  const org = orgId ? new mongoose.Types.ObjectId(orgId) : null;
  const scope = org ? { orgId: org } : {};

  const unanswered = await Unanswered.weeklyReport({ days, limit: 500, orgId: orgId || null, status: "open" });
  const failed = await Audit.find({ ...scope, createdAt: { $gte: since }, $or: [{ status: { $in: ["error", "rejected", "postcheck_redacted"] } }, { errorCode: { $ne: null } }] })
    .select("createdAt role intent tool status errorCode messagePreview latencyMs").sort({ createdAt: -1 }).limit(2000).lean();
  const down = await Session.aggregate([
    { $match: { ...scope, updatedAt: { $gte: since } } }, { $unwind: "$messages" },
    { $match: { "messages.feedback.rating": "down" } },
    { $project: { _id: 0, role: 1, reply: { $substrCP: ["$messages.content", 0, 300] }, reason: "$messages.feedback.reason", intent: "$messages.intent", at: "$messages.feedback.at" } }, { $limit: 500 },
  ]);

  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const write = (name, header, rows) => {
    const file = path.join(outDir, `pilot-${name}-${stamp}.csv`);
    fs.writeFileSync(file, [header.join(","), ...rows.map((r) => header.map((h) => csv(r[h])).join(","))].join("\n"));
    console.log(`${name}: ${rows.length} rows -> ${file}`);
  };
  write("unanswered", ["sample", "count", "roles", "bestDocId", "bestScore", "lastSeen"], unanswered);
  write("failed", ["createdAt", "role", "intent", "tool", "status", "errorCode", "messagePreview", "latencyMs"], failed);
  write("thumbsdown", ["role", "intent", "reply", "reason", "at"], down);

  const candidates = unanswered.slice(0, 100).map((u, i) => ({ id: 1000 + i, category: "pilot_unanswered", lang: "hinglish", text: u.sample, expectedIntent: "REVIEW_ME", expectedTool: null }));
  fs.writeFileSync(path.join(outDir, `pilot-golden-candidates-${stamp}.json`), JSON.stringify({ note: "Set expectedIntent for each, then merge useful ones into tests/golden/goldenSet.json", cases: candidates }, null, 2));
  console.log(`golden candidates: ${candidates.length}`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
