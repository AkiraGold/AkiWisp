import { memo, useMemo, useState } from "react";
import FenceFrame from "./FenceFrame";

function str(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function asNode(raw, path = "0") {
  if (typeof raw === "string") {
    const label = str(raw);
    return label ? { id: path, label, children: [] } : null;
  }
  if (!raw || typeof raw !== "object") return null;
  const label = str(raw.label ?? raw.name ?? raw.title ?? raw.id);
  if (!label) return null;
  const kids = Array.isArray(raw.children)
    ? raw.children
    : Array.isArray(raw.nodes)
      ? raw.nodes
      : Array.isArray(raw.items)
        ? raw.items
        : [];
  return {
    id: path,
    label,
    meta: str(raw.meta ?? raw.detail ?? raw.type),
    children: kids
      .map((child, index) => asNode(child, `${path}.${index}`))
      .filter(Boolean),
  };
}

function parseTreePayload(source) {
  const data = JSON.parse(source);
  let roots = [];
  if (Array.isArray(data)) {
    roots = data.map((node, i) => asNode(node, String(i))).filter(Boolean);
  } else if (data && typeof data === "object") {
    if (Array.isArray(data.roots)) {
      roots = data.roots.map((node, i) => asNode(node, String(i))).filter(Boolean);
    } else if (Array.isArray(data.nodes)) {
      roots = data.nodes.map((node, i) => asNode(node, String(i))).filter(Boolean);
    } else if (Array.isArray(data.children) || data.label || data.name) {
      const root = asNode(data, "0");
      if (root) roots = [root];
    }
  }
  if (!roots.length) throw new Error("Tree needs nodes");
  return {
    title: typeof data?.title === "string" ? data.title.trim() : "",
    roots,
  };
}

function TreeNode({ node, depth, openIds, setOpenIds }) {
  const hasKids = node.children.length > 0;
  const open = openIds.has(node.id);

  return (
    <li className="rich-tree__node">
      <div className="rich-tree__row" style={{ paddingLeft: `${depth * 0.85}rem` }}>
        {hasKids ? (
          <button
            type="button"
            className="rich-tree__toggle"
            aria-expanded={open}
            aria-label={open ? "Collapse" : "Expand"}
            onClick={() =>
              setOpenIds((prev) => {
                const next = new Set(prev);
                if (next.has(node.id)) next.delete(node.id);
                else next.add(node.id);
                return next;
              })
            }
          >
            {open ? "▾" : "▸"}
          </button>
        ) : (
          <span className="rich-tree__leaf" aria-hidden="true">
            •
          </span>
        )}
        <span className="rich-tree__label">{node.label}</span>
        {node.meta ? <span className="rich-tree__meta">{node.meta}</span> : null}
      </div>
      {hasKids && open ? (
        <ul className="rich-tree__children">
          {node.children.map((child) => (
            <TreeNode
              key={child.id}
              node={child}
              depth={depth + 1}
              openIds={openIds}
              setOpenIds={setOpenIds}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function collectOpen(nodes, depth = 0, into = new Set()) {
  for (const node of nodes) {
    if (node.children.length && depth < 2) {
      into.add(node.id);
      collectOpen(node.children, depth + 1, into);
    }
  }
  return into;
}

function TreePreview({ source, language = "tree", defer = false }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true, data: parseTreePayload(source) };
    } catch (err) {
      return { ok: false, error: err?.message || "Invalid tree payload" };
    }
  }, [source]);

  const initialOpen = useMemo(() => {
    if (!parsed.ok) return new Set();
    return collectOpen(parsed.data.roots);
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
          <div className="rich-fence__loading">Tree when reply finishes…</div>
        </div>
      </div>
    );
  }

  if (!parsed.ok) {
    return (
      <FenceFrame language={language} source={source} error={parsed.error}>
        <div className="rich-fence__meta">Could not render tree.</div>
      </FenceFrame>
    );
  }

  const { title, roots } = parsed.data;

  return (
    <FenceFrame language={language} source={source}>
      <div className="rich-tree">
        {title ? <div className="rich-tree__title">{title}</div> : null}
        <ul className="rich-tree__roots">
          {roots.map((node) => (
            <TreeNode
              key={node.id}
              node={node}
              depth={0}
              openIds={openSet}
              setOpenIds={setOpenIds}
            />
          ))}
        </ul>
      </div>
    </FenceFrame>
  );
}

export default memo(TreePreview);
