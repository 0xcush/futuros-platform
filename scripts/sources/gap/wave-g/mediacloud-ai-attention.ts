/**
 * Media Cloud · Wayback news-search collection · AI attention share (keyless).
 *
 * MEDIACLOUD_API_KEY is gated (account signup). This adapter uses the KEYLESS
 * mirror path instead: the Internet Archive Wayback news-search collection that
 * Media Cloud's own search UI exposes as its `onlinenews-waybackmachine`
 * provider. Verified live 2026-09-30:
 *   GET https://wayback-api.archive.org/colsearch/v1/mediacloud/search/overview?q=<lucene>
 *   -> { query, total, topdomains, toptlds, toplangs, dailycounts, matches }
 *
 * Endpoint is UNDOCUMENTED, so `parseOverview` is a loud shape guard: it throws
 * `MediacloudShapeError` when the echoed query differs from the one sent, when
 * `total` / `dailycounts` are missing or malformed, or when the daily counts do
 * not add up to `total`. The adapter catches that, logs it with console.error
 * and ships NOTHING (never a partially trusted series).
 *
 * Metric (aggregate counts only, no article text, titles or URLs are stored):
 *   ai_share = stories matching the AI phrase query / all stories, per 10,000,
 *   per calendar year, scoped to domains under the country's ccTLD
 *   (`tld:<cc> OR tld:*.<cc>`; ccTLD = ISO 3166-1 alpha-2 for all 25 geos).
 * Normalising by the same-scope story total cancels the collection's crawl
 * volume swings (Chile ccTLD: ~3k stories in 2019 vs ~364k in 2022).
 *
 * Honesty rules:
 *   - A year with fewer than MIN_DENOMINATOR stories in scope is dropped (too
 *     thin a crawl to be a share), never imputed.
 *   - Only complete calendar years (<= current year - 1).
 *   - A year where AI count > total (impossible) is dropped.
 *   - Coverage floor: fewer than 8 geos -> the indicator is not emitted.
 *   - good_direction "neutral": attention is descriptive, excluded from composite.
 * Known scope limit: outlets hosted on generic .com domains (infobae.com,
 * elpais.com) are outside the ccTLD scope; the share describes ccTLD-hosted media.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  ISO3_COUNTRIES, ISO3_TO_ISO2,
} from "../../lib";

export const MEDIACLOUD_WAYBACK_ROOT =
  "https://wayback-api.archive.org/colsearch/v1/mediacloud/search/overview";

/** First year queried; years below MIN_DENOMINATOR are dropped anyway. */
export const START_YEAR = 2019;
/** Minimum stories in the ccTLD scope for a year to count as a measurement. */
export const MIN_DENOMINATOR = 5000;

export const AI_TERMS =
  '("inteligencia artificial" OR "inteligência artificial" OR "artificial intelligence" OR "intelligence artificielle")';

const UA = "FuturosIngest/1.0 (https://futuros.xyz; data@futuros.xyz)";
const ATLAS = new Set<string>(ISO3_COUNTRIES as readonly string[]);

export class MediacloudShapeError extends Error {
  constructor(msg: string) {
    super(`mediacloud-wayback shape drift: ${msg}`);
    this.name = "MediacloudShapeError";
  }
}

export function ccTldFor(iso3: string): string | null {
  const iso2 = ISO3_TO_ISO2[iso3];
  return iso2 ? iso2.toLowerCase() : null;
}

function scopeClause(cc: string): string {
  return `(tld:${cc} OR tld:*.${cc})`;
}

function dateClause(fromYear: number, toYear: number): string {
  return `publication_date:[${fromYear}-01-01 TO ${toYear}-12-31]`;
}

export function totalQuery(cc: string, fromYear: number, toYear: number): string {
  return `${scopeClause(cc)} AND ${dateClause(fromYear, toYear)}`;
}

export function aiQuery(cc: string, fromYear: number, toYear: number): string {
  return `${AI_TERMS} AND ${scopeClause(cc)} AND ${dateClause(fromYear, toYear)}`;
}

export function overviewUrl(q: string): string {
  return `${MEDIACLOUD_WAYBACK_ROOT}?q=${encodeURIComponent(q)}`;
}

export function lastCompleteYear(now: Date = new Date()): number {
  return now.getUTCFullYear() - 1;
}

/**
 * Per-country deep link: the exact overview GET for that country's AI query
 * over the ingested window. Strictly more specific than url_root.
 */
export function mediacloudAiUrl(iso3: string, now: Date = new Date()): string {
  const cc = ccTldFor(iso3) ?? "br";
  return overviewUrl(aiQuery(cc, START_YEAR, lastCompleteYear(now)));
}

export interface OverviewCounts {
  total: number;
  /** Calendar year -> story count (sum of dailycounts). */
  byYear: Map<number, number>;
  /** Years whose per-year fallback query failed: unknown, never zero. */
  missing?: Set<number>;
}

