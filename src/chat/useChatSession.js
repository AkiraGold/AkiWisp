import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchChats,
  fetchMemoryEntries,
  fetchModels,
  importLocalData,
  putChats,
  putMemoryModel,
} from "./api";
import { getCompressionPlan } from "./compress";
import { buildApiMessages } from "./context";
import {
  forgetChatFromGlobalMemory,
  hydrateGlobalMemory,
  rememberChatMessages,
  rebuildGlobalMemoryFromChats,
  seedGlobalMemoryFromChats,
} from "./memory";
import {
  compressConversationContext,
  generateChatTitle,
  getErrorMessage,
  RequestCanceledError,
  streamChatCompletion,
} from "./provider/groq";
import {
  clearLegacyLocalData,
  createChat,
  createMessage,
  normalizeChat,
  readLegacyLocalChats,
  readLegacyLocalMemory,
} from "./storage";
import {
  retrievalPartsFromHits,
  withMessageParts,
} from "./parts";
import {
  formatFenceRepairPrompt,
  MAX_FENCE_RETRIES,
  validateRichFences,
} from "./validateFences";

function chatIdFromPath() {
  const match = window.location.pathname.match(/^\/c\/(\d+)$/);
  return match ? Number(match[1]) : null;
}

function setChatPath(id, { replace = false } = {}) {
  const next = id == null ? "/" : `/c/${id}`;
  if (window.location.pathname === next) return;
  window.history[replace ? "replaceState" : "pushState"]({}, "", next);
}

function toMessageUsage(usage) {
  if (!usage) return null;
  return {
    total: usage.lastRequestTokens,
    prompt: usage.promptTokens,
    completion: usage.completionTokens,
    costUsd: usage.lastRequestCostUsd ?? null,
    costLabel: usage.lastRequestCost?.costLabel || null,
    costCzkLabel: usage.lastRequestCost?.costCzkLabel || null,
  };
}

function emptyMemory() {
  return {
    summary: "",
    omittedCount: 0,
    compressedSummary: "",
    compressedThroughId: null,
    lastCompressedAt: null,
    lastCompressedPendingTokens: 0,
  };
}

