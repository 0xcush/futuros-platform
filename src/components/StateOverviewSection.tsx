import { useMemo } from "react";
import { countryByIso } from "@/data/geographies";
import { fmtNumber } from "@/lib/format";
import { countryName, paramName } from "@/lib/localize-geo";
import { useLang, useT } from "@/i18n/I18nProvider";
import { useAtlasStore } from "@/store/atlasStore";
import {
  effectiveDelta,
  findAdminUnit,
  mergeUniversal,
  rowProvenance,
  statePillars,
  stateComposite,
  stateCoverage,
  universalIndicators,
  useStateAdm1,
  useStateSeries,
  type AdmSeries,
  type StateCoverage,
  type StatePillar,
  type UniversalIndicator,
} from "@/lib/state-adm1";
import { isStale, vintageOf } from "@/lib/vintage";
import { Sparkline } from "./charts/Sparkline";
import { SectionHeader } from "./SectionHeader";
import { StateHistory } from "./StateHistory";
import { NovedadesBlock } from "./blocks/NovedadesBlock";
import {
  CountryTrends,
  CountryCorrelations,
  CountryGovernance,
  CountryPilots,
  CountryPersonas,
  CountrySources,
} from "./CountryOverviewSection";
import { CitedChip, ModeledEstimateChip, NoDataChip } from "./StateScoreChips";
import { PulseSocialPanel } from "./PulseSocialPanel";

/**
 * StateOverviewSection — the full per-state right pane, mirroring
 * CountryOverviewSection section-for-section so a state pulls up the same
 * experience as its country.
 *
 * Three kinds of section:
 *   1. SUBNATIONAL (resumen, indicadores, fuentes): driven by the ADM1 cache.
 *      Every figure declares which of the five coverage tiers it comes from,
 *      and the hero states the split (how many ejes are measured, regional,
 *      modelled, absent) instead of grading it with one word.
 *   2. SUBNATIONAL WHEN IT EXISTS (tendencias): the unit's own measured GDL
 *      trajectory where one exists (191 of 456 units, four ejes), the country
 *      block only where it does not.
 *   3. NATIONAL-FALLBACK (novedades, correlaciones, gobernanza, pilotos,
 *      personas): no per-state data exists, so the country's own block is
 *      shown verbatim under a clearly-labeled "nivel nacional" tag.
 *
 * Exposes `id="overview-resumen-anchor"` consumed by the sticky bar (atlas.tsx).
 */
export function StateOverviewSection({ iso, stateCode }: { iso: string; stateCode: string }) {
  const t = useT();
  const { lang } = useLang();
  const country = countryByIso(iso);
  const unit = useMemo(() => findAdminUnit(iso, stateCode), [iso, stateCode]);
  const data = useStateAdm1(iso, unit?.name ?? null);

  if (!country || !unit) return null;

  const cName = countryName(iso, lang);

  return (
    <div className="space-y-9">
      <section id="overview-resumen-anchor" aria-labelledby="sec-resumen">
        <SectionHeader id="sec-resumen" kicker={t("components-StateOverviewSection.kicker_resumen")} title={t("components-StateOverviewSection.title_resumen")} />
        <StateHeroStat iso={iso} stateName={unit.name} capital={unit.capital} data={data} />
      </section>

      <section aria-labelledby="sec-indicadores">
        <SectionHeader
          id="sec-indicadores"
          kicker={t("components-StateOverviewSection.kicker_indicadores")}
          title={t("components-StateOverviewSection.title_indicadores")}
          right={<span className="kicker">{t("components-StateOverviewSection.open_parameter")}</span>}
        />
        <StateIndicatorsBlock iso={iso} stateName={unit.name} data={data} />
      </section>

      <section aria-labelledby="sec-pulso-social">
        <SectionHeader
          id="sec-pulso-social"
          kicker={t("components-StateOverviewSection.kicker_pulso_social")}
          title={t("components-StateOverviewSection.title_pulso_social")}
          right={<span className="kicker">{unit.name}</span>}
        />
        <PulseSocialPanel iso={iso} focusStateCode={stateCode} />
      </section>

      <section aria-labelledby="sec-novedades">
        <SectionHeader
          id="sec-novedades"
          kicker={t("components-StateOverviewSection.kicker_novedades")}
          title={t("components-StateOverviewSection.title_novedades")}
          right={<NationalTag t={t} />}
        />
        <NovedadesBlock iso={iso} />
      </section>

      <StateTrendsSection iso={iso} stateName={unit.name} />

      <section aria-labelledby="sec-correlaciones">
        <SectionHeader
          id="sec-correlaciones"
          kicker={t("components-StateOverviewSection.kicker_correlaciones")}
          title={t("components-StateOverviewSection.title_correlaciones")}
          right={<NationalTag t={t} />}
        />
        <CountryCorrelations iso={iso} />
      </section>

      <section aria-labelledby="sec-gobernanza">
        <SectionHeader id="sec-gobernanza" kicker={t("components-StateOverviewSection.kicker_gobernanza")} title={t("components-StateOverviewSection.title_gobernanza")} right={<NationalTag t={t} />} />
        <CountryGovernance iso={iso} />
      </section>

      <section aria-labelledby="sec-pilotos">
        <SectionHeader id="sec-pilotos" kicker={t("components-StateOverviewSection.kicker_pilotos")} title={t("components-StateOverviewSection.title_pilotos")} right={<NationalTag t={t} />} />
        <CountryPilots iso={iso} />
      </section>

      <section aria-labelledby="sec-personas">
        <SectionHeader id="sec-personas" kicker={t("components-StateOverviewSection.kicker_personas")} title={t("components-StateOverviewSection.title_personas")} right={<NationalTag t={t} />} />
        <CountryPersonas iso={iso} />
      </section>

      <section aria-labelledby="sec-historia">
        <SectionHeader
          id="sec-historia"
          kicker={t("components-StateOverviewSection.kicker_historia")}
          title={t("components-StateOverviewSection.title_historia")}
          right={<span className="kicker">{unit.name} · {t("components-StateOverviewSection.history_range")}</span>}
        />
        <StateHistory iso={iso} stateCode={stateCode} />
      </section>

      <section aria-labelledby="sec-fuentes">
        <SectionHeader id="sec-fuentes" kicker={t("components-StateOverviewSection.kicker_fuentes")} title={t("components-StateOverviewSection.title_fuentes")} />
        <StateSources iso={iso} cName={cName} stateName={unit.name} data={data} />
      </section>
    </div>
  );
}

