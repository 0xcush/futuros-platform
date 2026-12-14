/**
 * World Bank Data360 — generic keyless meta-transport engine.
 *
 * Data360 (data360.worldbank.org) is the World Bank's successor to the old
 * DataBank front-ends: ~35 curated statistical databases from the Bank AND from
 * partner agencies (ITU, WIPO, WEF, Yale EPI, IMF…) republished behind ONE
 * keyless SDMX-shaped REST API with ISO3 `REF_AREA` on every row. It is the
 * cheapest breadth available to us: one engine unlocks debt statistics, BOOST
 * line-item budgets, Findex financial inclusion, GovTech maturity, statistical
 * capacity, digital ID, social-protection spend, logistics, energy regulation
 * and ICT — none of which Futuros had.
 *
 * Verified live 2026-08-17 from this environment:
 *   • catalog  GET /data360/indicators?datasetId={DB}            → string[] of codes
 *   • data     GET /data360/data?DATABASE_ID={DB}&INDICATOR={code}&REF_AREA={csv}
 *              → { count, value: [ …SDMX rows… ] }, 1000 rows/page, `skip` pages
 *   • metadata GET /data360/portal/v1/metadata?type=indicator&id={code}
 *              → IHSN time-series metadata (name, unit, periodicity, license)
 *   • record   the same data URL with `&format=csv` returns text/csv — that is
 *              the per-country citation deep link (exact record, downloadable).
 *
 * Gotchas encoded below:
 *   - `REF_AREA` accepts a COMMA-joined list (not `+`), so one call covers all
 *     25 geos. `top`/`skip` page (default 1000 rows); `$top`/`$skip` are ignored.
 *   - Dimension columns must be filtered to their total member or a single
 *     indicator silently mixes breakdowns: SEX/AGE/URBANISATION use `_T`,
 *     COMP_BREAKDOWN_1..3 use `_Z` when unused and a real code when they carry
 *     the disaggregation (e.g. WB_SPI pillars). Defaults below keep only
 *     all-total rows; a spec can override per dimension.
 *   - `UNIT_MULT` is a base-10 exponent on OBS_VALUE and is NOT pre-applied.
 *   - `FREQ` is "A" for annual but "A2" for biennial series (LPI) — both kept.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  BROWSER_UA, toSeries, sleep,
} from "../lib";

const BASE = "https://data360api.worldbank.org/data360";
const REF_ALL = [...ISO3_COUNTRIES].join(",");
const PAGE = 1000;
const MAX_PAGES = 40;

export interface Data360Row {
  OBS_VALUE: string | number | null;
  UNIT_MULT?: number | string | null;
  UNIT_MEASURE?: string | null;
  REF_AREA: string;
  TIME_PERIOD: string;
  FREQ?: string | null;
  SEX?: string | null;
  AGE?: string | null;
  URBANISATION?: string | null;
  COMP_BREAKDOWN_1?: string | null;
  COMP_BREAKDOWN_2?: string | null;
  COMP_BREAKDOWN_3?: string | null;
  [k: string]: unknown;
}

/** Dimension members that mean "no breakdown". Empty/null count as total too. */
const TOTAL_MEMBERS = new Set(["_T", "_Z", "", "TOTAL", "ALL"]);
const DIM_COLS = ["SEX", "AGE", "URBANISATION", "COMP_BREAKDOWN_1", "COMP_BREAKDOWN_2", "COMP_BREAKDOWN_3"] as const;

export interface Data360Spec {
  spec: Omit<IndicatorSpec, "source_url">;
  /** Data360 DATABASE_ID, e.g. "WB_IDS". */
  database: string;
  /** Indicator code exactly as returned by /data360/indicators. */
  indicator: string;
  /**
   * Dimension members to accept, overriding the all-total default. Use when the
   * series only exists on a specific breakdown member (e.g. `{ COMP_BREAKDOWN_1:
   * ["SPI_PIL3"] }` for one SPI pillar, or `{ SEX: ["F"] }` for a female rate).
   */
  dims?: Partial<Record<(typeof DIM_COLS)[number], string[]>>;
  /** Server-side query filters (same names as the dimension columns). */
  query?: Record<string, string>;
  /**
   * Accepted `UNIT_MEASURE` codes. Required whenever one indicator ships more
   * than one unit in the same rows — BOOST, for instance, returns both `XDC`
   * (local currency) and `PT_EXP` (percentage of expenditure) under a single
   * code, and mixing them silently concatenates two incompatible series.
   */
  unitMeasure?: string[];
  /** Rescale after UNIT_MULT is applied (e.g. USD → USD millions). */
  transform?: (value: number) => number;
  /** Drop observations before this year. Default 2000. */
  startYear?: number;
  minCountries?: number;
}

