import { memo, useMemo, useRef, useState } from "react";
import FenceFrame from "./FenceFrame";

function str(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function parseCarouselPayload(source) {
  const data = JSON.parse(source);
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.slides)
        ? data.slides
        : Array.isArray(data?.cards)
          ? data.cards
          : null;
  if (!list?.length) throw new Error("Carousel needs items");

  const items = list
    .map((raw) => {
      if (!raw || typeof raw !== "object") return null;
      const title = str(raw.title ?? raw.name ?? raw.label);
      if (!title) return null;
      return {
        title,
        subtitle: str(raw.subtitle ?? raw.meta ?? raw.tag),
        body: str(raw.body ?? raw.text ?? raw.description ?? raw.detail),
        imageUrl: str(raw.imageUrl ?? raw.image ?? raw.thumb),
        href: str(raw.href ?? raw.url ?? raw.link),
      };
    })
    .filter(Boolean);

  if (!items.length) throw new Error("No valid carousel items");
  return {
    title: typeof data?.title === "string" ? data.title.trim() : "",
    items,
  };
}

function CarouselPreview({ source, language = "carousel", defer = false }) {
  const scrollerRef = useRef(null);
  const [imageFailed, setImageFailed] = useState(() => new Set());
  const parsed = useMemo(() => {
    try {
      return { ok: true, data: parseCarouselPayload(source) };
    } catch (err) {
      return { ok: false, error: err?.message || "Invalid carousel payload" };
    }
  }, [source]);

  if (defer) {
    return (
      <div className="code-block rich-fence">
        <div className="code-block__header">
          <span className="code-block__lang">{language}</span>
        </div>
        <div className="rich-fence__preview">
          <div className="rich-fence__loading">Carousel when reply finishes…</div>
        </div>
      </div>
    );
  }

  if (!parsed.ok) {
    return (
      <FenceFrame language={language} source={source} error={parsed.error}>
        <div className="rich-fence__meta">Could not render carousel.</div>
      </FenceFrame>
    );
  }

  const { title, items } = parsed.data;

  const scrollBy = (dir) => {
    const node = scrollerRef.current;
    if (!node) return;
    node.scrollBy({ left: dir * Math.max(220, node.clientWidth * 0.8), behavior: "smooth" });
  };

  return (
    <FenceFrame language={language} source={source}>
      <div className="rich-carousel">
        <div className="rich-carousel__head">
          {title ? <div className="rich-carousel__title">{title}</div> : <span />}
          <div className="rich-carousel__controls">
            <button
              type="button"
              className="rich-carousel__btn"
              aria-label="Previous"
              onClick={() => scrollBy(-1)}
            >
              ‹
            </button>
            <button
              type="button"
              className="rich-carousel__btn"
              aria-label="Next"
              onClick={() => scrollBy(1)}
            >
              ›
            </button>
          </div>
        </div>
        <div className="rich-carousel__track" ref={scrollerRef}>
          {items.map((item, index) => {
            const key = `${index}-${item.title}`;
            const showImage = item.imageUrl && !imageFailed.has(key);
            const inner = (
              <>
                {showImage ? (
                  <div className="rich-carousel__media">
                    <img
                      src={item.imageUrl}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setImageFailed((prev) => new Set(prev).add(key))
                      }
                    />
                  </div>
                ) : null}
                <div className="rich-carousel__body">
                  <div className="rich-carousel__name">{item.title}</div>
                  {item.subtitle ? (
                    <div className="rich-carousel__sub">{item.subtitle}</div>
                  ) : null}
                  {item.body ? (
                    <div className="rich-carousel__text">{item.body}</div>
                  ) : null}
                </div>
              </>
            );

            return item.href ? (
              <a
                key={key}
                className="rich-carousel__card"
                href={item.href}
                target="_blank"
                rel="noreferrer noopener"
              >
                {inner}
              </a>
            ) : (
              <article key={key} className="rich-carousel__card">
                {inner}
              </article>
            );
          })}
        </div>
      </div>
    </FenceFrame>
  );
}

export default memo(CarouselPreview);
