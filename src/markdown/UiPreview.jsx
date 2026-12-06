import { memo, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ChartView } from "./ChartPreview";
import { parseChartPayload } from "./chartData";
import { useChatUiActions } from "./chatUiActions";
import { deltaToneClass } from "./deltaTone";
import FenceFrame from "./FenceFrame";
import { formatFormPayload, parseUiTree } from "./uiTree";

function normalizeNoteText(text) {
  let value = String(text ?? "").replace(/\\n/g, "\n").trim();
  if (!value.includes("\n") && (value.match(/\s-\s/g) || []).length >= 2) {
    value = value.replace(/\s+-\s+/g, "\n- ");
  }
  return value;
}

function TextLeaf({ text }) {
  const source = useMemo(() => normalizeNoteText(text), [text]);
  return (
    <div className="rich-ui__text">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => (
            <pre className="rich-ui__text-pre">{children}</pre>
          ),
          code: ({ children }) => (
            <code className="rich-ui__text-code">{children}</code>
          ),
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer noopener">
              {children}
            </a>
          ),
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}

function HeaderLeaf({ node }) {
  return (
    <header className="rich-ui__header">
      <div className="rich-ui__header-main">
        <div>
          <div className="rich-ui__title">{node.title}</div>
          {node.subtitle ? (
            <div className="rich-ui__subtitle">{node.subtitle}</div>
          ) : null}
        </div>
        {node.badge ? (
          <span className={`rich-badge rich-badge--${node.badge.tone}`}>
            {node.badge.label}
          </span>
        ) : null}
      </div>
      {(node.meta || node.version) && (
        <div className="rich-ui__meta-row">
          <span>{node.meta}</span>
          {node.version ? <span>{node.version}</span> : null}
        </div>
      )}
    </header>
  );
}

