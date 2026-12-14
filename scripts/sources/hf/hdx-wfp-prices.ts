/**
 * WFP market food prices via HDX (CKAN) · monthly, per commodity.
 *
 * Keyless. Two GETs per country:
 *   1. package_show?id=wfp-food-prices-for-<slug>  → resource `wfp_food_prices_<iso3lc>.csv`
 *   2. the resource CSV (100 KB to ~2.5 MB).
 * Columns: date,admin1,admin2,market,market_id,latitude,longitude,category,
 *          commodity,commodity_id,unit,priceflag,pricetype,currency,price,usdprice
 *
 * What we emit: one observation per (ISO3, YYYY-MM). It carries `wfp_prices[]`,
 * one cell per series key `commodity | unit | pricetype | currency`. Each cell is
 * the median across markets of that exact series. We NEVER pool across
 * commodities, units, price types or currencies, and we never build a
 * "national food-price index". That would be Futuros inventing a statistic;
 * wave-e/hdx-hapi.ts omits HAPI food prices for the same reason.
 *
 * Honesty filters:
 *  - priceflag must be exactly "actual". "aggregate", "forecast" and
 *    "actual,aggregate" are WFP-derived and dropped.
 *  - Market "National Average" rows flagged "actual" are a source-reported
 *    national figure. They never enter a market median. They are used only for
 *    a series-month with no market rows (basis "reported-national-average",
 *    e.g. NIC since 2022-07), and YoY is computed like-for-like only.
 *  - category "non-food" (fuel, wages, exchange rates) is dropped.
 *  - Non-numeric / non-positive prices are dropped. Nothing is imputed.
 *  - yoy_pct only when the same series has a value exactly 12 months earlier.
 *  - Country staleness gate: a country whose newest actual month is older than
 *    MAX_LAG_MONTHS is skipped entirely, never shipped as current. Checked
 *    2026-09-30: ARG HND MEX PAN PER PRY stop at 2022-06 and CRI at 2016-12
 *    upstream, so they are skipped until WFP resumes them. COL also skips:
 *    its actual rows end 2020-06 and months up to 2026-06 are priceflag
 *    "aggregate" only, i.e. WFP-computed, not observed. The gate is
 *    dynamic, so they return on their own if HDX republishes fresh months.
 *  - Coverage: 16 of 25 geos have a package. None exists for BLZ BRA CHL CUB
 *    GUY JAM SUR TTO URY (package_search over all wfp-food-prices-*).
 *
 * License: CC BY-IGO (HDX package license_id=cc-by-igo). Redistributable with
 * attribution to WFP. Citation deep link = the per-country HDX dataset page.
 */
import { fetchJson, fetchText, parseCsv } from "../lib";
import { type HfObservation, periodToTs } from "./types";

export const WFP_PRICES_SOURCE = "WFP_PRICES" as const;
export const WFP_PRICES_VERSION = "wfp-hdx-market-median-v1";
export const WFP_GEO_METHOD = "wfp-market-median";
/** Months of history emitted per country, ending at its newest actual month. */
export const WFP_WINDOW_MONTHS = 36;
/** A country whose newest actual month lags `now` by more than this is skipped. */
export const WFP_MAX_LAG_MONTHS = 24;

/**
 * ISO3 → HDX package slug. Verified via package_search 2026-09-30.
 * Only these 16 of the 25 Atlas geos have a WFP price package.
 */
export const WFP_HDX_SLUGS: Readonly<Record<string, string>> = {
  ARG: "argentina",
  BOL: "bolivia-plurinational-state-of",
  COL: "colombia",
  CRI: "costa-rica",
  DOM: "dominican-republic",
  ECU: "ecuador",
  GTM: "guatemala",
  HND: "honduras",
  HTI: "haiti",
  MEX: "mexico",
  NIC: "nicaragua",
  PAN: "panama",
  PER: "peru",
  PRY: "paraguay",
  SLV: "el-salvador",
  VEN: "venezuela-bolivarian-republic-of",
};

