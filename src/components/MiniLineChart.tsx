/**
 * Compact line chart used inside ParameterAccordion rows.
 * Years on X axis, composite score (0-100) on Y axis.
 *
 * Pure SVG. Drop-in replacement for MiniBarChart with the same prop shape.
 */

interface MiniLineChartProps {
  values: { year: number; score: number }[];
  width?: number;
  height?: number;
  color?: string;
  /** Bumps the marker dot for the highlighted year (default: latest). */
  highlightYear?: number;
  ariaLabel?: string;
}

export function MiniLineChart({
  values,
  width = 110,
  height = 34,
  color = "var(--accent)",
  highlightYear,
  ariaLabel,
}: MiniLineChartProps) {
  if (!values.length) {
    return <div style={{ width, height }} aria-label={ariaLabel} />;
  }

  const padX = 2;
  const padY = 3;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const n = values.length;

  // Fixed 0-100 score range so charts read consistently across parameters.
  const yMin = 0;
  const yMax = 100;

  const xFor = (i: number) => padX + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const yFor = (s: number) => padY + innerH - ((s - yMin) / (yMax - yMin)) * innerH;

  const points = values.map((v, i) => [xFor(i), yFor(v.score)] as const);
  const linePath = points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  // Area fill under the line.
  const areaPath =
    `M${points[0][0].toFixed(2)},${(padY + innerH).toFixed(2)} ` +
    points.map(([x, y]) => `L${x.toFixed(2)},${y.toFixed(2)}`).join(" ") +
    ` L${points[points.length - 1][0].toFixed(2)},${(padY + innerH).toFixed(2)} Z`;

  const latestYear = highlightYear ?? values[values.length - 1]?.year;
  const lastPoint = points[points.length - 1];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel ?? "tendencia"}
      style={{ display: "block", overflow: "visible" }}
    >
      {/* baseline (zero/min line) */}
      <line
        x1={padX}
        y1={padY + innerH}
        x2={padX + innerW}
        y2={padY + innerH}
        stroke={color}
        strokeOpacity={0.18}
        strokeWidth={0.5}
      />
      {/* area */}
      <path d={areaPath} fill={color} fillOpacity={0.10} />
      {/* line */}
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth={1.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.95}
      />
      {/* highlight marker on latest */}
      {lastPoint && (
        <>
          <circle cx={lastPoint[0]} cy={lastPoint[1]} r={2.4} fill={color} opacity={0.25} />
          <circle cx={lastPoint[0]} cy={lastPoint[1]} r={1.4} fill={color} />
        </>
      )}
      {/* invisible dot on highlightYear if not the latest (rare) */}
      {highlightYear != null &&
        highlightYear !== values[values.length - 1]?.year &&
        values.findIndex((v) => v.year === highlightYear) >= 0 && (
          <circle
            cx={xFor(values.findIndex((v) => v.year === highlightYear))}
            cy={yFor(values[values.findIndex((v) => v.year === highlightYear)]!.score)}
            r={1.2}
            fill={color}
            opacity={0.7}
          />
        )}
    </svg>
  );
}

// Back-compat alias so existing imports of MiniBarChart keep working.
export { MiniLineChart as MiniBarChart };
