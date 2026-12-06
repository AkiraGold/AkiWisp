import { and, eq, gte, sql } from "drizzle-orm";
import { resolveModelGrant } from "./credentials.js";
import { db } from "./db.js";
import { getDefaultGroqModelId } from "./models/groqCatalog.js";
import {
  estimateAnthropicCostUsd,
  estimateCostUsd,
  formatCzk,
  formatUsd,
  getModelPricing,
  microsToUsd,
  parseAnthropicUsageTokens,
  usdToMicros,
} from "./pricing.js";
import { quotaBuckets, usageDaily } from "./schema.js";

export function utcDayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function utcMonthPrefix(date = new Date()) {
  return date.toISOString().slice(0, 7);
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
    promptTokens: 0,
    completionTokens: 0,
    costMicros: 0,
    requests: 0,
    updatedAt: new Date(),
  };
  await db.insert(usageDaily).values(row);
  return row;
}

async function monthCostMicros(bucketId, day = utcDayKey()) {
  const prefix = utcMonthPrefix(new Date(`${day}T00:00:00.000Z`));
  const rows = await db
    .select({
      total: sql`coalesce(sum(${usageDaily.costMicros}), 0)`.mapWith(Number),
    })
    .from(usageDaily)
    .where(
      and(eq(usageDaily.bucketId, bucketId), gte(usageDaily.day, `${prefix}-01`))
    );
  return Number(rows[0]?.total) || 0;
}

function costFields(usd) {
  return {
    costUsd: usd,
    costLabel: formatUsd(usd),
    costCzkLabel: formatCzk(usd),
  };
}

function buildUsageSnapshot(row, bucket, headers = null, extras = {}) {
  const rateLimit = parseRateLimit(headers);
  const pricing = getModelPricing(extras.modelId);
  const lastCostUsd = Number(extras.lastRequestCostUsd) || 0;
  const dailyCostUsd = microsToUsd(row.costMicros);
  const monthCostUsd = microsToUsd(extras.monthCostMicros ?? row.costMicros);

  return {
    modelId: extras.modelId || null,
    bucketId: row.bucketId || bucket?.id || null,
    day: row.day || utcDayKey(),
    lastRequestTokens: extras.lastRequestTokens ?? 0,
    promptTokens: extras.promptTokens ?? 0,
    completionTokens: extras.completionTokens ?? 0,
    dailyTokens: Number(row.tokens) || 0,
    dailyPromptTokens: Number(row.promptTokens) || 0,
    dailyCompletionTokens: Number(row.completionTokens) || 0,
    dailyTokenLimit: Number(bucket?.tpd) > 0 ? Number(bucket.tpd) : 200_000,
    dailyRequests: Number(row.requests) || 0,
    dailyRequestLimit: Number(bucket?.rpd) > 0 ? Number(bucket.rpd) : 1_000,
    remainingRequests: rateLimit.remainingRequests,
    tokensPerMinuteLimit: rateLimit.limitTokensPerMinute ?? bucket?.tpm ?? 8_000,
    remainingTokensPerMinute: rateLimit.remainingTokensPerMinute,
    resetRequests: rateLimit.resetRequests,
    resetTokens: rateLimit.resetTokens,
    priced: pricing.priced,
    pricing: {
      inputUsdPerMTok: pricing.inputUsdPerMTok,
      outputUsdPerMTok: pricing.outputUsdPerMTok,
    },
    lastRequestCostUsd: lastCostUsd,
    dailyCostUsd,
    monthCostUsd,
    lastRequestCost: costFields(lastCostUsd),
    dailyCost: costFields(dailyCostUsd),
    monthCost: costFields(monthCostUsd),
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
    const day = utcDayKey();
    const row = await loadOrResetBucketDay(grant.bucketId, day);
    const monthMicros = await monthCostMicros(grant.bucketId, day);
    return buildUsageSnapshot(row, bucket, headers, {
      modelId: grant.modelId,
      monthCostMicros: monthMicros,
    });
  } catch {
    return buildUsageSnapshot(
      {
        day: utcDayKey(),
        tokens: 0,
        promptTokens: 0,
        completionTokens: 0,
        costMicros: 0,
        requests: 0,
      },
      { tpd: 200_000, rpd: 1_000, tpm: 8_000 },
      headers,
      { modelId: modelId || getDefaultGroqModelId(), monthCostMicros: 0 }
    );
  }
}

export async function recordApiUsage({
  modelId,
  tokens = 0,
  promptTokens = 0,
  completionTokens = 0,
  costUsd = null,
  requests = 1,
  headers = null,
} = {}) {
  const grant = await resolveModelGrant(modelId);
  const day = utcDayKey();
  const current = await loadOrResetBucketDay(grant.bucketId, day);
  const resolvedCostUsd =
    costUsd == null
      ? estimateCostUsd(modelId, promptTokens, completionTokens)
      : Number(costUsd) || 0;
  const costMicros = usdToMicros(resolvedCostUsd);
  const next = {
    bucketId: grant.bucketId,
    day,
    tokens: Number(current.tokens) + (Number(tokens) || 0),
    promptTokens: Number(current.promptTokens || 0) + (Number(promptTokens) || 0),
    completionTokens:
      Number(current.completionTokens || 0) + (Number(completionTokens) || 0),
    costMicros: Number(current.costMicros || 0) + costMicros,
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
  const monthMicros = await monthCostMicros(grant.bucketId, day);
  return buildUsageSnapshot(next, bucket, headers, {
    modelId: grant.modelId,
    lastRequestTokens: Number(tokens) || 0,
    promptTokens: Number(promptTokens) || 0,
    completionTokens: Number(completionTokens) || 0,
    lastRequestCostUsd: resolvedCostUsd,
    monthCostMicros: monthMicros,
  });
}

export async function recordFromGroqUsage(
  usage = {},
  headers = null,
  modelId = null
) {
  const promptTokens = Number(usage.prompt_tokens) || 0;
  const completionTokens = Number(usage.completion_tokens) || 0;
  const totalTokens =
    Number(usage.total_tokens) || promptTokens + completionTokens;
  return recordApiUsage({
    modelId,
    tokens: totalTokens,
    promptTokens,
    completionTokens,
    requests: 1,
    headers,
  });
}

export async function recordFromAnthropicUsage(
  usage = {},
  headers = null,
  modelId = null
) {
  const parsed = parseAnthropicUsageTokens(usage);
  return recordApiUsage({
    modelId,
    tokens: parsed.totalTokens,
    promptTokens: parsed.promptTokens,
    completionTokens: parsed.outputTokens,
    costUsd: estimateAnthropicCostUsd(modelId, usage),
    requests: 1,
    headers,
  });
}

export async function recordFromBridgeUsage(
  usage = {},
  headers = null,
  modelId = null
) {
  const promptTokens = Number(usage.prompt_tokens) || 0;
  const completionTokens = Number(usage.completion_tokens) || 0;
  const totalTokens =
    Number(usage.total_tokens) || promptTokens + completionTokens;
  return recordApiUsage({
    modelId,
    tokens: totalTokens,
    promptTokens,
    completionTokens,
    costUsd: 0,
    requests: 1,
    headers,
  });
}