/** The per-country citation deep link: the exact record as a CSV download. */
export function data360RecordUrl(database: string, indicator: string, iso3: string): string {
  return (
    `${BASE}/data?DATABASE_ID=${encodeURIComponent(database)}` +
    `&INDICATOR=${encodeURIComponent(indicator)}&REF_AREA=${encodeURIComponent(iso3)}&format=csv`
  );
}

function rowIsTotal(r: Data360Row, dims: Data360Spec["dims"]): boolean {
  for (const col of DIM_COLS) {
    const raw = (r[col] ?? "") as string;
    const accepted = dims?.[col];
    if (accepted) {
      if (!accepted.includes(raw)) return false;
    } else if (!TOTAL_MEMBERS.has(raw)) {
      return false;
    }
  }
  return true;
}

function scaled(r: Data360Row): number | null {
  const raw = r.OBS_VALUE;
  if (raw == null || raw === "" || raw === "null") return null;
  const v = Number(raw);
  if (!Number.isFinite(v)) return null;
  const mult = Number(r.UNIT_MULT ?? 0);
  return Number.isFinite(mult) && mult !== 0 ? v * 10 ** mult : v;
}

/**
 * One page, with the backoff this API actually needs.
 *
 * Data360 throttles by returning **HTTP 417** (not 429) once you have been
 * hitting it hard, and — with an `Accept: application/json` header set — by
 * simply never answering. Both states clear after tens of seconds. The shared
 * `fetchJson` retries twice at 400/800 ms, which is far too fast to ride that
 * out, so this engine does its own long backoff and sends no Accept header.
 */
async function fetchPage(url: string): Promise<{ count?: number; value?: Data360Row[] } | null> {
  const backoffMs = [3_000, 8_000, 20_000, 40_000, 60_000];
  for (let attempt = 0; attempt <= backoffMs.length; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90_000);
    try {
      const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA }, signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok) return (await res.json()) as { count?: number; value?: Data360Row[] };
      // 417 is this API's throttle signal; 5xx is transient. Anything else is a
      // real error (bad database/indicator) and retrying only wastes the budget.
      if (res.status !== 417 && res.status < 500) {
        console.warn(`  [data360] ${res.status} ${url.slice(60, 150)}`);
        return null;
      }
    } catch {
      clearTimeout(timer);
    }
    if (attempt === backoffMs.length) break;
    await sleep(backoffMs[attempt]);
  }
  console.warn(`  [data360] gave up after backoff: ${url.slice(60, 150)}`);
  return null;
}

/** Fetch every page of one (database, indicator) across all 25 geos. */
export async function fetchData360Rows(
  database: string,
  indicator: string,
  query: Record<string, string> = {},
): Promise<Data360Row[]> {
  const extra = Object.entries(query)
    .map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("");
  const rows: Data360Row[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const url =
      `${BASE}/data?DATABASE_ID=${encodeURIComponent(database)}` +
      `&INDICATOR=${encodeURIComponent(indicator)}&REF_AREA=${REF_ALL}${extra}` +
      (page ? `&skip=${page * PAGE}` : "");
    const json = await fetchPage(url);
    const batch = json?.value ?? [];
    rows.push(...batch);
    const total = json?.count ?? rows.length;
    if (batch.length < PAGE || rows.length >= total) break;
    await sleep(700);
  }
  return rows;
}

/**
 * Stream one database's full bulk SDMX-CSV and keep only the rows we asked for.
 *
 * `https://data360files.worldbank.org/data360-data/data/{DB}/{DB}.csv` is the
 * same data as the API, on a plain blob host that does NOT throttle, and it
 * carries an extra `INDICATOR_LABEL` column with the publisher's own name for
 * every series. One download replaces every paged, rate-limited API call for
 * that database — which is why this is the default transport.
 *
 * The file is streamed and filtered line by line, so a 200 MB database costs
 * ~200 MB of bandwidth and only the matched rows in memory. Databases above
 * `BULK_MAX_BYTES` (WB_EDSTATS is 6.7 GB) fall back to the paged API.
 */
const BULK_BASE = "https://data360files.worldbank.org/data360-data/data";
const BULK_MAX_BYTES = 600 * 1024 * 1024;

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"') {
        if (line[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { out.push(field); field = ""; }
    else field += c;
  }
  out.push(field);
  return out;
}

