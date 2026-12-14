/**
 * Global Forest Watch · annual tree cover loss by country (UMD / Hansen).
 *
 * Datasets on the keyless GFW Data API (verified live 2026-09-30):
 *   gadm__tcl__iso_change   per ISO3 × loss year × threshold × context flags
 *   gadm__tcl__iso_summary  per ISO3 × threshold (tree cover extent in 2000)
 * `/dataset/<ds>/<version>/download/csv?sql=` answers keyless (a 307 to the
 * versioned object; fetch follows redirects). Optional `GFW_API_KEY` is sent as
 * `x-api-key` when set (GFW ToS), same as scripts/sources/hf/gfw-integrated-alerts.ts.
 *
 * Gotchas (all verified against the live API):
 *   1. The `/latest/` alias lagged a year behind (v20250515, data to 2024) while
 *      v20260424 carries 2025. We resolve the newest version from
 *      GET /dataset/<ds> (versions[-1]) and fall back to the pin only when that
 *      metadata call fails. Never silently use `/latest/`.
 *   2. Mixed-case column names must be double-quoted in SQL, or the API 400s.
 *   3. Always filter `umd_tree_cover_density_2000__threshold = 30` (the GFW
 *      default). Rows exist per threshold; omitting the filter double-counts.
 *   4. Primary forest = `is__umd_regional_primary_forest_2001 = true`. The
 *      primary-forest baseline is 2001, so GFW reports primary LOSS from 2002;
 *      the 2001 row is dropped (see PRIMARY_FIRST_YEAR).
 *   5. Loss is GROSS tree cover loss, not net deforestation. It includes fire,
 *      hurricane and plantation-rotation loss (JAM 2025 jump fits Hurricane
 *      Melissa). good_direction "down" with that caveat in the methodology.
 *
 * Countries with no row for a year are simply absent (no imputation). BHS/BRB
 * come back from the API but are not in ISO3_COUNTRIES and are dropped.
 * Citation prefixes are gfw-tcl-/gfw-tclpct-/gfw-tclemis-/gfw-primloss- so the
 * ingest prune never touches the older gfw-forest and gfw-fires archetype ids.
 * ADM1 (gadm__tcl__adm1_change) needs a GADM→geoBoundaries crosswalk: follow-up.
 */
import {
  ISO3_COUNTRIES,
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  parseCsv, toSeries,
} from "../../lib";

export const GFW_API = "https://data-api.globalforestwatch.org";
export const GFW_TCL_CHANGE_DS = "gadm__tcl__iso_change";
export const GFW_TCL_SUMMARY_DS = "gadm__tcl__iso_summary";
/** Last version verified by hand (2025 loss year). Fallback only. */
export const GFW_TCL_PINNED_VERSION = "v20260424";
export const GFW_TCL_KEY_ENV = "GFW_API_KEY";
export const GFW_TCL_THRESHOLD = 30;
export const PRIMARY_FIRST_YEAR = 2002;
const MIN_COUNTRIES = 8;

const ATLAS = new Set<string>(ISO3_COUNTRIES as readonly string[]);

export function gfwCountryDashboardUrl(iso3: string): string {
  return `https://www.globalforestwatch.org/dashboards/country/${iso3.toUpperCase()}/`;
}

function isoList(isos: readonly string[]): string {
  return isos.map((i) => `'${i}'`).join(",");
}

export function gfwTclChangeSql(isos: readonly string[], primaryOnly = false): string {
  return (
    `SELECT iso, umd_tree_cover_loss__year AS y, SUM(umd_tree_cover_loss__ha) AS ha, ` +
    `SUM("gfw_full_extent_gross_emissions__Mg_CO2e") AS co2 FROM data ` +
    `WHERE umd_tree_cover_density_2000__threshold = ${GFW_TCL_THRESHOLD} ` +
    (primaryOnly ? `AND is__umd_regional_primary_forest_2001 = true ` : "") +
    `AND iso IN (${isoList(isos)}) GROUP BY iso, umd_tree_cover_loss__year`
  );
}

export function gfwTclExtentSql(isos: readonly string[]): string {
  return (
    `SELECT iso, SUM(umd_tree_cover_extent_2000__ha) AS ext FROM data ` +
    `WHERE umd_tree_cover_density_2000__threshold = ${GFW_TCL_THRESHOLD} ` +
    `AND iso IN (${isoList(isos)}) GROUP BY iso`
  );
}

export function gfwDownloadCsvUrl(dataset: string, version: string, sql: string): string {
  return `${GFW_API}/dataset/${dataset}/${version}/download/csv?sql=${encodeURIComponent(sql)}`;
}