/* "nivel nacional" tag for fallback sections — never hides the downgrade. */
function NationalTag({ t }: { t: (k: string) => string }) {
  return (
    <span
      className="font-mono text-[9px] tracking-[0.08em] uppercase rounded-[2px] px-1.5 py-[1px]"
      style={{
        color: "var(--ink-3)",
        background: "color-mix(in srgb, var(--ink-3) 8%, transparent)",
        border: "1px solid var(--hairline)",
      }}
      title={t("state.national_fallback_tip")}
    >
      {t("state.national_fallback")}
    </span>
  );
}

/* ───────────────────────── Tendencias ─────────────────────────────────── */

/**
 * Trend section. Where a MEASURED per-state trajectory exists it is shown —
 * 34 GDL observations for the unit itself, against the national series for the
 * same years. Only where none exists does the country block stand in, and then
 * it still carries the "nivel nacional" tag.
 *
 * Before this, every state showed the country block: 764 real subnational
 * series shipped in June and were read by nothing.
 */
function StateTrendsSection({ iso, stateName }: { iso: string; stateName: string }) {
  const t = useT();
  const { series, loaded } = useStateSeries(iso, stateName);
  const hasOwn = loaded && series.length > 0;
  // The heading must describe what is actually below it: the unit's own window
  // when its series exist, the national composite window when they do not.
  const from = hasOwn ? Math.min(...series.map((s) => s.first_year)) : 0;
  const to = hasOwn ? Math.max(...series.map((s) => s.last_year)) : 0;

  return (
    <section aria-labelledby="sec-tendencias">
      <SectionHeader
        id="sec-tendencias"
        kicker={t("components-StateOverviewSection.kicker_tendencias")}
        title={
          hasOwn
            ? t("components-StateOverviewSection.title_tendencias_state", { from: String(from), to: String(to) })
            : t("components-StateOverviewSection.title_tendencias")
        }
        right={
          hasOwn ? (
            <span className="kicker text-[var(--ink-3)]">
              {t("components-StateOverviewSection.trend_measured_count", { n: String(series.length) })}
            </span>
          ) : (
            <NationalTag t={t} />
          )
        }
      />
      {hasOwn ? (
        <div className="space-y-4">
          <ul className="divide-y divide-[var(--hairline)] border-y border-[var(--hairline)]">
            {series.map((s) => (
              <StateSeriesRow key={s.parameter} s={s} stateName={stateName} />
            ))}
          </ul>
          <p className="font-mono text-[10px] text-[var(--ink-3)] leading-relaxed">
            {t("components-StateOverviewSection.trend_footnote")}
          </p>
          <div>
            <div className="kicker text-[var(--ink-3)] mb-2 flex items-center gap-2">
              <span>{t("components-StateOverviewSection.trend_country_context")}</span>
              <NationalTag t={t} />
            </div>
            <CountryTrends iso={iso} />
          </div>
        </div>
      ) : (
        <CountryTrends iso={iso} />
      )}
    </section>
  );
}

