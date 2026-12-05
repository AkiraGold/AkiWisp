import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "./db.js";
import { apiUsage } from "./schema.js";

export const FREE_TPD = 200_000;
export const FREE_RPD = 1_000;
export const FREE_TPM = 8_000;

function requireGroqKey() {
  const key = process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY;
  if (!key) {
    throw new Error(
      "Missing GROQ_API_KEY. Add it to .env and restart the API server."
    );
  }
  return key;
}

export function utcDayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function apiKeyFingerprint(rawKey = requireGroqKey()) {
  return createHash("sha256").update(String(rawKey)).digest("hex").slice(0, 24);
}

function headerMap(headers) {
  const out = {};
  if (!headers || typeof headers.forEach !== "function") return out;
  headers.forEach((value, key) => {
    out[key] = value;
    out[key.toLowerCase()] = value;
  });
  return out;
}

export function parseRateLimit(headers = null) {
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
    resetRequests:
      map["x-ratelimit-reset-requests"] || map["X-RateLimit-Reset-Requests"] || null,
    resetTokens:
      map["x-ratelimit-reset-tokens"] || map["X-RateLimit-Reset-Tokens"] || null,
  };
}

async function loadOrResetRow(fingerprint, day) {
  const existing = await db
    .select()
    .from(apiUsage)
    .where(eq(apiUsage.keyFingerprint, fingerprint))
    .limit(1);

  if (!existing.length) {
    const row = {
      keyFingerprint: fingerprint,
      day,
      tokens: 0,
      requests: 0,
      updatedAt: new Date(),
    };
    await db.insert(apiUsage).values(row);
    return row;
  }

  const row = existing[0];
  if (row.day !== day) {
    const reset = {
      keyFingerprint: fingerprint,
      day,
      tokens: 0,
      requests: 0,
      updatedAt: new Date(),
    };
    await db
      .update(apiUsage)
      .set(reset)
      .where(eq(apiUsage.keyFingerprint, fingerprint));
    return reset;
  }

  return row;
}

export async function recordApiUsage({
  tokens = 0,
  requests = 1,
  headers = null,
} = {}) {
  const fingerprint = apiKeyFingerprint();
  const day = utcDayKey();
  const current = await loadOrResetRow(fingerprint, day);
  const next = {
    keyFingerprint: fingerprint,
    day,
    tokens: Number(current.tokens) + (Number(tokens) || 0),
    requests: Number(current.requests) + (Number(requests) || 0),
    updatedAt: new Date(),
  };
  await db
    .update(apiUsage)
    .set(next)
    .where(eq(apiUsage.keyFingerprint, fingerprint));

  return buildUsageSnapshot(next, headers, {
    lastRequestTokens: Number(tokens) || 0,
  });
}

export async function getUsageSnapshot(headers = null) {
  let fingerprint;
  try {
    fingerprint = apiKeyFingerprint();
  } catch {
    return buildUsageSnapshot(
      { day: utcDayKey(), tokens: 0, requests: 0 },
      headers
    );
  }
  const row = await loadOrResetRow(fingerprint, utcDayKey());
  return buildUsageSnapshot(row, headers);
}

function buildUsageSnapshot(row, headers = null, extras = {}) {
  const rateLimit = parseRateLimit(headers);
  const dailyTokens = Number(row.tokens) || 0;
  const dailyRequests = Number(row.requests) || 0;

  return {
    keyFingerprint: row.keyFingerprint || null,
    day: row.day || utcDayKey(),
    lastRequestTokens: extras.lastRequestTokens ?? 0,
    promptTokens: extras.promptTokens ?? 0,
    completionTokens: extras.completionTokens ?? 0,
    dailyTokens,
    dailyTokenLimit: FREE_TPD,
    dailyRequests,
    dailyRequestLimit: rateLimit.limitRequests ?? FREE_RPD,
    remainingRequests: rateLimit.remainingRequests,
    tokensPerMinuteLimit: rateLimit.limitTokensPerMinute ?? FREE_TPM,
    remainingTokensPerMinute: rateLimit.remainingTokensPerMinute,
    resetRequests: rateLimit.resetRequests,
    resetTokens: rateLimit.resetTokens,
  };
}

export async function recordFromGroqUsage(usage = {}, headers = null) {
  const totalTokens = Number(usage.total_tokens) || 0;
  const snapshot = await recordApiUsage({
    tokens: totalTokens,
    requests: 1,
    headers,
  });
  return {
    ...snapshot,
    lastRequestTokens: totalTokens,
    promptTokens: Number(usage.prompt_tokens) || 0,
    completionTokens: Number(usage.completion_tokens) || 0,
  };
}
