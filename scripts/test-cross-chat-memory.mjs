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
const { buildApiMessages } = await import("../src/chat/context.js");
const { createMessage, createChat } = await import("../src/chat/storage.js");

clearGlobalMemory();

const chatA = { id: 101, title: "Color Preferences" };
const chatB = { id: 202, title: "Groq Setup" };
const chatC = createChat(2);
chatC.id = 303;
chatC.title = "Follow-up";

rememberChatMessages(chatA, [
  createMessage("user", "My favorite color is cerulean blue."),
  createMessage(
    "assistant",
    "Got it — I will remember that your favorite color is cerulean blue."
  ),
]);

rememberChatMessages(chatB, [
  createMessage(
    "user",
    "We are using the Groq openai/gpt-oss-20b model for this app."
  ),
  createMessage(
    "assistant",
    "Understood. Current setup uses Groq with openai/gpt-oss-20b."
  ),
]);

console.log("Global memory count:", loadGlobalMemory().length);

const colorAsk = createMessage(
  "user",
  "Quick reminder: what is my favorite color?"
);
const colorRecall = retrieveRelevantMemory(colorAsk.content, {
  currentChatId: chatC.id,
});

const modelAsk = createMessage(
  "user",
  "Remind me: what Groq model does this project use?"
);
const modelRecall = retrieveRelevantMemory(modelAsk.content, {
  currentChatId: chatC.id,
});

const colorRequest = buildApiMessages(chatC, colorAsk);
const modelRequest = buildApiMessages(chatC, modelAsk);

const colorOk =
  colorRecall.count > 0 &&
  colorRecall.fromOtherChats > 0 &&
  /cerulean blue/i.test(colorRecall.block) &&
  /Color Preferences/i.test(colorRecall.block) &&
  Array.isArray(colorRecall.hits) &&
  colorRecall.hits.some((hit) => /cerulean/i.test(hit.text));

const modelOk =
  modelRecall.count > 0 &&
  modelRecall.fromOtherChats > 0 &&
  /gpt-oss-20b/i.test(modelRecall.block) &&
  /Groq Setup/i.test(modelRecall.block) &&
  Array.isArray(modelRecall.hits) &&
  modelRecall.hits.some((hit) => /gpt-oss-20b/i.test(hit.text));

const apiOk =
  colorRequest.contextMeta.fromOtherChats > 0 &&
  modelRequest.contextMeta.fromOtherChats > 0 &&
  colorRequest.contextMeta.retrievalHits?.length > 0 &&
  modelRequest.contextMeta.retrievalHits?.length > 0 &&
  colorRequest.messages.some((m) => /cerulean blue/i.test(m.content)) &&
  modelRequest.messages.some((m) => /gpt-oss-20b/i.test(m.content)) &&
  colorRequest.messages.every((m) => m.parts === undefined);

rememberChatMessages(chatA, [
  createMessage("user", "hello there thanks okay cool great"),
  createMessage("assistant", "hello there thanks okay cool great noted"),
]);
rememberChatMessages(
  { id: 404, title: "Obscure Pet" },
  [
    createMessage("user", "My pet axolotl is named Quetzalcoatl."),
    createMessage("assistant", "Noted — Quetzalcoatl the axolotl."),
  ]
);
const rareRecall = retrieveRelevantMemory("where is Quetzalcoatl the axolotl?", {
  currentChatId: chatC.id,
});
const rankingOk =
  rareRecall.count > 0 &&
  /quetzalcoatl/i.test(rareRecall.hits?.[0]?.text || "") &&
  rareRecall.hits[0].score >= (rareRecall.hits[1]?.score || 0);

console.log("\nColor recall:");
console.log(colorRecall);
console.log("\nModel recall:");
console.log(modelRecall);
console.log("\nRare recall:");
console.log(rareRecall);
console.log("\nColor contextMeta:", colorRequest.contextMeta);
console.log("Model contextMeta:", modelRequest.contextMeta);
console.log("\nRESULT:", {
  colorOk,
  modelOk,
  apiOk,
  rankingOk,
  passed: colorOk && modelOk && apiOk && rankingOk,
});

if (!(colorOk && modelOk && apiOk && rankingOk)) process.exit(1);
