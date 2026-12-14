import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { countryByIso } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { compositeBreakdown } from "@/lib/composite-score";
import { compositeSeries } from "@/lib/parameter-scores";
import { useCountryCitations, type CitationEntry } from "@/lib/queries";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import { pilotName, pilotPitch } from "@/lib/pilot-i18n";
import { fieldStatusLabelKey, isFieldStatus } from "@/lib/pilot-stage";
import { useAtlasStore } from "@/store/atlasStore";
import { CountryHeroStat } from "./CountryHeroStat";
import { CountryHeadlineStrip } from "./CountryHeadlineStrip";
import { SectionHeader } from "./SectionHeader";
import { CiteRef } from "./citations/CiteRef";
import { useCitations } from "./citations/CitationDrawer";
import { MarkdownWithCitations } from "./citations/CitationChip";
import type { Citation } from "@/types/parameter";
import { NovedadesBlock } from "./blocks/NovedadesBlock";
import { CountryPanorama } from "./CountryPanorama";
import { CountryCasos, CountryFinanciamiento, CountryForesight } from "./CountryAppendix";
import { Sparkline } from "./charts/Sparkline";
import { PulseSocialPanel } from "./PulseSocialPanel";
import { PulseSnapshot } from "./PulseSnapshot";
import { CivicPulsePanel } from "./CivicPulsePanel";
import { AttentionPanel } from "./AttentionPanel";
import { OgdilacBidProjects } from "./blocks/OgdilacBidProjects";

interface PersonaIndexEntry {
  id: string;
  name: string;
  iso3: string;
  multilateral?: boolean;
  layer?: number;
  role?: string;
  title?: string;
  agency?: string;
  parameter_affinity?: string[];
  draft?: boolean;
  former?: boolean;
  role_since?: string;
}

interface PilotEntry {
  slug: string;
  name_es: string;
  name_en?: string;
  name_pt?: string;
  pitch_es: string;
  pitch_en?: string;
  pitch_pt?: string;
  parameter_primary?: string;
  parameter_tags?: string[];
  country_primary_iso3?: string;
  country_alternates_iso3?: string[];
  /** Canonical progress vocabulary — see src/lib/pilot-stage.ts. */
  field_status?: string;
  readiness?: string;
  capex_base_usd?: number;
  time_to_first_impact_months?: number;
}

interface CountryStatusEntry {
  iso3: string;
  country: string;
  champion_name?: string;
  champion_title?: string;
  role_since?: string;
  term_ends?: string;
  structural_posture?: string;
  rationale?: string;
  ventana_decision?: string;
  gobernanza_dem?: number;
  soberania_tec?: number;
}

/**
 * CountryOverviewSection — the full per-country right pane.
 *
 * Section order (top → bottom):
 *   resumen → panorama → tendencias → correlaciones → novedades → pulso →
 *   gobernanza → personas → pilotos → casos → foresight → historia → fuentes
 *
 * All sections share `SectionHeader` (kicker + title + hairline) and stack
 * with 1.5× rhythm. Sources land at the bottom so user-facing copy reads
 * narrative-first; provenance is one scroll away.
 *
 * Exposes an anchor `id="overview-resumen-anchor"` consumed by the sticky
 * country-name bar (atlas.tsx IntersectionObserver).
 */
