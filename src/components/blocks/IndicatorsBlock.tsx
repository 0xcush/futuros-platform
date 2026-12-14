import { useState } from "react";
import { Block } from "./Block";
import type { Indicator, ParameterPayload } from "../../types/parameter";
import { Sparkline } from "../charts/Sparkline";
import { ChartRange } from "../charts/ChartRange";
import { formatYearRange } from "../../lib/chart-range";
import { Traced } from "../Traced";
import { VintageBadge } from "../VintageBadge";
import { useT } from "../../i18n/I18nProvider";
import { fmtDelta, fmtNumber } from "../../lib/format";
import { useMetricL10n } from "../../lib/metric-l10n";
import { PARAMETERS } from "../../data/parameters";
import { compositeSeries, latestScore } from "../../lib/parameter-scores";
import { deltaVsPeerMedian } from "../../lib/peer-median";
import { useAtlasStore } from "../../store/atlasStore";

export function IndicatorsBlock({ payload }: { payload: ParameterPayload }) {
  const t = useT();
  const [active, setActive] = useState<Indicator | null>(null);

  return (
    <Block title={t("block.indicators.title")} subtitle={`${payload.indicators.length} ${t("block.indicators.last_10y")}`}>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {payload.indicators.map((ind) => (
          <IndicatorTile key={ind.id} ind={ind} onClick={() => setActive(ind)} />
        ))}
      </div>
      {active && <IndicatorDrawer ind={active} onClose={() => setActive(null)} />}
    </Block>
  );
}

function IndicatorTile({ ind, onClick }: { ind: Indicator; onClick: () => void }) {
  const t = useT();
  const l10n = useMetricL10n();
  const { label, unit } = l10n(ind.id, ind.label, ind.unit);
  const direction = ind.delta_pct == null ? "neutral" :
    (ind.good_direction === "up" && ind.delta_pct > 0) || (ind.good_direction === "down" && ind.delta_pct < 0)
      ? "good"
      : ind.good_direction === "neutral" ? "neutral" : "bad";
  const deltaColor = direction === "good" ? "text-good" : direction === "bad" ? "text-bad" : "text-ink-mute";
  return (
    <button
      type="button"
      onClick={onClick}
      className="panel-soft p-3 text-left hover:border-accent/40 transition-colors group"
    >
      <div className="text-xs text-ink-mute leading-tight mb-1.5 line-clamp-2 min-h-[2.4em]">{label}</div>
      <div className="flex items-baseline justify-between mb-2">
        <span className="text-lg text-ink font-mono">
          <Traced
            cite={ind.citation_id}
            display={fmtNumber(ind.value)}
            unit={unit}
            label={label}
          />
        </span>
        {/* Unit + the as-of year of THIS figure. The chart range underneath says
            which years the series spans; only the badge says how old the number
            on the tile actually is, amber past the two-year rule. */}
        <span className="text-[10px] text-ink-dim font-mono uppercase flex items-baseline gap-1.5">
          {unit}
          <VintageBadge cell={ind} />
        </span>
      </div>
      <Sparkline data={ind.series} width={140} height={28} />
      <div className="mt-1">
        <ChartRange range={formatYearRange(ind.series.map((p) => p.year))} />
      </div>
      <div className="flex items-center justify-between mt-2 text-xs">
        <span className={`font-mono ${deltaColor}`}>{fmtDelta(ind.delta_pct)}</span>
      </div>
    </button>
  );
}

