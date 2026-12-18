const fs = require("fs");
const path = require("path");
const { search, reset } = require("./search");

const load = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "tests", name), "utf8"));

const evaluate = async ({ searchFn = search, verbose = false } = {}) => {
  const queries = load("ragQueries.json");
  const negatives = load("ragNegatives.json");
  let top1 = 0;
  let top3 = 0;
  const misses = [];
  for (const item of queries) {
    const res = await searchFn({ query: item.query, role: item.role });
    const ids = res.hits.map((h) => h.doc.id);
    if (ids[0] === item.expect) top1 += 1;
    if (ids.includes(item.expect)) top3 += 1;
    else misses.push({ query: item.query, expect: item.expect, got: ids });
    if (verbose && ids[0] !== item.expect) console.log(`  top1 miss: "${item.query}" expected ${item.expect}, got ${ids.join(",") || "-"}`);
  }
  const falsePositives = [];
  for (const q of negatives) {
    const res = await searchFn({ query: q, role: "employee" });
    if (res.hits.length) falsePositives.push({ query: q, got: res.hits[0].doc.id, score: Math.round(res.hits[0].score * 100) / 100 });
  }
  return { total: queries.length, top1, top3, misses, negatives: negatives.length, falsePositives };
};

if (require.main === module) {
  evaluate({ verbose: true })
    .then((r) => {
      console.log(`top1 ${r.top1}/${r.total}, top3 ${r.top3}/${r.total}`);
      console.log(`false positives ${r.falsePositives.length}/${r.negatives}`);
      r.misses.forEach((m) => console.log("MISS", JSON.stringify(m)));
      r.falsePositives.forEach((m) => console.log("FP", JSON.stringify(m)));
      reset();
      process.exit(0);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { evaluate };
