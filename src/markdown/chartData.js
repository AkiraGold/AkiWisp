const COLORS = [
  "var(--primary)",
  "#2a9d8f",
  "#e9c46a",
  "#e76f51",
  "#6c757d",
  "#4cc9f0",
];

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function str(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function asPoint(raw, index) {
  if (Array.isArray(raw) && raw.length >= 2) {
    const y = num(raw[1]);
    if (y == null) return null;
    return { x: str(raw[0]) || String(index + 1), y };
  }
  if (!raw || typeof raw !== "object") return null;
  const y = num(raw.y ?? raw.value ?? raw.v);
  if (y == null) return null;
  return {
    x: str(raw.x ?? raw.label ?? raw.name ?? raw.t) || String(index + 1),
    y,
  };
}

function asSeries(raw, index) {
  if (Array.isArray(raw)) {
    const points = raw.map(asPoint).filter(Boolean);
    if (!points.length) return null;
    return { name: `Series ${index + 1}`, points };
  }
  if (!raw || typeof raw !== "object") return null;
  const list = Array.isArray(raw.points)
    ? raw.points
    : Array.isArray(raw.data)
      ? raw.data
      : Array.isArray(raw.values)
        ? raw.values
        : null;
  if (!list) return null;
  const points = list.map(asPoint).filter(Boolean);
  if (!points.length) return null;
  return {
    name: str(raw.name || raw.label) || `Series ${index + 1}`,
    points,
  };
}

function asSlice(raw, index) {
  if (Array.isArray(raw) && raw.length >= 2) {
    const value = num(raw[1]);
    if (value == null || value < 0) return null;
    return { label: str(raw[0]) || `Slice ${index + 1}`, value };
  }
  if (!raw || typeof raw !== "object") return null;
  const value = num(raw.value ?? raw.y ?? raw.v);
  if (value == null || value < 0) return null;
  return {
    label: str(raw.label ?? raw.name ?? raw.x) || `Slice ${index + 1}`,
    value,
  };
}

export function chartColor(index) {
  return COLORS[index % COLORS.length];
}

export function parseChartPayload(source) {
  const data = JSON.parse(source);
  if (!data || typeof data !== "object") {
    throw new Error("Chart payload must be a JSON object");
  }

  const title = str(data.title) || "";
  let type = String(data.type || data.chart || "bar")
    .trim()
    .toLowerCase();
  if (type === "column") type = "bar";
  if (!["line", "bar", "pie"].includes(type)) {
    type = Array.isArray(data.slices) ? "pie" : "bar";
  }

  if (type === "pie") {
    const rawSlices = Array.isArray(data.slices)
      ? data.slices
      : Array.isArray(data.data)
        ? data.data
        : Array.isArray(data.series?.[0]?.points)
          ? data.series[0].points
          : null;
    if (!rawSlices?.length) throw new Error("Pie chart needs slices");
    const slices = rawSlices.map(asSlice).filter(Boolean);
    if (!slices.length) throw new Error("No valid pie slices");
    return { title, type: "pie", slices, series: [] };
  }

  let series = [];
  if (Array.isArray(data.series)) {
    series = data.series.map(asSeries).filter(Boolean);
  } else if (Array.isArray(data.points) || Array.isArray(data.data)) {
    const one = asSeries(
      { name: str(data.name) || "Series", points: data.points || data.data },
      0
    );
    if (one) series = [one];
  }

  if (!series.length) throw new Error("Chart needs series points");
  return { title, type, series, slices: [] };
}
