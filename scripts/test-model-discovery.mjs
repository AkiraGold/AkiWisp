import {
  comparePickerModels,
  humanizeModelLabel,
  inferParamBillions,
  normalizeDiscovered,
  providerGroupLabel,
} from "../server/modelDiscovery.js";

function assert(condition, message) {
  if (!condition) throw new Error(message || "assertion failed");
}

function ids(models) {
  return models.map((row) => row.id);
}

function chatIds(models) {
  return ids(models.filter((row) => row.chat));
}

const anthropic = normalizeDiscovered([
  {
    id: "claude-sonnet-5-5",
    display_name: "Claude Sonnet 5.5",
    created_at: "2026-09-28T00:00:00Z",
    line: "sonnet",
    lifecycle: "active",
  },
  {
    id: "claude-opus-5-5",
    display_name: "Claude Opus 5.5",
    created_at: "2026-09-21T00:00:00Z",
    line: "opus",
    lifecycle: "active",
  },
  {
    id: "claude-fable-5-2",
    display_name: "Claude Fable 5.2",
    created_at: "2026-11-01T00:00:00Z",
    line: "fable",
    lifecycle: "active",
  },
  {
    id: "claude-haiku-5-5",
    display_name: "Claude Haiku 5.5",
    created_at: "2026-10-01T00:00:00Z",
    line: "haiku",
    lifecycle: "active",
  },
  {
    id: "claude-opus-4-1-20250805",
    display_name: "Claude Opus 4.1",
    created_at: "2025-08-05T00:00:00Z",
    line: "opus",
    lifecycle: "deprecated",
  },
]);
assert(
  chatIds(anthropic).join() ===
    "claude-fable-5-2,claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5",
  "anthropic ladder + latest-per-line"
);

const groq = normalizeDiscovered([
  { id: "llama-3.1-8b-instant", context_window: 131072 },
  { id: "openai/gpt-oss-120b" },
  { id: "openai/gpt-oss-20b" },
  { id: "qwen/qwen3.8-27b" },
  { id: "whisper-large-v3" },
  { id: "llama-3.3-70b-versatile" },
]);
assert(
  chatIds(groq).join() ===
    "openai/gpt-oss-120b,llama-3.3-70b-versatile,qwen/qwen3.8-27b,openai/gpt-oss-20b,llama-3.1-8b-instant",
  "groq size order"
);
assert(
  groq.some((row) => row.id === "whisper-large-v3" && row.chat === false),
  "groq filters whisper"
);

const openai = normalizeDiscovered([
  { id: "gpt-4o" },
  { id: "gpt-4o-mini" },
  { id: "gpt-4o-2024-08-06" },
  { id: "o1" },
  { id: "dall-e-3" },
  { id: "fable" },
  { id: "text-embedding-3-large" },
]);
assert(chatIds(openai).includes("gpt-4o"), "keeps gpt-4o");
assert(!chatIds(openai).includes("gpt-4o-2024-08-06"), "collapses dated gpt-4o");
assert(!chatIds(openai).includes("fable"), "tts voice fable is non-chat");
assert(!chatIds(openai).includes("dall-e-3"), "dall-e non-chat");
assert(
  humanizeModelLabel("claude-fable-5-2") === "Claude Fable 5.2",
  "claude-fable stays chat-named"
);

const openrouter = normalizeDiscovered([
  {
    id: "anthropic/claude-opus-4.5",
    name: "Anthropic: Claude Opus 4.5",
    architecture: { output_modalities: ["text"] },
  },
  {
    id: "anthropic/claude-sonnet-4.5",
    name: "Anthropic: Claude Sonnet 4.5",
    architecture: { output_modalities: ["text"] },
  },
  {
    id: "meta-llama/llama-3.3-70b-instruct",
    name: "Meta: Llama 3.3 70B",
    architecture: { output_modalities: ["text"] },
  },
  {
    id: "meta-llama/llama-3.1-8b-instruct",
    name: "Meta: Llama 3.1 8B",
    architecture: { output_modalities: ["text"] },
  },
  {
    id: "black-forest-labs/flux-1",
    name: "FLUX.1",
    architecture: { output_modalities: ["image"] },
  },
]);
assert(
  openrouter.find((row) => row.id.includes("opus"))?.label ===
    "Anthropic: Claude Opus 4.5",
  "openrouter keeps display name"
);
assert(
  !chatIds(openrouter).some((id) => id.includes("flux")),
  "openrouter drops image-only"
);

const together = normalizeDiscovered([
  {
    id: "meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo",
    type: "chat",
    display_name: "Llama 3.1 70B Instruct Turbo",
  },
  {
    id: "meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo",
    type: "chat",
    display_name: "Llama 3.1 8B Instruct Turbo",
  },
  { id: "BAAI/bge-large-en-v1.5", type: "embedding" },
]);
assert(chatIds(together).length === 2, "together type=chat only");
assert(chatIds(together)[0].includes("70B"), "together larger first");

const ollama = normalizeDiscovered([
  { id: "nomic-embed-text:latest" },
  { id: "llama3.1:8b" },
  { id: "llama3.1:70b" },
  { id: "qwen2.5:0.5b" },
  { id: "mixtral:8x7b" },
  { id: "mistral:latest" },
]);
assert(
  humanizeModelLabel("llama3.1:8b") === "Llama 3.1 8B",
  "ollama name:tag label"
);
assert(inferParamBillions("mixtral:8x7b") === 56, "moe size");
assert(
  chatIds(ollama)[0] === "llama3.1:70b" && chatIds(ollama)[1] === "mixtral:8x7b",
  "ollama size order"
);
assert(
  ollama.some((row) => row.id.startsWith("nomic") && row.chat === false),
  "ollama embed filtered"
);

const deepseek = normalizeDiscovered([
  { id: "deepseek-chat" },
  { id: "deepseek-reasoner" },
]);
assert(chatIds(deepseek)[0] === "deepseek-reasoner", "deepseek reasoner first");

const picker = [
  ...anthropic
    .filter((row) => row.chat)
    .map((row) => ({ ...row, provider: "anthropic", group: "Anthropic" })),
  ...groq
    .filter((row) => row.chat)
    .map((row) => ({ ...row, provider: "groq", group: "Groq" })),
  ...ollama
    .filter((row) => row.chat)
    .slice(0, 2)
    .map((row) => ({
      ...row,
      provider: "openai_compat:local",
      group: "Ollama",
    })),
].sort(comparePickerModels);

assert(picker[0].group === "Anthropic", "picker groups anthropic first");
assert(
  picker.find((row) => row.group === "Groq"),
  "picker includes groq"
);
assert(picker.at(-1).group === "Ollama", "picker groups ollama last");
assert(
  providerGroupLabel("openai_compat:1", "OpenRouter") === "OpenRouter",
  "endpoint group label"
);

console.log({
  anthropic: chatIds(anthropic),
  groq: chatIds(groq),
  openai: chatIds(openai),
  openrouter: chatIds(openrouter),
  together: chatIds(together),
  ollama: chatIds(ollama),
  deepseek: chatIds(deepseek),
  pickerGroups: [...new Set(picker.map((row) => row.group))],
});
console.log("OK");
