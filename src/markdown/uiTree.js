import { parseFenceJson } from "./parseFenceJson";

function str(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function tone(raw) {
  const value = String(raw || "muted").trim().toLowerCase();
  if (["ok", "success", "online", "good", "green"].includes(value)) return "ok";
  if (["warn", "warning", "pending", "yellow"].includes(value)) return "warn";
  if (["danger", "error", "offline", "bad", "red"].includes(value)) return "danger";
  if (["info", "blue", "note"].includes(value)) return "info";
  return "muted";
}

function asBadge(raw) {
  if (!raw) return null;
  if (typeof raw === "string") {
    const label = str(raw);
    return label ? { label, tone: "muted" } : null;
  }
  const label = str(raw.label ?? raw.text ?? raw.status ?? raw.name);
  if (!label) return null;
  return { label, tone: tone(raw.tone ?? raw.status ?? raw.kind) };
}

function asStat(raw) {
  if (!raw || typeof raw !== "object") return null;
  const label = str(raw.label ?? raw.name ?? raw.title);
  const value = str(raw.value ?? raw.v);
  if (!label || value == null) return null;
  return {
    label,
    value,
    unit: str(raw.unit),
    hint: str(raw.hint ?? raw.meta ?? raw.sub),
    delta: str(raw.delta ?? raw.change),
    tone: str(raw.tone ?? raw.deltaTone ?? raw.delta_tone),
  };
}

function asProgress(raw) {
  if (!raw || typeof raw !== "object") return null;
  const label = str(raw.label ?? raw.name ?? raw.title);
  const value = num(raw.value ?? raw.current ?? raw.pct ?? raw.percent);
  if (!label || value == null) return null;
  const max = num(raw.max) ?? 100;
  const pct = Math.max(0, Math.min(100, (value / (max || 1)) * 100));
  return {
    label,
    value,
    max,
    pct,
    display: str(raw.display),
  };
}

function asListItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = str(raw.name ?? raw.device ?? raw.title ?? raw.label);
  if (!name) return null;
  return {
    name,
    meta: str(raw.meta ?? raw.role ?? raw.kind ?? raw.type ?? raw.ip ?? raw.address),
    status: asBadge(raw.status ?? raw.badge),
  };
}

function asTableRow(raw, columns) {
  if (Array.isArray(raw)) {
    return { cells: raw.map((c) => str(c) || ""), status: null };
  }
  if (!raw || typeof raw !== "object") return null;
  if (Array.isArray(raw.cells)) {
    return {
      cells: raw.cells.map((c) => str(c) || ""),
      status: asBadge(raw.status),
    };
  }
  if (columns.length) {
    return {
      cells: columns.map((col) => {
        const key = col.toLowerCase().replace(/\s+/g, "");
        return (
          str(
            raw[col] ??
              raw[key] ??
              raw[col.toLowerCase()] ??
              (key.includes("status") ? raw.status?.label ?? raw.status : null)
          ) || ""
        );
      }),
      status: asBadge(raw.status),
    };
  }
  return {
    cells: [
      str(raw.device ?? raw.name ?? raw.label) || "",
      str(raw.ip ?? raw.address) || "",
      str(raw.status?.label ?? raw.status) || "",
    ],
    status: asBadge(raw.status),
  };
}

function asToggle(raw) {
  if (!raw || typeof raw !== "object") return null;
  const label = str(raw.label ?? raw.name);
  if (!label) return null;
  return {
    id: str(raw.id) || label,
    label,
    on: Boolean(raw.on ?? raw.enabled ?? raw.value),
    hint: str(raw.hint ?? raw.meta),
  };
}

function asActionKind(raw) {
  const value = String(raw || "press")
    .trim()
    .toLowerCase();
  if (value === "send" || value === "submit") return "send";
  if (value === "copy" || value === "clipboard") return "copy";
  return "press";
}

function asButton(raw) {
  if (typeof raw === "string") {
    const label = str(raw);
    return label ? { label, variant: "default", action: "press" } : null;
  }
  if (!raw || typeof raw !== "object") return null;
  const label = str(raw.label ?? raw.name ?? raw.text);
  if (!label) return null;
  const variant = String(raw.variant ?? raw.kind ?? "default")
    .trim()
    .toLowerCase();
  return {
    label,
    variant: ["primary", "danger", "ghost"].includes(variant)
      ? variant
      : "default",
    action: asActionKind(raw.action ?? raw.onClick ?? raw.intent),
  };
}

function asOption(raw) {
  if (typeof raw === "string" || typeof raw === "number") {
    const label = str(raw);
    return label ? { value: label, label } : null;
  }
  if (!raw || typeof raw !== "object") return null;
  const label = str(raw.label ?? raw.name ?? raw.text ?? raw.value);
  if (!label) return null;
  return { value: str(raw.value) || label, label };
}

