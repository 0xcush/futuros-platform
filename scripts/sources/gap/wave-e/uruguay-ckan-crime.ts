/**
 * Uruguay · catalogodatos.gub.uy CKAN datastore — national homicide indicators.
 *
 * Captura-máxima / competitive depth: open CKAN SQL without WAF. Complements
 * SESNSP (MEX, currently egress-blocked) with a second national crime producer.
 * Single-geo by design (URY); clears honesty ≥2 years, not the 8-geo floor.
 */
import {
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  fetchJson,
  toSeries,
} from "../../lib";

const DS =
  "https://catalogodatos.gub.uy/api/3/action/datastore_search";

interface CkanRecord {
  año?: number | string;
  valor?: number | string;
}

interface Spec {
  resourceId: string;
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  citation_prefix: string;
  package_id: string;
}

const SPECS: Spec[] = [
  {
    resourceId: "b8b33ced-b90a-40d0-8e16-e963ace340e6",
    id: "uy_homicide_prosecution_rate",
    label_es: "Tasa de procesamientos por homicidios (Uruguay)",
    label_en: "Homicide prosecution rate (Uruguay)",
    unit: "por 100.000",
    citation_prefix: "uy-ckan-homicide-proc",
    package_id: "mides-indicador-6707",
  },
  {
    resourceId: "32622fd9-156d-4817-b3b6-a8123c045d96",
    id: "uy_homicide_report_rate",
    label_es: "Tasa de denuncia de homicidios consumados (Uruguay)",
    label_en: "Completed-homicide reporting rate (Uruguay)",
    unit: "por 100.000",
    citation_prefix: "uy-ckan-homicide-denuncia",
    package_id: "mides-indicador-10505",
  },
];

async function fetchSeries(resourceId: string): Promise<SeriesPoint[]> {
  const url = `${DS}?resource_id=${resourceId}&limit=500`;
  const json = await fetchJson<{
    success?: boolean;
    result?: { records?: CkanRecord[] };
  }>(url);
  if (!json?.success || !json.result?.records?.length) return [];
  const pts: Array<{ year: number; value: number }> = [];
  for (const r of json.result.records) {
    const year = Number(r.año);
    const value = Number(r.valor);
    if (!Number.isFinite(year) || !Number.isFinite(value)) continue;
    pts.push({ year, value });
  }
  return toSeries(pts);
}

export const adapterUruguayCkanCrime: Adapter = {
  name: "Uruguay CKAN homicide rates",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const s of SPECS) {
      const series = await fetchSeries(s.resourceId);
      if (series.length < 2) {
        console.warn(`  [uy-ckan] ${s.id}: only ${series.length} pts — skip`);
        continue;
      }
      out.push({
        spec: {
          id: s.id,
          label_es: s.label_es,
          label_en: s.label_en,
          unit: s.unit,
          good_direction: "down",
          pillars: ["seguridad"],
          source_key: "UY_CKAN",
          source_name: "Uruguay · Catálogo Nacional de Datos Abiertos (MIDES)",
          citation_prefix: s.citation_prefix,
          source_url: () =>
            `https://catalogodatos.gub.uy/dataset/${s.package_id}`,
        },
        byCountry: new Map([["URY", series]]),
      });
      console.log(`  [uy-ckan] ${s.id}: ${series.length} years`);
    }
    return out;
  },
};
