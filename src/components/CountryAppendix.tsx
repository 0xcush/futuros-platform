import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { paramBySlug } from "@/data/parameters";
import { countryByIso } from "@/data/geographies";
import { useLang, useT } from "@/i18n/I18nProvider";
import { paramShort, pickLocalized } from "@/lib/localize-geo";

/**
 * Cross-cutting appendix sections for the country overview — data that is
 * iso3-tagged but not owned by a single pillar:
 *   · CountryCasos          — historical case studies for this country
 *   · CountryFinanciamiento — financing instruments this country can access
 *   · CountryForesight      — open forecasts, contradictions, resolved calls
 *
 * All raw-fetch (mirrors CountryPilots/CountryPersonas), lazy per section, and
 * link out to the standalone /casos, /instrumentos, /foresight routes.
 */

function useJson<T>(path: string): { data: T | null; loaded: boolean } {
  const [data, setData] = useState<T | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch(path)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled) {
          setData(d as T);
          setLoaded(true);
        }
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

function PillarChips({ slugs }: { slugs?: string[] }) {
  const { lang } = useLang();
  if (!slugs?.length) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1.5">
      {slugs.slice(0, 3).map((s) => {
        const p = paramBySlug(s);
        if (!p) return null;
        return (
          <span key={s} className="kicker text-[var(--ink-3)]">
            {p.icon} {paramShort(s, lang)}
          </span>
        );
      })}
    </div>
  );
}

function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <div className="border border-[var(--hairline)] px-3 py-4">
      <div className="kicker text-[var(--ink-3)]">{children}</div>
    </div>
  );
}

/* ── Casos ───────────────────────────────────────────────────────────────── */

// `_index.json` carries the ES base field plus `_en` / `_pt` siblings for the
// case name, one-liner and every outcome-metric label (built by
// scripts/build-cases-index.ts). Always read them through pickLocalized so a
// missing translation falls back to Spanish instead of rendering empty.
interface CaseMetric {
  label: string;
  label_en?: string;
  label_pt?: string;
  value: string;
  good_direction?: string;
}
interface CaseRow {
  slug: string;
  name: string;
  name_en?: string;
  name_pt?: string;
  geography: { iso3: string; label: string };
  year_start?: number;
  year_end?: number;
  outcome: "positivo" | "mixto" | "negativo";
  parameters?: string[];
  one_liner?: string;
  one_liner_en?: string;
  one_liner_pt?: string;
  outcome_metrics?: CaseMetric[];
}
interface CasesIndex {
  cases: CaseRow[];
}

const OUTCOME_TONE: Record<string, string> = {
  positivo: "var(--color-good)",
  mixto: "var(--warn)",
  negativo: "var(--bad)",
};
/** Outcome enum → i18n key. */
const OUTCOME_KEY: Record<string, string> = {
  positivo: "components-CountryAppendix.outcome_positivo",
  mixto: "components-CountryAppendix.outcome_mixto",
  negativo: "components-CountryAppendix.outcome_negativo",
};

