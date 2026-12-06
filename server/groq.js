import { requireGroqKey } from "./credentials.js";
import { getDefaultGroqModelId } from "./models/groqCatalog.js";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

export { requireGroqKey };

export function getModel(modelId) {
  return modelId || process.env.GROQ_MODEL || getDefaultGroqModelId();
}

export async function groqChatCompletion(body, { signal, model } = {}) {
  const key = requireGroqKey();
  const modelId = getModel(model || body.model);
  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...body, model: modelId }),
    signal,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      data?.error?.message || `Groq request failed (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    error.payload = data;
    throw error;
  }

  return { data, headers: response.headers, modelId };
}

export async function groqChatCompletionStream(body, { signal, model } = {}) {
  const key = requireGroqKey();
  const modelId = getModel(model || body.model);
  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      stream: true,
      stream_options: { include_usage: true },
      ...body,
      model: modelId,
    }),
    signal,
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const message =
      data?.error?.message || `Groq request failed (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    error.payload = data;
    throw error;
  }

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
