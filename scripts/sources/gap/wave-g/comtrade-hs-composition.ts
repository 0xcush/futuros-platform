/**
 * UN Comtrade · goods-export composition by HS chapter (keyless preview API).
 *
 * The COMTRADE_API_KEY path is gated (Azure B2C account). This adapter uses
 * the provider's own keyless tier instead:
 *   https://comtradeapi.un.org/public/v1/preview/C/A/HS
 * verified live 2026-09-30. Preview limits: one period per call, 500 rows per
 * call, rate-limited (429), rows carry codes only (no labels).
 *
 * One call per reporter-year: flow X, partner World (0), cmdCode TOTAL + AG2
 * (all ~97 HS chapters, well under the 500-row cap), aggregate
 * mode-of-transport / customs / second-partner dimensions so every chapter
 * yields exactly one row.
 *
 * What the corpus did NOT have (checked origin/main 2026-09-30):
 *   - export totals: already from WTO (not re-ingested here)
 *   - partner-bloc shares + partner HHI: bake-dependency.ts / OEC
 *   - product HHI: WITS (Data360); ECI: OEC; high-tech % of manufactures: WDI
 * So this adapter ships only the HS-chapter COMPOSITION of goods exports, as
 * three derived shares of the reporter's own TOTAL:
 *   comtrade_export_share_extractive  HS 25-27, 71, 74-76, 78-81
 *     (minerals, fuels, precious metals and non-ferrous base metals; 74-81
 *     includes some worked articles [ASSUMPTION: unwrought forms dominate for
 *     LAC reporters, e.g. Chile refined copper HS 7403]. Steel, HS 72, is
 *     left out as semi-manufactured.)
 *   comtrade_export_share_agrifood    HS 01-24
 *   comtrade_export_share_machinery   HS 84, 85, 90
 *
 * Honesty:
 *   - A reporter-year with no TOTAL row, a TOTAL <= 0, or chapters that do not
 *     sum to TOTAL within 1% is dropped (never patched).
 *   - A country whose newest year is older than MIN_LATEST_YEAR is dropped
 *     entirely (check-vintage ratchet; stale-only series are not shipped).
 *   - The preview endpoint is undocumented as a stable contract. The parser
 *     guard (`assertComtradeShape`) throws on shape drift, and the adapter
 *     turns that into a loud console.error + empty result, never a partial
 *     or silently wrong series.
 *   - Aggregates only (national totals per HS chapter). No tariff-line or
 *     firm-level data is fetched. License: UN Comtrade terms, free
 *     dissemination with attribution; bulk redistribution is not done.
 *
 * source_url: the exact preview GET for the country's newest year (the JSON
 * record that holds the cited figure), strictly more specific than url_root.
 */
import {
  ISO3_COUNTRIES, ISO3_TO_M49, M49_TO_ISO3,
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  toSeries,
} from "../../lib";

export const COMTRADE_PREVIEW = "https://comtradeapi.un.org/public/v1/preview/C/A/HS";
export const COMTRADE_YEARS = [2020, 2021, 2022, 2023, 2024, 2025];
/** Newest year a country must reach to ship at all (check-vintage: 2024+). */
export const MIN_LATEST_YEAR = 2024;
const SUM_TOLERANCE = 0.01;
const THROTTLE_MS = 1500;

export function comtradePreviewUrl(m49: string | number, year: number): string {
  return (
    `${COMTRADE_PREVIEW}?reporterCode=${m49}&period=${year}&partnerCode=0` +
    `&flowCode=X&cmdCode=TOTAL,AG2&motCode=0&customsCode=C00&partner2Code=0`
  );
}

/** Per-country citation URL: the exact GET for that country's newest year. */
export function comtradeCountryUrl(iso3: string, year: number): string {
  const m49 = ISO3_TO_M49[iso3];
  return m49 ? comtradePreviewUrl(m49, year) : COMTRADE_PREVIEW;
}

export interface ComtradeRow {
  reporterCode: number;
  period: string;
  refYear?: number;
  flowCode: string;
  partnerCode: number;
  partner2Code?: number;
  motCode?: number;
  customsCode?: string;
  cmdCode: string;
  primaryValue: number | null;
}

export class ComtradeShapeError extends Error {}

/**
 * Parser guard for the undocumented preview payload. Throws (loudly) when the
 * envelope or the row fields we depend on change. An empty `data` array is a
 * valid "no report for this year" answer, not drift.
 */
