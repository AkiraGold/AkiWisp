export const LOCAL_SIRI_PROVIDER = "local_siri";
export const LOCAL_SIRI_MODEL_ID = "local_siri";

export const SIRI_MODELS = [
  {
    id: LOCAL_SIRI_MODEL_ID,
    label: "Apple on-device",
    default: false,
    tools: true,
    packTokens: 3_500,
    packMessages: 4,
    packFenceChars: 600,
    inputUsdPerMTok: 0,
    outputUsdPerMTok: 0,
  },
];

export function getSiriModel(modelId) {
  return SIRI_MODELS.find((model) => model.id === modelId) || null;
}
