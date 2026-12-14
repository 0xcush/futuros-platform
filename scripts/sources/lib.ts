/**
 * Multi-source ingestion — shared library.
 *
 * Futuros historically ingested ONLY the World Bank. This module is the
 * substrate for a pluggable, multi-source layer: each adapter (see
 * `adapters.ts`) returns normalized per-country time series that
 * `ingest-multisource.ts` appends to the existing parameter-cache cells as
 * additional, fully-cited indicators.
 *
 * Design rules:
 *   - Every value carries a real deep-link citation (no synthetic numbers).
 *   - Adapters are self-validating: an indicator is only emitted for the
 *     countries that actually returned data. Gaps are dropped, never faked.
 *   - Network is best-effort: a failed fetch yields an empty series, never a
 *     thrown ingest. The orchestrator reports coverage per source.
 *
 * As of 2026-06 this module is also the substrate for two further source kinds
 * beyond numeric series (see `DocumentAdapter`/`Provider` and `Signal` below):
 *   - documents: newspapers / search / RSS / official gazettes → cited cards.
 *   - signals:   structured, cited facts extracted from those documents.
 * All three kinds share the same honesty contract: real citation per item, gaps
 * dropped never faked, failure-isolated, idempotent.
 */

import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";

// ─── Geography ─────────────────────────────────────────────────────────────

/** The 25 ISO3 countries Futuros covers (matches refresh-from-live-apis.ts). */
export const ISO3_COUNTRIES = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
  "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
  "SLV", "SUR", "TTO", "URY", "VEN",
] as const;

export type Iso3 = (typeof ISO3_COUNTRIES)[number];

/** ISO3 → ISO2 (used by OpenAlex country_code and GitHub Innovation Graph). */
export const ISO3_TO_ISO2: Record<string, string> = {
  ARG: "AR", BLZ: "BZ", BOL: "BO", BRA: "BR", CHL: "CL", COL: "CO", CRI: "CR",
  CUB: "CU", DOM: "DO", ECU: "EC", GTM: "GT", GUY: "GY", HND: "HN", HTI: "HT",
  JAM: "JM", MEX: "MX", NIC: "NI", PAN: "PA", PER: "PE", PRY: "PY", SLV: "SV",
  SUR: "SR", TTO: "TT", URY: "UY", VEN: "VE",
};

/** ISO3 → UN M49 numeric code (used by the UN SDG Global Database API). */
export const ISO3_TO_M49: Record<string, string> = {
  ARG: "32", BLZ: "84", BOL: "68", BRA: "76", CHL: "152", COL: "170",
  CRI: "188", CUB: "192", DOM: "214", ECU: "218", GTM: "320", GUY: "328",
  HND: "340", HTI: "332", JAM: "388", MEX: "484", NIC: "558", PAN: "591",
  PER: "604", PRY: "600", SLV: "222", SUR: "740", TTO: "780", URY: "858",
  VEN: "862",
};

export const M49_TO_ISO3: Record<string, string> = Object.fromEntries(
  Object.entries(ISO3_TO_M49).map(([iso3, m49]) => [m49, iso3]),
);

export const ISO2_TO_ISO3: Record<string, string> = Object.fromEntries(
  Object.entries(ISO3_TO_ISO2).map(([iso3, iso2]) => [iso2, iso3]),
);

/**
 * ISO3 → FIPS 10-4 2-letter code. GDELT's `sourcecountry:` filter keys on FIPS,
 * NOT ISO2 (e.g. Chile is CI, not CL; Honduras is HO; Paraguay is PA but Panamá
 * is PM). Verified against the GDELT country lookup.
 */
export const ISO3_TO_FIPS: Record<string, string> = {
  ARG: "AR", BLZ: "BH", BOL: "BL", BRA: "BR", CHL: "CI", COL: "CO", CRI: "CS",
  CUB: "CU", DOM: "DR", ECU: "EC", GTM: "GT", GUY: "GY", HND: "HO", HTI: "HA",
  JAM: "JM", MEX: "MX", NIC: "NU", PAN: "PM", PER: "PE", PRY: "PA", SLV: "ES",
  SUR: "NS", TTO: "TD", URY: "UY", VEN: "VE",
};

// ─── Types ─────────────────────────────────────────────────────────────────

export interface SeriesPoint {
  year: number;
  value: number;
}