function StatsLeaf({ node }) {
  return (
    <div className="rich-ui__leaf">
      {node.title ? <div className="rich-ui__leaf-title">{node.title}</div> : null}
      <div className="rich-ui__stats">
        {node.items.map((item) => (
          <div key={item.label} className="rich-ui__stat">
            <div className="rich-ui__stat-label">{item.label}</div>
            <div className="rich-ui__stat-value">
              {item.value}
              {item.unit ? (
                <span className="rich-ui__stat-unit"> {item.unit}</span>
              ) : null}
            </div>
            {item.hint ? (
              <div className="rich-ui__stat-hint">{item.hint}</div>
            ) : null}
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
    </div>
  );
}

function ProgressLeaf({ node }) {
  return (
    <div className="rich-ui__leaf">
      {node.title ? <div className="rich-ui__leaf-title">{node.title}</div> : null}
      <div className="rich-progress__list">
        {node.items.map((item) => (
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
    </div>
  );
}

function ChartLeaf({ node }) {
  const parsed = useMemo(() => {
    try {
      return parseChartPayload(JSON.stringify(node.chart));
    } catch {
      return null;
    }
  }, [node.chart]);
  if (!parsed) {
    return <div className="rich-ui__unsupported">Could not render chart</div>;
  }
  return (
    <div className="rich-ui__leaf">
      <ChartView data={parsed} />
    </div>
  );
}

function ListLeaf({ node }) {
  return (
    <div className="rich-ui__leaf">
      {node.title ? <div className="rich-ui__leaf-title">{node.title}</div> : null}
      <ul className="rich-ui__list">
        {node.items.map((item) => (
          <li key={`${item.name}-${item.meta || ""}`}>
            <div>
              <div className="rich-ui__list-name">{item.name}</div>
              {item.meta ? (
                <div className="rich-ui__list-meta">{item.meta}</div>
              ) : null}
            </div>
            {item.status ? (
              <span className={`rich-badge rich-badge--${item.status.tone}`}>
                {item.status.label}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {node.footnote ? (
        <div className="rich-ui__footnote">{node.footnote}</div>
      ) : null}
    </div>
  );
}

function TableLeaf({ node }) {
  return (
    <div className="rich-ui__leaf">
      {node.title ? <div className="rich-ui__leaf-title">{node.title}</div> : null}
      <div className="rich-ui__table-wrap">
        <table className="rich-ui__table">
          <thead>
            <tr>
              {node.columns.map((col) => (
                <th key={col}>{col}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {node.rows.map((row, index) => (
              <tr key={index}>
                {row.cells.map((cell, cellIndex) => {
                  const isStatusCol =
                    cellIndex === row.cells.length - 1 && row.status;
                  return (
                    <td key={cellIndex}>
                      {isStatusCol ? (
                        <span
                          className={`rich-badge rich-badge--${row.status.tone}`}
                        >
                          {row.status.label}
                        </span>
                      ) : (
                        cell
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {node.footnote ? (
        <div className="rich-ui__footnote">{node.footnote}</div>
      ) : null}
    </div>
  );
}

function BadgesLeaf({ node }) {
  return (
    <div className="rich-ui__leaf">
      {node.title ? <div className="rich-ui__leaf-title">{node.title}</div> : null}
      <div className="rich-badges__row">
        {node.items.map((item) => (
          <span
            key={`${item.tone}-${item.label}`}
            className={`rich-badge rich-badge--${item.tone}`}
          >
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function TogglesLeaf({ node, values, onToggle }) {
  return (
    <div className="rich-ui__leaf">
      {node.title ? <div className="rich-ui__leaf-title">{node.title}</div> : null}
      <ul className="rich-ui__toggles">
        {node.items.map((item) => {
          const on = values[item.id] ?? item.on;
          return (
            <li key={item.id}>
              <div>
                <div className="rich-ui__toggle-label">{item.label}</div>
                {item.hint ? (
                  <div className="rich-ui__list-meta">{item.hint}</div>
                ) : null}
              </div>
              <button
                type="button"
                className={`rich-ui__switch${on ? " rich-ui__switch--on" : ""}`}
                aria-pressed={on}
                onClick={() => onToggle(item.id, !on)}
              >
                <span className="rich-ui__switch-knob" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ButtonsLeaf({ node, pressed, onPress, onAction }) {
  return (
    <div className="rich-ui__leaf">
      {node.title ? <div className="rich-ui__leaf-title">{node.title}</div> : null}
      <div className="rich-ui__buttons">
        {node.items.map((item, index) => {
          const key = `${node.id}-${index}`;
          const flash = pressed === key;
          return (
            <button
              key={key}
              type="button"
              className={`rich-ui__btn rich-ui__btn--${item.variant}${
                flash ? " rich-ui__btn--pressed" : ""
              }`}
              onClick={() => {
                if (item.action && item.action !== "press" && onAction) {
                  onAction(item.action);
                } else {
                  onPress(key);
                }
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function initialFormValues(fields) {
  const values = {};
  for (const field of fields) {
    values[field.name] = field.value;
  }
  return values;
}

function FieldControl({ field, value, onChange, formId }) {
  const id = `ui-field-${formId}-${field.name}`;
  if (field.control === "textarea") {
    return (
      <textarea
        id={id}
        className="rich-ui__input rich-ui__textarea"
        rows={3}
        placeholder={field.placeholder || ""}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  if (field.control === "number") {
    return (
      <input
        id={id}
        type="number"
        className="rich-ui__input"
        placeholder={field.placeholder || ""}
        min={field.min ?? undefined}
        max={field.max ?? undefined}
        step={field.step ?? undefined}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  if (field.control === "slider") {
    const min = field.min ?? 0;
    const max = field.max ?? 100;
    const step = field.step ?? 1;
    const n = Number(value);
    const current = Number.isFinite(n) ? n : min;
    return (
      <div className="rich-ui__slider-row">
        <input
          id={id}
          type="range"
          className="rich-ui__slider"
          min={min}
          max={max}
          step={step}
          value={current}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span className="rich-ui__slider-val">{current}</span>
      </div>
    );
  }
  if (field.control === "select") {
    return (
      <select
        id={id}
        className="rich-ui__input rich-ui__select"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Select…</option>
        {field.options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  }
  if (field.control === "radio") {
    return (
      <div
        className="rich-ui__options"
        role="radiogroup"
        aria-label={field.label}
      >
        {field.options.map((opt) => {
          const selected = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`rich-ui__option${selected ? " rich-ui__option--on" : ""}`}
              onClick={() => onChange(opt.value)}
            >
              <span
                className={`rich-ui__option-dot${selected ? " rich-ui__option-dot--on" : ""}`}
                aria-hidden
              />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  }
  if (field.control === "checks") {
    const selected = Array.isArray(value) ? value : [];
    return (
      <div className="rich-ui__options" role="group" aria-label={field.label}>
        {field.options.map((opt) => {
          const checked = selected.includes(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              role="checkbox"
              aria-checked={checked}
              className={`rich-ui__option${checked ? " rich-ui__option--on" : ""}`}
              onClick={() => {
                if (checked) {
                  onChange(selected.filter((v) => v !== opt.value));
                } else {
                  onChange([...selected, opt.value]);
                }
              }}
            >
              <span
                className={`rich-ui__option-box${checked ? " rich-ui__option-box--on" : ""}`}
                aria-hidden
              />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <input
      id={id}
      type="text"
      className="rich-ui__input"
      placeholder={field.placeholder || ""}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function FormLeaf({ node, pressed, onPress }) {
  const { sendMessage, isSending } = useChatUiActions();
  const [values, setValues] = useState(() => initialFormValues(node.fields));
  const [copied, setCopied] = useState(false);

  const runAction = async (action) => {
    const payload = formatFormPayload(node.title, node.fields, values);
    if (action === "copy") {
      try {
        await navigator.clipboard.writeText(payload);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      } catch (err) {
        console.error("Failed to copy form:", err);
      }
      return;
    }
    if (action === "send") {
      if (!sendMessage || isSending) return;
      sendMessage(payload);
    }
  };

  return (
    <div className="rich-ui__form">
      {node.title ? <div className="rich-ui__leaf-title">{node.title}</div> : null}
      {node.subtitle ? (
        <div className="rich-ui__form-subtitle">{node.subtitle}</div>
      ) : null}
      <div className="rich-ui__fields">
        {node.fields.map((field) => (
          <div key={field.name} className="rich-ui__field">
            <label
              className="rich-ui__field-label"
              htmlFor={
                ["radio", "checks"].includes(field.control)
                  ? undefined
                  : `ui-field-${node.id}-${field.name}`
              }
            >
              {field.label}
            </label>
            {field.hint &&
            field.control !== "text" &&
            field.control !== "textarea" &&
            field.control !== "number" ? (
              <div className="rich-ui__field-hint">{field.hint}</div>
            ) : null}
            <FieldControl
              formId={node.id}
              field={field}
              value={values[field.name]}
              onChange={(next) =>
                setValues((prev) => ({ ...prev, [field.name]: next }))
              }
            />
          </div>
        ))}
      </div>
      {node.actions.length ? (
        <div className="rich-ui__buttons rich-ui__form-actions">
          {node.actions.map((item, index) => {
            const key = `${node.id}-a-${index}`;
            const flash = pressed === key || (item.action === "copy" && copied);
            const busy = item.action === "send" && isSending;
            return (
              <button
                key={key}
                type="button"
                disabled={busy || (item.action === "send" && !sendMessage)}
                className={`rich-ui__btn rich-ui__btn--${item.variant}${
                  flash ? " rich-ui__btn--pressed" : ""
                }`}
                onClick={() => {
                  if (item.action === "press") {
                    onPress(key);
                    return;
                  }
                  runAction(item.action);
                  if (item.action === "copy") onPress(key);
                }}
              >
                {item.action === "copy" && copied ? "Copied" : item.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function TabsLayout({ node, tabState, setTabState, renderChild }) {
  const activeId = tabState[node.id] || node.tabs[0]?.id;
  const active = node.tabs.find((t) => t.id === activeId) || node.tabs[0];
  return (
    <div className="rich-ui__tabs-wrap">
      {node.tabs.length > 1 ? (
        <div className="rich-ui__tabs" role="tablist">
          {node.tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={tab.id === active.id}
              className={`rich-ui__tab${
                tab.id === active.id ? " rich-ui__tab--active" : ""
              }`}
              onClick={() =>
                setTabState((prev) => ({ ...prev, [node.id]: tab.id }))
              }
            >
              {tab.label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="rich-ui__tab-panel">
        {active?.child ? renderChild(active.child) : null}
      </div>
    </div>
  );
}

function NodeView({
  node,
  tabState,
  setTabState,
  toggleValues,
  onToggle,
  pressed,
  onPress,
}) {
  if (!node) return null;

  const renderChild = (child) => (
    <NodeView
      node={child}
      tabState={tabState}
      setTabState={setTabState}
      toggleValues={toggleValues}
      onToggle={onToggle}
      pressed={pressed}
      onPress={onPress}
    />
  );

  switch (node.type) {
    case "stack":
      return (
        <div className="rich-ui__stack">
          {node.children.map((child) => (
            <div key={child.id}>{renderChild(child)}</div>
          ))}
        </div>
      );
    case "row":
      return (
        <div
          className="rich-ui__row"
          style={{
            gridTemplateColumns: `repeat(${node.columns}, minmax(0, 1fr))`,
          }}
        >
          {node.children.map((child) => (
            <div key={child.id} className="rich-ui__row-cell">
              {renderChild(child)}
            </div>
          ))}
        </div>
      );
    case "tabs":
      return (
        <TabsLayout
          node={node}
          tabState={tabState}
          setTabState={setTabState}
          renderChild={renderChild}
        />
      );
    case "section":
      return (
        <section className="rich-ui__section">
          {node.title ? (
            <div className="rich-ui__leaf-title">{node.title}</div>
          ) : null}
          {renderChild(node.child)}
        </section>
      );
    case "header":
      return <HeaderLeaf node={node} />;
    case "stats":
      return <StatsLeaf node={node} />;
    case "progress":
      return <ProgressLeaf node={node} />;
    case "chart":
      return <ChartLeaf node={node} />;
    case "list":
      return <ListLeaf node={node} />;
    case "table":
      return <TableLeaf node={node} />;
    case "badges":
      return <BadgesLeaf node={node} />;
    case "toggles":
      return (
        <TogglesLeaf
          node={node}
          values={toggleValues}
          onToggle={onToggle}
        />
      );
    case "buttons":
      return (
        <ButtonsLeaf node={node} pressed={pressed} onPress={onPress} />
      );
    case "form":
      return (
        <FormLeaf node={node} pressed={pressed} onPress={onPress} />
      );
    case "text":
      return <TextLeaf text={node.text} />;
    case "unsupported":
      return (
        <div className="rich-ui__unsupported">
          Unsupported UI node: {node.label}
        </div>
      );
    default:
      return null;
  }
}

function UiPreview({ source, language = "ui", defer = false }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true, data: parseUiTree(source) };
    } catch (err) {
      return { ok: false, error: err?.message || "Invalid UI payload" };
    }
  }, [source]);

  const [tabState, setTabState] = useState({});
  const [toggleValues, setToggleValues] = useState({});
  const [pressed, setPressed] = useState(null);

  if (defer) {
    return (
      <div className="code-block rich-fence">
        <div className="code-block__header">
          <span className="code-block__lang">{language}</span>
        </div>
        <div className="rich-fence__preview">
          <div className="rich-fence__loading">UI when reply finishes…</div>
        </div>
      </div>
    );
  }

  if (!parsed.ok) {
    return (
      <FenceFrame language={language} source={source} error={parsed.error}>
        <div className="rich-fence__meta">Could not render UI.</div>
      </FenceFrame>
    );
  }

  return (
    <FenceFrame language={language} source={source}>
      <div className="rich-ui">
        <NodeView
          node={parsed.data}
          tabState={tabState}
          setTabState={setTabState}
          toggleValues={toggleValues}
          onToggle={(id, on) =>
            setToggleValues((prev) => ({ ...prev, [id]: on }))
          }
          pressed={pressed}
          onPress={(key) => {
            setPressed(key);
            window.setTimeout(() => setPressed(null), 280);
          }}
        />
        <footer className="rich-ui__footer">
          <span>UI preview</span>
          <span>Local controls only</span>
        </footer>
      </div>
    </FenceFrame>
  );
}

export default memo(UiPreview);
