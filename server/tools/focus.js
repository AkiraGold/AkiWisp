const CHUNK = 320;
const MAX_FOCUSED = 1_500;

function terms(focus) {
  const raw = String(focus || "").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}:.-]*/gu) || [];
  return [...new Set(raw.map((t) => t.replace(/[.:-]+$/, "")).filter((t) => t.length >= 2))];
}

/** Keep the passages of `text` that mention the `focus` terms (numbers weigh more). */
export function focusText(text, focus, maxChars = MAX_FOCUSED) {
  const body = String(text || "");
  const wanted = terms(focus);
  if (!wanted.length || body.length <= maxChars) return body;

  const chunks = [];
  for (let start = 0; start < body.length; start += CHUNK) {
    const from = Math.max(0, start - 60);
    const piece = body.slice(from, start + CHUNK + 60);
    const lower = piece.toLowerCase();
    let score = 0;
    for (const term of wanted) {
      if (lower.includes(term)) score += /\d/.test(term) ? 3 : 1;
    }
    if (score) chunks.push({ start, piece: piece.trim(), score });
  }
  if (!chunks.length) return body.slice(0, maxChars);

  const picked = [];
  let used = 0;
  for (const chunk of [...chunks].sort((a, b) => b.score - a.score || a.start - b.start)) {
    if (used + chunk.piece.length > maxChars) continue;
    picked.push(chunk);
    used += chunk.piece.length;
  }
  return picked
    .sort((a, b) => a.start - b.start)
    .map((chunk) => chunk.piece)
    .join(" … ");
}

export function applyFocus(result, focus) {
  if (!focus || !result?.ok || typeof result.text !== "string") return result;
  return { ...result, text: focusText(result.text, focus), focused: true };
}

/** Fetch the first `count` readable result pages and keep the passages that match `query`. */
export async function readTopResults(results, query, count, fetcher, maxChars = 500) {
  const candidates = (results || []).filter((item) => item?.url).slice(0, count + 2);
  const settled = await Promise.allSettled(candidates.map((item) => fetcher(item.url)));
  const pages = [];
  settled.forEach((outcome, index) => {
    if (pages.length >= count || outcome.status !== "fulfilled") return;
    const page = outcome.value;
    if (!page?.ok || typeof page.text !== "string" || !page.text.trim()) return;
    pages.push({
      title: candidates[index].title,
      url: candidates[index].url,
      excerpt: focusText(page.text, query, maxChars),
    });
  });
  return pages;
}
