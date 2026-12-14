import { useMemo } from "react";
import {
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { useLang, useT } from "@/i18n/I18nProvider";
import type { ReconstructionProject } from "@/types/colombia";
import { RISK_THRESHOLDS, financialProgressPct } from "./risk-rules";
import { formatPct, sectorLabelKey } from "./labels";

/**
 * Physical progress against financial progress, for this work inside its sector.
 *
 * A single project has one physical percentage and one financial percentage —
 * two numbers, no time series. The obvious chart would be a line over time, and
 * the platform does not have that history; drawing one would mean inventing it.
 * So the axis that gives these two numbers meaning is the peer group instead:
 * every work in the same sector plotted as a point, this one marked.
 *
 * The diagonal is where money and concrete move together. Above it, pesos are
 * ahead of the work; the shaded threshold line is exactly where
 * `avance_financiero_adelantado` starts raising flags, so a reader can see the
 * rule rather than take its word. A point far above the diagonal, alone, is not
 * proof of anything — advances are legal and normal early in a contract. It is
 * where a question starts.
 */
export function ProgressDivergenceChart({
  project,
  cohort,
}: {
  project: ReconstructionProject;
  /** Every work in the same sector, this one included. */
  cohort: readonly ReconstructionProject[];
}) {
  const t = useT();
  const { lang } = useLang();

  const { peers, self } = useMemo(() => {
    const toPoint = (p: ReconstructionProject) => ({
      x: p.physical_progress_pct,
      y: financialProgressPct(p),
      name: p.name,
      id: p.project_id,
    });
    return {
      peers: cohort.filter((p) => p.project_id !== project.project_id).map(toPoint),
      self: [toPoint(project)],
    };
  }, [cohort, project]);

  return (
    <section>
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className="kicker">{t("colombia-f.divergence.kicker")}</h2>
        <span className="text-[11px] text-[var(--ink-3)]">
          {t("colombia-f.divergence.cohort", {
            sector: t(sectorLabelKey(project.sector)),
            n: cohort.length,
          })}
        </span>
      </div>

      <div className="mt-2 border border-[var(--hairline)] rounded-[2px] px-4 py-3">
        <div className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 8, right: 12, bottom: 20, left: 4 }}>
              <CartesianGrid stroke="var(--hairline-2)" />
              <XAxis
                type="number"
                dataKey="x"
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                tick={{ fill: "var(--ink-3)", fontSize: 9, fontFamily: "var(--font-mono)" }}
                stroke="var(--hairline)"
                label={{
                  value: t("colombia-f.divergence.x_axis"),
                  position: "insideBottom",
                  offset: -12,
                  fill: "var(--ink-3)",
                  fontSize: 9,
                }}
              />
              <YAxis
                type="number"
                dataKey="y"
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                tick={{ fill: "var(--ink-3)", fontSize: 9, fontFamily: "var(--font-mono)" }}
                stroke="var(--hairline)"
                width={32}
              />
              <ZAxis range={[36, 36]} />

              {/* Parity: pesos and concrete moving at the same rate. */}
              <ReferenceLine
                segment={[
                  { x: 0, y: 0 },
                  { x: 100, y: 100 },
                ]}
                stroke="var(--ink-3)"
                strokeDasharray="3 3"
              />
              {/* Where the rule starts firing — the threshold drawn, not asserted. */}
              <ReferenceLine
                segment={[
                  { x: 0, y: RISK_THRESHOLDS.progressGapPts },
                  { x: 100 - RISK_THRESHOLDS.progressGapPts, y: 100 },
                ]}
                stroke="var(--warn)"
                strokeDasharray="2 4"
              />

              <Tooltip itemSorter={() => 0}
                cursor={{ stroke: "var(--hairline)" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload as { name: string; x: number; y: number };
                  return (
                    <div className="bg-[var(--bg-3)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 max-w-[240px]">
                      <div className="text-[11px] text-[var(--ink)]">{d.name}</div>
                      <div className="mt-0.5 font-mono text-[9px] text-[var(--ink-2)] tabular-nums">
                        {t("colombia-f.divergence.tip", {
                          physical: formatPct(d.x, lang), // @traced-sim — fixture reconstruction portfolio (demo data)
                          financial: formatPct(d.y, lang), // @traced-sim — fixture reconstruction portfolio (demo data)
                        })}
                      </div>
                    </div>
                  );
                }}
              />

              <Scatter data={peers} fill="var(--seq-4)" />
              <Scatter data={self} fill="var(--accent)" shape="square" />
            </ScatterChart>
          </ResponsiveContainer>
        </div>

        <p className="mt-2 text-[11px] text-[var(--ink-3)] leading-relaxed">
          {t("colombia-f.divergence.legend", { threshold: RISK_THRESHOLDS.progressGapPts })}
        </p>
      </div>
    </section>
  );
}
