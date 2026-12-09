import { TOOL_DEFINITIONS, executeToolCall } from "../server/tools/index.js";

let failed = 0;
function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` ${detail}`}`);
  if (!ok) failed += 1;
}

const names = TOOL_DEFINITIONS.map((t) => t.function.name);
check("ask_helper is offered to cloud models", names.includes("ask_helper"));

const bad = await executeToolCall({ function: { name: "ask_helper", arguments: JSON.stringify({ task: "summarize", text: "" }) } });
check("tool call validates input", bad.ok === false, JSON.stringify(bad));

const offline = await executeToolCall({ function: { name: "ask_helper", arguments: JSON.stringify({ task: "summarize", text: "hello world" }) } });
check("offline helper does not throw", offline.ok === false && typeof offline.note === "string", JSON.stringify(offline));

process.exit(failed ? 1 : 0);
