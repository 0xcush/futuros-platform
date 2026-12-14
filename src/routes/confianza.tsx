import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import { STALE_AFTER_YEARS } from "@/lib/vintage";
import { TrustLedgerDiligence } from "@/components/trust/TrustLedgerDiligence";
import {
  parseContributionsSummary,
  trustLedgerView,
  type ContributionsSummary,
} from "@/lib/trust-ledger-state";

/**
 * /confianza — the public, falsifiable trust report (improvement #1).
 *
 * Where /linaje answers "where did THIS number come from?" one metric at a time,
 * /confianza is the platform-wide accountability surface: a single page that
 * states, up front and citably, how trustworthy the whole corpus is — provenance
 * coverage, freshness, anomaly load, the regional trust grid, the open coverage
 * gaps, the overdue sources, and the public correction log. This is the defensive
 * moat made legible: a BI platform that publishes its own data health (the
 * Snowflake-Horizon / governed-trust analog) and never hides a stale cell.
 *
 * Pure presentation of metadata already baked into the corpus — data-health.json
 * (computed by the self-monitoring layer) + falsifications.json (the audited
 * correction log) + citations.json. No new data, nothing synthetic.
 */

interface OverdueSource { source: string; newest_year: number; indicators: number }
interface CoverageGap { indicator: string; label: string; missing_countries: number; countries: string[] }
interface HealthSummary {
  cells: number; indicators: number; provenance_pct: number; avg_trust: number;
  fresh_cells: number; aging_cells: number; stale_cells: number; anomalies: number;
  overdue_sources: number; overdue_source_list: OverdueSource[];
  avg_coverage_pct: number; complete_cells: number; coverage_gaps: CoverageGap[];
  // Per-FIGURE vintage census. The three *_cells counters above
  // grade a cell by the MEDIAN age of its indicators, which reported 2 stale
  // cells out of 260 while a quarter of the individual figures were older than
  // the platform's own rule. Optional so the page still renders against a
  // data-health.json baked before this field existed.
  vintage_rule_years?: number;
  figures_dated?: number;
  figures_undated?: number;
  figures_breaking_vintage_rule?: number;
  figures_within_vintage_rule?: number;
  vintage_rule_violation_pct?: number;
}
interface HealthCell {
  parameter: string; country: string; trust_score: number; provenance_pct: number;
  indicators: number; median_vintage_age_years: number; freshness: string; confidence: string;
}
interface DataHealth { generated_at: string; current_year: number; summary: HealthSummary; cells: Record<string, HealthCell> }
interface Falsification { id?: string; citation_id?: string; claim?: string; prior_value?: any; corrected_value?: any; date?: string; diff?: string; reason?: string }

/** refresh-meta.json — the freshness ledger. `sources` is namespaced by layer
 *  (`series:` / `doc:` / `signal:` / `social:`); `indicators` carries the World
 *  Bank codes with a live-checked freshness_status. */
interface LedgerSource { kind?: string; last_refreshed?: string; overdue?: boolean }
interface LedgerIndicator { freshness_status?: string }
interface RefreshMeta {
  generated_at?: string;
  source_ledger_baked_at?: string;
  source_ledger_series?: number;
  wb_freshness_checked_at?: string;
  sources?: Record<string, LedgerSource>;
  indicators?: Record<string, LedgerIndicator>;
}

const LAYERS = [
  { prefix: "series:", labelKey: "routes-confianza.ld_series" },
  { prefix: "doc:", labelKey: "routes-confianza.ld_documents" },
  { prefix: "signal:", labelKey: "routes-confianza.ld_signals" },
  { prefix: "social:", labelKey: "routes-confianza.ld_social" },
] as const;

/** Days since an ISO stamp; null when absent or unparseable. */
function daysSince(iso?: string): number | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  return Math.floor((Date.now() - ts) / 86_400_000);
}

/** Continuous green→amber→red tint by trust score (66 floor → 100), translucent so it reads on either theme. */
function trustTint(score: number): string {
  const t = Math.max(0, Math.min(1, (score - 66) / (100 - 66)));
  const hue = Math.round(t * 138); // 0 = red, 138 ≈ green
  return `hsla(${hue}, 68%, 46%, ${0.16 + t * 0.16})`;
}

