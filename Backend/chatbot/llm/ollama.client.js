const config = require("../config/env");
const { logger } = require("../utils/logger");

class OllamaError extends Error {
  constructor(code, message, { status = null, retryable = false } = {}) {
    super(message);
    this.name = "OllamaError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const createGuard = (timeoutMs, external) => {
  const controller = new AbortController();
  let timedOut = false;
  let timer = null;

  const arm = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  };

  const onExternalAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener("abort", onExternalAbort, { once: true });
  }
  arm();

  return {
    signal: controller.signal,
    touch: arm,
    isTimedOut: () => timedOut,
    isExternalAbort: () => Boolean(external && external.aborted),
    clear: () => {
      if (timer) clearTimeout(timer);
      if (external) external.removeEventListener("abort", onExternalAbort);
    },
  };
};

const matchesModel = (wanted, installed) => {
  if (installed === wanted) return true;
  if (installed === `${wanted}:latest`) return true;
  if (!wanted.includes(":") && installed.startsWith(`${wanted}:`)) return true;
  return false;
};

const readErrorBody = async (response) => {
  try {
    const text = await response.text();
    try {
      const parsed = JSON.parse(text);
      return parsed.error || text;
    } catch (err) {
      return text;
    }
  } catch (err) {
    return "";
  }
};

const toHttpError = async (response) => {
  const detail = (await readErrorBody(response)) || response.statusText;
  if (response.status === 404 && /model/i.test(detail)) {
    return new OllamaError("OLLAMA_MODEL_MISSING", `Model not found on Ollama: ${detail}`, { status: 404 });
  }
  const retryable = response.status >= 500 || response.status === 429;
  return new OllamaError("OLLAMA_HTTP_ERROR", `Ollama returned ${response.status}: ${detail}`, {
    status: response.status,
    retryable,
  });
};

