const PREVIEW_CHARS = 160;
const FENCE_RE = /```([^\n`]*)\n([\s\S]*?)```/g;

function previewValue(value) {
  if (value == null) return "";
  if (typeof value === "string") {
    const text = value.trim();
    return text.length > PREVIEW_CHARS
      ? `${text.slice(0, PREVIEW_CHARS - 1)}…`
      : text;
  }
  try {
    const text = JSON.stringify(value);
    return text.length > PREVIEW_CHARS
      ? `${text.slice(0, PREVIEW_CHARS - 1)}…`
      : text;
  } catch {
    return "";
  }
}

function parseArgs(raw) {
  if (raw == null) return undefined;
  if (typeof raw === "object") return raw;
  if (typeof raw !== "string") return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return { raw };
  }
}

function fenceTitle(lang, body) {
  const trimmed = String(body || "").trim();
  try {
    const data = JSON.parse(trimmed);
    if (data && typeof data === "object" && data.title != null) {
      const title = String(data.title).trim();
      if (title) return title.slice(0, 80);
    }
  } catch {}
  return lang || "fence";
}

export function normalizeParts(parts) {
  if (!Array.isArray(parts)) return [];
  const out = [];
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    if (part.type === "tool") {
      const name = String(part.name || "").trim();
      if (!name) continue;
      out.push({
        type: "tool",
        id: String(part.id || `${name}-${out.length}`),
        name,
        ...(part.args !== undefined ? { args: part.args } : {}),
        ...(part.resultPreview
          ? { resultPreview: String(part.resultPreview) }
          : {}),
        ...(typeof part.ok === "boolean" ? { ok: part.ok } : {}),
      });
      continue;
    }
    if (part.type === "fence") {
      const lang = String(part.lang || "text").trim().toLowerCase() || "text";
      const body = String(part.body || "");
      if (!body.trim()) continue;
      out.push({
        type: "fence",
        id: String(part.id || `fence-${lang}-${out.length}`),
        lang,
        title: String(part.title || fenceTitle(lang, body)).slice(0, 80),
        body,
      });
      continue;
    }
    if (part.type === "retrieval") {
      const text = String(part.text || "").trim();
      if (!text) continue;
      out.push({
        type: "retrieval",
        id: String(part.id || `memory-${out.length}`),
        text,
        ...(part.kind ? { kind: String(part.kind) } : {}),
        ...(part.chatTitle ? { chatTitle: String(part.chatTitle) } : {}),
        ...(part.age ? { age: String(part.age) } : {}),
        ...(typeof part.score === "number" ? { score: part.score } : {}),
      });
      continue;
    }
    if (part.type === "text") {
      const text = String(part.text || "");
      if (!text) continue;
      out.push({ type: "text", text });
    }
  }
  return out;
}

export function retrievalPartsFromHits(hits = []) {
  if (!Array.isArray(hits)) return [];
  return normalizeParts(
    hits.map((hit, index) => ({
      type: "retrieval",
      id: hit?.id || `memory-${index}`,
      text: hit?.text || "",
      kind: hit?.kind,
      chatTitle: hit?.chatTitle,
      age: hit?.age,
      score: hit?.score,
    }))
  );
}

export function toolPartsFromTrace(trace = []) {
  if (!Array.isArray(trace)) return [];
  return normalizeParts(
    trace.map((entry, index) => {
      const name = String(entry?.name || "tool").trim() || "tool";
      const result = entry?.result;
      const ok =
        result && typeof result === "object"
          ? result.ok !== false && !result.error
          : true;
      return {
        type: "tool",
        id: `${name}-${index}`,
        name,
        args: parseArgs(entry?.arguments),
        resultPreview: previewValue(
          result && typeof result === "object"
            ? result.error ||
                result.query ||
                result.text ||
                result.results ||
                result.places ||
                result
            : result
        ),
        ok,
      };
    })
  );
}

export function toolPartsFromToolsUsed(tools = []) {
  if (!Array.isArray(tools)) return [];
  const seenNames = new Set();
  const entries = [];
  for (const tool of tools) {
    if (typeof tool === "string") {
      const name = tool.trim();
      if (!name || seenNames.has(name)) continue;
      seenNames.add(name);
      entries.push({ name, result: { ok: true } });
      continue;
    }
    if (tool && typeof tool === "object") {
      entries.push({
        name: tool.name || "tool",
        arguments: tool.arguments ?? tool.args,
        result: tool.result ?? { ok: true },
      });
    }
  }
  return toolPartsFromTrace(entries);
}

export function fencePartsFromContent(content) {
  const text = String(content || "");
  const out = [];
  let match;
  FENCE_RE.lastIndex = 0;
  while ((match = FENCE_RE.exec(text)) !== null) {
    const lang =
      String(match[1] || "")
        .trim()
        .split(/\s+/)[0]
        .toLowerCase() || "text";
    const body = String(match[2] || "").replace(/\n$/, "");
    if (!body.trim()) continue;
    out.push({
      type: "fence",
      id: `fence-${lang}-${out.length}`,
      lang,
      title: fenceTitle(lang, body),
      body,
    });
  }
  return normalizeParts(out);
}

export function withFenceParts(parts, content) {
  const base = normalizeParts(parts).filter(
    (part) =>
      part.type === "tool" || part.type === "text" || part.type === "retrieval"
  );
  return normalizeParts([...base, ...fencePartsFromContent(content)]);
}

export function withMessageParts(parts, content, retrievalHits = []) {
  const toolsAndText = normalizeParts(parts).filter(
    (part) => part.type === "tool" || part.type === "text"
  );
  return normalizeParts([
    ...retrievalPartsFromHits(retrievalHits),
    ...toolsAndText,
    ...fencePartsFromContent(content),
  ]);
}

export function fenceArtifactsForMessage(message) {
  const stored = normalizeParts(message?.parts).filter(
    (part) => part.type === "fence"
  );
  if (stored.length) return stored;
  return fencePartsFromContent(message?.content);
}
