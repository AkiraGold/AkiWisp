import axios from "axios";

const API_KEY = import.meta.env.VITE_GROQ_API_KEY;
const API_URL = import.meta.env.DEV
  ? "/api/groq/chat/completions"
  : "https://api.groq.com/openai/v1/chat/completions";
const MODEL = "openai/gpt-oss-20b";

// Free-tier TPD for openai/gpt-oss-20b (headers only expose TPM, not TPD).
export const FREE_TPD = 200_000;
export const FREE_RPD = 1_000;
export const FREE_TPM = 8_000;

const DAILY_USAGE_KEY = "groqDailyUsage";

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

function parseRateLimit(headers = {}) {
  const num = (key) => {
    const value = headers[key] ?? headers[key.toLowerCase()];
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };

  return {
    limitRequests: num("x-ratelimit-limit-requests"),
    remainingRequests: num("x-ratelimit-remaining-requests"),
    limitTokensPerMinute: num("x-ratelimit-limit-tokens"),
    remainingTokensPerMinute: num("x-ratelimit-remaining-tokens"),
    resetRequests: headers["x-ratelimit-reset-requests"] || null,
    resetTokens: headers["x-ratelimit-reset-tokens"] || null,
  };
}

function buildUsageMeta(response) {
  const usage = response.data?.usage || {};
  const totalTokens = Number(usage.total_tokens) || 0;
  const rateLimit = parseRateLimit(response.headers || {});
  const daily = readDailyUsage();
  const nextDaily = writeDailyUsage({
    day: utcDayKey(),
    tokens: daily.tokens + totalTokens,
    requests: daily.requests + 1,
  });

  return {
    lastRequestTokens: totalTokens,
    promptTokens: Number(usage.prompt_tokens) || 0,
    completionTokens: Number(usage.completion_tokens) || 0,
    dailyTokens: nextDaily.tokens,
    dailyTokenLimit: FREE_TPD,
    dailyRequests: rateLimit.limitRequests != null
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

async function postChat(messages, extras = {}) {
  if (!API_KEY) {
    throw new Error(
      "Missing VITE_GROQ_API_KEY. Add it to a .env file and restart the dev server."
    );
  }

  const response = await axios.post(
    API_URL,
    {
      model: MODEL,
      messages,
      ...extras,
    },
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_KEY}`,
      },
    }
  );

  return {
    content: response.data.choices[0].message.content,
    usage: buildUsageMeta(response),
  };
}

export const fetchChatCompletion = async (messages) => {
  try {
    return await postChat(messages);
  } catch (error) {
    console.error("Error fetching chat completion:", error);
    throw error;
  }
};

function fallbackTitle(firstMessage) {
  const cleaned = firstMessage.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New chat";
  return cleaned.length > 42 ? `${cleaned.slice(0, 42)}…` : cleaned;
}

export const generateChatTitle = async (firstMessage) => {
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
};