export interface IndicatorSpec {
  /** Unique indicator id, snake_case. Prefixed by source, e.g. "who_uhc_index". */
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  /** Parameter slugs this indicator is appended to. */
  pillars: string[];
  /** Registry SourceKey (must exist in src/lib/source-registry.ts). */
  source_key: string;
  /** Human-readable source name shown on the indicator tile. */
  source_name: string;
  /** citation_id prefix; final id is `${prefix}-${iso3}-${year}`. */
  citation_prefix: string;
  /** Resolve a per-country deep link to the primary source. */
  /** Optional year so query-API deep links match the counted vintage. */
  source_url: (iso3: string, year?: number) => string;
  /**
   * Minimum non-null series points required before ingest writes the cell
   * (default 2). Cross-sectional / single-edition indices (e.g. Global Data
   * Barometer 2024) set this to 1 — inventing a prior year is not allowed.
   */
  minPoints?: number;
  /**
   * `true` when ONE observation is the complete, honest series — a stock counted
   * at retrieval time (research reactors operating today, radiotherapy centres
   * on record, mapped ground stations) rather than an annual flow.
   *
   * `ingest-multisource.ts` otherwise requires >= 2 points per country, a guard
   * written for annual World-Bank-shaped flows. Applied to a snapshot it deletes
   * the value entirely and the run still prints success — the frontier wave lost
   * whole indicators (IAEA CNPP/RRDB/DIRAC, ROR, DOAJ, ORCID, GPPD, Aqueduct,
   * Global Solar Atlas, NASA CMR) to it before this flag existed. Setting it does
   * NOT invent a second point; it says a one-point series is the truth.
   * Equivalent to `minPoints: 1` when set.
   */
  snapshot?: boolean;
}

export interface IndicatorData {
  spec: IndicatorSpec;
  /** iso3 → ascending, null-free series. */
  byCountry: Map<string, SeriesPoint[]>;
}

export type Adapter = {
  name: string;
  run: () => Promise<IndicatorData[]>;
};

// ─── HTTP + parsing helpers ──────────────────────────────────────────────────

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0 Safari/537.36 FuturosIngest/1.0";

export async function fetchJson<T = any>(
  url: string,
  opts: { retries?: number; timeoutMs?: number } = {},
): Promise<T | null> {
  const { retries = 2, timeoutMs = 30_000 } = opts;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": UA },
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        if (attempt === retries) {
          console.warn(`  [http] ${res.status} ${url.slice(0, 90)}`);
          return null;
        }
        await sleep(400 * (attempt + 1));
        continue;
      }
      return (await res.json()) as T;
    } catch (e) {
      clearTimeout(timer);
      if (attempt === retries) {
        console.warn(`  [http] failed ${url.slice(0, 90)}: ${(e as Error).message}`);
        return null;
      }
      await sleep(400 * (attempt + 1));
    }
  }
  return null;
}

/**
 * A plain-browser UA with no product suffix. Some SDMX/stat endpoints (notably
 * ILOSTAT's rplumber and UNCTAD bulk) return empty bodies to a UA they don't
 * recognize as a browser; pass `ua: BROWSER_UA` for those.
 */
export const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0 Safari/537.36";

export async function fetchText(
  url: string,
  opts: { retries?: number; timeoutMs?: number; ua?: string } = {},
): Promise<string | null> {
  const { retries = 2, timeoutMs = 60_000, ua = UA } = opts;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { headers: { "User-Agent": ua }, signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) {
        if (attempt === retries) return null;
        await sleep(500 * (attempt + 1));
        continue;
      }
      return await res.text();
    } catch (e) {
      clearTimeout(timer);
      if (attempt === retries) {
        console.warn(`  [http] text failed ${url.slice(0, 90)}: ${(e as Error).message}`);
        return null;
      }
      await sleep(500 * (attempt + 1));
    }
  }
  return null;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Minimal RFC-4180-ish CSV parser (handles quoted fields + embedded commas). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field); field = "";
    } else if (c === "\n") {
      row.push(field); field = "";
      rows.push(row); row = [];
    } else if (c === "\r") {
      // skip
    } else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const header = rows[0];
  const out: Record<string, string>[] = [];
  for (let r = 1; r < rows.length; r++) {
    if (rows[r].length === 1 && rows[r][0] === "") continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < header.length; c++) obj[header[c]] = rows[r][c] ?? "";
    out.push(obj);
  }
  return out;
}

/** Collapse raw {year,value} points into an ascending, deduped, finite series. */
export function toSeries(points: Array<{ year: number; value: number | null }>): SeriesPoint[] {
  const byYear = new Map<number, number>();
  for (const p of points) {
    if (p.value == null || !Number.isFinite(p.value) || !Number.isFinite(p.year)) continue;
    byYear.set(p.year, p.value);
  }
  return [...byYear.entries()]
    .map(([year, value]) => ({ year, value }))
    .sort((a, b) => a.year - b.year);
}

/** delta vs mean of the prior 3 observations (matches refresh-from-live-apis.ts). */
export function deltaPct(series: SeriesPoint[]): number {
  if (series.length < 2) return 0;
  const a = series[series.length - 1].value;
  const baselineCount = Math.min(3, series.length - 1);
  const baseAvg =
    series.slice(-baselineCount - 1, -1).reduce((acc, s) => acc + s.value, 0) / baselineCount;
  if (!baseAvg) return 0;
  return ((a - baseAvg) / Math.abs(baseAvg)) * 100;
}

