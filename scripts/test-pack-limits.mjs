const { buildApiMessages } = await import("../src/chat/context.js");
const { contextLimitsFor } = await import("../src/chat/modelLimits.js");
const { createMessage, createChat } = await import("../src/chat/storage.js");

const EXPECTED = {
  "openai/gpt-oss-20b": { packTokens: 6_000, packMessages: 10 },
  "qwen/qwen3.8-27b": { packTokens: 5_200, packMessages: 10 },
  "allam-2-7b": { packTokens: 2_800, packMessages: 4 },
  "claude-haiku-5-5": { packTokens: 36_000, packMessages: 24 },
  "claude-sonnet-5-5": { packTokens: 28_000, packMessages: 20 },
  local_siri: { packTokens: 3_500, packMessages: 4 },
};

const fat = "x".repeat(3_500);
const history = [];
for (let i = 0; i < 30; i++) {
  history.push(
    createMessage(i % 2 === 0 ? "user" : "assistant", `turn-${i} ${fat}`)
  );
}

const results = {};
for (const modelId of Object.keys(EXPECTED)) {
  const chat = createChat(0, { modelId });
  chat.messages = history;
  const next = createMessage("user", "summarize the prior turns briefly");
  const { contextMeta } = buildApiMessages(chat, next);
  const limits = contextLimitsFor(modelId);
  const expect = EXPECTED[modelId];
  results[modelId] = {
    packBudgetTokens: contextMeta.packBudgetTokens,
    estimatedPromptTokens: contextMeta.estimatedPromptTokens,
    omittedCount: contextMeta.omittedCount,
    messageCount: contextMeta.messageCount,
    maxMessages: limits.maxMessages,
  };

  if (limits.maxEstimatedTokens !== expect.packTokens) {
    console.error("packTokens mismatch", modelId, limits, expect);
    process.exit(1);
  }
  if (limits.maxMessages !== expect.packMessages) {
    console.error("packMessages mismatch", modelId, limits, expect);
    process.exit(1);
  }
  if (contextMeta.packBudgetTokens !== limits.maxEstimatedTokens) {
    console.error("pack budget mismatch", modelId, contextMeta, limits);
    process.exit(1);
  }
  if (contextMeta.estimatedPromptTokens > limits.maxEstimatedTokens + 800) {
    console.error("packed far over budget", modelId, contextMeta);
    process.exit(1);
  }
}

const oss = results["openai/gpt-oss-20b"];
const allam = results["allam-2-7b"];
const siri = results.local_siri;
const haiku = results["claude-haiku-5-5"];

const ok =
  allam.omittedCount > oss.omittedCount &&
  siri.omittedCount >= oss.omittedCount &&
  haiku.omittedCount < oss.omittedCount;

console.log(JSON.stringify(results, null, 2));
console.log("RESULT:", { ok });
if (!ok) process.exit(1);
