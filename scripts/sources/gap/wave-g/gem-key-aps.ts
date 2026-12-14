/**
 * GEM (Global Entrepreneurship Monitor) · Adult Population Survey, national
 * key indicators. Keyless mirror path for the gated GEM_ACCESS source.
 *
 * GEM_ACCESS (a gemconsortium.org account) is only needed for the
 * individual-level APS microdata files. The national-level aggregates are
 * published through GEM's own public export form, which needs no account and
 * no key (verified 2026-09-30):
 *
 *   1. GET  https://www.gemconsortium.org/data/key-aps
 *      -> Laravel session cookie + hidden CSRF `_token` in #form-key.
 *   2. POST https://www.gemconsortium.org/data/key-aps/export  (form-encoded)
 *      _token, economy[]=<GEM code>, indicator[]=<slug>, year[]=2001..2025
 *      -> text/csv attachment.
 *
 * The export is UNDOCUMENTED (no API contract), so `assertGemKeyApsShape()`
 * fails loudly on any drift: missing `code,economy,year` header, a missing
 * indicator column, or a GEM economy code whose name no longer matches the
 * country we map it to. `run()` catches that, logs it with console.error and
 * returns [] (adapters never throw).
 *
 * Measured contract (fixture fixtures/gem-key-aps-latam-2026-09-30.csv):
 *   - Line 1 = per-column definitions, line 2 = header
 *     `code,economy,year,<indicator labels...>`, then one row per economy-year.
 *   - Values are percentages with 2 decimals ("18.60"); blank = not surveyed.
 *   - Venezuela appears under two codes: 58 (2022+) and 582 (2003-2011).
 *   - Not in GEM at all: CUB GUY HND HTI NIC PRY.
 *   - Latest wave per economy: 2025 for ARG BRA CHL CRI ECU SLV GTM MEX PER VEN;
 *     2023 COL PAN URY; 2021 DOM; <=2016 BLZ BOL JAM SUR TTO.
 *
 * Honesty rules applied here:
 *   - Only national aggregates (no microdata, no PII).
 *   - Blank cells dropped, never imputed.
 *   - A country is emitted for an indicator only if its latest observed year is
 *     >= currentYear - 2 (the check-vintage staleness line). GEM national teams
 *     join and leave waves; a country last surveyed in 2014 would otherwise ship
 *     a 12-year-old figure as "current". Dropped countries are logged.
 *   - Indicators under 8 countries are skipped (coverage floor).
 *
 * License: no explicit open licence is shown on the export or data pages.
 * Posture is "cite-only" with attribution "Global Entrepreneurship Monitor
 * (GEM), Adult Population Survey" [ASSUMPTION: redistribution of national
 * aggregates with citation is permitted; not verified with GERA].
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  BROWSER_UA, parseCsv, toSeries,
} from "../../lib";

export const GEM_KEY_APS_PAGE = "https://www.gemconsortium.org/data/key-aps";
export const GEM_KEY_APS_EXPORT = "https://www.gemconsortium.org/data/key-aps/export";
const GEM_ROOT = "https://www.gemconsortium.org";

/** GEM economy codes (value of `economy[]` in #form-key), measured 2026-09-30. */
export const GEM_ECONOMY_CODES: Record<string, number[]> = {
  ARG: [54],
  BLZ: [501],
  BOL: [591],
  BRA: [55],
  CHL: [56],
  COL: [57],
  CRI: [506],
  DOM: [809],
  ECU: [593],
  GTM: [502],
  JAM: [876],
  MEX: [52],
  PAN: [507],
  PER: [51],
  SLV: [503],
  SUR: [597],
  TTO: [868],
  URY: [598],
  // 58 carries 2022+, 582 carries the 2003-2011 waves. If both ever report
  // the same year, code 58 (the current one) wins.
  VEN: [58, 582],
};

/** Expected `economy` column value per ISO3 (parser guard against code remaps). */
export const GEM_ECONOMY_NAMES: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belize", BOL: "Bolivia", BRA: "Brazil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", DOM: "Dominican Republic", ECU: "Ecuador",
  GTM: "Guatemala", JAM: "Jamaica", MEX: "Mexico", PAN: "Panama", PER: "Peru",
  SLV: "El Salvador", SUR: "Suriname", TTO: "Trinidad and Tobago", URY: "Uruguay",
  VEN: "Venezuela",
};

const CODE_TO_ISO3 = new Map<number, string>();
for (const [iso, codes] of Object.entries(GEM_ECONOMY_CODES)) {
  for (const c of codes) CODE_TO_ISO3.set(c, iso);
}