function asField(raw, index) {
  if (!raw || typeof raw !== "object") return null;
  const control = String(
    raw.control ?? raw.input ?? raw.field ?? raw.type ?? "text"
  )
    .trim()
    .toLowerCase();
  const normalized =
    control === "checkbox" || control === "checkboxes" || control === "multi"
      ? "checks"
      : control === "radios" || control === "choice"
        ? "radio"
        : control === "range"
          ? "slider"
          : control === "input"
            ? "text"
            : control;
  if (
    !["text", "textarea", "number", "radio", "select", "checks", "slider"].includes(
      normalized
    )
  ) {
    return null;
  }

  const label = str(raw.label ?? raw.title ?? raw.name) || `Field ${index + 1}`;
  const name = str(raw.name ?? raw.id) || `field_${index}`;
  const options = (Array.isArray(raw.options) ? raw.options : [])
    .map(asOption)
    .filter(Boolean);

  let value = raw.value ?? raw.default ?? raw.defaultValue;
  if (normalized === "checks") {
    value = Array.isArray(value)
      ? value.map((v) => str(v)).filter(Boolean)
      : [];
  } else if (normalized === "slider" || normalized === "number") {
    const n = num(value);
    value = n == null ? (str(value) || "") : n;
  } else {
    value = value == null ? "" : str(value) || String(value);
  }

  return {
    name,
    label,
    control: normalized,
    options,
    value,
    placeholder: str(raw.placeholder ?? raw.hint),
    hint: str(raw.hint ?? raw.help ?? raw.description),
    min: num(raw.min),
    max: num(raw.max),
    step: num(raw.step),
  };
}

function childList(raw) {
  if (Array.isArray(raw?.children)) return raw.children;
  if (Array.isArray(raw?.items) && !isLeafType(raw?.type || raw?.kind)) {
    return raw.items;
  }
  if (raw?.child) return [raw.child];
  return [];
}

function isLeafType(type) {
  return [
    "stats",
    "kpi",
    "chart",
    "progress",
    "table",
    "list",
    "devices",
    "badges",
    "toggles",
    "settings",
    "buttons",
    "actions",
    "text",
    "note",
    "header",
    "form",
  ].includes(type);
}

