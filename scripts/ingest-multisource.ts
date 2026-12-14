/**
 * ingest-multisource.ts — append multi-source indicators to parameter-cache.
 *
 * Futuros historically ingested ONLY the World Bank (scripts/refresh-from-live-
 * apis.ts). This script adds a parallel, additive layer: each adapter in
 * scripts/sources/adapters.ts contributes fully-cited indicators that are
 * appended to the existing 260 parameter-cache cells (10 pillars × 26 geos).
 *
 * It is:
 *   - additive   — World Bank indicators are untouched; new ones are appended.
 *   - idempotent — re-running replaces only the multi-source indicators
 *                  (identified by their stable ids), never duplicating.
 *   - honest     — every appended value carries a real deep-link citation that
 *                  is registered in citations.json; gaps are dropped, not faked.
 *
 * Run: bun run scripts/ingest-multisource.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_ADAPTERS } from "./sources/adapters";
import { OBSERVATORY_ADAPTERS } from "./sources/observatory";
import {
  ISO3_COUNTRIES,
  type IndicatorData, type IndicatorSpec, type SeriesPoint,
  deltaPct, latamMean,
} from "./sources/lib";
import { deepLinkFor, sourceFor } from "../src/lib/source-registry";
import { resolveWaybackBatch } from "./lib/wayback";

/**
 * The URL to bake for one citation.
 *
 * Prefer the runtime registry's per-record deep-link, so the baked link is
 * byte-identical to what the trace panel resolves and the regional mean (latam)
 * gets an indicator-level link instead of a misleading single-country
 * substitution. `deepLinkFor` falls back to the source's landing page when the
 * registry has no `url_template`; in that case the adapter's own
 * `source_url(iso3)` is usually more specific, so it wins.
 *
 * This used to be a hardcoded allow-list of eight source keys, which meant
 * every OTHER provider was re-baked to whatever its adapter returned. Six of
 * them (WID, WJP, BTI, Ember, GEM, USGS) return a database landing page, so a
 * single re-ingest silently reverted 313 record-specific links that
 * `scripts/fix-source-deeplinks.ts` had installed — a repair pass undone by the
 * next run of the thing that caused it. Deriving the choice from the registry
 * fixes the generator instead of re-running the repair.
 */
