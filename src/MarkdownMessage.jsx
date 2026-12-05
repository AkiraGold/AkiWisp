import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import katex from "katex";
import "katex/dist/katex.min.css";
import "highlight.js/styles/github.css";

const MATH_FENCE_LANGS = new Set(["math", "latex", "tex", "katex"]);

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

function CodeBlock({ className, children, ...props }) {
  const [copied, setCopied] = useState(false);
  const match = /language-([\w+-]+)/.exec(className || "");
  const language = match?.[1];
  const plainCode = extractText(children).replace(/\n$/, "");

  if (language && MATH_FENCE_LANGS.has(language.toLowerCase())) {
    return <MathBlock source={plainCode} />;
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

export default function MarkdownMessage({ content, className = "" }) {
  return (
    <div className={`markdown-body ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeHighlight, rehypeKatex]}
        components={{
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
              <CodeBlock className={codeClassName} {...props}>
                {children}
              </CodeBlock>
            );
          },
          pre({ children }) {
            return <>{children}</>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
