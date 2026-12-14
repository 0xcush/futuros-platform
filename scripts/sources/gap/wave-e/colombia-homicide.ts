/**
 * Colombia · MinDefensa homicide victims via datos.gov.co (Socrata).
 *
 * Dataset m8fd-ahd9 updated 2026-08. Annual sum(cantidad) by year of
 * fecha_hecho. Drops the incomplete current calendar year.
 */
import {
  type Adapter,
  type IndicatorData,
  fetchJson,
  toSeries,
} from "../../lib";

const SOQL =
  "https://www.datos.gov.co/resource/m8fd-ahd9.json" +
  "?$select=date_extract_y(fecha_hecho)%20as%20y,sum(cantidad)%20as%20n" +
  "&$group=y&$order=y&$limit=50";

export const adapterColombiaHomicide: Adapter = {
  name: "Colombia MinDefensa homicide victims",
  run: async () => {
    const rows = await fetchJson<Array<{ y?: string; n?: string }>>(SOQL);
    if (!Array.isArray(rows) || rows.length === 0) {
      console.warn("  [col-homicide] SoQL failed");
      return [];
    }
    const nowY = new Date().getFullYear();
    const pts: Array<{ year: number; value: number }> = [];
    for (const r of rows) {
      const year = parseInt(String(r.y), 10);
      const value = Number(r.n);
      if (!Number.isFinite(year) || !Number.isFinite(value)) continue;
      if (year >= nowY) continue; // partial year
      pts.push({ year, value });
    }
    const series = toSeries(pts);
    if (series.length < 2) {
      console.warn(`  [col-homicide] only ${series.length} years`);
      return [];
    }
    console.log(`  [col-homicide] ${series.length} years · ${series[0]!.year}-${series.at(-1)!.year}`);
    const out: IndicatorData = {
      spec: {
        id: "col_homicide_victims",
        label_es: "Víctimas de homicidio (MinDefensa Colombia)",
        label_en: "Homicide victims (Colombia MinDefensa)",
        unit: "víctimas",
        good_direction: "down",
        pillars: ["seguridad"],
        source_key: "COL_DATOS",
        source_name: "Colombia · datos.gov.co · MinDefensa HOMICIDIO",
        citation_prefix: "col-datos-homicidio",
        source_url: () => "https://www.datos.gov.co/resource/m8fd-ahd9.json",
      },
      byCountry: new Map([["COL", series]]),
    };
    return [out];
  },
};
