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
  const messagesEndRef = useRef(null);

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
    if (isSending) return;
    setActiveChat(id);
    setError(null);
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
                ...(title ? { title } : {}),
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
              chat.id === chatId ? { ...chat, title } : chat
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
    <div className="flex h-[calc(100vh-3.5rem)]">
      <aside className="w-1/4 min-w-[180px] bg-sidebar text-sidebar-foreground p-4 overflow-auto border-r">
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
              className={`p-2 rounded-md text-sm truncate ${
                isSending ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
              } ${
                activeChat === chat.id
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "hover:bg-sidebar-accent/60"
              }`}
              onClick={() => selectChat(chat.id)}
            >
              {chat.title}
            </li>
          ))}
        </ul>
      </aside>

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