function parseNode(raw, path = "0") {
  if (raw == null) return null;

  if (typeof raw === "string") {
    const text = str(raw);
    return text ? { id: path, type: "text", text } : null;
  }

  if (Array.isArray(raw)) {
    const children = raw
      .map((child, i) => parseNode(child, `${path}.${i}`))
      .filter(Boolean);
    return children.length
      ? { id: path, type: "stack", children }
      : null;
  }

  if (typeof raw !== "object") return null;

  const type = String(raw.type || raw.kind || "")
    .trim()
    .toLowerCase();
  const id = str(raw.id) || path;

  if (type === "stack" || type === "column" || type === "v") {
    const children = childList(raw)
      .map((child, i) => parseNode(child, `${id}.${i}`))
      .filter(Boolean);
    return { id, type: "stack", children };
  }

  if (type === "row" || type === "grid" || type === "h") {
    const columns = Math.min(4, Math.max(2, num(raw.columns) || 2));
    const children = childList(raw)
      .map((child, i) => parseNode(child, `${id}.${i}`))
      .filter(Boolean);
    return { id, type: "row", columns, children };
  }

  if (type === "tabs") {
    const tabs = (Array.isArray(raw.tabs) ? raw.tabs : [])
      .map((tab, i) => {
        if (!tab || typeof tab !== "object") return null;
        const label = str(tab.label ?? tab.name ?? tab.title) || `Tab ${i + 1}`;
        const tabId = str(tab.id) || `${id}-tab-${i}`;
        const child = parseNode(
          tab.child ?? tab.content ?? tab.body ??
            (Array.isArray(tab.children)
              ? { type: "stack", children: tab.children }
              : Array.isArray(tab.blocks)
                ? { type: "stack", children: tab.blocks }
                : null),
          `${tabId}.c`
        );
        return { id: tabId, label, child };
      })
      .filter(Boolean);
    if (!tabs.length) return { id, type: "unsupported", label: "tabs" };
    return { id, type: "tabs", tabs };
  }

  if (type === "section") {
    const child = parseNode(
      raw.child ??
        raw.content ??
        (Array.isArray(raw.children)
          ? { type: "stack", children: raw.children }
          : Array.isArray(raw.blocks)
            ? { type: "stack", children: raw.blocks }
            : null),
      `${id}.c`
    );
    return {
      id,
      type: "section",
      title: str(raw.title ?? raw.label ?? raw.name),
      child,
    };
  }

  if (type === "header") {
    return {
      id,
      type: "header",
      title: str(raw.title ?? raw.name ?? raw.label) || "Panel",
      subtitle: str(raw.subtitle ?? raw.tagline),
      meta: str(raw.meta ?? raw.device ?? raw.endpoint),
      version: str(raw.version),
      badge: asBadge(raw.badge ?? raw.status),
    };
  }

  if (type === "stats" || type === "kpi") {
    const items = (
      Array.isArray(raw.items)
        ? raw.items
        : Array.isArray(raw.stats)
          ? raw.stats
          : []
    )
      .map(asStat)
      .filter(Boolean);
    if (!items.length) return { id, type: "unsupported", label: "stats" };
    return { id, type: "stats", title: str(raw.title), items };
  }

  if (type === "progress") {
    const items = (
      Array.isArray(raw.items)
        ? raw.items
        : Array.isArray(raw.bars)
          ? raw.bars
          : []
    )
      .map(asProgress)
      .filter(Boolean);
    if (!items.length) return { id, type: "unsupported", label: "progress" };
    return { id, type: "progress", title: str(raw.title), items };
  }

  if (type === "chart") {
    return {
      id,
      type: "chart",
      chart: {
        title: str(raw.title),
        type: str(raw.chartType ?? raw.chart ?? raw.chartKind) || "line",
        series: raw.series,
        points: raw.points,
        data: raw.data,
        slices: raw.slices,
        name: raw.name,
      },
    };
  }

  if (type === "table") {
    const columns = Array.isArray(raw.columns)
      ? raw.columns.map((c) => str(c)).filter(Boolean)
      : ["Device", "IP address", "Status"];
    const rows = (Array.isArray(raw.rows) ? raw.rows : [])
      .map((row) => asTableRow(row, columns))
      .filter(Boolean);
    if (!rows.length) return { id, type: "unsupported", label: "table" };
    return {
      id,
      type: "table",
      title: str(raw.title),
      columns,
      rows,
      footnote: str(raw.footnote ?? raw.note),
    };
  }

  if (type === "list" || type === "devices") {
    const items = (Array.isArray(raw.items) ? raw.items : [])
      .map(asListItem)
      .filter(Boolean);
    if (!items.length) return { id, type: "unsupported", label: "list" };
    return {
      id,
      type: "list",
      title: str(raw.title),
      items,
      footnote: str(raw.footnote ?? raw.note),
    };
  }

  if (type === "badges") {
    const items = (Array.isArray(raw.items) ? raw.items : [])
      .map(asBadge)
      .filter(Boolean);
    if (!items.length) return { id, type: "unsupported", label: "badges" };
    return { id, type: "badges", title: str(raw.title), items };
  }

  if (type === "toggles" || type === "settings") {
    const items = (Array.isArray(raw.items) ? raw.items : [])
      .map(asToggle)
      .filter(Boolean);
    if (!items.length) return { id, type: "unsupported", label: "toggles" };
    return { id, type: "toggles", title: str(raw.title), items };
  }

  if (type === "buttons" || type === "actions") {
    const items = (Array.isArray(raw.items) ? raw.items : Array.isArray(raw.buttons) ? raw.buttons : [])
      .map(asButton)
      .filter(Boolean);
    if (!items.length) return { id, type: "unsupported", label: "buttons" };
    return { id, type: "buttons", title: str(raw.title), items };
  }

  if (type === "form") {
    const fields = (Array.isArray(raw.fields) ? raw.fields : [])
      .map(asField)
      .filter(Boolean);
    const actions = (
      Array.isArray(raw.actions)
        ? raw.actions
        : Array.isArray(raw.buttons)
          ? raw.buttons
          : []
    )
      .map(asButton)
      .filter(Boolean);
    if (!fields.length && !actions.length) {
      return { id, type: "unsupported", label: "form" };
    }
    return {
      id,
      type: "form",
      title: str(raw.title),
      subtitle: str(raw.subtitle ?? raw.description),
      fields,
      actions,
    };
  }

  if (type === "text" || type === "note") {
    const text = str(raw.text ?? raw.body ?? raw.content ?? raw.value);
    if (!text) return null;
    return { id, type: "text", text };
  }

  if (!type) {
    const children = [];
    if (raw.title || raw.subtitle || raw.badge || raw.meta || raw.version) {
      children.push(
        parseNode(
          {
            type: "header",
            title: raw.title,
            subtitle: raw.subtitle,
            meta: raw.meta,
            version: raw.version,
            badge: raw.badge,
          },
          `${id}.h`
        )
      );
    }
    const nested = childList(raw);
    nested.forEach((child, i) => {
      children.push(parseNode(child, `${id}.${i}`));
    });
    if (Array.isArray(raw.blocks)) {
      raw.blocks.forEach((child, i) => {
        children.push(parseNode(child, `${id}.b${i}`));
      });
    }
    const filtered = children.filter(Boolean);
    if (filtered.length) return { id, type: "stack", children: filtered };
  }

  return {
    id,
    type: "unsupported",
    label: type || "node",
  };
}

export function formatFormPayload(title, fields, values) {
  const lines = [
    "Form submission — use these answers; do not re-emit the same form.",
  ];
  if (title) lines.push(title);
  for (const field of fields) {
    const raw = values[field.name];
    let display = "";
    if (field.control === "checks") {
      const list = Array.isArray(raw) ? raw : [];
      display = list.length ? list.join(", ") : "—";
    } else if (raw == null || raw === "") {
      display = "—";
    } else {
      display = String(raw);
    }
    lines.push(`- ${field.label}: ${display}`);
  }
  return lines.join("\n");
}

export function parseUiTree(source) {
  const data = parseFenceJson(source);
  const root = parseNode(data, "root");
  if (!root) throw new Error("UI tree is empty");
  return root;
}