export function assertComtradeShape(json: unknown): ComtradeRow[] {
  if (!json || typeof json !== "object") {
    throw new ComtradeShapeError("comtrade preview: body is not a JSON object");
  }
  const body = json as { data?: unknown; error?: unknown };
  if (!Array.isArray(body.data)) {
    const err = typeof body.error === "string" && body.error ? `: ${body.error}` : "";
    throw new ComtradeShapeError(`comtrade preview: missing data[] array${err}`);
  }
  for (const r of body.data as Record<string, unknown>[]) {
    if (
      typeof r !== "object" || r === null ||
      typeof r.reporterCode !== "number" ||
      typeof r.cmdCode !== "string" ||
      typeof r.flowCode !== "string" ||
      typeof r.partnerCode !== "number" ||
      !("primaryValue" in r) ||
      (typeof r.period !== "string" && typeof r.period !== "number")
    ) {
      throw new ComtradeShapeError(
        `comtrade preview: row shape drift (keys: ${Object.keys(r ?? {}).slice(0, 12).join(",")})`,
      );
    }
  }
  return body.data as ComtradeRow[];
}

export interface CompositionGroup {
  key: "extractive" | "agrifood" | "machinery";
  chapters: ReadonlySet<string>;
}

const range = (a: number, b: number) =>
  Array.from({ length: b - a + 1 }, (_, i) => String(a + i).padStart(2, "0"));

export const GROUPS: CompositionGroup[] = [
  {
    key: "extractive",
    chapters: new Set(["25", "26", "27", "71", "74", "75", "76", "78", "79", "80", "81"]),
  },
  { key: "agrifood", chapters: new Set(range(1, 24)) },
  { key: "machinery", chapters: new Set(["84", "85", "90"]) },
];

export type Shares = Record<CompositionGroup["key"], number>;

/**
 * Pure: rows for ONE reporter-year → export shares (% of TOTAL), or null when
 * the year cannot be computed honestly.
 */
export function sharesFromRows(rows: ComtradeRow[], reporterM49: number): Shares | null {
  const keep = rows.filter(
    (r) =>
      r.reporterCode === reporterM49 &&
      r.flowCode === "X" &&
      r.partnerCode === 0 &&
      (r.partner2Code ?? 0) === 0 &&
      (r.motCode ?? 0) === 0 &&
      (r.customsCode ?? "C00") === "C00" &&
      r.primaryValue != null && Number.isFinite(r.primaryValue),
  );
  const totalRows = keep.filter((r) => r.cmdCode === "TOTAL");
  if (totalRows.length !== 1) return null;
  const total = totalRows[0].primaryValue as number;
  if (!(total > 0)) return null;

  const byChapter = new Map<string, number>();
  for (const r of keep) {
    if (!/^\d{2}$/.test(r.cmdCode)) continue;
    if (byChapter.has(r.cmdCode)) return null; // duplicate dimension leak
    byChapter.set(r.cmdCode, r.primaryValue as number);
  }
  if (!byChapter.size) return null;
  const chapterSum = [...byChapter.values()].reduce((s, v) => s + v, 0);
  if (Math.abs(chapterSum - total) / total > SUM_TOLERANCE) return null;

  const out = {} as Shares;
  for (const g of GROUPS) {
    let v = 0;
    for (const [ch, val] of byChapter) if (g.chapters.has(ch)) v += val;
    out[g.key] = Math.round((v / total) * 100 * 100) / 100;
  }
  return out;
}

export interface ReporterYear { iso3: string; year: number; shares: Shares }

/**
 * Pure: reporter-year shares → per-group by-country series. Drops countries
 * under minPoints or whose newest year is older than MIN_LATEST_YEAR.
 */
export function seriesFromShares(
  obs: ReporterYear[],
  group: CompositionGroup["key"],
  minPoints = 2,
  minLatestYear = MIN_LATEST_YEAR,
): Map<string, SeriesPoint[]> {
  const byIso = new Map<string, Array<{ year: number; value: number }>>();
  for (const o of obs) {
    if (!(ISO3_COUNTRIES as readonly string[]).includes(o.iso3)) continue;
    const arr = byIso.get(o.iso3) ?? [];
    arr.push({ year: o.year, value: o.shares[group] });
    byIso.set(o.iso3, arr);
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso, pts] of byIso) {
    const s = toSeries(pts);
    if (s.length < minPoints) continue;
    if (s[s.length - 1].year < minLatestYear) continue;
    out.set(iso, s);
  }
  return out;
}

const SOURCE_NAME = "UN Comtrade · comercio de bienes por capítulo SA (API preview)";

type BaseSpec = Omit<IndicatorSpec, "source_url">;