export function useChatSession() {
  const [chats, setChats] = useState([]);
  const [models, setModels] = useState([]);
  const [defaultModelId, setDefaultModelId] = useState(null);
  const [memoryModelId, setMemoryModelIdState] = useState(null);
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState(null);
  const [activeChat, setActiveChat] = useState(() => chatIdFromPath());
  const [userInput, setUserInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [contextMeta, setContextMeta] = useState(null);
  const [lastRequest, setLastRequest] = useState(null);
  const [showContextPreview, setShowContextPreview] = useState(false);
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");

  const abortControllerRef = useRef(null);
  const chatsRef = useRef(chats);
  chatsRef.current = chats;
  const defaultModelIdRef = useRef(defaultModelId);
  defaultModelIdRef.current = defaultModelId;
  const modelsRef = useRef(models);
  modelsRef.current = models;
  const memoryModelIdRef = useRef(memoryModelId);
  memoryModelIdRef.current = memoryModelId;
  // Only persist after a successful hydrate — empty boot must never wipe Postgres.
  const canPersistRef = useRef(false);

  const resolveModelId = useCallback(
    (chat) => chat?.modelId || defaultModelIdRef.current || null,
    []
  );

  // Used for background title/summary calls — falls back to the chat's own
  // model if unset or no longer enabled (key removed, model disabled, ...).
  const resolveMemoryModelId = useCallback(
    (chat) => {
      const chosen = memoryModelIdRef.current;
      if (chosen && modelsRef.current.some((model) => model.id === chosen)) {
        return chosen;
      }
      return resolveModelId(chat);
    },
    [resolveModelId]
  );

  const memoryModelAvailable =
    !memoryModelId || models.some((model) => model.id === memoryModelId);

  const setMemoryModel = useCallback(async (modelId) => {
    const next = String(modelId || "").trim() || null;
    const saved = await putMemoryModel(next);
    setMemoryModelIdState(saved);
    return saved;
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const legacyChats = readLegacyLocalChats();
        const legacyMemory = readLegacyLocalMemory();
        if (legacyChats.length || legacyMemory.length) {
          await importLocalData({
            chats: legacyChats,
            entries: legacyMemory,
          });
          clearLegacyLocalData();
        }

        const [
          { models: nextModels, defaultModelId: catalogDefault, memoryModelId: nextMemoryModelId },
          rawChats,
        ] = await Promise.all([fetchModels(), fetchChats()]);
        const fallbackDefault =
          catalogDefault ||
          nextModels.find((model) => model.default)?.id ||
          nextModels[0]?.id ||
          null;

        let nextChats = rawChats
          .map(normalizeChat)
          .filter(Boolean)
          .map((chat) => ({
            ...chat,
            modelId: chat.modelId || fallbackDefault,
          }));
        let entries = await fetchMemoryEntries();

        if (!entries.length && nextChats.length) {
          entries = rebuildGlobalMemoryFromChats(nextChats);
        } else {
          hydrateGlobalMemory(entries);
          seedGlobalMemoryFromChats(nextChats);
        }

        if (cancelled) return;
        setModels(nextModels);
        setDefaultModelId(fallbackDefault);
        setMemoryModelIdState(nextMemoryModelId);
        setChats(nextChats);
        const fromUrl = chatIdFromPath();
        if (fromUrl != null && nextChats.some((chat) => chat.id === fromUrl)) {
          setActiveChat(fromUrl);
        } else if (fromUrl != null) {
          setActiveChat(null);
          setChatPath(null, { replace: true });
        }
        setBootError(null);
        canPersistRef.current = true;
        setReady(true);
      } catch (error) {
        console.error("Failed to boot chat session:", error);
        if (!cancelled) {
          canPersistRef.current = false;
          setBootError(error?.message || "Failed to load chats from API");
          setReady(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready || !canPersistRef.current) return undefined;
    const timer = setTimeout(() => {
      if (!canPersistRef.current) return;
      putChats(chats).catch((error) => {
        console.error("Failed to persist chats:", error);
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [chats, ready]);

  useEffect(() => {
    const fromUrl = chatIdFromPath();
    if (activeChat != null && chats.some((chat) => chat.id === activeChat)) {
      setChatPath(activeChat, {
        replace: fromUrl !== activeChat && fromUrl == null,
      });
      return;
    }
    if (fromUrl != null && !chats.some((chat) => chat.id === fromUrl)) {
      setChatPath(null, { replace: true });
    }
  }, [activeChat, chats]);

  useEffect(() => {
    const onPopState = () => {
      const fromUrl = chatIdFromPath();
      if (fromUrl != null && chats.some((chat) => chat.id === fromUrl)) {
        setActiveChat(fromUrl);
      } else {
        setActiveChat(null);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [chats]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const createNewChat = useCallback(() => {
    if (isSending) return;
    const newChat = createChat(chatsRef.current.length, {
      modelId: defaultModelIdRef.current || null,
    });
    setChats((prev) => [...prev, newChat]);
    setActiveChat(newChat.id);
    setChatPath(newChat.id);
  }, [isSending]);

  const setActiveChatModel = useCallback(
    (modelId) => {
      if (!activeChat || isSending) return;
      const nextId = String(modelId || "").trim();
      if (!nextId) return;
      setChats((prev) =>
        prev.map((chat) =>
          chat.id === activeChat ? { ...chat, modelId: nextId } : chat
        )
      );
    },
    [activeChat, isSending]
  );

  const selectChat = useCallback(
    (id) => {
      if (isSending || renamingId != null) return;
      setActiveChat(id);
      setChatPath(id);
    },
    [isSending, renamingId]
  );

  const startRename = useCallback(
    (chat, e) => {
      e?.stopPropagation();
      if (isSending) return;
      setRenamingId(chat.id);
      setRenameDraft(chat.title);
    },
    [isSending]
  );

  const cancelRename = useCallback(() => {
    setRenamingId(null);
    setRenameDraft("");
  }, []);

  const commitRename = useCallback(() => {
    const nextTitle = renameDraft.trim();
    if (!renamingId) return;
    if (!nextTitle) {
      cancelRename();
      return;
    }
    setChats((prevChats) =>
      prevChats.map((chat) =>
        chat.id === renamingId
          ? { ...chat, title: nextTitle, titleLocked: true }
          : chat
      )
    );
    cancelRename();
  }, [cancelRename, renameDraft, renamingId]);

  const deleteChat = useCallback(
    (id, e) => {
      e?.stopPropagation();
      if (isSending) return;

      const target = chatsRef.current.find((chat) => chat.id === id);
      const label = target?.title || "this chat";
      if (!window.confirm(`Delete “${label}”?`)) return;

      setChats((prevChats) => prevChats.filter((chat) => chat.id !== id));
      forgetChatFromGlobalMemory(id);
      if (activeChat === id) {
        setActiveChat(null);
        setChatPath(null);
      }
      if (renamingId === id) cancelRename();
    },
    [activeChat, cancelRename, isSending, renamingId]
  );

  const clearChatMemory = useCallback(
    (id, e) => {
      e?.stopPropagation();
      if (isSending) return;
      forgetChatFromGlobalMemory(id);
      setChats((prevChats) =>
        prevChats.map((chat) =>
          chat.id === id ? { ...chat, memory: emptyMemory() } : chat
        )
      );
    },
    [isSending]
  );

  const stopGeneration = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const maybeCompress = useCallback(
    async (chatAfterReply, chatId) => {
      const compressionPlan = getCompressionPlan(chatAfterReply);
      if (!compressionPlan.shouldCompress) return;

      const compressed = await compressConversationContext({
        previousSummary: compressionPlan.previousSummary,
        messages: compressionPlan.pending,
        model: resolveMemoryModelId(chatAfterReply),
      });
      if (!compressed.summary) return;

      setChats((prevChats) =>
        prevChats.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                memory: {
                  ...chat.memory,
                  summary: compressed.summary,
                  compressedSummary: compressed.summary,
                  compressedThroughId: compressionPlan.lastPendingId,
                  lastCompressedAt: new Date().toISOString(),
                  lastCompressedPendingTokens: compressionPlan.pendingTokens,
                },
              }
            : chat
        )
      );
      setContextMeta((prev) =>
        prev
          ? {
              ...prev,
              usedCompressedSummary: true,
              compressionRan: true,
              compressionPendingTokens: compressionPlan.pendingTokens,
            }
          : prev
      );
    },
    [resolveMemoryModelId]
  );

  const runAssistantStream = useCallback(
    async ({
      chatId,
      currentChat,
      userMessage,
      nextMessages,
      assistantMessageId,
      request,
      isFirstUserMessage,
      titlePromise,
    }) => {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsSending(true);
      const model = resolveModelId(currentChat);

      let activeAssistantId = assistantMessageId;
      let apiMessages = request.messages;
      let fenceAttempt = 0;
      let finalContent = "";
      let finalUsage = null;
      let finalParts = [];
      let titleResult = null;
      const keptMessages = [...nextMessages];

      try {
        while (true) {
          const streamPromise = streamChatCompletion(apiMessages, {
            signal: controller.signal,
            model,
            onDelta: (_delta, full) => {
              const targetId = activeAssistantId;
              setChats((prevChats) =>
                prevChats.map((chat) =>
                  chat.id === chatId
                    ? {
                        ...chat,
                        messages: chat.messages.map((message) =>
                          message.id === targetId
                            ? { ...message, content: full, streaming: true }
                            : message
                        ),
                      }
                    : chat
                )
              );
            },
            onParts: (nextParts) => {
              const targetId = activeAssistantId;
              const liveParts = withMessageParts(
                nextParts,
                "",
                request.contextMeta?.retrievalHits
              );
              setChats((prevChats) =>
                prevChats.map((chat) =>
                  chat.id === chatId
                    ? {
                        ...chat,
                        messages: chat.messages.map((message) =>
                          message.id === targetId
                            ? {
                                ...message,
                                parts: liveParts,
                                streaming: true,
                              }
                            : message
                        ),
                      }
                    : chat
                )
              );
            },
          });

          const settled =
            fenceAttempt === 0
              ? await Promise.all([streamPromise, titlePromise])
              : [await streamPromise, titleResult];
          const completion = settled[0];
          if (fenceAttempt === 0) titleResult = settled[1];

          const messageUsage = toMessageUsage(completion.usage);
          const messageParts = withMessageParts(
            completion.parts,
            completion.content,
            request.contextMeta?.retrievalHits
          );
          const validation = validateRichFences(completion.content);
          const canRetry =
            !validation.ok && fenceAttempt < MAX_FENCE_RETRIES;

          if (canRetry) {
            const failedId = activeAssistantId;
            const repairAssistant = createMessage("assistant", "", {
              streaming: true,
            });
            setChats((prevChats) =>
              prevChats.map((chat) =>
                chat.id === chatId
                  ? {
                      ...chat,
                      ...(titleResult?.title && !chat.titleLocked
                        ? { title: titleResult.title }
                        : {}),
                      memory: request.memory,
                      messages: [
                        ...chat.messages.map((message) =>
                          message.id === failedId
                            ? {
                                ...message,
                                content: completion.content,
                                parts: messageParts,
                                streaming: false,
                                stopped: false,
                                usage: messageUsage,
                                fenceInvalid: true,
                                excludeFromContext: true,
                                fenceErrors: validation.errors,
                              }
                            : message
                        ),
                        repairAssistant,
                      ],
                    }
                  : chat
              )
            );
            keptMessages.push(
              createMessage("assistant", completion.content, {
                id: failedId,
                usage: messageUsage,
                parts: messageParts,
                fenceInvalid: true,
                excludeFromContext: true,
                fenceErrors: validation.errors,
              })
            );
            apiMessages = [
              ...request.messages,
              { role: "assistant", content: completion.content },
              {
                role: "user",
                content: formatFenceRepairPrompt(validation.errors),
              },
            ];
            activeAssistantId = repairAssistant.id;
            fenceAttempt += 1;
            continue;
          }

          finalContent = completion.content;
          finalUsage = messageUsage;
          finalParts = messageParts;
          setChats((prevChats) =>
            prevChats.map((chat) =>
              chat.id === chatId
                ? {
                    ...chat,
                    ...(titleResult?.title && !chat.titleLocked
                      ? { title: titleResult.title }
                      : {}),
                    memory: request.memory,
                    messages: chat.messages.map((message) =>
                      message.id === activeAssistantId
                        ? {
                            ...message,
                            content: completion.content,
                            parts: messageParts,
                            streaming: false,
                            stopped: false,
                            usage: messageUsage,
                            fenceInvalid: validation.ok
                              ? false
                              : true,
                            excludeFromContext: validation.ok
                              ? false
                              : true,
                            fenceErrors: validation.ok
                              ? undefined
                              : validation.errors,
                          }
                        : message
                    ),
                  }
                : chat
            )
          );
          break;
        }

        const title = titleResult?.title ?? null;
        const resolvedTitle =
          title && !currentChat.titleLocked
            ? title
            : isFirstUserMessage
              ? "New chat"
              : currentChat.title;

        const finalMessage = createMessage("assistant", finalContent, {
          id: activeAssistantId,
          usage: finalUsage,
          parts: finalParts,
        });
        const validation = validateRichFences(finalContent);
        if (!validation.ok) {
          finalMessage.fenceInvalid = true;
          finalMessage.excludeFromContext = true;
          finalMessage.fenceErrors = validation.errors;
        }

        if (!finalMessage.fenceInvalid) {
          rememberChatMessages(
            { id: chatId, title: resolvedTitle },
            [userMessage, finalMessage],
            { priorMessages: nextMessages }
          );
        }

        const chatAfterReply = {
          ...currentChat,
          ...(title && !currentChat.titleLocked ? { title } : {}),
          memory: request.memory,
          messages: [...keptMessages, finalMessage],
        };
        await maybeCompress(chatAfterReply, chatId);
      } catch (err) {
        if (err instanceof RequestCanceledError || err?.canceled) {
          setChats((prevChats) =>
            prevChats.map((chat) =>
              chat.id === chatId
                ? {
                    ...chat,
                    messages: chat.messages.map((message) => {
                      if (message.id !== activeAssistantId) return message;
                      if (!message.content?.trim()) {
                        return {
                          ...message,
                          role: "assistant",
                          content: "Generation stopped.",
                          streaming: false,
                          stopped: true,
                        };
                      }
                      return {
                        ...message,
                        streaming: false,
                        stopped: true,
                      };
                    }),
                  }
                : chat
            )
          );
          return;
        }

        console.error("Error streaming chat completion:", err);
        const message = getErrorMessage(err);
        setChats((prevChats) =>
          prevChats.map((chat) =>
            chat.id === chatId
              ? {
                  ...chat,
                  messages: chat.messages.map((msg) =>
                    msg.id === activeAssistantId
                      ? createMessage("error", message, {
                          id: activeAssistantId,
                        })
                      : msg
                  ),
                }
              : chat
          )
        );

        if (isFirstUserMessage && titlePromise) {
          const settledTitle = titleResult || (await titlePromise);
          if (settledTitle?.title) {
            setChats((prevChats) =>
              prevChats.map((chat) =>
                chat.id === chatId && !chat.titleLocked
                  ? { ...chat, title: settledTitle.title }
                  : chat
              )
            );
          }
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsSending(false);
      }
    },
    [maybeCompress, resolveModelId]
  );

  const sendMessage = useCallback(
    async (rawInput) => {
      const trimmed = String(rawInput || "").trim();
      if (!activeChat || !trimmed || isSending) return;

      const currentChat = chatsRef.current.find((chat) => chat.id === activeChat);
      if (!currentChat) return;

      const model = resolveModelId(currentChat);
      if (!model) return;

      const userMessage = createMessage("user", trimmed);
      const nextMessages = [...currentChat.messages, userMessage];
      const isFirstUserMessage =
        currentChat.messages.filter((m) => m.role !== "system").length === 0;
      const chatId = activeChat;
      const request = buildApiMessages(currentChat, userMessage);
      const assistantMessage = createMessage("assistant", "", {
        streaming: true,
        parts: retrievalPartsFromHits(request.contextMeta?.retrievalHits),
      });

      setContextMeta(request.contextMeta || null);
      setLastRequest({
        chatId,
        messages: request.messages,
        contextMeta: request.contextMeta || null,
      });
      setUserInput("");
      setIsSending(true);

      setChats((prevChats) =>
        prevChats.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                title: isFirstUserMessage ? "New chat" : chat.title,
                memory: request.memory,
                messages: [...nextMessages, assistantMessage],
              }
            : chat
        )
      );

      const titlePromise = isFirstUserMessage
        ? generateChatTitle(trimmed, { model: resolveMemoryModelId(currentChat) })
        : Promise.resolve(null);

      await runAssistantStream({
        chatId,
        currentChat,
        userMessage,
        nextMessages,
        assistantMessageId: assistantMessage.id,
        request,
        isFirstUserMessage,
        titlePromise,
      });
    },
    [activeChat, isSending, resolveModelId, resolveMemoryModelId, runAssistantStream]
  );

  const regenerateLastReply = useCallback(async () => {
    if (!activeChat || isSending) return;

    const currentChat = chatsRef.current.find((chat) => chat.id === activeChat);
    if (!currentChat) return;
    if (!resolveModelId(currentChat)) return;

    const conversation = currentChat.messages.filter(
      (message) => message.role !== "system"
    );
    const last = conversation[conversation.length - 1];
    if (!last || last.role !== "assistant" || last.streaming) return;

    const lastUser = [...conversation]
      .reverse()
      .find((message) => message.role === "user");
    if (!lastUser) return;

    const messagesWithoutLastAssistant = currentChat.messages.slice(0, -1);
    const baseChat = {
      ...currentChat,
      messages: messagesWithoutLastAssistant,
    };
    const request = buildApiMessages(baseChat, lastUser);
    const assistantMessage = createMessage("assistant", "", {
      streaming: true,
      parts: retrievalPartsFromHits(request.contextMeta?.retrievalHits),
    });
    const chatId = activeChat;

    setContextMeta(request.contextMeta || null);
    setLastRequest({
      chatId,
      messages: request.messages,
      contextMeta: request.contextMeta || null,
    });
    setIsSending(true);

    setChats((prevChats) =>
      prevChats.map((chat) =>
        chat.id === chatId
          ? {
              ...chat,
              memory: request.memory,
              messages: [...messagesWithoutLastAssistant, assistantMessage],
            }
          : chat
      )
    );

    await runAssistantStream({
      chatId,
      currentChat: baseChat,
      userMessage: lastUser,
      nextMessages: messagesWithoutLastAssistant,
      assistantMessageId: assistantMessage.id,
      request,
      isFirstUserMessage: false,
      titlePromise: Promise.resolve(null),
    });
  }, [activeChat, isSending, runAssistantStream]);

  const activeChatRecord =
    chats.find((chat) => chat.id === activeChat) || null;
  const activeModelId = resolveModelId(activeChatRecord);
  const activeMessages =
    activeChatRecord?.messages.filter((msg) => msg.role !== "system") ?? [];
  const canRegenerate =
    !isSending &&
    activeMessages.length > 0 &&
    activeMessages[activeMessages.length - 1]?.role === "assistant" &&
    !activeMessages[activeMessages.length - 1]?.streaming;

  const refreshModels = useCallback(async () => {
    const {
      models: nextModels,
      defaultModelId: catalogDefault,
      memoryModelId: nextMemoryModelId,
    } = await fetchModels();
    const fallbackDefault =
      catalogDefault ||
      nextModels.find((model) => model.default)?.id ||
      nextModels[0]?.id ||
      null;
    setModels(nextModels);
    setDefaultModelId(fallbackDefault);
    setMemoryModelIdState(nextMemoryModelId);
    return nextModels;
  }, []);

  return {
    chats,
    models,
    defaultModelId,
    memoryModelId,
    memoryModelAvailable,
    setMemoryModel,
    ready,
    bootError,
    activeChat,
    activeChatRecord,
    activeModelId,
    activeMessages,
    userInput,
    setUserInput,
    isSending,
    contextMeta,
    lastRequest,
    showContextPreview,
    setShowContextPreview,
    renamingId,
    renameDraft,
    setRenameDraft,
    createNewChat,
    setActiveChatModel,
    selectChat,
    startRename,
    cancelRename,
    commitRename,
    deleteChat,
    clearChatMemory,
    sendMessage,
    stopGeneration,
    regenerateLastReply,
    canRegenerate,
    refreshModels,
  };
}