/** Bounded-concurrency map. */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const i = cursor++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Build a LATAM regional mean series from a per-country map (>=5 countries/yr). */
export function latamMean(byCountry: Map<string, SeriesPoint[]>): SeriesPoint[] {
  const byYear = new Map<number, number[]>();
  for (const iso of ISO3_COUNTRIES) {
    for (const p of byCountry.get(iso) ?? []) {
      const arr = byYear.get(p.year) ?? [];
      arr.push(p.value);
      byYear.set(p.year, arr);
    }
  }
  return [...byYear.entries()]
    .filter(([, vals]) => vals.length >= 5)
    .map(([year, vals]) => ({ year, value: vals.reduce((a, b) => a + b, 0) / vals.length }))
    .sort((a, b) => a.year - b.year);
}

/** Fetch raw bytes (for bulk CSV/XLSX/ZIP sources). Mirrors fetchText. */
export async function fetchBuffer(
  url: string,
  opts: { retries?: number; timeoutMs?: number } = {},
): Promise<ArrayBuffer | null> {
  const { retries = 2, timeoutMs = 120_000 } = opts;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA }, signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) {
        if (attempt === retries) {
          console.warn(`  [http] buffer ${res.status} ${url.slice(0, 90)}`);
          return null;
        }
        await sleep(500 * (attempt + 1));
        continue;
      }
      return await res.arrayBuffer();
    } catch (e) {
      clearTimeout(timer);
      if (attempt === retries) {
        console.warn(`  [http] buffer failed ${url.slice(0, 90)}: ${(e as Error).message}`);
        return null;
      }
      await sleep(500 * (attempt + 1));
    }
  }
  return null;
}

/** Stable short hash for building deterministic ids. */
export function sha1(s: string): string {
  return createHash("sha1").update(s).digest("hex");
}

/**
 * Read one member out of an in-memory ZIP without a dependency.
 *
 * Walks the central directory and inflates a single entry, so a 16 MB archive
 * whose inner CSV is 200 MB never has to be written to disk or fully expanded.
 * Default pick is the first `.csv`; pass `pick` to choose among several members
 * (FAOSTAT bundles AreaCodes/ItemCodes/Flags CSVs beside the data one) or to
 * take a non-CSV member. Returns null for a truncated or unsupported archive —
 * never throws, per the ingestion honesty contract.
 */
