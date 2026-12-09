const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
};

const { rememberChatMessages, clearGlobalMemory } = await import("../src/chat/memory.js");
const { buildApiMessages } = await import("../src/chat/context.js");
const { createChat, createMessage } = await import("../src/chat/storage.js");

let failed = 0;
function check(label, ok) {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) failed += 1;
}

clearGlobalMemory();
const chat = createChat(0);
chat.id = 7;
chat.title = "time";
chat.messages.push(
  createMessage("user", "hey, what is the time"),
  createMessage("assistant", "The current time is 21:17:27 CET."),
  createMessage("user", "lets say in unix"),
  createMessage("assistant", "The current Unix timestamp is 1795492327.")
);
rememberChatMessages(chat, chat.messages);

const { messages } = buildApiMessages(chat, createMessage("user", "return the time in unix again"));
const all = messages.map((m) => m.content).join("\n");
check("same-chat exchange in context is not recalled as memory", !/Relevant memory \(/.test(all));
check("history keeps the turns once", all.split("1795492327").length - 1 === 1);

const other = createChat(1);
other.id = 8;
other.title = "other";
const otherMsgs = [
  createMessage("user", "my favourite unix tool is awk"),
  createMessage("assistant", "Noted: your favourite unix tool is awk."),
];
rememberChatMessages(other, otherMsgs);
const { messages: m2 } = buildApiMessages(chat, createMessage("user", "which unix tool do I like?"));
check("other chats are still recalled", /awk/.test(m2.map((m) => m.content).join("\n")));

process.exit(failed ? 1 : 0);