export async function fetchData360Bulk(
  database: string,
  wantedIndicators: Set<string>,
): Promise<Map<string, Data360Row[]> | null> {
  const url = `${BULK_BASE}/${database}/${database}.csv`;
  // The blob host occasionally answers a first request with 403 and the next
  // one with 200. Without a retry that transient drops the whole database onto
  // the throttled API path for the rest of the run, which is far more expensive
  // than waiting five seconds.
  let res: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(5_000 * attempt);
    try {
      const r = await fetch(url, { headers: { "User-Agent": BROWSER_UA } });
      if (r.ok && r.body) { res = r; break; }
      console.warn(`  [data360] bulk ${r.status} for ${database} (attempt ${attempt + 1})`);
      void r.body?.cancel();
    } catch (e) {
      console.warn(`  [data360] bulk fetch failed for ${database}: ${(e as Error).message}`);
    }
  }
  if (!res || !res.body) return null;
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > BULK_MAX_BYTES) {
    // Don't stream 6.7 GB to pick a handful of series; the API path is cheaper.
    void res.body.cancel();
    return null;
  }
  // content-length is advisory — a chunked response carries none, and trusting
  // it alone would happily stream WB_EDSTATS' 6.7 GB. Count bytes and bail out.
  let seen = 0;

  const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
  const byIndicator = new Map<string, Data360Row[]>();
  const decoder = new TextDecoder();
  let carry = "";
  let header: string[] | null = null;
  let idx: Record<string, number> = {};

  const consume = (line: string) => {
    if (!line) return;
    const cols = splitCsvLine(line);
    if (!header) {
      header = cols;
      const pos = Object.fromEntries(header.map((h, i) => [h.replace(/^\uFEFF/, "").trim(), i]));
      // Two structure versions are in circulation: DS_DATA360(1.2) names its
      // dimension columns bare (REF_AREA, INDICATOR, SEX…), while (1.1) — which
      // YALE_EPI still ships — names them REF_AREA_ID / INDICATOR_ID / SEX_ID
      // alongside a *_NAME label column. Resolve either spelling, or the whole
      // file silently matches nothing.
      const col = (name: string) => pos[name] ?? pos[`${name}_ID`];
      idx = {
        OBS_VALUE: col("OBS_VALUE"), UNIT_MULT: col("UNIT_MULT"),
        UNIT_MEASURE: col("UNIT_MEASURE"), REF_AREA: col("REF_AREA"),
        TIME_PERIOD: col("TIME_PERIOD"), FREQ: col("FREQ"), SEX: col("SEX"),
        AGE: col("AGE"), URBANISATION: col("URBANISATION"),
        COMP_BREAKDOWN_1: col("COMP_BREAKDOWN_1"),
        COMP_BREAKDOWN_2: col("COMP_BREAKDOWN_2"),
        COMP_BREAKDOWN_3: col("COMP_BREAKDOWN_3"),
        INDICATOR: col("INDICATOR"), INDICATOR_LABEL: pos.INDICATOR_LABEL ?? pos.INDICATOR_NAME,
      } as Record<string, number>;
      return;
    }
    const indicator = cols[idx.INDICATOR];
    if (!wantedIndicators.has(indicator)) return;
    const refArea = cols[idx.REF_AREA];
    if (!ours.has(refArea)) return;
    const row: Data360Row = {
      OBS_VALUE: cols[idx.OBS_VALUE],
      UNIT_MULT: cols[idx.UNIT_MULT],
      UNIT_MEASURE: cols[idx.UNIT_MEASURE],
      REF_AREA: refArea,
      TIME_PERIOD: cols[idx.TIME_PERIOD],
      FREQ: cols[idx.FREQ],
      SEX: cols[idx.SEX],
      AGE: cols[idx.AGE],
      URBANISATION: cols[idx.URBANISATION],
      COMP_BREAKDOWN_1: cols[idx.COMP_BREAKDOWN_1],
      COMP_BREAKDOWN_2: cols[idx.COMP_BREAKDOWN_2],
      COMP_BREAKDOWN_3: cols[idx.COMP_BREAKDOWN_3],
      INDICATOR_LABEL: cols[idx.INDICATOR_LABEL],
    };
    const arr = byIndicator.get(indicator);
    if (arr) arr.push(row); else byIndicator.set(indicator, [row]);
  };

  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    seen += chunk.byteLength;
    if (seen > BULK_MAX_BYTES) {
      console.warn(`  [data360] bulk ${database} exceeded the size cap — falling back to the API`);
      return null;
    }
    carry += decoder.decode(chunk, { stream: true });
    let nl = carry.indexOf("\n");
    while (nl !== -1) {
      consume(carry.slice(0, nl).replace(/\r$/, ""));
      carry = carry.slice(nl + 1);
      nl = carry.indexOf("\n");
    }
  }
  consume(carry.replace(/\r$/, ""));
  return byIndicator;
}

