/**
 * DHS StatCompiler — child malnutrition, national + the ADM1 feed the
 * companion script `scripts/ingest-adm1-malnutrition.ts` consumes.
 *
 * JME (already wired) is the modelled inter-agency series. DHS is the
 * survey-round record: a value exists only in years with a DHS/AIS/MIS
 * anthropometry module, never as an annual fill. Thirteen of the 25 Futuros
 * geos have a StatCompiler country code; the other twelve are a named gap,
 * not a fabricated series. Peru's latest *department* stunting in this API
 * is 2012 — later ENDES rounds are not in StatCompiler; that vintage stays
 * the vintage.
 *
 * Access (keyless, verified live 2026-08-22):
 *   https://api.dhsprogram.com/rest/dhs/data?countryIds=PE&indicatorIds=CN_NUTS_C_HA2&breakdown=national&f=json
 *
 * Floor: DHS is inherently ~13 geos, so the 8-country rule still applies
 * (13 ≥ 8). A country with a single survey year is dropped.
 *
 * Deliberate omissions: `Región natural:*` aggregates (not ADM1); sex cuts;
 * ENDI Ecuador (password-gated, no machine bulletin — see endi.ts).
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, toSeries,
} from "../../lib";

/** DHS StatCompiler 2-letter codes for the 13 LAC geos the API actually has. */
export const DHS_ISO3_TO_CODE: Record<string, string> = {
  BOL: "BO", BRA: "BR", COL: "CO", DOM: "DR", SLV: "ES",
  GTM: "GU", GUY: "GY", HTI: "HT", HND: "HN", MEX: "MX",
  NIC: "NC", PRY: "PY", PER: "PE",
};

export const DHS_CODE_TO_ISO3: Record<string, string> = Object.fromEntries(
  Object.entries(DHS_ISO3_TO_CODE).map(([iso, code]) => [code, iso]),
);

const INDICATORS = [
  {
    code: "CN_NUTS_C_HA2", id: "dhs_stunting_prevalence",
    label_es: "Desnutrición crónica (retraso del crecimiento) en menores de 5 años · DHS",
    label_en: "Stunting prevalence among children under 5 · DHS",
    citation_prefix: "dhs-stunting",
    good_direction: "down" as const,
    pillars: ["salud", "cohesion-social-inclusion"],
  },
  {
    code: "CN_NUTS_C_WH2", id: "dhs_wasting_prevalence",
    label_es: "Emaciación (desnutrición aguda) en menores de 5 años · DHS",
    label_en: "Wasting prevalence among children under 5 · DHS",
    citation_prefix: "dhs-wasting",
    good_direction: "down" as const,
    pillars: ["salud"],
  },
  {
    code: "CN_NUTS_C_WHP", id: "dhs_overweight_prevalence",
    label_es: "Sobrepeso en menores de 5 años · DHS",
    label_en: "Overweight prevalence among children under 5 · DHS",
    citation_prefix: "dhs-overweight",
    good_direction: "down" as const,
    pillars: ["salud"],
  },
];

interface DhsRow {
  DHS_CountryCode?: string;
  SurveyYear?: number | string;
  Value?: number | string;
  CharacteristicCategory?: string;
  CharacteristicLabel?: string;
  IsPreferred?: number | string;
  IndicatorId?: string;
}

interface DhsPage {
  Data?: DhsRow[];
  TotalPages?: number;
  Page?: number;
  RecordCount?: number;
}

export function dhsRecordUrl(code: string, dhsCountry: string, breakdown: "national" | "subnational" = "national"): string {
  return (
    `https://api.dhsprogram.com/rest/dhs/data?countryIds=${dhsCountry}` +
    `&indicatorIds=${code}&breakdown=${breakdown}&f=json`
  );
}

async function fetchAllPages(url: string): Promise<DhsRow[]> {
  const first = await fetchJson<DhsPage>(url + "&perpage=5000&page=1", { timeoutMs: 60_000 });
  const rows = [...(first?.Data ?? [])];
  const pages = Number(first?.TotalPages ?? 1);
  for (let p = 2; p <= pages && p <= 20; p++) {
    const next = await fetchJson<DhsPage>(`${url}&perpage=5000&page=${p}`, { timeoutMs: 60_000 });
    rows.push(...(next?.Data ?? []));
  }
  return rows;
}

export const adapterDhsNutrition: Adapter = {
  name: "DHS StatCompiler child nutrition",
  run: async () => {
    const codes = Object.values(DHS_ISO3_TO_CODE).join(",");
    const out: IndicatorData[] = [];
    for (const pick of INDICATORS) {
      const url =
        `https://api.dhsprogram.com/rest/dhs/data?countryIds=${codes}` +
        `&indicatorIds=${pick.code}&breakdown=national`;
      const rows = await fetchAllPages(url);
      const raw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of rows) {
        const iso = DHS_CODE_TO_ISO3[String(r.DHS_CountryCode ?? "").toUpperCase()];
        if (!iso) continue;
        if (String(r.CharacteristicCategory ?? "") !== "Total") continue;
        const year = Number(r.SurveyYear);
        const value = Number(r.Value);
        if (!Number.isFinite(year) || !Number.isFinite(value)) continue;
        const arr = raw.get(iso) ?? [];
        arr.push({ year, value });
        raw.set(iso, arr);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, arr] of raw) {
        const s = toSeries(arr);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      // DHS is 13 geos by construction; keep the 8-country floor so a
      // half-empty indicator does not ship as "regional coverage".
      if (byCountry.size < 8) {
        console.warn(`  [dhs] ${pick.id}: only ${byCountry.size} countries — skipped`);
        continue;
      }
      const spec: IndicatorSpec = {
        id: pick.id,
        label_es: pick.label_es,
        label_en: pick.label_en,
        unit: "% de menores de 5 años",
        good_direction: pick.good_direction,
        pillars: pick.pillars,
        source_key: "DHS",
        source_name: "DHS Program · STATCompiler",
        citation_prefix: pick.citation_prefix,
        source_url: (iso3) => dhsRecordUrl(pick.code, DHS_ISO3_TO_CODE[iso3] ?? "", "national"),
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