/**
 * "market-median": median across the markets WFP lists for that month.
 * "reported-national-average": WFP publishes only a "National Average" market
 * row flagged actual (e.g. NIC after 2022-06); used as-is, n_markets = 0.
 */
export type WfpPriceBasis = "market-median" | "reported-national-average";

/** One commodity series, national value for one month. */
export interface WfpPriceCell {
  commodity: string;
  commodity_id: string;
  category: string;
  unit: string;
  pricetype: string;
  currency: string;
  basis: WfpPriceBasis;
  /** National value in `currency` per `unit` (market median, or the reported average). */
  median_price: number;
  /** Median of per-market WFP USD conversions, when WFP published them. */
  median_usd?: number;
  n_markets: number;
  /** % change vs the same series exactly 12 months earlier. */
  yoy_pct?: number;
}

/**
 * Observation shape this adapter emits. Structurally an HfObservation plus
 * `wfp_prices` and `dataset_url` (to be added as optional fields on
 * HfObservation at registration).
 */
export type WfpHfObservation = Omit<HfObservation, "source"> & {
  source: typeof WFP_PRICES_SOURCE;
  /** Per-country HDX dataset page (citation deep link). */
  dataset_url: string;
  wfp_prices: WfpPriceCell[];
};

export interface WfpAdapterResult {
  source: typeof WFP_PRICES_SOURCE;
  observations: WfpHfObservation[];
  skipped?: boolean;
  skip_reason?: string;
  coverage_iso3: string[];
}

export function wfpPackageShowUrl(iso3: string): string | null {
  const slug = WFP_HDX_SLUGS[iso3];
  return slug ? `https://data.humdata.org/api/3/action/package_show?id=wfp-food-prices-for-${slug}` : null;
}

export function wfpDatasetUrl(iso3: string): string | null {
  const slug = WFP_HDX_SLUGS[iso3];
  return slug ? `https://data.humdata.org/dataset/wfp-food-prices-for-${slug}` : null;
}

interface CkanResource {
  url?: string;
  name?: string;
  format?: string;
}

/** Pick the prices CSV (not the markets CSV) from a package_show payload. */
export function pickPricesResourceUrl(pkg: unknown, iso3: string): string | null {
  const res = (pkg as { result?: { resources?: CkanResource[] } } | null)?.result?.resources;
  if (!Array.isArray(res)) return null;
  const want = `wfp_food_prices_${iso3.toLowerCase()}.csv`;
  const hit = res.find((r) => typeof r.url === "string" && r.url.toLowerCase().endsWith(want));
  return hit?.url ?? null;
}

const REQUIRED_COLS = ["date", "market", "commodity", "unit", "priceflag", "pricetype", "currency", "price"];

