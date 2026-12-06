import { useEffect, useId, useState } from "react";
import FenceFrame from "./FenceFrame";

let mermaidPromise = null;

function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid").then((mod) => {
      const mermaid = mod.default;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "neutral",
        fontFamily: "inherit",
      });
      return mermaid;
    });
  }
  return mermaidPromise;
}

export default function MermaidView({ source }) {
  const reactId = useId().replace(/:/g, "");
  const [svg, setSvg] = useState("");
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setSvg("");

    (async () => {
      try {
        const mermaid = await loadMermaid();
        const id = `mermaid-${reactId}-${Math.random().toString(36).slice(2, 8)}`;
        const { svg: rendered } = await mermaid.render(id, source.trim());
        if (!cancelled) setSvg(rendered);
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || "Failed to render Mermaid diagram");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [reactId, source]);

  return (
    <FenceFrame language="mermaid" source={source} error={error}>
      {svg ? (
        <div
          className="rich-fence__mermaid"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="rich-fence__loading">Rendering diagram…</div>
      )}
    </FenceFrame>
  );
}
