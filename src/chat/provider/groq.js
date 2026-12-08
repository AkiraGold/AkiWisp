import { FREE_RPD, FREE_TPD, FREE_TPM, MODEL } from "../constants";
import { apiAuthHeaders } from "../accessToken";
import { fetchUsage } from "../api";
import { toolPartsFromTrace, toolPartsFromToolsUsed } from "../parts";

const API_URL = "/api/chat/completions";

export class RequestCanceledError extends Error {
  constructor(message = "Request canceled") {
    super(message);
    this.name = "RequestCanceledError";
    this.canceled = true;
  }
}

export async function getStoredUsageSnapshot(modelId = null) {
  try {
    return await fetchUsage(modelId);
  } catch {
    return {
      modelId: modelId || MODEL,
      lastRequestTokens: 0,
      promptTokens: 0,
      completionTokens: 0,
      dailyTokens: 0,
      dailyTokenLimit: FREE_TPD,
      dailyRequests: 0,
      dailyRequestLimit: FREE_RPD,
      remainingRequests: null,
      tokensPerMinuteLimit: FREE_TPM,
      remainingTokensPerMinute: null,
      resetRequests: null,
      resetTokens: null,
    };
  }
}

export function getErrorMessage(error) {
  if (error?.canceled || error?.name === "AbortError") {
    return "Request canceled";
  }
  const message =
    error?.response?.data?.error?.message ||
    error?.error?.message ||
    error?.message ||
    "Something went wrong. Please try again.";

  const rate = String(message).match(
    /tokens per minute \(TPM\).*?try again in\s+([0-9]+(?:\.[0-9]+)?)\s*s/i
  );
  if (rate) {
    const wait = Math.ceil(Number(rate[1]));
    return `Groq TPM rate limit hit. Wait ~${wait}s, then retry — or switch to a lighter model / shorter prompt.`;
  }
  if (/input tokens per minute|request too large for model/i.test(message)) {
    return "This prompt needs more input tokens than the free-tier ITPM cap allows. For rich ```ui threads, upgrade Groq to Developer (~250k TPM) — truncating history isn't worth it.";
  }
  if (/siri bridge offline|bridge_offline/i.test(message)) {
    return "Apple on-device bridge is offline. Run `bun run bridge` and set AKI_WISP_BRIDGE_TOKEN.";
  }
  if (/rate limit reached/i.test(message)) {
    return "Groq rate limit hit. Wait a few seconds and retry, or switch models.";
  }
  return message;
}

async function postChat(
  messages,
  extras = {},
  { signal, model } = {}
) {
  const response = await fetch(API_URL, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...apiAuthHeaders(),
      "Accept-Language":
        typeof navigator !== "undefined"
          ? navigator.languages?.join(",") || navigator.language || ""
          : "",
    },
    body: JSON.stringify({
      model: model || MODEL,
      messages,
      enable_tools: false,
      ...extras,
    }),
    signal,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      data?.error?.message || `Chat request failed (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    error.error = data?.error;
    throw error;
  }

  return {
    content: data.choices?.[0]?.message?.content || "",
    usage: data.app_usage || null,
  };
}

export async function fetchChatCompletion(messages, { signal, model } = {}) {
  return postChat(messages, {}, { signal, model });
}

export async function streamChatCompletion(
  messages,
  { signal, onDelta, onParts, model } = {}
) {
  let response;
  try {
    response = await fetch(API_URL, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...apiAuthHeaders(),
        "Accept-Language":
          typeof navigator !== "undefined"
            ? navigator.languages?.join(",") || navigator.language || ""
            : "",
      },
      body: JSON.stringify({
        model: model || MODEL,
        messages,
        stream: true,
        enable_tools: true,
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
      data?.error?.message || `Chat request failed (${response.status})`;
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
  let appUsage = null;
  let parts = [];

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

      if (parsed?.error?.message) {
        throw new Error(parsed.error.message);
      }

      if (parsed?.type === "tool_trace") {
        parts = toolPartsFromTrace(parsed.trace);
        onParts?.(parts);
        continue;
      }

      if (parsed?.type === "tools_used" && !parts.length) {
        parts = toolPartsFromToolsUsed(parsed.tools);
        onParts?.(parts);
        continue;
      }

      if (parsed?.type === "app_usage" && parsed.usage) {
        appUsage = parsed.usage;
        continue;
      }

      const delta = parsed?.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) {
        content += delta;
        onDelta?.(delta, content);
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
            usage: appUsage,
            parts,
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
    usage: appUsage,
    parts,
    canceled: false,
  };
}

function fallbackTitle(firstMessage) {
  const cleaned = firstMessage.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New chat";
  return cleaned.length > 42 ? `${cleaned.slice(0, 42)}…` : cleaned;
}

export async function generateChatTitle(firstMessage, { model } = {}) {
  // Apple on-device can't share the bridge with the main reply (first-message race).
  if (String(model || "") === "local_siri") {
    return { title: fallbackTitle(firstMessage), usage: null };
  }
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
      { max_tokens: 256, temperature: 0.3 },
      { model }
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
  model,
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
      { max_tokens: 420, temperature: 0.2 },
      { model }
    );

    const summary = (content || "").trim();
    return { summary: summary || previousSummary || "", usage };
  } catch (error) {
    console.error("Error compressing conversation context:", error);
    return { summary: previousSummary || "", usage: null };
  }
}
