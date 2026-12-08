import { getAnthropicModel } from "./anthropicCatalog.js";
import {
  LOCAL_SIRI_PROVIDER,
  getSiriModel,
} from "./siriCatalog.js";

export { LOCAL_SIRI_PROVIDER } from "./siriCatalog.js";

export const GROQ_PROVIDER = "groq";

export const GROQ_DEFAULT_MODEL_ID = "openai/gpt-oss-20b";

export const GROQ_MODELS = [
  {
    id: "openai/gpt-oss-20b",
    label: "GPT-OSS 20B",
    default: true,
    tools: true,
    rpd: 1_000,
    tpd: 200_000,
    tpm: 8_000,
    packTokens: 6_000,
    packMessages: 10,
    inputUsdPerMTok: 0,
    outputUsdPerMTok: 0,
  },
  {
    id: "openai/gpt-oss-120b",
    label: "GPT-OSS 120B",
    default: false,
    tools: true,
    rpd: 1_000,
    tpd: 200_000,
    tpm: 8_000,
    packTokens: 6_000,
    packMessages: 10,
    inputUsdPerMTok: 0,
    outputUsdPerMTok: 0,
  },
  {
    id: "qwen/qwen3.8-27b",
    label: "Qwen3.8 27B",
    default: false,
    tools: true,
    rpd: 1_000,
    tpd: 200_000,
    tpm: 7_000,
    packTokens: 5_200,
    packMessages: 10,
    inputUsdPerMTok: 0,
    outputUsdPerMTok: 0,
  },
  {
    id: "allam-2-7b",
    label: "ALLaM 2 7B",
    default: false,
    tools: false,
    rpd: 1_440,
    tpd: 500_000,
    tpm: 30_000,
    packTokens: 2_800,
    packMessages: 4,
    inputUsdPerMTok: 0,
    outputUsdPerMTok: 0,
  },
];

export function modelSupportsTools(modelId) {
  const groq = getGroqModel(modelId);
  if (groq) return groq.tools !== false;
  const anthropic = getAnthropicModel(modelId);
  if (anthropic) return anthropic.tools !== false;
  const siri = getSiriModel(modelId);
  if (siri) return siri.tools !== false;
  // OpenAI-compatible BYO models: assume tools unless proven otherwise.
  if (String(modelId || "").startsWith("oc:")) return true;
  return false;
}

export function getGroqModel(modelId) {
  return GROQ_MODELS.find((model) => model.id === modelId) || null;
}

export function getDefaultGroqModelId() {
  return (
    GROQ_MODELS.find((model) => model.default)?.id || GROQ_DEFAULT_MODEL_ID
  );
}
