#!/usr/bin/env bun
/**
 * bake-source-ledger.ts — extend the freshness ledger from one adapter to the
 * WHOLE corpus.
 *
 * The problem it fixes: `public/data/refresh-meta.json` used to describe two
 * things only — the 48 World Bank indicator codes exercised by
 * `scripts/refresh-from-live-apis.ts` (the `indicators` block), and whichever
 * adapters happened to run in the last `scripts/ingest-all.ts` pass (the
 * `sources` block: `series:*` / `doc:*` / `signal:*` / `social:*`). That covered
 * ~9% of the 549 distinct series the platform actually ships, so /metodologia §5
 * and /confianza had no overdue signal for the other ~91%: a source could sit
 * untouched for two years and nothing on the site would say so.
 *
 * This bake derives the missing rows from the corpus itself — deterministic,
 * offline, no keys, no network:
 *
 *   metrics registry (public/data/metrics/registry.json, 549 series)
 *     → citation prefix → citations.json `retrieved_at`   ⇒ real last_refreshed
 *     → inferSourceKey()                                  ⇒ registry source
 *     → parameter-cache series year spacing               ⇒ observed cadence
 *     → registry vintage_latest                           ⇒ newest vintage held
 *
 * Nothing here is asserted: `last_refreshed` is the newest retrieval timestamp
 * stamped on that source's own citations when its values were fetched, and
 * `cadence_months` is the median spacing between consecutive observations in the
 * series we hold (`cadence_basis: "observed"`). When a source's series are too
 * short to measure spacing we emit `cadence_months: null` /
 * `cadence_basis: "unavailable"` and carry the registry's stated cadence text
 * instead of guessing a number.
 *
 * Exception — STATED_CADENCE (`cadence_basis: "stated"`): for sources whose
 * observed spacing is an artifact of our annual-grain series, `cadence_months`
 * comes from the institution's own publication calendar (the fastest regularly
 * published family we actually pull). The observed spacing is preserved in
 * `cadence_observed_months` and the official calendar is linked in
 * `cadence_calendar_url`, so nothing is hidden — the row says both what the
 * publisher promises and what our series show.
 *
 * `overdue` = the source should have published a newer observation by now:
 *   current_year − newest_vintage_year > cadence_years + 1 (one year of
 *   publication-lag grace). Only computed when cadence is observed.
 *
 * Merge discipline (refresh-meta.json is shared with three other writers):
 *   - only the `sources` block is touched, and only `series:<SOURCE_KEY>` rows;
 *   - `doc:*`, `signal:*`, `social:*` rows are never read or written here;
 *   - an existing row is MERGED into, never replaced, so fields written by
 *     ingest-all.ts survive;
 *   - `last_refreshed` becomes the max of the two (both are real pull stamps);
 *   - top-level `generated_at` is NOT bumped — it means "last non-social ingest"
 *     (series / docs / WB), and a bake that fetches nothing must not claim
 *     freshness. This bake stamps `source_ledger_baked_at` instead. The
 *     `lanes` map (social / docs / corpus / derived / signals) is preserved
 *     untouched;

 *   - the writer aborts rather than drop any pre-existing top-level key.
 *
 *   bun run scripts/bake-source-ledger.ts
 */

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inferSourceKey, lookupSourceMeta, type SourceKey } from "../src/lib/source-registry";

const ROOT = new URL("..", import.meta.url).pathname;
const DATA = join(ROOT, "public", "data");
const CACHE = join(DATA, "parameter-cache");
const REGISTRY = join(DATA, "metrics", "registry.json");
const CITATIONS = join(DATA, "citations.json");
const META = join(DATA, "refresh-meta.json");
const NOW = new Date();
const NOW_YEAR = NOW.getFullYear();
const TOTAL_COUNTRIES = 25;

interface MetricRow {
  id: string;
  label: string;
  source: string;
  citation_prefix: string;
  coverage?: number;
  vintage_latest?: number | null;
  vintage_median?: number | null;
  countries_breaking_vintage_rule?: number;
  mirror_of?: string;
}
interface CitationRow { id?: string; retrieved_at?: string }

