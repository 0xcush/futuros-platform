/**
 * IMF Government Finance Statistics — COFOG + main aggregates.
 *
 * COFOG (education / health / social protection / public order) previously
 * rode the DBnomics mirror of IMF/GFSCOFOG. That mirror last indexed
 * 2025-08-31 and froze tip years at 2023 while api.imf.org SDMX 3.0
 * (IMF.STA:GFS_COFOG) already carries 2024 (and PAN 2025). Repointed
 * 2026-10 to the Fund's own SDMX 3.0 endpoint.
 *
 * Key shape (central government, % of total expenditure):
 *   {COUNTRY}.S1311.G2MF.{GF09|GF07|GF10|GF03}_T.POTO_PT.A
 *
 * Main aggregates (GFSMAB tax revenue + social benefits % GDP) stay on
 * DBnomics — the feed-stale finding is COFOG-only, and GFSMAB tip years
 * still match the Fund.
 *
 * Citations: the exact api.imf.org data URL filtered to one country.
 */
import {
  ISO3_COUNTRIES,
  ISO3_TO_ISO2,
  ISO2_TO_ISO3,
  makeDbnomicsAdapter,
  fetchJson,
  toSeries,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
} from "../../lib";

const OURS = new Set<string>(ISO3_COUNTRIES as readonly string[]);

/** COFOG function code → indicator metadata (same ids as the DBnomics era). */
const COFOG_PICKS: Array<{
  fn: string;
  id: string;
  label_es: string;
  label_en: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  citation_prefix: string;
}> = [
  {
    fn: "GF09",
    id: "imf_gfs_cofog_education_pct_exp",
    label_es: "Gasto en educación (% del gasto total del gobierno central, GFS COFOG)",
    label_en: "Education expenditure (% of central-government total, GFS COFOG)",
    good_direction: "up",
    pillars: ["educacion", "gobernanza-democratica"],
    citation_prefix: "imf-gfs-cofog-edu",
  },
  {
    fn: "GF07",
    id: "imf_gfs_cofog_health_pct_exp",
    label_es: "Gasto en salud (% del gasto total del gobierno central, GFS COFOG)",
    label_en: "Health expenditure (% of central-government total, GFS COFOG)",
    good_direction: "up",
    pillars: ["salud", "gobernanza-democratica"],
    citation_prefix: "imf-gfs-cofog-health",
  },
  {
    fn: "GF10",
    id: "imf_gfs_cofog_social_protection_pct_exp",
    label_es: "Gasto en protección social (% del gasto total del gobierno central, GFS COFOG)",
    label_en: "Social protection expenditure (% of central-government total, GFS COFOG)",
    good_direction: "up",
    pillars: ["cohesion-social-inclusion", "gobernanza-democratica"],
    citation_prefix: "imf-gfs-cofog-social",
  },
  {
    fn: "GF03",
    id: "imf_gfs_cofog_public_order_pct_exp",
    label_es: "Gasto en orden público y seguridad (% del gasto total del gobierno central, GFS COFOG)",
    label_en: "Public order & safety expenditure (% of central-government total, GFS COFOG)",
    good_direction: "neutral",
    pillars: ["seguridad", "gobernanza-democratica"],
    citation_prefix: "imf-gfs-cofog-order",
  },
];

function cofogUrl(fn: string, countries: string[]): string {
  const geos = countries.join("+");
  return (
    `https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.STA/GFS_COFOG/+` +
    `/${geos}.S1311.G2MF.${fn}_T.POTO_PT.A?c%5BTIME_PERIOD%5D=ge:2000`
  );
}

function cofogDeepLink(fn: string, iso3: string): string {
  return (
    `https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.STA/GFS_COFOG/+` +
    `/${iso3}.S1311.G2MF.${fn}_T.POTO_PT.A?c%5BTIME_PERIOD%5D=ge:2000`
  );
}

/** Parse one IMF SDMX 3.0 JSON payload into ISO3 → series. */
function parseImfSdmx3(json: any): Map<string, SeriesPoint[]> {
  const out = new Map<string, SeriesPoint[]>();
  const structure = json?.data?.structures?.[0];
  const dataset = json?.data?.dataSets?.[0];
  if (!structure || !dataset?.series) return out;

  const seriesDims: any[] = structure.dimensions?.series ?? [];
  const obsDims: any[] = structure.dimensions?.observation ?? [];
  const countryDim = seriesDims.find((d) => d.id === "COUNTRY" || d.id === "REF_AREA");
  const timeDim = obsDims.find((d) => d.id === "TIME_PERIOD");
  if (!countryDim || !timeDim) return out;

  const countries: string[] = (countryDim.values ?? []).map((v: any) => v.id ?? v.value);
  const years: number[] = (timeDim.values ?? []).map((v: any) =>
    parseInt(String(v.value ?? v.id), 10),
  );

  for (const [key, series] of Object.entries<any>(dataset.series)) {
    const idxs = key.split(":").map((s) => parseInt(s, 10));
    const countryIdx = seriesDims.indexOf(countryDim);
    const iso3 = countries[idxs[countryIdx] ?? idxs[0]];
    if (!iso3 || !OURS.has(iso3)) continue;
    const pts: Array<{ year: number; value: number | null }> = [];
    for (const [idx, cell] of Object.entries<any>(series.observations ?? {})) {
      const year = years[parseInt(idx, 10)];
      const raw = Array.isArray(cell) ? cell[0] : cell;
      if (raw == null || raw === "NA") {
        pts.push({ year, value: null });
        continue;
      }
      const value = Number(raw);
      pts.push({ year, value: Number.isFinite(value) ? value : null });
    }
    const seriesPts = toSeries(pts.filter((p) => Number.isFinite(p.year)));
    if (seriesPts.length >= 2) out.set(iso3, seriesPts);
  }
  return out;
}

