import { buildApiMessages } from "../src/chat/context.js";
import {
  toolPartsFromTrace,
  toolPartsFromToolsUsed,
  normalizeParts,
  fencePartsFromContent,
  withFenceParts,
  withMessageParts,
  retrievalPartsFromHits,
  fenceArtifactsForMessage,
} from "../src/chat/parts.js";
import { createChat, createMessage, normalizeChat } from "../src/chat/storage.js";

const trace = [
  {
    name: "search_places",
    arguments: JSON.stringify({ query: "Subway Brno" }),
    result: { ok: true, query: "Subway Brno", places: [{ name: "Subway" }] },
  },
  {
    name: "web_search",
    arguments: '{"query":"news"}',
    result: { ok: false, error: "rate limited" },
  },
];

const parts = toolPartsFromTrace(trace);
const okShape =
  parts.length === 2 &&
  parts[0].type === "tool" &&
  parts[0].name === "search_places" &&
  parts[0].ok === true &&
  /Subway Brno/.test(parts[0].resultPreview || "") &&
  parts[1].ok === false;

const chat = createChat(0, { modelId: "openai/gpt-oss-20b" });
chat.messages = [
  createMessage("user", "find Subway in Brno"),
  createMessage("assistant", "Found a Subway.", { parts }),
];
const normalized = normalizeChat(chat);
const keptParts = normalized.messages.find((m) => m.role === "assistant")?.parts;
const roundTrip = Array.isArray(keptParts) && keptParts.length === 2;

const packed = buildApiMessages(
  normalized,
  createMessage("user", "thanks")
);
const packingIgnoresParts = packed.messages.every(
  (message) => message.parts === undefined
);
const packingHasContent = packed.messages.some((message) =>
  /Found a Subway/.test(message.content || "")
);

const junk = normalizeParts([{ type: "tool" }, { type: "text", text: "" }, null]);
const junkEmpty = junk.length === 0;

const siriParts = toolPartsFromToolsUsed([
  "search_places",
  "search_places",
  { name: "web_search", result: { ok: false, error: "offline" } },
]);
const siriOk =
  siriParts.length === 2 &&
  siriParts[0].name === "search_places" &&
  siriParts[0].ok === true &&
  siriParts[1].name === "web_search" &&
  siriParts[1].ok === false;

const fencedContent =
  'Here:\n\n```places\n{"title":"Cafes","places":[{"name":"A"}]}\n```\n\n```map\n{"markers":[]}\n```\n';
const fences = fencePartsFromContent(fencedContent);
const fenceOk =
  fences.length === 2 &&
  fences[0].lang === "places" &&
  fences[0].title === "Cafes" &&
  fences[1].lang === "map";
const merged = withFenceParts(parts, fencedContent);
const mergedOk =
  merged.filter((p) => p.type === "tool").length === 2 &&
  merged.filter((p) => p.type === "fence").length === 2;
const legacyMsg = createMessage("assistant", fencedContent);
const legacyOk = fenceArtifactsForMessage(legacyMsg).length === 2;

const retrieval = retrievalPartsFromHits([
  { id: "m1", text: "Favorite color is cerulean", kind: "fact", chatTitle: "Colors", score: 4.2 },
]);
const withRetrieval = withMessageParts(parts, fencedContent, [
  { id: "m1", text: "Favorite color is cerulean", kind: "fact", chatTitle: "Colors", score: 4.2 },
]);
const retrievalOk =
  retrieval.length === 1 &&
  retrieval[0].type === "retrieval" &&
  withRetrieval.some((p) => p.type === "retrieval") &&
  withRetrieval.filter((p) => p.type === "tool").length === 2 &&
  withRetrieval.filter((p) => p.type === "fence").length === 2;

console.log({
  okShape,
  roundTrip,
  packingIgnoresParts,
  packingHasContent,
  junkEmpty,
  siriOk,
  fenceOk,
  mergedOk,
  legacyOk,
  retrievalOk,
  parts,
  siriParts,
  fences,
  withRetrieval,
});

if (
  !(
    okShape &&
    roundTrip &&
    packingIgnoresParts &&
    packingHasContent &&
    junkEmpty &&
    siriOk &&
    fenceOk &&
    mergedOk &&
    legacyOk &&
    retrievalOk
  )
) {
  process.exit(1);
}
console.log("OK");
