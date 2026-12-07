import React, { useEffect, useRef, useState } from "react";
import { useChatSession } from "./chat/useChatSession";
import {
  loadSidebarWidth,
  saveSidebarWidth,
} from "./chat/storage";
import { SIDEBAR_WIDTH } from "./chat/constants";
import { fenceArtifactsForMessage } from "./chat/parts";
import MarkdownMessage from "./MarkdownMessage";
import { ChatUiActionsProvider } from "./markdown/chatUiActions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

function PartsStrip({ parts, fences, activeFenceId, onOpenFence }) {
  const tools = (parts || []).filter((part) => part?.type === "tool");
  const memories = (parts || []).filter((part) => part?.type === "retrieval");
  if (!tools.length && !fences?.length && !memories.length) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
      {memories.map((part) => (
        <span
          key={part.id}
          className="rounded border border-border/50 bg-muted/30 px-1.5 py-0.5"
          title={part.text}
        >
          memory
          {part.kind === "fact" ? " · fact" : ""}
          {part.chatTitle ? ` · ${part.chatTitle}` : ""}
        </span>
      ))}
      {tools.map((part) => (
        <span
          key={part.id || part.name}
          className={`rounded border px-1.5 py-0.5 tabular-nums ${
            part.ok === false
              ? "border-destructive/40 text-destructive"
              : "border-border/70 bg-muted/40"
          }`}
          title={part.resultPreview || undefined}
        >
          {part.name}
          {part.ok === false ? " · fail" : ""}
        </span>
      ))}
      {(fences || []).map((part) => (
        <button
          key={part.id}
          type="button"
          onClick={() => onOpenFence?.(part)}
          className={`rounded border px-1.5 py-0.5 tabular-nums ${
            activeFenceId === part.id
              ? "border-foreground/40 bg-foreground/5 text-foreground"
              : "border-border/70 bg-muted/40 hover:bg-muted"
          }`}
          title={part.title !== part.lang ? part.title : undefined}
        >
          {part.lang}
        </button>
      ))}
    </div>
  );
}

function ArtifactPanel({ artifact, onClose }) {
  if (!artifact) return null;
  const fenced = `\`\`\`${artifact.lang}\n${artifact.body}\n\`\`\``;
  return (
    <aside
      className="flex w-[min(22rem,42vw)] shrink-0 flex-col border-l bg-background"
      aria-label="Artifact"
    >
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{artifact.title}</div>
          <div className="text-[11px] text-muted-foreground">{artifact.lang}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            className="rounded border px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted"
            onClick={() => navigator.clipboard?.writeText(artifact.body)}
          >
            Copy
          </button>
          <button
            type="button"
            className="rounded border px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted"
            onClick={onClose}
            aria-label="Close artifact"
          >
            ×
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3 text-sm">
        <MarkdownMessage content={fenced} />
      </div>
    </aside>
  );
}

