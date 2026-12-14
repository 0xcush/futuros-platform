/**
 * Cementerio de iniciativas regionales: Gantt-style lifespan chart
 * con codificación de causa-de-muerte. Pure SVG.
 *
 * Cada fila = una iniciativa. Eje X = años (founded → dormant_or_dead | hoy).
 * Color de la barra = status (dead/dormant/stalled/limping/active).
 * Marker en peak_year. Etiqueta de causas-de-muerte primarias.
 */

import { useEffect, useState } from "react";
import { useT } from "@/i18n/I18nProvider";
import type { GraveyardBundle, GraveyardInitiative } from "./types";

const STATUS_COLOR: Record<string, string> = {
  dead: "var(--bad)",
  dormant: "var(--warn)",
  stalled: "var(--warn)",
  limping: "var(--warn)",
  "partial-survivor": "var(--warn)",
  active: "var(--accent)",
};

const TODAY = new Date().getFullYear();

function endYear(it: GraveyardInitiative): number {
  if (it.dormant_or_dead_year) return it.dormant_or_dead_year;
  return TODAY;
}

interface GraveyardChartProps {
  className?: string;
}

export function GraveyardChart({ className = "" }: GraveyardChartProps) {
  const t = useT();
  const [bundle, setBundle] = useState<GraveyardBundle | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/data/governance/graveyard.json")
      .then((r) => r.json())
      .then(setBundle)
      .catch(() => setBundle(null));
  }, []);

  if (!bundle) {
    return (
      <div
        className={`bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6 ${className}`}
      >
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {t("components-governance-GraveyardChart.loading")}
        </p>
      </div>
    );
  }

  const initiatives = bundle.initiatives;
  const minYear = Math.min(...initiatives.map((i) => i.founded));
  const maxYear = Math.max(...initiatives.map((i) => endYear(i)), TODAY);
  const yearSpan = maxYear - minYear;

  const W = 920;
  const H = 36 + initiatives.length * 56;
  const PAD_L = 200;
  const PAD_R = 28;
  const PAD_T = 40;
  const PAD_B = 28;
  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;
  const rowH = 56;

  const xFor = (year: number) => PAD_L + ((year - minYear) / yearSpan) * innerW;

  // Tick years every 5
  const tickStart = Math.ceil(minYear / 5) * 5;
  const ticks: number[] = [];
  for (let y = tickStart; y <= maxYear; y += 5) ticks.push(y);

  return (
    <section
      className={`bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6 ${className}`}
    >
      <header className="flex items-baseline justify-between mb-4 flex-wrap gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--accent)]">
          {t("components-governance-GraveyardChart.eyebrow")}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {t("components-governance-GraveyardChart.meta", {
            minYear,
            maxYear,
            count: initiatives.length,
          })}
        </span>
      </header>

      <h3 className="text-[20px] leading-tight text-[var(--ink)] mb-2">
        {t("components-governance-GraveyardChart.title")}
      </h3>
      <p className="text-[13px] leading-6 text-[var(--ink-2)] mb-5 max-w-3xl">
        {t("components-governance-GraveyardChart.description")}
      </p>

      <div className="overflow-x-auto" style={{ WebkitOverflowScrolling: "touch" }}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={t("components-governance-GraveyardChart.svg_aria")}
          className="w-full h-auto"
          style={{ minWidth: 760, display: "block" }}
        >
          {/* X-axis tick lines */}
          {ticks.map((y) => (
            <g key={y}>
              <line
                x1={xFor(y)}
                y1={PAD_T - 6}
                x2={xFor(y)}
                y2={H - PAD_B}
                stroke="var(--hairline)"
                strokeOpacity={0.5}
                strokeDasharray="2 3"
              />
              <text
                x={xFor(y)}
                y={PAD_T - 12}
                textAnchor="middle"
                fontFamily="monospace"
                fontSize={10}
                fill="var(--ink-3)"
              >
                {y}
              </text>
            </g>
          ))}

          {/* Today line */}
          <line
            x1={xFor(TODAY)}
            y1={PAD_T - 6}
            x2={xFor(TODAY)}
            y2={H - PAD_B}
            stroke="var(--accent)"
            strokeOpacity={0.6}
            strokeDasharray="3 2"
          />
          <text
            x={xFor(TODAY)}
            y={H - PAD_B + 16}
            textAnchor="middle"
            fontFamily="monospace"
            fontSize={9}
            fill="var(--accent)"
          >
            {t("components-governance-GraveyardChart.today", { year: TODAY })}
          </text>

          {/* Rows */}
          {initiatives.map((it, i) => {
            const y = PAD_T + i * rowH + 8;
            const x1 = xFor(it.founded);
            const x2 = xFor(endYear(it));
            const barH = 18;
            const barY = y + 14;
            const color = STATUS_COLOR[it.status] ?? "var(--ink-3)";
            const isHover = hover === it.id;

            return (
              <g
                key={it.id}
                role="button"
                tabIndex={0}
                onMouseEnter={() => setHover(it.id)}
                onMouseLeave={() => setHover(null)}
                onClick={() => setHover((cur) => (cur === it.id ? null : it.id))}
                onFocus={() => setHover(it.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setHover((cur) => (cur === it.id ? null : it.id));
                  }
                }}
                style={{ cursor: "pointer", outline: "none" }}
              >
                {/* Label */}
                <text
                  x={PAD_L - 12}
                  y={barY + 4}
                  textAnchor="end"
                  fontFamily="monospace"
                  fontSize={11}
                  fill={isHover ? "var(--ink)" : "var(--ink-2)"}
                  fontWeight={isHover ? 600 : 400}
                >
                  {it.name.length > 30 ? `${it.name.slice(0, 28)}…` : it.name}
                </text>

                {/* Bar */}
                <rect
                  x={x1}
                  y={barY}
                  width={Math.max(2, x2 - x1)}
                  height={barH}
                  fill={color}
                  fillOpacity={isHover ? 0.85 : 0.55}
                  stroke={color}
                  strokeWidth={1}
                />

                {/* Peak marker */}
                {it.peak_year && (
                  <circle
                    cx={xFor(it.peak_year)}
                    cy={barY + barH / 2}
                    r={3}
                    fill="var(--paper)"
                    stroke={color}
                    strokeWidth={1.5}
                  />
                )}

                {/* Cause-of-death pills below bar */}
                <text
                  x={x1}
                  y={barY + barH + 13}
                  fontFamily="monospace"
                  fontSize={9}
                  fill="var(--ink-3)"
                >
                  {it.primary_causes_of_death.slice(0, 3).join(" · ")}
                </text>

                {/* Year endpoints */}
                <text
                  x={x1 - 4}
                  y={barY + barH / 2 + 3}
                  textAnchor="end"
                  fontFamily="monospace"
                  fontSize={9}
                  fill="var(--ink-3)"
                >
                  {it.founded}
                </text>
                {it.dormant_or_dead_year && (
                  <text
                    x={x2 + 4}
                    y={barY + barH / 2 + 3}
                    fontFamily="monospace"
                    fontSize={9}
                    fill={color}
                    fontWeight={600}
                  >
                    {it.dormant_or_dead_year}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Hovered initiative detail */}
      <div className="mt-4 min-h-[120px] border-t border-[var(--hairline)] pt-4">
        {hover ? (
          (() => {
            const it = initiatives.find((x) => x.id === hover);
            if (!it) return null;
            return (
              <div>
                <div className="flex items-baseline justify-between mb-2 flex-wrap gap-2">
                  <h4 className="text-[15px] text-[var(--ink)]">{it.name}</h4>
                  <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
                    {t("components-governance-GraveyardChart.lifespan_status", {
                      years: it.lifespan_yrs,
                      status: it.status,
                    })}
                  </span>
                </div>
                <p className="text-[13px] leading-6 text-[var(--ink-2)] mb-2">{it.narrative}</p>
                <div className="text-[12px] text-[var(--accent)] font-mono mb-1">
                  {t("components-governance-GraveyardChart.lesson_label")}{" "}
                  <span className="text-[var(--ink-2)] font-sans">{it.futuros_lesson}</span>
                </div>
                {it.evidence?.length > 0 && (
                  <div className="text-[11px] text-[var(--ink-3)] mt-2">
                    {t("components-governance-GraveyardChart.sources_label")}{" "}
                    {it.evidence.slice(0, 3).map((e, i) => (
                      <span key={i}>
                        <a
                          href={e.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="underline decoration-[var(--ink-3)] hover:text-[var(--accent)]"
                        >
                          {e.source}
                        </a>
                        {i < Math.min(2, it.evidence.length - 1) ? " · " : ""}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          <p className="font-mono text-[11px] text-[var(--ink-3)]">
            {t("components-governance-GraveyardChart.empty_hint")}
          </p>
        )}
      </div>

      {/* Legend */}
      <div className="mt-4 flex flex-wrap gap-4 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
        {Object.entries(STATUS_COLOR).map(([k, v]) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-3" style={{ background: v, opacity: 0.55 }} />
            {k}
          </span>
        ))}
      </div>
    </section>
  );
}
