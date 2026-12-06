import { memo, useMemo } from "react";
import FenceFrame from "./FenceFrame";
import { parseNavPayload } from "./navLinks";

function NavPreview({ source, language = "nav", defer = false }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true, data: parseNavPayload(source) };
    } catch (err) {
      return { ok: false, error: err?.message || "Invalid nav payload" };
    }
  }, [source]);

  if (defer) {
    return (
      <div className="code-block rich-fence">
        <div className="code-block__header">
          <span className="code-block__lang">{language}</span>
        </div>
        <div className="rich-fence__preview">
          <div className="rich-fence__loading">Nav links when reply finishes…</div>
        </div>
      </div>
    );
  }

  if (!parsed.ok) {
    return (
      <FenceFrame language={language} source={source} error={parsed.error}>
        <div className="rich-fence__meta">Could not build navigation links.</div>
      </FenceFrame>
    );
  }

  const { title, fromLabel, itinerary, links, notes } = parsed.data;

  return (
    <FenceFrame language={language} source={source}>
      <div className="nav-fence">
        {title ? <div className="nav-fence__title">{title}</div> : null}
        <div className="nav-fence__from">From: {fromLabel}</div>
        {itinerary.length ? (
          <ol className="nav-fence__stops">
            {itinerary.map((label, index) => (
              <li key={`${index}-${label}`}>{label}</li>
            ))}
          </ol>
        ) : null}
        {links.length ? (
          <div className="nav-fence__links">
            {links.map((link) => (
              <a
                key={link.id}
                href={link.href}
                target="_blank"
                rel="noreferrer noopener"
                className="nav-fence__link"
              >
                {link.label}
              </a>
            ))}
          </div>
        ) : (
          <div className="rich-fence__meta">
            No links could be built for the requested providers (need addresses
            and/or coordinates).
          </div>
        )}
        {notes?.length ? (
          <div className="rich-fence__meta">
            {notes.map((note) => (
              <div key={note}>{note}</div>
            ))}
          </div>
        ) : null}
      </div>
    </FenceFrame>
  );
}

export default memo(NavPreview);
