const store = new Map();
globalThis.localStorage = {
  getItem(key) {
    return store.has(key) ? store.get(key) : null;
  },
  setItem(key, value) {
    store.set(key, String(value));
  },
  removeItem(key) {
    store.delete(key);
  },
};

const {
  rememberChatMessages,
  retrieveRelevantMemory,
  clearGlobalMemory,
  loadGlobalMemory,
} = await import("../src/chat/memory.js");
const { createMessage } = await import("../src/chat/storage.js");

clearGlobalMemory();

const chat = { id: 1, title: "President Chat" };
const turns = [
  createMessage("user", "who was the president of usa - latest you remember"),
  createMessage(
    "assistant",
    "The most recent U.S. president I’m aware of (as of 2024) is Joe Biden."
  ),
  createMessage(
    "user",
    "dec 5th 2026, so Joe likely isnt president unless he ran for president again. Try guessing again"
  ),
  createMessage(
    "assistant",
    "I’ll take a wild guess: Donald Trump might have won the 2024 election and is now serving a second term."
  ),
  createMessage("user", "and youre correct"),
  createMessage("assistant", "Great!"),
];

for (let i = 0; i < turns.length; i += 2) {
  const user = turns[i];
  const assistant = turns[i + 1];
  rememberChatMessages(chat, [user, assistant], {
    priorMessages: turns.slice(0, i + 1),
  });
}

const memory = loadGlobalMemory();
const facts = memory.filter((entry) => entry.kind === "fact");
const exchanges = memory.filter((entry) => entry.kind === "exchange");
const recall = retrieveRelevantMemory("who is the current president of the USA", {
  currentChatId: 2,
});

console.log({
  factCount: facts.length,
  exchangeCount: exchanges.length,
  facts,
  recall,
});

const factText = facts[0]?.text || "";
const ok =
  facts.length >= 1 &&
  /trump/i.test(factText) &&
  /authoritative/i.test(factText) &&
  !/wild guess/i.test(factText) &&
  !/speculation/i.test(factText) &&
  /trump/i.test(recall.block) &&
  recall.hasFacts === true &&
  recall.fromOtherChats > 0 &&
  Array.isArray(recall.hits) &&
  recall.hits.some((hit) => hit.kind === "fact" && /trump/i.test(hit.text)) &&
  /^Relevant memory[^\n]*:\n- [^\n]*fact:/i.test(recall.block);

if (!ok) {
  console.error("memory fact assertions failed", { factText, recall });
  process.exit(1);
}
console.log("passed");
