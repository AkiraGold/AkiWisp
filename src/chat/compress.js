import { contextLimitsFor } from "./modelLimits";

export function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(String(text).length / 3.5);
}

export function estimateMessagesTokens(messages = []) {
  return messages.reduce((sum, message) => sum + estimateTokens(message?.content), 0);
}

function isConversationMessage(message) {
  return message?.role === "user" || message?.role === "assistant";
}

export function getCompressionPlan(chat) {
  const limits = contextLimitsFor(chat?.modelId);
  const conversation = (chat.messages || []).filter(isConversationMessage);
  const keepRecent = limits.maxMessages;
  const compressible = conversation.slice(
    0,
    Math.max(0, conversation.length - keepRecent)
  );

  if (!compressible.length) {
    return {
      shouldCompress: false,
      pending: [],
      previousSummary: chat.memory?.compressedSummary || "",
      pendingTokens: 0,
      conversationTokens: estimateMessagesTokens(conversation),
    };
  }

  const throughId = chat.memory?.compressedThroughId;
  const throughIndex = throughId
    ? compressible.findIndex((message) => message.id === throughId)
    : -1;
  const pending =
    throughIndex >= 0 ? compressible.slice(throughIndex + 1) : compressible;
  const pendingTokens = estimateMessagesTokens(pending);
  const previousSummary = chat.memory?.compressedSummary || "";

  return {
    shouldCompress:
      pending.length >= 2 &&
      pendingTokens >= limits.compressionMilestoneTokens,
    pending,
    previousSummary,
    pendingTokens,
    conversationTokens: estimateMessagesTokens(conversation),
    lastPendingId: pending.length ? pending[pending.length - 1].id : null,
  };
}

export function formatCompressedSummary(summary) {
  const text = String(summary || "").trim();
  if (!text) return "";
  return text.startsWith("Compressed conversation memory:")
    ? text
    : `Compressed conversation memory:\n${text}`;
}