/**
 * GDL ships its units as Spanish words in every one of the 764 series files, so
 * a raw passthrough prints Spanish next to an English label. Same treatment as
 * `mergeUniversal` in state-adm1.ts: map the known values to a key, pass
 * anything unrecognised through untouched.
 */
function seriesUnit(raw: string | undefined, t: (k: string) => string): string {
  if (!raw) return "";
  if (raw === "índice 0–100" || raw === "índice 0-100") return t("components-StateOverviewSection.unit_index_0_100");
  if (raw === "años") return t("components-StateOverviewSection.unit_years");
  if (raw === "USD PPA") return t("components-StateOverviewSection.unit_usd_ppp");
  return raw;
}

function StateSeriesRow({ s, stateName }: { s: AdmSeries; stateName: string }) {
  const { lang } = useLang();
  const t = useT();
  const unit = seriesUnit(s.unit, t);
  const year = s.vintage_year ?? s.last_year ?? null;
  const stale = isStale(year);
  const points = s.state_series.filter((p) => Number.isFinite(p.value));
  const cagr = s.state_cagr_pct;
  const vsNational =
    s.national_last != null && s.national_last !== 0
      ? Math.round(((s.state_last - s.national_last) / Math.abs(s.national_last)) * 1000) / 10
      : null;

  return (
    <li className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 sm:gap-4 px-2 py-2.5 items-center">
      <div className="min-w-0 flex flex-col gap-1">
        <span className="text-[13px] text-[var(--ink)] truncate">{paramName(s.parameter, lang)}</span>
        <div className="flex items-center gap-2 flex-wrap">
          <CitedChip
            cite={s.citation_id}
            valueText={`${fmtNumber(s.state_last, undefined, lang)}${unit ? ` ${unit}` : ""}`}
            unit={unit || undefined}
            geography={stateName}
            label={paramName(s.parameter, lang)}
            tooltip={s.source}
            coverage={s.coverage}
            vintageYear={year}
          />
          <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
            {s.first_year}→{s.last_year} · {fmtNumber(s.state_first, undefined, lang)} → {fmtNumber(s.state_last, undefined, lang)}
            {cagr != null ? ` · ${cagr > 0 ? "+" : ""}${cagr}%/${t("components-StateOverviewSection.per_year")}` : ""}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3 justify-between sm:justify-end">
        <Sparkline
          data={points}
          width={132}
          height={30}
          color={stale ? "var(--warn)" : "var(--accent)"}
          refValue={s.national_last ?? undefined}
          ariaLabel={`${paramName(s.parameter, lang)} · ${stateName} ${s.first_year}–${s.last_year}`}
        />
        <span
          className="font-mono text-[10px] tabular-nums whitespace-nowrap w-[74px] text-right"
          style={{ color: vsNational == null ? "var(--ink-3)" : "var(--ink-2)" }}
          title={t("components-StateOverviewSection.trend_vs_national")}
        >
          {vsNational == null ? "·" : `${vsNational > 0 ? "+" : ""}${vsNational.toFixed(1)}%`}
        </span>
      </div>
    </li>
  );
}

/* ───────────────────────── Resumen / hero ─────────────────────────────── */

