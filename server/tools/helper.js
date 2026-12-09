import { bridgeChatCompletion } from "../bridge/client.js";

export const HELPER_TASKS = {
  summarize:
    "Summarize the text in at most 5 short bullet points. Keep facts, numbers and names exactly as written. Reply in the language of the text.",
  rewrite:
    "Rewrite the text as requested. Keep its meaning and facts. Reply with the rewritten text only.",
  extract:
    "Extract the items requested from the text as a plain list, one per line. Use only what the text says; reply 'none' if nothing matches.",
};

const MAX_INPUT_CHARS = 12_000;
const MAX_OUTPUT_TOKENS = 700;

const GUARD =
  "Never describe yourself or your origin. Do not add facts, opinions or sentences that are not in the text.";

const SELF_REFERENCE_RE =
  /\b(I am|I'm|as an AI|foundation model|language model|developed by Apple|created by Apple|Apple Intelligence)\b/i;

export function stripSelfReferences(output, sourceText) {
  const source = String(sourceText || "");
  return String(output || "")
    .split("\n")
    .filter((line) => !SELF_REFERENCE_RE.test(line) || SELF_REFERENCE_RE.test(source))
    .join("\n")
    .trim();
}

export function buildHelperMessages({ task, text, instructions }) {
  const system = `${HELPER_TASKS[task]} ${GUARD} ${instructions ? `Extra instructions: ${instructions}` : ""}`.trim();
  return [
    { role: "system", content: system },
    { role: "user", content: String(text).slice(0, MAX_INPUT_CHARS) },
  ];
}

/** Cheap on-device subagent. Cloud models call it; the user never talks to it directly. */
export async function runHelper(args = {}, { complete = bridgeChatCompletion } = {}) {
  const task = String(args.task || "").trim();
  const text = String(args.text || "");
  if (!HELPER_TASKS[task]) {
    return { ok: false, error: `task must be one of: ${Object.keys(HELPER_TASKS).join(", ")}` };
  }
  if (!text.trim()) return { ok: false, error: "text required" };
  try {
    const { data } = await complete(
      buildHelperMessages({ task, text, instructions: String(args.instructions || "").slice(0, 300) }),
      { enable_tools: false, max_tokens: MAX_OUTPUT_TOKENS }
    );
    const output = stripSelfReferences(data?.choices?.[0]?.message?.content, text);
    if (!output) return { ok: false, error: "helper returned nothing" };
    return { ok: true, task, text: output, via: "apple_helper" };
  } catch (error) {
    return {
      ok: false,
      error: error?.code === "bridge_offline" ? "helper_unavailable" : String(error?.message || error),
      note: "Do this task yourself instead.",
    };
  }
}
