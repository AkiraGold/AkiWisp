import { memo, useMemo } from "react";
import FenceFrame from "./FenceFrame";

function str(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function asList(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => str(item)).filter(Boolean);
}

function parseComparePayload(source) {
  const data = JSON.parse(source);
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.options)
        ? data.options
        : Array.isArray(data?.products)
          ? data.products
          : null;
  if (!list?.length) throw new Error("Compare needs items");

  const items = list
    .map((raw) => {
      if (!raw || typeof raw !== "object") return null;
      const name = str(raw.name ?? raw.title ?? raw.label);
      if (!name) return null;
      return {
        name,
        price: str(raw.price ?? raw.cost),
        meta: str(raw.meta ?? raw.subtitle ?? raw.summary),
        pros: asList(raw.pros ?? raw.plus ?? raw.benefits),
        cons: asList(raw.cons ?? raw.minus ?? raw.drawbacks),
      };
    })
    .filter(Boolean);

  if (!items.length) throw new Error("No valid compare items");
  return {
    title: typeof data?.title === "string" ? data.title.trim() : "",
    items,
  };
}

function ComparePreview({ source, language = "compare", defer = false }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true, data: parseComparePayload(source) };
    } catch (err) {
      return { ok: false, error: err?.message || "Invalid compare payload" };
    }
  }, [source]);

  if (defer) {
    return (
      <div className="code-block rich-fence">
        <div className="code-block__header">
          <span className="code-block__lang">{language}</span>
        </div>
        <div className="rich-fence__preview">
          <div className="rich-fence__loading">Compare when reply finishes…</div>
        </div>
      </div>
    );
  }

  if (!parsed.ok) {
    return (
      <FenceFrame language={language} source={source} error={parsed.error}>
        <div className="rich-fence__meta">Could not render comparison.</div>
      </FenceFrame>
    );
  }

  const { title, items } = parsed.data;

  return (
    <FenceFrame language={language} source={source}>
      <div className="rich-compare">
        {title ? <div className="rich-compare__title">{title}</div> : null}
        <div className="rich-compare__grid">
          {items.map((item) => (
            <article key={item.name} className="rich-compare__card">
              <div className="rich-compare__name">{item.name}</div>
              {item.price ? (
                <div className="rich-compare__price">{item.price}</div>
              ) : null}
              {item.meta ? (
                <div className="rich-compare__meta">{item.meta}</div>
              ) : null}
              {item.pros.length ? (
                <ul className="rich-compare__list rich-compare__list--pros">
                  {item.pros.map((pro) => (
                    <li key={pro}>
                      <span className="rich-compare__mark" aria-hidden="true">
                        +
                      </span>
                      <span>{pro}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {item.cons.length ? (
                <ul className="rich-compare__list rich-compare__list--cons">
                  {item.cons.map((con) => (
                    <li key={con}>
                      <span className="rich-compare__mark" aria-hidden="true">
                        −
                      </span>
                      <span>{con}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </article>
          ))}
        </div>
      </div>
    </FenceFrame>
  );
}

export default memo(ComparePreview);