function StateHeroStat({
  iso,
  stateName,
  capital,
  data,
}: {
  iso: string;
  stateName: string;
  capital?: string;
  data: ReturnType<typeof useStateAdm1>;
}) {
  const { lang } = useLang();
  const t = useT();

  const pillars = useMemo(() => statePillars(iso, data.paramRows), [iso, data.paramRows]);
  const composite = stateComposite(pillars);
  const cov = stateCoverage(pillars);
  const sorted = [...pillars].sort((a, b) => b.score - a.score);
  const top = sorted[0];
  const bottom = sorted[sorted.length - 1];

  // Population from the real ADM1 unit record when present (IBGE/NSO).
  const adminUnit = findAdminUnitByName(iso, stateName);
  const popM = adminUnit?.population_2024 != null ? (adminUnit.population_2024 / 1_000_000).toFixed(1) : "—";

  // The chip states the split rather than grading it. A single word ("datos
  // reales") over 5 measured ejes out of 10 was the audit's exact complaint.
  const covMeta: Record<StateCoverage["tier"], { label: string; color: string }> = {
    measured: { label: t("components-StateOverviewSection.coverage_measured"), color: "var(--good)" },
    partial: { label: t("components-StateOverviewSection.coverage_partial"), color: "var(--warn)" },
    modeled: { label: t("components-StateOverviewSection.coverage_modeled"), color: "var(--gold)" },
  };
  const cm = covMeta[cov.tier];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-5 sm:gap-7 items-start">
      <div className="min-w-0">
        <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-[var(--ink-3)] mb-1">
          {t("components-StateOverviewSection.subnational_index_scale")}
        </div>
        <div className="font-mono text-7xl leading-none text-[var(--ink)] tabular-nums">
          {data.loaded ? composite : "··"}
        </div>
        {/* Nothing is claimed until the cells land: an un-loaded state would
            otherwise read as "sin medición subnacional · 0/10". */}
        {data.loaded && (
          <div className="mt-2 flex items-center gap-2 flex-wrap">
            <span
              className="font-mono text-[9px] tracking-[0.08em] uppercase rounded-[2px] px-1.5 py-[1px]"
              style={{ color: cm.color, border: `1px solid ${cm.color}`, background: `color-mix(in srgb, ${cm.color} 10%, transparent)` }}
              title={t("components-StateOverviewSection.coverage_tip")}
            >
              {cm.label} · {cov.real}/{cov.total}
            </span>
            <span className="font-mono text-[9px] tracking-[0.06em] text-[var(--ink-3)] tabular-nums">
              {t("components-StateOverviewSection.coverage_breakdown", {
                measured: String(cov.measured),
                regional: String(cov.regional),
                modeled: String(cov.modeled + cov.anchored),
                absent: String(cov.absent),
              })}
            </span>
          </div>
        )}
      </div>

      <div className="min-w-0 text-[var(--ink-2)] space-y-1.5 text-[13px] leading-relaxed">
        <p>
          <span className="text-[var(--ink)] font-medium">{stateName}</span>{" "}
          <span className="text-[var(--ink-3)]">·</span>{" "}
          <span className="text-[var(--ink-3)]">{countryName(iso, lang)}</span>
          {capital && (
            <>
              {" "}
              <span className="text-[var(--ink-3)]">·</span> <span>{t("state.capital")} {capital}</span>
            </>
          )}{" "}
          <span className="text-[var(--ink-3)]">·</span>{" "}
          <span className="font-mono tabular-nums">{t("components-StateOverviewSection.population_millions", { pop: popM })}</span>
        </p>
        {data.loaded && top && bottom && (
          <p>
            {t("state.lead_in")}{" "}
            <span className="text-[var(--good)]">{paramName(top.slug, lang).toLowerCase()}</span>{" "}
            (<span className="font-mono tabular-nums">{top.score}</span>) ·{" "}
            {t("state.gap_in")}{" "}
            <span className="text-[var(--bad)]">{paramName(bottom.slug, lang).toLowerCase()}</span>{" "}
            (<span className="font-mono tabular-nums">{bottom.score}</span>).
          </p>
        )}
        <p className="text-[11px] text-[var(--ink-3)] leading-relaxed">{t("state.composite_method")}</p>
      </div>
    </div>
  );
}

/* ───────────────────────── Indicadores (real) ─────────────────────────── */

