import { memo, useMemo, useState } from "react";
import FenceFrame from "./FenceFrame";
import { chartColor, parseChartPayload } from "./chartData";

const W = 420;
const H = 220;
const PAD = { top: 16, right: 16, bottom: 36, left: 40 };

function extent(series) {
  let min = Infinity;
  let max = -Infinity;
  for (const s of series) {
    for (const p of s.points) {
      if (p.y < min) min = p.y;
      if (p.y > max) max = p.y;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1 };
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    return { min: min - pad, max: max + pad };
  }
  return { min: Math.min(0, min), max };
}

function formatValue(value) {
  if (Number.isInteger(value)) return String(value);
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function ChartTip({ tip }) {
  if (!tip) return null;
  return (
    <div
      className="rich-chart__tip"
      style={{ left: `${tip.left}%`, top: `${tip.top}%` }}
      role="tooltip"
    >
      {tip.title ? <div className="rich-chart__tip-title">{tip.title}</div> : null}
      {tip.lines.map((line) => (
        <div key={line.key} className="rich-chart__tip-row">
          {line.color ? (
            <span
              className="rich-chart__swatch"
              style={{ background: line.color }}
            />
          ) : null}
          <span>{line.text}</span>
        </div>
      ))}
    </div>
  );
}

function tipFromSvg(x, y, title, lines) {
  return {
    left: Math.max(8, Math.min(92, (x / W) * 100)),
    top: Math.max(8, Math.min(88, (y / H) * 100)),
    title,
    lines,
  };
}

function LineChart({ series }) {
  const [tip, setTip] = useState(null);
  const { min, max } = extent(series);
  const labels = series[0]?.points.map((p) => p.x) || [];
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const n = Math.max(labels.length, 1);

  const xAt = (i) => PAD.left + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const yAt = (v) => PAD.top + innerH - ((v - min) / (max - min || 1)) * innerH;

  return (
    <div className="rich-chart__canvas" onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="rich-chart__svg" role="img">
        {[0, 0.5, 1].map((t) => {
          const y = PAD.top + innerH * (1 - t);
          const val = min + (max - min) * t;
          return (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={W - PAD.right}
                y1={y}
                y2={y}
                className="rich-chart__grid"
              />
              <text
                x={PAD.left - 6}
                y={y + 3}
                className="rich-chart__axis"
                textAnchor="end"
              >
                {Number.isInteger(val) ? val : val.toFixed(1)}
              </text>
            </g>
          );
        })}
        {labels.map((label, i) => (
          <text
            key={`${label}-${i}`}
            x={xAt(i)}
            y={H - 10}
            className="rich-chart__axis"
            textAnchor="middle"
          >
            {label}
          </text>
        ))}
        {series.map((s, si) => {
          const d = s.points
            .map((p, i) => `${i === 0 ? "M" : "L"} ${xAt(i)} ${yAt(p.y)}`)
            .join(" ");
          return (
            <g key={s.name}>
              <path
                d={d}
                fill="none"
                stroke={chartColor(si)}
                strokeWidth="2.2"
              />
              {s.points.map((p, i) => (
                <circle
                  key={`dot-${i}`}
                  cx={xAt(i)}
                  cy={yAt(p.y)}
                  r="3.2"
                  fill={chartColor(si)}
                  className="rich-chart__dot"
                  pointerEvents="none"
                />
              ))}
            </g>
          );
        })}
        {labels.map((label, i) => {
          const ys = series.map((s) => s.points[i]?.y).filter((v) => v != null);
          const avgY = ys.length
            ? ys.reduce((a, b) => a + b, 0) / ys.length
            : 0;
          return (
            <rect
              key={`hit-${label}-${i}`}
              x={xAt(i) - Math.max(10, innerW / n / 2)}
              y={PAD.top}
              width={Math.max(20, innerW / n)}
              height={innerH}
              fill="transparent"
              className="rich-chart__hit"
              onMouseEnter={() =>
                setTip(
                  tipFromSvg(
                    xAt(i),
                    yAt(avgY) - 8,
                    String(label),
                    series
                      .map((s, si) => {
                        const point = s.points[i];
                        if (!point) return null;
                        return {
                          key: s.name,
                          color: chartColor(si),
                          text: `${s.name}: ${formatValue(point.y)}`,
                        };
                      })
                      .filter(Boolean)
                  )
                )
              }
            />
          );
        })}
      </svg>
      <ChartTip tip={tip} />
    </div>
  );
}

function BarChart({ series }) {
  const [tip, setTip] = useState(null);
  const [active, setActive] = useState(null);
  const { min, max } = extent(series);
  const labels = series[0]?.points.map((p) => p.x) || [];
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const groups = Math.max(labels.length, 1);
  const groupW = innerW / groups;
  const barW = Math.max(4, (groupW * 0.7) / Math.max(series.length, 1));
  const yAt = (v) => PAD.top + innerH - ((v - min) / (max - min || 1)) * innerH;
  const zeroY = yAt(0);

  return (
    <div className="rich-chart__canvas" onMouseLeave={() => { setTip(null); setActive(null); }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="rich-chart__svg" role="img">
        <line
          x1={PAD.left}
          x2={W - PAD.right}
          y1={zeroY}
          y2={zeroY}
          className="rich-chart__grid"
        />
        {labels.map((label, i) => (
          <text
            key={`${label}-${i}`}
            x={PAD.left + groupW * i + groupW / 2}
            y={H - 10}
            className="rich-chart__axis"
            textAnchor="middle"
          >
            {label}
          </text>
        ))}
        {series.map((s, si) =>
          s.points.map((p, i) => {
            const x =
              PAD.left +
              groupW * i +
              (groupW - barW * series.length) / 2 +
              si * barW;
            const y = yAt(p.y);
            const h = Math.abs(zeroY - y);
            const key = `${si}-${i}`;
            const isActive = active === key;
            return (
              <rect
                key={key}
                x={x}
                y={Math.min(y, zeroY)}
                width={barW * 0.9}
                height={Math.max(h, 1)}
                fill={chartColor(si)}
                opacity={isActive || !active ? 1 : 0.45}
                rx="2"
                className="rich-chart__hit"
                onMouseEnter={() => {
                  setActive(key);
                  setTip(
                    tipFromSvg(x + barW / 2, Math.min(y, zeroY) - 4, String(p.x), [
                      {
                        key: s.name,
                        color: chartColor(si),
                        text: `${s.name}: ${formatValue(p.y)}`,
                      },
                    ])
                  );
                }}
              />
            );
          })
        )}
      </svg>
      <ChartTip tip={tip} />
    </div>
  );
}

function PieChart({ slices }) {
  const [tip, setTip] = useState(null);
  const [active, setActive] = useState(null);
  const total = slices.reduce((sum, s) => sum + s.value, 0) || 1;
  const cx = 110;
  const cy = 110;
  const r = 78;
  let angle = -Math.PI / 2;

  const arcs = slices.map((slice, i) => {
    const sweep = (slice.value / total) * Math.PI * 2;
    const start = angle;
    angle += sweep;
    const end = angle;
    const mid = start + sweep / 2;
    const large = sweep > Math.PI ? 1 : 0;
    const x1 = cx + r * Math.cos(start);
    const y1 = cy + r * Math.sin(start);
    const x2 = cx + r * Math.cos(end);
    const y2 = cy + r * Math.sin(end);
    const d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`;
    return {
      ...slice,
      d,
      color: chartColor(i),
      pct: (slice.value / total) * 100,
      tipX: cx + r * 0.55 * Math.cos(mid),
      tipY: cy + r * 0.55 * Math.sin(mid),
    };
  });

  return (
    <div className="rich-chart__pie-wrap">
      <div
        className="rich-chart__canvas rich-chart__canvas--pie"
        onMouseLeave={() => { setTip(null); setActive(null); }}
      >
        <svg
          viewBox="0 0 220 220"
          className="rich-chart__svg rich-chart__svg--pie"
          role="img"
        >
          {arcs.map((arc, i) => (
            <path
              key={arc.label}
              d={arc.d}
              fill={arc.color}
              opacity={active == null || active === i ? 1 : 0.4}
              className="rich-chart__hit"
              onMouseEnter={() => {
                setActive(i);
                setTip({
                  left: (arc.tipX / 220) * 100,
                  top: (arc.tipY / 220) * 100,
                  title: arc.label,
                  lines: [
                    {
                      key: arc.label,
                      color: arc.color,
                      text: `${formatValue(arc.value)} · ${arc.pct.toFixed(0)}%`,
                    },
                  ],
                });
              }}
            />
          ))}
        </svg>
        <ChartTip tip={tip} />
      </div>
      <ul className="rich-chart__legend">
        {arcs.map((arc) => (
          <li key={arc.label}>
            <span
              className="rich-chart__swatch"
              style={{ background: arc.color }}
            />
            {arc.label}
            <span className="rich-chart__muted">{arc.pct.toFixed(0)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ChartView({ data }) {
  const { title, type, series, slices } = data;
  return (
    <div className="rich-chart">
      {title ? <div className="rich-chart__title">{title}</div> : null}
      {type === "pie" ? (
        <PieChart slices={slices} />
      ) : type === "line" ? (
        <LineChart series={series} />
      ) : (
        <BarChart series={series} />
      )}
      {type !== "pie" && series.length > 1 ? (
        <ul className="rich-chart__legend">
          {series.map((s, i) => (
            <li key={s.name}>
              <span
                className="rich-chart__swatch"
                style={{ background: chartColor(i) }}
              />
              {s.name}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ChartPreview({ source, language = "chart", defer = false }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true, data: parseChartPayload(source) };
    } catch (err) {
      return { ok: false, error: err?.message || "Invalid chart payload" };
    }
  }, [source]);

  if (defer) {
    return (
      <div className="code-block rich-fence">
        <div className="code-block__header">
          <span className="code-block__lang">{language}</span>
        </div>
        <div className="rich-fence__preview">
          <div className="rich-fence__loading">Chart when reply finishes…</div>
        </div>
      </div>
    );
  }

  if (!parsed.ok) {
    return (
      <FenceFrame language={language} source={source} error={parsed.error}>
        <div className="rich-fence__meta">Could not render chart.</div>
      </FenceFrame>
    );
  }

  return (
    <FenceFrame language={language} source={source}>
      <ChartView data={parsed.data} />
    </FenceFrame>
  );
}

export default memo(ChartPreview);
