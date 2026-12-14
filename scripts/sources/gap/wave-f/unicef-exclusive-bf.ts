/**
 * UNICEF Data Warehouse — exclusive breastfeeding depth (`NT_BF_EXBF`).
 *
 * The wired UNICEF adapter (adapters.ts) already ships early initiation
 * (`NT_BF_EIBF`) but not exclusive breastfeeding under 6 months. Same SDMX
 * engine and same `UNICEF` source key (no new registry module).
 *
 * Live probe 2026-08-24: BRA 45.8% (2019), MEX 35.9% (2021); sparse survey
 * vintages, but enough geos clear the ≥8 / ≥2-obs floors.
 */
import { makeSdmxAdapter, BROWSER_UA } from "../../lib";

const UNICEF_BASE = "https://sdmx.data.unicef.org/ws/public/sdmxapi/rest/data";
const deepLink = (iso3: string) =>
  `${UNICEF_BASE}/UNICEF,GLOBAL_DATAFLOW,1.0/${iso3}.NT_BF_EXBF._T._T?format=csv&startPeriod=2000`;

export const adapterUnicefExclusiveBf = makeSdmxAdapter({
  name: "unicef-exclusive-bf",
  base: UNICEF_BASE,
  ua: BROWSER_UA,
  flows: [
    {
      spec: {
        id: "unicef_exclusive_breastfeeding",
        label_es: "Lactancia materna exclusiva (menores de 6 meses)",
        label_en: "Exclusive breastfeeding (under 6 months)",
        unit: "%",
        good_direction: "up",
        pillars: ["salud"],
        source_key: "UNICEF",
        source_name: "UNICEF · Data Warehouse",
        citation_prefix: "unicef-nt-bf-exbf",
      },
      agency: "UNICEF",
      flow: "GLOBAL_DATAFLOW",
      key: (iso3) => `${iso3}.NT_BF_EXBF._T._T`,
      dimFilters: { SEX: ["_T"] },
      deepLink,
    },
  ],
});