function StateIndicatorsBlock({
  iso,
  stateName,
  data,
}: {
  iso: string;
  stateName: string;
  data: ReturnType<typeof useStateAdm1>;
}) {
  const { lang } = useLang();
  const t = useT();
  const toggleParameter = useAtlasStore((s) => s.toggleParameter);

  const adminUnit = findAdminUnitByName(iso, stateName);
  const universal: UniversalIndicator[] = useMemo(() => {
    if (!adminUnit) return [];
    return mergeUniversal(universalIndicators(iso, adminUnit), data.univOverlay);
  }, [iso, adminUnit, data.univOverlay]);
  const pillars = useMemo(() => statePillars(iso, data.paramRows), [iso, data.paramRows]);

  return (
    <div className="space-y-4">
      {/* Universal indicators */}
      <div>
        <div className="kicker text-[var(--ink-3)] mb-2">{t("state.universal_indicators")}</div>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-[var(--hairline)] border border-[var(--hairline)]">
          {universal.map((ind) => {
            // state-adm1.ts is a plain module, so it ships i18n keys; resolve here.
            const label = t(ind.labelKey);
            const unit = ind.unitKey ? t(ind.unitKey) : ind.unit;
            return (
            <li key={ind.id} className="bg-[var(--paper)] px-3 py-2 flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] text-[var(--ink-2)] truncate">{label}</div>
                {ind.simulated ? (
                  <ModeledEstimateChip
                    label={t("coverage.synthetic.label")}
                    tooltip={t("coverage.synthetic.tooltip")}
                    anchorYear={ind.year}
                  />
                ) : (
                  <CitedChip
                    cite={ind.citationId}
                    valueText={ind.value == null ? "—" : `${fmtNumber(ind.value, undefined, lang)} ${unit}`}
                    geography={stateName}
                    label={label}
                    tooltip={ind.tooltip}
                    coverage={ind.coverage}
                    vintageYear={ind.year}
                  />
                )}
              </div>
              <div className="font-mono text-[13px] tabular-nums text-[var(--ink)] whitespace-nowrap text-right shrink-0">
                {ind.value == null ? "—" : fmtNumber(ind.value, undefined, lang)}
                <span className="text-[var(--ink-3)] text-[10px] ml-1">{unit}</span>
              </div>
            </li>
            );
          })}
        </ul>
      </div>

      {/* Per-parameter subnational scores */}
      <div>
        <div className="kicker text-[var(--ink-3)] mb-2">{t("state.param_scores")}</div>
        <ul className="divide-y divide-[var(--hairline)] border-y border-[var(--hairline)]">
          {pillars.map((p) => (
            <StatePillarRow key={p.slug} pillar={p} lang={lang} t={t} stateName={stateName} onOpen={() => toggleParameter(p.slug)} />
          ))}
        </ul>
        <p className="mt-3 font-mono text-[10px] text-[var(--ink-3)] leading-relaxed">{t("state.param_footnote")}</p>
      </div>
    </div>
  );
}

function StatePillarRow({
  pillar,
  lang,
  t,
  stateName,
  onOpen,
}: {
  pillar: StatePillar;
  lang: ReturnType<typeof useLang>["lang"];
  t: (k: string) => string;
  stateName: string;
  onOpen: () => void;
}) {
  const { row, score, nationalScore } = pillar;
  // Sign-corrected for negative national anchors (WGI z-scores): the cached
  // delta was computed against a negative denominator, which inverted it.
  const delta = effectiveDelta(row);
  const valueText = row?.state_value_display ?? (row?.state_value == null ? "—" : fmtNumber(row.state_value, undefined, lang));
  // Four distinct outcomes, four distinct affordances. "absent" used to render
  // the modeled chip, so a missing figure read as an estimate we had made.
  const prov = rowProvenance(row);
  const year = vintageOf(row ?? null);
  return (
    <li className="grid grid-cols-[1fr_auto] gap-3 px-2 py-2 items-baseline hover:bg-[var(--paper-2)] transition-colors">
      <button type="button" onClick={onOpen} className="min-w-0 flex flex-col gap-0.5 text-left">
        <span className="text-[13px] text-[var(--ink)] truncate">{paramName(pillar.slug, lang)}</span>
        {prov === "measured" || prov === "regional" ? (
          <CitedChip
            cite={row!.citation_id!}
            valueText={valueText}
            geography={stateName}
            label={paramName(pillar.slug, lang)}
            tooltip={row?.notes_es}
            coverage={row?.coverage}
            vintageYear={year}
          />
        ) : prov === "anchored" ? (
          <ModeledEstimateChip
            label={t("components-StateOverviewSection.coverage_anchored_label")}
            tooltip={row?.notes_es || t("components-StateOverviewSection.coverage_anchored_tip")}
            anchorYear={year}
          />
        ) : prov === "absent" ? (
          <NoDataChip
            label={t("components-StateOverviewSection.no_subnational_label")}
            tooltip={t("components-StateOverviewSection.no_subnational_tip")}
          />
        ) : (
          <ModeledEstimateChip
            label={t("coverage.synthetic.label")}
            tooltip={row?.notes_es || t("coverage.synthetic.tooltip")}
            anchorYear={year}
          />
        )}
      </button>
      <div className="grid grid-cols-[52px_60px] gap-x-3 items-baseline text-right">
        <span className="font-mono text-[13px] tabular-nums text-[var(--ink)]" title={`${t("state.national")}: ${nationalScore}`}>
          {score}
        </span>
        <span
          className="font-mono text-[10px] tabular-nums whitespace-nowrap"
          // A modelled Δ is deterministic variance, not a measured gap: it is
          // never painted good/bad, or the colour would assert a finding the
          // number cannot support.
          style={{
            color:
              prov === "measured" || prov === "regional"
                ? deltaColor(delta ?? null, row?.good_direction)
                : "var(--ink-3)",
          }}
          title={
            prov === "measured" || prov === "regional"
              ? t("components-StateOverviewSection.delta_measured_tip")
              : t("components-StateOverviewSection.delta_modeled_tip")
          }
        >
          {delta == null ? "·" : `${delta > 0 ? "+" : ""}${delta.toFixed(1)}%`}
        </span>
      </div>
    </li>
  );
}