/**
 * Per-country economy-profile pages on gemconsortium.org. The slug is
 * inconsistent upstream (some profiles live at `<name>-2`); each one below was
 * resolved to a 200 page titled "Entrepreneurship in <Country>" on 2026-09-30.
 * Dominican Republic has no working profile page, so it falls back to the
 * export form pre-filtered by its economy code.
 */
export const GEM_PROFILE_SLUG: Record<string, string> = {
  ARG: "argentina-2", BLZ: "belize-2", BOL: "bolivia", BRA: "brazil-2",
  CHL: "chile-2", COL: "colombia-2", CRI: "costa-rica", ECU: "ecuador-2",
  GTM: "guatemala-2", JAM: "jamaica", MEX: "mexico-2", PAN: "panama-2",
  PER: "peru-2", SLV: "el-salvador", SUR: "suriname", TTO: "trinidad-and-tobago",
  URY: "uruguay", VEN: "venezuela",
};

export function gemCountryUrl(iso3: string): string {
  const slug = GEM_PROFILE_SLUG[iso3];
  if (slug) return `${GEM_ROOT}/economy-profiles/${slug}`;
  const code = GEM_ECONOMY_CODES[iso3]?.[0];
  return code != null ? `${GEM_KEY_APS_PAGE}?economy=${code}` : `${GEM_KEY_APS_PAGE}?economy=none`;
}

export interface GemPick {
  /** Value posted as `indicator[]`. */
  slug: string;
  /** Exact column header in the exported CSV. */
  column: string;
  spec: Omit<IndicatorSpec, "source_url">;
}

const BASE = {
  source_key: "GEMAPS",
  source_name: "Global Entrepreneurship Monitor (GEM) · Adult Population Survey",
} as const;

export const GEM_PICKS: GemPick[] = [
  {
    slug: "total_early_stage_entrepreneurial_activity_tea_rate",
    column: "Total early-stage Entrepreneurial Activity (TEA)",
    spec: {
      ...BASE,
      id: "gem_aps_tea_rate",
      label_es: "Actividad emprendedora temprana (TEA, GEM)",
      label_en: "Total early-stage entrepreneurial activity (TEA, GEM)",
      unit: "% de la población de 18-64 años",
      // High TEA in LAC is often necessity-driven, so no normative direction.
      good_direction: "neutral",
      pillars: ["trabajo-economia"],
      citation_prefix: "gemaps-tea",
    },
  },
  {
    slug: "established_business_ownership_rate",
    column: "Established Business Ownership",
    spec: {
      ...BASE,
      id: "gem_aps_established_business_rate",
      label_es: "Propiedad de negocios establecidos (>42 meses, GEM)",
      label_en: "Established business ownership rate (>42 months, GEM)",
      unit: "% de la población de 18-64 años",
      good_direction: "neutral",
      pillars: ["trabajo-economia"],
      citation_prefix: "gemaps-ebo",
    },
  },
  {
    slug: "perceived_opportunities_rate",
    column: "Perceived opportunities",
    spec: {
      ...BASE,
      id: "gem_aps_perceived_opportunities",
      label_es: "Oportunidades percibidas para emprender (GEM)",
      label_en: "Perceived opportunities to start a business (GEM)",
      unit: "% de la población de 18-64 años",
      good_direction: "up",
      pillars: ["trabajo-economia"],
      citation_prefix: "gemaps-opp",
    },
  },
  {
    slug: "perceived_capabilities_rate",
    column: "Perceived capabilities",
    spec: {
      ...BASE,
      id: "gem_aps_perceived_capabilities",
      label_es: "Capacidades percibidas para emprender (GEM)",
      label_en: "Perceived capabilities to start a business (GEM)",
      unit: "% de la población de 18-64 años",
      good_direction: "up",
      pillars: ["trabajo-economia"],
      citation_prefix: "gemaps-cap",
    },
  },
  {
    slug: "fear_of_failure_rate",
    column: "Fear of failure rate *",
    spec: {
      ...BASE,
      id: "gem_aps_fear_of_failure",
      label_es: "Miedo al fracaso entre quienes ven oportunidades (GEM)",
      label_en: "Fear of failure among those seeing opportunities (GEM)",
      unit: "% de quienes perciben oportunidades (18-64 años)",
      good_direction: "down",
      pillars: ["trabajo-economia"],
      citation_prefix: "gemaps-fear",
    },
  },
  {
    slug: "entrepreneurial_intentions_rate",
    column: "Entrepreneurial intentions",
    spec: {
      ...BASE,
      id: "gem_aps_entrepreneurial_intentions",
      label_es: "Intención de emprender en 3 años (GEM)",
      label_en: "Entrepreneurial intentions within 3 years (GEM)",
      unit: "% de la población de 18-64 años no emprendedora",
      good_direction: "neutral",
      pillars: ["trabajo-economia"],
      citation_prefix: "gemaps-intent",
    },
  },
  {
    slug: "femalemale_tea_ratio",
    column: "Female/Male TEA",
    spec: {
      ...BASE,
      id: "gem_aps_female_male_tea_ratio",
      label_es: "Razón mujeres/hombres en emprendimiento temprano (GEM)",
      label_en: "Female/male early-stage entrepreneurship ratio (GEM)",
      unit: "razón (1 = paridad)",
      // Parity is 1; values above 1 are not "better", so no monotone direction.
      good_direction: "neutral",
      pillars: ["trabajo-economia", "cohesion-social-inclusion"],
      citation_prefix: "gemaps-fmtea",
    },
  },
  {
    slug: "high_job_creation_expectation_rate",
    column: "High Job Creation Expectation",
    spec: {
      ...BASE,
      id: "gem_aps_high_job_creation_expectation",
      label_es: "Emprendedores que esperan crear 6+ empleos en 5 años (GEM)",
      label_en: "Entrepreneurs expecting to create 6+ jobs in 5 years (GEM)",
      unit: "% de emprendedores en etapa temprana",
      good_direction: "up",
      pillars: ["trabajo-economia", "innovacion-soberania-tecnologica"],
      citation_prefix: "gemaps-jobexp",
    },
  },
];