/** Newest version from dataset metadata; `versions` is ascending. */
export function pickNewestVersion(meta: unknown): string | null {
  const vs = (meta as { data?: { versions?: unknown } } | null)?.data?.versions;
  if (!Array.isArray(vs) || !vs.length) return null;
  const valid = vs.filter((v): v is string => typeof v === "string" && /^v\d{8}/.test(v));
  if (!valid.length) return null;
  return [...valid].sort().at(-1) ?? null;
}

async function gfwGet(url: string, timeoutMs = 90_000, retries = 2): Promise<string | null> {
  const key = (process.env[GFW_TCL_KEY_ENV] ?? "").trim();
  const headers: Record<string, string> = { "User-Agent": "futuros-ingest/1.0 (+https://futuros.xyz)" };
  if (key) headers["x-api-key"] = key;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return await res.text();
      if (attempt === retries) {
        console.warn(`  [gfw-tcl] HTTP ${res.status} ${url.slice(0, 110)}`);
        return null;
      }
    } catch (e) {
      if (attempt === retries) {
        console.warn(`  [gfw-tcl] failed ${url.slice(0, 110)}: ${(e as Error).message}`);
        return null;
      }
    }
    await new Promise((r) => setTimeout(r, 750 * (attempt + 1)));
  }
  return null;
}

export async function resolveGfwVersion(dataset: string): Promise<string> {
  const txt = await gfwGet(`${GFW_API}/dataset/${dataset}`, 30_000, 1);
  let v: string | null = null;
  try { v = txt ? pickNewestVersion(JSON.parse(txt)) : null; } catch { v = null; }
  if (!v) {
    console.warn(`  [gfw-tcl] could not resolve ${dataset} versions; using pin ${GFW_TCL_PINNED_VERSION}`);
    return GFW_TCL_PINNED_VERSION;
  }
  if (v < GFW_TCL_PINNED_VERSION) {
    console.warn(`  [gfw-tcl] ${dataset} newest ${v} is older than pin ${GFW_TCL_PINNED_VERSION}; using pin`);
    return GFW_TCL_PINNED_VERSION;
  }
  return v;
}

function isCsv(text: string | null): text is string {
  if (!text) return false;
  const head = text.slice(0, 200).toLowerCase();
  return !head.includes("<html") && !head.trim().startsWith("{") && /"?iso"?/.test(head);
}

/**
 * Pure: CSV rows (iso, y, <field>) → by-country ascending series.
 * Drops non-Atlas ISO codes, non-finite values, years before `firstYear`,
 * and countries with fewer than `minPoints` points. Values are rounded but
 * never filled.
 */
export function seriesFromGfwRows(
  rows: Record<string, string>[],
  field: string,
  opts: { scale?: number; digits?: number; firstYear?: number; minPoints?: number } = {},
): Map<string, SeriesPoint[]> {
  const { scale = 1, digits = 1, firstYear = 2001, minPoints = 2 } = opts;
  const f = 10 ** digits;
  const byIso = new Map<string, Array<{ year: number; value: number }>>();
  for (const r of rows) {
    const iso = String(r.iso ?? "").trim().toUpperCase();
    if (!ATLAS.has(iso)) continue;
    const year = parseInt(String(r.y ?? ""), 10);
    const raw = String(r[field] ?? "").trim();
    if (!raw) continue;
    const v = Number(raw);
    if (!Number.isFinite(year) || year < firstYear || !Number.isFinite(v)) continue;
    const arr = byIso.get(iso) ?? [];
    arr.push({ year, value: Math.round((v / scale) * f) / f });
    byIso.set(iso, arr);
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso, pts] of byIso) {
    const s = toSeries(pts);
    if (s.length >= minPoints) out.set(iso, s);
  }
  return out;
}

/** Pure: extent CSV rows (iso, ext) → ISO3 → ha of tree cover in 2000 (>0 only). */
export function extentFromGfwRows(rows: Record<string, string>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    const iso = String(r.iso ?? "").trim().toUpperCase();
    if (!ATLAS.has(iso)) continue;
    const raw = String(r.ext ?? "").trim();
    const v = raw ? Number(raw) : NaN;
    if (Number.isFinite(v) && v > 0) out.set(iso, v);
  }
  return out;
}