function IndicatorDrawer({ ind, onClose }: { ind: Indicator; onClose: () => void }) {
  const t = useT();
  const l10n = useMetricL10n();
  const { label, unit } = l10n(ind.id, ind.label, ind.unit);
  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal onClick={onClose}>
      <div className="flex-1 bg-[var(--scrim)]" />
      <aside
        className="w-full max-w-2xl h-full bg-bg-elev border-l border-line p-6 overflow-y-auto scroll-thin"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-baseline justify-between mb-4">
          <h3 className="text-base font-medium">{label}</h3>
          <button className="text-xs text-ink-mute hover:text-ink" onClick={onClose}>{t("common.close")} ✕</button>
        </header>
        <div className="flex items-baseline gap-4 mb-4">
          <div>
            <div className="text-xs text-ink-mute">{t("components-blocks-IndicatorsBlock.current_value")}</div>
            <div className="text-2xl font-mono">
              <Traced
                cite={ind.citation_id}
                display={fmtNumber(ind.value, unit)}
                unit={unit}
                label={label}
              />
            </div>
          </div>
          <div>
            <div className="text-xs text-ink-mute">{t("block.indicators.delta_yoy")}</div>
            <div className="text-2xl font-mono">{fmtDelta(ind.delta_pct)}</div>
          </div>
        </div>
        <div className="flex items-center justify-end mb-1">
          <ChartRange range={formatYearRange(ind.series.map((p) => p.year))} prefix={t("components-blocks-IndicatorsBlock.series_prefix")} />
        </div>
        <Sparkline data={ind.series} width={580} height={140} axes interactive unit={unit} ariaLabel={t("components-blocks-IndicatorsBlock.series_aria", { label })} />
        {ind.benchmark && (
          <div className="grid grid-cols-3 gap-3 mt-4">
            {(["oecd", "sea_peers", "world"] as const).map((b) => {
              const benchCite = b === "oecd" ? `oecd-bench-${ind.id.replaceAll("_", ".")}` : `wb-${ind.id.replaceAll("_", "-")}-${b}`;
              const benchName = t(`block.comparison.${b}`);
              return (
                <div key={b} className="panel-soft p-3 text-xs">
                  <div className="text-ink-mute tracking-wide">{benchName}</div>
                  <div className="font-mono text-ink mt-1">
                    <Traced
                      cite={benchCite}
                      display={fmtNumber(ind.benchmark?.[b], unit)}
                      unit={unit}
                      geography={b.toUpperCase()}
                      label={t("components-blocks-IndicatorsBlock.benchmark_label", { label, bench: benchName })}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <table className="w-full mt-6 text-xs font-mono">
          <thead className="text-ink-dim border-b border-line">
            <tr><th className="text-left py-2">{t("components-blocks-IndicatorsBlock.table_year")}</th><th className="text-right py-2">{t("components-blocks-IndicatorsBlock.table_value")}</th></tr>
          </thead>
          <tbody>
            {ind.series.map((p) => (
              <tr key={p.year} className="border-b border-line-soft">
                <td className="py-1.5 text-ink-mute">{p.year}</td>
                <td className="py-1.5 text-right text-ink">
                  <Traced
                    cite={ind.citation_id}
                    display={fmtNumber(p.value, unit)}
                    unit={unit}
                    year={p.year}
                    label={`${label} · ${p.year}`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </aside>
    </div>
  );
}

/* ─── Country-pane variant ─────────────────────────────────────────────────
 *
 * Row-per-parameter list used inside the country overview's Indicadores
 * section. Each row shows: parameter icon + name + score + inline Sparkline
 * (15-year composite series) + delta-vs-peer chip. Clicking a row drives the
 * same `openParameter` flow as ParameterAccordion (full-pane parameter view).
 */
export function PeerDeltaChip({ iso, parameterSlug }: { iso: string; parameterSlug: string }) {
  const t = useT();
  const delta = deltaVsPeerMedian(iso, parameterSlug);
  const sign = delta >= 0 ? "+" : "";
  const color = delta > 2 ? "var(--good)" : delta < -2 ? "var(--bad)" : "var(--ink-3)";
  return (
    <span
      className="font-mono text-[9px] tabular-nums uppercase tracking-[0.14em] border px-1.5 py-0.5 leading-none"
      style={{ color, borderColor: color }}
      title={t("components-blocks-IndicatorsBlock.peer_median_tooltip")}
    >
      {sign}{delta} {t("components-blocks-IndicatorsBlock.vs_peers")}
    </span>
  );
}

export function CountryIndicatorRowList({ iso }: { iso: string }) {
  const toggleParameter = useAtlasStore((s) => s.toggleParameter);
  const openParameter = useAtlasStore((s) => s.openParameter);
  return (
    <ul className="divide-y divide-[var(--hairline)] border-y border-[var(--hairline)]">
      {PARAMETERS.map((p) => {
        const series = compositeSeries(iso, p.slug);
        const score = latestScore(iso, p.slug);
        const sparkData = series.map((s) => ({ year: s.year, value: s.score }));
        const isOpen = openParameter === p.slug;
        const delta5y = series.length >= 6 ? series[series.length - 1].score - series[series.length - 6].score : 0;
        const deltaColor = delta5y > 1 ? "var(--good)" : delta5y < -1 ? "var(--bad)" : "var(--ink-3)";
        return (
          <li key={p.slug}>
            <button
              type="button"
              onClick={() => toggleParameter(p.slug)}
              aria-expanded={isOpen}
              className={`tap-bounce w-full text-left grid grid-cols-[24px_minmax(0,1fr)_56px_18px] sm:grid-cols-[24px_1fr_120px_56px_auto_18px] gap-3 items-center px-2 py-2.5 transition-colors ${
                isOpen ? "bg-[var(--paper-2)]" : "hover:bg-[var(--paper-2)]"
              }`}
            >
              <span className="font-mono text-[15px] text-[var(--accent)] leading-none text-center">
                {p.icon}
              </span>
              <div className="min-w-0">
                <div className="text-[13px] text-[var(--ink)] truncate leading-tight">{p.name}</div>
                <div className="kicker text-[var(--ink-3)] truncate mt-0.5">{p.short}</div>
              </div>
              <div className="h-7 hidden sm:flex items-center">
                <Sparkline data={sparkData} width={120} height={28} color="var(--accent)" />
              </div>
              <div className="text-right">
                <div className="font-mono text-[15px] tabular-nums leading-none text-[var(--ink)]">{score}</div>
                <div className="font-mono text-[9px] tabular-nums mt-1 leading-none" style={{ color: deltaColor }}>
                  {delta5y >= 0 ? "▲" : "▼"}{Math.abs(delta5y)}
                </div>
              </div>
              <span className="hidden sm:block">
                <PeerDeltaChip iso={iso} parameterSlug={p.slug} />
              </span>
              <span className="font-mono text-[12px] text-[var(--ink-3)] group-hover:text-[var(--accent)] transition-colors">
                ›
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
