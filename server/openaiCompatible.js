const MAX_TPM_RETRIES = 2;

export function normalizeOpenAiBaseUrl(baseUrl) {
  let url = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!url) throw new Error("OpenAI-compatible base URL required");
  if (!/^https?:\/\//i.test(url)) {
    throw new Error("Base URL must start with http:// or https://");
  }
  if (url.endsWith("/chat/completions")) return url;
  if (url.endsWith("/v1")) return `${url}/chat/completions`;
  return `${url}/v1/chat/completions`;
}

export function isOpenRouterBaseUrl(baseUrl) {
  try {
    return /openrouter\.ai$/i.test(new URL(String(baseUrl || "")).hostname);
  } catch {
    return /openrouter\.ai/i.test(String(baseUrl || ""));
  }
}

export function openAiCompatibleHeaders(baseUrl, apiKey) {
  const headers = {
    Authorization: `Bearer ${String(apiKey || "").trim()}`,
    "Content-Type": "application/json",
  };
  if (isOpenRouterBaseUrl(baseUrl)) {
    headers["HTTP-Referer"] =
      process.env.BETTER_AUTH_URL || "http://localhost:5173";
    headers["X-OpenRouter-Title"] = "AkiWisp";
  }
  return headers;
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

async function fetchOpenAiChat(body, { baseUrl, apiKey, signal, model, stream = false } = {}) {
  const key = String(apiKey || "").trim();
  if (!key) throw new Error("Missing API key for OpenAI-compatible endpoint.");
  const url = normalizeOpenAiBaseUrl(baseUrl);
  const modelId = String(model || body.model || "").trim();
  if (!modelId) throw new Error("Model id required");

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
    const response = await fetch(url, {
      method: "POST",
      headers: openAiCompatibleHeaders(baseUrl, key),
      body: JSON.stringify(payload),
      signal,
    });

    if (response.ok) {
      return { response, modelId };
    }

    const data = await response.json().catch(() => ({}));
    const message =
      data?.error?.message ||
      `OpenAI-compatible request failed (${response.status})`;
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

export async function openAiChatCompletion(
  body,
  { baseUrl, apiKey, signal, model } = {}
) {
  const { response, modelId } = await fetchOpenAiChat(body, {
    baseUrl,
    apiKey,
    signal,
    model,
  });
  const data = await response.json().catch(() => ({}));
  return { data, headers: response.headers, modelId };
}

export async function openAiChatCompletionStream(
  body,
  { baseUrl, apiKey, signal, model } = {}
) {
  const { response } = await fetchOpenAiChat(body, {
    baseUrl,
    apiKey,
    signal,
    model,
    stream: true,
  });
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
