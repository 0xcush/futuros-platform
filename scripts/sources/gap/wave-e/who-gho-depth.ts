/**
 * WHO Global Health Observatory — depth expansion (immunization + NCD cascade
 * + HIV treatment coverage).
 *
 * The wired WHO GHO adapter (`adapterWHO` in ../../adapters.ts) already carries
 * 12 outcome indicators — UHC index, maternal/TB/suicide/road-traffic mortality,
 * obesity, alcohol, catastrophic spending, tobacco use, HALE, stunting. It
 * carries NO immunization coverage (a core UHC/child-health access measure) and
 * NO hypertension diagnosis/control coverage at the NATIONAL level — WHO_HIDR
 * (who-hidr.ts) only derives a sex-GAP for hypertension TREATMENT from a
 * different repository, never the raw national diagnosis/control cascade steps
 * from GHO itself. This module ships that depth from the SAME OData API the
 * wired adapter already uses, reusing the "WHO" source key (no new registry
 * entry) — a drop-in file per the source-gap program contract, so it never
 * touches the 4,400-line adapters.ts.
 *
 * Access (keyless, verified live 2026-08-24):
 *   GET https://ghoapi.azureedge.net/api/<CODE> — same endpoint, same shape as
 *   the wired WHO_INDICATORS loop. All four codes below return 200 with a
 *   non-empty `value` array and >=23/25 Futuros geographies:
 *     MCV2                 5,337 global rows · 25/25 LAC · through 2025
 *     NCD_HYP_DIAGNOSIS_C  19,170 global rows · 25/25 LAC · through 2019
 *     NCD_HYP_CONTROL_C    19,170 global rows · 25/25 LAC · through 2019
 *     HIV_ARTCOVERAGE      3,848 global rows · 23/25 LAC · through 2025
 *   Codes tried the same day that came back EMPTY on this API (not wired here):
 *   HRH_26, HRH_33 (physician/nursing density — 0 rows, likely retired from
 *   OData though still listed in /api/Indicator), dptv/mslv/poliov/fullv/bcgv
 *   (legacy WUENIC short-codes — 0 rows; MCV2/PCV3/ROTAC use the current
 *   long-form codes and DO return data), ESSENTIAL_HEALTH_SERVICES_COVERAGE
 *   (0 rows).
 *
 * Shape, matching the wired adapter exactly:
 *   - MCV2 and HIV_ARTCOVERAGE carry a null Dim1 (already the single national
 *     total — no sex/age cut to pick between).
 *   - NCD_HYP_DIAGNOSIS_C / NCD_HYP_CONTROL_C carry Dim1 in {SEX_BTSX, SEX_MLE,
 *     SEX_FMLE}; only SEX_BTSX (both sexes) is kept, same "total dimension"
 *     rule as WHO_TOTAL_DIMS in adapters.ts.
 *   - No LAC row across any of the four codes carries a `Comments` flag (the
 *     tobacco-projection trap in the wired adapter does not apply here) — still
 *     guarded defensively in case a future refresh introduces one.
 *
 * Deliberate omission: NCD_HYP_TREATMENT_C (the middle cascade step, diagnosis
 * → TREATMENT → control) is NOT shipped here — WHO_HIDR already derives a
 * sex-disaggregated GAP from that exact code (via a different repository, HIDR,
 * not this OData call), and shipping the raw national level here too would put
 * two independently-sourced numbers for the same indicator_abbr in the corpus.
 * Diagnosis and control, the steps HIDR does NOT touch, are shipped in full.
 *
 * Licence: WHO publishing policy — CC BY-NC-SA 3.0 IGO, same posture already
 * accepted for the wired WHO/WHO_GHED/WHO_HIDR/WHO_XMART sources.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, toSeries,
} from "../../lib";

const THIS_YEAR = new Date().getFullYear();
const isOurs = (iso3: string) => (ISO3_COUNTRIES as readonly string[]).includes(iso3);

// Mirrors WHO_TOTAL_DIMS in ../../adapters.ts — kept local so this file never
// imports from the giant module (source-gap program drop-in contract).
const TOTAL_DIMS = new Set(["BTSX", "SEX_BTSX", "TOTL", "ALL", "_T"]);

interface Pick {
  code: string;
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  citation_prefix: string;
}

const PICKS: Pick[] = [
  {
    code: "MCV2", id: "who_mcv2_coverage",
    label_es: "Cobertura de la segunda dosis de la vacuna contra el sarampión (MCV2)",
    label_en: "Measles-containing-vaccine second-dose (MCV2) immunization coverage",
    unit: "%", good_direction: "up",
    pillars: ["salud"], citation_prefix: "who-mcv2",
  },
  {
    code: "NCD_HYP_DIAGNOSIS_C", id: "who_hypertension_diagnosis",
    label_es: "Cobertura de diagnóstico de hipertensión en adultos de 30-79 años (cruda)",
    label_en:
      "Hypertension: diagnosis coverage among adults aged 30-79 with hypertension, crude (%)",
    unit: "%", good_direction: "up",
    pillars: ["salud"], citation_prefix: "who-hyp-diagnosis",
  },
  {
    code: "NCD_HYP_CONTROL_C", id: "who_hypertension_control",
    label_es:
      "Cobertura de tratamiento efectivo (hipertensión controlada) en adultos de 30-79 años (cruda)",
    label_en:
      "Hypertension: effective treatment coverage (controlled hypertension) among adults aged 30-79 with hypertension, crude (%)",
    unit: "%", good_direction: "up",
    pillars: ["salud"], citation_prefix: "who-hyp-control",
  },
  {
    code: "HIV_ARTCOVERAGE", id: "who_hiv_art_coverage",
    label_es: "Cobertura de terapia antirretroviral entre personas con VIH",
    label_en: "Estimated antiretroviral therapy coverage among people living with HIV (%)",
    unit: "%", good_direction: "up",
    pillars: ["salud", "cohesion-social-inclusion"], citation_prefix: "who-hiv-art-coverage",
  },
];

function recordUrl(code: string, iso3: string): string {
  return `https://ghoapi.azureedge.net/api/${code}?$filter=SpatialDim eq '${iso3}'`;
}

export const adapterWHOGHODepth: Adapter = {
  name: "WHO GHO depth (immunization + hypertension cascade + HIV ART)",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const p of PICKS) {
      const url = `https://ghoapi.azureedge.net/api/${p.code}`;
      const json = await fetchJson<{ value: any[] }>(url, { timeoutMs: 45_000 });
      if (!json?.value?.length) {
        console.warn(`  [who-gho-depth] ${p.id}: no OData value array`);
        continue;
      }
      const picked = new Map<string, Map<number, { v: number; total: boolean }>>();
      for (const r of json.value) {
        const iso3 = String(r.SpatialDim || "");
        if (!isOurs(iso3)) continue;
        const year = parseInt(r.TimeDim, 10);
        const v = r.NumericValue == null ? null : Number(r.NumericValue);
        if (v == null || !Number.isFinite(v) || !Number.isFinite(year)) continue;
        if (year > THIS_YEAR) continue;
        if (/this is a projection/i.test(String(r.Comments ?? ""))) continue;
        const dim1 = r.Dim1 == null ? null : String(r.Dim1);
        const total = dim1 == null || TOTAL_DIMS.has(dim1) || /_(TOTL|BTSX)$/.test(dim1);
        if (dim1 != null && !total) continue; // sex-cut row: national total only
        const m = picked.get(iso3) ?? new Map();
        const prev = m.get(year);
        if (!prev || (total && !prev.total)) m.set(year, { v, total });
        picked.set(iso3, m);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, m] of picked) {
        const series = toSeries([...m.entries()].map(([year, x]) => ({ year, value: x.v })));
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      if (byCountry.size < 8) {
        console.warn(`  [who-gho-depth] ${p.id}: only ${byCountry.size} countries — skipped`);
        continue;
      }
      const spec: IndicatorSpec = {
        id: p.id, label_es: p.label_es, label_en: p.label_en, unit: p.unit,
        good_direction: p.good_direction, pillars: p.pillars,
        source_key: "WHO", source_name: "OMS · Global Health Observatory",
        citation_prefix: p.citation_prefix,
        source_url: (iso3: string) => recordUrl(p.code, iso3),
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
