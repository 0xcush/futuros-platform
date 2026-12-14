/**
 * JME wasting — UNICEF/WHO/World Bank Joint Malnutrition Estimates, wasting.
 *
 * The existing JME adapter (`gap/child-nutrition.ts`) takes stunting and
 * overweight from UNICEF's country-estimates workbook. Wasting lives in the
 * expanded JME release, on a different file and cadence. UNICEF's landing
 * is Cloudflare-gated from this environment (HTTP 403 on the .xlsx), so the
 * machine surface used here is the WHO GHO OData republication of the same
 * inter-agency series (`NUTRITION_WH_2`): the both-sexes, all-ages-under-5
 * survey point WHO publishes per country. That is the JME wasting prevalence
 * (weight-for-height < −2 SD), not a Futuros estimate.
 *
 * Access (keyless, verified live 2026-08-22):
 *   https://ghoapi.azureedge.net/api/NUTRITION_WH_2?$filter=SpatialDim eq 'BRA'
 *   → 200, hundreds of breakdown rows. National both-sexes is the row whose
 *   Dim1 and Dim2 are null. Years are survey years (sparse), never a modelled
 *   annual fill — gaps stay gaps.
 *
 * Deliberate omissions: sex and age cuts (they are not the SDG 2.2 headline);
 * `wast5` (empty for BRA on this probe); numbers-affected.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, toSeries,
} from "../../lib";

const GHO = "https://ghoapi.azureedge.net/api/NUTRITION_WH_2";

interface GhoRow {
  SpatialDim?: string;
  TimeDim?: number | string;
  NumericValue?: number | string;
  Dim1?: string | null;
  Dim2?: string | null;
  Date?: string;
}

function ghoUrl(iso3: string): string {
  return `${GHO}?$filter=SpatialDim%20eq%20'${iso3}'`;
}

export const adapterJmeWasting: Adapter = {
  name: "JME wasting (WHO GHO NUTRITION_WH_2)",
  run: async () => {
    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const filter = `SpatialDim in (${[...ours].map((c) => `'${c}'`).join(",")})`;
    const json = await fetchJson<{ value?: GhoRow[] }>(
      `${GHO}?$filter=${encodeURIComponent(filter)}`,
      { timeoutMs: 90_000 },
    );
    const rows = json?.value ?? [];
    if (!rows.length) {
      console.warn("  [jme-wasting] GHO returned no rows");
      return [];
    }

    // iso → year → { value, date } — keep the newest Date when a year has
    // several national rows (survey revisions).
    const byIso = new Map<string, Map<number, { value: number; date: string }>>();
    for (const r of rows) {
      const iso = String(r.SpatialDim ?? "").toUpperCase();
      if (!ours.has(iso)) continue;
      if (r.Dim1 != null && String(r.Dim1).trim() !== "") continue;
      if (r.Dim2 != null && String(r.Dim2).trim() !== "") continue;
      const year = Number(r.TimeDim);
      const value = Number(r.NumericValue);
      if (!Number.isFinite(year) || !Number.isFinite(value)) continue;
      const date = String(r.Date ?? "");
      let byYear = byIso.get(iso);
      if (!byYear) { byYear = new Map(); byIso.set(iso, byYear); }
      const prev = byYear.get(year);
      if (!prev || date > prev.date) byYear.set(year, { value, date });
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, byYear] of byIso) {
      const series = toSeries([...byYear].map(([year, p]) => ({ year, value: p.value })));
      if (series.length >= 2) byCountry.set(iso, series);
    }
    if (byCountry.size < 8) {
      console.warn(`  [jme-wasting] only ${byCountry.size} countries — skipped`);
      return [];
    }

    const spec: IndicatorSpec = {
      id: "jme_wasting_prevalence",
      label_es: "Emaciación (desnutrición aguda) en menores de 5 años",
      label_en: "Wasting prevalence among children under 5",
      unit: "% de menores de 5 años",
      good_direction: "down",
      pillars: ["salud", "cohesion-social-inclusion"],
      source_key: "JME_WASTING",
      source_name: "UNICEF/OMS/Banco Mundial · JME (emaciación, vía OMS GHO)",
      citation_prefix: "jme-wasting",
      source_url: (iso3) => ghoUrl(iso3),
    };
    return [{ spec, byCountry }];
  },
};