/** Pure: loss(ha) / extent2000(ha) × 100. Countries without an extent are dropped. */
export function lossPctOfExtent(
  loss: Map<string, SeriesPoint[]>,
  extent: Map<string, number>,
): Map<string, SeriesPoint[]> {
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso, s] of loss) {
    const ext = extent.get(iso);
    if (!ext) continue;
    out.set(iso, s.map((p) => ({ year: p.year, value: Math.round((p.value / ext) * 100 * 1e4) / 1e4 })));
  }
  return out;
}

const BASE = {
  pillars: ["medio-ambiente-clima"],
  source_key: "GFW_TCL",
  source_name: "Global Forest Watch (WRI) · UMD Hansen Tree Cover Loss",
  source_url: gfwCountryDashboardUrl,
} as const;

export const GFW_TCL_SPECS: Record<"loss" | "primary" | "pct" | "emis", IndicatorSpec> = {
  loss: {
    ...BASE, pillars: [...BASE.pillars],
    id: "gfw_tree_cover_loss_ha",
    label_es: "Pérdida de cobertura arbórea (dosel >30%)",
    label_en: "Tree cover loss (canopy >30%)",
    unit: "ha",
    good_direction: "down",
    citation_prefix: "gfw-tcl",
  },
  primary: {
    ...BASE, pillars: [...BASE.pillars],
    id: "gfw_primary_forest_loss_ha",
    label_es: "Pérdida de bosque primario húmedo tropical",
    label_en: "Humid tropical primary forest loss",
    unit: "ha",
    good_direction: "down",
    citation_prefix: "gfw-primloss",
  },
  pct: {
    ...BASE, pillars: [...BASE.pillars],
    id: "gfw_tree_cover_loss_pct_extent2000",
    label_es: "Pérdida anual de cobertura arbórea como % de la extensión del año 2000",
    label_en: "Annual tree cover loss as % of 2000 tree cover extent",
    unit: "%",
    good_direction: "down",
    citation_prefix: "gfw-tclpct",
  },
  emis: {
    ...BASE, pillars: [...BASE.pillars],
    id: "gfw_forest_loss_gross_emissions_mtco2e",
    label_es: "Emisiones brutas por pérdida de cobertura arbórea",
    label_en: "Gross emissions from tree cover loss",
    unit: "Mt CO2e",
    good_direction: "down",
    citation_prefix: "gfw-tclemis",
  },
};

export const adapterGfwTreeCoverLoss: Adapter = {
  name: "GFW tree cover loss (UMD Hansen)",
  run: async () => {
    const out: IndicatorData[] = [];
    const isos = [...ISO3_COUNTRIES];
    const vChange = await resolveGfwVersion(GFW_TCL_CHANGE_DS);
    const vSummary = await resolveGfwVersion(GFW_TCL_SUMMARY_DS);

    const allText = await gfwGet(gfwDownloadCsvUrl(GFW_TCL_CHANGE_DS, vChange, gfwTclChangeSql(isos)));
    if (!isCsv(allText)) {
      console.warn("  [gfw-tcl] tree cover loss CSV unavailable; skipping all GFW TCL indicators");
      return [];
    }
    const allRows = parseCsv(allText);
    const loss = seriesFromGfwRows(allRows, "ha", { digits: 1 });
    const emis = seriesFromGfwRows(allRows, "co2", { scale: 1e6, digits: 3 });

    const primText = await gfwGet(gfwDownloadCsvUrl(GFW_TCL_CHANGE_DS, vChange, gfwTclChangeSql(isos, true)));
    const primary = isCsv(primText)
      ? seriesFromGfwRows(parseCsv(primText), "ha", { digits: 1, firstYear: PRIMARY_FIRST_YEAR })
      : new Map<string, SeriesPoint[]>();

    const extText = await gfwGet(gfwDownloadCsvUrl(GFW_TCL_SUMMARY_DS, vSummary, gfwTclExtentSql(isos)));
    const extent = isCsv(extText) ? extentFromGfwRows(parseCsv(extText)) : new Map<string, number>();
    const pct = lossPctOfExtent(loss, extent);

    const pairs: Array<[IndicatorSpec, Map<string, SeriesPoint[]>]> = [
      [GFW_TCL_SPECS.loss, loss],
      [GFW_TCL_SPECS.primary, primary],
      [GFW_TCL_SPECS.pct, pct],
      [GFW_TCL_SPECS.emis, emis],
    ];
    for (const [spec, byCountry] of pairs) {
      if (byCountry.size < MIN_COUNTRIES) {
        console.warn(`  [gfw-tcl] ${spec.id}: ${byCountry.size} countries (<${MIN_COUNTRIES}); skipped`);
        continue;
      }
      out.push({ spec, byCountry });
    }
    return out;
  },
};