export function makeData360Adapter(opts: {
  name: string;
  specs: Data360Spec[];
  /**
   * Force the paged API instead of the bulk CSV. Needed when a database's bulk
   * export is a SNAPSHOT rather than the full panel — YALE_EPI's bulk file
   * carries only the current (2024) edition, one row per country, while the API
   * serves the recalculated 1995-2024 back-series. Everything else is better off
   * on bulk, which is un-throttled.
   */
  transport?: "bulk" | "api";
}): Adapter {
  const { name, specs, transport = "bulk" } = opts;
  return {
    name,
    run: async () => {
      const out: IndicatorData[] = [];
      // One download per DATABASE, not one call per spec. Several specs
      // routinely read different dimension slices of the same indicator code
      // (ITU internet use by sex and by urbanisation; Findex account ownership
      // total / women / poorest-40% / rural; all four LPI sub-scores), so
      // fetching per spec would re-pull the same rows three or four times over
      // a rate-limited API. Bulk first, paged API only where bulk is too large.
      const cache = new Map<string, Data360Row[]>();
      const bulkTried = new Set<string>();
      for (const s of specs) {
        const key = `${s.database}|${s.indicator}|${JSON.stringify(s.query ?? {})}`;
        if (transport === "bulk" && !cache.has(key) && !s.query && !bulkTried.has(s.database)) {
          bulkTried.add(s.database);
          const wanted = new Set(
            specs.filter((o) => o.database === s.database && !o.query).map((o) => o.indicator),
          );
          const bulk = await fetchData360Bulk(s.database, wanted);
          if (bulk) {
            for (const code of wanted) {
              cache.set(`${s.database}|${code}|{}`, bulk.get(code) ?? []);
            }
          }
        }
        let rows = cache.get(key);
        if (!rows) {
          // Pace the API fallback: the throttle is per-client over a window, so
          // a burst of small single-page indicators trips it as surely as one
          // big paged pull.
          if (cache.size) await sleep(700);
          try {
            rows = await fetchData360Rows(s.database, s.indicator, s.query);
          } catch (e) {
            console.warn(`  [${name}] ${s.database}/${s.indicator} failed: ${(e as Error).message}`);
            continue;
          }
          cache.set(key, rows);
        }
        const start = s.startYear ?? 2000;
        // (iso3, year) → value. Later pages repeat nothing, but a source can
        // legitimately publish two vintages of one year; last row wins, which
        // matches the API's own ordering (ascending revision).
        const byIso = new Map<string, Map<number, number>>();
        for (const r of rows) {
          const iso = String(r.REF_AREA ?? "");
          if (!(ISO3_COUNTRIES as readonly string[]).includes(iso)) continue;
          if (!rowIsTotal(r, s.dims)) continue;
          if (s.unitMeasure && !s.unitMeasure.includes(String(r.UNIT_MEASURE ?? ""))) continue;
          const year = parseInt(String(r.TIME_PERIOD), 10);
          if (!Number.isFinite(year) || year < start) continue;
          let value = scaled(r);
          if (value == null) continue;
          if (s.transform) value = s.transform(value);
          if (!Number.isFinite(value)) continue;
          const m = byIso.get(iso) ?? new Map<number, number>();
          m.set(year, value);
          byIso.set(iso, m);
        }
        const byCountry = new Map<string, SeriesPoint[]>();
        for (const [iso, m] of byIso) {
          const series = toSeries([...m].map(([year, value]) => ({ year, value })));
          // A one-point series has no trend and no delta; the platform's cells
          // expect at least two observations (see ingest-multisource).
          if (series.length >= 2) byCountry.set(iso, series);
        }
        const min = s.minCountries ?? 8;
        if (byCountry.size >= min) {
          out.push({
            spec: {
              ...s.spec,
              source_url: (iso3: string) => data360RecordUrl(s.database, s.indicator, iso3),
            },
            byCountry,
          });
        } else {
          console.warn(
            `  [${name}] ${s.database}/${s.indicator}: only ${byCountry.size} countries — skipped`,
          );
        }
      }
      return out;
    },
  };
}
