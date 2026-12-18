require("dotenv").config();
const mongoose = require("mongoose");
const config = require("../config/env");

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const syncTtl = args.includes("--sync-ttl");

const DAY = 24 * 60 * 60 * 1000;

const cutoffs = (days, now = Date.now()) => ({
  chat: new Date(now - days * DAY),
  unanswered: new Date(now - Math.max(days, 180) * DAY),
});

const run = async () => {
  const days = config.retentionDays;
  const cut = cutoffs(days);
  await mongoose.connect(process.env.LINK, { serverSelectionTimeoutMS: 8000, family: 4 });
  const ChatSession = require("../models/ChatSession");
  const ChatAudit = require("../models/ChatAudit");
  const ChatAction = require("../models/ChatAction");
  const Unanswered = require("../models/UnansweredQuery");

  console.log(`Retention ${days} days${dryRun ? " (dry run)" : ""}. Chat cutoff ${cut.chat.toISOString()}, unanswered cutoff ${cut.unanswered.toISOString()}`);

  const plan = [
    ["sessions", ChatSession, { $or: [{ expiresAt: { $lte: new Date() } }, { lastActivityAt: { $lte: cut.chat } }] }],
    ["audits", ChatAudit, { createdAt: { $lte: cut.chat } }],
    ["actions", ChatAction, { createdAt: { $lte: cut.chat } }],
    ["unanswered", Unanswered, { createdAt: { $lte: cut.unanswered } }],
  ];

  for (const [name, Model, filter] of plan) {
    const count = await Model.countDocuments(filter);
    if (dryRun || !count) {
      console.log(`${name}: ${count} expired${dryRun ? " (not deleted)" : ""}`);
      continue;
    }
    const res = await Model.deleteMany(filter);
    console.log(`${name}: deleted ${res.deletedCount}`);
  }

  if (syncTtl) {
    const db = mongoose.connection.db;
    const seconds = days * 86400;
    for (const [collection, key] of [["chatbot_audits", "createdAt"], ["chatbot_actions", "createdAt"]]) {
      try {
        if (dryRun) { console.log(`ttl ${collection}: would set expireAfterSeconds=${seconds}`); continue; }
        await db.command({ collMod: collection, index: { keyPattern: { [key]: 1 }, expireAfterSeconds: seconds } });
        console.log(`ttl ${collection}: expireAfterSeconds=${seconds}`);
      } catch (err) {
        console.log(`ttl ${collection}: skipped (${err.message})`);
      }
    }
    const newExpiry = await ChatSession.aggregate([{ $match: {} }, { $count: "n" }]);
    if (!dryRun) {
      const res = await ChatSession.updateMany({}, [{ $set: { expiresAt: { $add: ["$lastActivityAt", seconds * 1000] } } }]);
      console.log(`sessions: expiresAt recalculated for ${res.modifiedCount} of ${newExpiry[0] ? newExpiry[0].n : 0}`);
    }
  }
  await mongoose.disconnect();
};

if (require.main === module) {
  run().then(() => process.exit(0)).catch((err) => { console.error("retention failed:", err.message); process.exit(1); });
}

module.exports = { cutoffs };
