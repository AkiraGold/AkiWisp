import {
  CHAT_STORAGE_KEY,
  DEFAULT_SYSTEM_PROMPT,
  GLOBAL_MEMORY_KEY,
  SIDEBAR_WIDTH_STORAGE_KEY,
  SIDEBAR_WIDTH,
} from "./constants";
import { normalizeParts } from "./parts";

function safeJsonParse(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function createMessage(role, content, extra = {}) {
  return {
    id: extra.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    role,
    content,
    createdAt: extra.createdAt || new Date().toISOString(),
    ...extra,
  };
}

function normalizeMessage(message) {
  if (!message || typeof message.content !== "string" || typeof message.role !== "string") {
    return null;
  }

  return createMessage(message.role, message.content, {
    ...message,
    usage: message.usage ?? null,
    parts: normalizeParts(message.parts),
  });
}

function ensureSystemMessage(messages) {
  const normalized = messages.map(normalizeMessage).filter(Boolean);
  const withoutSystem = normalized.filter((message) => message.role !== "system");
  const existing = normalized.find((message) => message.role === "system");
  const system = existing
    ? { ...existing, content: DEFAULT_SYSTEM_PROMPT }
    : createMessage("system", DEFAULT_SYSTEM_PROMPT);
  return [system, ...withoutSystem];
}

function normalizeMemory(memory = {}) {
  return {
    summary: typeof memory.summary === "string" ? memory.summary : "",
    omittedCount: Number(memory.omittedCount) || 0,
    compressedSummary:
      typeof memory.compressedSummary === "string" ? memory.compressedSummary : "",
    compressedThroughId: memory.compressedThroughId || null,
    lastCompressedAt:
      typeof memory.lastCompressedAt === "string" ? memory.lastCompressedAt : null,
    lastCompressedPendingTokens: Number(memory.lastCompressedPendingTokens) || 0,
  };
}

export function normalizeChat(chat, index = 0) {
  if (!chat || typeof chat !== "object") return null;
  const messages = ensureSystemMessage(Array.isArray(chat.messages) ? chat.messages : []);

  return {
    id: Number(chat.id) || Date.now() + index,
    title: typeof chat.title === "string" && chat.title.trim() ? chat.title : `Chat ${index + 1}`,
    titleLocked: Boolean(chat.titleLocked),
    modelId:
      typeof chat.modelId === "string" && chat.modelId.trim()
        ? chat.modelId.trim()
        : null,
    memory: normalizeMemory(chat.memory),
    messages,
  };
}

export function readLegacyLocalChats() {
  const stored = safeJsonParse(localStorage.getItem(CHAT_STORAGE_KEY) || "[]", []);
  if (!Array.isArray(stored)) return [];
  return stored.map(normalizeChat).filter(Boolean);
}

export function readLegacyLocalMemory() {
  const stored = safeJsonParse(localStorage.getItem(GLOBAL_MEMORY_KEY) || "[]", []);
  return Array.isArray(stored) ? stored : [];
}

export function clearLegacyLocalData() {
  localStorage.removeItem(CHAT_STORAGE_KEY);
  localStorage.removeItem(GLOBAL_MEMORY_KEY);
}

export function loadSidebarWidth() {
  const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY));
  if (!Number.isFinite(saved)) return SIDEBAR_WIDTH.default;
  return Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, saved));
}

export function saveSidebarWidth(width) {
  localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(width));
}

export function createChat(index = 0, { modelId = null } = {}) {
  return {
    id: Date.now(),
    title: `Chat ${index + 1}`,
    titleLocked: false,
    modelId: modelId || null,
    memory: normalizeMemory(),
    messages: [createMessage("system", DEFAULT_SYSTEM_PROMPT)],
  };
}
