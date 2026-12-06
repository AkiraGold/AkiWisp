export const ANTHROPIC_PROVIDER = "anthropic";
export const ANTHROPIC_PRICING_URL =
  "https://platform.claude.com/docs/en/about-claude/pricing";

export const ANTHROPIC_MODELS = [
  {
    id: "claude-haiku-5-5",
    label: "Claude Haiku 5.5",
    default: false,
    tools: true,
    rpd: 1_000,
    tpd: 2_000_000,
    tpm: 50_000,
    packTokens: 36_000,
    packMessages: 24,
    inputUsdPerMTok: 0.1,
    outputUsdPerMTok: 0.5,
    cache5mWriteUsdPerMTok: 0.125,
    cache1hWriteUsdPerMTok: 0.2,
    cacheReadUsdPerMTok: 0.01,
    longContextInputTokens: 100_000,
    longContextInputUsdPerMTok: 0.5,
    longContextOutputUsdPerMTok: 2.5,
    longContextCache5mWriteUsdPerMTok: 0.625,
    longContextCache1hWriteUsdPerMTok: 1,
    longContextCacheReadUsdPerMTok: 0.05,
  },
  {
    id: "claude-sonnet-5-5",
    label: "Claude Sonnet 5.5",
    default: false,
    tools: true,
    rpd: 1_000,
    tpd: 1_000_000,
    tpm: 40_000,
    packTokens: 28_000,
    packMessages: 20,
    inputUsdPerMTok: 2,
    outputUsdPerMTok: 10,
    cache5mWriteUsdPerMTok: 2.5,
    cache1hWriteUsdPerMTok: 4,
    cacheReadUsdPerMTok: 0.1,
  },
];

export function getAnthropicModel(modelId) {
  return ANTHROPIC_MODELS.find((model) => model.id === modelId) || null;
}
