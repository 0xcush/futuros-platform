import { useMemo, useState } from "react";
// Granular d3 submodule imports keep the sparkline off the heavy full-d3
// bundle. Sparkline is on the eager atlas path (CountryOverviewSection /
// IndicatorsBlock), so pulling all of d3 here would drag the entire charts
// vendor chunk onto first paint. These submodules are transitive deps of the
// installed `d3` meta-package — no new dependency.
import { scaleLinear } from "d3-scale";
import { extent } from "d3-array";
import { line, area as areaGen, curveMonotoneX } from "d3-shape";

// Compact axis-tick formatter — bare numbers, no unit suffix.
function fmtTick(v: number): string {
  const a = Math.abs(v);
  if (a === 0) return "0";
  if (a >= 1_000_000) return `${(v / 1_000_000).toFixed(a >= 10_000_000 ? 0 : 1)}M`;
  if (a >= 1_000) return `${(v / 1_000).toFixed(a >= 10_000 ? 0 : 1)}k`;
  if (a >= 100) return v.toFixed(0);
  if (a >= 1) return `${Math.round(v * 10) / 10}`;
  return `${Math.round(v * 100) / 100}`;
}

export function Sparkline({
  data,
  width = 120,
  height = 32,
  color = "var(--accent)",
  strokeWidth = 1.5,
  fill = true,
  axes = false,
  unit,
  yDomain,
  ariaLabel,
  interactive = false,
  refValue,
}: {
  data: { year: number; value: number }[];
  width?: number;
  height?: number;
  color?: string;
  strokeWidth?: number;
  fill?: boolean;
  /** Render labeled, numbered X (years) + Y (value) axes. For full-size charts only — leave off for inline ≤28px sparklines. */
  axes?: boolean;
  /** Y-axis unit label (e.g. "tCO₂", "%"), shown top-left when axes are on. */
  unit?: string;
  /** Fixed Y domain, e.g. [0, 100] for composite scores. Defaults to padded data extent. */
  yDomain?: [number, number];
  ariaLabel?: string;
  /** Hover crosshair + tooltip (year · value · Δ vs first point). For full-size charts only. */
  interactive?: boolean;
  /** Dashed horizontal reference line (e.g. the series' starting value) to make drift visible. */
  refValue?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const chart = useMemo(() => {
    if (!data.length) return null;
    // Reserve gutters for tick labels only when axes are shown; otherwise the
    // geometry is identical to the original inline sparkline.
    const M = axes
      ? { top: 10, right: 10, bottom: 18, left: 38 }
      : { top: 2, right: 0, bottom: 0, left: 0 };
    const x = scaleLinear()
      .domain(extent(data, (p) => p.year) as [number, number])
      .range([M.left, width - M.right]);
    const yExt = (yDomain ?? (extent(data, (p) => p.value) as [number, number])) as [number, number];
    const pad = yDomain ? 0 : (yExt[1] - yExt[0]) * 0.15 || 1;
    const yTop = M.top;
    const yBot = axes ? height - M.bottom : height - 2;
    const y = scaleLinear().domain([yExt[0] - pad, yExt[1] + pad]).range([yBot, yTop]);
    const baseline = axes ? yBot : height; // area fills down to the plot floor
    const lineGen = line<{ year: number; value: number }>().x((p) => x(p.year)).y((p) => y(p.value)).curve(curveMonotoneX);
    const ar = areaGen<{ year: number; value: number }>().x((p) => x(p.year)).y0(baseline).y1((p) => y(p.value)).curve(curveMonotoneX);
    const lastP = data[data.length - 1];

    let xTicks: { v: number; px: number }[] = [];
    let yTicks: { v: number; py: number }[] = [];
    if (axes) {
      // Integer year ticks, evenly spaced, always including first & last.
      const [yr0, yr1] = x.domain().map(Math.round) as [number, number];
      const span = Math.max(1, yr1 - yr0);
      const target = Math.min(6, span + 1);
      const step = Math.max(1, Math.round(span / Math.max(1, target - 1)));
      const years: number[] = [];
      for (let yr = yr0; yr < yr1; yr += step) years.push(yr);
      years.push(yr1);
      xTicks = years.map((v) => ({ v, px: x(v) }));
      yTicks = y.ticks(height < 110 ? 3 : 4).map((v) => ({ v, py: y(v) }));
    }

    return {
      d: lineGen(data) ?? "",
      area: ar(data) ?? "",
      last: { x: x(lastP.year), y: y(lastP.value) },
      points: data.map((p) => ({ px: x(p.year), py: y(p.value), year: p.year, value: p.value })),
      refY: refValue != null ? y(refValue) : null,
      M, xTicks, yTicks, yBot, yTop,
    };
  }, [data, width, height, axes, unit, yDomain, refValue]);

  if (!data.length) return <div className="text-ink-dim text-xs">—</div>;
  if (!chart) return null;
  const { d, area, last, points, refY, M, xTicks, yTicks, yBot, yTop } = chart;

  const hovered = interactive && hover != null ? points[hover] : null;
  const hoverDelta = hovered ? hovered.value - points[0].value : 0;

  return (
    <svg
      width={width}
      height={height}
      className="block"
      {...(axes ? { role: "img" as const, "aria-label": ariaLabel ?? "serie temporal" } : { "aria-hidden": true })}
      {...(interactive
        ? {
            onPointerMove: (e: React.PointerEvent<SVGSVGElement>) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const mx = e.clientX - rect.left;
              let best = 0;
              let bestDist = Infinity;
              for (let i = 0; i < points.length; i++) {
                const dist = Math.abs(points[i].px - mx);
                if (dist < bestDist) { bestDist = dist; best = i; }
              }
              setHover(best);
            },
            onPointerLeave: () => setHover(null),
            style: { touchAction: "none" as const, cursor: "crosshair" as const },
          }
        : {})}
    >
      {axes && (
        <g>
          {/* Y gridlines + numeric tick labels (drawn behind the series) */}
          {yTicks.map(({ v, py }) => (
            <g key={`y${v}`}>
              <line x1={M.left} x2={width - M.right} y1={py} y2={py} stroke="var(--color-line-soft)" strokeWidth={1} />
              <text
                x={M.left - 6}
                y={py}
                textAnchor="end"
                dominantBaseline="middle"
                fontFamily="var(--font-mono)"
                fontSize={9}
                fill="var(--color-ink-mute)"
              >
                {fmtTick(v)}
              </text>
            </g>
          ))}
          {/* Y-axis unit label, top-left */}
          {unit && (
            <text x={M.left} y={yTop - 2} textAnchor="start" fontFamily="var(--font-mono)" fontSize={9} fill="var(--color-ink-dim)">
              {unit}
            </text>
          )}
          {/* X baseline */}
          <line x1={M.left} x2={width - M.right} y1={yBot} y2={yBot} stroke="var(--color-line)" strokeWidth={1} />
          {/* X year ticks */}
          {xTicks.map(({ v, px }, i) => (
            <text
              key={`x${v}`}
              x={px}
              y={yBot + 12}
              textAnchor={i === 0 ? "start" : i === xTicks.length - 1 ? "end" : "middle"}
              fontFamily="var(--font-mono)"
              fontSize={9}
              fill="var(--color-ink-mute)"
            >
              {v}
            </text>
          ))}
        </g>
      )}
      {fill && <path d={area} fill={color} fillOpacity={0.12} />}
      {/* Dashed reference line at refValue (e.g. the starting level) — makes cumulative drift legible */}
      {refY != null && refY >= yTop && refY <= yBot && (
        <line
          x1={M.left}
          x2={width - M.right}
          y1={refY}
          y2={refY}
          stroke="var(--color-ink-dim)"
          strokeWidth={1}
          strokeDasharray="2 3"
          opacity={0.6}
        />
      )}
      <path d={d} fill="none" stroke={color} strokeWidth={strokeWidth} />
      {last && <circle cx={last.x} cy={last.y} r={2.5} fill={color} />}
      {/* Hover crosshair + tooltip */}
      {hovered && (
        <g pointerEvents="none">
          <line x1={hovered.px} x2={hovered.px} y1={yTop} y2={yBot} stroke="var(--color-ink-dim)" strokeWidth={1} opacity={0.5} />
          <circle cx={hovered.px} cy={hovered.py} r={3.5} fill="var(--color-paper)" stroke={color} strokeWidth={1.5} />
          {(() => {
            const label = `${hovered.year} · ${fmtTick(hovered.value)}${unit ? ` ${unit}` : ""}`;
            const deltaLabel = `Δ ${hoverDelta >= 0 ? "+" : ""}${fmtTick(hoverDelta)}`;
            const boxW = Math.max(label.length, deltaLabel.length) * 5.8 + 12;
            const boxH = 28;
            const flip = hovered.px + 8 + boxW > width;
            const bx = flip ? hovered.px - 8 - boxW : hovered.px + 8;
            const by = Math.max(yTop, Math.min(hovered.py - boxH - 4, yBot - boxH));
            return (
              <g>
                <rect x={bx} y={by} width={boxW} height={boxH} rx={2} fill="var(--color-paper)" stroke="var(--color-line)" strokeWidth={1} fillOpacity={0.95} />
                <text x={bx + 6} y={by + 11} fontFamily="var(--font-mono)" fontSize={9} fill="var(--color-ink)">
                  {label}
                </text>
                <text x={bx + 6} y={by + 22} fontFamily="var(--font-mono)" fontSize={9} fill={hoverDelta >= 0 ? color : "var(--bad)"}>
                  {deltaLabel}
                </text>
              </g>
            );
          })()}
        </g>
      )}
    </svg>
  );
}