export function unzipFindCsv(buf: Buffer, pick?: (name: string) => boolean): Buffer | null {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const cdCount = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < cdCount; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    // Default: first .csv. A `pick` predicate takes full control of selection —
    // used to choose one CSV among several (FAOSTAT zips bundle a data CSV with
    // AreaCodes/ItemCodes/Flags CSVs) or a non-CSV member (EIA bulk INTL.txt).
    if (pick ? pick(name) : name.toLowerCase().endsWith(".csv")) {
      if (buf.readUInt32LE(localOff) !== 0x04034b50) return null;
      const lhNameLen = buf.readUInt16LE(localOff + 26);
      const lhExtraLen = buf.readUInt16LE(localOff + 28);
      const dataStart = localOff + 30 + lhNameLen + lhExtraLen;
      const comp = buf.subarray(dataStart, dataStart + compSize);
      return method === 0 ? Buffer.from(comp) : method === 8 ? inflateRawSync(comp) : null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

// ─── Generic SDMX-CSV engine (ILOSTAT / IMF / OECD / UNICEF / BIS / UNdata) ───
//
// SDMX is one wire format; an adapter that takes {agency, flow, key, dimFilters}
// from a registry record covers ~8 institutions through config alone (see
// DATA_1000X_PLAN.md §3). SDMX-CSV is self-describing: every dimension is a named
// column, so we filter to the "total" member (e.g. SEX=SEX_T) by column name,
// regardless of the flow's key order. One IndicatorData per flow.

export interface SdmxFlowSpec {
  /** Indicator metadata (source_url is supplied by `deepLink`). */
  spec: Omit<IndicatorSpec, "source_url">;
  agency: string;          // e.g. "ILO"
  flow: string;            // e.g. "DF_UNE_DEAP_SEX_AGE_RT"
  version?: string;        // default "1.0"
  /** SDMX key for one country, REF_AREA first + freq + wildcards, e.g. "ARG.A...". */
  key: (iso3: string) => string;
  /** Column → accepted member codes. A row is kept only if every listed column matches. */
  dimFilters?: Record<string, string[]>;
  startPeriod?: number;    // default 2000
  /** Per-country citation deep link (the exact primary record). */
  deepLink: (iso3: string) => string;
  /** Minimum country coverage to emit the indicator (default 8). */
  minCountries?: number;
  /**
   * REF_AREA's own code for this country, when the flow codes it in something
   * other than ISO3 (e.g. BIS WS_CBPOL uses ISO2: "BR", not "BRA"). Defaults
   * to the loop's iso3, matching every institution wired so far (ILOSTAT,
   * UNICEF, OECD) whose REF_AREA member IS the iso3 code.
   */
  refAreaCode?: (iso3: string) => string;
  /**
   * Drop a row before it is aggregated to a year. TIME_PERIOD is the raw
   * SDMX period ("YYYY", "YYYY-MM", "YYYY-Qn"). Used when a series is
   * discontinued mid-year and later months must not become the annual point.
   */
  keepPeriod?: (iso3: string, timePeriod: string) => boolean;
  /**
   * When false (default), only a bare "YYYY" period is kept. `parseInt`
   * would otherwise turn "2026-07" into year 2026 and publish a partial
   * year as a full one. Monthly end-of-period flows (BIS policy rates)
   * set this true.
   */
  allowSubannual?: boolean;
}

/**
 * Build an Adapter from a list of SDMX flows on one base endpoint. Fetches each
 * flow per-country (bounded concurrency), filters to the total dimension members,
 * and returns one IndicatorData per flow. Failure-isolated: a dead flow/country
 * yields no series for that slot, never a throw. Self-validating on coverage.
 */
export function makeSdmxAdapter(opts: {
  name: string;
  base: string;            // e.g. "https://sdmx.ilo.org/rest/data"
  flows: SdmxFlowSpec[];
  ua?: string;             // ILOSTAT needs BROWSER_UA
  concurrency?: number;    // per-country fetch concurrency (default 6)
  format?: string;         // SDMX-CSV query value: "csv" (ILO/UNICEF) | "csvfile" (OECD)
}): Adapter {
  const { name, base, flows, ua, concurrency = 6, format = "csv" } = opts;
  return {
    name,
    run: async () => {
      const out: IndicatorData[] = [];
      for (const f of flows) {
        const version = f.version ?? "1.0";
        const start = f.startPeriod ?? 2000;
        const byCountry = new Map<string, SeriesPoint[]>();

        await mapLimit(ISO3_COUNTRIES as readonly string[] as string[], concurrency, async (iso3) => {
          const url =
            `${base}/${f.agency},${f.flow},${version}/${f.key(iso3)}` +
            `?format=${format}&startPeriod=${start}`;
          const csv = await fetchText(url, { ua, timeoutMs: 60_000 });
          if (!csv) return;
          const rows = parseCsv(csv);
          if (!rows.length) return;
          const points: Array<{ year: number; value: number | null }> = [];
          const refArea = f.refAreaCode ? f.refAreaCode(iso3) : iso3;
          for (const r of rows) {
            if (r.REF_AREA && r.REF_AREA !== refArea) continue;
            let ok = true;
            if (f.dimFilters) {
              for (const [col, accepted] of Object.entries(f.dimFilters)) {
                if (!accepted.includes(r[col])) { ok = false; break; }
              }
            }
            if (!ok) continue;
            const tp = r.TIME_PERIOD ?? "";
            if (!f.allowSubannual && !/^\d{4}$/.test(tp)) continue;
            if (f.keepPeriod && !f.keepPeriod(iso3, tp)) continue;
            const year = parseInt(tp, 10);
            const value = r.OBS_VALUE === "" || r.OBS_VALUE == null ? null : Number(r.OBS_VALUE);
            points.push({ year, value });
          }
          const series = toSeries(points);
          if (series.length >= 2) byCountry.set(iso3, series);
        });

        const min = f.minCountries ?? 8;
        if (byCountry.size >= min) {
          out.push({ spec: { ...f.spec, source_url: f.deepLink }, byCountry });
        } else {
          console.warn(`  [${name}] ${f.flow}: only ${byCountry.size} countries — skipped`);
        }
      }
      return out;
    },
  };
}

// ─── Generic DBnomics meta-engine (IMF / UNCTAD / WTO / CEPII / BIS / …) ─────
//
// DBnomics is a meta-source: one open JSON API over ~93 providers, each series
// addressable by a stable URL — ideal for the citation layer. One mask call
// returns every country for an indicator. We use it as the reliable transport
// for providers that block datacenter IPs directly (IMF Akamai, UNCTAD WAF).
// The /series endpoint returns `docs[]` with parallel `period`/`value` arrays
// only when `?observations=1` is set; missing values arrive as the string "NA".

export interface DbnomicsSeriesSpec {
  spec: Omit<IndicatorSpec, "source_url">;
  provider: string;        // "IMF"
  dataset: string;         // "WEO:latest"
  indicator: string;       // "NGDP_RPCH" — the non-country dimension(s) of the mask
  /** Build the SDMX mask. Default: `${isos.join("+")}.${indicator}` (country-first). */
  mask?: (isos: string[], indicator: string) => string;
  /** Extract ISO3 from a returned series_code. Default: first dot-segment, uppercased. */
  isoFromCode?: (code: string) => string;
  /** Per-country citation deep link (the exact reproducible record). */
  deepLink: (iso3: string) => string;
  minCountries?: number;
}

export function makeDbnomicsAdapter(opts: {
  name: string;
  base?: string;           // default https://api.db.nomics.world/v22
  specs: DbnomicsSeriesSpec[];
  ua?: string;
}): Adapter {
  const { name, specs, ua } = opts;
  const base = opts.base ?? "https://api.db.nomics.world/v22";
  const isos = [...ISO3_COUNTRIES];
  return {
    name,
    run: async () => {
      const out: IndicatorData[] = [];
      for (const s of specs) {
        const mask = (s.mask ?? ((a, ind) => `${a.join("+")}.${ind}`))(isos, s.indicator);
        const isoOf = s.isoFromCode ?? ((code: string) => (code.split(".")[0] ?? "").toUpperCase());
        const url = `${base}/series/${s.provider}/${s.dataset}/${encodeURIComponent(mask)}?observations=1`;
        const json = await fetchJson<{ series?: { docs?: any[] } }>(url, { ua, timeoutMs: 60_000 } as any);
        const docs = json?.series?.docs;
        if (!docs?.length) {
          console.warn(`  [${name}] ${s.provider}/${s.dataset}/${s.indicator}: no docs — skipped`);
          continue;
        }
        const byCountry = new Map<string, SeriesPoint[]>();
        for (const doc of docs) {
          const iso = isoOf(String(doc.series_code ?? ""));
          if (!(ISO3_COUNTRIES as readonly string[]).includes(iso)) continue;
          const periods: any[] = doc.period ?? [];
          const values: any[] = doc.value ?? [];
          const pts: Array<{ year: number; value: number | null }> = [];
          for (let i = 0; i < periods.length; i++) {
            const year = parseInt(String(periods[i]), 10);
            const raw = values[i];
            const value = raw == null || raw === "NA" ? null : Number(raw);
            pts.push({ year, value });
          }
          const series = toSeries(pts);
          if (series.length >= 2) byCountry.set(iso, series);
        }
        const min = s.minCountries ?? 8;
        if (byCountry.size >= min) {
          out.push({ spec: { ...s.spec, source_url: s.deepLink }, byCountry });
        } else {
          console.warn(`  [${name}] ${s.indicator}: only ${byCountry.size} countries — skipped`);
        }
      }
      return out;
    },
  };
}

// ─── Document layer (newspapers / search / RSS / gazettes) ───────────────────
//
// A second source kind alongside numeric series. A `Provider` answers one
// (topic, country, window) query with normalized documents; a `DocumentAdapter`
// fans a query across providers, merges + dedups + tier-ranks them. Output lands
// in public/data/documents/<param>__<iso>.json (snippet+link ONLY — never the
// full article body).

export type SourceTier = "primary" | "secondary" | "curated";
export type ProviderKey = "gdelt" | "exa" | "rss" | "gazette" | (string & {});
export type DocLang = "es" | "en" | "pt";

export interface DocumentItem {
  /** Stable: `${provider}-${sha1(normalizedUrl).slice(0,12)}`. */
  id: string;
  title: string;
  source: string;          // outlet name or hostname
  source_tier: SourceTier; // drives ranking + which source tile renders
  provider: ProviderKey;
  date: string;            // ISO; "" if unknown
  snippet: string;         // snippet ONLY, capped — never full body
  url: string;
  parameter: string;       // ParameterSlug
  geography_id: string;    // iso3 or "LATAM"
  lang: DocLang;
  entities?: string[];     // optional hints reused by bake-signals
}

export interface DocumentData {
  parameter: string;
  geography_id: string;
  items: DocumentItem[];   // merged + deduped + tier-ranked across providers
}

export interface DocumentQuery {
  parameter: string;       // ParameterSlug
  geography_id: string;    // iso3
  country_es: string;      // "México"
  country_en: string;      // "Mexico"
  daysBack: number;
}

export interface Provider {
  key: ProviderKey;
  /** Map an article URL/domain to a source tier (default "secondary"). */
  tierFor: (url: string) => SourceTier;
  /** Env-gated; a provider missing its key returns false ⇒ skipped, not failed. */
  enabled: () => boolean;
  /** Dead provider ⇒ [], never throws. */
  fetch: (q: DocumentQuery) => Promise<DocumentItem[]>;
}

export interface DocumentAdapter {
  name: string;
  providers: Provider[];
  run: (queries: DocumentQuery[]) => Promise<DocumentData[]>;
}

const SNIPPET_MAX = 280;
const TIER_RANK: Record<SourceTier, number> = { primary: 0, secondary: 1, curated: 2 };

/** Cap and clean a snippet so we never persist a full article body. */
export function cleanSnippet(s: string | undefined | null): string {
  if (!s) return "";
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > SNIPPET_MAX ? t.slice(0, SNIPPET_MAX - 1).trimEnd() + "…" : t;
}

/** Normalize a URL for dedup: drop scheme, www, tracking params, trailing slash. */
export function normalizeUrl(u: string): string {
  try {
    const url = new URL(u);
    url.hash = "";
    for (const k of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|ref|ref_src|mc_|igs|cmpid)/i.test(k)) url.searchParams.delete(k);
    }
    let s = `${url.hostname.replace(/^www\./, "")}${url.pathname}`.toLowerCase();
    s = s.replace(/\/+$/, "");
    const q = url.searchParams.toString();
    return q ? `${s}?${q}` : s;
  } catch {
    return (u || "").trim().toLowerCase();
  }
}

