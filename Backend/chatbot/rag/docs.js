const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DOCS_DIR = path.join(__dirname, "docs");
const ROLES = ["employee", "manager", "admin", "superadmin"];
const ID_RE = /^[a-z0-9_]{2,60}$/;

const isStr = (v) => typeof v === "string" && v.trim().length > 0;

const validateDoc = (doc) => {
  const errors = [];
  if (!doc || typeof doc !== "object") return ["doc is not an object"];
  if (!ID_RE.test(doc.id || "")) errors.push("id must be snake_case (a-z, 0-9, _)");
  if (!isStr(doc.title)) errors.push("title missing");
  if (!["howto", "policy"].includes(doc.kind || "howto")) errors.push("kind must be howto or policy");
  if (!Array.isArray(doc.aliases) || doc.aliases.filter(isStr).length < 3) errors.push("at least 3 aliases required");
  if (!Array.isArray(doc.variants) || doc.variants.length === 0) {
    errors.push("variants missing");
  } else {
    const seen = new Set();
    doc.variants.forEach((v, i) => {
      if (!v || !Array.isArray(v.roles) || v.roles.length === 0) errors.push(`variants[${i}].roles missing`);
      else {
        v.roles.forEach((r) => {
          if (!ROLES.includes(r)) errors.push(`variants[${i}] unknown role ${r}`);
          if (seen.has(r)) errors.push(`role ${r} appears in more than one variant`);
          seen.add(r);
        });
      }
      if (!isStr(v && v.path)) errors.push(`variants[${i}].path missing`);
      if (!Array.isArray(v && v.steps) || v.steps.length === 0 || !v.steps.every(isStr)) errors.push(`variants[${i}].steps invalid`);
      if (v && v.notes !== undefined && !isStr(v.notes)) errors.push(`variants[${i}].notes must be a string`);
    });
  }
  if (doc.not_allowed_note !== undefined && !isStr(doc.not_allowed_note)) errors.push("not_allowed_note must be a string");
  if (doc.related !== undefined && !Array.isArray(doc.related)) errors.push("related must be an array");
  return errors;
};

const normalizeDoc = (doc) => ({
  id: doc.id,
  title: doc.title.trim(),
  kind: doc.kind || "howto",
  aliases: doc.aliases.filter(isStr).map((a) => a.trim()),
  variants: doc.variants.map((v) => ({
    roles: [...v.roles],
    path: v.path.trim(),
    steps: v.steps.map((s) => s.trim()),
    notes: v.notes ? v.notes.trim() : null,
  })),
  not_allowed_note: doc.not_allowed_note ? doc.not_allowed_note.trim() : null,
  related: Array.isArray(doc.related) ? doc.related.filter(isStr) : [],
  sections: Array.isArray(doc.sections) ? doc.sections : null,
});

const readDocFiles = (dir = DOCS_DIR) => {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json") && !f.startsWith("_"))
    .sort()
    .flatMap((file) => {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return list.map((doc) => ({ file, doc }));
    });
};

const loadDocs = ({ dir = DOCS_DIR, strict = true } = {}) => {
  const out = [];
  const ids = new Set();
  const problems = [];
  for (const { file, doc } of readDocFiles(dir)) {
    const errors = validateDoc(doc);
    if (doc && ids.has(doc.id)) errors.push("duplicate id");
    if (errors.length) {
      problems.push(`${file}:${doc && doc.id ? doc.id : "?"}: ${errors.join("; ")}`);
      continue;
    }
    ids.add(doc.id);
    out.push(normalizeDoc(doc));
  }
  if (strict && problems.length) {
    throw new Error(`Invalid knowledge base docs:\n${problems.join("\n")}`);
  }
  return { docs: out, problems };
};

const variantFor = (doc, role) => doc.variants.find((v) => v.roles.includes(role)) || null;

const allowedRoles = (doc) => [...new Set(doc.variants.flatMap((v) => v.roles))];

const embeddingTexts = (doc) => {
  const primary = doc.variants[0];
  return [
    `${doc.title}. ${doc.aliases.join(". ")}. ${primary.path}`,
    doc.aliases.join(". "),
  ];
};

const docsHash = (docs) =>
  crypto
    .createHash("sha1")
    .update(JSON.stringify(docs.map((d) => [d.id, embeddingTexts(d)])))
    .digest("hex");

module.exports = { DOCS_DIR, ROLES, validateDoc, normalizeDoc, loadDocs, variantFor, allowedRoles, embeddingTexts, docsHash };
