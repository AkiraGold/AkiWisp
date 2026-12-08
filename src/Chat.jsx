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
import { Input } from "@/components/ui/input";
import { useDevChrome } from "./devChrome";
import KeysSettings from "./KeysSettings";

const STARTERS = [
  {
    title: "Nearby cafes",
    hint: "Places near Brno main station",
    prompt: "List 2 cafes near Brno main station",
  },
  {
    title: "Pick up the thread",
    hint: "What we talked about lately",
    prompt: "What did we talk about recently?",
  },
  {
    title: "Right now",
    hint: "Date and local time",
    prompt: "What's the date and time right now?",
  },
];

function PartsStrip({ parts, fences, activeFenceId, onOpenFence }) {
  const tools = (parts || []).filter((part) => part?.type === "tool");
  const memories = (parts || []).filter((part) => part?.type === "retrieval");
  if (!tools.length && !fences?.length && !memories.length) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
      {memories.map((part) => (
        <span
          key={part.id}
          className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5"
          title={part.text}
        >
          memory
          {part.kind === "fact" ? " · fact" : ""}
          {part.age ? ` · ${part.age}` : ""}
          {part.chatTitle ? ` · ${part.chatTitle}` : ""}
        </span>
      ))}
      {tools.map((part) => (
        <span
          key={part.id || part.name}
          className={`rounded-md border px-1.5 py-0.5 tabular-nums ${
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
          className={`rounded-md border px-1.5 py-0.5 tabular-nums transition-colors ${
            activeFenceId === part.id
              ? "border-mark/50 bg-mark/10 text-foreground"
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
      className="flex shrink-0 flex-col border-l border-border/80 bg-card max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-20 max-md:w-[min(22rem,92vw)] max-md:shadow-xl md:w-[min(22rem,42vw)]"
      aria-label="Artifact"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/80 px-3 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{artifact.title}</div>
          <div className="text-[11px] text-muted-foreground">{artifact.lang}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            className="rounded-md border border-border/80 px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted"
            onClick={() => navigator.clipboard?.writeText(artifact.body)}
          >
            Copy
          </button>
          <button
            type="button"
            className="rounded-md border border-border/80 px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted"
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

function Composer({
  userInput,
  setUserInput,
  isSending,
  onSubmit,
  onStop,
  centered = false,
  autoFocus = false,
}) {
  return (
    <form
      onSubmit={onSubmit}
      className={`flex items-center gap-2 rounded-xl border border-border/90 bg-card p-2 shadow-[0_10px_30px_-22px_rgba(26,53,48,0.45)] transition-[box-shadow,border-color] focus-within:border-mark/45 focus-within:shadow-[0_12px_34px_-20px_rgba(228,87,46,0.35)] ${
        centered ? "w-full" : ""
      }`}
    >
      <Input
        type="text"
        value={userInput}
        onChange={(e) => setUserInput(e.target.value)}
        placeholder={
          isSending ? "Streaming… (Stop to cancel)" : "Ask AkiWisp…"
        }
        className="h-11 flex-grow border-0 bg-transparent shadow-none focus-visible:ring-0"
        disabled={isSending}
        autoFocus={autoFocus}
      />
      {isSending ? (
        <Button
          type="button"
          variant="secondary"
          onClick={onStop}
          className="h-11 min-w-20"
        >
          Stop
        </Button>
      ) : (
        <Button
          type="submit"
          disabled={!userInput.trim()}
          className="h-11 min-w-20"
        >
          Send
        </Button>
      )}
    </form>
  );
}

function groupModelsForPicker(models) {
  const groups = [];
  const indexByName = new Map();
  for (const model of models) {
    const name = model.group || model.provider || "Models";
    let entry = indexByName.get(name);
    if (!entry) {
      entry = { name, models: [] };
      indexByName.set(name, entry);
      groups.push(entry);
    }
    entry.models.push(model);
  }
  return groups;
}

function modelMatches(model, terms) {
  if (!terms.length) return true;
  const hay = `${model.label || ""} ${model.id} ${model.group || ""} ${model.provider || ""}`.toLowerCase();
  return terms.every((t) => hay.includes(t));
}

function ChatModelSelect({ models, value, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef(null);
  const searchRef = useRef(null);
  const active = models.find((m) => m.id === value) || models[0];
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = models.filter((m) => modelMatches(m, terms));
  const groups = groupModelsForPicker(filtered);
  const showSearch = models.length > 6;

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (open && showSearch) {
      searchRef.current?.focus();
    }
  }, [open, showSearch]);

  return (
    <div ref={rootRef} className="relative max-w-[16rem]">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Chat model"
        onClick={() => {
          setOpen((v) => !v);
          setQuery("");
        }}
        className="flex w-full max-w-[16rem] items-center gap-1.5 rounded-md border border-border/80 bg-card px-2 py-1 text-left text-xs text-foreground disabled:opacity-50"
      >
        <span className="min-w-0 flex-1 truncate">
          {active?.label || "Select model"}
        </span>
        <svg
          viewBox="0 0 12 12"
          aria-hidden="true"
          className={`size-3 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path
            d="M3 4.5 6 7.5 9 4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open ? (
        <div className="absolute bottom-full left-0 z-40 mb-1 w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-md border border-border bg-card shadow-lg">
          {showSearch ? (
            <div className="border-b border-border/70 p-1.5">
              <Input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${models.length} models`}
                className="h-8 text-xs"
              />
            </div>
          ) : null}
          <ul
            role="listbox"
            className="max-h-56 overflow-y-auto py-1 text-xs"
          >
            {filtered.length === 0 ? (
              <li className="px-2.5 py-2 text-muted-foreground">No matches</li>
            ) : (
              groups.map((group) => (
                <li key={group.name}>
                  {groups.length > 1 ? (
                    <div className="px-2.5 pt-1.5 pb-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      {group.name}
                    </div>
                  ) : null}
                  <ul>
                    {group.models.map((model) => {
                      const selected = model.id === (value || active?.id);
                      return (
                        <li key={model.id}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={selected}
                            className={`flex w-full px-2.5 py-1.5 text-left hover:bg-muted ${
                              selected ? "bg-muted/70 font-medium" : ""
                            }`}
                            onClick={() => {
                              onChange(model.id);
                              setOpen(false);
                              setQuery("");
                            }}
                          >
                            <span className="truncate">{model.label}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function ComposerControls({
  models,
  activeModelId,
  onModelChange,
  modelDisabled,
  developerChrome,
  onDeveloperChromeChange,
  className = "",
}) {
  return (
    <div
      className={`flex flex-wrap items-center gap-x-2 gap-y-1.5 ${className}`}
    >
      {models.length > 0 ? (
        <ChatModelSelect
          models={models}
          value={activeModelId || ""}
          onChange={onModelChange}
          disabled={modelDisabled}
        />
      ) : null}
      <label
        className="flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-muted-foreground/80 hover:bg-muted"
        title="Show fence source, tool traces, and context debug"
      >
        <input
          type="checkbox"
          className="size-3.5 accent-[var(--mark)]"
          checked={developerChrome}
          onChange={(e) => onDeveloperChromeChange(e.target.checked)}
        />
        Dev
      </label>
    </div>
  );
}

const ChatApp = ({
  user = null,
  onSignOut = null,
}) => {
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
    refreshModels,
  } = useChatSession();

  const { enabled: developerChrome, setEnabled: setDeveloperChrome } =
    useDevChrome();

  const [sidebarWidth, setSidebarWidth] = useState(() => loadSidebarWidth());
  const [isResizing, setIsResizing] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [artifact, setArtifact] = useState(null);
  const messagesEndRef = useRef(null);
  const renameInputRef = useRef(null);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const sync = () => setIsNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    setArtifact(null);
  }, [activeChat]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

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

  const handleSelectChat = (id) => {
    selectChat(id);
    setDrawerOpen(false);
  };
  const handleNewChat = () => {
    createNewChat();
    setDrawerOpen(false);
  };

  const controls = (className) => (
    <ComposerControls
      className={className}
      models={models}
      activeModelId={activeModelId}
      onModelChange={setActiveChatModel}
      modelDisabled={isSending || !activeChat}
      developerChrome={developerChrome}
      onDeveloperChromeChange={setDeveloperChrome}
    />
  );

  const isEmptyChat = Boolean(activeChat) && activeMessages.length === 0;
  const activeTitle =
    chats.find((chat) => chat.id === activeChat)?.title || "AkiWisp";

  return (
    <div className={`relative flex h-full min-h-0 w-full min-w-0 flex-1 ${isResizing ? "select-none" : ""}`}>
      <button
        type="button"
        aria-label="Close chat list"
        tabIndex={drawerOpen ? 0 : -1}
        className={`sidebar-scrim absolute inset-0 z-30 bg-shell-ink/40 md:hidden ${
          drawerOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={() => setDrawerOpen(false)}
      />
      <aside
        id="chat-sidebar"
        data-open={drawerOpen || !isNarrow ? "true" : "false"}
        aria-hidden={isNarrow && !drawerOpen ? true : undefined}
        className={`sidebar-drawer flex shrink-0 flex-col bg-sidebar text-sidebar-foreground max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:z-40 max-md:w-[min(19rem,85vw)] max-md:shadow-2xl md:w-[var(--sidebar-w)] md:translate-x-0 md:opacity-100 ${
          drawerOpen
            ? "max-md:translate-x-0"
            : "max-md:pointer-events-none max-md:-translate-x-full"
        }`}
        style={{ "--sidebar-w": `${sidebarWidth}px` }}
      >
        <div className="border-b border-sidebar-border/80 px-4 pb-4 pt-5">
          <div className="flex items-center gap-2.5">
            <span
              className="flex size-8 items-center justify-center rounded-lg bg-mark text-sm font-semibold text-primary-foreground"
              aria-hidden
            >
              A
            </span>
            <div className="min-w-0">
              <div className="font-display text-lg font-medium leading-none tracking-tight">
                AkiWisp
              </div>
              <div className="mt-1 text-[11px] text-sidebar-foreground/55">
                Ask. Check. Keep going.
              </div>
            </div>
          </div>
          <Button
            className="mt-4 w-full bg-mark text-primary-foreground hover:bg-mark/90"
            onClick={handleNewChat}
            disabled={isSending || !ready || Boolean(bootError)}
          >
            New chat
          </Button>
          {!ready ? (
            <p className="mt-2 text-xs text-sidebar-foreground/55">
              Loading chats…
            </p>
          ) : null}
          {bootError ? (
            <p className="mt-2 text-xs text-destructive">{bootError}</p>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-3 py-3">
          <div className="mb-2 px-1 text-[11px] font-medium tracking-wide text-sidebar-foreground/45">
            Recent
          </div>
          <ul className="space-y-0.5">
            {chats.map((chat) => (
              <li
                key={chat.id}
                className={`group flex items-center gap-0.5 rounded-lg text-sm ${
                  isSending ? "opacity-60" : ""
                } ${
                  activeChat === chat.id
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "hover:bg-sidebar-accent/55"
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
                    className="m-1 w-full min-w-0 rounded-md border border-sidebar-border bg-card px-2 py-1 text-sm text-foreground"
                    aria-label="Rename chat"
                  />
                ) : (
                  <>
                    <button
                      type="button"
                      className={`min-w-0 flex-1 truncate px-2.5 py-2 text-left ${
                        isSending ? "cursor-not-allowed" : "cursor-pointer"
                      }`}
                      onClick={() => handleSelectChat(chat.id)}
                      onDoubleClick={(e) => startRename(chat, e)}
                      disabled={isSending}
                    >
                      {chat.title}
                    </button>
                    <button
                      type="button"
                      className="shrink-0 rounded-md px-1.5 py-1 text-xs opacity-0 group-hover:opacity-100 hover:bg-black/15"
                      onClick={(e) => startRename(chat, e)}
                      disabled={isSending}
                      aria-label={`Rename ${chat.title}`}
                      title="Rename"
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      className="shrink-0 rounded-md px-1.5 py-1 text-xs opacity-0 group-hover:opacity-100 hover:bg-black/15"
                      onClick={(e) => clearChatMemory(chat.id, e)}
                      disabled={isSending}
                      aria-label={`Forget memory for ${chat.title}`}
                      title="Forget Memory"
                    >
                      ⌫
                    </button>
                    <button
                      type="button"
                      className="mr-1 shrink-0 rounded-md px-1.5 py-1 text-xs opacity-0 group-hover:opacity-100 hover:bg-black/15"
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
        </div>

        <div className="flex items-center gap-1 border-t border-sidebar-border/80 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <p
              className="truncate text-xs text-sidebar-foreground/80"
              title={user?.email || undefined}
            >
              {user?.name || user?.email || "Signed in"}
            </p>
            {onSignOut ? (
              <button
                type="button"
                className="text-[11px] text-sidebar-foreground/55 hover:text-sidebar-foreground hover:underline"
                onClick={() => onSignOut()}
              >
                Sign out
              </button>
            ) : null}
          </div>
          <button
            type="button"
            className="flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/70 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
            onClick={() => {
              setKeysOpen(true);
              setDrawerOpen(false);
            }}
            aria-label="Settings"
            title="Settings"
          >
            <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true">
              <path
                d="M8.4 2.5h3.2l.5 2 1.6.9 2-.6 1.6 2.8-1.5 1.4v1.9l1.5 1.4-1.6 2.8-2-.6-1.6.9-.5 2H8.4l-.5-2-1.6-.9-2 .6-1.6-2.8 1.5-1.4V9l-1.5-1.4 1.6-2.8 2 .6 1.6-.9z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinejoin="round"
              />
              <circle cx="10" cy="10" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
            </svg>
          </button>
        </div>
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
        className={`hidden w-1.5 shrink-0 cursor-col-resize bg-transparent md:block hover:bg-mark/35 active:bg-mark/50 ${
          isResizing ? "bg-mark/50" : ""
        }`}
      />

      <div className="relative flex min-w-0 flex-1 bg-background">
        <main className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-3 border-b border-border/70 px-3 py-3 sm:px-5">
            <button
              type="button"
              className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border/80 text-foreground hover:bg-muted md:hidden"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open chat list"
              aria-controls="chat-sidebar"
              aria-expanded={drawerOpen}
            >
              <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true">
                <path
                  d="M3 5.5h14M3 10h14M3 14.5h14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate font-display text-lg font-medium tracking-tight text-foreground">
                {activeChat ? activeTitle : "AkiWisp"}
              </h1>
              <p className="truncate text-xs text-muted-foreground">
                {activeChat
                  ? "Chat workspace"
                  : "Select or start a chat to begin"}
              </p>
            </div>
          </header>

          {ready && models.length === 0 ? (
            <div className="border-b border-border/70 bg-mark/10 px-3 py-2 text-xs text-foreground sm:px-5">
              Add a provider in{" "}
              <button
                type="button"
                className="font-semibold text-mark underline-offset-2 hover:underline"
                onClick={() => setKeysOpen(true)}
              >
                Settings
              </button>
              {" "}
              (OpenAI-compatible, Anthropic, or Apple bridge).
            </div>
          ) : null}

          {isEmptyChat ? (
            <div className="flex min-h-0 flex-1 flex-col items-center overflow-auto px-4 py-6 sm:justify-center sm:px-8 sm:py-8">
              <div className="wisp-enter w-full">
                <p className="font-display text-3xl font-medium tracking-tight text-foreground sm:text-4xl">
                  What’s on your mind?
                </p>
                <p className="mt-2 max-w-xl text-sm text-muted-foreground sm:text-base">
                  Look things up, pull from past chats, or just think out loud.
                </p>

                <div className="mt-6 sm:mt-8">
                  <Composer
                    userInput={userInput}
                    setUserInput={setUserInput}
                    isSending={isSending}
                    onSubmit={handleSubmit}
                    onStop={stopGeneration}
                    centered
                    autoFocus
                  />
                  {controls("mt-2")}
                </div>

                <div className="mt-6 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
                  {STARTERS.map((starter) => (
                    <button
                      key={starter.title}
                      type="button"
                      disabled={isSending}
                      onClick={() => sendMessage(starter.prompt)}
                      className="group flex items-center gap-3 rounded-xl border border-border/80 bg-card px-3.5 py-3 text-left sm:block transition-colors hover:border-mark/40 hover:bg-accent/40 disabled:opacity-50"
                    >
                      <span className="block size-2.5 shrink-0 rounded-sm bg-mark sm:mb-2" />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-foreground">
                          {starter.title}
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug text-muted-foreground sm:mt-1">
                          {starter.hint}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="min-h-0 flex-1 overflow-auto px-3 py-4 sm:px-6 sm:py-5">
                <ChatUiActionsProvider
                  sendMessage={sendMessage}
                  isSending={isSending}
                >
                  {!activeChat && (
                    <div className="flex h-full items-center justify-center">
                      <p className="text-sm text-muted-foreground">
                        Select or create a chat to begin.
                      </p>
                    </div>
                  )}

                  {activeChat && (
                    <div className="w-full space-y-3">
                      {activeMessages.map((msg, index) => {
                        if (msg.role === "error") {
                          return (
                            <div
                              key={msg.id || index}
                              className="mr-3 rounded-xl border border-destructive/40 sm:mr-8 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                              role="alert"
                            >
                              <div className="mb-1 text-xs font-medium">
                                Error
                              </div>
                              {msg.content}
                            </div>
                          );
                        }

                        if (msg.fenceInvalid && !developerChrome) {
                          return null;
                        }

                        if (
                          msg.role === "assistant" &&
                          !msg.content &&
                          !msg.streaming &&
                          !(developerChrome && msg.parts?.length)
                        ) {
                          return null;
                        }

                        const isLastAssistant =
                          msg.role === "assistant" &&
                          index === activeMessages.length - 1;
                        const fences =
                          developerChrome &&
                          msg.role === "assistant" &&
                          !msg.streaming
                            ? fenceArtifactsForMessage(msg)
                            : [];

                        return (
                          <div key={msg.id || index} className="space-y-1.5">
                            <div
                              className={`group/msg relative overflow-x-auto rounded-xl px-3.5 py-2.5 text-left text-sm ${
                                msg.role === "user"
                                  ? "ml-6 bg-shell-ink sm:ml-8 text-primary-foreground"
                                  : msg.fenceInvalid
                                    ? "mr-3 border border-dashed border-muted-foreground/40 bg-muted/40 opacity-70 sm:mr-8"
                                    : "mr-3 border border-border/80 bg-card sm:mr-8"
                              }`}
                              title={
                                msg.fenceInvalid
                                  ? `Invalid fence (dev, excluded from context)${
                                      msg.fenceErrors?.length
                                        ? `: ${msg.fenceErrors
                                            .map(
                                              (e) => `${e.lang}: ${e.message}`
                                            )
                                            .join("; ")}`
                                        : ""
                                    }`
                                  : developerChrome && msg.usage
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
                              {(developerChrome ||
                                msg.streaming ||
                                msg.stopped) && (
                                <div className="mb-1 flex items-center justify-between gap-2 text-xs font-medium capitalize opacity-70">
                                  <span>
                                    {developerChrome ? msg.role : null}
                                    {msg.streaming
                                      ? `${developerChrome ? " · " : ""}streaming`
                                      : ""}
                                    {msg.stopped
                                      ? `${developerChrome || msg.streaming ? " · " : ""}stopped`
                                      : ""}
                                    {msg.fenceInvalid
                                      ? " · invalid fence · dev"
                                      : ""}
                                  </span>
                                  {developerChrome && msg.usage ? (
                                    <span className="font-normal tabular-nums opacity-0 transition-opacity group-hover/msg:opacity-70">
                                      {msg.usage.costLabel
                                        ? `${msg.usage.costLabel} · ${msg.usage.total} tok`
                                        : `${msg.usage.total} tok`}
                                    </span>
                                  ) : null}
                                </div>
                              )}
                              {developerChrome && msg.role === "assistant" ? (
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
                            {isLastAssistant && canRegenerate ? (
                              <div className="mr-3 flex justify-end sm:mr-8">
                                <button
                                  type="button"
                                  className="rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                  onClick={regenerateLastReply}
                                >
                                  Regenerate
                                </button>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                      <div ref={messagesEndRef} />
                    </div>
                  )}
                </ChatUiActionsProvider>
              </div>

              {activeChat && (
                <div className="border-t border-border/70 px-3 py-3 sm:px-6">
                  <div className="w-full">
                    {developerChrome ? (
                      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <button
                          type="button"
                          className="rounded-md border border-border/80 px-2 py-1 hover:bg-muted disabled:opacity-50"
                          onClick={() => setShowContextPreview((v) => !v)}
                          disabled={
                            !lastRequest || lastRequest.chatId !== activeChat
                          }
                        >
                          {showContextPreview
                            ? "Hide context"
                            : "Show context"}
                        </button>
                      </div>
                    ) : null}
                    {developerChrome &&
                      (contextMeta?.retrievedCount > 0 ||
                        contextMeta?.usedCompressedSummary ||
                        contextMeta?.compressionRan) && (
                      <div className="mb-2 text-xs text-muted-foreground">
                        {contextMeta?.retrievedCount > 0 && (
                          <>
                            Used {contextMeta.retrievedCount}{" "}
                            {contextMeta.retrievedCount === 1
                              ? "memory"
                              : "memories"}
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
                    {developerChrome &&
                      showContextPreview &&
                      lastRequest &&
                      lastRequest.chatId === activeChat && (
                        <div className="mb-3 max-h-48 overflow-auto rounded-xl border border-border/80 bg-muted/40 p-2 text-xs">
                          <div className="mb-2 flex flex-wrap gap-3 text-muted-foreground">
                            <span>
                              ~
                              {lastRequest.contextMeta?.estimatedPromptTokens ??
                                "—"}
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
                              omitted{" "}
                              {lastRequest.contextMeta?.omittedCount ?? 0}
                            </span>
                            <span>
                              summary{" "}
                              {lastRequest.contextMeta?.usedSummary
                                ? "yes"
                                : "no"}
                            </span>
                            <span>
                              compressed{" "}
                              {lastRequest.contextMeta
                                ?.usedCompressedSummary ||
                              contextMeta?.compressionRan
                                ? "yes"
                                : "no"}
                            </span>
                          </div>
                          <div className="space-y-2">
                            {lastRequest.messages.map((message, index) => (
                              <div
                                key={`${message.role}-${index}`}
                                className="rounded-lg border border-border/80 bg-card p-2"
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
                    <Composer
                      userInput={userInput}
                      setUserInput={setUserInput}
                      isSending={isSending}
                      onSubmit={handleSubmit}
                      onStop={stopGeneration}
                      autoFocus
                    />
                    {controls("mt-2")}
                  </div>
                </div>
              )}
            </>
          )}
        </main>
        <ArtifactPanel
          artifact={artifact?.part || null}
          onClose={() => setArtifact(null)}
        />
        <KeysSettings
          open={keysOpen}
          onClose={() => setKeysOpen(false)}
          onSaved={async () => {
            try {
              await refreshModels();
            } catch (error) {
              console.error("Failed to refresh models after key save:", error);
            }
          }}
        />
      </div>
    </div>
  );
};

export default ChatApp;