function titleTokens(t: string): Set<string> {
  return new Set(
    t
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9 ]+/gi, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2),
  );
}

/** Token Jaccard over normalized title words (0..1). */
export function titleSimilarity(a: string, b: string): number {
  const ta = titleTokens(a);
  const tb = titleTokens(b);
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const w of ta) if (tb.has(w)) inter++;
  return inter / (ta.size + tb.size - inter);
}

/**
 * Merge per-provider documents: dedup by normalized URL, then collapse
 * near-duplicate titles (Jaccard ≥ threshold), keeping the highest tier then
 * the freshest item. Deterministic ordering (tier, date desc, longer snippet).
 */
export function mergeDocuments(
  perProvider: DocumentItem[][],
  opts: { titleThreshold?: number } = {},
): DocumentItem[] {
  const threshold = opts.titleThreshold ?? 0.82;
  const flat = perProvider.flat();

  // 1. URL dedup — keep the best per normalized URL.
  const byUrl = new Map<string, DocumentItem>();
  for (const it of flat) {
    const key = normalizeUrl(it.url);
    const prev = byUrl.get(key);
    if (!prev || better(it, prev)) byUrl.set(key, it);
  }

  // 2. Title-similarity collapse across the survivors.
  const survivors: DocumentItem[] = [];
  for (const it of byUrl.values()) {
    const dup = survivors.findIndex((s) => titleSimilarity(s.title, it.title) >= threshold);
    if (dup === -1) survivors.push(it);
    else if (better(it, survivors[dup])) survivors[dup] = it;
  }

  // 3. Deterministic ranking.
  survivors.sort((a, b) => {
    const tr = TIER_RANK[a.source_tier] - TIER_RANK[b.source_tier];
    if (tr !== 0) return tr;
    const d = (b.date || "").localeCompare(a.date || "");
    if (d !== 0) return d;
    return b.snippet.length - a.snippet.length;
  });
  return survivors;
}