export function CountryOverviewSection({ iso }: { iso: string }) {
  const { lang } = useLang();
  const t = useT();
  const country = countryByIso(iso);

  if (!country) return null;

  // Country's weakest pillars — used to rank financing instruments toward the
  // areas of greatest need. Cheap synchronous read, no hook needed.
  const weakest = compositeBreakdown(iso)
    .slice()
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((b) => b.slug);

  return (
    <div className="space-y-9">
      <section id="overview-resumen-anchor" aria-labelledby="sec-resumen">
        <SectionHeader id="sec-resumen" kicker={t("components-CountryOverviewSection.kicker_resumen")} title={t("components-CountryOverviewSection.title_indice_futuros")} />
        <CountryHeroStat iso={iso} />
        <CountryHeadlineStrip iso={iso} className="mt-5" />
      </section>

      {/* ── The consolidated core: every pillar, all its data, one place ── */}
      <section aria-labelledby="sec-panorama">
        <SectionHeader
          id="sec-panorama"
          kicker={t("components-CountryOverviewSection.kicker_panorama")}
          title={t("components-CountryOverviewSection.title_los_10_parametros")}
          right={<span className="kicker">{t("components-CountryOverviewSection.tap_to_expand")}</span>}
        />
        <CountryPanorama iso={iso} />
      </section>

      <section aria-labelledby="sec-tendencias">
        <SectionHeader id="sec-tendencias" kicker={t("components-CountryOverviewSection.kicker_tendencia_agregada")} title={t("components-CountryOverviewSection.title_composite")} />
        <CountryTrends iso={iso} showSmallMultiples={false} />
      </section>

      <section aria-labelledby="sec-correlaciones">
        <SectionHeader id="sec-correlaciones" kicker={t("components-CountryOverviewSection.kicker_correlaciones_05")} title={t("components-CountryOverviewSection.title_pares_comovimiento")} />
        <CountryCorrelations iso={iso} />
      </section>

      <section aria-labelledby="sec-novedades">
        <SectionHeader
          id="sec-novedades"
          kicker={t("components-CountryOverviewSection.kicker_novedades")}
          title={t("components-CountryOverviewSection.title_pulso_reciente")}
          right={<span className="kicker">{t("components-CountryOverviewSection.filtered_to", { name: countryName(iso, lang) })}</span>}
        />
        <NovedadesBlock iso={iso} />
      </section>

      <section aria-labelledby="sec-pulso-social">
        <SectionHeader
          id="sec-pulso-social"
          kicker={t("components-CountryOverviewSection.kicker_pulso")}
          title={t("components-CountryOverviewSection.title_redes_prensa")}
          right={<span className="kicker">{countryName(iso, lang)}</span>}
        />
        <div className="space-y-6">
          <PulseSnapshot iso={iso} />
          <PulseSocialPanel iso={iso} />
          <div>
            <div className="kicker text-[var(--ink-2)] mb-2 pt-3 border-t border-[var(--hairline)]">
              {t("components-CountryOverviewSection.civic_pulse_label")}
            </div>
            <CivicPulsePanel iso={iso} />
          </div>
          <div>
            <div className="kicker text-[var(--ink-2)] mb-2 pt-3 border-t border-[var(--hairline)]">
              {t("components-CountryOverviewSection.civic_attention_label")}
            </div>
            <AttentionPanel iso={iso} />
          </div>
        </div>
      </section>

      {/* ── Cross-cutting appendix (iso-tagged, not per-pillar) ──────────── */}
      <section aria-labelledby="sec-gobernanza">
        <SectionHeader id="sec-gobernanza" kicker={t("components-CountryOverviewSection.kicker_gobernanza")} title={t("components-CountryOverviewSection.title_postura_institucional")} />
        <CountryGovernance iso={iso} />
      </section>

      <section aria-labelledby="sec-personas">
        <SectionHeader id="sec-personas" kicker={t("components-CountryOverviewSection.kicker_personas")} title={t("components-CountryOverviewSection.title_actores_clave")} />
        <CountryPersonas iso={iso} />
      </section>

      <section aria-labelledby="sec-pilotos">
        <SectionHeader id="sec-pilotos" kicker={t("components-CountryOverviewSection.kicker_pilotos_financiamiento")} title={t("components-CountryOverviewSection.title_proyectos_bancables")} />
        <CountryPilots iso={iso} />
        <OgdilacBidProjects iso={iso} />
        <div className="mt-4">
          <div className="kicker text-[var(--ink-3)] mb-2 pt-3 border-t border-[var(--hairline)]">
            {t("components-CountryOverviewSection.financing_instruments_label")}
          </div>
          <CountryFinanciamiento iso={iso} priorityPillars={weakest} />
        </div>
      </section>

      <section aria-labelledby="sec-casos">
        <SectionHeader id="sec-casos" kicker={t("components-CountryOverviewSection.kicker_casos")} title={t("components-CountryOverviewSection.title_precedentes")} />
        <CountryCasos iso={iso} />
      </section>

      <section aria-labelledby="sec-foresight">
        <SectionHeader id="sec-foresight" kicker={t("components-CountryOverviewSection.kicker_foresight")} title={t("components-CountryOverviewSection.title_pronosticos")} />
        <CountryForesight iso={iso} />
      </section>

      <section aria-labelledby="sec-historia">
        <SectionHeader
          id="sec-historia"
          kicker={t("components-CountryOverviewSection.kicker_historia")}
          title={t("components-CountryOverviewSection.title_como_se_llego")}
          right={<span className="kicker">{t("components-CountryOverviewSection.independence_to_today")}</span>}
        />
        <CountryHistory iso={iso} />
      </section>

      <section aria-labelledby="sec-fuentes">
        <SectionHeader id="sec-fuentes" kicker={t("components-CountryOverviewSection.kicker_fuentes")} title={t("components-CountryOverviewSection.title_datos_citas")} />
        <CountrySources iso={iso} />
      </section>
    </div>
  );
}

/* ───────────────────────── Historia ───────────────────────────────────── */

