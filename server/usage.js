import { and, eq } from "drizzle-orm";
import { resolveModelGrant } from "./credentials.js";
import { db } from "./db.js";
import { getDefaultGroqModelId } from "./models/groqCatalog.js";
import { quotaBuckets, usageDaily } from "./schema.js";

export function utcDayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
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

async function loadOrResetBucketDay(bucketId, day) {
  const existing = await db
    .select()
    .from(usageDaily)
    .where(and(eq(usageDaily.bucketId, bucketId), eq(usageDaily.day, day)))
    .limit(1);

  if (existing.length) return existing[0];

  const row = {
    bucketId,
    day,
    tokens: 0,
    requests: 0,
    updatedAt: new Date(),
  };
  await db.insert(usageDaily).values(row);
  return row;
}

function buildUsageSnapshot(row, bucket, headers = null, extras = {}) {
  const rateLimit = parseRateLimit(headers);
  return {
    modelId: extras.modelId || null,
    bucketId: row.bucketId || bucket?.id || null,
    day: row.day || utcDayKey(),
    lastRequestTokens: extras.lastRequestTokens ?? 0,
    promptTokens: extras.promptTokens ?? 0,
    completionTokens: extras.completionTokens ?? 0,
    dailyTokens: Number(row.tokens) || 0,
    dailyTokenLimit: bucket?.tpd ?? 200_000,
    dailyRequests: Number(row.requests) || 0,
    dailyRequestLimit: rateLimit.limitRequests ?? bucket?.rpd ?? 1_000,
    remainingRequests: rateLimit.remainingRequests,
    tokensPerMinuteLimit: rateLimit.limitTokensPerMinute ?? bucket?.tpm ?? 8_000,
    remainingTokensPerMinute: rateLimit.remainingTokensPerMinute,
    resetRequests: rateLimit.resetRequests,
    resetTokens: rateLimit.resetTokens,
  };
}

export async function getUsageSnapshot(modelId = null, headers = null) {
  try {
    const grant = await resolveModelGrant(modelId || getDefaultGroqModelId());
    const bucketRows = await db
      .select()
      .from(quotaBuckets)
      .where(eq(quotaBuckets.id, grant.bucketId))
      .limit(1);
    const bucket = bucketRows[0] || {
      id: grant.bucketId,
      rpd: grant.rpd,
      tpd: grant.tpd,
      tpm: grant.tpm,
    };
    const row = await loadOrResetBucketDay(grant.bucketId, utcDayKey());
    return buildUsageSnapshot(row, bucket, headers, { modelId: grant.modelId });
  } catch {
    return buildUsageSnapshot(
      { day: utcDayKey(), tokens: 0, requests: 0 },
      { tpd: 200_000, rpd: 1_000, tpm: 8_000 },
      headers,
      { modelId: modelId || getDefaultGroqModelId() }
    );
  }
}

export async function recordApiUsage({
  modelId,
  tokens = 0,
  requests = 1,
  headers = null,
} = {}) {
  const grant = await resolveModelGrant(modelId);
  const day = utcDayKey();
  const current = await loadOrResetBucketDay(grant.bucketId, day);
  const next = {
    bucketId: grant.bucketId,
    day,
    tokens: Number(current.tokens) + (Number(tokens) || 0),
    requests: Number(current.requests) + (Number(requests) || 0),
    updatedAt: new Date(),
  };
  await db
    .update(usageDaily)
    .set(next)
    .where(
      and(eq(usageDaily.bucketId, grant.bucketId), eq(usageDaily.day, day))
    );

  const bucket = {
    id: grant.bucketId,
    rpd: grant.rpd,
    tpd: grant.tpd,
    tpm: grant.tpm,
  };
  return buildUsageSnapshot(next, bucket, headers, {
    modelId: grant.modelId,
    lastRequestTokens: Number(tokens) || 0,
  });
}

export async function recordFromGroqUsage(
  usage = {},
  headers = null,
  modelId = null
) {
  const totalTokens = Number(usage.total_tokens) || 0;
  const snapshot = await recordApiUsage({
    modelId,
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