export class GemShapeError extends Error {
  constructor(msg: string) {
    super(`[gem-key-aps] export shape drift: ${msg}`);
    this.name = "GemShapeError";
  }
}

/**
 * Strip the definitions line and parse. Throws GemShapeError when the export
 * no longer looks like the measured contract.
 */
export function assertGemKeyApsShape(
  csv: string,
  columns: string[] = GEM_PICKS.map((p) => p.column),
): Record<string, string>[] {
  if (/^\s*<(!doctype|html)/i.test(csv)) {
    throw new GemShapeError("got HTML instead of CSV (CSRF/session rejected?)");
  }
  const lines = csv.split("\n");
  const hdrIdx = lines.findIndex((l) => l.startsWith("code,economy,year"));
  if (hdrIdx < 0 || hdrIdx > 2) {
    throw new GemShapeError("missing `code,economy,year` header row");
  }
  const rows = parseCsv(lines.slice(hdrIdx).join("\n"));
  if (!rows.length) throw new GemShapeError("header present but zero data rows");
  const header = Object.keys(rows[0]);
  for (const c of columns) {
    if (!header.includes(c)) throw new GemShapeError(`missing indicator column "${c}"`);
  }
  for (const r of rows) {
    const code = Number(r.code);
    const iso = CODE_TO_ISO3.get(code);
    if (!iso) continue; // out-of-LAC or unmapped economy: ignored, not an error
    const want = GEM_ECONOMY_NAMES[iso];
    if (r.economy !== want) {
      throw new GemShapeError(`economy code ${code} is "${r.economy}", expected "${want}"`);
    }
    const y = Number(r.year);
    if (!Number.isInteger(y) || y < 1999 || y > 2100) {
      throw new GemShapeError(`bad year "${r.year}" for code ${code}`);
    }
  }
  return rows;
}

/** Parse a GEM value cell. Blank, "-" or non-finite -> null (dropped, never imputed). */
export function gemValue(raw: string | undefined): number | null {
  const s = (raw ?? "").trim();
  if (!s || s === "-" || s.toLowerCase() === "n/a") return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

/**
 * Rows -> per-country ascending series for one column. Out-of-LAC codes are
 * ignored; for VEN the current code (first in GEM_ECONOMY_CODES) wins a year clash.
 */
export function gemSeriesByCountry(
  rows: Record<string, string>[],
  column: string,
): Map<string, SeriesPoint[]> {
  const pts = new Map<string, Map<number, { value: number; rank: number }>>();
  for (const r of rows) {
    const code = Number(r.code);
    const iso = CODE_TO_ISO3.get(code);
    if (!iso) continue;
    const v = gemValue(r[column]);
    if (v == null) continue;
    const year = Number(r.year);
    const rank = GEM_ECONOMY_CODES[iso].indexOf(code);
    const m = pts.get(iso) ?? new Map();
    const prev = m.get(year);
    if (!prev || rank < prev.rank) m.set(year, { value: v, rank });
    pts.set(iso, m);
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso, m] of pts) {
    const s = toSeries([...m.entries()].map(([year, p]) => ({ year, value: p.value })));
    if (s.length) out.set(iso, s);
  }
  return out;
}