interface HistoryEvent {
  year: number | string;
  era_es?: string; era_en?: string; era_pt?: string;
  title_es: string; title_en?: string; title_pt?: string;
  note_es?: string; note_en?: string; note_pt?: string;
  cite?: string;
}

interface HistoryPayload {
  iso3: string;
  updated?: string;
  arc_es?: string; arc_en?: string; arc_pt?: string;
  narrative_md_es: string; narrative_md_en?: string; narrative_md_pt?: string;
  events: HistoryEvent[];
  citations: Citation[];
}

function pick(lang: string, es: string | undefined, en?: string, pt?: string): string {
  return ((lang === "en" && en) || (lang === "pt" && pt) || es || en || pt || "") as string;
}


/** Prose paragraph with inline `[[cite:ID]]` tokens attached to the cited
 *  span. One shared implementation for every cited-prose surface — see
 *  `MarkdownWithCitations`. */
function HistoryProse({ source }: { source: string }) {
  return <MarkdownWithCitations source={source} />;
}

/**
 * CountryHistory — a cited developmental snapshot (independence → today): a short
 * narrative arc plus a chronological timeline of pivotal moments. Content lives
 * in `public/data/country-history/{ISO3}.json`; every claim carries a source via
 * the same `[[cite:ID]]` plumbing as the parameter payloads.
 * Sources are external references (archives, encyclopedias, official histories),
 * registered on load so their hover cards resolve to the real publisher + link.
 */
