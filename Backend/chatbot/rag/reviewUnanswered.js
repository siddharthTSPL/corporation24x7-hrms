const mongoose = require("mongoose");
const UnansweredQuery = require("../models/UnansweredQuery");

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=")[1] : fallback;
};

const run = async () => {
  const link = process.env.LINK;
  if (!link) throw new Error("LINK (Mongo connection string) is not set");
  await mongoose.connect(link);
  const days = Number.parseInt(arg("days", "7"), 10);
  const limit = Number.parseInt(arg("limit", "50"), 10);
  const rows = await UnansweredQuery.weeklyReport({ days, limit });
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(rows, null, 2));
  } else if (rows.length === 0) {
    console.log(`Last ${days} days: no unanswered queries.`);
  } else {
    console.log(`Last ${days} days, top ${rows.length} unanswered queries:\n`);
    rows.forEach((r, i) => {
      console.log(`${String(i + 1).padStart(2)}. [${r.count}x] ${r.sample}`);
      console.log(`    roles: ${r.roles.filter(Boolean).join(", ") || "-"} | nearest doc: ${r.bestDocId || "-"} (${r.bestScore ?? "-"}) | last: ${new Date(r.lastSeen).toISOString().slice(0, 10)}`);
    });
  }
  await mongoose.disconnect();
};

if (require.main === module) {
  run().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { run };
