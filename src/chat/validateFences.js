import { parseChartPayload } from "../markdown/chartData";
import { parseMapPayload } from "../markdown/MapPreview";
import { parseNavPayload } from "../markdown/navLinks";
import { parsePlacesPayload } from "../markdown/placesCards";
import { parseUiTree } from "../markdown/uiTree";

export const MAX_FENCE_RETRIES = 2;

const FENCE_RE = /```([^\n`]*)\n([\s\S]*?)```/g;

const VALIDATORS = {
  places: (body) => parsePlacesPayload(body),
  place: (body) => parsePlacesPayload(body),
  map: (body) => parseMapPayload(body),
  nav: (body) => parseNavPayload(body),
  navigate: (body) => parseNavPayload(body),
  navigation: (body) => parseNavPayload(body),
  ui: (body) => parseUiTree(body),
  form: (body) => parseUiTree(body),
  forms: (body) => parseUiTree(body),
  chart: (body) => parseChartPayload(body),
  charts: (body) => parseChartPayload(body),
};

function normalizeLang(raw) {
  return String(raw || "")
    .trim()
    .split(/\s+/)[0]
    .toLowerCase();
}

export function validateRichFences(content) {
  const text = String(content || "");
  const errors = [];
  let match;
  FENCE_RE.lastIndex = 0;
  while ((match = FENCE_RE.exec(text)) !== null) {
    const lang = normalizeLang(match[1]);
    const validator = VALIDATORS[lang];
    if (!validator) continue;
    try {
      validator(match[2].trim());
    } catch (err) {
      errors.push({
        lang,
        message: err?.message || "Invalid fence payload",
      });
    }
  }
  return { ok: errors.length === 0, errors };
}

export function formatFenceRepairPrompt(errors) {
  const lines = (errors || [])
    .map((e) => `- \`\`\`${e.lang}: ${e.message}`)
    .join("\n");
  return (
    "Your previous reply had rich fence JSON our UI could not parse:\n" +
    `${lines}\n\n` +
    "Reply again with valid ```places / ```map / ```nav / ```ui / ```chart JSON " +
    "(same meaning). One short prose lead-in is ok. Do not explain the JSON error."
  );
}

export function isContextMessage(message) {
  if (!message) return false;
  if (message.excludeFromContext || message.fenceInvalid) return false;
  return message.role === "user" || message.role === "assistant";
}
