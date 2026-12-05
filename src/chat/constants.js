export const CHAT_STORAGE_KEY = "chats";
export const GLOBAL_MEMORY_KEY = "chatGlobalMemory";
export const DAILY_USAGE_KEY = "groqDailyUsage";
export const SIDEBAR_WIDTH_STORAGE_KEY = "sidebarWidth";

export const MODEL = "openai/gpt-oss-20b";

export const FREE_TPD = 200_000;
export const FREE_RPD = 1_000;
export const FREE_TPM = 8_000;

export const DEFAULT_SYSTEM_PROMPT =
  "You are a helpful assistant. Use Markdown. Use KaTeX delimiters for math: inline $...$, block $$...$$. Prefer concise answers unless the user asks for detail. Use fenced code blocks with language tags for code. If Relevant memory includes user-confirmed facts, treat those as authoritative for this chat even when they conflict with your training cutoff.";

export const CONTEXT_LIMITS = {
  maxMessages: 10,
  maxEstimatedTokens: 6_000,
  summaryPreviewChars: 180,
  maxSummaryItems: 6,
  // Internal auto-recall budget (not user-facing).
  autoRecallCount: 4,
  maxMemoryEntries: 160,
  memoryEntryChars: 220,
  // When older, not-yet-compressed turns reach this estimate, fold them into a dense summary.
  compressionMilestoneTokens: 2_500,
};

export const SIDEBAR_WIDTH = {
  min: 180,
  max: 480,
  default: 260,
  step: 16,
};
