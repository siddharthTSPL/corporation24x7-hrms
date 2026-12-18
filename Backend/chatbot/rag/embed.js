const ollama = require("../llm/ollama.client");
const config = require("../config/env");
const { embeddingTexts } = require("./docs");

const embedDocs = async (docs, { embedFn = ollama.embed, model = config.ollama.embedModel } = {}) => {
  const inputs = [];
  const owners = [];
  docs.forEach((doc) => {
    embeddingTexts(doc).forEach((text) => {
      inputs.push(text);
      owners.push(doc.id);
    });
  });
  const vectors = [];
  const BATCH = 16;
  for (let i = 0; i < inputs.length; i += BATCH) {
    const part = await embedFn({ model, input: inputs.slice(i, i + BATCH), timeoutMs: config.ollama.timeoutMs });
    vectors.push(...part);
  }
  const byDoc = new Map();
  owners.forEach((id, i) => {
    if (!byDoc.has(id)) byDoc.set(id, []);
    byDoc.get(id).push(vectors[i]);
  });
  return byDoc;
};

const embedQuery = async (text, { embedFn = ollama.embed, model = config.ollama.embedModel, signal } = {}) => {
  const [vector] = await embedFn({ model, input: [text], timeoutMs: config.rag.embedTimeoutMs, signal });
  return vector;
};

module.exports = { embedDocs, embedQuery };
