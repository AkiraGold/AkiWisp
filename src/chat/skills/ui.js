export const uiSkill = {
  id: "ui",
  fence: "ui",
  triggers: [
    /\b(dashboard|interactive (?:panel|ui)|widget|tabs?|toggles?|carousel|configurator)\b/i,
    /```ui\b/i,
  ],
  body:
    "Product-like interactive panels → ONE ```ui JSON tree. Layout nodes: stack, row (columns? 2–4), tabs ({tabs:[{id,label,child}]}), section ({title?,child}). " +
    "Leaf nodes: header ({title,subtitle?,meta?,badge?,version?}), stats, chart, progress, table, list, badges, toggles, buttons, form, text/note. " +
    "Compose freely — do not invent other node types. Prefer ```ui over stacking many fences for multi-widget UIs; keep dedicated fences for single-purpose answers. " +
    "Local tab/toggle/button/form state only — not live device control. Use real values from context/tools only.",
};