function bakedUrl(citationId: string, adapterUrl: string, spec?: IndicatorSpec): string {
  let registryUrl = "";
  let landing = "";
  try {
    registryUrl = deepLinkFor(citationId);
    landing = sourceFor(citationId).url_root;
  } catch {
    return adapterUrl;
  }
  const registrySpecific = !!registryUrl && registryUrl !== landing;
  if (!registrySpecific) return adapterUrl || registryUrl;

  // TIE-BREAK: registry link is specific, but is it PER COUNTRY?
  //
  // Some registry templates resolve to one fixed dataset page for every geo
  // (a bulk CSV's landing, a query console's home). That is specific enough for
  // check-source-links, yet if the adapter can hand back a per-country record —
  // an OData bbox query, a SPARQL permalink that re-runs the proof — then the
  // reader clicking Uruguay's chip should land on Uruguay's record, not on a
  // page identical to Brazil's. So: adapter wins ONLY when the registry link is
  // country-invariant AND the adapter's is country-variant.
  //
  // This cannot reintroduce the 2026-07 regression this function was written to
  // stop (WID/WJP/BTI/Ember/GEM/USGS adapters returning a database landing page
  // that overwrote 313 record-specific registry links): in every one of those
  // cases the ADAPTER url was the country-invariant one, so the registry still
  // wins. The rule only fires in the strictly-better direction.
  // Never for the regional aggregate: `adapterUrl` there is Brazil's link
  // standing in for 25 countries, and a per-country substitution on a LATAM row
  // is the misleading link this function was written to avoid.
  if (!spec || citationId.includes("-latam-")) return registryUrl;
  const varies = (fn: (iso3: string) => string): boolean => {
    try {
      return fn("BRA") !== fn("URY");
    } catch {
      return false;
    }
  };
  const registryVaries = varies((iso3) =>
    deepLinkFor(`${spec.citation_prefix}-${iso3.toLowerCase()}-2000`),
  );
  const adapterVaries = varies(spec.source_url);
  if (!registryVaries && adapterVaries && adapterUrl && adapterUrl !== landing) return adapterUrl;
  return registryUrl;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");
const CITATIONS = path.join(ROOT, "public", "data", "citations.json");
const REPORT = path.join(ROOT, "state", "MULTISOURCE_INGEST.md");

const REFRESH_AT = new Date().toISOString();

type CitedPoint = SeriesPoint & { citation_id?: string };

interface PayloadIndicator {
  id: string; label: string; unit?: string; value: number | null;
  delta_pct?: number; series: CitedPoint[]; citation_id: string;
  good_direction?: string; coverage?: string; source?: string;
  source_url?: string; vintage_year?: number | null; provenance?: string;
  note?: string; note_en?: string; note_pt?: string;
}

/** Years the gob.pe informe does not publish stay on the INEI cube citation. */
const INEI_POVERTY_NOTES = {
  note:
    "2016-2025: informe INEI «Perú: Evolución de la pobreza monetaria 2016-2025» (gob.pe), cita inei-per-pobreza-per-2025. 2014-2015: cubo temático cd1_74.xlsx, fila Total, cita inei-per-pobreza-per-2024 (https://www.inei.gob.pe/estadisticas/indice-tematico/poverty/). Sin interpolación.",
  note_en:
    "2016-2025: INEI report «Peru: Evolution of monetary poverty 2016-2025» (gob.pe), citation inei-per-pobreza-per-2025. 2014-2015: thematic cube cd1_74.xlsx, Total row, citation inei-per-pobreza-per-2024 (https://www.inei.gob.pe/estadisticas/indice-tematico/poverty/). No interpolation.",
  note_pt:
    "2016-2025: informe INEI «Peru: Evolução da pobreza monetária 2016-2025» (gob.pe), citação inei-per-pobreza-per-2025. 2014-2015: cubo temático cd1_74.xlsx, linha Total, citação inei-per-pobreza-per-2024 (https://www.inei.gob.pe/estadisticas/indice-tematico/poverty/). Sem interpolação.",
} as const;
interface CitationRec {
  id: string; source: string; title: string; url?: string;
  archive_url?: string;
  retrieved_at: string; year?: number | null;
}

/**
 * Merge per-cell citations after an indicator merge.
 *
 * Fresh cites replace same-id slots. Non-multisource cites are kept. A
 * multisource-prefixed cite that this run did not re-emit is kept only when an
 * indicator in the merged cell still references it (partial miss / kept row);
 * otherwise it is dropped so orphans do not accumulate. Referenced ids missing
 * from the cell are rehydrated from `catalog` (typically citations.json) so a
 * prior prune can be repaired without re-emitting the series.
 */
export function mergeCellCitations(
  existingCites: CitationRec[],
  freshCites: Iterable<CitationRec>,
  referencedIds: Iterable<string>,
  isMultisourceCite: (id: string) => boolean,
  catalog?: Map<string, CitationRec> | ReadonlyMap<string, CitationRec>,
): CitationRec[] {
  const referenced = new Set(
    [...referencedIds].filter((id): id is string => typeof id === "string" && id.length > 0),
  );
  const freshMap = new Map<string, CitationRec>();
  for (const c of freshCites) {
    if (c?.id) freshMap.set(c.id, c);
  }
  const merged: CitationRec[] = [];
  const seen = new Set<string>();
  for (const c of existingCites) {
    if (!c?.id || seen.has(c.id)) continue;
    const fresh = freshMap.get(c.id);
    if (fresh) {
      merged.push(fresh);
      seen.add(c.id);
      freshMap.delete(c.id);
    } else if (!isMultisourceCite(c.id) || referenced.has(c.id)) {
      merged.push(c);
      seen.add(c.id);
    }
  }
  for (const c of freshMap.values()) {
    if (seen.has(c.id)) continue;
    merged.push(c);
    seen.add(c.id);
  }
  if (catalog) {
    for (const id of referenced) {
      if (seen.has(id)) continue;
      const rec = catalog.get(id);
      if (!rec) continue;
      merged.push(rec);
      seen.add(id);
    }
  }
  return merged;
}

/**
 * Whether a fresh adapter roster may replace the LATAM aggregate.
 *
 * The regional cell is `latamMean` over whatever countries the adapter
 * returned. A scoped refresh that only managed a subset (UN SDG homicide
 * came back for 12 of the 25 countries already on disk) must not replace
 * the published mean. A new indicator with no national cells yet may be
 * written. Growing the roster (10 on disk, 11 fresh) is allowed.
 */
export function shouldRewriteLatamAggregate(
  freshIsos: readonly string[],
  diskIsos: readonly string[],
): boolean {
  if (diskIsos.length === 0) return true;
  const fresh = new Set(freshIsos);
  for (const iso of diskIsos) {
    if (!fresh.has(iso)) return false;
  }
  return true;
}

/** Tip year of an indicator: vintage stamp, else the last series point. */
export function indicatorTipYear(ind: {
  vintage_year?: number | null;
  series?: readonly { year: number }[];
}): number {
  if (typeof ind.vintage_year === "number" && Number.isFinite(ind.vintage_year)) {
    return ind.vintage_year;
  }
  const series = ind.series;
  if (series?.length) return series[series.length - 1]!.year;
  return 0;
}

/**
 * Union two annual series by year. `overlay` wins where the year is shared;
 * years only on `base` are kept. Never drops history and never interpolates.
 * A curated tip (2022-2025) laid over a cube series (2014-2024) therefore
 * stays 2014-2025.
 */
export function mergeSeriesByYear(
  base: readonly SeriesPoint[],
  overlay: readonly SeriesPoint[],
): SeriesPoint[] {
  const byYear = new Map<number, number>();
  for (const p of base) {
    if (Number.isFinite(p.year) && Number.isFinite(p.value)) byYear.set(p.year, p.value);
  }
  for (const p of overlay) {
    if (Number.isFinite(p.year) && Number.isFinite(p.value)) byYear.set(p.year, p.value);
  }
  return [...byYear.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, value]) => ({ year, value }));
}

