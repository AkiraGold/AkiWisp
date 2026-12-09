import { buildHelperMessages, runHelper } from "../server/tools/helper.js";

let failed = 0;
function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` ${detail}`}`);
  if (!ok) failed += 1;
}

const seen = [];
const fakeBridge = async (messages, opts) => {
  seen.push({ messages, opts });
  return { data: { choices: [{ message: { content: "- point one\n- point two" } }] } };
};

const r = await runHelper({ task: "summarize", text: "Long text about Brno." }, { complete: fakeBridge });
check("returns helper output", r.ok && r.text.includes("point one") && r.via === "apple_helper", JSON.stringify(r));
check("tools are disabled for the helper", seen[0].opts.enable_tools === false);
check("system prompt is the task prompt", seen[0].messages[0].content.startsWith("Summarize"));
check("user text is passed through", seen[0].messages[1].content === "Long text about Brno.");

const bad = await runHelper({ task: "write poems", text: "x" }, { complete: fakeBridge });
check("unknown task rejected", bad.ok === false && /task must be/.test(bad.error));

check("empty text rejected", (await runHelper({ task: "rewrite", text: "  " }, { complete: fakeBridge })).ok === false);

const offline = await runHelper({ task: "extract", text: "x" }, {
  complete: async () => { throw Object.assign(new Error("Siri bridge offline"), { code: "bridge_offline" }); },
});
check("offline bridge tells the model to do it itself", offline.error === "helper_unavailable" && /yourself/.test(offline.note));

const long = buildHelperMessages({ task: "rewrite", text: "a".repeat(50_000) });
check("input is capped", long[1].content.length === 12_000);

const instr = buildHelperMessages({ task: "extract", text: "x", instructions: "only emails" });
check("instructions appended", instr[0].content.includes("Extra instructions: only emails"));

process.exit(failed ? 1 : 0);
