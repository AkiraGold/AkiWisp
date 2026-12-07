import { requireGroqKey } from "./credentials.js";
import { getDefaultGroqModelId } from "./models/groqCatalog.js";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MAX_TPM_RETRIES = 2;

export { requireGroqKey };

export function getModel(modelId) {
  return modelId || process.env.GROQ_MODEL || getDefaultGroqModelId();
}

export function parseRetryAfterSeconds(message, headers = null) {
  const fromHeader = headers?.get?.("retry-after");
  if (fromHeader != null && Number.isFinite(Number(fromHeader))) {
    return Math.max(0, Number(fromHeader));
  }
  const match = String(message || "").match(
    /try again in\s+([0-9]+(?:\.[0-9]+)?)\s*s/i
  );
  if (match) return Math.min(60, Math.ceil(Number(match[1])));
  return null;
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
      return;
    }
    const timer = setTimeout(resolve, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function fetchGroq(body, { signal, model, stream = false } = {}) {
  const key = await requireGroqKey();
  const modelId = getModel(model || body.model);
  const payload = stream
    ? {
        stream: true,
        stream_options: { include_usage: true },
        ...body,
        model: modelId,
      }
    : { ...body, model: modelId };

  let lastError = null;
  for (let attempt = 0; attempt <= MAX_TPM_RETRIES; attempt += 1) {
    const response = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal,
    });

    if (response.ok) {
      return { response, modelId };
    }

    const data = await response.json().catch(() => ({}));
    const message =
      data?.error?.message || `Groq request failed (${response.status})`;
    lastError = Object.assign(new Error(message), {
      status: response.status,
      payload: data,
    });

    if (response.status !== 429 || attempt === MAX_TPM_RETRIES) break;
    const waitSec = parseRetryAfterSeconds(message, response.headers) ?? 2;
    await sleep(waitSec * 1000 + 150, signal);
  }

  throw lastError;
}

export async function groqChatCompletion(body, { signal, model } = {}) {
  const { response, modelId } = await fetchGroq(body, { signal, model });
  const data = await response.json().catch(() => ({}));
  return { data, headers: response.headers, modelId };
}

export async function groqChatCompletionStream(body, { signal, model } = {}) {
  const { response } = await fetchGroq(body, { signal, model, stream: true });
  return response;
}

export function headerMap(headers) {
  const out = {};
  if (!headers || typeof headers.forEach !== "function") return out;
  headers.forEach((value, key) => {
    out[key] = value;
    out[key.toLowerCase()] = value;
  });
  return out;
}