/**
 * Stamp which citation covers each year after a by-year merge.
 * Shared years take the newer series. Years only on the older series keep
 * that series' citation, including a citation already stored on the point.
 * When both sides share one citation_id and no point is stamped, the series
 * stays `{year, value}` so a routine re-ingest does not rewrite every cell.
 */
export function stampMergedCitations(
  series: readonly SeriesPoint[],
  older: { citation_id?: string; series?: readonly CitedPoint[] },
  newer: { citation_id?: string; series?: readonly CitedPoint[] },
): CitedPoint[] {
  const newerYears = new Set((newer.series ?? []).map((p) => p.year));
  const olderByYear = new Map((older.series ?? []).map((p) => [p.year, p]));
  const newerByYear = new Map((newer.series ?? []).map((p) => [p.year, p]));
  const citesDiffer = !!older.citation_id && !!newer.citation_id && older.citation_id !== newer.citation_id;
  return series.map((p) => {
    if (newerYears.has(p.year)) {
      const pointCite = newerByYear.get(p.year)?.citation_id;
      if (pointCite) return { ...p, citation_id: pointCite };
      if (citesDiffer && newer.citation_id) return { ...p, citation_id: newer.citation_id };
      return { ...p };
    }
    const cite = olderByYear.get(p.year)?.citation_id ?? (citesDiffer ? older.citation_id : undefined);
    return cite ? { ...p, citation_id: cite } : { ...p };
  });
}

/** Latest year with a finite value. Nulls do not count as a tip. */
export function seriesTipYear(
  series: readonly { year: number; value?: number | null }[] | undefined,
): number | null {
  if (!series?.length) return null;
  let tip: number | null = null;
  for (const p of series) {
    if (typeof p.value !== "number" || !Number.isFinite(p.value) || !Number.isFinite(p.year)) continue;
    if (tip == null || p.year > tip) tip = p.year;
  }
  return tip;
}

/**
 * World Bank observation ids end in the observation year (`wb-…-arg-2025`,
 * including `…-latam-mean-2024`). IMF WEO ids also end in a year, but that
 * year is the vintage of a projection that runs past it, so they are not
 * matched here.
 */
export function isWbSeriesCitation(id: string): boolean {
  return /^wb-.+-\d{4}$/.test(id);
}

export function wbCitationAtYear(citationId: string, year: number): string {
  return citationId.replace(/-\d{4}$/, `-${year}`);
}

/**
 * Change versus the previous finite observation: (v_t - v_{t-1}) / |v_{t-1}|.
 *
 * The Diagnóstico prints `delta_pct` with no baseline clause beside the latest
 * value. For GDP per capita that printed figure is this prior-year change
 * (ARG 2025/2024, HTI 2025/2024). `deltaPct` in sources/lib.ts is the mean of
 * the prior three observations, which the indicator tiles and the open-data
 * contract still use for every other series.
 */
export function deltaPctPriorYear(series: readonly { year: number; value: number }[]): number {
  const finite = series
    .filter((p) => Number.isFinite(p.year) && Number.isFinite(p.value))
    .slice()
    .sort((a, b) => a.year - b.year);
  if (finite.length < 2) return 0;
  const last = finite[finite.length - 1]!;
  const prev = finite[finite.length - 2]!;
  if (!prev.value) return 0;
  return ((last.value - prev.value) / Math.abs(prev.value)) * 100;
}

