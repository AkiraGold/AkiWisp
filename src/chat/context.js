import { CONTEXT_LIMITS, DEFAULT_SYSTEM_PROMPT } from "./constants";
import { estimateTokens, formatCompressedSummary } from "./compress";
import { normalizePreview, retrieveRelevantMemory } from "./memory";

function isConversationMessage(message) {
  return message?.role === "user" || message?.role === "assistant";
}

const FRESH_LOOKUP_RE =
  /\b(show me|find|search|look up|locations? of|nearest|nearby|directions?|navigate|latest|current|weather|news)\b/i;

function shouldPreferFreshLookup(text) {
  return FRESH_LOOKUP_RE.test(String(text || ""));
}

function tokensOf(messages) {
  return messages.reduce(
    (sum, message) => sum + estimateTokens(message.content),
    0
  );
}

function fitSelected(selected, overheadTokens, budget) {
  let next = selected.map((message) => ({ ...message }));
  let total = overheadTokens + tokensOf(next);

  while (next.length > 2 && total > budget) {
    next.shift();
    total = overheadTokens + tokensOf(next);
  }
  return next;
}

export function buildHistorySummary(messages) {
  const summaryLines = messages
    .filter(isConversationMessage)
    .slice(-CONTEXT_LIMITS.maxSummaryItems)
    .map(
      (message) =>
        `${message.role}: ${normalizePreview(
          message.content,
          CONTEXT_LIMITS.summaryPreviewChars
        )}`
    );

  if (!summaryLines.length) return "";
  return `Earlier conversation summary:\n- ${summaryLines.join("\n- ")}`;
}

export function buildApiMessages(chat, nextUserMessage) {
  const budget = CONTEXT_LIMITS.maxEstimatedTokens;
  const systemMessage =
    chat.messages.find((message) => message.role === "system")?.content ||
    DEFAULT_SYSTEM_PROMPT;
  const conversation = [
    ...chat.messages.filter(isConversationMessage),
    nextUserMessage,
  ];
  const recent = conversation.slice(-CONTEXT_LIMITS.maxMessages);
  let selected = [...recent];
  let omitted = conversation.slice(
    0,
    Math.max(0, conversation.length - recent.length)
  );

  let total =
    estimateTokens(systemMessage) +
    selected.reduce((sum, message) => sum + estimateTokens(message.content), 0);

  while (selected.length > 2 && total > budget) {
    const removed = selected.shift();
    if (removed) {
      omitted.push(removed);
      total -= estimateTokens(removed.content);
    }
  }

  const compressed = formatCompressedSummary(chat.memory?.compressedSummary);
  const fallbackSummary = buildHistorySummary(omitted) || chat.memory?.summary || "";
  let summary = compressed || fallbackSummary;
  let usedCompressedSummary = Boolean(compressed);
  const currentChatOnly = shouldPreferFreshLookup(nextUserMessage.content);
  let recall = retrieveRelevantMemory(nextUserMessage.content, {
    currentChatId: chat.id,
    excludeTexts: selected.map((message) => message.content),
    currentChatOnly,
  });
  let memoryMessages = [recall.block, summary].filter(Boolean);

  if (memoryMessages.length) {
    total += memoryMessages.reduce((sum, block) => sum + estimateTokens(block), 0);
    while (selected.length > 2 && total > budget) {
      const removed = selected.shift();
      if (removed) {
        omitted.push(removed);
        total -= estimateTokens(removed.content);
      }
    }
    summary = compressed || buildHistorySummary(omitted) || chat.memory?.summary || "";
    usedCompressedSummary = Boolean(compressed);
    recall = retrieveRelevantMemory(nextUserMessage.content, {
      currentChatId: chat.id,
      excludeTexts: selected.map((message) => message.content),
      currentChatOnly,
    });
    memoryMessages = [recall.block, summary].filter(Boolean);
  }

  const systemWithMemoryPolicy = recall.hasFacts
    ? `${systemMessage}\n\nWhen Relevant memory includes user-confirmed facts, answer from those facts directly. Do not hedge with training-cutoff or real-time-data disclaimers when a confirmed fact answers the question.`
    : systemMessage;

  const overheadTokens =
    estimateTokens(systemWithMemoryPolicy) +
    memoryMessages.reduce((sum, block) => sum + estimateTokens(block), 0);

  const beforeFit = selected.length;
  selected = fitSelected(selected, overheadTokens, budget);
  if (selected.length < beforeFit) {
    omitted.push(...recent.slice(0, beforeFit - selected.length));
  }

  const messages = [{ role: "system", content: systemWithMemoryPolicy }];
  for (const block of memoryMessages) {
    messages.push({ role: "assistant", content: block });
  }
  messages.push(...selected.map(({ role, content }) => ({ role, content })));

  const estimatedPromptTokens = messages.reduce(
    (sum, message) => sum + estimateTokens(message.content),
    0
  );

  return {
    messages,
    memory: {
      ...chat.memory,
      summary: summary || chat.memory?.summary || "",
      omittedCount: omitted.length,
    },
    contextMeta: {
      usedSummary: Boolean(summary),
      usedCompressedSummary,
      retrievedCount: recall.count,
      fromOtherChats: recall.fromOtherChats,
      messageCount: messages.length,
      estimatedPromptTokens,
      omittedCount: omitted.length,
    },
  };
}
