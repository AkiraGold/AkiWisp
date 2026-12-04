import React, { useState, useEffect } from "react";
import { fetchChatCompletion } from "./chatService";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const ChatApp = () => {
  const [chats, setChats] = useState(() => {
    return JSON.parse(localStorage.getItem("chats")) || [];
  });
  const [activeChat, setActiveChat] = useState(null);
  const [userInput, setUserInput] = useState("");

  useEffect(() => {
    localStorage.setItem("chats", JSON.stringify(chats));
  }, [chats]);

  const createNewChat = () => {
    const newChat = {
      id: Date.now(),
      title: `Chat ${chats.length + 1}`,
      messages: [{ role: "system", content: "You are a helpful assistant." }],
    };
    setChats([...chats, newChat]);
    setActiveChat(newChat.id);
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!activeChat || !userInput.trim()) return;

    const userMessage = { role: "user", content: userInput };
    const currentChat = chats.find((chat) => chat.id === activeChat);
    const messagesForApi = [...currentChat.messages, userMessage];

    setChats((prevChats) =>
      prevChats.map((chat) =>
        chat.id === activeChat
          ? { ...chat, messages: messagesForApi }
          : chat
      )
    );
    setUserInput("");

    try {
      const assistantResponse = await fetchChatCompletion(messagesForApi);
      setChats((prevChats) =>
        prevChats.map((chat) =>
          chat.id === activeChat
            ? {
                ...chat,
                messages: [
                  ...chat.messages,
                  { role: "assistant", content: assistantResponse },
                ],
              }
            : chat
        )
      );
    } catch (error) {
      console.error("Error fetching chat completion:", error);
    }
  };

  return (
    <div className="flex h-[calc(100vh-3.5rem)]">
      <aside className="w-1/4 min-w-[180px] bg-sidebar text-sidebar-foreground p-4 overflow-auto border-r">
        <h2 className="text-lg font-semibold mb-2">Chats</h2>
        <Button className="w-full my-2" onClick={createNewChat}>
          New Chat
        </Button>
        <ul className="space-y-1">
          {chats.map((chat) => (
            <li
              key={chat.id}
              className={`cursor-pointer p-2 rounded-md text-sm ${
                activeChat === chat.id
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "hover:bg-sidebar-accent/60"
              }`}
              onClick={() => setActiveChat(chat.id)}
            >
              {chat.title}
            </li>
          ))}
        </ul>
      </aside>

      <main className="flex-1 flex flex-col p-4 min-w-0">
        <Card className="flex-grow overflow-auto bg-muted/40">
          <CardContent className="pt-6">
            {activeChat ? (
              chats
                .find((chat) => chat.id === activeChat)
                ?.messages.filter((msg) => msg.role !== "system")
                .map((msg, index) => (
                  <div key={index} className="mb-2 text-left">
                    <strong>{msg.role}:</strong> {msg.content}
                  </div>
                ))
            ) : (
              <p className="text-muted-foreground">
                Select or create a chat to begin.
              </p>
            )}
          </CardContent>
        </Card>
        {activeChat && (
          <form onSubmit={handleSendMessage} className="flex gap-2 mt-4">
            <Input
              type="text"
              value={userInput}
              onChange={(e) => setUserInput(e.target.value)}
              placeholder="Type your message..."
              className="flex-grow"
            />
            <Button type="submit">Send</Button>
          </form>
        )}
      </main>
    </div>
  );
};

export default ChatApp;
