import { useEffect, useState } from "react";
import type { Indicator } from "@/types/parameter";
import { fetchParameter } from "@/lib/api";
import { countryName } from "@/lib/localize-geo";
import { fmtUsd } from "@/lib/pilot-engine";
import { ChartRange } from "@/components/charts/ChartRange";
import { formatYearRange } from "@/lib/chart-range";
import { useT, useLang } from "@/i18n/I18nProvider";
import type { Lang } from "@/i18n/I18nProvider";

/**
 * Country macro context — the sourced macroeconomic backdrop for a pilot's
 * country: GDP/capita, growth, unemployment, inequality, etc., each benchmarked
 * vs OECD / world and deep-linked to its World Bank / UN source record.
 *
 * Honesty contract: this renders ONLY when fetchParameter returns real baked
 * data (`source === "static"`). The deterministic mock fallback is never shown
 * — we don't surface fabricated macro figures. Framed as country-level context,
 * not pilot-specific, and explicitly not FX/sovereign-rating (which the dataset
 * doesn't carry).
 *
 * Data: /data/parameter-cache/trabajo-economia__<ISO>.json, indicators block.
 */

// The baked indicator carries source provenance the TS type predates.
type MacroIndicator = Indicator & {
  source_url?: string;
  source?: string;
  vintage_year?: number;
};

const MACRO_PARAM = "trabajo-economia";

export function CountryMacroContext({ iso3 }: { iso3: string }) {
  const t = useT();
  const { lang } = useLang();
  const [indicators, setIndicators] = useState<MacroIndicator[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIndicators(null);
    fetchParameter(MACRO_PARAM, iso3)
      .then((res) => {
        if (cancelled) return;
        // Only real baked World Bank/UN data — never the deterministic mock.
        if (res.source !== "static") return;
        const inds = (res.payload.indicators ?? []).filter((i) => i.value != null);
        setIndicators(inds as MacroIndicator[]);
      })
      .catch(() => { if (!cancelled) setIndicators(null); });
    return () => { cancelled = true; };
  }, [iso3]);

  if (!indicators || indicators.length === 0) return null;

  const country = countryName(iso3, lang);

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <header className="mb-3">
        <div className="flex items-baseline justify-between gap-2 flex-wrap">
          <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
            {t("pilots.section.macro_context")}{country ? ` · ${country}` : ""}
          </h3>
          <ChartRange
            range={formatYearRange(indicators.map((i) => i.vintage_year ?? NaN))}
            prefix={t("components-pilot-CountryMacroContext.range_prefix")}
          />
        </div>
        <p className="text-[11px] text-[var(--ink-3)] mt-1 leading-snug">
          {t("pilots.macro.subtitle")}
        </p>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
        {indicators.map((ind) => (
          <MacroCard key={ind.id} ind={ind} lang={lang} t={t} />
        ))}
      </div>

      <p className="text-[10px] font-mono text-[var(--ink-3)] mt-3 leading-snug">
        {t("pilots.macro.note")}
      </p>
    </section>
  );
}

// A bare toLocaleString() follows the reader's OS locale, so two readers who
// both chose EN could see different separators: format in the chosen language.
function fmtVal(ind: MacroIndicator, lang: Lang): string {
  if (ind.value == null) return "—";
  if (ind.unit === "USD") return fmtUsd(ind.value);
  if (ind.unit === "%") return `${ind.value.toFixed(1)}%`;
  const compact = Math.abs(ind.value) >= 1000 ? ind.value.toLocaleString(lang) : ind.value.toFixed(1);
  return ind.unit && ind.unit !== "índice" ? `${compact} ${ind.unit}` : compact;
}

function fmtBench(value: number, unit: string, lang: Lang): string {
  if (unit === "USD") return fmtUsd(value);
  if (unit === "%") return `${value.toFixed(1)}%`;
  return Math.abs(value) >= 1000 ? value.toLocaleString(lang) : value.toFixed(1);
}

function MacroCard({ ind, lang, t }: { ind: MacroIndicator; lang: Lang; t: (k: string, p?: Record<string, string | number>) => string }) {
  // Trend tone: align the signed delta with the indicator's good direction.
  const d = ind.delta_pct;
  let deltaTone = "text-[var(--ink-3)]";
  let arrow = "→";
  if (d != null && ind.good_direction !== "neutral" && Math.abs(d) >= 0.05) {
    const improving = (d > 0 && ind.good_direction === "up") || (d < 0 && ind.good_direction === "down");
    deltaTone = improving ? "text-[var(--good)]" : "text-[var(--bad)]";
    arrow = d > 0 ? "↑" : "↓";
  }

  const oecd = ind.benchmark?.oecd;
  const world = ind.benchmark?.world;

  return (
    <div className="bg-[var(--paper-2)] border border-[var(--hairline-2)] rounded-[2px] p-2.5">
      <div className="flex items-baseline justify-between gap-1.5">
        <span className="font-mono text-sm text-[var(--ink)] tabular-nums">{fmtVal(ind, lang)}</span>
        {d != null && (
          <span className={`font-mono text-[10px] tabular-nums ${deltaTone}`} title={t("pilots.macro.delta_title")}>
            {arrow} {Math.abs(d).toFixed(1)}%
          </span>
        )}
      </div>
      <div className="text-[11px] text-[var(--ink-2)] leading-tight mt-0.5">{ind.label}</div>

      {(oecd != null || world != null) && (
        <div className="text-[10px] font-mono text-[var(--ink-3)] mt-1 leading-tight">
          {oecd != null && <span>{t("pilots.macro.oecd")} {fmtBench(oecd, ind.unit, lang)}</span>}
          {oecd != null && world != null && <span> · </span>}
          {world != null && <span>{t("pilots.macro.world")} {fmtBench(world, ind.unit, lang)}</span>}
        </div>
      )}

      {(ind.source || ind.vintage_year) && (
        <div className="text-[9px] font-mono text-[var(--ink-3)] mt-1.5">
          {ind.source_url ? (
            <a
              href={ind.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--accent-2)] underline-offset-2 hover:underline"
              title={ind.citation_id}
            >
              {ind.source ?? "World Bank"}{ind.vintage_year ? ` ${ind.vintage_year}` : ""} ↗
            </a>
          ) : (
            <span>{ind.source ?? ""}{ind.vintage_year ? ` ${ind.vintage_year}` : ""}</span>
          )}
        </div>
      )}
    </div>
  );
}
