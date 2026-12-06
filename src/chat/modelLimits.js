import { getAnthropicModel } from "../../server/models/anthropicCatalog.js";
import { getGroqModel } from "../../server/models/groqCatalog.js";
import { getSiriModel } from "../../server/models/siriCatalog.js";
import { CONTEXT_LIMITS, SIRI_CONTEXT_LIMITS } from "./constants";

function catalogModel(modelId) {
  return (
    getGroqModel(modelId) ||
    getAnthropicModel(modelId) ||
    getSiriModel(modelId) ||
    null
  );
}

export function contextLimitsFor(modelId) {
  const model = catalogModel(modelId);
  const packTokens =
    Number.isFinite(model?.packTokens) && model.packTokens > 0
      ? model.packTokens
      : CONTEXT_LIMITS.maxEstimatedTokens;
  const maxMessages =
    Number.isFinite(model?.packMessages) && model.packMessages > 0
      ? model.packMessages
      : packTokens <= SIRI_CONTEXT_LIMITS.maxEstimatedTokens
        ? SIRI_CONTEXT_LIMITS.maxMessages
        : CONTEXT_LIMITS.maxMessages;
  const maxFenceChars =
    Number.isFinite(model?.packFenceChars) && model.packFenceChars > 0
      ? model.packFenceChars
      : null;

  return {
    maxMessages,
    maxEstimatedTokens: packTokens,
    maxFenceChars,
    compressionMilestoneTokens: Math.max(
      800,
      Math.round(packTokens * 0.4)
    ),
  };
}
