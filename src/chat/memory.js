import { putMemoryEntries } from "./api";
import { CONTEXT_LIMITS } from "./constants";

let memoryCache = [];
let persistTimer = null;
let persistChain = Promise.resolve();

function scheduleMemoryPersist() {
  if (typeof window === "undefined") return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const snapshot = memoryCache;
    persistChain = persistChain
      .then(() => putMemoryEntries(snapshot))
      .catch((error) => {
        console.error("Failed to persist memory:", error);
      });
  }, 350);
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "but",
  "by",
  "for",
  "from",
  "how",
  "i",
  "if",
  "in",
  "is",
  "it",
  "me",
  "my",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "we",
  "what",
  "when",
  "where",
  "with",
  "you",
]);

const CONFIRMATION_RE =
  /^\s*(?:(?:and|yes|yeah|yep|yup)\s+)?(?:you(?:'re|re| are)\s+correct|correct|exactly|right|that(?:'s| is)\s+right|confirmed)\b/i;

export function normalizePreview(text, maxChars = CONTEXT_LIMITS.memoryEntryChars) {
  const singleLine = String(text || "").replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxChars) return singleLine;
  return `${singleLine.slice(0, maxChars - 1)}…`;
}

export function extractTerms(text) {
  return Array.from(
    new Set(
      (String(text || "").toLowerCase().match(/[a-z0-9_]{3,}/g) || []).filter(
        (term) => !STOP_WORDS.has(term)
      )
    )
  );
}

function isConversationMessage(message) {
  if (!message) return false;
  if (message.fenceInvalid || message.excludeFromContext) return false;
  return message.role === "user" || message.role === "assistant";
}

function isConfirmation(text) {
  return CONFIRMATION_RE.test(String(text || "").trim());
}

function mergeTerms(...parts) {
  return Array.from(new Set(parts.flatMap((part) => extractTerms(part))));
}

function normalizeEntry(entry) {
  if (!entry || typeof entry.text !== "string") return null;
  const text = normalizePreview(
    entry.text,
    entry.kind === "fact"
      ? Math.max(CONTEXT_LIMITS.memoryEntryChars, 280)
      : CONTEXT_LIMITS.memoryEntryChars
  );
  if (!text) return null;

  const kind =
    entry.kind === "fact" || entry.kind === "exchange" ? entry.kind : "turn";

  return {
    id: entry.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    chatId: entry.chatId ?? null,
    chatTitle: typeof entry.chatTitle === "string" ? entry.chatTitle : "",
    role: entry.role === "assistant" ? "assistant" : "user",
    kind,
    text,
    terms: Array.isArray(entry.terms) && entry.terms.length
      ? entry.terms
      : extractTerms(text),
    createdAt: entry.createdAt || new Date().toISOString(),
  };
}

export function hydrateGlobalMemory(entries = []) {
  memoryCache = (entries || [])
    .map(normalizeEntry)
    .filter(Boolean)
    .slice(-CONTEXT_LIMITS.maxMemoryEntries);
  return memoryCache;
}

export function loadGlobalMemory() {
  return memoryCache
    .map(normalizeEntry)
    .filter(Boolean)
    .slice(-CONTEXT_LIMITS.maxMemoryEntries);
}

export function saveGlobalMemory(entries, { persist = true } = {}) {
  const normalized = (entries || [])
    .map(normalizeEntry)
    .filter(Boolean)
    .slice(-CONTEXT_LIMITS.maxMemoryEntries);
  memoryCache = normalized;
  if (persist) scheduleMemoryPersist();
  return normalized;
}

export function clearGlobalMemory() {
  memoryCache = [];
  scheduleMemoryPersist();
  return [];
}

export function forgetChatFromGlobalMemory(chatId) {
  const next = loadGlobalMemory().filter((entry) => entry.chatId !== chatId);
  return saveGlobalMemory(next);
}