const openRequest = async (path, { method = "POST", body, timeoutMs, signal }) => {
  const guard = createGuard(timeoutMs ?? config.ollama.timeoutMs, signal);
  try {
    const response = await fetch(`${config.ollama.url}${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: guard.signal,
    });
    if (!response.ok) {
      const err = await toHttpError(response);
      guard.clear();
      throw err;
    }
    return { response, guard };
  } catch (err) {
    guard.clear();
    if (err instanceof OllamaError) throw err;
    if (guard.isExternalAbort()) throw new OllamaError("OLLAMA_ABORTED", "Request cancelled");
    if (guard.isTimedOut()) throw new OllamaError("OLLAMA_TIMEOUT", "Ollama did not respond in time");
    throw new OllamaError("OLLAMA_UNREACHABLE", "Ollama is not reachable", { retryable: true });
  }
};

const withRetry = async (fn, retries) => {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof OllamaError) || !err.retryable || attempt >= retries) throw err;
      attempt += 1;
      logger.warn(`ollama retry ${attempt}/${retries}: ${err.code}`);
      await sleep(300 * 2 ** (attempt - 1));
    }
  }
};

const buildChatBody = ({ model, messages, format, temperature, numPredict, keepAlive }, stream) => {
  const body = {
    model,
    messages,
    stream,
    keep_alive: keepAlive ?? config.ollama.keepAlive,
    options: { temperature: temperature ?? 0 },
  };
  if (format) body.format = format;
  if (Number.isInteger(numPredict)) body.options.num_predict = numPredict;
  return body;
};

const assertChatInput = ({ model, messages }) => {
  if (!model || typeof model !== "string") {
    throw new OllamaError("OLLAMA_BAD_REQUEST", "model is required");
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new OllamaError("OLLAMA_BAD_REQUEST", "messages must be a non-empty array");
  }
};

const chat = async (options) => {
  assertChatInput(options);
  const startedAt = Date.now();
  const { response, guard } = await withRetry(
    () =>
      openRequest("/api/chat", {
        body: buildChatBody(options, false),
        timeoutMs: options.timeoutMs,
        signal: options.signal,
      }),
    options.retries ?? config.ollama.retries,
  );

  try {
    let data;
    try {
      data = await response.json();
    } catch (err) {
      if (guard.isTimedOut()) throw new OllamaError("OLLAMA_TIMEOUT", "Ollama did not respond in time");
      throw new OllamaError("OLLAMA_BAD_RESPONSE", "Ollama returned invalid JSON");
    }
    const content = data && data.message && data.message.content;
    if (typeof content !== "string") {
      throw new OllamaError("OLLAMA_BAD_RESPONSE", "Ollama response has no message content");
    }
    return {
      content,
      model: data.model || options.model,
      durationMs: Date.now() - startedAt,
      promptTokens: data.prompt_eval_count ?? null,
      outputTokens: data.eval_count ?? null,
    };
  } finally {
    guard.clear();
  }
};

async function* chatStream(options) {
  assertChatInput(options);
  const startedAt = Date.now();
  const idleMs = options.idleTimeoutMs ?? config.ollama.timeoutMs;
  const { response, guard } = await withRetry(
    () =>
      openRequest("/api/chat", {
        body: buildChatBody(options, true),
        timeoutMs: idleMs,
        signal: options.signal,
      }),
    options.retries ?? config.ollama.retries,
  );

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;

  const parseLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed);
    } catch (err) {
      throw new OllamaError("OLLAMA_BAD_RESPONSE", "Ollama stream sent invalid JSON");
    }
  };

  try {
    for (;;) {
      let chunk;
      try {
        chunk = await reader.read();
      } catch (err) {
        if (guard.isExternalAbort()) throw new OllamaError("OLLAMA_ABORTED", "Request cancelled");
        if (guard.isTimedOut()) throw new OllamaError("OLLAMA_TIMEOUT", "Ollama stream stalled");
        throw new OllamaError("OLLAMA_UNREACHABLE", "Ollama stream was interrupted");
      }
      guard.touch();

      if (chunk.done) {
        buffer += decoder.decode();
      } else {
        buffer += decoder.decode(chunk.value, { stream: true });
      }

      const lines = buffer.split("\n");
      buffer = chunk.done ? "" : lines.pop();

      for (const line of lines) {
        const data = parseLine(line);
        if (!data) continue;
        if (data.error) throw new OllamaError("OLLAMA_HTTP_ERROR", `Ollama error: ${data.error}`);
        const token = data.message && data.message.content;
        if (typeof token === "string" && token.length > 0) {
          yield { token, done: false };
        }
        if (data.done) {
          finished = true;
          yield {
            token: "",
            done: true,
            stats: {
              model: data.model || options.model,
              durationMs: Date.now() - startedAt,
              promptTokens: data.prompt_eval_count ?? null,
              outputTokens: data.eval_count ?? null,
            },
          };
          return;
        }
      }

      if (chunk.done) break;
    }

    if (!finished) {
      throw new OllamaError("OLLAMA_BAD_RESPONSE", "Ollama stream ended without a done marker");
    }
  } finally {
    guard.clear();
    try {
      await reader.cancel();
    } catch (err) {
      logger.debug("stream reader cancel failed");
    }
  }
}

const embed = async ({ model, input, keepAlive, timeoutMs, signal } = {}) => {
  const targetModel = model || config.ollama.embedModel;
  const inputs = Array.isArray(input) ? input : [input];
  if (inputs.length === 0 || inputs.some((item) => typeof item !== "string" || item.length === 0)) {
    throw new OllamaError("OLLAMA_BAD_REQUEST", "input must be a non-empty string or array of strings");
  }

  const { response, guard } = await withRetry(
    () =>
      openRequest("/api/embed", {
        body: { model: targetModel, input: inputs, keep_alive: keepAlive ?? config.ollama.keepAlive },
        timeoutMs,
        signal,
      }),
    config.ollama.retries,
  );

  try {
    const data = await response.json();
    const vectors = data && data.embeddings;
    if (!Array.isArray(vectors) || vectors.length !== inputs.length || !vectors.every(Array.isArray)) {
      throw new OllamaError("OLLAMA_BAD_RESPONSE", "Ollama returned malformed embeddings");
    }
    return vectors;
  } catch (err) {
    if (err instanceof OllamaError) throw err;
    throw new OllamaError("OLLAMA_BAD_RESPONSE", "Ollama returned invalid JSON");
  } finally {
    guard.clear();
  }
};

const embedOne = async (text, options = {}) => {
  const [vector] = await embed({ ...options, input: text });
  return vector;
};

const health = async () => {
  const required = {
    router: config.ollama.routerModel,
    reply: config.ollama.replyModel,
    embed: config.ollama.embedModel,
  };

  try {
    const { response, guard } = await openRequest("/api/tags", {
      method: "GET",
      timeoutMs: config.ollama.healthTimeoutMs,
    });
    let data;
    try {
      data = await response.json();
    } catch (err) {
      return { reachable: true, ok: false, error: "OLLAMA_BAD_RESPONSE", models: [], required: {} };
    } finally {
      guard.clear();
    }

    const models = Array.isArray(data && data.models)
      ? data.models.map((m) => m.name || m.model).filter(Boolean)
      : [];

    const requiredStatus = {};
    for (const [role, name] of Object.entries(required)) {
      requiredStatus[role] = { model: name, installed: models.some((m) => matchesModel(name, m)) };
    }
    const ok = Object.values(requiredStatus).every((entry) => entry.installed);

    return { reachable: true, ok, models, required: requiredStatus };
  } catch (err) {
    const code = err instanceof OllamaError ? err.code : "OLLAMA_UNREACHABLE";
    return {
      reachable: false,
      ok: false,
      error: code,
      models: [],
      required: Object.fromEntries(
        Object.entries(required).map(([role, name]) => [role, { model: name, installed: false }]),
      ),
    };
  }
};

module.exports = { OllamaError, chat, chatStream, embed, embedOne, health, matchesModel };
