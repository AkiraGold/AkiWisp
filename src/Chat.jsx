import React, { useState, useEffect, useRef } from "react";
import { fetchChatCompletion, generateChatTitle } from "./chatService";
import MarkdownMessage from "./MarkdownMessage";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

function getErrorMessage(error) {
  return (
    error?.response?.data?.error?.message ||
    error?.message ||
    "Something went wrong. Please try again."
  );
}

const ChatApp = () => {
  const [chats, setChats] = useState(() => {
    return JSON.parse(localStorage.getItem("chats")) || [];
  });
  const [activeChat, setActiveChat] = useState(null);
  const [userInput, setUserInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState(null);
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = Number(localStorage.getItem("sidebarWidth"));
    return Number.isFinite(saved) && saved >= 180 ? saved : 260;
  });
  const [isResizing, setIsResizing] = useState(false);
  const messagesEndRef = useRef(null);
  const renameInputRef = useRef(null);

  useEffect(() => {
    localStorage.setItem("sidebarWidth", String(sidebarWidth));
  }, [sidebarWidth]);

  useEffect(() => {
    if (!isResizing) return;

    const onMove = (e) => {
      const next = Math.min(480, Math.max(180, e.clientX));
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

  useEffect(() => {
    localStorage.setItem("chats", JSON.stringify(chats));
  }, [chats]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chats, activeChat, isSending, error]);

  const createNewChat = () => {
    const newChat = {
      id: Date.now(),
      title: `Chat ${chats.length + 1}`,
      messages: [{ role: "system", content: "You are a helpful assistant." }],
    };
    setChats([...chats, newChat]);
    setActiveChat(newChat.id);
    setError(null);
  };

  const selectChat = (id) => {
    if (isSending || renamingId != null) return;
    setActiveChat(id);
    setError(null);
  };

  const startRename = (chat, e) => {
    e?.stopPropagation();
    if (isSending) return;
    setRenamingId(chat.id);
    setRenameDraft(chat.title);
  };

  const cancelRename = () => {
    setRenamingId(null);
    setRenameDraft("");
  };

  const commitRename = () => {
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
  };

  const deleteChat = (id, e) => {
    e?.stopPropagation();
    if (isSending) return;

    const target = chats.find((chat) => chat.id === id);
    const label = target?.title || "this chat";
    if (!window.confirm(`Delete “${label}”?`)) return;

    setChats((prevChats) => prevChats.filter((chat) => chat.id !== id));
    if (activeChat === id) {
      setActiveChat(null);
      setError(null);
    }
    if (renamingId === id) cancelRename();
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!activeChat || !userInput.trim() || isSending) return;

    const trimmed = userInput.trim();
    const userMessage = { role: "user", content: trimmed };
    const currentChat = chats.find((chat) => chat.id === activeChat);
    const messagesForApi = [...currentChat.messages, userMessage];
    const isFirstUserMessage =
      currentChat.messages.filter((m) => m.role !== "system").length === 0;
    const chatId = activeChat;

    setChats((prevChats) =>
      prevChats.map((chat) =>
        chat.id === chatId
          ? {
              ...chat,
              title: isFirstUserMessage ? "New chat" : chat.title,
              messages: messagesForApi,
            }
          : chat
      )
    );
    setUserInput("");
    setError(null);
    setIsSending(true);

    const titlePromise = isFirstUserMessage
      ? generateChatTitle(trimmed)
      : Promise.resolve(null);

    try {
      const [assistantResponse, title] = await Promise.all([
        fetchChatCompletion(messagesForApi),
        titlePromise,
      ]);

      setChats((prevChats) =>
        prevChats.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                ...(title && !chat.titleLocked ? { title } : {}),
                messages: [
                  ...chat.messages,
                  { role: "assistant", content: assistantResponse },
                ],
              }
            : chat
        )
      );
    } catch (err) {
      console.error("Error fetching chat completion:", err);
      setError(getErrorMessage(err));

      if (isFirstUserMessage) {
        const title = await titlePromise;
        if (title) {
          setChats((prevChats) =>
            prevChats.map((chat) =>
              chat.id === chatId && !chat.titleLocked
                ? { ...chat, title }
                : chat
            )
          );
        }
      }
    } finally {
      setIsSending(false);
    }
  };

  const activeMessages =
    chats
      .find((chat) => chat.id === activeChat)
      ?.messages.filter((msg) => msg.role !== "system") ?? [];

  return (
    <div className={`flex h-[calc(100vh-3.5rem)] ${isResizing ? "select-none" : ""}`}>
      <aside
        className="shrink-0 bg-sidebar text-sidebar-foreground p-4 overflow-auto"
        style={{ width: sidebarWidth }}
      >
        <h2 className="text-lg font-semibold mb-2">Chats</h2>
        <Button
          className="w-full my-2"
          onClick={createNewChat}
          disabled={isSending}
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
        aria-valuemin={180}
        aria-valuemax={480}
        aria-valuenow={sidebarWidth}
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          setIsResizing(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            setSidebarWidth((w) => Math.max(180, w - 16));
          }
          if (e.key === "ArrowRight") {
            e.preventDefault();
            setSidebarWidth((w) => Math.min(480, w + 16));
          }
        }}
        className={`w-1 shrink-0 cursor-col-resize bg-border hover:bg-ring/60 active:bg-ring ${
          isResizing ? "bg-ring" : ""
        }`}
      />

      <main className="flex-1 flex flex-col p-4 min-w-0">
        <Card className="flex-grow overflow-auto bg-muted/40">
          <CardContent className="pt-6 space-y-3">
            {!activeChat && (
              <p className="text-muted-foreground">
                Select or create a chat to begin.
              </p>
            )}

            {activeChat &&
              activeMessages.map((msg, index) => (
                <div
                  key={index}
                  className={`rounded-lg px-3 py-2 text-sm text-left overflow-x-auto ${
                    msg.role === "user"
                      ? "bg-primary text-primary-foreground ml-8"
                      : "bg-background border mr-8"
                  }`}
                >
                  <div className="text-xs font-medium opacity-70 mb-1 capitalize">
                    {msg.role}
                  </div>
                  <MarkdownMessage
                    content={msg.content}
                    className={
                      msg.role === "user" ? "markdown-body--on-primary" : ""
                    }
                  />
                </div>
              ))}

            {isSending && (
              <div
                className="bg-background border rounded-lg px-3 py-2 text-sm mr-8 text-muted-foreground"
                aria-live="polite"
              >
                <div className="text-xs font-medium mb-1">Assistant</div>
                <span className="inline-flex items-center gap-1">
                  Thinking
                  <span className="typing-dots">
                    <span>.</span>
                    <span>.</span>
                    <span>.</span>
                  </span>
                </span>
              </div>
            )}

            {error && (
              <div
                className="rounded-lg border border-destructive/40 bg-destructive/10 text-destructive px-3 py-2 text-sm flex items-start justify-between gap-3"
                role="alert"
              >
                <span>{error}</span>
                <button
                  type="button"
                  className="shrink-0 underline text-xs"
                  onClick={() => setError(null)}
                >
                  Dismiss
                </button>
              </div>
            )}

            <div ref={messagesEndRef} />
          </CardContent>
        </Card>

        {activeChat && (
          <form onSubmit={handleSendMessage} className="flex gap-2 mt-4">
            <Input
              type="text"
              value={userInput}
              onChange={(e) => setUserInput(e.target.value)}
              placeholder={isSending ? "Waiting for reply…" : "Type your message..."}
              className="flex-grow"
              disabled={isSending}
              autoFocus
            />
            <Button type="submit" disabled={isSending || !userInput.trim()}>
              {isSending ? "Sending…" : "Send"}
            </Button>
          </form>
        )}
      </main>
    </div>
  );
};

export default ChatApp;