function Kpi({ value, label, accent }: { value: string; label: string; accent?: boolean }) {
  return (
    <div className="min-w-[110px]">
      <div className={`text-2xl font-bold tabular-nums ${accent ? "text-[var(--color-accent)]" : ""}`}>{value}</div>
      <div className="kicker text-[10px] opacity-55 mt-0.5 leading-tight">{label}</div>
    </div>
  );
}

export function ConfianzaPage() {
  const { lang } = useLang();
  const t = useT();
  const [health, setHealth] = useState<DataHealth | null>(null);
  const [fals, setFals] = useState<Falsification[]>([]);
  const [citCount, setCitCount] = useState<number | null>(null);
  const [levers, setLevers] = useState<Array<{ id: string; env: string[]; opens: string; probe: string; set: boolean }> | null>(null);
  const [meta, setMeta] = useState<RefreshMeta | null>(null);
  // Data-trust registry disclosure: the baked artifact carries the counts, the
  // live endpoint (best-effort) says whether the shared ledger is configured.
  const [contrib, setContrib] = useState<ContributionsSummary | null>(null);
  const [contribLedgerOn, setContribLedgerOn] = useState(true);

  useEffect(() => {
    let live = true;
    fetch("/data/data-health.json").then((r) => r.json()).then((d) => { if (live) setHealth(d); }).catch(() => {});
    fetch("/data/refresh-meta.json").then((r) => (r.ok ? r.json() : null)).then((d) => { if (live) setMeta(d); }).catch(() => {});
    fetch("/data/falsifications.json").then((r) => r.json()).then((d) => {
      if (live) setFals(Array.isArray(d) ? d : Array.isArray(d?.entries) ? d.entries : []);
    }).catch(() => {});
    fetch("/data/citations.json").then((r) => r.json()).then((d) => { if (live) setCitCount(Array.isArray(d) ? d.length : null); }).catch(() => {});
    fetch("/api/env-levers").then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (live && d?.levers) setLevers(d.levers);
    }).catch(() => {});
    // The same artifact a diligence reviewer would curl; when it doesn't parse,
    // the panel simply doesn't render — we never invent a count:0 we can't back.
    fetch("/api/v1/contributions.json").then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (live) setContrib(parseContributionsSummary(d));
    }).catch(() => {});
    fetch("/api/contribute").then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (live && typeof d?.configured === "boolean") setContribLedgerOn(d.configured);
    }).catch(() => {});
    return () => { live = false; };
  }, []);

  // Build the param × country trust matrix from the cells map (keys are `<param-slug>__<ISO3>`).
  const grid = useMemo(() => {
    if (!health) return null;
    const params: string[] = [];
    const countries: string[] = [];
    const byKey = new Map<string, HealthCell>();
    for (const [key, cell] of Object.entries(health.cells)) {
      const [p, iso] = key.split("__");
      if (!p || !iso) continue;
      if (!params.includes(p)) params.push(p); // first-seen = canonical pillar order
      if (!countries.includes(iso)) countries.push(iso);
      byKey.set(`${p}__${iso}`, cell);
    }
    countries.sort();
    return { params, countries, byKey };
  }, [health]);

  // Freshness ledger rollup: newest real pull per corpus layer, plus the World
  // Bank indicator freshness split. Both come straight from refresh-meta.json,
  // so a layer that has not moved in weeks says so instead of being invisible.
  const ledger = useMemo(() => {
    if (!meta) return null;
    const sources = meta.sources ?? {};
    const layers = LAYERS.map(({ prefix, labelKey }) => {
      const rows = Object.entries(sources).filter(([k]) => k.startsWith(prefix) && !k.endsWith(":_summary"));
      let newest = "";
      let oldest = "";
      let overdue = 0;
      for (const [, v] of rows) {
        const r = v.last_refreshed ?? "";
        if (r > newest) newest = r;
        // The newest pull alone flatters the layer: one source refreshed today
        // would read as if all 134 were. Carry the laggard too.
        if (r && (!oldest || r < oldest)) oldest = r;
        if (v.overdue) overdue++;
      }
      return { labelKey, count: rows.length, newest, oldest, overdue };
    }).filter((l) => l.count > 0);
    const wb = { current: 0, limit: 0, behind: 0 };
    const inds = Object.values(meta.indicators ?? {});
    for (const v of inds) {
      if (v.freshness_status === "current") wb.current++;
      else if (v.freshness_status === "source_not_updated") wb.limit++;
      else if (v.freshness_status === "behind") wb.behind++;
    }
    return { layers, wb, wbTotal: inds.length };
  }, [meta]);

  if (!health || !grid) return <PageShell crumb={t("routes-confianza.crumb")} title={t("routes-confianza.title")} width="wide"><p className="kicker opacity-70">…</p></PageShell>;
  const s = health.summary;

  return (
    <PageShell crumb={t("routes-confianza.crumb")} title={t("routes-confianza.title")} width="wide">
      <p className="text-base opacity-80 max-w-[860px] mb-6">{t("routes-confianza.intro")}</p>

      {/* headline trust strip */}
      <div className="flex flex-wrap gap-x-8 gap-y-4 mb-6 pb-6 border-b border-[var(--hairline)]">
        <Kpi value={String(s.cells)} label={t("routes-confianza.k_cells")} accent />
        <Kpi value={s.indicators.toLocaleString(lang)} label={t("routes-confianza.k_indicators")} accent />
        <Kpi value={`${s.provenance_pct}%`} label={t("routes-confianza.k_provenance")} accent />
        <Kpi value={String(s.avg_trust)} label={t("routes-confianza.k_trust")} accent />
        <Kpi value={s.anomalies.toLocaleString(lang)} label={t("routes-confianza.k_anomalies")} />
        <Kpi value={String(fals.length)} label={t("routes-confianza.k_corrections")} />
        <div className="self-end opacity-55 text-xs">{t("routes-confianza.refreshed")}: {String(health.generated_at).slice(0, 10)}{citCount != null ? ` · ${citCount.toLocaleString(lang)} ${t("routes-confianza.citations_label")}` : ""}</div>
      </div>

      {/* freshness */}
      <h2 className="text-lg font-semibold mb-1">{t("routes-confianza.freshTitle")}</h2>
      <p className="text-sm opacity-65 max-w-[820px] mb-3">{t("routes-confianza.freshNote")}</p>
      <div className="flex h-3 rounded-full overflow-hidden mb-2 max-w-[820px] border border-[var(--hairline)]">
        <div style={{ width: `${(s.fresh_cells / s.cells) * 100}%`, background: "hsla(138,68%,46%,0.6)" }} title={`${t("routes-confianza.fresh")}: ${s.fresh_cells}`} />
        <div style={{ width: `${(s.aging_cells / s.cells) * 100}%`, background: "hsla(48,80%,52%,0.6)" }} title={`${t("routes-confianza.aging")}: ${s.aging_cells}`} />
        <div style={{ width: `${(s.stale_cells / s.cells) * 100}%`, background: "hsla(4,72%,52%,0.65)" }} title={`${t("routes-confianza.stale")}: ${s.stale_cells}`} />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs opacity-75 mb-8">
        <span><span className="inline-block w-2 h-2 rounded-full align-middle mr-1" style={{ background: "hsla(138,68%,46%,0.8)" }} />{s.fresh_cells} {t("routes-confianza.fresh")}</span>
        <span><span className="inline-block w-2 h-2 rounded-full align-middle mr-1" style={{ background: "hsla(48,80%,52%,0.8)" }} />{s.aging_cells} {t("routes-confianza.aging")}</span>
        <span><span className="inline-block w-2 h-2 rounded-full align-middle mr-1" style={{ background: "hsla(4,72%,52%,0.85)" }} />{s.stale_cells} {t("routes-confianza.stale")}</span>
        <span className="opacity-60">· {t("routes-confianza.coverage")}: {s.avg_coverage_pct}%</span>
      </div>

      {/* The same freshness question asked per FIGURE, not per cell. The bar
          above grades a cell by its median indicator age, so a cell holding a
          2014 observation next to eleven 2025 ones reads "fresh". This line is
          the number a funder should be quoted. Rendered from the
          shared vintage rule and the actual cutoff year, so it needs no new
          dictionary key. */}
      {s.figures_dated != null && s.figures_within_vintage_rule != null && (
        <p
          className="text-xs opacity-70 max-w-[820px] -mt-6 mb-8"
          title={`${t("routes-confianza.k_indicators")} ≥ ${health.current_year - (s.vintage_rule_years ?? STALE_AFTER_YEARS)} · ${t("routes-confianza.stale")}: ${s.figures_breaking_vintage_rule ?? 0}`}
        >
          {t("routes-confianza.k_indicators")} ≥ {health.current_year - (s.vintage_rule_years ?? STALE_AFTER_YEARS)}:{" "}
          <strong className="tabular-nums">{s.figures_within_vintage_rule.toLocaleString(lang)}</strong>
          <span className="opacity-60"> / {s.figures_dated.toLocaleString(lang)}</span>
          <span className="opacity-60"> · {t("routes-confianza.stale")} {(s.figures_breaking_vintage_rule ?? 0).toLocaleString(lang)} ({s.vintage_rule_violation_pct ?? 0}%)</span>
        </p>
      )}

      {/* freshness ledger — every layer of the corpus, not just one adapter */}
      {ledger && ledger.layers.length > 0 && (
        <>
          <h2 className="text-lg font-semibold mb-1">{t("routes-confianza.ledgerTitle")}</h2>
          <p className="text-sm opacity-65 max-w-[820px] mb-3">{t("routes-confianza.ledgerIntro")}</p>
          <div className="overflow-x-auto -mx-6 px-6 mb-2">
            <table className="text-sm border-collapse min-w-full">
              <thead><tr className="border-b border-[var(--hairline)] text-left">
                <th className="py-2 pr-3 font-semibold">{t("routes-confianza.ld_layer")}</th>
                <th className="py-2 px-2 font-semibold text-right">{t("routes-confianza.ld_sources")}</th>
                <th className="py-2 px-2 font-semibold text-right">{t("routes-confianza.ld_newest")}</th>
                <th className="py-2 px-2 font-semibold text-right">{t("routes-confianza.ld_oldest")}</th>
                <th className="py-2 pl-2 font-semibold text-right">{t("routes-confianza.ld_overdue")}</th>
              </tr></thead>
              <tbody>
                {ledger.layers.map((l) => {
                  const dNew = daysSince(l.newest);
                  const dOld = daysSince(l.oldest);
                  const tone = (d: number | null) => (d == null ? undefined : { color: `hsl(${d <= 7 ? 138 : d <= 45 ? 48 : 4}, 62%, 42%)` });
                  return (
                    <tr key={l.labelKey} className="border-b border-[var(--hairline)]/40">
                      <td className="py-1.5 pr-3">{t(l.labelKey)}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums opacity-70">{l.count}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums" style={tone(dNew)}>
                        {l.newest ? `${l.newest.slice(0, 10)} · ${dNew}d` : t("routes-confianza.ld_never")}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums" style={tone(dOld)}>
                        {l.oldest ? `${l.oldest.slice(0, 10)} · ${dOld}d` : t("routes-confianza.ld_never")}
                      </td>
                      <td className="py-1.5 pl-2 text-right font-mono tabular-nums opacity-70">{l.overdue}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs opacity-60 max-w-[820px] mb-8">
            {t("routes-confianza.ledgerWb", { current: ledger.wb.current, limit: ledger.wb.limit, behind: ledger.wb.behind, total: ledger.wbTotal })}
            {meta?.wb_freshness_checked_at ? ` ${t("routes-confianza.ledgerChecked", { date: meta.wb_freshness_checked_at })}` : ""}
            {meta?.source_ledger_baked_at ? ` ${t("routes-confianza.ledgerBaked", { date: meta.source_ledger_baked_at, count: meta.source_ledger_series ?? 0 })}` : ""}
          </p>
        </>
      )}

      {/* regional trust grid */}
      <h2 className="text-lg font-semibold mb-1">{t("routes-confianza.gridTitle")}</h2>
      <p className="text-sm opacity-65 max-w-[820px] mb-3">{t("routes-confianza.gridIntro")}</p>
      <div className="overflow-x-auto -mx-6 px-6 mb-2">
        <table className="border-collapse text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 bg-[var(--bg)] z-10" />
              {grid.countries.map((iso) => (
                <th key={iso} className="px-1 py-1 font-mono text-[10px] font-normal opacity-60 text-center align-bottom" title={countryName(iso, lang)}>{iso}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.params.map((p) => (
              <tr key={p}>
                <td className="sticky left-0 bg-[var(--bg)] z-10 pr-3 py-0.5 whitespace-nowrap text-[11px] opacity-80">{paramName(p, lang)}</td>
                {grid.countries.map((iso) => {
                  const cell = grid.byKey.get(`${p}__${iso}`);
                  return (
                    <td key={iso} className="p-0.5">
                      {cell ? (
                        <div
                          className="w-7 h-6 rounded flex items-center justify-center tabular-nums text-[10px]"
                          style={{ background: trustTint(cell.trust_score) }}
                          title={`${paramName(p, lang)} · ${countryName(iso, lang)} · ${cell.trust_score}/100 · ${cell.indicators} ${t("routes-confianza.k_indicators")} · ${cell.freshness}`}
                        >{cell.trust_score}</div>
                      ) : <div className="w-7 h-6 rounded border border-dashed border-[var(--hairline)] opacity-30" />}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-2 text-[10px] opacity-55 mb-8">
        <span>{t("routes-confianza.gridLegend")}</span>
        <span className="flex">
          {[68, 78, 88, 95, 100].map((sc) => <span key={sc} className="inline-block w-5 h-3" style={{ background: trustTint(sc) }} />)}
        </span>
      </div>

      {/* coverage gaps */}
      <h2 className="text-lg font-semibold mb-1">{t("routes-confianza.gapsTitle")}</h2>
      <p className="text-sm opacity-65 max-w-[820px] mb-3">{t("routes-confianza.gapsIntro")}</p>
      <div className="overflow-x-auto -mx-6 px-6 mb-8">
        <table className="text-sm border-collapse min-w-full">
          <thead><tr className="border-b border-[var(--hairline)] text-left">
            <th className="py-2 pr-3 font-semibold">{t("routes-confianza.gap_indicator")}</th>
            <th className="py-2 pl-2 font-semibold text-right">{t("routes-confianza.gap_missing")}</th>
          </tr></thead>
          <tbody>
            {s.coverage_gaps.map((g) => (
              <tr key={g.indicator} className="border-b border-[var(--hairline)]/40">
                <td className="py-1.5 pr-3">{g.label} <span className="font-mono text-[10px] opacity-40">{g.indicator}</span></td>
                <td className="py-1.5 pl-2 text-right font-mono tabular-nums opacity-70">{g.missing_countries}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* overdue sources */}
      <h2 className="text-lg font-semibold mb-1">{t("routes-confianza.overdueTitle")}</h2>
      <p className="text-sm opacity-65 max-w-[820px] mb-3">{t("routes-confianza.overdueIntro")}</p>
      <div className="overflow-x-auto -mx-6 px-6 mb-8">
        <table className="text-sm border-collapse min-w-full">
          <thead><tr className="border-b border-[var(--hairline)] text-left">
            <th className="py-2 pr-3 font-semibold">{t("routes-confianza.od_source")}</th>
            <th className="py-2 px-2 font-semibold text-right">{t("routes-confianza.od_newest")}</th>
            <th className="py-2 pl-2 font-semibold text-right">{t("routes-confianza.od_inds")}</th>
          </tr></thead>
          <tbody>
            {s.overdue_source_list.map((o, i) => (
              <tr key={i} className="border-b border-[var(--hairline)]/40">
                <td className="py-1.5 pr-3">{o.source}</td>
                <td className="py-1.5 px-2 text-right font-mono tabular-nums opacity-70">{o.newest_year}</td>
                <td className="py-1.5 pl-2 text-right font-mono tabular-nums opacity-70">{o.indicators}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* correction log */}
      <h2 className="text-lg font-semibold mb-1">{t("routes-confianza.corrTitle")}</h2>
      <p className="text-sm opacity-65 max-w-[820px] mb-3">{t("routes-confianza.corrIntro")}</p>
      {fals.length === 0 ? <p className="text-sm opacity-50 mb-8">{t("routes-confianza.noCorr")}</p> : (
        <ul className="space-y-3 mb-8">
          {fals.map((f, i) => (
            <li key={f.id ?? i} className="border-l-2 border-[var(--color-accent)] pl-3">
              <div className="text-sm font-medium">{f.claim ?? f.citation_id}</div>
              <div className="text-sm mt-0.5">
                {f.prior_value != null && <span className="opacity-60 line-through">{String(f.prior_value)}</span>}
                {f.prior_value != null && <span className="opacity-50"> → </span>}
                <strong>{String(f.corrected_value ?? "")}</strong>
                {f.diff && <span className="font-mono text-[11px] opacity-50 ml-2">{f.diff}</span>}
                {f.date && <span className="font-mono text-[11px] opacity-45 ml-2">{f.date}</span>}
              </div>
              {f.reason && <p className="text-xs opacity-70 mt-1 max-w-[820px]">{f.reason}</p>}
            </li>
          ))}
        </ul>
      )}

      {/* production env levers — fail-closed when unset */}
      <h2 className="text-lg font-semibold mb-1">{t("routes-confianza.leversTitle")}</h2>
      <p className="text-sm opacity-65 max-w-[820px] mb-3">{t("routes-confianza.leversIntro")}</p>
      {levers && levers.length > 0 ? (
        <div className="overflow-x-auto -mx-6 px-6 mb-8">
          <table className="text-sm border-collapse min-w-full">
            <thead><tr className="border-b border-[var(--hairline)] text-left">
              <th className="py-2 pr-3 font-semibold">{t("routes-confianza.lev_id")}</th>
              <th className="py-2 px-2 font-semibold">{t("routes-confianza.lev_env")}</th>
              <th className="py-2 px-2 font-semibold">{t("routes-confianza.lev_opens")}</th>
              <th className="py-2 pl-2 font-semibold text-right">{t("routes-confianza.lev_set")}</th>
            </tr></thead>
            <tbody>
              {levers.map((l) => (
                <tr key={l.id} className="border-b border-[var(--hairline)]/40">
                  <td className="py-1.5 pr-3 font-mono text-xs">{l.id}</td>
                  <td className="py-1.5 px-2 font-mono text-[10px] opacity-70">{l.env.join(", ")}</td>
                  <td className="py-1.5 px-2 text-xs opacity-80">{l.opens}</td>
                  <td className="py-1.5 pl-2 text-right font-mono text-xs">
                    {l.set ? t("routes-confianza.lev_on") : t("routes-confianza.lev_off")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm opacity-50 mb-8">{t("routes-confianza.leversUnavailable")}</p>
      )}

      {/* the trust also grows by contribution — same guarantees this page demands of sources */}
      <h2 className="text-lg font-semibold mb-1">{t("routes-confianza.trustTitle")}</h2>
      <p className="text-sm opacity-65 max-w-[820px] mb-3">{t("routes-confianza.trustBody")}</p>
      {/* Diligence disclosure straight from the public artifact: count:0 +
          license gate shown honestly (same pattern as the empty correction log
          above), a one-line gated summary once the registry is populated. */}
      {contrib && (
        <TrustLedgerDiligence
          view={trustLedgerView(contribLedgerOn, contrib.count)}
          summary={contrib}
          className="mb-3"
        />
      )}
      <div className="flex flex-wrap gap-3 text-xs mb-8">
        <Link to="/contribuir" className="font-mono px-3 py-1.5 border border-[var(--color-accent)]/40 text-[var(--color-accent)] hover:bg-[var(--color-accent)]/10">
          {t("routes-confianza.trustCta")}
        </Link>
        <a href="/api/v1/contributions.json" className="font-mono px-3 py-1.5 border border-[var(--hairline)] opacity-70 hover:opacity-100">
          {t("routes-confianza.trustApi")}
        </a>
      </div>

      <p className="kicker text-[10px] opacity-45 mt-6 max-w-[860px]">
        {t("routes-confianza.footNote")} <Link to="/linaje" className="text-[var(--color-accent)] hover:underline">{t("routes-confianza.lineage")}</Link> · <Link to="/metodologia" className="text-[var(--color-accent)] hover:underline">{t("routes-confianza.method")}</Link>.
      </p>
    </PageShell>
  );
}