function better(a: DocumentItem, b: DocumentItem): boolean {
  const tr = TIER_RANK[a.source_tier] - TIER_RANK[b.source_tier];
  if (tr !== 0) return tr < 0;
  const d = (a.date || "").localeCompare(b.date || "");
  if (d !== 0) return d > 0;
  return a.snippet.length > b.snippet.length;
}

/** Light language detection; falls back to the provided default (usually by country). */
export function detectLang(text: string, fallback: DocLang = "es"): DocLang {
  const t = (text || "").toLowerCase();
  if (!t) return fallback;
  // Portuguese-distinctive markers.
  if (/\b(não|são|também|ção|governo|saúde|está|açõ|português)\b/.test(t) || /[ãõ]/.test(t)) return "pt";
  // Spanish-distinctive markers.
  if (/\b(el|la|los|las|según|años|niñez|está|gobierno|salud)\b/.test(t) || /[ñ¿¡]/.test(t)) return "es";
  // English fallback heuristic.
  if (/\b(the|and|of|government|health|according)\b/.test(t)) return "en";
  return fallback;
}

/**
 * Default DocumentAdapter: for each query, fan across enabled providers (bounded
 * concurrency), merge/dedup/rank, and return the top `limit` items. One
 * DocumentData per input query (items may be empty). Failure-isolated per
 * provider — a provider that throws contributes [].
 */
export function makeDocumentAdapter(
  providers: Provider[],
  opts: {
    name?: string;
    limit?: number;
    providerConcurrency?: number;
    queryConcurrency?: number;
    onQuery?: (d: DocumentData) => void;
  } = {},
): DocumentAdapter {
  const limit = opts.limit ?? 12;
  const conc = opts.providerConcurrency ?? 4;
  const queryConc = opts.queryConcurrency ?? 4;
  return {
    name: opts.name ?? "documents",
    providers,
    run: async (queries) => {
      const active = providers.filter((p) => p.enabled());
      return mapLimit(queries, queryConc, async (q) => {
        const perProvider = await mapLimit(active, conc, async (p) => {
          try {
            return await p.fetch(q);
          } catch (e) {
            console.warn(`  [doc:${p.key}] ${q.parameter}/${q.geography_id} threw: ${(e as Error).message}`);
            return [] as DocumentItem[];
          }
        });
        const items = mergeDocuments(perProvider).slice(0, limit);
        const data: DocumentData = { parameter: q.parameter, geography_id: q.geography_id, items };
        opts.onQuery?.(data);
        return data;
      });
    },
  };
}

