/**
 * EIA International Energy Statistics (INTL) · wave I, keyless mirror of the
 * key-gated EIA v2 API (EIA_API_KEY).
 *
 * Source: https://www.eia.gov/opendata/bulk/INTL.zip, EIA's own keyless bulk
 * file (manifest https://www.eia.gov/opendata/bulk/manifest.txt; INTL
 * last_updated 2026-09-21). ~24 MB zip holding INTL.txt, newline-delimited
 * JSON, one series per line: {series_id, name, units, geography,
 * last_updated, data: [[year, value], ...]}. series_id encodes
 * INTL.<productId>-<activityId>-<ISO3>-<unitId>.<freq>. Missing values are
 * strings ("NA", "--"); only finite numbers are kept.
 *
 * Overlap check (2026-09-30): origin/main already ingests INTL electricity net
 * generation (2-12) and renewable share (29-12 / 2-12) via adapterEIA in
 * scripts/sources/adapters.ts. This module adds only NON-overlapping series:
 *   eia_ies_energy_use_per_capita   47-33 MBTUPP   (24 geos; TTO absent)
 *   eia_ies_energy_intensity_ppp    47-34 TBTUUSDPP (24 geos; TTO absent)
 *   eia_ies_grid_losses_pct         2-9 / (2-12 + 2-3 - 2-4), same year, x100
 * Capacity (IRENA/Ember), CO2 per capita (OWID) and access (WDI) are covered
 * by other adapters and deliberately not duplicated.
 *
 * Considered and REJECTED 2026-09-30: energy self-sufficiency
 * (44-1 / 44-2 QBTU). INTL's QBTU production total omits Guyana's crude
 * (53-1 GUY = 617 kb/d in 2024 while 4415-1 GUY QBTU = 0), so the ratio reads
 * 0.5% for a net oil exporter. Not shipped until the aggregate is consistent.
 *
 * Parser guard: the bulk layout is stable but not versioned. If the file holds
 * no INTL series lines, or none of the three anchor series for any of our 25
 * geos, `assertIntlShape` throws; the adapter logs that loudly and returns []
 * (the ingest contract forbids throwing out of run()).
 *
 * Vintage floor: a country whose newest point is older than
 * `currentYear - STALE_AFTER_YEARS` is dropped, never back-filled.
 * License: US federal government work, public domain (17 U.S.C. §105).
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, ISO3_COUNTRIES, toSeries, unzipFindCsv,
} from "../../lib";
import { STALE_AFTER_YEARS } from "../../../../src/lib/vintage";
import {
  EIA_IES_FACETS, EIA_IES_KEY, eiaBrowserUrl, type EiaFacet,
} from "./eia-ies.meta";

export const EIA_INTL_ZIP = "https://www.eia.gov/opendata/bulk/INTL.zip";
export const EIA_SOURCE_NAME = "EIA · U.S. Energy Information Administration";
/** Series window floor used across the platform (series target 2000-present). */
export const EIA_IES_FIRST_YEAR = 2000;
const COUNTRY_FLOOR = 8;

const OURS = new Set<string>(ISO3_COUNTRIES);

/** `<productId>-<activityId>-<unitId>` for the series this module reads. */
export const WANTED = {
  perCapita: "47-33-MBTUPP",
  intensity: "47-34-TBTUUSDPP",
  losses: "2-9-BKWH",
  generation: "2-12-BKWH",
  imports: "2-3-BKWH",
  exports: "2-4-BKWH",
} as const;
const WANTED_SET = new Set<string>(Object.values(WANTED));
const WANTED_PREFIXES = [...new Set(Object.values(WANTED).map((k) => k.split("-").slice(0, 2).join("-")))]
  .map((pa) => `"series_id":"INTL.${pa}-`);

const SID_RE = /^INTL\.(\d+)-(\d+)-([A-Z]{3})-([A-Z]+)\.A$/;

/** series key → iso3 → year → value */
export type IntlTable = Map<string, Map<string, Map<number, number>>>;
export interface IntlParse { table: IntlTable; intlLines: number; matched: number }