/**
 * Publication-calendar cadence for sources whose observed year-spacing
 * understates how often the institution publishes the families we pull.
 * `months` = the cadence at which a pull should expect NEW data (fastest
 * regularly-published family we hold). Audited against each institution's
 * official release calendar 2026-09-01.
 */
const STATED_CADENCE: Record<string, { months: number; calendar_url: string }> = {
  // Monthly IPCA (~day 9-12 for the prior month); quarterly national accounts / PNAD Contínua.
  IBGE: { months: 1, calendar_url: "https://www.ibge.gov.br/calendario-indicadores-novoportal.html" },
  // Monthly INPC (~day 8-9) and merchandise trade balance (~day 27); quarterly GDP.
  INEGI: { months: 1, calendar_url: "https://www.inegi.org.mx/app/saladeprensa/calendario/" },
  // Monthly IPC (5th business day) and GEIH labor bulletins (~1-month lag); quarterly PIB.
  DANE: { months: 1, calendar_url: "https://www.dane.gov.co/index.php/servicios-al-ciudadano/tramites/calendario-de-publicaciones" },
  // Monthly IPC (~day 10-15), EMAE and ICA goods trade; quarterly EPH / national accounts.
  INDEC: { months: 1, calendar_url: "https://www.indec.gob.ar/indec/web/Calendario-Fecha-0" },
  // Daily Selic (SGS 432); monthly fiscal (DBGG), reserves and external-sector statistics.
  BCB: { months: 1, calendar_url: "https://www.bcb.gov.br/estatisticas/calendario" },
  // Publisher is faster (monthly remittances, quarterly BoP), but every series we hold is an
  // annual-close transcription from the February "La Balanza de Pagos" comunicado.
  BANXICO: { months: 12, calendar_url: "https://www.banxico.org.mx/viewers/JSP/calendarioDifusion_es.jsp?static=y" },
  // CEPALSTAT (source key ECLAC): no advance calendar; staggered annual flagship cycle
  // (Estudio Económico ~Aug, Panorama Social ~Nov, labour ~Dec); CELADE demography biennial.
  ECLAC: { months: 12, calendar_url: "https://statistics.cepal.org/portal/cepalstat/publicaciones.html?lang=es" },
};

/** next_refresh_due arithmetic shared by the build and merge paths. */
const isoPlusMonths = (iso: string, months: number): string =>
  new Date(Date.parse(iso) + months * 30.44 * 86_400_000).toISOString();

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// ── 1. metrics registry: the 549 series actually shipped ────────────────────
const registry = JSON.parse(readFileSync(REGISTRY, "utf8")) as { metrics: MetricRow[] };
const metrics = registry.metrics ?? [];
const prefixes = new Set(metrics.map((m) => m.citation_prefix));

// ── 2. citations: newest real retrieval timestamp per citation prefix ───────
// Citation ids are `<prefix>-<geo>[-<year>]`; walk the token boundaries from the
// longest prefix down so `wb-si-pov-gini` wins over a shorter accidental match.
const citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as CitationRow[];
const byPrefix = new Map<string, { n: number; newest: string; sample: string }>();
for (const c of citations) {
  const id = c.id;
  if (!id) continue;
  const toks = id.split("-");
  for (let k = toks.length - 1; k >= 1; k--) {
    const p = toks.slice(0, k).join("-");
    if (!prefixes.has(p)) continue;
    const a = byPrefix.get(p) ?? { n: 0, newest: "", sample: id };
    a.n++;
    const r = c.retrieved_at ?? "";
    if (r > a.newest) a.newest = r;
    byPrefix.set(p, a);
    break;
  }
}

// ── 3. parameter-cache: observed publication spacing per metric ─────────────
const gapsByMetric = new Map<string, number[]>();
for (const f of readdirSync(CACHE).filter((x) => x.endsWith(".json"))) {
  let cell: { payload?: { indicators?: Array<{ id: string; series?: Array<{ year: number }> }> } };
  try {
    cell = JSON.parse(readFileSync(join(CACHE, f), "utf8"));
  } catch {
    continue;
  }
  for (const ind of cell.payload?.indicators ?? []) {
    const years = (ind.series ?? [])
      .map((p) => p.year)
      .filter((y) => Number.isFinite(y))
      .sort((a, b) => a - b);
    if (years.length < 3) continue;
    const g: number[] = [];
    for (let i = 1; i < years.length; i++) if (years[i] > years[i - 1]) g.push(years[i] - years[i - 1]);
    if (!g.length) continue;
    gapsByMetric.set(ind.id, [...(gapsByMetric.get(ind.id) ?? []), ...g]);
  }
}

