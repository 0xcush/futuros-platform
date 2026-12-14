/**
 * Chile · Víctimas de Homicidios Consumados (VHC) microdata workbook.
 *
 * Firecrawl agent (2026-09-12) found the stable XLSX deep-link on
 * prevenciondehomicidios.cl (official unified homicide-victim database).
 * Futuros aggregates victim rows by `ID_ANO` and takes the published
 * `Tasa Nacional Proy 2024` column (value varies by year despite the name).
 * Drops the incomplete current calendar year (2026 = primer semestre).
 */
import * as XLSX from "xlsx";
import {
  type Adapter,
  type IndicatorData,
  fetchBuffer,
  toSeries,
} from "../../lib";

const XLSX_URL =
  "https://prevenciondehomicidios.cl/wp-content/uploads/2026/09/Base_de_Datos_VHC_2018_PS2026_VF.xlsx";
const SHEET = "Base de Datos";

export const adapterClVhcHomicide: Adapter = {
  name: "Chile VHC consummated homicide victims",
  run: async () => {
    const buf = await fetchBuffer(XLSX_URL, { timeoutMs: 120_000 });
    if (!buf) {
      console.warn("  [cl-vhc] xlsx unreachable");
      return [];
    }
    let wb: XLSX.WorkBook;
    try {
      wb = XLSX.read(Buffer.from(buf), { type: "buffer" });
    } catch (e) {
      console.warn(`  [cl-vhc] xlsx read failed: ${e}`);
      return [];
    }
    const sheet = wb.Sheets[SHEET];
    if (!sheet) {
      console.warn(`  [cl-vhc] missing sheet ${SHEET}`);
      return [];
    }
    const rows = XLSX.utils.sheet_to_json(sheet) as Array<Record<string, unknown>>;
    if (!rows.length) {
      console.warn("  [cl-vhc] empty sheet");
      return [];
    }
    const nowY = new Date().getFullYear();
    const counts = new Map<number, number>();
    const rates = new Map<number, number>();
    for (const r of rows) {
      const year = Number(r.ID_ANO);
      if (!Number.isFinite(year) || year < 2010 || year >= nowY) continue;
      counts.set(year, (counts.get(year) ?? 0) + 1);
      const rate = Number(r["Tasa Nacional Proy 2024"]);
      if (Number.isFinite(rate)) rates.set(year, rate);
    }
    const countSeries = toSeries(
      [...counts.entries()].map(([year, value]) => ({ year, value })),
    );
    const rateSeries = toSeries(
      [...rates.entries()].map(([year, value]) => ({ year, value })),
    );
    if (countSeries.length < 2) {
      console.warn(`  [cl-vhc] only ${countSeries.length} years`);
      return [];
    }
    console.log(
      `  [cl-vhc] ${countSeries.length} years · ${countSeries[0]!.year}-${countSeries.at(-1)!.year}`,
    );
    const out: IndicatorData[] = [
      {
        spec: {
          id: "cl_vhc_homicide_victims",
          label_es: "Víctimas de homicidios consumados (VHC Chile)",
          label_en: "Consummated homicide victims (Chile VHC)",
          unit: "víctimas",
          good_direction: "down",
          pillars: ["seguridad"],
          source_key: "CL_VHC",
          source_name:
            "Chile · Prevención de Homicidios · Base VHC (víctimas consumadas)",
          citation_prefix: "cl-vhc-victims",
          source_url: () => XLSX_URL,
        },
        byCountry: new Map([["CHL", countSeries]]),
      },
    ];
    if (rateSeries.length >= 2) {
      out.push({
        spec: {
          id: "cl_vhc_homicide_rate",
          label_es: "Tasa nacional de homicidios consumados (VHC Chile)",
          label_en: "National consummated homicide rate (Chile VHC)",
          unit: "por 100 000",
          good_direction: "down",
          pillars: ["seguridad"],
          source_key: "CL_VHC",
          source_name:
            "Chile · Prevención de Homicidios · tasa nacional VHC",
          citation_prefix: "cl-vhc-rate",
          source_url: () => XLSX_URL,
        },
        byCountry: new Map([["CHL", rateSeries]]),
      });
    }
    return out;
  },
};
