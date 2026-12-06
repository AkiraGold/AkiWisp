import { CORE_PROMPT } from "./core";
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

export { CORE_PROMPT };

export function composeSystemPrompt(skillIds = []) {
  const wanted = new Set(skillIds);
  const bodies = SKILL_PACKS.filter((pack) => wanted.has(pack.id)).map(
    (pack) => pack.body
  );
  if (!bodies.length) return CORE_PROMPT;
  return `${CORE_PROMPT}\n\n${bodies.join("\n\n")}`;
}
