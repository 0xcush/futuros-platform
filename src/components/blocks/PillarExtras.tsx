import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useT, type Lang } from "@/i18n/I18nProvider";
import { pickSuffixed } from "@/lib/localize-geo";
import { CountryClimateStrip } from "@/components/CountryClimateStrip";

/**
 * PillarExtras — pillar-specific data folded into a pillar card, beyond the
 * generic indicators/signals/news every pillar has.
 *
 *  · innovacion-soberania-tecnologica → compute sovereignty (ISC) + frontier
 *    (installed compute, semiconductor imports, cloud regions, subsea cable).
 *  · gobernanza-democratica → transparency sub-scores, next/last election,
 *    AI-governance regulatory posture, constitutional processes.
 *  · medio-ambiente-clima → observed capital-point climate (NASA POWER). It
 *    used to hang under the headline strip in the resumen, where a daily
 *    weather reading sat beside decade-scale development indicators and read
 *    as noise; it belongs with the climate pillar's own data.
 *
 * Everything is fetched lazily — this only mounts once a card is expanded — and
 * links out to the corresponding standalone observatory route for depth. Other
 * pillars render nothing.
 */
export function PillarExtras({ iso, slug, lang }: { iso: string; slug: string; lang: Lang }) {
  if (slug === "innovacion-soberania-tecnologica") return <InnovacionExtras iso={iso} lang={lang} />;
  if (slug === "gobernanza-democratica") return <GobernanzaExtras iso={iso} lang={lang} />;
  if (slug === "medio-ambiente-clima") return <ClimaExtras iso={iso} />;
  return null;
}

/* ── shared bits ─────────────────────────────────────────────────────────── */

function useJson<T>(path: string): { data: T | null; loaded: boolean } {
  const [data, setData] = useState<T | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch(path)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        setData(d as T);
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [path]);
  return { data, loaded };
}

function trendGlyph(t?: string): string {
  if (t === "improving" || t === "rising" || t === "up") return "▲";
  if (t === "declining" || t === "falling" || t === "down") return "▼";
  return "▬";
}

function ExtrasGroup({ label, href, children }: { label: string; href?: string; children: ReactNode }) {
  const t = useT();
  return (
    <div className="border-t border-[var(--hairline)] pt-3">
      <div className="flex items-baseline justify-between mb-2">
        <div className="kicker text-[var(--ink-3)]">{label}</div>
        {href && (
          <Link to={href as never} className="kicker text-[var(--accent)] hover:underline">
            {t("components-blocks-PillarExtras.ver_observatorio")}
          </Link>
        )}
      </div>
      {children}
    </div>
  );
}

/* ── Innovación / Soberanía tecnológica ──────────────────────────────────── */

// The ISC bake carries label_en/label_pt beside every label_es (25/25 on
// binding_constraint). Declaring only `_es` is what hid them from the compiler.
interface ISCComponent {
  key: string;
  label_es: string;
  label_en?: string;
  label_pt?: string;
  weight: number;
  score: number | null;
}
interface ISCRecord {
  geography_iso: string;
  country_name: string;
  isc: number;
  rank: number;
  components: ISCComponent[];
  binding_constraint: { key: string; label_es: string; label_en?: string; label_pt?: string; score: number } | null;
}
interface ISCIndex {
  n_countries?: number;
  records: ISCRecord[];
}

interface FrontierIndicator {
  id: string;
  label_es: string;
  label_en?: string;
  label_pt?: string;
  unit: string;
  /** null ⇔ status "no-source". A zero the source itself reports is `0`. */
  value: number | null;
  value_display?: string | null;
  value_display_en?: string | null;
  status?: "sourced" | "sourced-zero" | "no-source";
  as_of?: string | null;
  provenance?: string | null;
  trend_12mo?: string;
  source_url?: string | null;
}
interface CountryFrontier {
  iso3: string;
  indicators: FrontierIndicator[];
}

/**
 * The four frontier headlines for this pillar, in render order.
 *
 * They used to be `compute_pflops`, `semi_imports_musd`, `cloud_regions` and
 * `cable_tbps` — a set in which only the chip-trade concept survived contact
 * with a real source (state/FRONTIER_SOURCES_2026-08.md §4). Installed PFLOPs
 * per country is published by nobody, TeleGeography's free tier has no capacity
 * field at all, and the three probed cloud-region sources are cite-only. Each id
 * below names an indicator that `bake-frontier-indicators.ts` reads out of
 * parameter-cache together with its citation.
 */