export function CountryHistory({ iso }: { iso: string }) {
  const { lang } = useLang();
  const t = useT();
  const { registerCitations } = useCitations();
  const [payload, setPayload] = useState<HistoryPayload | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "empty">("loading");

  useEffect(() => {
    let alive = true;
    setState("loading");
    setPayload(null);
    fetch(`/data/country-history/${iso}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("404"))))
      .then((data: HistoryPayload) => {
        if (!alive) return;
        if (Array.isArray(data.citations)) registerCitations(data.citations);
        setPayload(data);
        setState("ready");
      })
      .catch(() => {
        if (alive) setState("empty");
      });
    return () => {
      alive = false;
    };
  }, [iso, registerCitations]);

  if (state === "loading") return <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.loading")}</div>;
  if (state === "empty" || !payload) {
    return <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.history_in_prep")}</div>;
  }

  const arc = pick(lang, payload.arc_es, payload.arc_en, payload.arc_pt);
  const narrative = pick(lang, payload.narrative_md_es, payload.narrative_md_en, payload.narrative_md_pt);
  const paragraphs = narrative.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const events = [...payload.events].sort((a, b) => Number(a.year) - Number(b.year));

  return (
    <div className="space-y-4">
      {arc && (
        <p className="text-[13px] leading-relaxed text-[var(--ink-2)] border-l-2 border-[var(--accent)]/50 pl-3">
          {arc}
        </p>
      )}

      {paragraphs.length > 0 && (
        <div className="space-y-2">
          {paragraphs.map((p, i) => (
            <HistoryProse key={i} source={p} />
          ))}
        </div>
      )}

      {events.length > 0 && (
        <div className="pt-1">
          <div className="kicker text-[var(--ink-3)] mb-3">{t("components-CountryOverviewSection.chronology_milestones")}</div>
          <ol className="relative border-l border-[var(--hairline)] ml-2 space-y-4">
            {events.map((e, i) => {
              const era = pick(lang, e.era_es, e.era_en, e.era_pt);
              const title = pick(lang, e.title_es, e.title_en, e.title_pt);
              const note = pick(lang, e.note_es, e.note_en, e.note_pt);
              return (
                <li key={i} className="pl-5 relative">
                  <span
                    className="absolute -left-[5px] top-[6px] w-2.5 h-2.5 rounded-full bg-[var(--paper)] border border-[var(--accent)]/60"
                    aria-hidden
                  />
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <time className="font-mono text-[11px] text-[var(--ink)] tracking-wider tabular-nums">
                      {e.cite ? (
                        <CiteRef id={e.cite} figure={{ value: String(e.year) }}>{e.year}</CiteRef>
                      ) : (
                        e.year
                      )}
                    </time>
                    {era && <span className="kicker text-[var(--ink-3)]">{era}</span>}
                  </div>
                  <h4 className="text-[13px] text-[var(--ink)] font-medium leading-snug mt-0.5">
                    {title}
                  </h4>
                  {note && (
                    <p className="text-[12px] text-[var(--ink-2)] leading-relaxed mt-0.5">{note}</p>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Tendencias ─────────────────────────────────── */

export function CountryTrends({ iso, showSmallMultiples = true }: { iso: string; showSmallMultiples?: boolean }) {
  const { lang } = useLang();
  const t = useT();
  const toggleParameter = useAtlasStore((s) => s.toggleParameter);
  // Per-parameter series (normalized 0-100 scores)
  const perParam = useMemo(() => {
    return PARAMETERS.map((p) => {
      const series = compositeSeries(iso, p.slug);
      const latest = series[series.length - 1]?.score ?? 0;
      const earliest = series[0]?.score ?? 0;
      const delta = latest - earliest;
      return {
        slug: p.slug,
        name: p.name,
        icon: p.icon,
        series: series.map((s) => ({ year: s.year, value: s.score })),
        latest,
        delta,
      };
    });
  }, [iso]);

  // Equal-weight composite across the 10 parameters
  const composite = useMemo(() => {
    if (!perParam.length) return [] as Array<{ year: number; value: number }>;
    const years = perParam[0].series.map((p) => p.year);
    return years.map((year, idx) => {
      const sum = perParam.reduce((acc, p) => acc + (p.series[idx]?.value ?? 0), 0);
      return { year, value: Math.round(sum / perParam.length) };
    });
  }, [perParam]);

  if (!composite.length) return null;

  const latest = composite[composite.length - 1].value;
  const earliest = composite[0].value;
  const delta = latest - earliest;
  const peak = composite.reduce((a, b) => (b.value > a.value ? b : a));
  const trough = composite.reduce((a, b) => (b.value < a.value ? b : a));

  // Zoom the y-axis to the data (snapped to 5s, clamped to 0–100) instead of a
  // fixed 0–100 domain — a 63→72 climb is invisible at full scale but the axis
  // ticks keep the zoom honest.
  const yZoom: [number, number] = [
    Math.max(0, Math.floor((trough.value - 3) / 5) * 5),
    Math.min(100, Math.ceil((peak.value + 3) / 5) * 5),
  ];

  // Contribution ranking — parameters that drove the composite most over the period
  const sortedByDelta = [...perParam].sort((a, b) => b.delta - a.delta);
  const topUp = sortedByDelta.filter((p) => p.delta > 0).slice(0, 1)[0];
  const topDown = [...sortedByDelta].reverse().filter((p) => p.delta < 0).slice(0, 1)[0];

  return (
    <div className="space-y-3">
      {/* Composite line + headline stats — stats sit as a dense strip under/beside
          the chart so the flex gap never leaves a dead middle column. */}
      <div className="border border-[var(--hairline)] p-4 bg-[var(--paper)]">
        <div className="kicker text-[var(--ink-3)] mb-2">{t("components-CountryOverviewSection.composite_legend")}</div>
        <div className="w-full overflow-hidden">
          <Sparkline
            data={composite}
            width={640}
            height={120}
            color="var(--accent)"
            axes
            yDomain={yZoom}
            interactive
            refValue={earliest}
            ariaLabel={t("components-CountryOverviewSection.composite_aria")}
          />
        </div>
        <dl className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-[var(--hairline)] pt-3">
          <div>
            <dt className="kicker text-[var(--ink-3)]">2024</dt>
            <dd className="font-mono text-[22px] tabular-nums leading-none text-[var(--ink)] mt-1">{latest}</dd>
          </div>
          <div>
            <dt className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.delta_15y")}</dt>
            <dd
              className="font-mono text-[22px] tabular-nums leading-none mt-1"
              style={{ color: delta >= 0 ? "var(--good)" : "var(--bad)" }}
            >
              {delta >= 0 ? "+" : ""}{delta}
            </dd>
          </div>
          <div>
            <dt className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.peak")}</dt>
            <dd className="font-mono text-[18px] tabular-nums leading-none text-[var(--ink)] mt-1">
              {peak.value}
              <span className="text-[11px] text-[var(--ink-3)] ml-1">{peak.year}</span>
            </dd>
          </div>
          <div>
            <dt className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.trough")}</dt>
            <dd className="font-mono text-[18px] tabular-nums leading-none text-[var(--ink)] mt-1">
              {trough.value}
              <span className="text-[11px] text-[var(--ink-3)] ml-1">{trough.year}</span>
            </dd>
          </div>
        </dl>
        {/* Contribution callout */}
        {(topUp || topDown) && (
          <div className="mt-3 pt-3 border-t border-[var(--hairline)] flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-[var(--ink-2)]">
            {topUp && (
              <span>
                <span className="kicker text-[var(--ink-3)] mr-2">{t("components-CountryOverviewSection.advance")}</span>
                <span className="text-[var(--ink)]">{paramName(topUp.slug, lang)}</span>
                <span className="font-mono tabular-nums" style={{ color: "var(--color-good)" }}> +{topUp.delta}</span>
              </span>
            )}
            {topDown && (
              <span>
                <span className="kicker text-[var(--ink-3)] mr-2">{t("components-CountryOverviewSection.retreat")}</span>
                <span className="text-[var(--ink)]">{paramName(topDown.slug, lang)}</span>
                <span className="font-mono tabular-nums" style={{ color: "var(--bad)" }}> {topDown.delta}</span>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Small multiples — 10 parameter sparklines */}
      {showSmallMultiples && (
      <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-px bg-[var(--hairline)] border border-[var(--hairline)]">
        {perParam.map((p) => {
          const tone = p.delta > 2 ? "good" : p.delta < -2 ? "bad" : "neutral";
          const color = tone === "good" ? "var(--good)" : tone === "bad" ? "var(--bad)" : "var(--ink-2)";
          return (
            <li key={p.slug} className="bg-[var(--paper)]">
              <button
                type="button"
                onClick={() => toggleParameter(p.slug)}
                className="block w-full text-left px-2 py-2 hover:bg-[var(--paper-2)] transition-colors"
              >
                <div className="flex items-baseline justify-between gap-1">
                  <span className="text-[10px] text-[var(--ink-2)] truncate">{p.icon} {paramName(p.slug, lang)}</span>
                  <span className="text-[10px] font-mono tabular-nums" style={{ color }}>
                    {p.delta >= 0 ? "+" : ""}{p.delta}
                  </span>
                </div>
                <div className="mt-1">
                  <Sparkline data={p.series} width={100} height={24} color={color} strokeWidth={1.2} />
                </div>
                <div className="mt-0.5 text-[10px] font-mono tabular-nums text-[var(--ink-3)]">
                  {p.latest}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
      )}
    </div>
  );
}

/* ───────────────────────── Correlaciones ──────────────────────────────── */

export function CountryCorrelations({ iso }: { iso: string }) {
  const { lang } = useLang();
  const top = useMemo(() => {
    const allSeries = PARAMETERS.map((p) => ({
      slug: p.slug,
      values: compositeSeries(iso, p.slug).map((s) => s.score),
    }));
    const pairs: Array<{ a: string; b: string; r: number }> = [];
    for (let i = 0; i < allSeries.length; i++) {
      for (let j = i + 1; j < allSeries.length; j++) {
        const r = pearson(allSeries[i].values, allSeries[j].values);
        pairs.push({ a: allSeries[i].slug, b: allSeries[j].slug, r });
      }
    }
    pairs.sort((x, y) => Math.abs(y.r) - Math.abs(x.r));
    return pairs.slice(0, 5);
  }, [iso]);

  return (
    <ul className="divide-y divide-[var(--hairline)] border-y border-[var(--hairline)]">
      {top.map((p, i) => {
        const color = p.r >= 0 ? "var(--div-pos)" : "var(--div-neg)";
        const sign = p.r >= 0 ? "+" : "";
        return (
          <li key={i} className="grid grid-cols-[20px_1fr_auto] gap-3 px-2 py-2 items-baseline">
            <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">{(i + 1).toString().padStart(2, "0")}</span>
            <div className="text-[13px] text-[var(--ink-2)]">
              <span className="text-[var(--ink)]">{paramName(p.a, lang)}</span>
              <span className="text-[var(--ink-3)] mx-1.5">↔</span>
              <span className="text-[var(--ink)]">{paramName(p.b, lang)}</span>
            </div>
            <span className="font-mono text-[12px] tabular-nums" style={{ color }}>
              r = {sign}{p.r.toFixed(2)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function pearson(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  let sumA = 0, sumB = 0, sumAB = 0, sumA2 = 0, sumB2 = 0;
  for (let i = 0; i < n; i++) {
    sumA += a[i];
    sumB += b[i];
    sumAB += a[i] * b[i];
    sumA2 += a[i] * a[i];
    sumB2 += b[i] * b[i];
  }
  const num = sumAB - (sumA * sumB) / n;
  const den = Math.sqrt((sumA2 - (sumA * sumA) / n) * (sumB2 - (sumB * sumB) / n));
  if (den === 0) return 0;
  return Math.max(-1, Math.min(1, num / den));
}

/* ───────────────────────── Gobernanza ─────────────────────────────────── */

export function CountryGovernance({ iso }: { iso: string }) {
  const t = useT();
  const [entry, setEntry] = useState<CountryStatusEntry | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/data/governance/country-status.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        const list: CountryStatusEntry[] = d?.countries ?? [];
        setEntry(list.find((x) => x.iso3 === iso) ?? null);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [iso]);

  if (!loaded) return <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.loading")}</div>;
  if (!entry) {
    return (
      <div className="border border-[var(--hairline)] px-3 py-4">
        <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.no_country_status")}</div>
      </div>
    );
  }

  const postureColor =
    entry.structural_posture === "champion"
      ? "var(--good)"
      : entry.structural_posture === "blocker"
        ? "var(--bad)"
        : "var(--ink-2)";

  return (
    <div className="border border-[var(--hairline)] p-4 bg-[var(--paper)] space-y-3">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.institutional_champion")}</div>
          <div className="text-[14px] text-[var(--ink)] mt-0.5">{entry.champion_name ?? "—"}</div>
          {entry.champion_title && (
            <div className="text-[12px] text-[var(--ink-2)] mt-0.5">{entry.champion_title}</div>
          )}
        </div>
        <span
          className="font-mono text-[10px] uppercase tracking-[0.18em] border px-2 py-1"
          style={{ color: postureColor, borderColor: postureColor }}
        >
          {entry.structural_posture ?? "—"}
        </span>
      </div>
      {entry.rationale && (
        <p className="text-[13px] text-[var(--ink-2)] leading-relaxed">{entry.rationale}</p>
      )}
      {entry.ventana_decision && (
        <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-2 text-[12px]">
          <span className="kicker">{t("components-CountryOverviewSection.window")}</span>
          <span className="text-[var(--ink-2)]">{entry.ventana_decision}</span>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Pilotos ────────────────────────────────────── */

export function CountryPilots({ iso }: { iso: string }) {
  const t = useT();
  const { lang } = useLang();
  const [pilots, setPilots] = useState<PilotEntry[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/data/pilots/_index.json")
      .then((r) => (r.ok ? r.json() : []))
      .then((all: PilotEntry[]) => {
        if (cancelled) return;
        const matches = all.filter(
          (p) =>
            p.country_primary_iso3 === iso ||
            (p.country_alternates_iso3 ?? []).includes(iso),
        );
        setPilots(matches.slice(0, 6));
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [iso]);

  if (!loaded) return <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.loading")}</div>;
  if (pilots.length === 0) {
    return (
      <div className="border border-[var(--hairline)] px-3 py-4">
        <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.no_pilots")}</div>
        <Link
          to="/enviar-piloto"
          search={{ country: iso } as never}
          className="text-[13px] text-[var(--accent)] mt-1 inline-block hover:underline"
        >
          {t("components-CountryOverviewSection.propose_pilot")}
        </Link>
      </div>
    );
  }

  return (
    <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {pilots.map((p) => (
        <li key={p.slug}>
          <Link
            to="/pilotos/$slug"
            params={{ slug: p.slug }}
            preload="render"
            onMouseEnter={() => prefetchPilotJson(p.slug)}
            onFocus={() => prefetchPilotJson(p.slug)}
            className="block border border-[var(--hairline)] p-3 bg-[var(--paper)] hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="kicker text-[var(--accent)]">
                {(p.parameter_primary && paramName(p.parameter_primary, lang)) || p.parameter_primary}
              </span>
              {isFieldStatus(p.field_status) && (
                <span className="kicker text-[var(--ink-3)]">{t(fieldStatusLabelKey(p.field_status))}</span>
              )}
            </div>
            <div className="text-[13px] text-[var(--ink)] mt-1 leading-tight">{pilotName(p, lang)}</div>
            {p.pitch_es && (
              <div className="text-[12px] text-[var(--ink-2)] mt-1.5 line-clamp-2">{pilotPitch(p, lang)}</div>
            )}
            <div className="flex items-baseline gap-3 mt-2 text-[10px] font-mono text-[var(--ink-3)] tabular-nums">
              {p.capex_base_usd != null && <span>USD {(p.capex_base_usd / 1_000_000).toFixed(1)}M</span>}
              {p.time_to_first_impact_months != null && <span>· {p.time_to_first_impact_months}m</span>}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const PREFETCHED_PILOTS = new Set<string>();
function prefetchPilotJson(slug: string): void {
  if (PREFETCHED_PILOTS.has(slug)) return;
  PREFETCHED_PILOTS.add(slug);
  void fetch(`/data/pilots/${slug}.json`, { credentials: "omit" }).catch(() => {
    PREFETCHED_PILOTS.delete(slug);
  });
}

/* ───────────────────────── Personas ───────────────────────────────────── */

/** Current power first: head of state/government, VP, governors, cabinet, then the rest. */
const PERSONA_ROLE_PRIORITY: Record<string, number> = {
  presidente: 0,
  vicepresidente: 1,
  gobernador: 2,
  alcalde: 3,
  ministro: 4,
  regulador: 5,
  juez: 6,
  fiscal: 7,
  legislador: 8,
};

function personaRank(p: PersonaIndexEntry): number {
  const rolePrio = PERSONA_ROLE_PRIORITY[p.role ?? ""] ?? 9;
  // Ex-officeholders keep their office role in the data; push them below every
  // current officeholder so "Actores clave" always leads with who is in power.
  const formerPenalty = p.former ? 100 : 0;
  return formerPenalty + rolePrio * 10 + (p.layer ?? 3);
}

export function CountryPersonas({ iso }: { iso: string }) {
  const t = useT();
  const [people, setPeople] = useState<PersonaIndexEntry[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/data/personas/_index.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        const entries: PersonaIndexEntry[] = d?.entries ?? [];
        const ranked = entries
          .filter((p) => p.iso3 === iso && !p.draft)
          .sort((a, b) => personaRank(a) - personaRank(b) || a.name.localeCompare(b.name));
        setPeople(ranked.slice(0, 8));
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [iso]);

  if (!loaded) return <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.loading")}</div>;
  if (people.length === 0) {
    return (
      <div className="border border-[var(--hairline)] px-3 py-4">
        <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.no_personas")}</div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {people.map((p) => (
          <li key={p.id}>
            <Link
              to="/personas/$id"
              params={{ id: p.id }}
              className="block border border-[var(--hairline)] px-3 py-2 hover:border-[var(--accent)] transition-colors"
            >
              <div className="flex items-baseline justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <div className="text-[13px] text-[var(--ink)] truncate">{p.name}</div>
                  {p.title && (
                    <div className="text-[11px] text-[var(--ink-2)] truncate mt-0.5">{p.title}</div>
                  )}
                </div>
                <div className="flex items-baseline gap-2 shrink-0">
                  {p.role_since && !p.former && (
                    <span className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.personas_since")} {p.role_since.slice(0, 4)}</span>
                  )}
                  {p.layer != null && (
                    <span className="kicker text-[var(--ink-3)]">L{p.layer}</span>
                  )}
                </div>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <div className="text-right">
        <Link
          to="/personas"
          search={(prev: Record<string, unknown>) => ({ ...prev, iso3: iso })}
          className="text-[11px] font-mono text-[var(--accent)] hover:text-[var(--accent-2)] uppercase tracking-wider"
        >
          {t("components-CountryOverviewSection.personas_view_all")} →
        </Link>
      </div>
    </div>
  );
}

/* ───────────────────────── Fuentes ────────────────────────────────────── */

interface SourceGroup {
  name: string;
  count: number;
  yearMin?: number;
  yearMax?: number;
  items: CitationEntry[];
}

function citationYear(c: CitationEntry): number {
  const y = typeof c.year === "number" ? c.year : Number.parseInt(String(c.year ?? ""), 10);
  return Number.isFinite(y) ? y : 0;
}

const SOURCES_COLLAPSED = 10;

export function CountrySources({ iso }: { iso: string }) {
  const t = useT();
  // Per-country shard (~30x smaller than the full ~990KB citations.json), with
  // a full-file fallback baked into the hook. Cached via React Query
  // (Infinity stale/gc) so it parses once per session. The shard is already
  // pre-filtered to this country's records by scripts/split-citations.ts.
  const { data: citations, isPending, isError } = useCountryCitations(iso);
  const [openSource, setOpenSource] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  // Collapse everything again when the user moves to another country.
  useEffect(() => {
    setOpenSource(null);
    setShowAll(false);
  }, [iso]);

  const { groups, total, yearMin, yearMax, updatedAt } = useMemo(() => {
    const list = citations ?? [];
    const byName = new Map<string, SourceGroup>();
    let yMin: number | undefined;
    let yMax: number | undefined;
    let updated: string | undefined;
    for (const c of list) {
      const name = c.source ?? "—";
      let g = byName.get(name);
      if (!g) {
        g = { name, count: 0, items: [] };
        byName.set(name, g);
      }
      g.count += 1;
      g.items.push(c);
      const y = citationYear(c);
      if (y > 0) {
        if (g.yearMin == null || y < g.yearMin) g.yearMin = y;
        if (g.yearMax == null || y > g.yearMax) g.yearMax = y;
        if (yMin == null || y < yMin) yMin = y;
        if (yMax == null || y > yMax) yMax = y;
      }
      if (c.retrieved_at && (!updated || c.retrieved_at > updated)) updated = c.retrieved_at;
    }
    const sorted = [...byName.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );
    for (const g of sorted) {
      g.items.sort(
        (a, b) => citationYear(b) - citationYear(a) || (a.title ?? a.id).localeCompare(b.title ?? b.id),
      );
    }
    return { groups: sorted, total: list.length, yearMin: yMin, yearMax: yMax, updatedAt: updated };
  }, [citations]);

  const breakdown = useMemo(() => compositeBreakdown(iso), [iso]);

  // Match prior behaviour: a failed fetch resolved `loaded` and rendered the
  // (empty-items) panel rather than an error state.
  if (isPending && !isError) return <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.loading")}</div>;

  const visible = showAll ? groups : groups.slice(0, SOURCES_COLLAPSED);
  const maxCount = groups[0]?.count ?? 1;

  return (
    <div className="space-y-3">
      {/* Provenance stat strip — every value computed from the citation shard */}
      <div className="border border-[var(--hairline)] px-3 py-3 grid grid-cols-2 sm:grid-cols-4 gap-x-2 gap-y-3 text-[11px]">
        <div>
          <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.sources_citations")}</div>
          <div className="text-[var(--ink)] mt-0.5 font-mono tabular-nums">{total}</div>
        </div>
        <div>
          <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.sources_distinct")}</div>
          <div className="text-[var(--ink)] mt-0.5 font-mono tabular-nums">{groups.length}</div>
        </div>
        <div>
          <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.sources_coverage")}</div>
          <div className="text-[var(--ink)] mt-0.5 font-mono tabular-nums">
            {yearMin != null && yearMax != null ? (yearMin === yearMax ? yearMin : `${yearMin}–${yearMax}`) : "—"}
          </div>
        </div>
        <div>
          <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.sources_updated")}</div>
          <div className="text-[var(--ink)] mt-0.5 font-mono tabular-nums">
            {updatedAt ? updatedAt.slice(0, 7) : "—"}
          </div>
        </div>
      </div>

      {groups.length > 0 ? (
        <>
          {/* Ranked source groups — count bar + expandable citation list */}
          <ul className="divide-y divide-[var(--hairline)] border-y border-[var(--hairline)]">
            {visible.map((g, i) => {
              const open = openSource === g.name;
              return (
                <li key={g.name}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenSource(open ? null : g.name)}
                    className="w-full grid grid-cols-[20px_1fr_auto_auto] gap-3 px-2 py-2 items-baseline text-left hover:bg-[var(--paper-2)] transition-colors"
                  >
                    <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
                      {(i + 1).toString().padStart(2, "0")}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[12.5px] text-[var(--ink)] truncate leading-tight">{g.name}</div>
                      <div className="mt-1.5 h-[3px] bg-[var(--paper-2)]">
                        <div
                          className="h-full bg-[var(--accent)]"
                          style={{ width: `${Math.max(2, (g.count / maxCount) * 100)}%`, opacity: open ? 1 : 0.65 }}
                        />
                      </div>
                    </div>
                    <span className="hidden sm:block w-[74px] text-right font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
                      {g.yearMin != null && g.yearMax != null
                        ? g.yearMin === g.yearMax
                          ? g.yearMax
                          : `${g.yearMin}–${g.yearMax}`
                        : "—"}
                    </span>
                    <span className="w-[44px] text-right font-mono text-[11px] text-[var(--ink)] tabular-nums">
                      {g.count}
                      <span className="text-[var(--ink-3)] ml-2">{open ? "−" : "+"}</span>
                    </span>
                  </button>
                  {open && (
                    <ul className="px-2 pb-2 pl-[44px] divide-y divide-[var(--hairline)]">
                      {g.items.map((c) => (
                        <li key={c.id} className="grid grid-cols-[40px_1fr] gap-2 py-1.5 items-baseline">
                          <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                            {citationYear(c) || "—"}
                          </span>
                          {c.url ? (
                            <a
                              href={c.url}
                              target="_blank"
                              rel="noreferrer"
                              title={c.id}
                              className="text-[12px] text-[var(--ink-2)] leading-snug hover:text-[var(--cite)] hover:underline"
                            >
                              {c.title ?? c.id} <span className="text-[var(--cite)]">↗</span>
                            </a>
                          ) : (
                            <span title={c.id} className="text-[12px] text-[var(--ink-2)] leading-snug">
                              {c.title ?? c.id}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          {groups.length > SOURCES_COLLAPSED && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="kicker text-[var(--accent)] hover:underline"
            >
              {showAll
                ? t("components-CountryOverviewSection.sources_show_less")
                : t("components-CountryOverviewSection.sources_show_all", { count: groups.length })}
            </button>
          )}
        </>
      ) : (
        <div className="kicker text-[var(--ink-3)] py-3">
          {t("components-CountryOverviewSection.citations_loaded", { count: breakdown.length })}
        </div>
      )}
    </div>
  );
}
