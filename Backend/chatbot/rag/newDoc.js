const fs = require("fs");
const path = require("path");
const { DOCS_DIR, validateDoc, loadDocs } = require("./docs");

const template = (id) => ({
  id,
  title: "Feature ka naam",
  kind: "howto",
  aliases: ["alias 1", "alias 2", "alias 3", "alias 4", "alias 5", "alias 6"],
  variants: [
    {
      roles: ["employee", "manager", "admin"],
      path: "Menu > Tab",
      steps: ["Sidebar me ... kholiye", "... tab chuniye", "... dabaiye"],
      notes: "Optional dhyan rakhne wali baat",
    },
  ],
  not_allowed_note: "Optional: role allowed na ho to kya kare",
  related: [],
});

const [, , cmd, a, b] = process.argv;

if (cmd === "new" && a) {
  const file = path.join(DOCS_DIR, `${b || a}.json`);
  if (fs.existsSync(file)) {
    console.error(`${file} already exists`);
    process.exit(1);
  }
  fs.writeFileSync(file, `${JSON.stringify([template(a)], null, 2)}\n`);
  console.log(`created ${file}. Edit it, then run: node chatbot/rag/newDoc.js check && node chatbot/rag/buildIndex.js`);
} else if (cmd === "check") {
  const { docs, problems } = loadDocs({ strict: false });
  const ids = new Set(docs.map((d) => d.id));
  docs.forEach((d) => d.related.forEach((r) => !ids.has(r) && problems.push(`${d.id}: related id ${r} not found`)));
  docs.forEach((d) => {
    if (d.title === "Feature ka naam" || d.aliases.some((x) => /^alias \d/.test(x))) problems.push(`${d.id}: template placeholders not replaced`);
  });
  if (problems.length) {
    problems.forEach((p) => console.error(p));
    process.exit(1);
  }
  console.log(`${docs.length} docs OK`);
} else {
  console.log("usage: node chatbot/rag/newDoc.js new <doc_id> [file_name]\n       node chatbot/rag/newDoc.js check");
}

module.exports = { template, validateDoc };