const FRONTIER_HEADLINE_IDS = [
  "epoch_ai_compute_clusters", // catalogued clusters; a zero here is Epoch's own zero
  "baci_ic_imports_musd", // CEPII BACI, the bakeable chip-trade table
  "github_developers", // the closest openly licensed talent measure that exists
  "irena_re_capacity_mw", // installed renewable capacity, natively in MW
];

function InnovacionExtras({ iso, lang }: { iso: string; lang: Lang }) {
  const t = useT();
  const isc = useJson<ISCIndex>("/data/compute-sovereignty/_index.json");
  const frontier = useJson<CountryFrontier>(`/data/frontier-indicators/${iso}.json`);

  const record = isc.data?.records?.find((r) => r.geography_iso === iso) ?? null;
  // Render in the declared order, not in file order.
  const headlines = FRONTIER_HEADLINE_IDS.map((id) =>
    frontier.data?.indicators?.find((i) => i.id === id),
  ).filter((i): i is FrontierIndicator => !!i);

  if (!record && headlines.length === 0) return null;

  return (
    <div className="space-y-3">
      {record && (
        <ExtrasGroup label={t("components-blocks-PillarExtras.soberania_computo_isc")} href="/soberania-computo">
          <div className="border border-[var(--hairline)] bg-[var(--paper)] p-3 flex items-baseline justify-between gap-3 flex-wrap">
            <div className="flex items-baseline gap-4">
              <div>
                <div className="kicker text-[var(--ink-3)]">{t("components-blocks-PillarExtras.indice")}</div>
                <div className="font-mono text-[18px] tabular-nums text-[var(--ink)] leading-none mt-0.5">
                  {record.isc}
                </div>
              </div>
              <div>
                <div className="kicker text-[var(--ink-3)]">{t("components-blocks-PillarExtras.rank_latam")}</div>
                <div className="font-mono text-[18px] tabular-nums text-[var(--ink)] leading-none mt-0.5">
                  #{record.rank}
                </div>
              </div>
            </div>
            {record.binding_constraint && (
              <div className="min-w-0">
                <div className="kicker text-[var(--ink-3)]">{t("components-blocks-PillarExtras.restriccion_vinculante")}</div>
                <div className="text-[12px] text-[var(--bad)] mt-0.5">
                  {pickSuffixed(record.binding_constraint, "label", lang)}{" "}
                  <span className="font-mono tabular-nums">({record.binding_constraint.score})</span>
                </div>
              </div>
            )}
          </div>
        </ExtrasGroup>
      )}

      {headlines.length > 0 && (
        <ExtrasGroup label={t("components-blocks-PillarExtras.frontera_tecnologica")} href="/frontera">
          <ul className="grid grid-cols-2 gap-2">
            {headlines.map((ind) => {
              // The two states a reader must never see collapsed into one:
              // a zero the source reports, and no source at all.
              const noSource = ind.status === "no-source" || ind.value === null;
              const sourcedZero = ind.status === "sourced-zero";
              const label = pickSuffixed(ind, "label", lang);
              const display = (lang === "en" ? ind.value_display_en : null) ?? ind.value_display;
              return (
                <li key={ind.id} className="border border-[var(--hairline)] bg-[var(--paper)] p-2">
                  <div className="text-[10px] text-[var(--ink-2)] leading-tight line-clamp-2 min-h-[2.2em]">
                    {label}
                  </div>
                  <div className="flex items-baseline justify-between gap-1 mt-1">
                    <span
                      className={`font-mono text-[13px] tabular-nums ${noSource ? "text-[var(--ink-3)]" : "text-[var(--ink)]"}`}
                    >
                      {noSource ? "—" : (display ?? String(ind.value))}
                    </span>
                    {!noSource && (
                      <span className="text-[11px] text-[var(--ink-3)]">{trendGlyph(ind.trend_12mo)}</span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1 mt-1">
                    <div className="flex items-center gap-1 min-w-0">
                      {ind.as_of && (
                        <span
                          className="kicker text-[var(--ink-3)] whitespace-nowrap"
                          title={t("components-blocks-PillarExtras.as_of_title")}
                        >
                          {ind.as_of}
                        </span>
                      )}
                      {noSource && (
                        <span
                          className="kicker text-[var(--ink-3)] border border-[var(--hairline)] px-1 leading-none py-0.5"
                          title={t("components-blocks-PillarExtras.sin_fuente_title")}
                        >
                          {t("components-blocks-PillarExtras.sin_fuente")}
                        </span>
                      )}
                      {sourcedZero && (
                        <span
                          className="kicker text-[var(--ink-3)] border border-[var(--hairline)] px-1 leading-none py-0.5"
                          title={t("components-blocks-PillarExtras.cero_fuente_title")}
                        >
                          {t("components-blocks-PillarExtras.cero_fuente")}
                        </span>
                      )}
                    </div>
                    {ind.source_url && (
                      <a
                        href={ind.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[10px] text-[var(--cite)] hover:underline"
                      >
                        {t("components-blocks-PillarExtras.fuente")}
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </ExtrasGroup>
      )}
    </div>
  );
}

/* ── Medio ambiente y clima ──────────────────────────────────────────────── */

/** Observed climate at the capital point (NASA POWER). The strip renders
 *  nothing when the HF store is empty/unpublished, so nothing but the group
 *  header would remain — hence the strip carries its own null guard and this
 *  wrapper only supplies the label + observatory link. */
function ClimaExtras({ iso }: { iso: string }) {
  const t = useT();
  return (
    <ExtrasGroup label={t("components-blocks-PillarExtras.clima_observado")} href="/accion-climatica">
      <CountryClimateStrip iso={iso} />
    </ExtrasGroup>
  );
}

/* ── Gobernanza democrática ──────────────────────────────────────────────── */

interface TransparencyScore {
  score: number;
  trend?: string;
  summary?: string;
}
interface TransparencyFile {
  iso3: string;
  scores: Record<string, TransparencyScore>;
  draft?: boolean;
}
const TRANSP_LABELS: Record<string, string> = {
  budget: "transp_budget",
  procurement: "transp_procurement",
  judiciary: "transp_judiciary",
  media: "transp_media",
  data: "transp_data",
};

interface ElectionEntry {
  id: string;
  level?: string;
  title: string;
  date: string;
  status?: string;
  body?: string;
  runoff_date?: string;
}
interface ElectionsFile {
  iso3: string;
  elections: ElectionEntry[];
}

interface AiGovBlock {
  status?: string;
  law_name?: string;
  name?: string;
  summary?: string;
  url?: string;
}
interface AiGovFile {
  iso3: string;
  data_protection?: AiGovBlock;
  national_ai_strategy?: AiGovBlock;
  ai_law?: AiGovBlock;
  sandbox?: AiGovBlock;
}

interface ConstProcess {
  id: string;
  title: string;
  kind?: string;
  status?: string;
  start_date?: string;
  summary?: string;
}
interface ConstitutionalFile {
  iso3: string;
  processes: ConstProcess[];
}

function statusColor(status?: string): string {
  if (status === "in-effect" || status === "ratified" || status === "in-force") return "var(--color-good)";
  if (status === "proposed" || status === "draft" || status === "in-progress") return "var(--warn)";
  return "var(--ink-3)";
}

function GobernanzaExtras({ iso, lang }: { iso: string; lang: Lang }) {
  void lang;
  const t = useT();
  const transp = useJson<TransparencyFile>(`/data/transparency/${iso}.json`);
  const elections = useJson<ElectionsFile>(`/data/elections/${iso}.json`);
  const aigov = useJson<AiGovFile>(`/data/ai-governance/${iso}.json`);
  const constitutional = useJson<ConstitutionalFile>(`/data/constitutional/${iso}.json`);

  const transpScores = transp.data?.scores ?? null;
  const transpDraft = transp.data?.draft === true;
  // Pick the soonest upcoming election, else the most recent past one.
  const election = pickElection(elections.data?.elections ?? []);
  const aiPosture = aigov.data
    ? ([
        ["proteccion_datos", t("components-blocks-PillarExtras.proteccion_datos"), aigov.data.data_protection],
        ["estrategia_ia", t("components-blocks-PillarExtras.estrategia_ia"), aigov.data.national_ai_strategy],
        ["ley_ia", t("components-blocks-PillarExtras.ley_ia"), aigov.data.ai_law],
      ] as const).filter(([, , b]) => b && b.status)
    : [];
  const constProc = constitutional.data?.processes ?? [];

  const nothing =
    !transpScores && !election && aiPosture.length === 0 && constProc.length === 0;
  if (nothing) return null;

  return (
    <div className="space-y-3">
      {transpScores && (
        <ExtrasGroup label={t("components-blocks-PillarExtras.transparencia")}>
          <div className="flex items-center gap-2 mb-2">
            {transpDraft && (
              <span
                className="kicker text-[var(--warn)] border border-[var(--warn)] px-1 leading-none py-0.5 whitespace-nowrap"
                title={t("components-blocks-PillarExtras.transp_borrador_title")}
              >
                {t("components-blocks-PillarExtras.transp_borrador")}
              </span>
            )}
            <span className="kicker text-[var(--ink-3)]">
              {t("components-blocks-PillarExtras.transp_vintage")}
            </span>
          </div>
          <ul className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {Object.entries(transpScores).map(([key, s]) => (
              <li key={key} className="border border-[var(--hairline)] bg-[var(--paper)] p-2 text-center">
                <div className="kicker text-[var(--ink-3)] truncate">
                  {TRANSP_LABELS[key] ? t(`components-blocks-PillarExtras.${TRANSP_LABELS[key]}`) : key}
                </div>
                <div className="font-mono text-[15px] tabular-nums text-[var(--ink)] leading-none mt-1">
                  {s.score}
                </div>
                <div className="text-[10px] text-[var(--ink-3)] mt-0.5">{trendGlyph(s.trend)}</div>
              </li>
            ))}
          </ul>
        </ExtrasGroup>
      )}

      {election && (
        <ExtrasGroup label={t("components-blocks-PillarExtras.elecciones")} href="/gobernanza/elecciones">
          <div className="border border-[var(--hairline)] bg-[var(--paper)] p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[13px] text-[var(--ink)] leading-tight">{election.title}</span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--ink-2)] whitespace-nowrap">
                {election.date}
              </span>
            </div>
            <div className="kicker text-[var(--ink-3)] mt-1">
              {election.body ?? election.level ?? "—"}
              {election.status ? ` · ${election.status}` : ""}
            </div>
          </div>
        </ExtrasGroup>
      )}

      {aiPosture.length > 0 && (
        <ExtrasGroup label={t("components-blocks-PillarExtras.gobernanza_ia_datos")} href="/gobernanza/ia">
          <ul className="space-y-1.5">
            {aiPosture.map(([key, label, b]) => (
              <li key={key} className="flex items-baseline justify-between gap-2 text-[12px]">
                <span className="text-[var(--ink-2)]">
                  {label}
                  {b?.law_name || b?.name ? (
                    <span className="text-[var(--ink-3)]"> · {b.law_name ?? b.name}</span>
                  ) : null}
                </span>
                <span
                  className="font-mono text-[9px] uppercase tracking-[0.14em] border px-1.5 py-0.5 leading-none whitespace-nowrap"
                  style={{ color: statusColor(b?.status), borderColor: statusColor(b?.status) }}
                >
                  {b?.status ?? "—"}
                </span>
              </li>
            ))}
          </ul>
        </ExtrasGroup>
      )}

      {constProc.length > 0 && (
        <ExtrasGroup label={t("components-blocks-PillarExtras.procesos_constitucionales")} href="/gobernanza/constitucional">
          <ul className="space-y-1.5">
            {constProc.slice(0, 3).map((p) => (
              <li key={p.id} className="flex items-baseline justify-between gap-2 text-[12px]">
                <span className="text-[var(--ink-2)] leading-tight min-w-0">
                  {p.title}
                  {p.start_date ? (
                    <span className="text-[var(--ink-3)]"> · {p.start_date.slice(0, 4)}</span>
                  ) : null}
                </span>
                <span
                  className="font-mono text-[9px] uppercase tracking-[0.14em] border px-1.5 py-0.5 leading-none whitespace-nowrap"
                  style={{ color: statusColor(p.status), borderColor: statusColor(p.status) }}
                >
                  {p.status ?? "—"}
                </span>
              </li>
            ))}
          </ul>
        </ExtrasGroup>
      )}
    </div>
  );
}

/** Soonest upcoming election (date ≥ today by string compare on ISO dates) or,
 *  failing that, the most recent past one. Dates are ISO `YYYY-MM-DD`. Status is
 *  unreliable (past votes often stay tagged "scheduled"), so we compare dates. */
function pickElection(list: ElectionEntry[]): ElectionEntry | null {
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = sorted.find((e) => e.date >= today);
  return upcoming ?? sorted[sorted.length - 1];
}