/** COFOG central-government expenditure shares (% of total expenditure). */
export const adapterImfGfsCofog: Adapter = {
  name: "IMF GFS COFOG (central government)",
  run: async () => {
    const isos = [...OURS];
    const out: IndicatorData[] = [];
    for (const pick of COFOG_PICKS) {
      const url = cofogUrl(pick.fn, isos);
      let json: any;
      try {
        json = await fetchJson(url, { timeoutMs: 90_000 });
      } catch (e) {
        console.warn(`  [imf-gfs-cofog] ${pick.fn} fetch failed: ${(e as Error).message}`);
        continue;
      }
      const byCountry = parseImfSdmx3(json);
      if (byCountry.size < 8) {
        console.warn(`  [imf-gfs-cofog] ${pick.id}: only ${byCountry.size} countries - skipped`);
        continue;
      }
      const spec: IndicatorSpec = {
        id: pick.id,
        label_es: pick.label_es,
        label_en: pick.label_en,
        unit: "% del gasto",
        good_direction: pick.good_direction,
        pillars: pick.pillars,
        source_key: "IMF_GFS",
        source_name: "FMI · Government Finance Statistics (COFOG)",
        citation_prefix: pick.citation_prefix,
        source_url: (iso3) => cofogDeepLink(pick.fn, iso3),
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};

const ISO2S = (ISO3_COUNTRIES as readonly string[])
  .map((iso3) => ISO3_TO_ISO2[iso3])
  .filter(Boolean) as string[];

function gfsMask(_isos: string[], indicator: string): string {
  return indicator.replace("{ISO2}", ISO2S.join("+"));
}

function isoFromGfsCode(code: string): string {
  const iso2 = (code.split(".")[1] ?? "").toUpperCase();
  return ISO2_TO_ISO3[iso2] ?? "";
}

const mabDeep =
  (cl: string) =>
  (iso3: string) => {
    const iso2 = ISO3_TO_ISO2[iso3];
    return `https://db.nomics.world/IMF/GFSMAB/A.${iso2}.S13.XDC_R_B1GQ.${cl}`;
  };

/** GFSMAB composition (% of GDP) — tax revenue + social benefits (not in FPP). */
export const adapterImfGfsMainAggregates: Adapter = makeDbnomicsAdapter({
  name: "IMF GFS main aggregates (composition)",
  specs: [
    {
      provider: "IMF",
      dataset: "GFSMAB",
      indicator: "A.{ISO2}.S13.XDC_R_B1GQ.G11__Z",
      mask: gfsMask,
      isoFromCode: isoFromGfsCode,
      deepLink: mabDeep("G11__Z"),
      spec: {
        id: "imf_gfs_tax_revenue_pct_gdp",
        label_es: "Ingresos tributarios del gobierno general (% del PIB, GFS)",
        label_en: "General-government tax revenue (% of GDP, GFS)",
        unit: "% del PIB",
        good_direction: "up",
        pillars: ["trabajo-economia", "gobernanza-democratica"],
        source_key: "IMF_GFS",
        source_name: "FMI · Government Finance Statistics (main aggregates)",
        citation_prefix: "imf-gfs-tax-rev",
      },
    },
    {
      provider: "IMF",
      dataset: "GFSMAB",
      indicator: "A.{ISO2}.S13.XDC_R_B1GQ.G27__Z",
      mask: gfsMask,
      isoFromCode: isoFromGfsCode,
      deepLink: mabDeep("G27__Z"),
      spec: {
        id: "imf_gfs_social_benefits_pct_gdp",
        label_es: "Prestaciones sociales del gobierno general (% del PIB, GFS)",
        label_en: "General-government social benefits (% of GDP, GFS)",
        unit: "% del PIB",
        good_direction: "neutral",
        pillars: ["cohesion-social-inclusion", "trabajo-economia"],
        source_key: "IMF_GFS",
        source_name: "FMI · Government Finance Statistics (main aggregates)",
        citation_prefix: "imf-gfs-soc-ben",
      },
    },
  ],
});