export interface GemBuildOpts {
  /** Drop a country whose latest observation is older than this year. */
  minLatestYear: number;
  /** Coverage floor (countries). */
  floor?: number;
  log?: (msg: string) => void;
}

export function gemIndicatorsFromCsv(csv: string, opts: GemBuildOpts): IndicatorData[] {
  const { minLatestYear, floor = 8, log = (m) => console.warn(m) } = opts;
  const rows = assertGemKeyApsShape(csv);
  const out: IndicatorData[] = [];
  for (const pick of GEM_PICKS) {
    const all = gemSeriesByCountry(rows, pick.column);
    const byCountry = new Map<string, SeriesPoint[]>();
    const stale: string[] = [];
    for (const [iso, s] of all) {
      const last = s[s.length - 1].year;
      if (last < minLatestYear) stale.push(`${iso}:${last}`);
      else byCountry.set(iso, s);
    }
    if (stale.length) {
      log(`  [gem-key-aps] ${pick.spec.id}: dropped stale (<${minLatestYear}) ${stale.join(" ")}`);
    }
    if (byCountry.size < floor) {
      log(`  [gem-key-aps] ${pick.spec.id}: ${byCountry.size} countries < floor ${floor}, skipped`);
      continue;
    }
    out.push({ spec: { ...pick.spec, source_url: gemCountryUrl }, byCountry });
  }
  return out;
}

/** Form body for the export POST (all mapped LAC codes, all picks, all years). */
export function gemExportBody(token: string, firstYear = 2001, lastYear = new Date().getUTCFullYear()): URLSearchParams {
  const body = new URLSearchParams();
  body.append("_token", token);
  for (const codes of Object.values(GEM_ECONOMY_CODES)) {
    for (const c of codes) body.append("economy[]", String(c));
  }
  for (const p of GEM_PICKS) body.append("indicator[]", p.slug);
  for (let y = firstYear; y <= lastYear; y++) body.append("year[]", String(y));
  return body;
}

/** Extract the CSRF token from #form-key (throws GemShapeError if absent). */
export function gemCsrfToken(html: string): string {
  const form = html.indexOf('id="form-key"');
  const scope = form >= 0 ? html.slice(form) : html;
  const m = scope.match(/name="_token"[^>]*value="([^"]+)"/);
  if (!m) throw new GemShapeError("CSRF _token not found on /data/key-aps");
  return m[1];
}

function cookieHeader(res: Response): string {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  const list = h.getSetCookie ? h.getSetCookie() : (res.headers.get("set-cookie") ?? "").split(/,(?=\s*[A-Za-z_-]+=)/);
  return list.map((c) => c.split(";")[0].trim()).filter(Boolean).join("; ");
}

/** Live two-step fetch (GET session + token, POST export). Returns CSV text or null. */
export async function fetchGemKeyApsCsv(timeoutMs = 45_000): Promise<string | null> {
  try {
    const page = await fetch(GEM_KEY_APS_PAGE, {
      headers: { "User-Agent": BROWSER_UA, Accept: "text/html" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!page.ok) {
      console.warn(`  [gem-key-aps] GET key-aps HTTP ${page.status}`);
      return null;
    }
    const cookies = cookieHeader(page);
    const token = gemCsrfToken(await page.text());
    const res = await fetch(GEM_KEY_APS_EXPORT, {
      method: "POST",
      headers: {
        "User-Agent": BROWSER_UA,
        "Content-Type": "application/x-www-form-urlencoded",
        Referer: GEM_KEY_APS_PAGE,
        Cookie: cookies,
      },
      body: gemExportBody(token).toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const ctype = res.headers.get("content-type") ?? "";
    if (!res.ok) {
      console.warn(`  [gem-key-aps] POST export HTTP ${res.status}`);
      return null;
    }
    if (!ctype.includes("text/csv")) {
      throw new GemShapeError(`export content-type "${ctype}" is not text/csv`);
    }
    return await res.text();
  } catch (e) {
    if (e instanceof GemShapeError) throw e;
    console.warn(`  [gem-key-aps] fetch failed: ${(e as Error).message}`);
    return null;
  }
}

export const adapterGemKeyAps: Adapter = {
  name: "GEM Adult Population Survey key indicators",
  run: async () => {
    try {
      const csv = await fetchGemKeyApsCsv();
      if (!csv) return [];
      return gemIndicatorsFromCsv(csv, { minLatestYear: new Date().getUTCFullYear() - 2 });
    } catch (e) {
      console.error(`  [gem-key-aps] ${(e as Error).message}`);
      return [];
    }
  },
};