const ChatApp = ({ onUsageChange, onModelChange }) => {
  const {
    chats,
    models,
    ready,
    bootError,
    activeChat,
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
  } = useChatSession({ onUsageChange });

  useEffect(() => {
    if (!activeModelId) return;
    onModelChange?.(activeModelId);
  }, [activeModelId, onModelChange]);

  const [sidebarWidth, setSidebarWidth] = useState(() => loadSidebarWidth());
  const [isResizing, setIsResizing] = useState(false);
  const [artifact, setArtifact] = useState(null);
  const messagesEndRef = useRef(null);
  const renameInputRef = useRef(null);

  useEffect(() => {
    setArtifact(null);
  }, [activeChat]);

  useEffect(() => {
    saveSidebarWidth(sidebarWidth);
  }, [sidebarWidth]);

  useEffect(() => {
    if (!isResizing) return;

    const onMove = (e) => {
      const next = Math.min(
        SIDEBAR_WIDTH.max,
        Math.max(SIDEBAR_WIDTH.min, e.clientX)
      );
      setSidebarWidth(next);
    };
    const onUp = () => setIsResizing(false);

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);

    return () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [isResizing]);

  useEffect(() => {
    if (renamingId != null) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [renamingId]);

  const lastMessage = activeMessages[activeMessages.length - 1];
  const scrollSig = [
    activeChat,
    isSending,
    activeMessages.length,
    lastMessage?.id,
    lastMessage?.streaming ? 1 : 0,
    lastMessage?.content?.length ?? 0,
  ].join(":");

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [scrollSig]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isSending) {
      stopGeneration();
      return;
    }
    sendMessage(userInput);
  };

  return (
    <div className={`flex h-[calc(100vh-3.5rem)] ${isResizing ? "select-none" : ""}`}>
      <aside
        className="shrink-0 bg-sidebar text-sidebar-foreground p-4 overflow-auto"
        style={{ width: sidebarWidth }}
      >
        <h2 className="text-lg font-semibold mb-2">Chats</h2>
        {!ready ? (
          <p className="text-xs text-muted-foreground mb-2">Loading chats…</p>
        ) : null}
        {bootError ? (
          <p className="text-xs text-destructive mb-2">{bootError}</p>
        ) : null}
        <Button
          className="w-full my-2"
          onClick={createNewChat}
          disabled={isSending || !ready || Boolean(bootError)}
        >
          New Chat
        </Button>
        <ul className="space-y-1">
          {chats.map((chat) => (
            <li
              key={chat.id}
              className={`group flex items-center gap-1 rounded-md text-sm ${
                isSending ? "opacity-60" : ""
              } ${
                activeChat === chat.id
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "hover:bg-sidebar-accent/60"
              }`}
            >
              {renamingId === chat.id ? (
                <input
                  ref={renameInputRef}
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitRename();
                    }
                    if (e.key === "Escape") {
                      e.preventDefault();
                      cancelRename();
                    }
                  }}
                  className="m-1 w-full min-w-0 rounded border border-sidebar-border bg-background px-2 py-1 text-sm text-foreground"
                  aria-label="Rename chat"
                />
              ) : (
                <>
                  <button
                    type="button"
                    className={`min-w-0 flex-1 truncate px-2 py-2 text-left ${
                      isSending ? "cursor-not-allowed" : "cursor-pointer"
                    }`}
                    onClick={() => selectChat(chat.id)}
                    onDoubleClick={(e) => startRename(chat, e)}
                    disabled={isSending}
                  >
                    {chat.title}
                  </button>
                  <button
                    type="button"
                    className="shrink-0 rounded px-1.5 py-1 text-xs opacity-0 group-hover:opacity-100 hover:bg-black/10"
                    onClick={(e) => startRename(chat, e)}
                    disabled={isSending}
                    aria-label={`Rename ${chat.title}`}
                    title="Rename"
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    className="mr-1 shrink-0 rounded px-1.5 py-1 text-xs opacity-0 group-hover:opacity-100 hover:bg-black/10"
                    onClick={(e) => clearChatMemory(chat.id, e)}
                    disabled={isSending}
                    aria-label={`Forget memory for ${chat.title}`}
                    title="Forget Memory"
                  >
                    ⌫
                  </button>
                  <button
                    type="button"
                    className="mr-1 shrink-0 rounded px-1.5 py-1 text-xs opacity-0 group-hover:opacity-100 hover:bg-black/10"
                    onClick={(e) => deleteChat(chat.id, e)}
                    disabled={isSending}
                    aria-label={`Delete ${chat.title}`}
                    title="Delete"
                  >
                    ×
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </aside>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        aria-valuemin={SIDEBAR_WIDTH.min}
        aria-valuemax={SIDEBAR_WIDTH.max}
        aria-valuenow={sidebarWidth}
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          setIsResizing(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            setSidebarWidth((w) =>
              Math.max(SIDEBAR_WIDTH.min, w - SIDEBAR_WIDTH.step)
            );
          }
          if (e.key === "ArrowRight") {
            e.preventDefault();
            setSidebarWidth((w) =>
              Math.min(SIDEBAR_WIDTH.max, w + SIDEBAR_WIDTH.step)
            );
          }
        }}
        className={`w-1 shrink-0 cursor-col-resize bg-border hover:bg-ring/60 active:bg-ring ${
          isResizing ? "bg-ring" : ""
        }`}
      />

      <div className="flex min-w-0 flex-1">
      <main className="flex-1 flex flex-col p-4 min-w-0">
        <Card className="flex-grow overflow-auto bg-muted/40">
          <CardContent className="pt-6 space-y-3">
            <ChatUiActionsProvider
              sendMessage={sendMessage}
              isSending={isSending}
            >
              {!activeChat && (
                <p className="text-muted-foreground">
                  Select or create a chat to begin.
                </p>
              )}

              {activeChat &&
                activeMessages.map((msg, index) => {
                  if (msg.role === "error") {
                    return (
                      <div
                        key={msg.id || index}
                        className="rounded-lg border border-destructive/40 bg-destructive/10 text-destructive px-3 py-2 text-sm mr-8"
                        role="alert"
                      >
                        <div className="text-xs font-medium mb-1">Error</div>
                        {msg.content}
                      </div>
                    );
                  }

                  const isLastAssistant =
                    msg.role === "assistant" &&
                    index === activeMessages.length - 1;
                  const fences =
                    msg.role === "assistant" && !msg.streaming
                      ? fenceArtifactsForMessage(msg)
                      : [];

                  return (
                    <div
                      key={msg.id || index}
                      className={`group/msg relative rounded-lg px-3 py-2 text-sm text-left overflow-x-auto ${
                        msg.role === "user"
                          ? "bg-primary text-primary-foreground ml-8"
                          : msg.fenceInvalid
                            ? "bg-muted/40 border border-dashed border-muted-foreground/40 mr-8 opacity-70"
                            : "bg-background border mr-8"
                      }`}
                      title={
                        msg.fenceInvalid
                          ? `Invalid fence (dev, excluded from context)${
                              msg.fenceErrors?.length
                                ? `: ${msg.fenceErrors
                                    .map((e) => `${e.lang}: ${e.message}`)
                                    .join("; ")}`
                                : ""
                            }`
                          : msg.usage
                            ? [
                                `${msg.usage.total} tokens (prompt ${msg.usage.prompt}, completion ${msg.usage.completion})`,
                                msg.usage.costLabel
                                  ? `est. ${msg.usage.costLabel} (${msg.usage.costCzkLabel})`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")
                            : undefined
                      }
                    >
                      <div className="text-xs font-medium opacity-70 mb-1 capitalize flex items-center justify-between gap-2">
                        <span>
                          {msg.role}
                          {msg.streaming ? " · streaming" : ""}
                          {msg.stopped ? " · stopped" : ""}
                          {msg.fenceInvalid ? " · invalid fence · dev" : ""}
                        </span>
                        <div className="flex items-center gap-2">
                          {msg.usage && (
                            <span className="font-normal opacity-0 group-hover/msg:opacity-70 transition-opacity tabular-nums">
                              {msg.usage.costLabel
                                ? `${msg.usage.costLabel} · ${msg.usage.total} tok`
                                : `${msg.usage.total} tok`}
                            </span>
                          )}
                          {isLastAssistant && canRegenerate && (
                            <button
                              type="button"
                              className="font-normal opacity-0 group-hover/msg:opacity-70 hover:opacity-100 transition-opacity"
                              onClick={regenerateLastReply}
                            >
                              Regenerate
                            </button>
                          )}
                        </div>
                      </div>
                      {msg.role === "assistant" ? (
                        <PartsStrip
                          parts={msg.parts}
                          fences={fences}
                          activeFenceId={
                            artifact?.messageId === msg.id
                              ? artifact.part.id
                              : null
                          }
                          onOpenFence={(part) =>
                            setArtifact({ messageId: msg.id, part })
                          }
                        />
                      ) : null}
                      {msg.streaming && !msg.content ? (
                        <span className="inline-flex items-center gap-1 text-muted-foreground">
                          Thinking
                          <span className="typing-dots">
                            <span>.</span>
                            <span>.</span>
                            <span>.</span>
                          </span>
                        </span>
                      ) : (
                        <MarkdownMessage
                          content={msg.content}
                          streaming={Boolean(msg.streaming)}
                          className={
                            msg.role === "user"
                              ? "markdown-body--on-primary"
                              : ""
                          }
                        />
                      )}
                    </div>
                  );
                })}

              <div ref={messagesEndRef} />
            </ChatUiActionsProvider>
          </CardContent>
        </Card>

        {activeChat && (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <button
                type="button"
                className="rounded border px-2 py-1 hover:bg-muted disabled:opacity-50"
                onClick={() => setShowContextPreview((v) => !v)}
                disabled={!lastRequest || lastRequest.chatId !== activeChat}
              >
                {showContextPreview ? "Hide context" : "Show context"}
              </button>
              {models.length > 0 ? (
                <select
                  value={activeModelId || ""}
                  onChange={(e) => setActiveChatModel(e.target.value)}
                  disabled={isSending}
                  className="rounded border bg-background px-2 py-1 text-xs text-foreground disabled:opacity-50"
                  aria-label="Chat model"
                >
                  {models.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.label}
                    </option>
                  ))}
                </select>
              ) : null}
              {canRegenerate && (
                <button
                  type="button"
                  className="rounded border px-2 py-1 hover:bg-muted"
                  onClick={regenerateLastReply}
                >
                  Regenerate
                </button>
              )}
            </div>
            {(contextMeta?.retrievedCount > 0 ||
              contextMeta?.usedCompressedSummary ||
              contextMeta?.compressionRan) && (
              <div className="mt-2 text-xs text-muted-foreground">
                {contextMeta?.retrievedCount > 0 && (
                  <>
                    Used {contextMeta.retrievedCount}{" "}
                    {contextMeta.retrievedCount === 1 ? "memory" : "memories"}
                    {contextMeta.fromOtherChats > 0
                      ? ` (${contextMeta.fromOtherChats} from other chats)`
                      : ""}
                    .{" "}
                  </>
                )}
                {contextMeta?.compressionRan
                  ? "Compressed older context for this chat."
                  : contextMeta?.usedCompressedSummary
                    ? "Using compressed chat memory."
                    : null}
              </div>
            )}
            {showContextPreview &&
              lastRequest &&
              lastRequest.chatId === activeChat && (
                <div className="mt-2 max-h-48 overflow-auto rounded-md border bg-muted/40 p-2 text-xs">
                  <div className="mb-2 flex flex-wrap gap-3 text-muted-foreground">
                    <span>
                      ~{lastRequest.contextMeta?.estimatedPromptTokens ?? "—"}
                      {lastRequest.contextMeta?.packBudgetTokens
                        ? `/${lastRequest.contextMeta.packBudgetTokens}`
                        : ""}{" "}
                      prompt tok
                    </span>
                    <span>
                      {lastRequest.contextMeta?.messageCount ??
                        lastRequest.messages.length}{" "}
                      msgs
                    </span>
                    <span>
                      omitted {lastRequest.contextMeta?.omittedCount ?? 0}
                    </span>
                    <span>
                      summary{" "}
                      {lastRequest.contextMeta?.usedSummary ? "yes" : "no"}
                    </span>
                    <span>
                      compressed{" "}
                      {lastRequest.contextMeta?.usedCompressedSummary ||
                      contextMeta?.compressionRan
                        ? "yes"
                        : "no"}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {lastRequest.messages.map((message, index) => (
                      <div
                        key={`${message.role}-${index}`}
                        className="rounded border bg-background p-2"
                      >
                        <div className="mb-1 font-medium capitalize text-muted-foreground">
                          {message.role}
                        </div>
                        <pre className="whitespace-pre-wrap break-words font-sans text-[11px] leading-snug">
                          {message.content}
                        </pre>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            <form onSubmit={handleSubmit} className="flex gap-2 mt-2">
              <Input
                type="text"
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                placeholder={
                  isSending ? "Streaming… (Stop to cancel)" : "Type your message..."
                }
                className="flex-grow"
                disabled={isSending}
                autoFocus
              />
              {isSending ? (
                <Button type="button" variant="secondary" onClick={stopGeneration}>
                  Stop
                </Button>
              ) : (
                <Button type="submit" disabled={!userInput.trim()}>
                  Send
                </Button>
              )}
            </form>
          </>
        )}
      </main>
      <ArtifactPanel
        artifact={artifact?.part || null}
        onClose={() => setArtifact(null)}
      />
      </div>
    </div>
  );
};

export default ChatApp;