const GDP_PER_CAPITA_ID = "ny_gdp_pcap_cd";

/**
 * Point a World Bank citation at the series tip year, and recompute the GDP
 * per capita delta from that same series. Other indicators keep the 3-year
 * `deltaPct` they were given. IMF projection ids are left alone.
 */
export function alignWbIndicatorFields<T extends {
  id?: string;
  citation_id: string;
  vintage_year?: number | null;
  delta_pct?: number;
  series?: readonly { year: number; value: number }[];
}>(ind: T): T {
  const tip = seriesTipYear(ind.series);
  let next = ind;
  if (tip != null && isWbSeriesCitation(ind.citation_id)) {
    const citeYear = Number(ind.citation_id.slice(-4));
    if (citeYear !== tip) {
      next = {
        ...next,
        citation_id: wbCitationAtYear(ind.citation_id, tip),
        vintage_year: tip,
      };
    }
  }
  if (next.id === GDP_PER_CAPITA_ID && next.series && next.series.length >= 2) {
    next = { ...next, delta_pct: deltaPctPriorYear(next.series) };
  }
  return next;
}

/**
 * Merge two emits of the same indicator. The newer tip supplies metadata
 * (citation, source, label). Its values win on shared years; the other
 * series' remaining years are kept. An older cube re-run must not wipe a
 * newer curated tip, and a short overlay must not wipe earlier history.
 * A merged series whose tip moves past the citation year retargets a `wb-*`
 * id at that tip; the citation does not stay on the pre-merge year.
 */
export function mergeOverlayIndicator<T extends PayloadIndicator>(base: T, overlay: T): T {
  const overlayNewer = indicatorTipYear(overlay) >= indicatorTipYear(base);
  const newer = overlayNewer ? overlay : base;
  const older = overlayNewer ? base : overlay;
  const series = stampMergedCitations(
    mergeSeriesByYear(older.series ?? [], newer.series ?? []),
    older,
    newer,
  );
  const latest = series[series.length - 1];
  const notes =
    newer.id === "inei_per_pobreza" && series.some((p) => p.year < 2016)
      ? INEI_POVERTY_NOTES
      : {};
  return alignWbIndicatorFields({
    ...newer,
    ...notes,
    series,
    value: latest ? latest.value : newer.value,
    vintage_year: latest ? latest.year : newer.vintage_year,
    delta_pct: deltaPct(series),
  });
}

const COUNTRY_LABEL: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belice", BOL: "Bolivia", BRA: "Brasil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "República Dominicana",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haití",
  JAM: "Jamaica", MEX: "México", NIC: "Nicaragua", PAN: "Panamá", PER: "Perú",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Surinam", TTO: "Trinidad y Tobago",
  URY: "Uruguay", VEN: "Venezuela", LATAM: "América Latina y el Caribe",
};

export interface MultisourceResult {
  indicatorsWritten: number;
  cellsTouched: number;
  citationsAdded: number;
  citationsUpdated: number;
  perSource: Record<string, number>;
  coverage: Array<{ source_key: string; id: string; pillars: string[]; countries: number }>;
}

