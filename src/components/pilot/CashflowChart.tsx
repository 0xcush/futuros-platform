import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useT, useLang } from "@/i18n/I18nProvider";
import { cashflowSeries } from "@/lib/pilot-engine";
import { ChartRange } from "@/components/charts/ChartRange";
import { formatYearRange } from "@/lib/chart-range";
import type { PilotTemplate } from "@/types/pilot";

/**
 * Year-by-year cashflow projection for the current slider configuration.
 * Stacked bars (capex down at year 0; opex down vs benefit up for years ≥ 1)
 * overlaid with a cumulative line. The cumulative crossing zero is the
 * payback point — annotated inline so the chart answers "when does this
 * recover?" at a glance.
 *
 * The bars are gradient-filled, rounded, and animate: they grow from the zero
 * baseline on mount and re-tween whenever the sliders change, and hovering a
 * year lifts that column to full strength while dimming the rest. The
 * cumulative line draws itself in.
 */
export function CashflowChart({
  template,
  state,
}: {
  template: PilotTemplate;
  state: Record<string, number>;
}) {
  const t = useT();
  const { lang } = useLang();
  const [hover, setHover] = useState<number | null>(null);

  const series = useMemo(() => cashflowSeries(template, state), [template, state]);
  // A key that changes with the data so framer-motion replays the grow-in when
  // the slider configuration changes shape.
  const animKey = useMemo(
    () => series.map((s) => `${s.benefit}|${s.opex}|${s.capex}`).join(","),
    [series],
  );

  if (series.length === 0) return null;

  // Compute max magnitudes for scaling
  // Floor at 1 so all-zero economics can't make yScale divide by zero (NaN SVG).
  const maxBar = Math.max(
    1,
    ...series.map((s) => Math.max(s.benefit, s.opex + s.capex)),
  );
  const cumMax = Math.max(...series.map((s) => s.cumulative));
  const cumMin = Math.min(...series.map((s) => s.cumulative));
  const cumRange = Math.max(1, cumMax - cumMin);

  // Find payback year (cumulative ≥ 0 for first time after year 0)
  const paybackYear = (() => {
    for (let i = 1; i < series.length; i++) {
      if (series[i].cumulative >= 0 && series[i - 1].cumulative < 0) return series[i].year;
    }
    return null;
  })();

  const W = 760;
  const H = 300;
  const M = { top: 28, right: 72, bottom: 36, left: 72 };
  const innerW = W - M.left - M.right;
  const innerH = H - M.top - M.bottom;
  const xBand = innerW / series.length;
  const barW = Math.max(14, xBand * 0.56);

  // Bar y scale: centered at zero; +ve goes up (benefit), -ve goes down (capex/opex)
  const yScale = (v: number) => {
    const half = innerH / 2;
    return M.top + half - (v / maxBar) * half;
  };
  const zeroY = M.top + innerH / 2;

  // Cumulative line scale (separate, dim, on the right axis)
  const cumScale = (v: number) => {
    const pad = innerH * 0.08;
    return M.top + pad + ((cumMax - v) / cumRange) * (innerH - pad * 2);
  };

  const fmt = (v: number) => formatUsd(v, lang);

  // Y-axis ticks (left = bar scale, right = cumulative scale).
  const barTicks = [maxBar, maxBar / 2, 0, -maxBar / 2, -maxBar];
  const cumTicks = (() => {
    if (cumRange === 0) return [cumMax];
    const lo = Math.min(0, cumMin);
    const hi = Math.max(0, cumMax);
    const out = [hi, (hi + lo) / 2, lo];
    if (lo < 0 && hi > 0 && !out.includes(0)) out.splice(2, 0, 0);
    return out;
  })();

  const cumPoints = series
    .map((s, i) => `${M.left + i * xBand + xBand / 2},${cumScale(s.cumulative)}`)
    .join(" ");

  const dimmed = (i: number) => (hover != null && hover !== i ? 0.32 : 1);

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <header className="mb-4 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
            {t("pilots.section.cashflow")}
          </h3>
          <p className="text-[11px] text-[var(--ink-3)] mt-1 font-mono">
            {t("components-pilot-CashflowChart.subtitle")}
          </p>
          <div className="mt-1">
            <ChartRange
              range={formatYearRange(series.map((s) => s.year))}
              prefix={t("components-pilot-CashflowChart.years_prefix")}
            />
          </div>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <Legend swatch="var(--accent)" label={t("components-pilot-CashflowChart.legend_benefit")} />
          <Legend swatch="var(--warn)" label="opex" />
          <Legend swatch="var(--bad)" label="capex" />
          <Legend swatch="var(--cite)" label={t("components-pilot-CashflowChart.legend_cumulative")} dashed />
        </div>
      </header>

      {/* Headline metrics row — visible without parsing the chart */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4">
        <Metric label="Capex (Y0)" value={fmt(series[0]?.capex ?? 0)} tone="bad" />
        <Metric
          label={t("components-pilot-CashflowChart.metric_annual_benefit")}
          value={fmt(Math.max(...series.map((s) => s.benefit)))}
          tone="accent"
        />
        <Metric
          label={t("components-pilot-CashflowChart.metric_annual_opex")}
          value={fmt(Math.max(...series.map((s) => s.opex)))}
          tone="warn"
        />
        <Metric label="Payback" value={paybackYear != null ? `Y${paybackYear}` : "—"} tone="cite" />
      </div>

      <div className="relative overflow-x-auto" style={{ WebkitOverflowScrolling: "touch" }}>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ minWidth: 560 }} role="img">
          <defs>
            <linearGradient id="cf-benefit" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent-2)" stopOpacity={0.95} />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.55} />
            </linearGradient>
            <linearGradient id="cf-opex" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--warn)" stopOpacity={0.85} />
              <stop offset="100%" stopColor="var(--warn)" stopOpacity={0.4} />
            </linearGradient>
            <linearGradient id="cf-capex" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--bad)" stopOpacity={0.9} />
              <stop offset="100%" stopColor="var(--bad)" stopOpacity={0.45} />
            </linearGradient>
          </defs>

          {/* Y-axis grid + left tick labels (bar scale) */}
          {barTicks.map((v, i) => {
            const y = yScale(v);
            return (
              <g key={`bt-${i}`}>
                <line
                  x1={M.left}
                  y1={y}
                  x2={W - M.right}
                  y2={y}
                  stroke="var(--hairline)"
                  strokeDasharray={v === 0 ? undefined : "2 4"}
                  opacity={v === 0 ? 1 : 0.6}
                />
                <text
                  x={M.left - 8}
                  y={y + 3}
                  textAnchor="end"
                  fontFamily="var(--mono)"
                  fontSize={11}
                  fill={v === 0 ? "var(--ink-2)" : "var(--ink-3)"}
                >
                  {v === 0 ? "0" : fmt(v)}
                </text>
              </g>
            );
          })}

          {/* Right-axis tick labels (cumulative scale) */}
          {cumTicks.map((v, i) => (
            <text
              key={`ct-${i}`}
              x={W - M.right + 8}
              y={cumScale(v) + 3}
              textAnchor="start"
              fontFamily="var(--mono)"
              fontSize={11}
              fill="var(--cite)"
              opacity={0.85}
            >
              {fmt(v)}
            </text>
          ))}

          {/* Axis titles */}
          <text x={M.left - 8} y={M.top - 10} textAnchor="end" fontFamily="var(--mono)" fontSize={10} fill="var(--ink-3)">
            {t("components-pilot-CashflowChart.axis_usd_per_year")}
          </text>
          <text x={W - M.right + 8} y={M.top - 10} textAnchor="start" fontFamily="var(--mono)" fontSize={10} fill="var(--cite)" opacity={0.85}>
            Σ {t("components-pilot-CashflowChart.axis_cumulative")}
          </text>

          {/* Bars + per-year hover lift */}
          {series.map((s, i) => {
            const xCenter = M.left + i * xBand + xBand / 2;
            const x = xCenter - barW / 2;
            const isHover = hover === i;
            const benefitTop = yScale(s.benefit);
            const benefitH = Math.max(0, zeroY - benefitTop);
            const capexH = Math.max(0, yScale(-s.capex) - zeroY);
            const opexH = Math.max(0, yScale(-s.opex) - zeroY);
            return (
              <g
                key={i}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onTouchStart={() => setHover(hover === i ? null : i)}
                style={{ cursor: "default" }}
              >
                {/* Hover hit area / column highlight */}
                <rect
                  x={xCenter - xBand / 2}
                  y={M.top}
                  width={xBand}
                  height={innerH}
                  fill={isHover ? "var(--bg-soft)" : "transparent"}
                />
                {/* Year 0: capex bar down */}
                {s.capex > 0 && (
                  <motion.rect
                    key={`cap-${animKey}`}
                    x={x}
                    width={barW}
                    rx={2}
                    fill="url(#cf-capex)"
                    stroke="var(--bad)"
                    strokeOpacity={0.5}
                    style={{ opacity: dimmed(i) }}
                    initial={{ y: zeroY, height: 0 }}
                    animate={{ y: zeroY, height: capexH }}
                    transition={{ duration: 0.5, delay: i * 0.04, ease: [0.4, 0, 0.2, 1] }}
                  />
                )}
                {/* Years ≥ 1: benefit (up) */}
                {s.benefit > 0 && (
                  <motion.rect
                    key={`ben-${animKey}`}
                    x={x}
                    width={barW}
                    rx={2}
                    fill="url(#cf-benefit)"
                    stroke="var(--accent)"
                    strokeOpacity={0.5}
                    style={{ opacity: dimmed(i) }}
                    initial={{ y: zeroY, height: 0 }}
                    animate={{ y: benefitTop, height: benefitH }}
                    transition={{ duration: 0.5, delay: i * 0.04, ease: [0.4, 0, 0.2, 1] }}
                  />
                )}
                {/* Years ≥ 1: opex (down) */}
                {s.opex > 0 && (
                  <motion.rect
                    key={`op-${animKey}`}
                    x={x}
                    width={barW}
                    rx={2}
                    fill="url(#cf-opex)"
                    stroke="var(--warn)"
                    strokeOpacity={0.5}
                    style={{ opacity: dimmed(i) }}
                    initial={{ y: zeroY, height: 0 }}
                    animate={{ y: zeroY, height: opexH }}
                    transition={{ duration: 0.5, delay: i * 0.04, ease: [0.4, 0, 0.2, 1] }}
                  />
                )}
                {/* Net value label above the column on hover */}
                {isHover && (
                  <text
                    x={xCenter}
                    y={Math.min(benefitTop, zeroY) - 6}
                    textAnchor="middle"
                    fontFamily="var(--mono)"
                    fontSize={11}
                    fontWeight={600}
                    fill={s.net >= 0 ? "var(--accent-2)" : "var(--bad)"}
                  >
                    {s.net >= 0 ? "+" : ""}{fmt(s.net)}
                  </text>
                )}
                {/* X-axis label */}
                <text
                  x={xCenter}
                  y={H - M.bottom + 18}
                  textAnchor="middle"
                  fontFamily="var(--mono)"
                  fontSize={12}
                  fill={isHover ? "var(--ink)" : "var(--ink-3)"}
                >
                  Y{s.year}
                </text>
              </g>
            );
          })}

          {/* Cumulative polyline — draws itself in */}
          <motion.polyline
            points={cumPoints}
            fill="none"
            stroke="var(--cite)"
            strokeWidth={1.75}
            strokeDasharray="4 3"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 0.9, ease: "easeInOut" }}
          />
          {series.map((s, i) => (
            <motion.circle
              key={`cum-${i}-${animKey}`}
              cx={M.left + i * xBand + xBand / 2}
              cy={cumScale(s.cumulative)}
              r={hover === i ? 4 : 2.5}
              fill="var(--cite)"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.3 + i * 0.04 }}
            />
          ))}

          {/* Payback marker */}
          {paybackYear != null && (
            <g>
              <line
                x1={M.left + paybackYear * xBand + xBand / 2}
                x2={M.left + paybackYear * xBand + xBand / 2}
                y1={M.top}
                y2={H - M.bottom}
                stroke="var(--accent-2)"
                strokeDasharray="2 3"
              />
              <text
                x={M.left + paybackYear * xBand + xBand / 2}
                y={M.top - 6}
                textAnchor="middle"
                fontFamily="var(--mono)"
                fontSize={11}
                fill="var(--accent-2)"
              >
                payback · Y{paybackYear}
              </text>
            </g>
          )}

          {/* Hover tooltip */}
          {hover != null && series[hover] && (
            <g>
              <rect
                x={Math.min(M.left + hover * xBand + xBand / 2 + 8, W - M.right - 192)}
                y={M.top + 4}
                width={184}
                height={78}
                fill="var(--paper)"
                stroke="var(--hairline)"
                rx={2}
              />
              <text x={Math.min(M.left + hover * xBand + xBand / 2 + 18, W - M.right - 182)} y={M.top + 22} fontFamily="var(--mono)" fontSize={11} fill="var(--ink-3)">
                Y{series[hover].year}
              </text>
              <text x={Math.min(M.left + hover * xBand + xBand / 2 + 18, W - M.right - 182)} y={M.top + 40} fontFamily="var(--mono)" fontSize={12} fill={series[hover].net >= 0 ? "var(--accent)" : "var(--bad)"}>
                {series[hover].net >= 0 ? "+" : ""}{fmt(series[hover].net)}
              </text>
              <text x={Math.min(M.left + hover * xBand + xBand / 2 + 18, W - M.right - 182)} y={M.top + 56} fontFamily="var(--mono)" fontSize={11} fill="var(--cite)">
                Σ {fmt(series[hover].cumulative)}
              </text>
              <text x={Math.min(M.left + hover * xBand + xBand / 2 + 18, W - M.right - 182)} y={M.top + 72} fontFamily="var(--mono)" fontSize={10} fill="var(--ink-3)">
                b {fmt(series[hover].benefit)} · o {fmt(-series[hover].opex)}
              </text>
            </g>
          )}
        </svg>
      </div>
    </section>
  );
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "accent" | "warn" | "bad" | "cite";
}) {
  const color =
    tone === "accent"
      ? "var(--accent-2)"
      : tone === "warn"
        ? "var(--warn)"
        : tone === "bad"
          ? "var(--bad)"
          : "var(--cite)";
  return (
    <div className="border border-[var(--hairline)] bg-[var(--bg)] rounded-[2px] px-3 py-2" style={{ boxShadow: `inset 0 -2px 0 0 ${color}` }}>
      <div className="font-mono uppercase tracking-wider text-[10px] text-[var(--ink-3)]">{label}</div>
      <div className="font-mono text-[15px] tabular-nums mt-0.5" style={{ color }}>{value}</div>
    </div>
  );
}

function Legend({ swatch, label, dashed }: { swatch: string; label: string; dashed?: boolean }) {
  return (
    <span className="flex items-center gap-1">
      <span
        className="inline-block w-2.5 h-2.5"
        style={{
          background: dashed ? "transparent" : swatch,
          border: dashed ? `1.5px dashed ${swatch}` : "none",
        }}
      />
      <span className="text-[var(--ink-2)]">{label}</span>
    </span>
  );
}

function formatUsd(v: number, lang: string): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}K`;
  void lang;
  return `${sign}$${abs.toFixed(0)}`;
}
