import { memo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import katex from "katex";
import "katex/dist/katex.min.css";
import "highlight.js/styles/github.css";
import BadgesPreview from "./markdown/BadgesPreview";
import CarouselPreview from "./markdown/CarouselPreview";
import ChartPreview from "./markdown/ChartPreview";
import ComparePreview from "./markdown/ComparePreview";
import CsvTable from "./markdown/CsvTable";
import ExpandPreview from "./markdown/ExpandPreview";
import MapPreview from "./markdown/MapPreview";
import MermaidView from "./markdown/MermaidView";
import NavPreview from "./markdown/NavPreview";
import PlacesPreview from "./markdown/PlacesPreview";
import { PlaceSelectionProvider } from "./markdown/placeSelection";
import StatsPreview from "./markdown/StatsPreview";
import SvgPreview from "./markdown/SvgPreview";
import TimelinePreview from "./markdown/TimelinePreview";
import TreePreview from "./markdown/TreePreview";
import UiPreview from "./markdown/UiPreview";
import { useDevChrome } from "./devChrome";

const MATH_FENCE_LANGS = new Set(["math", "latex", "tex", "katex"]);
const MERMAID_LANGS = new Set(["mermaid"]);
const CSV_LANGS = new Set(["csv"]);
const TSV_LANGS = new Set(["tsv"]);
const SVG_LANGS = new Set(["svg"]);
const MAP_LANGS = new Set(["map", "geojson"]);
const NAV_LANGS = new Set(["nav", "navigate", "navigation"]);
const PLACES_LANGS = new Set(["places", "place"]);
const CHART_LANGS = new Set(["chart", "charts"]);
const STATS_LANGS = new Set(["stats", "kpi"]);
const PROGRESS_LANGS = new Set(["progress"]);
const TIMELINE_LANGS = new Set(["timeline"]);
const COMPARE_LANGS = new Set(["compare", "comparison"]);
const BADGES_LANGS = new Set(["badges", "badge", "status"]);
const EXPAND_LANGS = new Set(["expand", "accordion", "details"]);
const CAROUSEL_LANGS = new Set(["carousel", "slides"]);
const TREE_LANGS = new Set(["tree"]);
const UI_LANGS = new Set(["ui"]);
const MARKDOWN_FENCE_LANGS = new Set(["markdown", "md"]);
const DEFER_WHILE_STREAMING = new Set([
  "mermaid",
  "svg",
  "map",
  "geojson",
  "nav",
  "navigate",
  "navigation",
  "places",
  "place",
  "chart",
  "charts",
  "stats",
  "kpi",
  "progress",
  "timeline",
  "compare",
  "comparison",
  "badges",
  "badge",
  "status",
  "expand",
  "accordion",
  "details",
  "carousel",
  "slides",
  "tree",
  "ui",
]);
const ONLY_MD_LINK_RE =
  /^\s*\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)\s*$/;

/** Keep Google waypoint `|` from being parsed as a GFM table column. */
function sanitizeMarkdownLinks(text) {
  return String(text || "").replace(
    /\[([^\]]*)\]\((<?)(https?:\/\/[^)\s>]+)(>?)\)/g,
    (full, label, open, url, close) => {
      const fixed = url.replace(/\|/g, "%7C");
      return `[${label}](${open}${fixed}${close})`;
    }
  );
}

function extractText(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (node.props?.children) return extractText(node.props.children);
  return "";
}

function unwrapMathSource(source) {
  let text = source.trim();
  const wrappers = [
    [/^\$\$([\s\S]*)\$\$$/, 1],
    [/^\\\[([\s\S]*)\\\]$/, 1],
    [/^\\\(([\s\S]*)\\\)$/, 1],
    [/^\$([\s\S]*)\$$/, 1],
  ];
  for (const [re] of wrappers) {
    const match = text.match(re);
    if (match) {
      text = match[1].trim();
      break;
    }
  }
  return text;
}