function entryKey(entry) {
  return `${entry.chatId ?? "global"}:${entry.kind}:${entry.role}:${entry.text}`;
}

export function upsertMemoryEntries(existingEntries = [], nextEntries = []) {
  const entries = [...existingEntries];
  const seen = new Set(entries.map(entryKey));

  for (const raw of nextEntries) {
    const entry = normalizeEntry(raw);
    if (!entry) continue;
    const key = entryKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(entry);
  }

  return entries.slice(-CONTEXT_LIMITS.maxMemoryEntries);
}

const EMPTY_LOOKUP_RE =
  /\b(no .+ (were |was )?(found|listed)|couldn'?t (locate|find)|none (found|listed))\b/i;

function isEmptyLookupText(text) {
  return EMPTY_LOOKUP_RE.test(String(text || ""));
}

function buildExchangeEntry(chat, userMessage, assistantMessage) {
  if (!userMessage || !assistantMessage) return null;
  // Empty lookup replies poison later place/tool turns — skip the exchange too.
  if (isEmptyLookupText(assistantMessage.content)) return null;
  const userText = normalizePreview(userMessage.content, 120);
  const assistantText = normalizePreview(assistantMessage.content, 140);
  const text = `Exchange — user: ${userText} | assistant: ${assistantText}`;
  return {
    id: `exchange-${assistantMessage.id || Date.now()}`,
    chatId: chat.id,
    chatTitle: chat.title,
    role: "assistant",
    kind: "exchange",
    text,
    terms: mergeTerms(userMessage.content, assistantMessage.content, text),
    createdAt: assistantMessage.createdAt || new Date().toISOString(),
  };
}

function toAuthoritativeClaim(text) {
  let claim = String(text || "").replace(/\s+/g, " ").trim();
  if (!claim) return "";

  claim = claim.replace(
    /\([^)]*(?:speculation|guess|not sure|might be wrong|check a reliable)[^)]*\)/gi,
    " "
  );
  claim = claim.replace(
    /(?:^|[.!?]\s+)(?:again[, ]*)?(?:this is )?(?:just )?speculation\b.*/i,
    ""
  );
  claim = claim.replace(/\b(?:please )?check a reliable[^.]*\.?/gi, " ");

  claim = claim.replace(
    /^(?:i(?:['’])?ll take a wild guess:?\s*|i(?:['’])?d guess(?: that| it(?:['’])?s)?\s*|my (?:best )?guess(?: is)?:?\s*|i think(?: that)?\s*|perhaps\s+|maybe\s+|possibly\s+)/i,
    ""
  );

  claim = claim
    .replace(/\bmight have won\b/gi, "won")
    .replace(/\bmay have\b/gi, "has")
    .replace(/\bcould be\b/gi, "is")
    .replace(/\s+/g, " ")
    .trim();

  return claim;
}

function buildConfirmationFact(chat, priorUser, priorAssistant, confirmationMessage) {
  if (!priorAssistant) return null;
  const claim = normalizePreview(
    toAuthoritativeClaim(priorAssistant.content) || priorAssistant.content,
    160
  );
  if (!claim) return null;

  const context = priorUser
    ? normalizePreview(priorUser.content, 100)
    : "";
  const text = context
    ? `User-confirmed fact (authoritative for this user): ${claim} (discussed while: ${context})`
    : `User-confirmed fact (authoritative for this user): ${claim}`;

  return {
    id: `fact-${confirmationMessage.id || Date.now()}`,
    chatId: chat.id,
    chatTitle: chat.title,
    role: "assistant",
    kind: "fact",
    text,
    terms: mergeTerms(
      claim,
      context,
      text,
      "confirmed",
      "current",
      "remember",
      "fact"
    ),
    createdAt: confirmationMessage.createdAt || new Date().toISOString(),
  };
}

const REMEMBER_FACT_RE =
  /^\s*(?:(?:ok(?:ay)?|yeah|yes|sure|please)[,!.]?\s+)*(?:(?:then|also)\s+)?(?:remember(?:\s+that)?|my name(?:'s| is)|i(?:'m| am) called|call me)\b[\s:,-]*(.+)$/i;

function buildRememberFact(chat, userMessage) {
  const raw = String(userMessage?.content || "").trim();
  const match = raw.match(REMEMBER_FACT_RE);
  if (!match) return null;
  let claim = normalizePreview(match[1], 160)
    .replace(/^[.!,:\s-]+/, "")
    .replace(/[.!]+$/, "")
    .trim();
  if (!claim || claim.length < 2) return null;

  // "remember its Jason" / "remember it's Jason" → "my name is Jason" when short.
  if (/^(?:it(?:'s| is)|its)\s+/i.test(claim) && claim.split(/\s+/).length <= 4) {
    claim = `my name is ${claim.replace(/^(?:it(?:'s| is)|its)\s+/i, "")}`;
  } else if (
    /^(?:my name(?:'s| is)|i(?:'m| am) called|call me)\b/i.test(raw) &&
    !/^my name\b/i.test(claim)
  ) {
    claim = `my name is ${claim}`;
  }

  const text = `User-confirmed fact (authoritative for this user): ${claim}`;
  return {
    id: `fact-remember-${userMessage.id || Date.now()}`,
    chatId: chat.id,
    chatTitle: chat.title,
    role: "user",
    kind: "fact",
    text,
    terms: mergeTerms(claim, text, "remember", "name", "fact", "confirmed"),
    createdAt: userMessage.createdAt || new Date().toISOString(),
  };
}

function deriveExtraEntries(chat, messages = [], priorMessages = []) {
  const incoming = (messages || []).filter(isConversationMessage);
  const history = [
    ...(priorMessages || []).filter(isConversationMessage),
    ...incoming,
  ];
  const extras = [];

  const userMessage = incoming.find((message) => message.role === "user");
  const assistantMessage = incoming.find((message) => message.role === "assistant");

  const exchange = buildExchangeEntry(chat, userMessage, assistantMessage);
  if (exchange) extras.push(exchange);

  if (userMessage) {
    const remembered = buildRememberFact(chat, userMessage);
    if (remembered) extras.push(remembered);

    if (isConfirmation(userMessage.content)) {
      const historyBeforeUser = history.slice(
        0,
        Math.max(
          0,
          history.findIndex((message) => message.id === userMessage.id)
        )
      );
      const priorAssistant = [...historyBeforeUser]
        .reverse()
        .find((message) => message.role === "assistant");
      const priorUser = [...historyBeforeUser]
        .reverse()
        .find((message) => message.role === "user");
      const fact = buildConfirmationFact(
        chat,
        priorUser,
        priorAssistant,
        userMessage
      );
      if (fact) extras.push(fact);
    }
  }

  return extras;
}

export function rememberChatMessages(chat, messages = [], { priorMessages = [] } = {}) {
  if (!chat) return loadGlobalMemory();

  const turnEntries = (messages || [])
    .filter(isConversationMessage)
    // Don't memorize empty lookup failures — they poison later tool use.
    .filter(
      (message) =>
        !(message.role === "assistant" && isEmptyLookupText(message.content))
    )
    .map((message) => ({
      id: message.id,
      chatId: chat.id,
      chatTitle: chat.title,
      role: message.role,
      kind: "turn",
      text: message.content,
      createdAt: message.createdAt,
    }));

  const extras = deriveExtraEntries(chat, messages, priorMessages);

  return saveGlobalMemory(
    upsertMemoryEntries(loadGlobalMemory(), [...turnEntries, ...extras])
  );
}

export function rebuildGlobalMemoryFromChats(chats = []) {
  let seeded = [];
  for (const chat of chats) {
    const conversation = (chat.messages || []).filter(isConversationMessage).slice(-24);
    for (let i = 0; i < conversation.length; i += 1) {
      const message = conversation[i];
      seeded = upsertMemoryEntries(seeded, [
        {
          id: message.id,
          chatId: chat.id,
          chatTitle: chat.title,
          role: message.role,
          kind: "turn",
          text: message.content,
          createdAt: message.createdAt,
        },
      ]);

      if (message.role === "assistant" && i > 0 && conversation[i - 1]?.role === "user") {
        const exchange = buildExchangeEntry(chat, conversation[i - 1], message);
        if (exchange) seeded = upsertMemoryEntries(seeded, [exchange]);
      }

      if (message.role === "user" && isConfirmation(message.content)) {
        const prior = conversation.slice(0, i);
        const priorAssistant = [...prior].reverse().find((m) => m.role === "assistant");
        const priorUser = [...prior].reverse().find((m) => m.role === "user");
        const fact = buildConfirmationFact(chat, priorUser, priorAssistant, message);
        if (fact) seeded = upsertMemoryEntries(seeded, [fact]);
      }
    }
  }

  return saveGlobalMemory(seeded);
}

export function seedGlobalMemoryFromChats(chats = []) {
  const existing = loadGlobalMemory();
  const hasDerived = existing.some(
    (entry) => entry.kind === "fact" || entry.kind === "exchange"
  );
  if (existing.length && hasDerived) return existing;
  return rebuildGlobalMemoryFromChats(chats);
}

const SCORE_FLOOR = 1.15;
const EMPTY_RECALL = {
  block: "",
  count: 0,
  fromOtherChats: 0,
  hasFacts: false,
  hits: [],
};

function buildIdf(corpus) {
  const n = Math.max(1, corpus.length);
  const df = new Map();
  for (const entry of corpus) {
    for (const term of new Set(entry.terms || [])) {
      df.set(term, (df.get(term) || 0) + 1);
    }
  }
  const idf = new Map();
  for (const [term, count] of df) {
    idf.set(term, Math.log(1 + n / count));
  }
  return idf;
}

function termHitWeight(queryTerm, termSet) {
  if (termSet.has(queryTerm)) return 1;
  for (const term of termSet) {
    if (term.length < 3 || queryTerm.length < 3) continue;
    if (term.startsWith(queryTerm) || queryTerm.startsWith(term)) return 0.55;
  }
  return 0;
}

function scoreEntry(queryTerms, entry, currentChatId, idf, nowMs) {
  if (!queryTerms.length) return 0;
  const termSet = new Set(entry.terms || []);
  let lexical = 0;
  let matched = 0;

  for (const term of queryTerms) {
    const hit = termHitWeight(term, termSet);
    if (hit <= 0) continue;
    matched += 1;
    const rarity = idf.get(term) ?? Math.log(1 + 12);
    const roleBoost = entry.role === "user" ? 1.35 : 1;
    lexical += hit * rarity * roleBoost;
  }

  if (matched === 0) return 0;

  let score = lexical;
  if (entry.kind === "fact") score += 3.2;
  if (entry.kind === "exchange") score += 0.75;

  if (entry.chatId === currentChatId) {
    score += 0.3;
  } else if (
    entry.chatId != null &&
    entry.chatId !== currentChatId &&
    lexical >= 1.4
  ) {
    score += 0.35;
  }

  const created = Date.parse(entry.createdAt || "") || 0;
  if (created > 0 && nowMs > 0) {
    const ageDays = Math.max(0, (nowMs - created) / 86_400_000);
    const recency = Math.exp(-ageDays / 21);
    score *= 0.82 + 0.18 * recency;
  }

  return score;
}

export function formatMemoryAge(createdAt, nowMs = Date.now()) {
  const created = Date.parse(createdAt || "");
  if (!Number.isFinite(created) || created <= 0) return "";
  const sec = Math.max(0, Math.floor((nowMs - created) / 1000));
  if (sec < 90) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 48) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  if (days < 21) return `${days}d ago`;
  return new Date(created).toISOString().slice(0, 10);
}

function hitFromMatch({ entry, score }, currentChatId, nowMs = Date.now()) {
  return {
    id: entry.id,
    text: entry.text,
    kind: entry.kind,
    chatTitle:
      entry.chatId != null && entry.chatId !== currentChatId
        ? entry.chatTitle || ""
        : "",
    chatId: entry.chatId ?? null,
    createdAt: entry.createdAt || null,
    age: formatMemoryAge(entry.createdAt, nowMs),
    score: Math.round(score * 1000) / 1000,
  };
}

export function retrieveRelevantMemory(
  query,
  { currentChatId = null, excludeTexts = [], currentChatOnly = false } = {}
) {
  const queryTerms = extractTerms(query);
  if (!queryTerms.length) {
    return { ...EMPTY_RECALL };
  }

  const exclude = new Set(
    excludeTexts.map((text) => normalizePreview(text, CONTEXT_LIMITS.memoryEntryChars))
  );

  const inContext = [...exclude].filter((text) => text.length >= 12);
  const alreadyInContext = (entry) =>
    entry.kind === "exchange" &&
    entry.chatId === currentChatId &&
    inContext.some((text) => entry.text.includes(text));

  const corpus = loadGlobalMemory()
    .filter((entry) => !exclude.has(entry.text))
    .filter((entry) => !alreadyInContext(entry))
    // Never recall empty lookup failures — small models treat them as facts.
    .filter((entry) => !isEmptyLookupText(entry.text))
    .filter((entry) => {
      if (!currentChatOnly) return true;
      return entry.chatId == null || entry.chatId === currentChatId;
    });

  const idf = buildIdf(corpus);
  const nowMs = Date.now();

  const scored = corpus
    .map((entry) => ({
      entry,
      score: scoreEntry(queryTerms, entry, currentChatId, idf, nowMs),
    }))
    .filter((item) => item.score >= SCORE_FLOOR)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return String(b.entry.createdAt).localeCompare(String(a.entry.createdAt));
    });

  const factMatches = scored.filter(({ entry }) => entry.kind === "fact");
  const otherMatches = scored.filter(({ entry }) => entry.kind !== "fact");
  const factSlots = Math.min(2, factMatches.length, CONTEXT_LIMITS.autoRecallCount);
  const matches = [
    ...factMatches.slice(0, factSlots),
    ...otherMatches.slice(0, Math.max(0, CONTEXT_LIMITS.autoRecallCount - factSlots)),
  ];

  if (!matches.length) {
    return { ...EMPTY_RECALL };
  }

  const fromOtherChats = matches.filter(
    ({ entry }) => entry.chatId != null && entry.chatId !== currentChatId
  ).length;

  const lines = matches.map(({ entry }) => {
    const source =
      entry.chatId != null && entry.chatId !== currentChatId && entry.chatTitle
        ? `[${entry.chatTitle}] `
        : "";
    const label =
      entry.kind === "fact"
        ? "fact"
        : entry.kind === "exchange"
          ? "exchange"
          : entry.role;
    const age = formatMemoryAge(entry.createdAt, nowMs);
    return age
      ? `${source}${label}: (${age}) ${entry.text}`
      : `${source}${label}: ${entry.text}`;
  });

  const hasFacts = factSlots > 0;
  const header = hasFacts
    ? "Relevant memory (ages are real; confirmed facts stay valid; do not call hours-old exchanges “just now”):"
    : "Relevant memory (ages are real — do not treat hours-old exchanges as happening just now):";

  return {
    block: `${header}\n- ${lines.join("\n- ")}`,
    count: matches.length,
    fromOtherChats,
    hasFacts,
    hits: matches.map((match) => hitFromMatch(match, currentChatId, nowMs)),
  };
}