export const SPECS: Record<CompositionGroup["key"], BaseSpec> = {
  extractive: {
    id: "comtrade_export_share_extractive",
    label_es: "Exportaciones de minerales, combustibles y metales (SA 25-27, 71, 74-81)",
    label_en: "Exports of minerals, fuels and metals (HS 25-27, 71, 74-81)",
    unit: "% exportaciones de bienes",
    good_direction: "down",
    pillars: ["trabajo-economia"],
    source_key: "UNCOMTRADE",
    source_name: SOURCE_NAME,
    citation_prefix: "comtrade-xext",
  },
  agrifood: {
    id: "comtrade_export_share_agrifood",
    label_es: "Exportaciones agroalimentarias (SA 01-24)",
    label_en: "Agri-food exports (HS 01-24)",
    unit: "% exportaciones de bienes",
    good_direction: "neutral",
    pillars: ["trabajo-economia"],
    source_key: "UNCOMTRADE",
    source_name: SOURCE_NAME,
    citation_prefix: "comtrade-xagri",
  },
  machinery: {
    id: "comtrade_export_share_machinery",
    label_es: "Exportaciones de maquinaria, electrónica e instrumentos (SA 84, 85, 90)",
    label_en: "Exports of machinery, electronics and instruments (HS 84, 85, 90)",
    unit: "% exportaciones de bienes",
    good_direction: "up",
    pillars: ["trabajo-economia", "innovacion-soberania-tecnologica"],
    source_key: "UNCOMTRADE",
    source_name: SOURCE_NAME,
    citation_prefix: "comtrade-xmach",
  },
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Returns rows, [] for an honest empty year, or null when the call failed. */
async function fetchReporterYear(m49: string, year: number): Promise<ComtradeRow[] | null> {
  const url = comtradePreviewUrl(m49, year);
  for (let attempt = 0; attempt < 4; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      await sleep(3000 * (attempt + 1));
      continue;
    }
    if (res.status === 429) {
      await sleep(8000 * (attempt + 1));
      continue;
    }
    if (!res.ok) {
      if (res.status >= 500) { await sleep(3000 * (attempt + 1)); continue; }
      return null;
    }
    const text = await res.text().catch(() => "");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      // A 200 with a non-JSON body (throttle/gateway page) is transient, not
      // schema drift: back off and retry, then count the call as failed.
      console.warn(`  [comtrade] ${m49}/${year}: non-JSON 200 body (${text.slice(0, 80).replace(/\s+/g, " ")}), retrying`);
      await sleep(8000 * (attempt + 1));
      continue;
    }
    // Azure APIM throttle/quota envelope ({statusCode, message}) is transient.
    if (json && typeof json === "object" && !("data" in json) && "statusCode" in json) {
      console.warn(`  [comtrade] ${m49}/${year}: gateway ${(json as { statusCode: unknown }).statusCode}, retrying`);
      await sleep(8000 * (attempt + 1));
      continue;
    }
    // Shape drift throws past this function on purpose (caught in run()).
    const rows = assertComtradeShape(json);
    if (rows.length >= 480) {
      console.warn(`  [comtrade] ${m49}/${year}: ${rows.length} rows, near the 500 cap; year dropped`);
      return null;
    }
    return rows;
  }
  return null;
}

export const adapterComtradeHsComposition: Adapter = {
  name: "UN Comtrade HS export composition (keyless preview)",
  run: async () => {
    const obs: ReporterYear[] = [];
    const latest = new Map<string, number>();
    let failed = 0;
    try {
      for (const iso3 of ISO3_COUNTRIES) {
        const m49 = ISO3_TO_M49[iso3];
        if (!m49) continue;
        for (const year of COMTRADE_YEARS) {
          const rows = await fetchReporterYear(m49, year);
          await sleep(THROTTLE_MS);
          if (rows === null) { failed++; continue; }
          if (!rows.length) continue;
          const shares = sharesFromRows(rows, Number(m49));
          if (!shares) {
            console.warn(`  [comtrade] ${iso3} ${year}: TOTAL/chapter check failed, year dropped`);
            continue;
          }
          if (M49_TO_ISO3[m49] !== iso3) continue;
          obs.push({ iso3, year, shares });
          latest.set(iso3, Math.max(latest.get(iso3) ?? 0, year));
        }
      }
    } catch (e) {
      if (e instanceof ComtradeShapeError) {
        console.error(`  [comtrade] PARSER GUARD TRIPPED, shipping nothing: ${e.message}`);
        return [];
      }
      console.error(`  [comtrade] unexpected error, shipping nothing: ${(e as Error).message}`);
      return [];
    }
    if (failed) console.warn(`  [comtrade] ${failed} reporter-year calls failed (not imputed)`);

    const out: IndicatorData[] = [];
    for (const g of GROUPS) {
      const byCountry = seriesFromShares(obs, g.key);
      if (byCountry.size < 8) {
        console.warn(`  [comtrade] ${g.key}: only ${byCountry.size} countries, skipped`);
        continue;
      }
      out.push({
        spec: {
          ...SPECS[g.key],
          source_url: (iso3: string) =>
            comtradeCountryUrl(iso3, latest.get(iso3) ?? MIN_LATEST_YEAR),
        },
        byCountry,
      });
    }
    return out;
  },
};
