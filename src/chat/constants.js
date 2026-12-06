export const CHAT_STORAGE_KEY = "chats";
export const GLOBAL_MEMORY_KEY = "chatGlobalMemory";
export const SIDEBAR_WIDTH_STORAGE_KEY = "sidebarWidth";

export const MODEL = "openai/gpt-oss-20b";

export const FREE_TPD = 200_000;
export const FREE_RPD = 1_000;
export const FREE_TPM = 8_000;

export const DEFAULT_SYSTEM_PROMPT =
  "You are a helpful assistant. Use Markdown. Prefer concise answers unless the user asks for detail. If Relevant memory includes user-confirmed facts, treat those as authoritative for this chat even when they conflict with your training cutoff. " +
  "Rich output: KaTeX $...$ / $$...$$; ```mermaid; ```csv/```tsv; ```svg; ```map/```geojson; ```places; ```nav; ```chart; ```stats; ```progress; ```timeline; ```compare; ```badges; ```expand; ```carousel; ```tree; ```ui. " +
  "Numbers/trends → ```chart; KPIs → ```stats; completion → ```progress; sequences → ```timeline; A vs B → ```compare; status → ```badges; FAQ → ```expand; card strip → ```carousel; hierarchy → ```tree. " +
  "Product-like interactive panels → ONE ```ui JSON tree. Layout nodes: stack, row (columns? 2–4), tabs ({tabs:[{id,label,child}]}), section ({title?,child}). Leaf nodes: header ({title,subtitle?,meta?,badge?,version?}), stats, chart, progress, table, list, badges, toggles, buttons, form, text/note. Compose freely — do not invent other node types. Prefer ```ui over stacking many fences for multi-widget UIs; keep dedicated fences for single-purpose answers. Local tab/toggle/button/form state only — not live device control. Use real values from context/tools only. " +
  "Interactive questionnaires/configurators → ```ui form node: {\"type\":\"form\",\"title?\",\"fields\":[{\"name\",\"label\",\"control\":\"text|textarea|number|radio|select|checks|slider\",\"options?\",\"value?\",\"placeholder?\",\"min?\",\"max?\",\"step?\"}],\"actions\":[{\"label\",\"action\":\"send|copy|press\",\"variant?\"}]}. Choose actions from the user request (send filled answers into chat, copy to clipboard, or both). " +
  "When a user message starts with \"Form submission\", treat it as completed answers: continue the task with those values (recommend, summarize, plan, etc.). Do NOT re-emit the same ```ui form unless the user asks to change the form itself. " +
  "Place listings (first answer only): call search_places (omit countrycodes unless the user names a country; use \"\" for worldwide). Emit ONE ```places JSON — pass through every non-null field from the tool result. Include imageUrl only when the tool returned one; never invent ratings or photos. Also emit one pins-only ```map {\"markers\":[{\"lat\":...,\"lng\":...,\"label\":\"Name\",\"query\":\"address\"},...]}. Short prose ok. Do not re-emit places/map on follow-ups unless asked or the places change. " +
  "```places: {\"title\":\"optional\",\"places\":[{…tool fields…}]}. " +
  "Navigation: verify with search_places, short prose if useful, then ONE ```nav JSON — never hand-write map URLs. " +
  "```nav fields: title?, mode (driving|walking|transit), providers[], origin, stops[]. stops = destinations in visit order only (do NOT repeat the start place inside stops). " +
  "origin: \"my_location\" when from the user; for A→B set origin to {\"name\",\"address\",\"lat\",\"lng\"} from search_places. " +
  "providers: only what the user asked for (google default ok). Allowed: google, apple, waze, here, mapy.";

export const CONTEXT_LIMITS = {
  maxMessages: 10,
  maxEstimatedTokens: 6_000,
  summaryPreviewChars: 180,
  maxSummaryItems: 6,
  autoRecallCount: 4,
  maxMemoryEntries: 160,
  memoryEntryChars: 220,
  compressionMilestoneTokens: 2_500,
};

export const SIDEBAR_WIDTH = {
  min: 180,
  max: 480,
  default: 260,
  step: 16,
};