// ── 4. aggregate by registry source key ─────────────────────────────────────
interface Agg {
  metrics: number;
  instances: number;
  maxCountries: number;
  newestVintage: number | null;
  newestRetrieved: string;
  gapMedians: number[];
  names: Set<string>;
  /** every metric's MEDIAN country vintage, so the row can report a typical
   *  year alongside `newest_vintage_year` — which is a maximum of maximums and
   *  reads 2024 for a source that is 2014 in most of the region. */
  vintageMedians: number[];
  /** country-figures from this source that break the platform's vintage rule */
  breakingRule: number;
  /** metrics from this source that merely restate another source */
  mirrorMetrics: number;
}
const agg = new Map<SourceKey, Agg>();
let unresolved = 0;

for (const m of metrics) {
  const cite = byPrefix.get(m.citation_prefix);
  const sample = cite?.sample ?? `${m.citation_prefix}-bra-${NOW_YEAR}`;
  let key: SourceKey;
  try {
    key = inferSourceKey(sample);
  } catch {
    key = "UNKNOWN" as SourceKey;
  }
  if (key === ("UNKNOWN" as SourceKey)) unresolved++;
  const a =
    agg.get(key) ??
    ({ metrics: 0, instances: 0, maxCountries: 0, newestRetrieved: "", newestVintage: null, gapMedians: [], names: new Set(), vintageMedians: [], breakingRule: 0, mirrorMetrics: 0 } as Agg);
  a.metrics++;
  a.instances += m.coverage ?? 0;
  a.maxCountries = Math.max(a.maxCountries, m.coverage ?? 0);
  if (cite?.newest && cite.newest > a.newestRetrieved) a.newestRetrieved = cite.newest;
  if (m.vintage_latest != null && (a.newestVintage == null || m.vintage_latest > a.newestVintage)) a.newestVintage = m.vintage_latest;
  if (m.vintage_median != null) a.vintageMedians.push(m.vintage_median);
  a.breakingRule += m.countries_breaking_vintage_rule ?? 0;
  if (m.mirror_of) a.mirrorMetrics++;
  const gm = median(gapsByMetric.get(m.id) ?? []);
  if (gm != null) a.gapMedians.push(gm);
  a.names.add(m.source);
  agg.set(key, a);
}

// ── 5. build the ledger rows ────────────────────────────────────────────────
interface LedgerRow {
  kind: "series";
  generator: "bake-source-ledger";
  source_key: string;
  label: string;
  tier?: string;
  last_refreshed?: string;
  next_refresh_due?: string;
  cadence_months: number | null;
  cadence_basis: "stated" | "observed" | "unavailable";
  /** kept when a stated cadence overrides the observed year-spacing */
  cadence_observed_months?: number | null;
  cadence_calendar_url?: string;
  cadence_stated?: string;
  cadence_stated_en?: string;
  cadence_stated_pt?: string;
  metrics: number;
  indicators: number;
  indicator_instances: number;
  coverage: { countries: number; of: number };
  newest_vintage_year: number | null;
  median_vintage_year: number | null;
  figures_breaking_vintage_rule: number;
  mirror_metrics: number;
  vintage_lag_years: number | null;
  overdue: boolean;
  [k: string]: unknown;
}

