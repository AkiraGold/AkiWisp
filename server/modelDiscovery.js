import {
  ANTHROPIC_MODELS,
  getAnthropicModel,
} from "./models/anthropicCatalog.js";
import {
  GROQ_MODELS,
  getGroqModel,
} from "./models/groqCatalog.js";
import {
  isOpenRouterBaseUrl,
  normalizeOpenAiBaseUrl,
  openAiCompatibleHeaders,
} from "./openaiCompatible.js";

const cache = new Map();
const CACHE_MS = 60_000;

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_MS) {
    cache.delete(key);
    return null;
  }
  return hit.models;
}

function cacheSet(key, models) {
  cache.set(key, { at: Date.now(), models });
  return models;
}

export function modelsUrlFromBase(baseUrl) {
  const chatUrl = normalizeOpenAiBaseUrl(baseUrl);
  if (chatUrl.endsWith("/chat/completions")) {
    return chatUrl.replace(/\/chat\/completions$/, "/models");
  }
  return `${String(baseUrl).replace(/\/+$/, "")}/models`;
}

const NON_CHAT_RE =
  /(whisper|tts|embed|moderation|guard|transcribe|realtime|vision-preview|dall-e|codec|rerank|speech)/i;

const NON_CHAT_TYPES = new Set([
  "embedding",
  "embeddings",
  "embed",
  "rerank",
  "image",
  "moderation",
  "audio",
  "tts",
  "asr",
  "transcription",
  "video",
]);

// Exact voice ids only — do not substring-match claude-fable-*.
const TTS_VOICE_IDS = new Set([
  "alloy",
  "ash",
  "ballad",
  "coral",
  "echo",
  "fable",
  "nova",
  "onyx",
  "sage",
  "shimmer",
  "verse",
  "marin",
  "cedar",
]);

const DATE_SUFFIX_RE = /(?:-latest|-\d{4}-\d{2}-\d{2}|-\d{8})$/i;

function looksLikeChatModel(id, label = "", entry = null) {
  const modelId = String(id || "").trim().toLowerCase();
  if (TTS_VOICE_IDS.has(modelId)) return false;

  const type = String(entry?.type || entry?.model_type || "").trim().toLowerCase();
  if (type && NON_CHAT_TYPES.has(type)) return false;
  if (type && ["chat", "language", "llm", "text"].includes(type)) return true;

  const outputs = entry?.architecture?.output_modalities;
  if (Array.isArray(outputs) && outputs.length > 0) {
    const normalized = outputs.map((item) => String(item).toLowerCase());
    if (!normalized.includes("text")) return false;
  }

  const text = `${id} ${label}`;
  if (NON_CHAT_RE.test(text)) return false;
  return true;
}

const BRAND_TOKENS = new Map([
  ["gpt", "GPT"],
  ["o1", "o1"],
  ["o3", "o3"],
  ["o4", "o4"],
  ["claude", "Claude"],
  ["llama", "Llama"],
  ["mixtral", "Mixtral"],
  ["gemma", "Gemma"],
  ["qwen", "Qwen"],
  ["deepseek", "DeepSeek"],
  ["mistral", "Mistral"],
  ["phi", "Phi"],
  ["gemini", "Gemini"],
  ["command", "Command"],
  ["whisper", "Whisper"],
  ["tts", "TTS"],
  ["oss", "OSS"],
]);

function stripOcPrefix(id) {
  let slug = String(id || "").trim();
  if (slug.startsWith("oc:")) {
    const idx = slug.indexOf(":", 3);
    slug = idx >= 0 ? slug.slice(idx + 1) : slug.slice(3);
  }
  return slug;
}

function titleToken(part) {
  const lower = part.toLowerCase();
  if (BRAND_TOKENS.has(lower)) return BRAND_TOKENS.get(lower);
  const moe = part.match(/^(\d+)x(\d+(?:\.\d+)?)b$/i);
  if (moe) return `${moe[1]}×${moe[2]}B`;
  if (/^\d+(?:\.\d+)?b$/i.test(part)) return `${part.slice(0, -1)}B`;
  if (/^\d+(?:\.\d+)?$/.test(part)) return part;
  const split = part.match(/^([a-zA-Z]+)(\d+(?:\.\d+)?)$/);
  if (split) {
    const brand =
      BRAND_TOKENS.get(split[1].toLowerCase()) ||
      split[1].charAt(0).toUpperCase() + split[1].slice(1);
    return `${brand} ${split[2]}`;
  }
  return part.charAt(0).toUpperCase() + part.slice(1);
}