function deltaColor(d: number | null, dir: "up" | "down" | "neutral" | undefined): string {
  if (d == null) return "var(--ink-3)";
  if (dir === "neutral" || dir === undefined) return "var(--ink-2)";
  const good = dir === "up" ? d > 0 : d < 0;
  return good ? "var(--good)" : "var(--bad)";
}

/* ───────────────────────── Fuentes ────────────────────────────────────── */

function StateSources({
  iso,
  cName,
  stateName,
  data,
}: {
  iso: string;
  cName: string;
  stateName: string;
  data: ReturnType<typeof useStateAdm1>;
}) {
  const t = useT();
  const { lang } = useLang();
  const pillars = useMemo(() => statePillars(iso, data.paramRows), [iso, data.paramRows]);
  const cov = stateCoverage(pillars);
  const realRows = pillars.filter((p) => p.real && p.row?.citation_id);
  // The ejes we do NOT measure here, named. A reader should not have to infer
  // a gap from a count.
  const gapNames = pillars
    .filter((p) => !p.real)
    .map((p) => paramName(p.slug, lang))
    .join(" · ");

  return (
    <div className="space-y-3">
      <div className="border border-[var(--hairline)] px-3 py-3 grid grid-cols-3 gap-2 text-[11px]">
        <div>
          <div className="kicker text-[var(--ink-3)]">{t("state.src.geography")}</div>
          <div className="text-[var(--ink)] mt-0.5 truncate">{stateName}</div>
        </div>
        <div>
          <div className="kicker text-[var(--ink-3)]">{t("state.src.real_cells")}</div>
          <div className="text-[var(--ink)] mt-0.5 font-mono tabular-nums">{realRows.length}/{pillars.length}</div>
        </div>
        <div>
          <div className="kicker text-[var(--ink-3)]">{t("state.src.national")}</div>
          <div className="text-[var(--ink)] mt-0.5 truncate">{cName}</div>
        </div>
      </div>
      {data.loaded && gapNames && (
        <p className="text-[11px] leading-relaxed text-[var(--ink-2)] border-l-2 pl-3" style={{ borderColor: "var(--gold-line)" }}>
          <span className="text-[var(--ink-3)]">
            {t("components-StateOverviewSection.gap_lead", { n: String(cov.total - cov.real) })}
          </span>{" "}
          {gapNames}
        </p>
      )}
      {realRows.length > 0 ? (
        <ul className="divide-y divide-[var(--hairline)] border-y border-[var(--hairline)]">
          {realRows.map((p) => (
            <li key={p.slug} className="py-2 px-1 grid grid-cols-[1fr_auto] gap-3 items-baseline text-[12px]">
              <div className="min-w-0">
                <div className="text-[var(--ink)] truncate">{paramName(p.slug, lang)}</div>
                <div className="kicker text-[var(--ink-3)] truncate mt-0.5">{p.row?.notes_es ?? p.row?.citation_id}</div>
              </div>
              <CitedChip
                cite={p.row!.citation_id!}
                valueText={p.row?.state_value_display ?? (p.row?.state_value == null ? "—" : fmtNumber(p.row.state_value, undefined, lang))}
                geography={stateName}
                label={paramName(p.slug, lang)}
                coverage={p.row?.coverage}
                vintageYear={vintageOf(p.row ?? null)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <div className="kicker text-[var(--ink-3)] py-3">{t("state.src.none")}</div>
      )}
    </div>
  );
}

/* Resolve an AdminUnit by display name (the ADM1 cache is keyed by name-slug). */
import { ADM1_BY_ISO3 } from "@/data/adm1-units";
function findAdminUnitByName(iso3: string, name: string) {
  return ADM1_BY_ISO3[iso3]?.find((u) => u.name === name);
}
