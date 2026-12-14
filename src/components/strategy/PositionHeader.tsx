import { useT, useLang } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import type { StrategyPosition, PriorityGap } from "@/lib/strategy";
import { Stat } from "./shared";

/**
 * PositionHeader — the country's standing in one glance.
 *
 * Renders the composite Índice Futuros, its 5-year delta, and the country's
 * rank/percentile within its region, followed by the priority-gap parameters
 * (the weakest dimensions) with their gap vs the LATAM benchmark.
 *
 * EVIDENCE DISCIPLINE: every number here is read straight from the synthesis
 * lib's StrategyPosition / PriorityGap — these are the platform's own composite
 * index scores (the same figures /atlas renders for each country), not new
 * projections. No "% impact" is computed.
 */

function fmtDelta(d: number): string {
  const r = Math.round(d * 10) / 10;
  if (r === 0) return "±0";
  return r > 0 ? `+${r}` : `${r}`;
}

/** Mini gap bar: score (accent) over the benchmark mean (hairline track marker). */
function GapBar({ score, mean }: { score: number; mean: number }) {
  const s = Math.max(0, Math.min(100, score));
  const m = Math.max(0, Math.min(100, mean));
  return (
    <div className="relative h-1 w-full bg-[var(--hairline)] rounded-[2px] overflow-hidden mt-1">
      <div
        className="absolute inset-y-0 left-0 bg-[var(--accent)] opacity-60"
        style={{ width: `${s}%` }}
      />
      {/* benchmark marker */}
      <div
        className="absolute inset-y-0 w-px bg-[var(--ink-2)]"
        style={{ left: `${m}%` }}
        aria-hidden
      />
    </div>
  );
}

export function PositionHeader({
  position,
  priorityGaps,
}: {
  position: StrategyPosition;
  priorityGaps: PriorityGap[];
}) {
  const t = useT();
  const { lang } = useLang();
  const name = countryName(position.iso3, lang);
  const delta = fmtDelta(position.deltaVs5y);
  const deltaColor =
    position.deltaVs5y > 0 ? "var(--accent)" : position.deltaVs5y < 0 ? "var(--color-bad)" : "var(--ink-2)";

  return (
    <header className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] p-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="kicker text-[var(--ink-3)]">{t("estrategia.position.kicker")}</div>
          <div className="flex items-baseline gap-2 mt-1">
            <h1 className="text-xl font-medium tracking-tight text-[var(--ink)] truncate">{name}</h1>
            <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">{position.iso3}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
          <div>
            <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
              {t("estrategia.position.composite")}
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-[28px] leading-none text-[var(--accent)]">
                {position.composite}
              </span>
              <span
                className="font-mono text-[11px]"
                style={{ color: deltaColor }}
                title={t("estrategia.position.delta_title")}
              >
                {delta}
              </span>
            </div>
          </div>
          <Stat
            label={t("estrategia.position.rank")}
            value={`#${position.regionRank} / ${position.regionCount}`}
          />
          <Stat
            label={t("estrategia.position.percentile")}
            value={`P${position.regionPercentile}`}
          />
          <Stat label={t("estrategia.position.region")} value={position.region} />
        </div>
      </div>

      {/* Priority gaps — weakest dimensions vs the LATAM benchmark. */}
      <div className="mt-4 border-t border-[var(--hairline-2)] pt-3">
        <div className="kicker text-[var(--ink-3)] mb-2">{t("estrategia.gaps.kicker")}</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
          {priorityGaps.map((g) => {
            const gapColor =
              g.gapVsLatam < -5 ? "var(--color-bad)" : g.gapVsLatam < 0 ? "var(--warn)" : "var(--accent)";
            return (
              <div key={g.slug}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[13px] text-[var(--ink)] truncate">{paramName(g.slug, lang)}</span>
                  <span className="font-mono text-[11px] text-[var(--ink-2)] shrink-0">
                    {g.score}
                    <span className="text-[var(--ink-3)]"> / {g.latamMean}</span>
                    <span className="ml-1.5" style={{ color: gapColor }}>
                      {fmtDelta(g.gapVsLatam)}
                    </span>
                  </span>
                </div>
                <GapBar score={g.score} mean={g.latamMean} />
              </div>
            );
          })}
        </div>
        <p className="kicker text-[var(--ink-3)] mt-2">{t("estrategia.gaps.benchmark_note")}</p>
      </div>
    </header>
  );
}