export function humanizeModelLabel(id, preferred = "") {
  const rawId = String(id || "").trim();
  const hint = String(preferred || "").trim();
  if (hint && hint.toLowerCase() !== rawId.toLowerCase()) {
    if (/\s/.test(hint) || /[A-Z]/.test(hint)) return hint;
  }
  if (!rawId) return hint || "Model";

  // Ollama uses name:tag; only strip oc:endpoint:.
  let slug = stripOcPrefix(rawId);
  let tag = "";
  if (slug.includes(":")) {
    const cut = slug.lastIndexOf(":");
    tag = slug.slice(cut + 1);
    slug = slug.slice(0, cut);
  }
  if (slug.includes("/")) slug = slug.slice(slug.lastIndexOf("/") + 1);

  const parts = slug.split(/[-_]+/).filter(Boolean);
  const words = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    const lower = part.toLowerCase();
    if (lower === "gpt" && parts[i + 1]) {
      const next = parts[i + 1];
      words.push(
        /^\d/.test(next)
          ? `GPT-${next}`
          : /^[a-z]{2,5}$/i.test(next)
            ? `GPT-${next.toUpperCase()}`
            : `GPT-${titleToken(next)}`
      );
      i += 1;
      continue;
    }
    words.push(titleToken(part));
  }
  if (tag && tag.toLowerCase() !== "latest") {
    words.push(titleToken(tag));
  }
  // Don't glue decimals (qwen 2.5 0.5B).
  let label = words.join(" ");
  label = label.replace(/(?<!\.)\b(\d+)\s+(\d+)\b(?!\.)/g, "$1.$2");
  return label || rawId;
}

function parseCreated(entry) {
  const unix = Number(entry?.created);
  if (Number.isFinite(unix) && unix > 0) return unix;
  const raw =
    entry?.created_at || entry?.createdAt || entry?.release_date || null;
  if (raw == null || raw === "") return null;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return raw;
  const ms = Date.parse(String(raw));
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 1000);
}

export function inferOrgGroup(id) {
  const raw = stripOcPrefix(id);
  if (raw.includes(":")) return null;
  const slash = raw.indexOf("/");
  if (slash <= 0) return null;
  return raw.slice(0, slash).toLowerCase();
}

export function modelFamilyKey(id, { line } = {}) {
  const inferredLine = String(line || inferModelLine(id) || "")
    .trim()
    .toLowerCase();
  if (inferredLine && /claude|anthropic/i.test(String(id))) {
    const org = inferOrgGroup(id);
    return org ? `${org}:line:${inferredLine}` : `line:${inferredLine}`;
  }
  let key = stripOcPrefix(id).trim().toLowerCase();
  key = key.replace(/:free$/i, "").replace(/-free$/i, "");
  for (let i = 0; i < 3; i += 1) {
    const next = key.replace(DATE_SUFFIX_RE, "");
    if (next === key) break;
    key = next;
  }
  return key || String(id || "").trim().toLowerCase();
}

function lifecycleRank(lifecycle) {
  const value = String(lifecycle || "active").toLowerCase();
  if (value === "active") return 0;
  if (value === "deprecated") return 1;
  if (value === "retired") return 2;
  return 1;
}

const LINE_RANK = {
  mythos: 0,
  fable: 1,
  opus: 2,
  sonnet: 3,
  haiku: 4,
};

function lineRank(line) {
  if (!line) return 50;
  const rank = LINE_RANK[String(line).toLowerCase()];
  return Number.isFinite(rank) ? rank : 40;
}

export function modelSlug(id) {
  let slug = stripOcPrefix(id).toLowerCase();
  if (slug.includes("/") && slug.indexOf("/") < (slug.includes(":") ? slug.indexOf(":") : slug.length)) {
    slug = slug.slice(slug.lastIndexOf("/") + 1);
  } else if (slug.includes("/") && !slug.includes(":")) {
    slug = slug.slice(slug.lastIndexOf("/") + 1);
  }
  return slug;
}

export function inferModelLine(id) {
  const slug = modelSlug(id);
  for (const line of ["mythos", "fable", "opus", "sonnet", "haiku"]) {
    if (slug.includes(line)) return line;
  }
  return null;
}

function versionScore(id) {
  const slug = modelSlug(id);
  const match = slug.match(/(?:^|[-_])(\d+)(?:[.-](\d+))?/);
  if (!match) return 0;
  return Number(match[1]) * 1000 + Number(match[2] || 0);
}

