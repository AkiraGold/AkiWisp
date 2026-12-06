const MAX_TURN_CHARS = 1_200;
const MAX_HISTORY_TURNS = 6;
const MAX_SYSTEM_CHARS = 2_500;

/** Legacy mega-prompt markers — strip if an old chat still stored it as system. */
const FAT_PROMPT_MARKERS = [
  "Product-like interactive panels",
  "Interactive questionnaires/configurators",
  "Rich output: KaTeX",
];

function truncate(text, max = MAX_TURN_CHARS) {
  const raw = String(text || "");
  if (raw.length <= max) return raw;
  return `${raw.slice(0, max - 1)}…`;
}

function looksFatSystem(content) {
  const text = String(content || "");
  if (text.length > MAX_SYSTEM_CHARS) return true;
  const hits = FAT_PROMPT_MARKERS.filter((marker) => text.includes(marker));
  return hits.length >= 2;
}

/** Slim messages for the Apple bridge; strip legacy fat system prompts. */
export function toBridgeMessages(messages) {
  const systems = [];
  const turns = [];

  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    const role = message.role;

    if (role === "system") {
      const content =
        typeof message.content === "string"
          ? message.content
          : message.content == null
            ? ""
            : String(message.content);
      if (content.trim()) systems.push(content);
      continue;
    }

    if (role === "assistant") {
      if (Array.isArray(message.tool_calls) && message.tool_calls.length) {
        turns.push({
          role: "assistant",
          content: truncate(`Tool calls: ${JSON.stringify(message.tool_calls)}`),
        });
      } else {
        turns.push({
          role: "assistant",
          content: truncate(
            typeof message.content === "string"
              ? message.content
              : message.content == null
                ? ""
                : String(message.content)
          ),
        });
      }
      continue;
    }

    if (role === "tool") {
      turns.push({
        role: "user",
        content: truncate(
          `Tool result (${message.tool_call_id || "tool"}): ${
            typeof message.content === "string"
              ? message.content
              : JSON.stringify(message.content ?? null)
          }`
        ),
      });
      continue;
    }

    if (role === "user") {
      turns.push({
        role: "user",
        content: truncate(
          typeof message.content === "string"
            ? message.content
            : message.content == null
              ? ""
              : String(message.content)
        ),
      });
    }
  }

  const recent = turns.slice(-MAX_HISTORY_TURNS);
  const joined = systems.join("\n\n").trim();
  let system = joined;
  if (!system || looksFatSystem(system)) {
    system =
      "You are a helpful assistant. Use Markdown. Prefer concise answers. " +
      "Prefer tools over inventing facts or places. " +
      "Confirmed memory facts are authoritative.";
    const memoryBit = joined.match(
      /Relevant memory[\s\S]{0,800}|When Relevant memory[\s\S]{0,400}/i
    );
    if (memoryBit?.[0]) {
      system = `${system}\n\n${memoryBit[0].trim()}`;
    }
  }

  return [{ role: "system", content: truncate(system, MAX_SYSTEM_CHARS) }, ...recent];
}