function MathBlock({ source }) {
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);
  const tex = unwrapMathSource(source);

  let html = "";
  let error = null;
  try {
    html = katex.renderToString(tex, {
      displayMode: true,
      throwOnError: false,
      strict: "ignore",
    });
  } catch (err) {
    error = err?.message || "Failed to render math";
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (copyError) {
      console.error("Failed to copy math:", copyError);
    }
  };

  const { enabled: developerChrome } = useDevChrome();

  if (!developerChrome) {
    return (
      <div className="math-block math-block--bare">
        {error ? (
          <>
            <pre>
              <code>{source}</code>
            </pre>
            <div className="math-block__error">{error}</div>
          </>
        ) : (
          <div
            className="math-block__preview"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="math-block">
      <div className="code-block__header">
        <span className="code-block__lang">math</span>
        <div className="code-block__actions">
          <button
            type="button"
            className="code-block__copy"
            onClick={() => setShowSource((v) => !v)}
          >
            {showSource ? "Preview" : "Source"}
          </button>
          <button type="button" className="code-block__copy" onClick={copy}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      {showSource || error ? (
        <pre>
          <code>{source}</code>
        </pre>
      ) : (
        <div
          className="math-block__preview"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
      {error && <div className="math-block__error">{error}</div>}
    </div>
  );
}

function CodeBlock({ className, children, deferInteractive = false, ...props }) {
  const [copied, setCopied] = useState(false);
  const match = /language-([\w+-]+)/.exec(className || "");
  const language = (match?.[1] || "").toLowerCase();
  const plainCode = extractText(children).replace(/\n$/, "");
  const defer = deferInteractive && DEFER_WHILE_STREAMING.has(language);

  if (language && MATH_FENCE_LANGS.has(language)) {
    return <MathBlock source={plainCode} />;
  }
  if (MERMAID_LANGS.has(language)) {
    return defer ? (
      <DeferredFence language="mermaid" />
    ) : (
      <MermaidView source={plainCode} />
    );
  }
  if (CSV_LANGS.has(language)) {
    return <CsvTable source={plainCode} delimiter="," language="csv" />;
  }
  if (TSV_LANGS.has(language)) {
    return <CsvTable source={plainCode} delimiter={"\t"} language="tsv" />;
  }
  if (SVG_LANGS.has(language)) {
    return defer ? <DeferredFence language="svg" /> : <SvgPreview source={plainCode} />;
  }
  if (MAP_LANGS.has(language)) {
    return (
      <MapPreview source={plainCode} language={language} defer={defer} />
    );
  }
  if (NAV_LANGS.has(language)) {
    return <NavPreview source={plainCode} language="nav" defer={defer} />;
  }
  if (PLACES_LANGS.has(language)) {
    return (
      <PlacesPreview source={plainCode} language="places" defer={defer} />
    );
  }
  if (CHART_LANGS.has(language)) {
    return <ChartPreview source={plainCode} language="chart" defer={defer} />;
  }
  if (STATS_LANGS.has(language)) {
    return <StatsPreview source={plainCode} language="stats" defer={defer} />;
  }
  if (PROGRESS_LANGS.has(language)) {
    return (
      <StatsPreview source={plainCode} language="progress" defer={defer} />
    );
  }
  if (TIMELINE_LANGS.has(language)) {
    return (
      <TimelinePreview source={plainCode} language="timeline" defer={defer} />
    );
  }
  if (COMPARE_LANGS.has(language)) {
    return (
      <ComparePreview source={plainCode} language="compare" defer={defer} />
    );
  }
  if (BADGES_LANGS.has(language)) {
    return <BadgesPreview source={plainCode} language="badges" defer={defer} />;
  }
  if (EXPAND_LANGS.has(language)) {
    return <ExpandPreview source={plainCode} language="expand" defer={defer} />;
  }
  if (CAROUSEL_LANGS.has(language)) {
    return (
      <CarouselPreview source={plainCode} language="carousel" defer={defer} />
    );
  }
  if (TREE_LANGS.has(language)) {
    return <TreePreview source={plainCode} language="tree" defer={defer} />;
  }
  if (UI_LANGS.has(language)) {
    return <UiPreview source={plainCode} language="ui" defer={defer} />;
  }

  // Models often wrap nav deep links in ```markdown — render as real links.
  const linkOnly = plainCode.match(ONLY_MD_LINK_RE);
  if (linkOnly) {
    return (
      <p className="markdown-body__nav-link">
        <a href={linkOnly[2]} target="_blank" rel="noreferrer noopener">
          {linkOnly[1]}
        </a>
      </p>
    );
  }
  if (MARKDOWN_FENCE_LANGS.has(language)) {
    return (
      <div className="markdown-body markdown-body--nested">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            a({ href, children, ...anchorProps }) {
              const external = /^https?:\/\//i.test(href || "");
              return (
                <a
                  href={href}
                  {...anchorProps}
                  {...(external
                    ? { target: "_blank", rel: "noreferrer noopener" }
                    : {})}
                >
                  {children}
                </a>
              );
            },
          }}
        >
          {plainCode}
        </ReactMarkdown>
      </div>
    );
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plainCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (error) {
      console.error("Failed to copy code:", error);
    }
  };

  return (
    <div className="code-block">
      <div className="code-block__header">
        <span className="code-block__lang">{language || "code"}</span>
        <button type="button" className="code-block__copy" onClick={copy}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <code className={className} {...props}>
          {children}
        </code>
      </pre>
    </div>
  );
}

function DeferredFence({ language }) {
  const { enabled: developerChrome } = useDevChrome();
  if (!developerChrome) {
    return (
      <div className="rich-fence rich-fence--bare">
        <div className="rich-fence__preview">
          <div className="rich-fence__loading">Preparing…</div>
        </div>
      </div>
    );
  }
  return (
    <div className="code-block rich-fence">
      <div className="code-block__header">
        <span className="code-block__lang">{language}</span>
      </div>
      <div className="rich-fence__preview">
        <div className="rich-fence__loading">Preview when reply finishes…</div>
      </div>
    </div>
  );
}

function MarkdownMessage({ content, className = "", streaming = false }) {
  const safeContent = sanitizeMarkdownLinks(content);
  return (
    <PlaceSelectionProvider>
      <div className={`markdown-body ${className}`}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[rehypeHighlight, rehypeKatex]}
          components={{
            a({ href, children, ...props }) {
              const external = /^https?:\/\//i.test(href || "");
              return (
                <a
                  href={href}
                  {...props}
                  {...(external
                    ? { target: "_blank", rel: "noreferrer noopener" }
                    : {})}
                >
                  {children}
                </a>
              );
            },
            code({ className: codeClassName, children, ...props }) {
              const isBlock =
                extractText(children).includes("\n") ||
                /language-/.test(codeClassName || "");
              if (!isBlock) {
                return (
                  <code className={codeClassName} {...props}>
                    {children}
                  </code>
                );
              }
              return (
                <CodeBlock
                  className={codeClassName}
                  deferInteractive={streaming}
                  {...props}
                >
                  {children}
                </CodeBlock>
              );
            },
            pre({ children }) {
              return <>{children}</>;
            },
          }}
        >
          {safeContent}
        </ReactMarkdown>
      </div>
    </PlaceSelectionProvider>
  );
}

export default memo(MarkdownMessage);
