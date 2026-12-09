import { SKILL_PACKS } from "./index";

const PRIORITY = ["forms", "ui", "viz"];

/** Optional packs still use triggers + sticky fences (token cost / niche formats).
 *  places/nav are tools (show_places / show_nav) — no always-on skill prose. */
const OPTIONAL_IDS = new Set(["forms", "ui", "viz"]);

function lastAssistantContent(messages = []) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (
      message?.role === "assistant" &&
      typeof message.content === "string" &&
      !message.fenceInvalid &&
      !message.excludeFromContext
    ) {
      return message.content;
    }
  }
  return "";
}

function packHasStickyFence(pack, assistantText) {
  if (!assistantText) return false;
  if (pack.stickyFence && pack.stickyFence.test(assistantText)) return true;
  if (pack.fence && assistantText.includes(`\`\`\`${pack.fence}`)) return true;
  if (Array.isArray(pack.stickyFences)) {
    return pack.stickyFences.some((fence) =>
      assistantText.includes(`\`\`\`${fence}`)
    );
  }
  return false;
}

function looksLikeSkillFollowUp(userText) {
  const text = String(userText || "").trim();
  if (!text || text.length > 160) return false;
  return /\b(those|them|these|that one|the first|the second|the third|another|same|map|pins?|directions?|navigate|nav|hours?|website|closer|nearer|how far|which one|providers?)\b/i.test(
    text
  );
}

/**
 * @param {string} userText
 * @param {{ modelId?: string|null, messages?: Array<{role:string,content?:string}> }} [opts]
 * @returns {string[]} skill ids
 */
export function selectSkills(userText, { modelId = null, messages = [] } = {}) {
  const assistantText = lastAssistantContent(messages);
  const matched = new Set();

  for (const pack of SKILL_PACKS) {
    if (!OPTIONAL_IDS.has(pack.id)) continue;
    const sticky =
      packHasStickyFence(pack, assistantText) &&
      looksLikeSkillFollowUp(userText);
    const triggered = (pack.triggers || []).some((re) =>
      re.test(String(userText || ""))
    );
    if (sticky || triggered) matched.add(pack.id);
  }

  const unique = [...matched];
  unique.sort(
    (a, b) =>
      PRIORITY.indexOf(a) - PRIORITY.indexOf(b) || a.localeCompare(b)
  );

  const isSiri = modelId === "local_siri";
  const cap = isSiri ? 1 : 2;
  return unique.slice(0, cap);
}

/** Cheap guard so place lookups don't reuse stale "not found" memory. */
export function looksLikePlaceOrNav(userText) {
  const text = String(userText || "");
  if (!text.trim()) return false;
  if (
    /\b(?:not|n'?t|never|stop|don'?t)\b[\s\S]{0,48}\b(?:look(?:ing)?\s*up|search(?:ing)?|find(?:ing)?)\b[\s\S]{0,24}\b(?:places?|locations?|map)\b/i.test(
      text
    )
  ) {
    return false;
  }
  return /\b(directions?|navigat(?:e|ion)|route|how (?:do|to) (?:i )?get|drive|walking|transit|map(?:\s*pin)?s?|places?|locations?|nearby|nearest|restaurants?|cafes?|shops?|stores?|geocode|search_places|show_nav|where (?:is|are)|ho[ďd]\s+m[aeě]|zave[ďd]|naviguj|cest[ua]\s+do|wysad[zź]|zawie[zź]|poprowad[zź]|nawiguj|take me|drop me)\b/i.test(
    text
  );
}

export function hasPlaceNavFence(text) {
  return /```(?:nav|places?|map)\b/i.test(String(text || ""));
}
