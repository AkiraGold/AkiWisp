import { useState } from "react";
import { useDevChrome } from "../devChrome";

export default function FenceFrame({
  language,
  source,
  children,
  defaultMode = "preview",
  error = null,
}) {
  const { enabled: developerChrome } = useDevChrome();
  const [mode, setMode] = useState(defaultMode);
  const [copied, setCopied] = useState(false);
  const showSource = mode === "source" || Boolean(error);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (copyError) {
      console.error("Failed to copy fence:", copyError);
    }
  };

  if (!developerChrome) {
    return (
      <div className="rich-fence rich-fence--bare">
        {error ? (
          <>
            <pre>
              <code>{source}</code>
            </pre>
            <div className="rich-fence__error">{error}</div>
          </>
        ) : (
          <div className="rich-fence__preview">{children}</div>
        )}
      </div>
    );
  }

  return (
    <div className="code-block rich-fence">
      <div className="code-block__header">
        <span className="code-block__lang">{language}</span>
        <div className="code-block__actions">
          <button
            type="button"
            className="code-block__copy"
            onClick={() =>
              setMode((m) => (m === "preview" ? "source" : "preview"))
            }
            disabled={Boolean(error)}
          >
            {showSource ? "Preview" : "Source"}
          </button>
          <button type="button" className="code-block__copy" onClick={copy}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      {showSource ? (
        <pre>
          <code>{source}</code>
        </pre>
      ) : (
        <div className="rich-fence__preview">{children}</div>
      )}
      {error ? <div className="rich-fence__error">{error}</div> : null}
    </div>
  );
}