/** True when the body is the WFP prices CSV, not an HTML/WAF error page. */
export function isWfpPricesCsv(text: string | null | undefined): boolean {
  if (!text) return false;
  const head = text.slice(0, 400).toLowerCase();
  if (head.includes("<html") || head.includes("<!doctype")) return false;
  const header = head.split(/\r?\n/)[0].split(",").map((s) => s.trim());
  return REQUIRED_COLS.every((c) => header.includes(c));
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

export function shiftMonth(period: string, delta: number): string {
  const [y, m] = period.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  const yy = Math.floor(idx / 12);
  const mm = (idx % 12) + 1;
  return `${yy}-${String(mm).padStart(2, "0")}`;
}

function monthsBetween(a: string, b: string): number {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return yb * 12 + mb - (ya * 12 + ma);
}

export interface ParseWfpOpts {
  iso3: string;
  sourceUrl: string;
  datasetUrl: string;
  availableTs: string;
  now?: Date;
  windowMonths?: number;
  maxLagMonths?: number;
}

export interface ParseWfpResult {
  observations: WfpHfObservation[];
  latest_period: string | null;
  /** Set when the country was dropped by the staleness gate. */
  stale?: boolean;
}

/**
 * CSV text → one observation per month, each holding per-series medians.
 * Pure: no network, deterministic ordering.
 */
export function parseWfpPricesCsv(text: string, o: ParseWfpOpts): ParseWfpResult {
  if (!isWfpPricesCsv(text)) return { observations: [], latest_period: null };
  const now = o.now ?? new Date();
  const windowMonths = o.windowMonths ?? WFP_WINDOW_MONTHS;
  const maxLag = o.maxLagMonths ?? WFP_MAX_LAG_MONTHS;

  // series key → period → market → prices. A source-reported "National Average"
  // row goes to its own slot and is only used for a month with no market rows.
  type Slot = { p: number[]; u: number[] };
  type Acc = {
    meta: Pick<WfpPriceCell, "commodity" | "commodity_id" | "category" | "unit" | "pricetype" | "currency">;
    byPeriod: Map<string, Map<string, Slot>>;
    national: Map<string, Slot>;
  };
  const series = new Map<string, Acc>();
  let latest: string | null = null;

  for (const r of parseCsv(text)) {
    const date = (r.date || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue; // drops an HXL "#date" row
    if ((r.priceflag || "").trim().toLowerCase() !== "actual") continue;
    const market = (r.market || "").trim();
    if (!market) continue;
    const isNational = /^national average$/i.test(market);
    // Fuel, wages and exchange rates ride in the same CSV; this feed is food only.
    if ((r.category || "").trim().toLowerCase() === "non-food") continue;
    const price = Number(r.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const usdRaw = (r.usdprice ?? "").trim();
    const usd = usdRaw === "" ? NaN : Number(usdRaw);
    const commodity = (r.commodity || "").trim();
    const unit = (r.unit || "").trim();
    const pricetype = (r.pricetype || "").trim();
    const currency = (r.currency || "").trim();
    if (!commodity || !unit || !pricetype || !currency) continue;

    const period = date.slice(0, 7);
    if (latest == null || period > latest) latest = period;
    const key = `${commodity}|${unit}|${pricetype}|${currency}`;
    let acc = series.get(key);
    if (!acc) {
      acc = {
        meta: {
          commodity,
          commodity_id: (r.commodity_id || "").trim(),
          category: (r.category || "").trim(),
          unit,
          pricetype,
          currency,
        },
        byPeriod: new Map(),
        national: new Map(),
      };
      series.set(key, acc);
    }
    let slot: Slot | undefined;
    if (isNational) {
      slot = acc.national.get(period);
      if (!slot) acc.national.set(period, (slot = { p: [], u: [] }));
    } else {
      let per = acc.byPeriod.get(period);
      if (!per) acc.byPeriod.set(period, (per = new Map()));
      const mk = (r.market_id || "").trim() || market;
      slot = per.get(mk);
      if (!slot) per.set(mk, (slot = { p: [], u: [] }));
    }
    slot.p.push(price);
    if (Number.isFinite(usd) && usd > 0) slot.u.push(usd);
  }

  if (latest == null) return { observations: [], latest_period: null };
  const nowPeriod = now.toISOString().slice(0, 7);
  if (monthsBetween(latest, nowPeriod) > maxLag) {
    return { observations: [], latest_period: latest, stale: true };
  }
  const firstPeriod = shiftMonth(latest, -(windowMonths - 1));

  // Per series, per period: median across markets (each market first collapsed
  // to its own median). Falls back to the reported national average only when
  // no market reported that series that month.
  type Med = { price: number; usd?: number; n: number; basis: WfpPriceBasis };
  const medians = new Map<string, Map<string, Med>>();
  for (const [key, acc] of series) {
    const m = new Map<string, Med>();
    for (const [period, markets] of acc.byPeriod) {
      const perMarket = [...markets.values()].map((s) => median(s.p));
      const perMarketUsd = [...markets.values()].filter((s) => s.u.length).map((s) => median(s.u));
      m.set(period, {
        price: median(perMarket),
        // Only publish a USD median when every market carried a USD conversion.
        usd: perMarketUsd.length === perMarket.length ? median(perMarketUsd) : undefined,
        n: perMarket.length,
        basis: "market-median",
      });
    }
    for (const [period, s] of acc.national) {
      if (m.has(period)) continue;
      m.set(period, {
        price: median(s.p),
        usd: s.u.length === s.p.length ? median(s.u) : undefined,
        n: 0,
        basis: "reported-national-average",
      });
    }
    medians.set(key, m);
  }

  const byPeriod = new Map<string, WfpPriceCell[]>();
  for (const [key, acc] of series) {
    const m = medians.get(key)!;
    for (const [period, v] of m) {
      if (period < firstPeriod) continue;
      const prior = m.get(shiftMonth(period, -12));
      const cell: WfpPriceCell = {
        ...acc.meta,
        basis: v.basis,
        median_price: round(v.price, 4),
        n_markets: v.n,
      };
      if (v.usd != null) cell.median_usd = round(v.usd, 4);
      // Like-for-like only: never compare a market median with a reported average.
      if (prior && prior.basis === v.basis && prior.price > 0) {
        cell.yoy_pct = round((v.price / prior.price - 1) * 100, 2);
      }
      const arr = byPeriod.get(period) ?? [];
      arr.push(cell);
      byPeriod.set(period, arr);
    }
  }

  const observations: WfpHfObservation[] = [...byPeriod.keys()].sort().map((period) => ({
    iso3: o.iso3,
    period,
    observation_ts: periodToTs(period),
    available_ts: o.availableTs,
    source: WFP_PRICES_SOURCE,
    version: WFP_PRICES_VERSION,
    source_url: o.sourceUrl,
    geo_method: WFP_GEO_METHOD,
    dataset_url: o.datasetUrl,
    wfp_prices: byPeriod
      .get(period)!
      .sort(
        (a, b) =>
          a.commodity.localeCompare(b.commodity) ||
          a.pricetype.localeCompare(b.pricetype) ||
          a.unit.localeCompare(b.unit) ||
          a.currency.localeCompare(b.currency),
      ),
  }));
  return { observations, latest_period: latest };
}

export const adapterHdxWfpPrices = {
  name: "HDX WFP food prices",
  source: WFP_PRICES_SOURCE,
  run: async (): Promise<WfpAdapterResult> => {
    const availableTs = new Date().toISOString();
    const observations: WfpHfObservation[] = [];
    for (const iso3 of Object.keys(WFP_HDX_SLUGS).sort()) {
      const pkgUrl = wfpPackageShowUrl(iso3)!;
      const datasetUrl = wfpDatasetUrl(iso3)!;
      const pkg = await fetchJson(pkgUrl, { timeoutMs: 30_000 });
      const csvUrl = pickPricesResourceUrl(pkg, iso3);
      if (!csvUrl) {
        console.warn(`  [wfp] ${iso3}: no wfp_food_prices CSV in package · skipped`);
        continue;
      }
      const text = await fetchText(csvUrl, { timeoutMs: 90_000 });
      if (!isWfpPricesCsv(text)) {
        console.warn(`  [wfp] ${iso3}: payload is not the WFP prices CSV · skipped`);
        continue;
      }
      const res = parseWfpPricesCsv(text!, { iso3, sourceUrl: csvUrl, datasetUrl, availableTs });
      if (res.stale) {
        console.warn(`  [wfp] ${iso3}: newest actual month ${res.latest_period} is frozen upstream · skipped`);
        continue;
      }
      observations.push(...res.observations);
    }
    const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
    console.log(`  [wfp] ${observations.length} country-months across ${coverage.length} ISO3`);
    return { source: WFP_PRICES_SOURCE, observations, coverage_iso3: coverage };
  },
};
