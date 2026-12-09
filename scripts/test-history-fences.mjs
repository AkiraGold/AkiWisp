import { buildApiMessages } from "../src/chat/context.js";
import { createChat, createMessage } from "../src/chat/storage.js";

const NAV = '```nav\n{"stops":[{"name":"Brno","lat":49.19,"lng":16.6}]}\n```';
const PLACES = '```places\n{"places":[{"name":"Subway","lat":1,"lng":2}]}\n```\n\n```map\n{"markers":[{"lat":1,"lng":2}]}\n```';

let failed = 0;
function check(label, ok) {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) failed += 1;
}

for (const modelId of ["deepseek-chat", "local_siri"]) {
  for (const [name, fenced] of [["nav", NAV], ["places", PLACES]]) {
    const chat = createChat(0);
    chat.id = 1;
    chat.modelId = modelId;
    chat.messages.push(
      createMessage("user", "take me to Brno"),
      createMessage("assistant", `On my way.\n\n${fenced}`)
    );
    const { messages } = buildApiMessages(chat, createMessage("user", "what is the date today?"));
    const history = messages.filter((m) => m.role === "assistant").map((m) => m.content).join("\n");
    check(`${modelId}/${name}: no UI fence in history`, !/```(nav|places?|map)/.test(history));
    check(`${modelId}/${name}: prose kept`, history.includes("On my way."));
  }
}

const chat = createChat(0);
chat.id = 1;
chat.messages.push(createMessage("user", "show"), createMessage("assistant", NAV));
const { messages } = buildApiMessages(chat, createMessage("user", "thanks"));
check(
  "stop names survive as plain text for follow-ups",
  messages.some((m) => m.role === "assistant" && m.content.includes("Brno"))
);
check(
  "fence-only reply keeps a non-empty assistant turn",
  messages.filter((m) => m.role === "assistant").every((m) => m.content.trim())
);

process.exit(failed ? 1 : 0);
