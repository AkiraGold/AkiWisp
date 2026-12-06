import { SKILL_PACKS } from "./index";

const PRIORITY = ["places", "nav", "forms", "ui", "viz"];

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
  return /\b(those|them|these|that one|the first|the second|the third|more|another|else|also|same|map|pins?|directions?|navigate|hours?|phone|call|website|open|closer|nearer|how far|which one)\b/i.test(
    text
  );
}

function packTriggered(pack, userText) {
  const text = String(userText || "");
  return (pack.triggers || []).some((re) => re.test(text));
}

/**
 * @param {string} userText
 * @param {{ modelId?: string|null, messages?: Array<{role:string,content?:string}> }} [opts]
 * @returns {string[]} skill ids
 */
export function selectSkills(userText, { modelId = null, messages = [] } = {}) {
  const assistantText = lastAssistantContent(messages);
  const matched = [];

  for (const pack of SKILL_PACKS) {
    const sticky =
      packHasStickyFence(pack, assistantText) &&
      looksLikeSkillFollowUp(userText);
    if (packTriggered(pack, userText) || sticky) {
      matched.push(pack.id);
    }
  }

  const unique = [...new Set(matched)];
  unique.sort(
    (a, b) =>
      PRIORITY.indexOf(a) - PRIORITY.indexOf(b) || a.localeCompare(b)
  );

  const isSiri = modelId === "local_siri";
  const cap = isSiri ? 1 : 2;
  return unique.slice(0, cap);
}
