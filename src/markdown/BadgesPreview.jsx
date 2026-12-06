import { memo, useMemo } from "react";
import FenceFrame from "./FenceFrame";

const TONES = new Set(["ok", "warn", "danger", "info", "muted"]);

function str(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function normalizeTone(raw) {
  const tone = String(raw || "muted").trim().toLowerCase();
  if (TONES.has(tone)) return tone;
  if (["success", "green", "online", "good"].includes(tone)) return "ok";
  if (["warning", "yellow", "pending"].includes(tone)) return "warn";
  if (["error", "red", "offline", "bad"].includes(tone)) return "danger";
  if (["blue", "note"].includes(tone)) return "info";
  return "muted";
}

function parseBadgesPayload(source) {
  const data = JSON.parse(source);
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.badges)
        ? data.badges
        : null;
  if (!list?.length) throw new Error("Badges needs items");

  const items = list
    .map((raw) => {
      if (typeof raw === "string") {
        const label = str(raw);
        return label ? { label, tone: "muted" } : null;
      }
      if (!raw || typeof raw !== "object") return null;
      const label = str(raw.label ?? raw.name ?? raw.text ?? raw.status);
      if (!label) return null;
      return {
        label,
        tone: normalizeTone(raw.tone ?? raw.status ?? raw.kind),
      };
    })
    .filter(Boolean);

  if (!items.length) throw new Error("No valid badges");
  return {
    title: typeof data?.title === "string" ? data.title.trim() : "",
    items,
  };
}

function BadgesPreview({ source, language = "badges", defer = false }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true, data: parseBadgesPayload(source) };
    } catch (err) {
      return { ok: false, error: err?.message || "Invalid badges payload" };
    }
  }, [source]);

  if (defer) {
    return (
      <div className="code-block rich-fence">
        <div className="code-block__header">
          <span className="code-block__lang">{language}</span>
        </div>
        <div className="rich-fence__preview">
          <div className="rich-fence__loading">Badges when reply finishes…</div>
        </div>
      </div>
    );
  }

  if (!parsed.ok) {
    return (
      <FenceFrame language={language} source={source} error={parsed.error}>
        <div className="rich-fence__meta">Could not render badges.</div>
      </FenceFrame>
    );
  }

  const { title, items } = parsed.data;

  return (
    <FenceFrame language={language} source={source}>
      <div className="rich-badges">
        {title ? <div className="rich-badges__title">{title}</div> : null}
        <div className="rich-badges__row">
          {items.map((item) => (
            <span
              key={`${item.tone}-${item.label}`}
              className={`rich-badge rich-badge--${item.tone}`}
            >
              {item.label}
            </span>
          ))}
        </div>
      </div>
    </FenceFrame>
  );
}

export default memo(BadgesPreview);