/** Shape guard for the undocumented overview payload. Throws on drift. */
export function parseOverview(body: unknown, sentQuery: string): OverviewCounts {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new MediacloudShapeError("body is not a JSON object");
  }
  const b = body as Record<string, unknown>;
  if (b.query !== sentQuery) {
    throw new MediacloudShapeError(
      `echoed query ${JSON.stringify(b.query)} != sent ${JSON.stringify(sentQuery)}`,
    );
  }
  const total = b.total;
  if (typeof total !== "number" || !Number.isInteger(total) || total < 0) {
    throw new MediacloudShapeError(`total is not a non-negative integer: ${JSON.stringify(total)}`);
  }
  const dc = b.dailycounts;
  if (!dc || typeof dc !== "object" || Array.isArray(dc)) {
    throw new MediacloudShapeError("dailycounts missing or not an object");
  }
  const byYear = new Map<number, number>();
  let sum = 0;
  for (const [day, raw] of Object.entries(dc as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      throw new MediacloudShapeError(`dailycounts key is not YYYY-MM-DD: ${day}`);
    }
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) {
      throw new MediacloudShapeError(`dailycounts[${day}] is not a count: ${JSON.stringify(raw)}`);
    }
    const y = Number(day.slice(0, 4));
    byYear.set(y, (byYear.get(y) ?? 0) + raw);
    sum += raw;
  }
  if (sum !== total) {
    throw new MediacloudShapeError(`sum(dailycounts)=${sum} != total=${total}`);
  }
  return { total, byYear };
}

/**
 * AI stories per 10,000 stories, per complete year. Drops thin years
 * (denominator < MIN_DENOMINATOR), out-of-window years and impossible rows.
 */
export function shareSeries(
  totals: OverviewCounts,
  ai: OverviewCounts,
  fromYear: number,
  toYear: number,
): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  for (const [year, denom] of totals.byYear) {
    if (year < fromYear || year > toYear) continue;
    if (denom < MIN_DENOMINATOR) continue;
    if (totals.missing?.has(year) || ai.missing?.has(year)) continue;
    // Within a successful query, a year with no dailycounts rows is a real zero.
    const num = ai.byYear.get(year) ?? 0;
    if (num > denom) continue;
    out.push({ year, value: Math.round((num / denom) * 10_000 * 10) / 10 });
  }
  return out.sort((a, b) => a.year - b.year);
}

const SPEC: IndicatorSpec = {
  id: "mediacloud_ai_news_share",
  label_es: "Atención mediática a la IA (historias por 10.000, medios con dominio nacional)",
  label_en: "News attention to AI (stories per 10,000, national-domain outlets)",
  unit: "historias por 10.000",
  good_direction: "neutral",
  pillars: ["innovacion-soberania-tecnologica"],
  source_key: "MEDIACLOUD_WAYBACK",
  source_name: "Media Cloud · Internet Archive Wayback news search",
  citation_prefix: "mcwayback-ainews",
  source_url: (iso3) => mediacloudAiUrl(iso3),
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET + parse with retries (the collection returns sporadic HTTP 500s). */
async function fetchOverview(q: string, attempts = 4): Promise<OverviewCounts | null> {
  const url = overviewUrl(q);
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": UA },
        signal: AbortSignal.timeout(90_000),
      });
      if (res.ok) return parseOverview(await res.json(), q);
      console.warn(`  [mcwayback] HTTP ${res.status} (attempt ${attempt + 1}) ${url.slice(0, 120)}`);
    } catch (e) {
      if (e instanceof MediacloudShapeError) throw e;
      console.warn(`  [mcwayback] ${(e as Error).message} (attempt ${attempt + 1})`);
    }
    await sleep(2000 * (attempt + 1));
  }
  return null;
}

/**
 * Whole-window query first; the collection 500s on large scopes (Brazil over
 * seven years), so on failure fall back to one query per year and merge. A
 * year whose per-year query also fails is simply absent (dropped, not imputed).
 */
async function fetchCounts(
  build: (cc: string, from: number, to: number) => string,
  cc: string,
  fromYear: number,
  toYear: number,
): Promise<OverviewCounts | null> {
  const whole = await fetchOverview(build(cc, fromYear, toYear), 2);
  if (whole) return whole;
  const byYear = new Map<number, number>();
  const missing = new Set<number>();
  let total = 0;
  for (let y = fromYear; y <= toYear; y++) {
    await sleep(700);
    const one = await fetchOverview(build(cc, y, y), 3);
    if (!one) {
      missing.add(y);
      continue;
    }
    const n = one.byYear.get(y) ?? 0;
    byYear.set(y, n);
    total += n;
  }
  return byYear.size ? { total, byYear, missing } : null;
}

export const adapterMediacloudAiAttention: Adapter = {
  name: "Media Cloud Wayback AI news attention",
  run: async (): Promise<IndicatorData[]> => {
    const toYear = lastCompleteYear();
    const byCountry = new Map<string, SeriesPoint[]>();
    try {
      for (const iso3 of ISO3_COUNTRIES) {
        if (!ATLAS.has(iso3)) continue;
        const cc = ccTldFor(iso3);
        if (!cc) continue;
        const totals = await fetchCounts(totalQuery, cc, START_YEAR, toYear);
        await sleep(700);
        if (!totals) continue;
        const ai = await fetchCounts(aiQuery, cc, START_YEAR, toYear);
        await sleep(700);
        if (!ai) continue;
        const series = shareSeries(totals, ai, START_YEAR, toYear);
        if (series.length >= 2) byCountry.set(iso3, series);
      }
    } catch (e) {
      console.error(`  [mcwayback] ABORT, nothing shipped: ${(e as Error).message}`);
      return [];
    }
    console.log(`  [mcwayback] ${byCountry.size} geos with >=2 measured years (<=${toYear})`);
    if (byCountry.size < 8) {
      console.warn(`  [mcwayback] ${byCountry.size} geos < 8-country floor; skipped`);
      return [];
    }
    return [{ spec: SPEC, byCountry }];
  },
};
