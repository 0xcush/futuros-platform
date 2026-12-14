/**
 * Ecuador · datosabiertos.gob.ec — intentional homicides (Ministerio del Interior).
 *
 * CKAN package `homicidios-intencionales` exposes a multi-year microdata XLSX
 * (2014–2025). Futuros aggregates row counts by year of `fecha_infraccion`
 * (Excel serial → calendar year) and drops the incomplete current calendar year.
 * Graduated from Firecrawl/CKAN discovery to direct curl of the resource URL.
 */
import * as XLSX from "xlsx";
import {
  type Adapter,
  type IndicatorData,
  fetchBuffer,
  toSeries,
} from "../../lib";

const XLSX_URL =
  "https://www.datosabiertos.gob.ec/dataset/0ec65ab4-e6ab-40ab-aab9-c91e912f9faf/resource/36b055c8-e10c-4e57-ba25-3046ca5ef15d/download/mdi_homicidiosintencionales_pm_2014_2025.xlsx";
const PACKAGE_URL =
  "https://www.datosabiertos.gob.ec/dataset/homicidios-intencionales";
const SHEET = "1. Homicidios Intencionales";

export const adapterEcHomicide: Adapter = {
  name: "Ecuador MDI intentional homicide victims",
  run: async () => {
    const buf = await fetchBuffer(XLSX_URL, { timeoutMs: 180_000 });
    if (!buf) {
      console.warn("  [ec-homicide] xlsx unreachable");
      return [];
    }
    let wb: XLSX.WorkBook;
    try {
      wb = XLSX.read(Buffer.from(buf), { type: "buffer" });
    } catch (e) {
      console.warn(`  [ec-homicide] xlsx read failed: ${e}`);
      return [];
    }
    const sheet = wb.Sheets[SHEET];
    if (!sheet) {
      console.warn(`  [ec-homicide] missing sheet ${SHEET}`);
      return [];
    }
    const rows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: null,
    }) as unknown[][];
    if (rows.length < 3) {
      console.warn("  [ec-homicide] empty sheet");
      return [];
    }
    const hdr = (rows[0] as unknown[]).map((h) => String(h ?? ""));
    const iFecha = hdr.indexOf("fecha_infraccion");
    if (iFecha < 0) {
      console.warn("  [ec-homicide] no fecha_infraccion column");
      return [];
    }
    const nowY = new Date().getFullYear();
    const counts = new Map<number, number>();
    for (const raw of rows.slice(1)) {
      const r = raw as unknown[];
      const cell = r[iFecha];
      let year: number | undefined;
      if (typeof cell === "number") {
        const d = XLSX.SSF.parse_date_code(cell);
        year = d?.y;
      } else {
        const m = String(cell ?? "").match(/(20\d{2})/);
        if (m) year = Number(m[1]);
      }
      if (!year || !Number.isFinite(year) || year < 2010 || year >= nowY) continue;
      counts.set(year, (counts.get(year) ?? 0) + 1);
    }
    const series = toSeries(
      [...counts.entries()].map(([year, value]) => ({ year, value })),
    );
    if (series.length < 2) {
      console.warn(`  [ec-homicide] only ${series.length} years`);
      return [];
    }
    console.log(
      `  [ec-homicide] ${series.length} years · ${series[0]!.year}-${series.at(-1)!.year}`,
    );
    const out: IndicatorData = {
      spec: {
        id: "ec_mdi_homicide_victims",
        label_es: "Víctimas de homicidio intencional (MDI Ecuador)",
        label_en: "Intentional homicide victims (Ecuador MDI)",
        unit: "víctimas",
        good_direction: "down",
        pillars: ["seguridad"],
        source_key: "EC_DATOS",
        source_name:
          "Ecuador · datosabiertos.gob.ec · Homicidios Intencionales (MDI)",
        citation_prefix: "ec-datos-homicidio",
        source_url: () => XLSX_URL,
      },
      byCountry: new Map([["ECU", series]]),
    };
    return [out];
  },
};