/** Parse INTL.txt lines, keeping annual WANTED series for the 25 Futuros ISO3. */
export function parseIntlLines(lines: Iterable<string>): IntlParse {
  const table: IntlTable = new Map();
  let intlLines = 0;
  let matched = 0;
  for (const line of lines) {
    if (!line || !line.includes('"series_id":"INTL.')) continue;
    intlLines++;
    if (!WANTED_PREFIXES.some((p) => line.includes(p))) continue;
    let obj: any;
    try { obj = JSON.parse(line); } catch { continue; }
    const m = SID_RE.exec(String(obj?.series_id ?? ""));
    if (!m || !Array.isArray(obj?.data)) continue;
    const [, product, activity, iso3, unit] = m;
    const key = `${product}-${activity}-${unit}`;
    if (!WANTED_SET.has(key) || !OURS.has(iso3)) continue;
    const years = new Map<number, number>();
    for (const pt of obj.data) {
      if (!Array.isArray(pt)) continue;
      const year = Number.parseInt(String(pt[0]), 10);
      const v = pt[1];
      if (typeof v !== "number" || !Number.isFinite(v) || !Number.isFinite(year)) continue;
      if (year < EIA_IES_FIRST_YEAR) continue;
      years.set(year, v);
    }
    if (years.size === 0) continue;
    matched++;
    const byIso = table.get(key) ?? new Map<string, Map<number, number>>();
    byIso.set(iso3, years);
    table.set(key, byIso);
  }
  return { table, intlLines, matched };
}

/** Fail loudly if the bulk file no longer looks like INTL NDJSON. */
export function assertIntlShape(p: IntlParse): void {
  if (p.intlLines === 0) {
    throw new Error("[eia-ies] parser guard: no INTL series_id lines found; bulk layout changed");
  }
  const anchors = [WANTED.perCapita, WANTED.intensity, WANTED.losses];
  const empty = anchors.filter((k) => (p.table.get(k)?.size ?? 0) === 0);
  if (empty.length === anchors.length) {
    throw new Error(
      `[eia-ies] parser guard: ${p.intlLines} INTL lines but no anchor series (${anchors.join(", ")}) for any LAC geo; series ids changed`,
    );
  }
}

/** Drop a country whose newest point is older than the vintage floor. */
export function freshOnly(s: SeriesPoint[], nowYear: number): SeriesPoint[] {
  if (s.length === 0) return s;
  return s[s.length - 1].year >= nowYear - STALE_AFTER_YEARS ? s : [];
}

function seriesOf(table: IntlTable, key: string, nowYear: number): Map<string, SeriesPoint[]> {
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso, years] of table.get(key) ?? []) {
    const s = freshOnly(toSeries([...years].map(([year, value]) => ({ year, value }))), nowYear);
    if (s.length >= 2) out.set(iso, s);
  }
  return out;
}

/**
 * Distribution losses as % of available electricity, per year where all four
 * published series exist: loss / (net generation + imports - exports) x 100.
 * A year missing any component, a non-positive denominator or a share outside
 * [0, 100) is dropped (no imputation).
 */
export function lossesShare(table: IntlTable, nowYear: number): Map<string, SeriesPoint[]> {
  const out = new Map<string, SeriesPoint[]>();
  const L = table.get(WANTED.losses);
  if (!L) return out;
  for (const [iso, lossYears] of L) {
    const gen = table.get(WANTED.generation)?.get(iso);
    const imp = table.get(WANTED.imports)?.get(iso);
    const exp = table.get(WANTED.exports)?.get(iso);
    if (!gen || !imp || !exp) continue;
    const pts: Array<{ year: number; value: number | null }> = [];
    for (const [year, loss] of lossYears) {
      const g = gen.get(year), i = imp.get(year), e = exp.get(year);
      if (g == null || i == null || e == null) continue;
      const den = g + i - e;
      if (!(den > 0)) continue;
      const share = (loss / den) * 100;
      if (share >= 0 && share < 100) pts.push({ year, value: Math.round(share * 100) / 100 });
    }
    const s = freshOnly(toSeries(pts), nowYear);
    if (s.length >= 2) out.set(iso, s);
  }
  return out;
}

