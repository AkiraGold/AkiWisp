import { memo, useMemo } from "react";
import { deltaToneClass } from "./deltaTone";
import FenceFrame from "./FenceFrame";

function str(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function parseStatsPayload(source, kind) {
  const data = JSON.parse(source);
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.stats)
        ? data.stats
        : Array.isArray(data?.bars)
          ? data.bars
          : null;
  if (!list?.length) throw new Error(`${kind} needs an items array`);

  const items = list
    .map((raw) => {
      if (!raw || typeof raw !== "object") return null;
      const label = str(raw.label ?? raw.name ?? raw.title);
      if (kind === "progress") {
        const value = num(raw.value ?? raw.current ?? raw.pct ?? raw.percent);
        if (value == null || !label) return null;
        const max = num(raw.max) ?? 100;
        const pct = Math.max(0, Math.min(100, (value / (max || 1)) * 100));
        return { label, value, max, pct, display: str(raw.display) };
      }
      const value = str(raw.value ?? raw.v);
      if (!label || value == null) return null;
      return {
        label,
        value,
        delta: str(raw.delta ?? raw.change),
        tone: str(raw.tone ?? raw.deltaTone ?? raw.delta_tone),
      };
    })
    .filter(Boolean);

  if (!items.length) throw new Error(`No valid ${kind} items`);
  return {
    title: typeof data?.title === "string" ? data.title.trim() : "",
    items,
  };
}

function StatsPreview({ source, language = "stats", defer = false }) {
  const kind = language === "progress" ? "progress" : "stats";
  const parsed = useMemo(() => {
    try {
      return { ok: true, data: parseStatsPayload(source, kind) };
    } catch (err) {
      return { ok: false, error: err?.message || `Invalid ${kind} payload` };
    }
  }, [source, kind]);

  if (defer) {
    return (
      <div className="code-block rich-fence">
        <div className="code-block__header">
          <span className="code-block__lang">{language}</span>
        </div>
        <div className="rich-fence__preview">
          <div className="rich-fence__loading">
            {kind === "progress" ? "Progress" : "Stats"} when reply finishes…
          </div>
        </div>
      </div>
    );
  }

  if (!parsed.ok) {
    return (
      <FenceFrame language={language} source={source} error={parsed.error}>
        <div className="rich-fence__meta">Could not render {kind}.</div>
      </FenceFrame>
    );
  }

  const { title, items } = parsed.data;

  return (
    <FenceFrame language={language} source={source}>
      <div className={`rich-${kind}`}>
        {title ? <div className={`rich-${kind}__title`}>{title}</div> : null}
        {kind === "stats" ? (
          <div className="rich-stats__row">
            {items.map((item) => (
              <div key={item.label} className="rich-stats__item">
                <div className="rich-stats__label">{item.label}</div>
                <div className="rich-stats__value">{item.value}</div>
                {item.delta ? (
                  <div
                    className={`rich-stats__delta ${deltaToneClass(
                      item.delta,
                      item.label,
                      item.tone
                    )}`.trim()}
                  >
                    {item.delta}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <div className="rich-progress__list">
            {items.map((item) => (
              <div key={item.label} className="rich-progress__item">
                <div className="rich-progress__head">
                  <span>{item.label}</span>
                  <span className="rich-progress__val">
                    {item.display ||
                      (item.max === 100
                        ? `${Math.round(item.pct)}%`
                        : `${item.value}/${item.max}`)}
                  </span>
                </div>
                <div className="rich-progress__track">
                  <div
                    className="rich-progress__fill"
                    style={{ width: `${item.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </FenceFrame>
  );
}

export default memo(StatsPreview);
