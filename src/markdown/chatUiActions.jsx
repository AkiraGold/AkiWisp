import { createContext, useContext, useMemo } from "react";

const ChatUiActionsContext = createContext({
  sendMessage: null,
  isSending: false,
});

export function ChatUiActionsProvider({ sendMessage, isSending = false, children }) {
  const value = useMemo(
    () => ({
      sendMessage: typeof sendMessage === "function" ? sendMessage : null,
      isSending: Boolean(isSending),
    }),
    [sendMessage, isSending]
  );
  return (
    <ChatUiActionsContext.Provider value={value}>
      {children}
    </ChatUiActionsContext.Provider>
  );
}

export function useChatUiActions() {
  return useContext(ChatUiActionsContext);
}