export function CountryCasos({ iso }: { iso: string }) {
  const t = useT();
  const { lang } = useLang();
  const { data, loaded } = useJson<CasesIndex>("/data/cases/_index.json");
  const cases = useMemo(
    () => (data?.cases ?? []).filter((c) => c.geography?.iso3 === iso).slice(0, 6),
    [data, iso],
  );

  if (!loaded)
    return <div className="kicker text-[var(--ink-3)]">{t("components-CountryAppendix.loading")}</div>;
  if (cases.length === 0)
    return <EmptyNote>{t("components-CountryAppendix.casos_empty")}</EmptyNote>;

  return (
    <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {cases.map((c) => {
        const tone = OUTCOME_TONE[c.outcome] ?? "var(--ink-2)";
        const outcomeKey = OUTCOME_KEY[c.outcome];
        const years = c.year_start ? `${c.year_start}${c.year_end ? `–${c.year_end}` : ""}` : "";
        return (
          <li key={c.slug}>
            <Link
              to="/casos/$slug"
              params={{ slug: c.slug }}
              className="block border border-[var(--hairline)] p-3 bg-[var(--paper)] hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors h-full"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="kicker text-[var(--ink-3)]">{years}</span>
                <span
                  className="font-mono text-[9px] uppercase tracking-[0.14em] border px-1.5 py-0.5 leading-none"
                  style={{ color: tone, borderColor: tone }}
                >
                  {outcomeKey ? t(outcomeKey) : c.outcome}
                </span>
              </div>
              <div className="text-[13px] text-[var(--ink)] mt-1 leading-tight">
                {pickLocalized(c, "name", lang)}
              </div>
              {c.one_liner && (
                <div className="text-[12px] text-[var(--ink-2)] mt-1.5 line-clamp-2">
                  {pickLocalized(c, "one_liner", lang)}
                </div>
              )}
              {c.outcome_metrics?.[0] && (
                <div className="text-[10px] font-mono tabular-nums text-[var(--ink-3)] mt-2">
                  {pickLocalized(c.outcome_metrics[0], "label", lang)}: {c.outcome_metrics[0].value}
                </div>
              )}
              <PillarChips slugs={c.parameters} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/* ── Financiamiento ──────────────────────────────────────────────────────── */

interface FinancingRow {
  slug: string;
  name_es: string;
  name_en?: string;
  name_pt?: string;
  issuer?: string;
  type?: string;
  reimbursable?: boolean | "mixed";
  ticket_range_label?: string;
  sectors?: string[];
  countries_eligible?: string;
  application_url?: string;
}

/** Instrument-type enum → the label keys the pilot capital stack already ships. */
const FIN_TYPE_KEY: Record<string, string> = {
  grant: "components-pilot-CapitalStack.type_grant",
  "concessional-loan": "components-pilot-CapitalStack.type_concessional_loan",
  blended: "components-pilot-CapitalStack.type_blended",
  guarantee: "components-pilot-CapitalStack.type_guarantee",
  equity: "components-pilot-CapitalStack.type_equity",
  "commercial-loan": "components-pilot-CapitalStack.type_commercial_loan",
};

/** Financing is region-scoped (no ISO3 key). Surface instruments this country
 *  can plausibly access: broad LAC-wide eligibility, ranked so those matching
 *  the given priority pillars sort first. */
export function CountryFinanciamiento({ iso, priorityPillars }: { iso: string; priorityPillars?: string[] }) {
  const { lang } = useLang();
  const t = useT();
  const { data, loaded } = useJson<FinancingRow[]>("/data/financing-instruments/_index.json");

  const rows = useMemo(() => {
    const all = data ?? [];
    const cname = (countryByIso(iso)?.name ?? "").toLowerCase();
    // Instrument explicitly names this country (e.g. "Brasil", "Perú").
    const isNational = (i: FinancingRow) =>
      !!cname && (i.countries_eligible ?? "").toLowerCase().includes(cname);
    // Accessible = names this country, or is region/global-wide.
    const isEligible = (i: FinancingRow) => {
      const ce = (i.countries_eligible ?? "").toLowerCase();
      return (
        isNational(i) ||
        ce.includes("lac") ||
        ce.includes("latam") ||
        ce.includes("all") ||
        ce.includes("región") ||
        ce.includes("region") ||
        ce.includes("global")
      );
    };
    const pool = all.filter(isEligible);
    const finalPool = pool.length ? pool : all;
    const prio = new Set(priorityPillars ?? []);
    // Rank: the country's own instruments first, then those matching its
    // weakest pillars, then the rest of the eligible pool.
    const rank = (i: FinancingRow) =>
      (isNational(i) ? 2 : 0) + ((i.sectors ?? []).some((s) => prio.has(s)) ? 1 : 0);
    return [...finalPool].sort((a, b) => rank(b) - rank(a)).slice(0, 6);
  }, [data, iso, priorityPillars]);

  if (!loaded)
    return <div className="kicker text-[var(--ink-3)]">{t("components-CountryAppendix.loading")}</div>;
  if (rows.length === 0)
    return <EmptyNote>{t("components-CountryAppendix.financing_empty")}</EmptyNote>;

  return (
    <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
      {rows.map((i) => {
        const typeKey = i.type ? FIN_TYPE_KEY[i.type] : undefined;
        return (
          <li
            key={i.slug}
            className="border border-[var(--hairline)] p-3 bg-[var(--paper)] hover:border-[var(--accent)] transition-colors"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="kicker text-[var(--accent)] truncate">{i.issuer ?? "—"}</span>
              {i.type && (
                <span className="kicker text-[var(--ink-3)] whitespace-nowrap">
                  {typeKey ? t(typeKey) : i.type}
                </span>
              )}
            </div>
            <div className="text-[13px] text-[var(--ink)] mt-1 leading-tight">
              {(lang === "en" && i.name_en) || (lang === "pt" && i.name_pt) || i.name_es}
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-1.5">
              {i.ticket_range_label && (
                <span className="text-[10px] font-mono tabular-nums text-[var(--ink-3)]">{i.ticket_range_label}</span>
              )}
              {i.countries_eligible && (
                <span className="kicker text-[var(--ink-3)] truncate">{i.countries_eligible}</span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ── Foresight ───────────────────────────────────────────────────────────── */

interface ForecastRow {
  id: string;
  parameter?: string;
  geography_iso?: string;
  prediction_es?: string;
  prediction_en?: string;
  direction?: string;
  horizon_days?: number;
  confidence?: number;
  resolves_at?: string;
}
interface ForecastsFile {
  forecasts: ForecastRow[];
}

interface ContradictionRow {
  id: string;
  parameter?: string;
  geography_iso?: string;
  claim_a?: { text: string; source?: string };
  claim_b?: { text: string; source?: string };
  delta?: string;
  why_it_matters_es?: string;
  why_it_matters_en?: string;
  resolution_status?: string;
}
interface ContradictionsFile {
  entries: ContradictionRow[];
}

interface SeedRow {
  id: string;
  prediction_es?: string;
  prediction_en?: string;
  prediction_pt?: string;
  confidence?: number;
  state?: string;
  geography?: string;
  resolves_on?: string;
}
interface SeedFile {
  predictions: SeedRow[];
}

const SEED_STATE_TONE: Record<string, string> = {
  "resolved-correct": "var(--color-good)",
  "resolved-wrong": "var(--bad)",
  open: "var(--ink-3)",
};

/** Seed state enum → the scoreboard's existing state labels. */
const SEED_STATE_KEY: Record<string, string> = {
  "resolved-correct": "foresight.state.correct",
  "resolved-wrong": "foresight.state.wrong",
  open: "foresight.state.open",
};

export function CountryForesight({ iso }: { iso: string }) {
  const { lang } = useLang();
  const t = useT();
  const en = lang === "en";
  const fc = useJson<ForecastsFile>("/data/pulse/forecasts.json");
  const contra = useJson<ContradictionsFile>("/data/pulse/contradictions.json");
  const seed = useJson<SeedFile>("/data/pulse/predictions-seed.json");

  const forecasts = useMemo(
    () => (fc.data?.forecasts ?? []).filter((f) => f.geography_iso === iso).slice(0, 4),
    [fc.data, iso],
  );
  const contradictions = useMemo(
    () => (contra.data?.entries ?? []).filter((c) => c.geography_iso === iso).slice(0, 3),
    [contra.data, iso],
  );
  const track = useMemo(
    () => (seed.data?.predictions ?? []).filter((p) => p.geography === iso).slice(0, 4),
    [seed.data, iso],
  );

  const loaded = fc.loaded && contra.loaded && seed.loaded;
  if (!loaded)
    return <div className="kicker text-[var(--ink-3)]">{t("components-CountryAppendix.loading")}</div>;

  const nothing = forecasts.length === 0 && contradictions.length === 0 && track.length === 0;
  if (nothing) return <EmptyNote>{t("components-CountryAppendix.foresight_empty")}</EmptyNote>;

  return (
    <div className="space-y-4">
      {forecasts.length > 0 && (
        <div>
          <div className="kicker text-[var(--ink-3)] mb-2">
            {t("components-CountryAppendix.forecasts_open")}
          </div>
          <ul className="space-y-2">
            {forecasts.map((f) => (
              <li key={f.id} className="border border-[var(--hairline)] bg-[var(--paper)] p-2.5">
                <div className="text-[12px] text-[var(--ink)] leading-snug">
                  {en && f.prediction_en ? f.prediction_en : f.prediction_es}
                </div>
                <div className="flex items-baseline gap-3 mt-1 text-[10px] font-mono tabular-nums text-[var(--ink-3)]">
                  {f.confidence != null && (
                    <span>
                      {t("components-CountryAppendix.forecast_confidence", {
                        pct: Math.round(f.confidence * 100),
                      })}
                    </span>
                  )}
                  {f.resolves_at && (
                    <span>
                      ·{" "}
                      {t("components-CountryAppendix.forecast_resolves", {
                        date: f.resolves_at.slice(0, 10),
                      })}
                    </span>
                  )}
                  {f.parameter && paramBySlug(f.parameter) && (
                    <span>· {paramShort(f.parameter, lang)}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {contradictions.length > 0 && (
        <div>
          <div className="kicker text-[var(--ink-3)] mb-2">
            {t("components-CountryAppendix.contradictions_title")}
          </div>
          <ul className="space-y-2">
            {contradictions.map((c) => (
              <li key={c.id} className="border border-[var(--hairline)] bg-[var(--paper)] p-2.5">
                {(c.why_it_matters_es || c.why_it_matters_en) && (
                  <div className="text-[12px] text-[var(--ink)] leading-snug">
                    {en && c.why_it_matters_en ? c.why_it_matters_en : c.why_it_matters_es}
                  </div>
                )}
                <div className="mt-1.5 space-y-1 text-[11px] text-[var(--ink-2)]">
                  {c.claim_a && (
                    <div className="flex gap-1.5">
                      <span className="text-[var(--ink-3)]">A</span>
                      <span className="min-w-0">
                        {c.claim_a.text}
                        {c.claim_a.source ? <span className="text-[var(--ink-3)]"> · {c.claim_a.source}</span> : null}
                      </span>
                    </div>
                  )}
                  {c.claim_b && (
                    <div className="flex gap-1.5">
                      <span className="text-[var(--ink-3)]">B</span>
                      <span className="min-w-0">
                        {c.claim_b.text}
                        {c.claim_b.source ? <span className="text-[var(--ink-3)]"> · {c.claim_b.source}</span> : null}
                      </span>
                    </div>
                  )}
                </div>
                {c.delta && (
                  <div className="text-[10px] font-mono tabular-nums text-[var(--bad)] mt-1.5">Δ {c.delta}</div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {track.length > 0 && (
        <div>
          <div className="kicker text-[var(--ink-3)] mb-2">
            {t("components-CountryAppendix.track_record_title")}
          </div>
          <ul className="space-y-1.5">
            {track.map((p) => {
              const tone = SEED_STATE_TONE[p.state ?? "open"] ?? "var(--ink-3)";
              const stateKey = p.state ? SEED_STATE_KEY[p.state] : undefined;
              return (
                <li key={p.id} className="flex items-baseline gap-2 text-[12px]">
                  <span className="shrink-0 mt-[3px] h-1.5 w-1.5 rounded-full" style={{ background: tone }} />
                  <span className="text-[var(--ink-2)] leading-snug min-w-0">
                    {(lang === "pt" && p.prediction_pt) ||
                      (en && p.prediction_en) ||
                      p.prediction_es}
                    {p.state && (
                      <span className="kicker ml-1" style={{ color: tone }}>
                        · {stateKey ? t(stateKey) : p.state}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
