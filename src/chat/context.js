import { CONTEXT_LIMITS } from "./constants";
import { estimateTokens, formatCompressedSummary } from "./compress";
import { normalizePreview, retrieveRelevantMemory } from "./memory";
import { contextLimitsFor } from "./modelLimits";
import { composeSystemPrompt } from "./skills/index";
import { looksLikePlaceOrNav, selectSkills } from "./skills/select";
import { isContextMessage } from "./validateFences";

function isConversationMessage(message) {
  return isContextMessage(message);
}

const FRESH_LOOKUP_RE =
  /\b(show me|find|search|look up|locations?|nearest|nearby|directions?|navigate|latest|current|weather|news|which .+ (in|near)|where (?:is|are)|restaurants?|shops?|subways?|places?)\b/i;

const STALE_EMPTY_RESULT_RE =
  /\b(no .+ (were |was )?(found|listed)|couldn'?t (locate|find)|none (found|listed))\b/i;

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

/** Clip fat JSON fences in history so Apple follow-ups stay under 8k. */
function clipAssistantFences(content, maxFenceChars) {
  const raw = String(content || "");
  if (!maxFenceChars || raw.length <= maxFenceChars) return raw;
  return raw.replace(/```[\w-]*\n?([\s\S]*?)```/g, (block, body) => {
    if (body.length <= maxFenceChars) return block;
    const lang = block.match(/^```([\w-]*)/)?.[1] || "";
    return `\`\`\`${lang}\n${body.slice(0, maxFenceChars)}…\n\`\`\``;
  });
}

const UI_FENCE_RE = /```(places?|map|nav)\n?([\s\S]*?)```/gi;

function describeStop(stop) {
  const name = String(stop?.name || stop?.label || "").trim();
  const address = String(stop?.address || stop?.query || "").trim();
  if (name && address && address !== name) return `${name} (${address})`;
  return name || address;
}

/** Replace nav/places/map fences with plain text; models copy raw fences into unrelated replies. */
function replaceUiFences(content) {
  const shown = [];
  const prose = String(content || "")
    .replace(UI_FENCE_RE, (_block, lang, body) => {
      try {
        const data = JSON.parse(body);
        const items = String(lang).toLowerCase() === "nav" ? data.stops : data.places;
        for (const item of Array.isArray(items) ? items : []) {
          const text = describeStop(item);
          if (text && !shown.includes(text)) shown.push(text);
        }
      } catch {
        /* unparseable card: drop it */
      }
      return "";
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!shown.length) return prose;
  const note = `[Shown to the user: ${shown.join("; ")}]`;
  return prose ? `${prose}\n\n${note}` : note;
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
  const modelId = chat?.modelId || null;
  const limits = contextLimitsFor(modelId);
  const maxMessages = limits.maxMessages;
  const budget = limits.maxEstimatedTokens;
  const maxFenceChars = limits.maxFenceChars;

  const skillIds = selectSkills(nextUserMessage.content, {
    modelId,
    messages: chat.messages,
  });
  const systemMessage = composeSystemPrompt(skillIds, {
    compact: modelId === "local_siri",
  });

  const conversation = [
    ...chat.messages.filter(isConversationMessage),
    nextUserMessage,
  ];
  const recent = conversation.slice(-maxMessages);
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
  const freshLookup = shouldPreferFreshLookup(nextUserMessage.content);
  const placesSkill = looksLikePlaceOrNav(nextUserMessage.content);
  // Place/nav lookups must not reuse prior "not found" memory — it blocks tools on small models.
  const currentChatOnly = freshLookup || placesSkill;
  let recall = retrieveRelevantMemory(nextUserMessage.content, {
    currentChatId: chat.id,
    excludeTexts: selected.map((message) => message.content),
    currentChatOnly,
  });
  if (placesSkill && recall.block && STALE_EMPTY_RESULT_RE.test(recall.block)) {
    recall = {
      block: "",
      count: 0,
      fromOtherChats: 0,
      hasFacts: false,
      hits: [],
    };
  }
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
    if (placesSkill && recall.block && STALE_EMPTY_RESULT_RE.test(recall.block)) {
      recall = {
        block: "",
        count: 0,
        fromOtherChats: 0,
        hasFacts: false,
        hits: [],
      };
    }
    memoryMessages = [recall.block, summary].filter(Boolean);
  }

  const systemWithMemoryPolicy = recall.hasFacts
    ? `${systemMessage}\n\nWhen Relevant memory includes user-confirmed facts, answer from those facts directly. Do not hedge with training-cutoff or real-time-data disclaimers when a confirmed fact answers the question. Ages on memory lines are real — do not describe hours-old exchanges as if they just happened.`
    : recall.count > 0
      ? `${systemMessage}\n\nRelevant memory ages are real. Use older recalled exchanges only as background; do not say the user “just” did those things unless the age is a few minutes.`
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
  messages.push(
    ...selected.map(({ role, content }) => {
      let next = content;
      if (role === "assistant") {
        next = replaceUiFences(next);
      }
      if (role === "assistant" && maxFenceChars) {
        next = clipAssistantFences(next, maxFenceChars);
      }
      return { role, content: next };
    })
  );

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
      retrievalHits: Array.isArray(recall.hits) ? recall.hits : [],
      messageCount: messages.length,
      estimatedPromptTokens,
      packBudgetTokens: budget,
      omittedCount: omitted.length,
      skillIds,
    },
  };
}
