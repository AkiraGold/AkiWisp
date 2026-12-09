export const LOCAL_SIRI_PROVIDER = "local_siri";
export const LOCAL_SIRI_MODEL_ID = "local_siri";

export const SIRI_MODELS = [
  {
    id: LOCAL_SIRI_MODEL_ID,
    label: "Apple helper (cost-saving)",
    default: false,
    tools: true,
    // Apple ~8k hard cap; tool schemas eat most of it — keep chat text tiny.
    packTokens: 900,
    packMessages: 3,
    packFenceChars: 400,
    inputUsdPerMTok: 0,
    outputUsdPerMTok: 0,
  },
];

export function getSiriModel(modelId) {
  return SIRI_MODELS.find((model) => model.id === modelId) || null;
}
