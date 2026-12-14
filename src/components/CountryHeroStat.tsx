import { useMemo } from "react";
import { countryByIso } from "@/data/geographies";
import { compositeBreakdown, compositeDeltaVs5y, compositeScore } from "@/lib/composite-score";
import { useLang, useT } from "@/i18n/I18nProvider";
import { capitalName, countryName, paramName } from "@/lib/localize-geo";

const REGION_KEY: Record<string, string> = {
  "mexico": "region_mexico",
  "centroamerica": "region_centroamerica",
  "caribe": "region_caribe",
  "andina": "region_andina",
  "cono-sur": "region_cono_sur",
  "brasil": "region_brasil",
};

/**
 * CountryHeroStat — the resumen-section showcase.
 *
 * Renders the composite Futuros score (text-7xl mono) + 1-line label + a
 * 3-line briefing synthesized from the composite-breakdown (top pillar +
 * bottom pillar + 5-y delta). Pure compute; no network calls.
 */
export function CountryHeroStat({ iso }: { iso: string }) {
  const { lang } = useLang();
  const t = useT();
  const country = countryByIso(iso);

  const summary = useMemo(() => {
    const score = compositeScore(iso);
    const delta = compositeDeltaVs5y(iso);
    const breakdown = compositeBreakdown(iso).sort((a, b) => b.score - a.score);
    return {
      score,
      delta,
      top: breakdown[0],
      bottom: breakdown[breakdown.length - 1],
    };
  }, [iso]);

  if (!country) return null;

  const region = REGION_KEY[country.region]
    ? t(`components-CountryHeroStat.${REGION_KEY[country.region]}`)
    : country.region;
  const populationM = country.population != null ? (country.population / 1_000_000).toFixed(1) : "—";
  const deltaSign = summary.delta >= 0 ? "+" : "";
  const deltaColor = summary.delta > 1 ? "var(--good)" : summary.delta < -1 ? "var(--bad)" : "var(--ink-3)";

  return (
    <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-5 sm:gap-7 items-start">
      <div className="min-w-0">
        <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-[var(--ink-3)] mb-1">
          {t("components-CountryHeroStat.index_label")}
        </div>
        <div className="font-mono text-7xl leading-none text-[var(--ink)] tabular-nums">
          {summary.score}
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span
            className="font-mono text-[11px] tabular-nums"
            style={{ color: deltaColor }}
          >
            {summary.delta >= 0 ? "▲" : "▼"} {deltaSign}{summary.delta} {t("components-CountryHeroStat.delta_unit")}
          </span>
        </div>
      </div>

      <div className="min-w-0 text-[var(--ink-2)] space-y-1.5 text-[13px] leading-relaxed">
        <p>
          <span className="text-[var(--ink)] font-medium">{countryName(iso, lang)}</span>{" "}
          <span className="text-[var(--ink-3)]">·</span>{" "}
          <span className="text-[var(--ink-3)]">{region}</span>{" "}
          <span className="text-[var(--ink-3)]">·</span>{" "}
          <span>{capitalName(iso, lang)}</span>{" "}
          <span className="text-[var(--ink-3)]">·</span>{" "}
          <span className="font-mono tabular-nums">{t("components-CountryHeroStat.population", { value: populationM })}</span>
        </p>
        <p>
          {t("components-CountryHeroStat.leadership_prefix")}{" "}
          <span className="text-[var(--good)]">{paramName(summary.top.slug, lang).toLowerCase()}</span>{" "}
          (<span className="font-mono tabular-nums">{summary.top.score}</span>) {t("components-CountryHeroStat.gap_middle")}{" "}
          <span className="text-[var(--bad)]">{paramName(summary.bottom.slug, lang).toLowerCase()}</span>{" "}
          (<span className="font-mono tabular-nums">{summary.bottom.score}</span>).
        </p>
        <p className="text-[var(--ink-3)]">
          {t("components-CountryHeroStat.methodology_note")}
        </p>
      </div>
    </div>
  );
}
