import { asc, eq } from "drizzle-orm";
import { db } from "./db.js";
import { getDefaultGroqModelId } from "./models/groqCatalog.js";
import { chats, memoryEntries, messages } from "./schema.js";
import { LOCAL_USER_ID } from "./user.js";

function chatRowToClient(chat, chatMessages) {
  return {
    id: Number(chat.id),
    title: chat.title,
    titleLocked: chat.titleLocked,
    modelId: chat.modelId || getDefaultGroqModelId(),
    memory: {
      summary: chat.summary || "",
      omittedCount: chat.omittedCount || 0,
      compressedSummary: chat.compressedSummary || "",
      compressedThroughId: chat.compressedThroughId || null,
      lastCompressedAt: chat.lastCompressedAt
        ? new Date(chat.lastCompressedAt).toISOString()
        : null,
      lastCompressedPendingTokens: chat.lastCompressedPendingTokens || 0,
    },
    messages: chatMessages.map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      createdAt: new Date(message.createdAt).toISOString(),
      usage: message.usage || null,
      parts: Array.isArray(message.parts) ? message.parts : [],
      stopped: Boolean(message.stopped),
    })),
  };
}

export async function listChatsForLocalUser() {
  const chatRows = await db
    .select()
    .from(chats)
    .where(eq(chats.userId, LOCAL_USER_ID))
    .orderBy(asc(chats.createdAt));

  const result = [];
  for (const chat of chatRows) {
    const chatMessages = await db
      .select()
      .from(messages)
      .where(eq(messages.chatId, chat.id))
      .orderBy(asc(messages.position), asc(messages.createdAt));
    result.push(chatRowToClient(chat, chatMessages));
  }
  return result;
}

export async function replaceAllChats(nextChats = []) {
  await db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: chats.id })
      .from(chats)
      .where(eq(chats.userId, LOCAL_USER_ID));

    for (const row of existing) {
      await tx.delete(messages).where(eq(messages.chatId, row.id));
      await tx.delete(chats).where(eq(chats.id, row.id));
    }

    for (const chat of nextChats) {
      const id = Number(chat.id);
      if (!Number.isFinite(id)) continue;
      const memory = chat.memory || {};
      await tx.insert(chats).values({
        id,
        userId: LOCAL_USER_ID,
        title: chat.title || "New chat",
        titleLocked: Boolean(chat.titleLocked),
        modelId: chat.modelId || null,
        summary: memory.summary || "",
        omittedCount: Number(memory.omittedCount) || 0,
        compressedSummary: memory.compressedSummary || "",
        compressedThroughId: memory.compressedThroughId || null,
        lastCompressedAt: memory.lastCompressedAt
          ? new Date(memory.lastCompressedAt)
          : null,
        lastCompressedPendingTokens:
          Number(memory.lastCompressedPendingTokens) || 0,
        updatedAt: new Date(),
      });

      const list = Array.isArray(chat.messages) ? chat.messages : [];
      for (let i = 0; i < list.length; i += 1) {
        const message = list[i];
        if (!message?.id || !message?.role || typeof message.content !== "string") {
          continue;
        }
        await tx.insert(messages).values({
          id: String(message.id),
          chatId: id,
          role: message.role,
          content: message.content,
          createdAt: message.createdAt
            ? new Date(message.createdAt)
            : new Date(),
          usage: message.usage || null,
          parts: Array.isArray(message.parts) ? message.parts : [],
          stopped: Boolean(message.stopped),
          position: i,
        });
      }
    }
  });

  return listChatsForLocalUser();
}

export async function deleteChat(chatId) {
  const id = Number(chatId);
  await db.delete(messages).where(eq(messages.chatId, id));
  await db.delete(chats).where(eq(chats.id, id));
  await db
    .delete(memoryEntries)
    .where(eq(memoryEntries.chatId, id));
}

export async function listMemoryEntries() {
  const rows = await db
    .select()
    .from(memoryEntries)
    .where(eq(memoryEntries.userId, LOCAL_USER_ID))
    .orderBy(asc(memoryEntries.createdAt));

  return rows.map((row) => ({
    id: row.id,
    chatId: row.chatId == null ? null : Number(row.chatId),
    chatTitle: row.chatTitle || "",
    role: row.role,
    kind: row.kind,
    text: row.text,
    terms: Array.isArray(row.terms) ? row.terms : [],
    createdAt: new Date(row.createdAt).toISOString(),
  }));
}

export async function replaceMemoryEntries(entries = []) {
  await db.transaction(async (tx) => {
    await tx
      .delete(memoryEntries)
      .where(eq(memoryEntries.userId, LOCAL_USER_ID));

    for (const entry of entries) {
      if (!entry?.id || typeof entry.text !== "string") continue;
      await tx.insert(memoryEntries).values({
        id: String(entry.id),
        userId: LOCAL_USER_ID,
        chatId:
          entry.chatId == null || entry.chatId === ""
            ? null
            : Number(entry.chatId),
        chatTitle: entry.chatTitle || "",
        role: entry.role === "assistant" ? "assistant" : "user",
        kind:
          entry.kind === "fact" || entry.kind === "exchange"
            ? entry.kind
            : "turn",
        text: entry.text,
        terms: Array.isArray(entry.terms) ? entry.terms : [],
        createdAt: entry.createdAt ? new Date(entry.createdAt) : new Date(),
      });
    }
  });

  return listMemoryEntries();
}

export async function countChats() {
  const rows = await db
    .select({ id: chats.id })
    .from(chats)
    .where(eq(chats.userId, LOCAL_USER_ID));
  return rows.length;
}
