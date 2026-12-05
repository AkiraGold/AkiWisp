import { DAILY_USAGE_KEY, FREE_RPD, FREE_TPD, FREE_TPM, MODEL } from "../constants";

const API_KEY = import.meta.env.VITE_GROQ_API_KEY;
const API_URL = import.meta.env.DEV
  ? "/api/groq/chat/completions"
  : "https://api.groq.com/openai/v1/chat/completions";

export class RequestCanceledError extends Error {
  constructor(message = "Request canceled") {
    super(message);
    this.name = "RequestCanceledError";
    this.canceled = true;
  }
}

function requireApiKey() {
  if (!API_KEY) {
    throw new Error(
      "Missing VITE_GROQ_API_KEY. Add it to a .env file and restart the dev server."
    );
  }
}

function utcDayKey() {
  return new Date().toISOString().slice(0, 10);
}

function readDailyUsage() {
  try {
    const raw = JSON.parse(localStorage.getItem(DAILY_USAGE_KEY) || "null");
    if (raw?.day === utcDayKey()) return raw;
  } catch {
    /* ignore */
  }
  return { day: utcDayKey(), tokens: 0, requests: 0 };
}

function writeDailyUsage(next) {
  localStorage.setItem(DAILY_USAGE_KEY, JSON.stringify(next));
  return next;
}

function headerMap(headers) {
  if (!headers) return {};
  if (typeof headers.get === "function") {
    const out = {};
    headers.forEach((value, key) => {
      out[key] = value;
      out[key.toLowerCase()] = value;
    });
    return out;
  }
  return headers;
}

function parseRateLimit(headers = {}) {
  const map = headerMap(headers);
  const num = (key) => {
    const value = map[key] ?? map[key.toLowerCase()];
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };

  return {
    limitRequests: num("x-ratelimit-limit-requests"),
    remainingRequests: num("x-ratelimit-remaining-requests"),
    limitTokensPerMinute: num("x-ratelimit-limit-tokens"),
    remainingTokensPerMinute: num("x-ratelimit-remaining-tokens"),
    resetRequests: map["x-ratelimit-reset-requests"] || map["X-RateLimit-Reset-Requests"] || null,
    resetTokens: map["x-ratelimit-reset-tokens"] || map["X-RateLimit-Reset-Tokens"] || null,
  };
}

function buildUsageMeta({ usage = {}, headers = {}, countRequest = true } = {}) {
  const totalTokens = Number(usage.total_tokens) || 0;
  const rateLimit = parseRateLimit(headers);
  const daily = readDailyUsage();
  const nextDaily = countRequest
    ? writeDailyUsage({
        day: utcDayKey(),
        tokens: daily.tokens + totalTokens,
        requests: daily.requests + 1,
      })
    : daily;

  return {
    lastRequestTokens: totalTokens,
    promptTokens: Number(usage.prompt_tokens) || 0,
    completionTokens: Number(usage.completion_tokens) || 0,
    dailyTokens: nextDaily.tokens,
    dailyTokenLimit: FREE_TPD,
    dailyRequests:
      rateLimit.limitRequests != null
        ? rateLimit.limitRequests - (rateLimit.remainingRequests ?? 0)
        : nextDaily.requests,
    dailyRequestLimit: rateLimit.limitRequests ?? FREE_RPD,
    remainingRequests: rateLimit.remainingRequests,
    tokensPerMinuteLimit: rateLimit.limitTokensPerMinute ?? FREE_TPM,
    remainingTokensPerMinute: rateLimit.remainingTokensPerMinute,
    resetRequests: rateLimit.resetRequests,
    resetTokens: rateLimit.resetTokens,
  };
}

export function getStoredUsageSnapshot() {
  const daily = readDailyUsage();
  return {
    lastRequestTokens: 0,
    promptTokens: 0,
    completionTokens: 0,
    dailyTokens: daily.tokens,
    dailyTokenLimit: FREE_TPD,
    dailyRequests: daily.requests,
    dailyRequestLimit: FREE_RPD,
    remainingRequests: null,
    tokensPerMinuteLimit: FREE_TPM,
    remainingTokensPerMinute: null,
    resetRequests: null,
    resetTokens: null,
  };
}

export function getErrorMessage(error) {
  if (error?.canceled || error?.name === "AbortError") {
    return "Request canceled";
  }
  return (
    error?.response?.data?.error?.message ||
    error?.error?.message ||
    error?.message ||
    "Something went wrong. Please try again."
  );
}