export function inferParamBillions(id) {
  const slug = modelSlug(id);
  const moe = slug.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)b\b/i);
  if (moe) return Number(moe[1]) * Number(moe[2]);
  let best = 0;
  for (const match of slug.matchAll(/(\d+(?:\.\d+)?)b\b/gi)) {
    best = Math.max(best, Number(match[1]));
  }
  return best > 0 ? best : null;
}

export function sizeScore(model) {
  const params = inferParamBillions(model?.id);
  if (params != null) return params * 1_000_000;
  const slug = modelSlug(model?.id);
  if (/^o[1-9]/.test(slug) || /\breasoner\b/.test(slug)) return 800_000;
  if (/\b(nano|mini|tiny|small|instant|flash-lite)\b/.test(slug)) return 10;
  if (/\b(flash)\b/.test(slug)) return 50_000;
  if (/\b(large|xl|max|pro|ultra|versatile|premium|reasoner)\b/.test(slug)) {
    return 200_000;
  }
  const ctx = Number(model?.contextWindow);
  if (Number.isFinite(ctx) && ctx > 0) return Math.min(ctx, 200_000);
  return 1_000;
}

export function providerGroupLabel(provider, fallback = "") {
  const p = String(provider || "");
  if (p === "anthropic") return "Anthropic";
  if (p === "groq") return "Groq";
  if (p === "local_siri" || p.includes("siri")) return "Apple";
  if (String(fallback || "").trim()) return String(fallback).trim();
  if (p.startsWith("openai_compat:")) return "OpenAI-compatible";
  return p || "Other";
}

function groupSortKey(model) {
  if (model?.group) return String(model.group);
  return providerGroupLabel(model?.provider);
}

function providerRank(provider) {
  const p = String(provider || "");
  if (p === "anthropic") return 0;
  if (p === "groq") return 1;
  if (p.startsWith("openai_compat:")) return 2;
  if (p === "local_siri" || p.includes("siri")) return 9;
  return 5;
}

export function comparePickerModels(a, b) {
  if (Boolean(a?.default) !== Boolean(b?.default)) {
    return a?.default ? -1 : 1;
  }
  // Group by provider only in the chat picker (not during discovery).
  if (a?.provider || b?.provider) {
    const byProvider =
      providerRank(a?.provider) - providerRank(b?.provider) ||
      groupSortKey(a).localeCompare(groupSortKey(b));
    if (byProvider !== 0) return byProvider;
  }

  const aLine = a?.line || inferModelLine(a?.id);
  const bLine = b?.line || inferModelLine(b?.id);
  const byLine = lineRank(aLine) - lineRank(bLine);
  if (byLine !== 0) return byLine;
  if (aLine && bLine) {
    const byVersion = versionScore(b?.id) - versionScore(a?.id);
    if (byVersion !== 0) return byVersion;
  } else {
    const bySize = sizeScore(b) - sizeScore(a);
    if (bySize !== 0) return bySize;
  }
  if (a?.group && b?.group && a.group !== b.group) {
    const byOrg = String(a.group).localeCompare(String(b.group));
    if (byOrg !== 0) return byOrg;
  }
  if (a?.created != null && b?.created != null && a.created !== b.created) {
    return b.created - a.created;
  }
  return String(a?.label || a?.id || "").localeCompare(
    String(b?.label || b?.id || "")
  );
}

function newerModel(a, b) {
  const life = lifecycleRank(a.lifecycle) - lifecycleRank(b.lifecycle);
  if (life !== 0) return life < 0 ? a : b;
  if (a.created != null && b.created != null && a.created !== b.created) {
    return a.created > b.created ? a : b;
  }
  if (a.index !== b.index) return a.index < b.index ? a : b;
  if (a.created != null && b.created == null) return a;
  if (a.created == null && b.created != null) return b;
  return a;
}

export function keepLatestPerFamily(models) {
  const best = new Map();
  for (const row of Array.isArray(models) ? models : []) {
    const family = modelFamilyKey(row.id, { line: row.line });
    const prev = best.get(family);
    if (!prev) {
      best.set(family, row);
      continue;
    }
    best.set(family, newerModel(prev, row));
  }
  return [...best.values()];
}

function sortDiscovered(models) {
  return models.sort((a, b) => {
    if (a.chat !== b.chat) return a.chat ? -1 : 1;
    const life = lifecycleRank(a.lifecycle) - lifecycleRank(b.lifecycle);
    if (life !== 0) return life;
    return comparePickerModels(a, b) || a.index - b.index;
  });
}

