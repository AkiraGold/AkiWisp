import { memo, useMemo } from "react";
import FenceFrame from "./FenceFrame";

function str(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function parseTimelinePayload(source) {
  const data = JSON.parse(source);
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.events)
      ? data.events
      : Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.steps)
          ? data.steps
          : null;
  if (!list?.length) throw new Error("Timeline needs events");

  const events = list
    .map((raw) => {
      if (!raw || typeof raw !== "object") return null;
      const title = str(raw.title ?? raw.name ?? raw.label);
      if (!title) return null;
      return {
        time: str(raw.time ?? raw.date ?? raw.when),
        title,
        detail: str(raw.detail ?? raw.description ?? raw.body),
      };
    })
    .filter(Boolean);

  if (!events.length) throw new Error("No valid timeline events");
  return {
    title: typeof data?.title === "string" ? data.title.trim() : "",
    events,
  };
}

function TimelinePreview({ source, language = "timeline", defer = false }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true, data: parseTimelinePayload(source) };
    } catch (err) {
      return { ok: false, error: err?.message || "Invalid timeline payload" };
    }
  }, [source]);

  if (defer) {
    return (
      <div className="code-block rich-fence">
        <div className="code-block__header">
          <span className="code-block__lang">{language}</span>
        </div>
        <div className="rich-fence__preview">
          <div className="rich-fence__loading">Timeline when reply finishes…</div>
        </div>
      </div>
    );
  }

  if (!parsed.ok) {
    return (
      <FenceFrame language={language} source={source} error={parsed.error}>
        <div className="rich-fence__meta">Could not render timeline.</div>
      </FenceFrame>
    );
  }

  const { title, events } = parsed.data;

  return (
    <FenceFrame language={language} source={source}>
      <div className="rich-timeline">
        {title ? <div className="rich-timeline__title">{title}</div> : null}
        <ol className="rich-timeline__list">
          {events.map((event, index) => (
            <li key={`${index}-${event.title}`} className="rich-timeline__event">
              <div className="rich-timeline__marker" aria-hidden="true" />
              <div className="rich-timeline__body">
                {event.time ? (
                  <div className="rich-timeline__time">{event.time}</div>
                ) : null}
                <div className="rich-timeline__event-title">{event.title}</div>
                {event.detail ? (
                  <div className="rich-timeline__detail">{event.detail}</div>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </FenceFrame>
  );
}

export default memo(TimelinePreview);