const urlFor = (f: EiaFacet) => (iso3: string) => eiaBrowserUrl(f, iso3);

export const EIA_IES_SPECS: Record<"perCapita" | "intensity" | "losses", IndicatorSpec> = {
  perCapita: {
    id: "eia_ies_energy_use_per_capita",
    label_es: "Consumo de energía primaria por habitante",
    label_en: "Primary energy consumption per person",
    unit: "millones de Btu por persona",
    good_direction: "neutral",
    pillars: ["infraestructura"],
    source_key: EIA_IES_KEY,
    source_name: EIA_SOURCE_NAME,
    citation_prefix: "eia-ies-epc",
    source_url: urlFor(EIA_IES_FACETS["eia-ies-epc"]),
  },
  intensity: {
    id: "eia_ies_energy_intensity_ppp",
    label_es: "Intensidad energética (consumo por unidad de PIB a PPA)",
    label_en: "Energy intensity (consumption per unit of GDP at PPP)",
    unit: "miles de Btu por USD a PPA",
    good_direction: "down",
    pillars: ["medio-ambiente-clima", "infraestructura"],
    source_key: EIA_IES_KEY,
    source_name: EIA_SOURCE_NAME,
    citation_prefix: "eia-ies-eint",
    source_url: urlFor(EIA_IES_FACETS["eia-ies-eint"]),
  },
  losses: {
    id: "eia_ies_grid_losses_pct",
    label_es: "Pérdidas de distribución eléctrica (% de la electricidad disponible)",
    label_en: "Electricity distribution losses (% of available electricity)",
    unit: "%",
    good_direction: "down",
    pillars: ["infraestructura"],
    source_key: EIA_IES_KEY,
    source_name: EIA_SOURCE_NAME,
    citation_prefix: "eia-ies-loss",
    source_url: urlFor(EIA_IES_FACETS["eia-ies-loss"]),
  },
};

/** Parsed table → indicators, enforcing the vintage floor and the 8-geo floor. */
export function buildEiaIesIndicators(table: IntlTable, nowYear: number): IndicatorData[] {
  const candidates: IndicatorData[] = [
    { spec: EIA_IES_SPECS.perCapita, byCountry: seriesOf(table, WANTED.perCapita, nowYear) },
    { spec: EIA_IES_SPECS.intensity, byCountry: seriesOf(table, WANTED.intensity, nowYear) },
    { spec: EIA_IES_SPECS.losses, byCountry: lossesShare(table, nowYear) },
  ];
  const out: IndicatorData[] = [];
  for (const c of candidates) {
    if (c.byCountry.size < COUNTRY_FLOOR) {
      console.warn(`[eia-ies] ${c.spec.id}: ${c.byCountry.size} geos < ${COUNTRY_FLOOR}, skipped`);
      continue;
    }
    out.push(c);
  }
  return out;
}

export const adapterEiaIes: Adapter = {
  name: "EIA International Energy Statistics (use, intensity, grid losses)",
  run: async () => {
    const raw = await fetchBuffer(EIA_INTL_ZIP, { timeoutMs: 180_000 });
    if (!raw) {
      console.warn("[eia-ies] INTL.zip fetch failed");
      return [];
    }
    let txt: Buffer | null = null;
    try {
      txt = unzipFindCsv(Buffer.from(raw), (n) => n.toLowerCase().endsWith(".txt"));
    } catch (e) {
      console.error(`[eia-ies] INTL.zip unzip failed: ${(e as Error).message}`);
      return [];
    }
    if (!txt) {
      console.error("[eia-ies] parser guard: INTL.zip holds no .txt member");
      return [];
    }
    const parsed = parseIntlLines(txt.toString("utf8").split("\n"));
    try {
      assertIntlShape(parsed);
    } catch (e) {
      console.error((e as Error).message);
      return [];
    }
    return buildEiaIesIndicators(parsed.table, new Date().getUTCFullYear());
  },
};