export async function runMultisource(): Promise<MultisourceResult> {
  console.log(`[multisource] start ${REFRESH_AT}`);

  // 1. Run every adapter (failure-isolated). `--only=<substr>` (comma-list)
  //    restricts to adapters whose name matches — for cheap incremental adds of
  //    a single new source without re-fetching all ~30. Idempotent either way:
  //    only the run's own indicator ids are pruned+rewritten in each cell.
  const onlyArg = process.argv.find((a) => a.startsWith("--only="));
  const onlyTerms = onlyArg ? onlyArg.slice("--only=".length).toLowerCase().split(",").filter(Boolean) : [];
  const adapters = [...ALL_ADAPTERS, ...OBSERVATORY_ADAPTERS].filter(
    (a) => onlyTerms.length === 0 || onlyTerms.some((t) => a.name.toLowerCase().includes(t)),
  );
  if (onlyTerms.length) console.log(`[multisource] --only=${onlyTerms.join(",")} → ${adapters.length} adapter(s): ${adapters.map((a) => a.name).join(", ")}`);
  const collected: IndicatorData[] = [];
  for (const adapter of adapters) {
    const t0 = Date.now();
    try {
      const data = await adapter.run();
      const countries = data.reduce((acc, d) => acc + d.byCountry.size, 0);
      console.log(
        `[multisource] ${adapter.name}: ${data.length} indicator(s), ` +
        `${countries} country-series (${((Date.now() - t0) / 1000).toFixed(1)}s)`,
      );
      collected.push(...data);
    } catch (e) {
      console.warn(`[multisource] ${adapter.name} threw: ${(e as Error).message}`);
    }
  }

  if (!collected.length) {
    throw new Error("no data from any adapter · aborting (no files written).");
  }

  // 2. Index by pillar + collect the full set of multi-source indicator ids
  //    and citation prefixes (used to prune stale entries on re-run).
  // Retired ids stay dropped even when a later adapter (e.g. CEPALSTAT 3883)
  // would re-emit them — SDG 7.2.1 lives only on eg_fec_rnew_zs (UNSD).
  const RETIRED_INDICATOR_IDS = new Set(["cepal_energia_renovable"]);
  const byPillar = new Map<string, IndicatorData[]>();
  const multisourceIds = new Set<string>();
  const msPrefixes: string[] = [];
  for (const d of collected) {
    if (RETIRED_INDICATOR_IDS.has(d.spec.id)) {
      multisourceIds.add(d.spec.id); // so merge drops existing cells
      continue;
    }
    multisourceIds.add(d.spec.id);
    if (!msPrefixes.includes(d.spec.citation_prefix)) msPrefixes.push(d.spec.citation_prefix);
    for (const pillar of d.spec.pillars) {
      const arr = byPillar.get(pillar) ?? [];
      arr.push(d);
      byPillar.set(pillar, arr);
    }
  }
  // Always treat retired ids as owned by this run so they leave the cache.
  for (const id of RETIRED_INDICATOR_IDS) multisourceIds.add(id);
  // Empty byCountry = intentional retirement. Partial coverage (network blip on
  // one geo) must NOT delete sibling countries' existing series for that id.
  const emptyEmitIds = new Set(
    collected.filter((d) => d.byCountry.size === 0).map((d) => d.spec.id),
  );
  for (const id of RETIRED_INDICATOR_IDS) emptyEmitIds.add(id);
  const isMultisourceCite = (id: string) => msPrefixes.some((p) => id.startsWith(p + "-"));

  // 3. Walk parameter-cache cells, append/replace multi-source indicators.
  const newCitations = new Map<string, CitationRec>();
  // Catalog for rehydrating citation_ids that indicators still point at after a
  // prior prune (e.g. GIRAI 2024 rows kept for geos absent from the 2026 edition).
  const citeCatalog = new Map<string, CitationRec>();
  try {
    const prior = JSON.parse(await fs.readFile(CITATIONS, "utf8")) as CitationRec[];
    if (Array.isArray(prior)) {
      for (const c of prior) {
        if (c?.id) citeCatalog.set(c.id, c);
      }
    }
  } catch {
    /* empty catalog */
  }
  const files = (await fs.readdir(PCACHE)).filter((f) => f.endsWith(".json")).sort();
  // National cells that already carry each indicator. The LATAM mean is only
  // rewritten when this run still has every one of those members.
  const diskMembersByIndicator = new Map<string, Set<string>>();
  const iso3Roster = new Set<string>(ISO3_COUNTRIES);
  for (const f of files) {
    if (f.endsWith("__LATAM.json")) continue;
    let cell: any;
    try {
      cell = JSON.parse(await fs.readFile(path.join(PCACHE, f), "utf8"));
    } catch {
      continue;
    }
    const iso3: string = cell?.geography_iso;
    if (!iso3 || iso3 === "LATAM" || !iso3Roster.has(iso3)) continue;
    const indicators = cell?.payload?.indicators;
    if (!Array.isArray(indicators)) continue;
    for (const ind of indicators) {
      if (!ind?.id || !Array.isArray(ind.series) || ind.series.length === 0) continue;
      let members = diskMembersByIndicator.get(ind.id);
      if (!members) {
        members = new Set();
        diskMembersByIndicator.set(ind.id, members);
      }
      members.add(iso3);
    }
  }
  let cellsTouched = 0;
  let indicatorsWritten = 0;
  const perSource = new Map<string, number>();

  for (const f of files) {
    const fp = path.join(PCACHE, f);
    let cell: any;
    try {
      cell = JSON.parse(await fs.readFile(fp, "utf8"));
    } catch {
      continue;
    }
    const payload = cell.payload;
    if (!payload) continue;
    const paramSlug: string = cell.parameter_slug;
    const iso3: string = cell.geography_iso;
    const relevant = byPillar.get(paramSlug);
    if (!relevant?.length) continue;

    const existing: PayloadIndicator[] = Array.isArray(payload.indicators) ? payload.indicators : [];
    const appended: PayloadIndicator[] = [];
    const cellCites: CitationRec[] = [];

    for (const d of relevant) {
      let series: SeriesPoint[];
      if (iso3 === "LATAM") {
        const freshIsos = ISO3_COUNTRIES.filter(
          (iso) => (d.byCountry.get(iso)?.length ?? 0) > 0,
        );
        const disk = diskMembersByIndicator.get(d.spec.id);
        // Partial member set: keep the published aggregate. #1280 rewrote
        // unsdg_homicide from a 25-country mean (2024 = 20.01) to a 12-country
        // mean (2024 = 11.69) because the UN SDG adapter emits at >=8 countries.
        if (disk && !shouldRewriteLatamAggregate(freshIsos, [...disk])) continue;
        series = latamMean(d.byCountry);
      } else {
        series = d.byCountry.get(iso3) ?? [];
      }
      // Annual flows need a trend; a `snapshot` indicator is a stock counted once,
      // so one point IS its complete series. `minPoints` (gap-wave) and `snapshot`
      // (frontier wave) both lower the default of 2 — see IndicatorSpec.
      const minPoints = d.spec.snapshot ? 1 : (d.spec.minPoints ?? 2);
      if (series.length < minPoints) continue;
      const latest = series[series.length - 1];
      const isoKey = iso3.toLowerCase();
      const citationId = `${d.spec.citation_prefix}-${isoKey}-${latest.year}`;
      const url = bakedUrl(citationId, d.spec.source_url(iso3 === "LATAM" ? "BRA" : iso3, latest.year), d.spec);
      const geoLabel = COUNTRY_LABEL[iso3] ?? iso3;
      const sourceName =
        (d as IndicatorData & { sourceNameByCountry?: Map<string, string> }).sourceNameByCountry?.get(iso3)
        ?? d.spec.source_name;

      appended.push({
        id: d.spec.id,
        label: d.spec.label_es,
        unit: d.spec.unit,
        value: latest.value,
        delta_pct: deltaPct(series),
        series,
        citation_id: citationId,
        good_direction: d.spec.good_direction,
        coverage: iso3 === "LATAM" ? "derived" : "primary",
        source: sourceName,
        source_url: url,
        vintage_year: latest.year,
        provenance: "cited",
      });
      indicatorsWritten++;
      perSource.set(d.spec.source_key, (perSource.get(d.spec.source_key) ?? 0) + 1);

      const citeRec: CitationRec = {
        id: citationId,
        source: sourceName,
        // Separator is "·", not an em-dash. The platform-wide de-AI copy sweep
        // normalised every citation title once; this template was still emitting
        // em-dashes, so each re-ingest quietly undid the sweep for whatever
        // source it touched. Fix the generator, not the artifact.
        title:
          iso3 === "LATAM"
            ? `${d.spec.label_es} (${d.spec.label_en}) · América Latina y el Caribe (media de ${d.byCountry.size} países), ${latest.year}`
            : `${d.spec.label_es} (${d.spec.label_en}) · ${geoLabel}, ${latest.year}`,
        url,
        retrieved_at: REFRESH_AT,
        year: latest.year,
      };
      newCitations.set(citationId, citeRec);
      cellCites.push(citeRec);
    }

    if (!appended.length) continue;
    // Stable order. Refreshing one adapter must not reshuffle the cell: an
    // indicator that already exists is replaced IN PLACE, only genuinely new
    // ids are appended. The previous `[...kept, ...appended]` moved every
    // indicator the run touched to the end of the array, so a 6-cell vintage
    // advance landed as a ~400k-line diff across 260 files and the actual
    // change was unreviewable. Semantics are unchanged: an id this run owns
    // but produced no series for is still dropped (that deletion is what
    // scripts/freshness-guard.py exists to catch and repair).
    // When two adapters emit the same id (e.g. INEI cube 2014-2024 + curated
    // overlay 2022-2025), merge by year. The newer tip wins shared years and
    // supplies the citation; earlier years on the other series are kept.
    // Wholesale tip-year preference dropped 2014-2021. Last-write alone was
    // also wrong because OBSERVATORY runs after ALL_ADAPTERS.
    // Methodology breaks: a revised publisher series must replace the cell even
    // when its tip year is older (HCI+ 2015 for GUY/VEN vs frozen WDI HCI 2020;
    // Yale EPI 2026 zip with real observation years vs a prior edition-year stamp).
    // Do NOT splice vintages across methodologies.
    const FORCE_REPLACE_IDS = new Set([
      "hd_hci_lays", "hd_hci_hlos",
      "epi_pm25_exposure_score", "epi_ozone_exposure_score", "epi_no2_exposure_score",
      "epi_so2_exposure_score", "epi_lead_exposure_score", "epi_unsafe_water_score",
      "epi_ghg_intensity_growth_score", "epi_co2_growth_score", "epi_methane_growth_score",
      "epi_carbon_budget_score", "epi_wastewater_treated_score",
      "epi_controlled_solid_waste_score", "epi_waste_per_capita_score",
      "epi_species_protection_score", "epi_protected_human_land_score",
      "epi_terrestrial_biome_protection_score", "epi_nitrogen_management_score",
      "epi_pesticide_risk_score",
      // UN DESA modelled tips in the PAHO file equal the calendar year and are
      // projections — a re-ingest that caps at prior year must replace the cell
      // even though tip year goes backwards (2026 → 2025).
      "paho_family_planning_satisfied", "paho_modern_contraceptive_prevalence",
      // GCF flow: a prior ingest stored the running year as a full year. The
      // re-ingest stops at the last complete year and must replace the cell
      // even though the tip moves backwards (2026 -> 2025). delta_pct is then
      // computed only on complete years.
      "gcf_approved_funding_usd_m", "gcf_approved_projects",
    ]);
    const appendedById = new Map<string, PayloadIndicator>();
    for (const a of appended) {
      const prev = appendedById.get(a.id);
      if (!prev) {
        appendedById.set(a.id, a);
        continue;
      }
      if (FORCE_REPLACE_IDS.has(a.id)) {
        appendedById.set(
          a.id,
          indicatorTipYear(a) >= indicatorTipYear(prev) ? a : prev,
        );
        continue;
      }
      appendedById.set(a.id, mergeOverlayIndicator(prev, a));
    }
    const mergedIndicators: PayloadIndicator[] = [];
    for (const ind of existing) {
      if (emptyEmitIds.has(ind.id)) continue; // intentional retirement only
      const fresh = appendedById.get(ind.id);
      if (fresh) {
        // Methodology replacements swap the whole series. Everything else
        // merges by year: a newer tip wins shared years (and keeps its
        // citation); an older cube re-run fills gaps without downgrading
        // a newer curated tip already in the cell.
        mergedIndicators.push(
          FORCE_REPLACE_IDS.has(fresh.id) ? fresh : mergeOverlayIndicator(ind, fresh),
        );
        appendedById.delete(ind.id);
      } else {
        // Keep: either not in this run, or this geo was a partial miss.
        mergedIndicators.push(ind);
      }
    }
    payload.indicators = [...mergedIndicators, ...appendedById.values()];

    // Per-cell citations are what ParameterPage registers (src/components/
    // ParameterPage.tsx) — the chips resolve from here, so keep them in sync.
    // Same stable-order rule: a re-ingested citation keeps its slot. Multisource
    // cites this run did not emit are kept only when still referenced by a
    // merged indicator (partial miss); unreferenced ones are dropped.
    const existingCites: CitationRec[] = Array.isArray(payload.citations) ? payload.citations : [];
    const referencedCiteIds = (payload.indicators as PayloadIndicator[]).flatMap((ind) => {
      const ids: string[] = [];
      if (typeof ind.citation_id === "string" && ind.citation_id.length > 0) ids.push(ind.citation_id);
      for (const p of ind.series ?? []) {
        const cid = p.citation_id;
        if (typeof cid === "string" && cid.length > 0) ids.push(cid);
      }
      return ids;
    });
    for (const c of cellCites) citeCatalog.set(c.id, c);
    payload.citations = mergeCellCitations(
      existingCites,
      cellCites,
      referencedCiteIds,
      isMultisourceCite,
      citeCatalog,
    );
    await fs.writeFile(fp, JSON.stringify(cell) + "\n");
    cellsTouched++;
  }

  // 4. Optional Wayback archival (FUTUROS_WAYBACK=1) — soft-fail, rate-limited.
  // Runs after cells are drafted so we know every citation URL, then patches
  // both citations.json and already-written cell citation slots.
  if (process.env.FUTUROS_WAYBACK === "1" || process.env.FUTUROS_WAYBACK === "true") {
    const urls = [...newCitations.values()].map((c) => c.url).filter((u): u is string => !!u);
    const archived = await resolveWaybackBatch(urls, { delayMs: 800, limit: 60 });
    let hits = 0;
    for (const rec of newCitations.values()) {
      if (!rec.url) continue;
      const r = archived.get(rec.url);
      if (r?.archive_url) {
        rec.archive_url = r.archive_url;
        hits++;
      }
    }
    console.log(`[multisource] wayback · ${hits}/${urls.length} archive_url attached`);
    // Patch cell-local citations that were written without archive_url.
    if (hits > 0) {
      for (const f of files) {
        const fp = path.join(PCACHE, f);
        let cell: any;
        try {
          cell = JSON.parse(await fs.readFile(fp, "utf8"));
        } catch {
          continue;
        }
        const citesRaw = cell?.payload?.citations;
        if (!Array.isArray(citesRaw) || citesRaw.length === 0) continue;
        const cites = citesRaw as CitationRec[];
        let dirty = false;
        for (const c of cites) {
          const fresh = newCitations.get(c.id);
          if (fresh?.archive_url && c.archive_url !== fresh.archive_url) {
            c.archive_url = fresh.archive_url;
            dirty = true;
          }
        }
        if (dirty) await fs.writeFile(fp, JSON.stringify(cell) + "\n");
      }
    }
  }

  // 5. Merge new citations into citations.json (idempotent by id).
  let citations: CitationRec[] = [];
  try {
    citations = JSON.parse(await fs.readFile(CITATIONS, "utf8"));
  } catch {
    citations = [];
  }
  // Supersede only the geo-series this run rewrote (prefix + geo, strip year).
  // A scoped `--only=` that shares a citation_prefix (e.g. IPU overlay for PER)
  // must not wipe sibling countries' cites for the same prefix.
  const citeBase = (id: string): string | null => {
    const m = id.match(/^(.*)-(\d{4})$/);
    return m ? m[1]! : null;
  };
  const supersededBases = new Set(
    [...newCitations.keys()].map(citeBase).filter((b): b is string => !!b),
  );
  const citeIndex = new Map(
    citations
      .filter((c) => {
        const base = citeBase(c.id);
        if (base && supersededBases.has(base)) return false;
        return true;
      })
      .map((c) => [c.id, c] as const),
  );
  const preExisting = new Set(citations.map((c) => c.id));
  let citationsAdded = 0;
  let citationsUpdated = 0;
  for (const [id, rec] of newCitations) {
    if (preExisting.has(id)) citationsUpdated++;
    else citationsAdded++;
    citeIndex.set(id, rec);
  }
  await fs.writeFile(CITATIONS, JSON.stringify([...citeIndex.values()], null, 2) + "\n");

  // 5. Report.
  const sourceLines = [...perSource.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `| ${k} | ${n} |`)
    .join("\n");
  const adapterLines = collected
    .map((d) => `| ${d.spec.source_key} | \`${d.spec.id}\` | ${d.spec.pillars.join(", ")} | ${d.byCountry.size} |`)
    .join("\n");
  const md =
    `# Multi-source ingestion report\n\n` +
    `Generated: ${REFRESH_AT}\n\n` +
    `Appended **${indicatorsWritten}** indicator instances across **${cellsTouched}** ` +
    `parameter-cache cells from **${perSource.size}** non-World-Bank sources. ` +
    `Citations: +${citationsAdded} new, ${citationsUpdated} refreshed.\n\n` +
    `## Indicator instances written per source\n\n| Source | Instances |\n|---|--:|\n${sourceLines}\n\n` +
    `## Indicators ingested (country-series coverage)\n\n` +
    `| Source | Indicator | Pillar(s) | Countries |\n|---|---|---|--:|\n${adapterLines}\n`;
  await fs.mkdir(path.dirname(REPORT), { recursive: true });
  await fs.writeFile(REPORT, md);

  console.log(
    `[multisource] done · ${indicatorsWritten} indicators into ${cellsTouched} cells; ` +
    `+${citationsAdded} citations. Report: state/MULTISOURCE_INGEST.md`,
  );

  return {
    indicatorsWritten,
    cellsTouched,
    citationsAdded,
    citationsUpdated,
    perSource: Object.fromEntries(perSource),
    coverage: collected.map((d) => ({
      source_key: d.spec.source_key,
      id: d.spec.id,
      pillars: d.spec.pillars,
      countries: d.byCountry.size,
    })),
  };
}

if (import.meta.main) {
  runMultisource().catch((e) => {
    console.error("[multisource] fatal:", e);
    process.exit(1);
  });
}
