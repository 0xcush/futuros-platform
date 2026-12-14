import { useMemo } from "react";
import { useT } from "@/i18n/I18nProvider";
import { MiniLineChart } from "./MiniLineChart";
import { ChartRange } from "./charts/ChartRange";
import { formatYearRange } from "../lib/chart-range";
import { compositeSeries, latestScore } from "../lib/parameter-scores";
import { useAtlasStore } from "../store/atlasStore";

/**
 * Compact card for a (parameter, geography) pair.
 *
 * Layout (~64px tall): [icon] [name + delta] [line chart] [score] [chevron]
 *
 * Click → sets atlasStore.openParameter, which causes atlas.tsx to replace the
 * right pane with a full-width ParameterPage (10-block layout).
 *
 * (Earlier behavior was inline expand-in-place; user requested full-panel.)
 */
export function ParameterAccordion({
  parameterSlug,
  geographyId,
  label,
  icon,
}: {
  parameterSlug: string;
  geographyId: string;
  label: string;
  icon?: string;
  defaultOpen?: boolean;
}) {
  const t = useT();
  const openParameter = useAtlasStore((s) => s.openParameter);
  const toggleParameter = useAtlasStore((s) => s.toggleParameter);
  const isOpen = openParameter === parameterSlug;

  const series = useMemo(
    () => compositeSeries(geographyId, parameterSlug),
    [geographyId, parameterSlug],
  );
  const score = useMemo(
    () => latestScore(geographyId, parameterSlug),
    [geographyId, parameterSlug],
  );
  const delta = useMemo(() => {
    if (series.length < 6) return 0;
    return series[series.length - 1].score - series[series.length - 6].score;
  }, [series]);
  const deltaColor = delta > 1 ? "var(--good)" : delta < -1 ? "var(--bad)" : "var(--ink-3)";
  const range = formatYearRange(series.map((s) => s.year));

  return (
    <div
      className={`group relative border bg-[var(--paper,#ffffff)] hover:bg-[var(--paper-2,#fafbfc)] transition-colors ${
        isOpen ? "border-[var(--accent)]" : "border-[var(--hairline,#e3e6ea)] hover:border-[var(--accent)]/50"
      }`}
    >
      <button
        onClick={() => toggleParameter(parameterSlug)}
        aria-expanded={isOpen}
        className="tap-bounce w-full text-left p-3"
      >
        <div className="flex items-baseline justify-between gap-2 mb-2">
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-mono text-[14px] text-[var(--accent,#11457e)] leading-none">{icon ?? "·"}</span>
            <span className="text-[13px] text-[var(--ink,#12151a)] truncate leading-tight">{label}</span>
          </div>
          <span
            className="font-mono text-[12px] tabular-nums leading-none shrink-0"
            style={{ color: deltaColor }}
            title={`${score} (${delta >= 0 ? "+" : ""}${delta.toFixed(0)} vs 5y)`}
          >
            {score}
            <span className="text-[9px] ml-1 opacity-70">{delta >= 0 ? "▲" : "▼"}{Math.abs(delta).toFixed(0)}</span>
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <MiniLineChart values={series} width={140} height={28} ariaLabel={`${label} ${range}`} />
            <ChartRange range={range} />
          </div>
          <span className="font-mono text-[10px] text-[var(--ink-3,#6d7380)] group-hover:text-[var(--accent)] transition-colors">
            {`${t("components-ParameterAccordion.open")} →`}
          </span>
        </div>
      </button>
    </div>
  );
}
