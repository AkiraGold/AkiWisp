import { CONTEXT_LIMITS } from "../src/chat/constants.js";
import { getCompressionPlan } from "../src/chat/compress.js";
import { createChat, createMessage } from "../src/chat/storage.js";

const chat = createChat(0);
chat.id = 1;
const long = "x".repeat(CONTEXT_LIMITS.compressionMilestoneTokens * 4);

for (let i = 0; i < 14; i += 1) {
  chat.messages.push(
    createMessage(i % 2 ? "assistant" : "user", `${long} turn ${i}`)
  );
}

const plan = getCompressionPlan(chat);
console.log({
  shouldCompress: plan.shouldCompress,
  pendingCount: plan.pending.length,
  pendingTokens: plan.pendingTokens,
  milestone: CONTEXT_LIMITS.compressionMilestoneTokens,
});

if (!plan.shouldCompress) process.exit(1);

chat.memory.compressedThroughId = plan.lastPendingId;
chat.memory.compressedSummary = "Already compressed.";
const after = getCompressionPlan(chat);
console.log({
  afterShouldCompress: after.shouldCompress,
  afterPendingTokens: after.pendingTokens,
});

if (after.shouldCompress) process.exit(1);
console.log("passed");