// ─── Signal layer (structured facts extracted from documents) ────────────────
//
// A third source kind: bake-signals.ts runs an LLM pass over documents and emits
// cited, structured facts. HONESTY: a `figure` must be a verbatim substring of
// the source document's snippet; `source_url` must be one of the provided
// document URLs. Enforced by the bake's post-write validation AND check-signals.

export type SignalType =
  | "policy_announcement"
  | "funding"
  | "incident"
  | "milestone"
  | "risk"
  | "contradiction"
  // Deterministic earth-observation lane (bake-earthobs-signals.ts). NEVER a
  // valid LLM output: bake-signals' VALID_TYPES excludes it, so a model can't
  // mint one. See earthObsSignalViolation below for its honesty gate.
  | "earth_obs";

export interface Signal {
  /** `sig-${sha1(source_url+claim_en).slice(0,12)}`. */
  id: string;
  type: SignalType;
  claim_es: string;
  claim_en: string;
  figure?: string;        // MUST be a verbatim substring of the source snippet
  date: string;           // ISO
  geography_id: string;   // iso3 or "LATAM"
  parameter: string;      // ParameterSlug
  source_url: string;     // LLM lane: one of the provided document URLs; earth_obs: the exact API GET
  source_name: string;
  confidence: number;     // 0..1
  extracted_at: string;   // ISO run timestamp
  doc_id: string;         // provenance: the DocumentItem.id it came from
}

export interface SignalData {
  parameter: string;
  geography_id: string;
  signals: Signal[];
}

// ─── Deterministic earth-observation signals (type "earth_obs") ──────────────
//
// bake-earthobs-signals.ts fetches machine-readable earth-observation feeds
// (Climate TRACE, INPE DETER/PRODES) and emits signals deterministically — no
// LLM anywhere in the path. These signals cite the upstream API GET / dataset
// permalink directly instead of a documents/ sibling, so check-signals.ts,
// prune-stale-signals.ts and bake-signals' merge/orphan passes EXEMPT them
// from the document-provenance rule and hold them to the structural gate
// below instead. The six LLM types keep their document rule byte-for-byte.

/** Hosts a deterministic earth_obs signal may cite. Exactly the hosts the
 *  generator emits, nothing more — Zenodo/DOI stay out on purpose (Zenodo
 *  hosts arbitrary user uploads, so allowing it would let a hand-edit cite a
 *  self-published record; the Zenodo DOI is the license-of-record in the docs,
 *  not a permitted source_url). */
export const EARTH_OBS_SIGNAL_HOSTS: readonly string[] = [
  "api.climatetrace.org",
  "terrabrasilis.dpi.inpe.br",
];

/** The only cell earth_obs signals may live in, and the only source labels the
 *  generator emits — both pinned by the gate so a hand-edit can't smuggle an
 *  earth_obs signal into another cell or under an invented source label. */
export const EARTH_OBS_PARAMETER = "medio-ambiente-clima";
export const EARTH_OBS_SIGNAL_SOURCES = [
  "Climate TRACE",
  "INPE / DETER",
  "INPE / PRODES",
] as const;

/**
 * A source label the generator is allowed to emit, as a literal union.
 *
 * Exists so `EARTH_OBS_MAX_AGE_DAYS` can be keyed by it: adding a source to the
 * allowlist above without giving it a cadence cap is then a typecheck failure,
 * not a silent inheritance of the default. See that constant for why the
 * default is the wrong answer for an annual source.
 */
export type EarthObsSource = (typeof EARTH_OBS_SIGNAL_SOURCES)[number];

/**
 * Structural honesty gate for one earth_obs signal. Returns the violation
 * reason, or null when the signal is valid:
 *   (a) source_url is https on an allowlisted earth-obs host;
 *   (b) parameter is the climate cell and source_name a known earth-obs label;
 *   (c) date is a full ISO day (YYYY-MM-DD);
 *   (d) `figure`, if present, is a verbatim (whitespace/case-folded) substring
 *       of claim_es — the deterministic analog of "figure verbatim in the
 *       source snippet" — and its digit sequence also appears in claim_en /
 *       claim_pt, so no language can restate a different number.
 * The gate pins structure and binding, not upstream truth — truth comes from
 * the deterministic generator (bake-earthobs-signals.ts), which self-gates
 * every signal it emits; anything hand-edited outside this shape fails the
 * build. Shared by check-signals.ts (build gate) and prune-stale-signals.ts.
 */
