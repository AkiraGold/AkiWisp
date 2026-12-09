import { applyFocus, focusText, readTopResults } from "../server/tools/focus.js";

let failed = 0;
function check(label, ok) {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) failed += 1;
}

const filler = "Lorem ipsum dolor sit amet about epochs and time zones. ".repeat(80);
const page = `${filler} The Unix timestamp 1900000000 is Sunday, 17 March 2030 17:46:40 UTC. ${filler}`;

const out = focusText(page, "1900000000");
check("keeps the passage with the value", out.includes("17 March 2030 17:46:40"));
check("drops boilerplate", out.length < 1600 && out.length < page.length);
check("short pages are untouched", focusText("short text", "x") === "short text");
check("no match falls back to page start", focusText(page, "zzzz9999").startsWith("Lorem"));
check("no focus is a no-op", applyFocus({ ok: true, text: page }, "").text === page);
check("failed fetches pass through", applyFocus({ ok: false, error: "x" }, "a").error === "x");
check("applyFocus marks result", applyFocus({ ok: true, text: page }, "1900000000").focused === true);

const results = [
  { title: "A", url: "https://a.test" },
  { title: "B", url: "https://b.test" },
  { title: "C", url: "https://c.test" },
  { title: "D", url: "https://d.test" },
];
const pages = {
  "https://a.test": { ok: false, error: "403" },
  "https://b.test": { ok: true, text: page },
  "https://c.test": { ok: true, text: "short page about 1900000000" },
  "https://d.test": { ok: true, text: "never read" },
};
const read = await readTopResults(results, "1900000000", 2, async (url) => pages[url]);
check("skips failed pages and returns N", read.length === 2 && read[0].url === "https://b.test");
check("excerpts are focused", read[0].excerpt.includes("17 March 2030") && read[0].excerpt.length <= 520);
check("rejected fetches are ignored", (await readTopResults(results, "x", 1, async () => { throw new Error("boom"); })).length === 0);

process.exit(failed ? 1 : 0);