async function postChat(messages, extras = {}, { signal } = {}) {
  requireApiKey();

  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({
      model: MODEL,
      messages,
      ...extras,
    }),
    signal,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      data?.error?.message || `Groq request failed (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    error.error = data?.error;
    throw error;
  }

  return {
    content: data.choices?.[0]?.message?.content || "",
    usage: buildUsageMeta({ usage: data.usage, headers: response.headers }),
  };
}

export async function fetchChatCompletion(messages, { signal } = {}) {
  return postChat(messages, {}, { signal });
}

export async function streamChatCompletion(
  messages,
  { signal, onDelta } = {}
) {
  requireApiKey();

  let response;
  try {
    response = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages,
        stream: true,
        stream_options: { include_usage: true },
      }),
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError" || signal?.aborted) {
      throw new RequestCanceledError();
    }
    throw error;
  }

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const message =
      data?.error?.message || `Groq request failed (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    error.error = data?.error;
    throw error;
  }

  if (!response.body) {
    throw new Error("Streaming is not supported in this browser.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let usagePayload = null;

  const consumeEvent = (rawEvent) => {
    const lines = rawEvent.split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload) continue;
      if (payload === "[DONE]") return true;

      let parsed;
      try {
        parsed = JSON.parse(payload);
      } catch {
        continue;
      }

      const delta = parsed?.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) {
        content += delta;
        onDelta?.(delta, content);
      }

      if (parsed?.usage) {
        usagePayload = parsed.usage;
      }
    }
    return false;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let separatorIndex = buffer.indexOf("\n\n");
      while (separatorIndex !== -1) {
        const event = buffer.slice(0, separatorIndex);
        buffer = buffer.slice(separatorIndex + 2);
        if (consumeEvent(event)) {
          await reader.cancel().catch(() => {});
          return {
            content,
            usage: buildUsageMeta({
              usage: usagePayload || {
                prompt_tokens: 0,
                completion_tokens: Math.ceil(content.length / 4),
                total_tokens: Math.ceil(content.length / 4),
              },
              headers: response.headers,
            }),
            canceled: false,
          };
        }
        separatorIndex = buffer.indexOf("\n\n");
      }
    }

    if (buffer.trim()) {
      consumeEvent(buffer);
    }
  } catch (error) {
    if (error?.name === "AbortError" || signal?.aborted) {
      throw new RequestCanceledError();
    }
    throw error;
  }

  return {
    content,
    usage: buildUsageMeta({
      usage: usagePayload || {
        prompt_tokens: 0,
        completion_tokens: Math.ceil(content.length / 4),
        total_tokens: Math.ceil(content.length / 4),
      },
      headers: response.headers,
    }),
    canceled: false,
  };
}

function fallbackTitle(firstMessage) {
  const cleaned = firstMessage.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New chat";
  return cleaned.length > 42 ? `${cleaned.slice(0, 42)}…` : cleaned;
}

export async function generateChatTitle(firstMessage) {
  try {
    const { content, usage } = await postChat(
      [
        {
          role: "system",
          content:
            "Create a short chat title for this user message. 3-6 words, title case, no quotes or punctuation at the ends. Reply with the title only.",
        },
        { role: "user", content: firstMessage },
      ],
      { max_tokens: 256, temperature: 0.3 }
    );

    const title = (content || "")
      .split("\n")[0]
      .replace(/^["'`]+|["'`]+$/g, "")
      .replace(/[.?!]+$/g, "")
      .trim()
      .slice(0, 48);

    return { title: title || fallbackTitle(firstMessage), usage };
  } catch (error) {
    console.error("Error generating chat title:", error);
    return { title: fallbackTitle(firstMessage), usage: null };
  }
}

export async function compressConversationContext({
  previousSummary = "",
  messages = [],
} = {}) {
  const transcript = messages
    .filter(
      (message) => message?.role === "user" || message?.role === "assistant"
    )
    .map((message) => `${message.role}: ${message.content}`)
    .join("\n\n");

  if (!transcript.trim()) {
    return { summary: previousSummary || "", usage: null };
  }

  try {
    const { content, usage } = await postChat(
      [
        {
          role: "system",
          content:
            "Compress conversation history into a dense continuity summary. Keep durable facts, preferences, decisions, open tasks, constraints, and key formulas/code names. Drop chit-chat and repeated wording. Aim for under 180 words. Reply with the summary only.",
        },
        {
          role: "user",
          content: previousSummary
            ? `Previous compressed summary:\n${previousSummary}\n\nNew turns to fold in:\n${transcript}`
            : `Conversation to compress:\n${transcript}`,
        },
      ],
      { max_tokens: 420, temperature: 0.2 }
    );

    const summary = (content || "").trim();
    return { summary: summary || previousSummary || "", usage };
  } catch (error) {
    console.error("Error compressing conversation context:", error);
    return { summary: previousSummary || "", usage: null };
  }
}
