import { CORE_PROMPT, CORE_PROMPT_COMPACT } from "./core";
import { formsSkill } from "./forms";
import { navSkill } from "./nav";
import { placesSkill } from "./places";
import { uiSkill } from "./ui";
import { vizSkill } from "./viz";

/** Priority when capping: places > nav > forms > ui > viz */
export const SKILL_PACKS = [
  placesSkill,
  navSkill,
  formsSkill,
  uiSkill,
  vizSkill,
];

export { CORE_PROMPT, CORE_PROMPT_COMPACT };

export function composeSystemPrompt(skillIds = [], { compact = false } = {}) {
  const core = compact ? CORE_PROMPT_COMPACT : CORE_PROMPT;
  const wanted = new Set(skillIds);
  const bodies = SKILL_PACKS.filter(
    (pack) => wanted.has(pack.id) && String(pack.body || "").trim()
  ).map((pack) => pack.body);
  if (!bodies.length) return core;
  return `${core}\n\n${bodies.join("\n\n")}`;
}
