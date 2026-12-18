const fs = require("fs");
const path = require("path");
const config = require("../config/env");
const { loadDocs, docsHash } = require("./docs");
const { embedDocs } = require("./embed");

const CACHE_DIR = path.join(__dirname, ".cache");
const CACHE_FILE = path.join(CACHE_DIR, "index.json");

const readIndex = (file = CACHE_FILE) => {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!parsed || !Array.isArray(parsed.entries)) return null;
    return parsed;
  } catch (err) {
    return null;
  }
};

const isFresh = (index, docs, model = config.ollama.embedModel) =>
  Boolean(index) && index.model === model && index.hash === docsHash(docs);

const writeIndex = (index, file = CACHE_FILE) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(index));
  fs.renameSync(tmp, file);
};

const buildIndex = async ({ docs, embedFn, model = config.ollama.embedModel, file = CACHE_FILE } = {}) => {
  const list = docs || loadDocs().docs;
  const byDoc = await embedDocs(list, { embedFn, model });
  const index = {
    model,
    hash: docsHash(list),
    builtAt: new Date().toISOString(),
    entries: list.map((doc) => ({ id: doc.id, vecs: byDoc.get(doc.id) || [] })),
  };
  writeIndex(index, file);
  return index;
};

if (require.main === module) {
  buildIndex()
    .then((index) => {
      console.log(`[rag] index built: ${index.entries.length} docs, model ${index.model}`);
      process.exit(0);
    })
    .catch((err) => {
      console.error(`[rag] index build failed: ${err.message}`);
      process.exit(1);
    });
}

module.exports = { CACHE_FILE, readIndex, writeIndex, isFresh, buildIndex };
