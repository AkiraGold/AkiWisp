import { getAnthropicModel } from "./models/anthropicCatalog.js";
import { getGroqModel } from "./models/groqCatalog.js";
import { getSiriModel } from "./models/siriCatalog.js";

export const USD_TO_CZK = 23;

function catalogModel(modelId) {
  return (
    getAnthropicModel(modelId) || getGroqModel(modelId) || getSiriModel(modelId)
  );
}

export function getModelPricing(modelId, promptTokens = 0) {
  const model = catalogModel(modelId);
  const prompt = Number(promptTokens) || 0;
  const longThreshold = Number(model?.longContextInputTokens) || 0;
  const useLong =
    longThreshold > 0 &&
    prompt > longThreshold &&
    model?.longContextInputUsdPerMTok != null;

  return {
    inputUsdPerMTok: useLong
      ? Number(model.longContextInputUsdPerMTok) || 0
      : Number(model?.inputUsdPerMTok) || 0,
    outputUsdPerMTok: useLong
      ? Number(model.longContextOutputUsdPerMTok) || 0
      : Number(model?.outputUsdPerMTok) || 0,
    cache5mWriteUsdPerMTok: useLong
      ? Number(model.longContextCache5mWriteUsdPerMTok) ||
        Number(model?.cache5mWriteUsdPerMTok) ||
        0
      : Number(model?.cache5mWriteUsdPerMTok) || 0,
    cache1hWriteUsdPerMTok: useLong
      ? Number(model.longContextCache1hWriteUsdPerMTok) ||
        Number(model?.cache1hWriteUsdPerMTok) ||
        0
      : Number(model?.cache1hWriteUsdPerMTok) || 0,
    cacheReadUsdPerMTok: useLong
      ? Number(model.longContextCacheReadUsdPerMTok) ||
        Number(model?.cacheReadUsdPerMTok) ||
        0
      : Number(model?.cacheReadUsdPerMTok) || 0,
    priced: Boolean(
      model &&
        ((Number(model.inputUsdPerMTok) || 0) > 0 ||
          (Number(model.outputUsdPerMTok) || 0) > 0)
    ),
  };
}

function tokCost(tokens, usdPerMTok) {
  return ((Number(tokens) || 0) / 1_000_000) * (Number(usdPerMTok) || 0);
}

export function parseAnthropicUsageTokens(usage = {}) {
  const inputTokens = Number(usage.input_tokens ?? usage.prompt_tokens) || 0;
  const outputTokens =
    Number(usage.output_tokens ?? usage.completion_tokens) || 0;
  const cacheReadTokens = Number(usage.cache_read_input_tokens) || 0;
  const create5m =
    Number(usage.cache_creation?.ephemeral_5m_input_tokens) || 0;
  const create1h =
    Number(usage.cache_creation?.ephemeral_1h_input_tokens) || 0;
  const createTotal = Number(usage.cache_creation_input_tokens) || 0;
  const cacheWrite5m = create5m || (create1h ? 0 : createTotal);
  const cacheWrite1h = create1h;
  const promptTokens =
    inputTokens + cacheReadTokens + cacheWrite5m + cacheWrite1h;

  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWrite5mTokens: cacheWrite5m,
    cacheWrite1hTokens: cacheWrite1h,
    promptTokens,
    totalTokens:
      Number(usage.total_tokens) || promptTokens + outputTokens,
  };
}

export function estimateCostUsd(
  modelId,
  promptTokens = 0,
  completionTokens = 0,
  extras = {}
) {
  const {
    inputTokens = promptTokens,
    outputTokens = completionTokens,
    cacheReadTokens = 0,
    cacheWrite5mTokens = 0,
    cacheWrite1hTokens = 0,
    promptTokens: promptTotal = promptTokens,
  } = extras;

  const pricing = getModelPricing(modelId, promptTotal);
  return (
    tokCost(inputTokens, pricing.inputUsdPerMTok) +
    tokCost(cacheWrite5mTokens, pricing.cache5mWriteUsdPerMTok) +
    tokCost(cacheWrite1hTokens, pricing.cache1hWriteUsdPerMTok) +
    tokCost(cacheReadTokens, pricing.cacheReadUsdPerMTok) +
    tokCost(outputTokens, pricing.outputUsdPerMTok)
  );
}

export function estimateAnthropicCostUsd(modelId, usage = {}) {
  const parsed = parseAnthropicUsageTokens(usage);
  return estimateCostUsd(modelId, parsed.promptTokens, parsed.outputTokens, {
    inputTokens: parsed.inputTokens,
    outputTokens: parsed.outputTokens,
    cacheReadTokens: parsed.cacheReadTokens,
    cacheWrite5mTokens: parsed.cacheWrite5mTokens,
    cacheWrite1hTokens: parsed.cacheWrite1hTokens,
    promptTokens: parsed.promptTokens,
  });
}

export function usdToMicros(usd) {
  return Math.round((Number(usd) || 0) * 1_000_000);
}

export function microsToUsd(micros) {
  return (Number(micros) || 0) / 1_000_000;
}

export function formatUsd(usd, { digits = 4 } = {}) {
  const value = Number(usd) || 0;
  if (value === 0) return "$0";
  if (value < 0.01) return `$${value.toFixed(Math.max(digits, 4))}`;
  if (value < 1) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(2)}`;
}

export function formatCzk(usd) {
  const czk = (Number(usd) || 0) * USD_TO_CZK;
  if (czk === 0) return "0 Kč";
  if (czk < 1) return `${czk.toFixed(2)} Kč`;
  return `${czk.toFixed(czk < 10 ? 2 : 0)} Kč`;
}
