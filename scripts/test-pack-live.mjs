import { buildApiMessages } from "../src/chat/context.js";
import { estimateTokens } from "../src/chat/compress.js";
import { createMessage, createChat } from "../src/chat/storage.js";

const fat = "word ".repeat(800);

function makeChat(modelId, turns = 12) {
  const chat = createChat(0, { modelId });
  chat.messages = [];
  for (let i = 0; i < turns; i++) {
    chat.messages.push(
      createMessage(i % 2 === 0 ? "user" : "assistant", `t${i} ${fat}`)
    );
  }
  return chat;
}

async function live(model, messages) {
  const res = await fetch("http://127.0.0.1:8787/api/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:5173",
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: 32,
      stream: false,
    }),
  });
  const data = await res.json();
  return {
    status: res.status,
    ok: res.ok && !data.error,
    prompt_tokens: data.usage?.prompt_tokens ?? data.usage?.input_tokens ?? null,
    err: data.error?.message?.slice(0, 220) || null,
    est: messages.reduce((s, m) => s + estimateTokens(m.content), 0),
  };
}

const cases = [
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b",
  "allam-2-7b",
  "claude-haiku-5-5",
];

const out = {};
for (const modelId of cases) {
  const chat = makeChat(modelId);
  const next = createMessage("user", "Reply with exactly: ok");
  const packed = buildApiMessages(chat, next);
  out[modelId] = {
    packBudget: packed.contextMeta.packBudgetTokens,
    estPrompt: packed.contextMeta.estimatedPromptTokens,
    omitted: packed.contextMeta.omittedCount,
    packedMsgs: packed.contextMeta.messageCount,
    live: await live(modelId, packed.messages),
  };
}

console.log(JSON.stringify(out, null, 2));

const failed = Object.entries(out).filter(([, v]) => !v.live.ok);
if (failed.length) {
  console.error(
    "LIVE FAIL",
    failed.map(([id, v]) => [id, v.live.status, v.live.err])
  );
  process.exit(1);
}
console.log("LIVE OK");