export function normalizeDiscovered(entries) {
  const out = [];
  const seen = new Set();
  (Array.isArray(entries) ? entries : []).forEach((entry, index) => {
    const id = String(entry?.id || entry?.name || "").trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    const preferred = String(
      entry?.label ||
        entry?.display_name ||
        entry?.displayName ||
        entry?.name ||
        ""
    ).trim();
    const preferredUseful =
      preferred &&
      preferred.toLowerCase() !== id.toLowerCase() &&
      (/\s/.test(preferred) || /[A-Z]/.test(preferred))
        ? preferred
        : "";
    const label = humanizeModelLabel(id, preferredUseful || preferred);
    const line =
      String(entry?.line || inferModelLine(id) || "")
        .trim()
        .toLowerCase() || null;
    const lifecycle =
      String(entry?.lifecycle || "").trim().toLowerCase() || null;
    const contextWindow = Number(
      entry?.context_window ??
        entry?.context_length ??
        entry?.max_context ??
        entry?.top_provider?.context_length
    );
    out.push({
      id,
      label,
      created: parseCreated(entry),
      chat: looksLikeChatModel(id, label, entry),
      line,
      lifecycle,
      group: inferOrgGroup(id),
      contextWindow:
        Number.isFinite(contextWindow) && contextWindow > 0
          ? contextWindow
          : null,
      index,
    });
  });
  return sortDiscovered(keepLatestPerFamily(out));
}

export function suggestedModelIds(models, { limit = 0 } = {}) {
  const chat = (Array.isArray(models) ? models : []).filter((row) => row.chat);
  if (!limit || limit < 0) return [];
  return chat.slice(0, limit).map((row) => row.id);
}

export async function discoverOpenAiCompatibleModels({
  baseUrl,
  apiKey,
  cacheKey,
} = {}) {
  const key = String(apiKey || "").trim();
  const url = modelsUrlFromBase(baseUrl);
  const memo = cacheKey || `${url}::${key.slice(0, 8)}`;
  const cached = cacheGet(memo);
  if (cached) return cached;

  const headers =
    key && key !== "ollama-local"
      ? openAiCompatibleHeaders(baseUrl, key)
      : { "Content-Type": "application/json" };
  if (isOpenRouterBaseUrl(baseUrl) && (!key || key === "ollama-local")) {
    Object.assign(headers, {
      "HTTP-Referer":
        process.env.BETTER_AUTH_URL || "http://localhost:5173",
      "X-OpenRouter-Title": "AkiWisp",
    });
  }

  const response = await fetch(url, { method: "GET", headers });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw Object.assign(
      new Error(
        text || `Could not list models (${response.status}) from ${url}`
      ),
      { status: response.status === 401 ? 401 : 502 }
    );
  }
  const data = await response.json().catch(() => ({}));
  const rows = Array.isArray(data?.data)
    ? data.data
    : Array.isArray(data?.models)
      ? data.models
      : Array.isArray(data)
        ? data
        : [];
  return cacheSet(memo, normalizeDiscovered(rows));
}

export async function discoverAnthropicModels(apiKey) {
  const key = String(apiKey || "").trim();
  if (!key) throw Object.assign(new Error("API key required"), { status: 400 });
  const memo = `anthropic::${key.slice(0, 8)}`;
  const cached = cacheGet(memo);
  if (cached) return cached;

  const response = await fetch(
    "https://api.anthropic.com/v1/models?limit=1000",
    {
      method: "GET",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2026-10-21",
      },
    }
  );
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw Object.assign(
      new Error(text || `Anthropic model list failed (${response.status})`),
      { status: response.status === 401 ? 401 : 502 }
    );
  }
  const data = await response.json().catch(() => ({}));
  const rows = Array.isArray(data?.data) ? data.data : [];
  return cacheSet(memo, normalizeDiscovered(rows));
}

export function grantModelsFromDiscovery(discovered, { catalogGet, fallback }) {
  const list = Array.isArray(discovered) ? discovered : [];
  if (!list.length) return fallback || [];
  return list.map((row) => {
    const known = catalogGet?.(row.id);
    if (known) return known;
    return {
      id: row.id,
      label: row.label || row.id,
      default: false,
      tools: true,
    };
  });
}

export function groqGrantModelsFromDiscovery(discovered) {
  return grantModelsFromDiscovery(discovered, {
    catalogGet: getGroqModel,
    fallback: GROQ_MODELS,
  });
}

export function anthropicGrantModelsFromDiscovery(discovered) {
  return grantModelsFromDiscovery(discovered, {
    catalogGet: getAnthropicModel,
    fallback: ANTHROPIC_MODELS,
  });
}