export function earthObsSignalViolation(s: {
  source_url?: unknown;
  figure?: unknown;
  claim_es?: unknown;
  claim_en?: unknown;
  claim_pt?: unknown;
  date?: unknown;
  parameter?: unknown;
  source_name?: unknown;
}): string | null {
  const url = String(s.source_url ?? "");
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return `source_url is not a URL: "${url}"`;
  }
  if (!url.startsWith("https:")) return "source_url must be https";
  if (!EARTH_OBS_SIGNAL_HOSTS.includes(host)) {
    return `source_url host "${host}" is not an allowlisted earth-obs source`;
  }
  if (String(s.parameter ?? "") !== EARTH_OBS_PARAMETER) {
    return `parameter "${String(s.parameter ?? "")}" is not ${EARTH_OBS_PARAMETER}`;
  }
  if (
    !(EARTH_OBS_SIGNAL_SOURCES as readonly string[]).includes(
      String(s.source_name ?? ""),
    )
  ) {
    return `source_name "${String(s.source_name ?? "")}" is not a known earth-obs source`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s.date ?? ""))) {
    return `date "${String(s.date ?? "")}" is not YYYY-MM-DD`;
  }
  if (s.figure != null && String(s.figure).trim()) {
    const fold = (x: string) => x.replace(/\s+/g, " ").trim().toLowerCase();
    if (!fold(String(s.claim_es ?? "")).includes(fold(String(s.figure)))) {
      return `figure "${String(s.figure)}" not verbatim in claim_es`;
    }
    // ES/EN/PT restate the same value with different separators; comparing
    // digit sequences catches a translation that states a different number.
    const digits = String(s.figure).replace(/\D/g, "");
    for (const k of ["claim_en", "claim_pt"] as const) {
      const claim = s[k];
      if (digits && claim != null && String(claim).trim() && !String(claim).replace(/\D/g, "").includes(digits)) {
        return `figure digits "${digits}" not present in ${k}`;
      }
    }
  }
  return null;
}

/**
 * Age cap per earth-obs source, in days. The structural gate above is
 * deliberately time-free (check-signals runs it at build time, and a build must
 * not go red because data aged while nobody touched it); staleness is enforced
 * by prune-stale-signals.ts instead, which is where the LLM lane's 365-day
 * document window is enforced too.
 *
 * The cap is per source because the caps are the sources' own cadences, not a
 * house number. A single flat cap cannot work here: on 2026-09-08 the CURRENT
 * PRODES signal (`date` 2025-07-31) was already 404 days old, so a flat ~400-day
 * cap would have deleted live, correct data on its first run.
 *
 *  - Climate TRACE (monthly): the generator itself searches back only 8 months
 *    for a published month, so a signal past a full year is older than anything
 *    the generator would accept as "latest".
 *  - INPE / DETER (monthly, near-real-time alerts): same reasoning.
 *  - INPE / PRODES (annual): `date` is the reference period's END (Jul 31), and
 *    the consolidated rate publishes ~Nov, ~3.5 months later, then stands until
 *    its successor lands ~12 months after that. A current PRODES signal is
 *    therefore legitimately ~16 months old just before it is superseded; 550
 *    days (~18 months) clears that with slack instead of pruning valid data.
 */
export const EARTH_OBS_MAX_AGE_DAYS: Readonly<Record<EarthObsSource, number>> = {
  "Climate TRACE": 365,
  "INPE / DETER": 365,
  "INPE / PRODES": 550,
};

/**
 * Fallback for a source label with no cap of its own.
 *
 * Keyed by `EarthObsSource`, the table above cannot miss an allowlisted source
 * without failing the typecheck, so this is unreachable for anything the
 * generator emits. It stays as defence-in-depth for a hand-edited file whose
 * `source_name` slipped past the structural gate, and it is the TIGHTEST cap we
 * publish so such a signal can never outlive the real ones.
 *
 * It is deliberately not the answer for a NEW source: inheriting 365 days is
 * safe only for a monthly feed. An annual source given this default would be
 * pruned while still current — exactly the PRODES-at-404-days case above. That
 * is why adding a source is a typecheck failure until someone states its
 * cadence.
 */
export const EARTH_OBS_DEFAULT_MAX_AGE_DAYS = 365;

/**
 * Staleness check for one earth_obs signal, kept separate from the structural
 * gate because it depends on the clock. Returns the reason it is stale, or null
 * while it is still within its source's cadence. A malformed/absent date is NOT
 * reported here — that is earthObsSignalViolation()'s job, and reporting it
 * twice would prune under a misleading reason.
 */
export function earthObsSignalStale(
  s: { date?: unknown; source_name?: unknown },
  now: Date = new Date(),
): string | null {
  const date = String(s.date ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const t = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(t)) return null;
  const ageDays = Math.floor((now.getTime() - t) / 86_400_000);
  const source = String(s.source_name ?? "");
  const cap =
    (EARTH_OBS_MAX_AGE_DAYS as Readonly<Record<string, number>>)[source] ??
    EARTH_OBS_DEFAULT_MAX_AGE_DAYS;
  if (ageDays <= cap) return null;
  return `stale: ${ageDays}d old, past the ${cap}d cap for ${source || "an unknown earth-obs source"}`;
}
