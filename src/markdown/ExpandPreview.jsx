import { memo, useMemo, useState } from "react";
import FenceFrame from "./FenceFrame";

function str(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function parseExpandPayload(source) {
  const data = JSON.parse(source);
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.sections)
        ? data.sections
        : null;
  if (!list?.length) throw new Error("Expand needs items");

  const items = list
    .map((raw, index) => {
      if (!raw || typeof raw !== "object") return null;
      const title = str(raw.title ?? raw.label ?? raw.name ?? raw.summary);
      const body = str(raw.body ?? raw.content ?? raw.detail ?? raw.text);
      if (!title || !body) return null;
      return {
        id: `${index}-${title}`,
        title,
        body,
        open: Boolean(raw.open ?? raw.defaultOpen),
      };
    })
    .filter(Boolean);

  if (!items.length) throw new Error("No valid expand items");
  return {
    title: typeof data?.title === "string" ? data.title.trim() : "",
    items,
  };
}

function ExpandPreview({ source, language = "expand", defer = false }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true, data: parseExpandPayload(source) };
    } catch (err) {
      return { ok: false, error: err?.message || "Invalid expand payload" };
    }
  }, [source]);

  const initialOpen = useMemo(() => {
    if (!parsed.ok) return new Set();
    return new Set(
      parsed.data.items.filter((item) => item.open).map((item) => item.id)
    );
  }, [parsed]);

  const [openIds, setOpenIds] = useState(null);
  const openSet = openIds ?? initialOpen;

  if (defer) {
    return (
      <div className="code-block rich-fence">
        <div className="code-block__header">
          <span className="code-block__lang">{language}</span>
        </div>
        <div className="rich-fence__preview">
          <div className="rich-fence__loading">Expand when reply finishes…</div>
        </div>
      </div>
    );
  }

  if (!parsed.ok) {
    return (
      <FenceFrame language={language} source={source} error={parsed.error}>
        <div className="rich-fence__meta">Could not render expand.</div>
      </FenceFrame>
    );
  }

  const { title, items } = parsed.data;

  const toggle = (id) => {
    setOpenIds((prev) => {
      const next = new Set(prev ?? initialOpen);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <FenceFrame language={language} source={source}>
      <div className="rich-expand">
        {title ? <div className="rich-expand__title">{title}</div> : null}
        <div className="rich-expand__list">
          {items.map((item) => {
            const open = openSet.has(item.id);
            return (
              <div
                key={item.id}
                className={`rich-expand__item${open ? " rich-expand__item--open" : ""}`}
              >
                <button
                  type="button"
                  className="rich-expand__trigger"
                  aria-expanded={open}
                  onClick={() => toggle(item.id)}
                >
                  <span className="rich-expand__chevron" aria-hidden="true">
                    {open ? "▾" : "▸"}
                  </span>
                  <span>{item.title}</span>
                </button>
                {open ? (
                  <div className="rich-expand__body">{item.body}</div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </FenceFrame>
  );
}

export default memo(ExpandPreview);
