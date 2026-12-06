import { CORE_PROMPT } from "./skills/core";

export const CHAT_STORAGE_KEY = "chats";
export const GLOBAL_MEMORY_KEY = "chatGlobalMemory";
export const SIDEBAR_WIDTH_STORAGE_KEY = "sidebarWidth";

export const MODEL = "openai/gpt-oss-20b";
export const LOCAL_SIRI_MODEL_ID = "local_siri";

export const FREE_TPD = 200_000;
export const FREE_RPD = 1_000;
export const FREE_TPM = 8_000;

/** Always-on core only; skill packs assemble per turn in buildApiMessages. */
export const DEFAULT_SYSTEM_PROMPT = CORE_PROMPT;

export const CONTEXT_LIMITS = {
  maxMessages: 10,
  maxEstimatedTokens: 6_000,
  summaryPreviewChars: 180,
  maxSummaryItems: 6,
  autoRecallCount: 4,
  maxMemoryEntries: 160,
  memoryEntryChars: 220,
  compressionMilestoneTokens: 2_500,
};

/** Tighter window for Apple on-device (~8192 hard cap including tools). */
export const SIRI_CONTEXT_LIMITS = {
  maxMessages: 4,
  maxEstimatedTokens: 3_500,
  maxFenceChars: 600,
};

export const SIDEBAR_WIDTH = {
  min: 180,
  max: 480,
  default: 260,
  step: 16,
};
