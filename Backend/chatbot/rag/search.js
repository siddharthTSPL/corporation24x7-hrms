const config = require("../config/env");
const { logger } = require("../utils/logger");
const { loadDocs, variantFor, allowedRoles, docsHash } = require("./docs");
const { contentTokens, fuzzyEq, cosine } = require("./text");
const { embedQuery } = require("./embed");
const { readIndex, isFresh, buildIndex } = require("./buildIndex");

const state = {
  docs: null,
  hash: null,
  idf: null,
  maxIdf: 1,
  phrases: null,
  index: null,
  building: null,
  queryCache: new Map(),
};

const QUERY_CACHE_MAX = 200;
const VEC_FLOOR = 0.35;
const VEC_CEIL = 0.75;
const TOPIC_BOOST = 0.12;

const prepare = (docs) => {
  const df = new Map();
  const phrases = new Map();
  docs.forEach((doc) => {
    const list = [doc.title, ...doc.aliases].map((p) => contentTokens(p)).filter((t) => t.length > 0);
    phrases.set(doc.id, list);
    const seen = new Set(list.flat());
    seen.forEach((tok) => df.set(tok, (df.get(tok) || 0) + 1));
  });
  const n = docs.length || 1;
  const idf = new Map();
  let maxIdf = 1;
  df.forEach((count, tok) => {
    const value = Math.log(1 + n / count);
    idf.set(tok, value);
    if (value > maxIdf) maxIdf = value;
  });
  return { idf, maxIdf, phrases };
};

const setDocs = (docs) => {
  state.docs = docs;
  state.hash = docsHash(docs);
  const prepared = prepare(docs);
  state.idf = prepared.idf;
  state.maxIdf = prepared.maxIdf;
  state.phrases = prepared.phrases;
  state.index = null;
  state.queryCache.clear();
};

const ensureDocs = () => {
  if (!state.docs) setDocs(loadDocs().docs);
  return state.docs;
};

const weight = (token) => (state.idf.has(token) ? state.idf.get(token) : state.maxIdf * 0.6);

const phraseScore = (qTokens, pTokens) => {
  let pTotal = 0;
  let pHit = 0;
  const hitQ = new Set();
  pTokens.forEach((p) => {
    const w = weight(p);
    pTotal += w;
    const qi = qTokens.findIndex((q) => fuzzyEq(p, q));
    if (qi !== -1) {
      pHit += w;
      hitQ.add(qi);
    }
  });
  if (pTotal === 0) return 0;
  let qTotal = 0;
  let qHit = 0;
  qTokens.forEach((q, i) => {
    const w = weight(q);
    qTotal += w;
    if (hitQ.has(i)) qHit += w;
  });
  const pc = pHit / pTotal;
  const qc = qTotal === 0 ? 0 : qHit / qTotal;
  return pc * (0.5 + 0.5 * qc);
};

const lexicalScore = (query, docId) => {
  const q = contentTokens(query);
  if (q.length === 0) return 0;
  let best = 0;
  (state.phrases.get(docId) || []).forEach((p) => {
    const s = phraseScore(q, p);
    if (s > best) best = s;
  });
  return best;
};

const loadIndexFromDisk = () => {
  const index = readIndex();
  if (index && isFresh(index, state.docs)) {
    const map = new Map(index.entries.map((e) => [e.id, e.vecs]));
    state.index = map;
    return true;
  }
  return false;
};

const startBuild = () => {
  if (state.building) return state.building;
  state.building = buildIndex({ docs: state.docs })
    .then((index) => {
      state.index = new Map(index.entries.map((e) => [e.id, e.vecs]));
      logger.info("rag index built in background");
    })
    .catch((err) => {
      logger.warn(`rag index build failed: ${err.message}`);
    })
    .finally(() => {
      state.building = null;
    });
  return state.building;
};

const indexReady = () => {
  ensureDocs();
  if (state.index) return true;
  if (loadIndexFromDisk()) return true;
  startBuild();
  return false;
};

const cachedQueryVector = async (text, signal) => {
  const key = text.toLowerCase();
  if (state.queryCache.has(key)) return state.queryCache.get(key);
  const vector = await embedQuery(text, { signal });
  if (state.queryCache.size >= QUERY_CACHE_MAX) state.queryCache.delete(state.queryCache.keys().next().value);
  state.queryCache.set(key, vector);
  return vector;
};

const vectorScore = (queryVec, docId) => {
  const vecs = state.index && state.index.get(docId);
  if (!vecs || vecs.length === 0) return 0;
  let best = 0;
  vecs.forEach((v) => {
    const c = cosine(queryVec, v);
    if (c > best) best = c;
  });
  return Math.min(Math.max((best - VEC_FLOOR) / (VEC_CEIL - VEC_FLOOR), 0), 1);
};

const combine = (lex, vec) => Math.max(lex, vec * 0.95) + 0.05 * Math.min(lex, vec);

const search = async ({ query, role, topic = null, limit = config.rag.topK, signal, queryVector = null } = {}) => {
  const docs = ensureDocs();
  const text = String(query || "").trim();
  if (!text) return { mode: "none", hits: [] };

  let qvec = queryVector;
  if (!qvec && indexReady()) {
    try {
      qvec = await cachedQueryVector(text, signal);
    } catch (err) {
      if (err && err.code === "OLLAMA_ABORTED") throw err;
      logger.warn(`rag query embed failed, using lexical only: ${err && err.code ? err.code : err.message}`);
    }
  }
  const mode = qvec && state.index ? "hybrid" : "lexical";

  const scored = docs.map((doc) => {
    const lex = lexicalScore(text, doc.id);
    const vec = mode === "hybrid" ? vectorScore(qvec, doc.id) : 0;
    let score = mode === "hybrid" ? combine(lex, vec) : lex;
    if (topic && topic === doc.id) score = Math.min(1, score + TOPIC_BOOST);
    // Hand-written how-to docs win over imported documentation on close matches.
    if (doc.sections) score *= 0.92;
    return { doc, score, lex, vec };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored.filter((s) => s.score >= config.rag.minScore).slice(0, limit);

  const hits = top.map((s) => {
    const variant = variantFor(s.doc, role);
    return { doc: s.doc, score: s.score, lex: s.lex, vec: s.vec, variant, allowed: Boolean(variant), roles: allowedRoles(s.doc) };
  });

  return { mode, hits, best: scored[0] ? { id: scored[0].doc.id, score: scored[0].score } : null };
};

const setIndex = (map) => {
  state.index = map;
};

const reset = () => {
  state.docs = null;
  state.hash = null;
  state.idf = null;
  state.phrases = null;
  state.index = null;
  state.building = null;
  state.queryCache.clear();
};

module.exports = { search, setDocs, setIndex, ensureDocs, reset, indexReady, lexicalScore, phraseScore };