const rows = new Map<string, LedgerRow>();
let overdueCount = 0;
for (const [key, a] of agg) {
  const meta = lookupSourceMeta(key);
  const gapYears = median(a.gapMedians);
  const observedMonths = gapYears != null ? Math.max(1, Math.round(gapYears * 12)) : null;
  const stated = STATED_CADENCE[key];
  const cadenceMonths = stated?.months ?? observedMonths;
  const cadenceYears = stated ? stated.months / 12 : gapYears;
  const lag = a.newestVintage != null ? NOW_YEAR - a.newestVintage : null;
  const overdue = cadenceYears != null && lag != null ? lag > cadenceYears + 1 : false;
  if (overdue) overdueCount++;
  const nextDue =
    a.newestRetrieved && cadenceMonths != null
      ? isoPlusMonths(a.newestRetrieved, cadenceMonths)
      : undefined;
  rows.set(`series:${key}`, {
    kind: "series",
    generator: "bake-source-ledger",
    source_key: key,
    label: meta?.full ?? [...a.names][0] ?? key,
    tier: meta?.tier,
    last_refreshed: a.newestRetrieved || undefined,
    next_refresh_due: nextDue,
    cadence_months: cadenceMonths,
    cadence_basis: stated ? "stated" : observedMonths != null ? "observed" : "unavailable",
    ...(stated ? { cadence_observed_months: observedMonths, cadence_calendar_url: stated.calendar_url } : {}),
    cadence_stated: meta?.cadence,
    cadence_stated_en: meta?.cadence_en,
    cadence_stated_pt: meta?.cadence_pt,
    metrics: a.metrics,
    indicators: a.metrics,
    indicator_instances: a.instances,
    coverage: { countries: a.maxCountries, of: TOTAL_COUNTRIES },
    newest_vintage_year: a.newestVintage,
    // The typical year, next to the best year. A source whose newest figure is
    // 2025 for one country and 2014 for twenty is not a 2025 source.
    median_vintage_year: median(a.vintageMedians),
    figures_breaking_vintage_rule: a.breakingRule,
    mirror_metrics: a.mirrorMetrics,
    vintage_lag_years: lag,
    overdue,
  });
}

// ── 6. merge into refresh-meta.json (never destructive) ─────────────────────
let meta: Record<string, unknown> = {};
try {
  meta = JSON.parse(readFileSync(META, "utf8"));
} catch {
  meta = { generated_at: new Date(0).toISOString() };
}
const before = Object.keys(meta);
const sources = (meta.sources ??= {}) as Record<string, Record<string, unknown>>;

let added = 0;
let merged = 0;
for (const [k, row] of rows) {
  const prev = sources[k];
  if (!prev) {
    sources[k] = row as unknown as Record<string, unknown>;
    added++;
    continue;
  }
  // Preserve everything the ingest orchestrator wrote; keep the NEWER pull stamp.
  const prevRefreshed = typeof prev.last_refreshed === "string" ? prev.last_refreshed : "";
  const nextRow: Record<string, unknown> = { ...prev, ...(row as unknown as Record<string, unknown>) };
  if (prevRefreshed && (!row.last_refreshed || prevRefreshed > row.last_refreshed)) {
    nextRow.last_refreshed = prevRefreshed;
    // A stated-cadence row stays anchored to its publication calendar; others
    // keep the ingest orchestrator's own due date.
    const stated = STATED_CADENCE[row.source_key];
    nextRow.next_refresh_due = stated
      ? isoPlusMonths(prevRefreshed, stated.months)
      : (prev.next_refresh_due ?? nextRow.next_refresh_due);
  }
  sources[k] = nextRow;
  merged++;
}

// Day granularity: this stamp exists to state when the ledger was last derived,
// and a full timestamp would churn refresh-meta.json on every local build.
meta.source_ledger_baked_at = NOW.toISOString().slice(0, 10);
meta.source_ledger_series = metrics.length;
for (const k of before) {
  if (!(k in meta)) throw new Error(`[source-ledger] refusing to write ${META}: would drop existing key "${k}"`);
}
writeFileSync(META, JSON.stringify(meta, null, 2) + "\n");

const covered = [...agg.values()].reduce((n, a) => n + a.metrics, 0);
const statedMissing = Object.keys(STATED_CADENCE).filter((k) => !agg.has(k as SourceKey));
if (statedMissing.length) {
  console.warn(`[source-ledger] stated cadence declared for ${statedMissing.join(", ")} but no shipped series aggregated to those keys — check the STATED_CADENCE spelling against inferSourceKey output`);
}
console.log(
  `✓ source-ledger: ${rows.size} sources (${added} new, ${merged} merged) covering ${covered}/${metrics.length} shipped series · ` +
    `${Object.keys(STATED_CADENCE).length - statedMissing.length} stated-cadence · ${overdueCount} overdue · ${unresolved} unresolved source keys → public/data/refresh-meta.json (sources block)`,
);
