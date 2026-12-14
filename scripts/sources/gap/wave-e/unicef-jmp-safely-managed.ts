/**
 * UNICEF / WHO JMP — safely-managed water & sanitation (washdata ladder).
 *
 * Captura-máxima Phase A: wired corpus has basic water + open defecation;
 * safely-managed (SM) was the missing JMP step. Same engine / UNICEF key as
 * adapterUNICEF and wave-f exclusive-bf.
 */
import { makeSdmxAdapter, BROWSER_UA } from "../../lib";

const UNICEF_BASE = "https://sdmx.data.unicef.org/ws/public/sdmxapi/rest/data";
const deepLink = (code: string) => (iso3: string) =>
  `${UNICEF_BASE}/UNICEF,GLOBAL_DATAFLOW,1.0/${iso3}.${code}._T._T?format=csv&startPeriod=2000`;

export const adapterUnicefJmpSafelyManaged = makeSdmxAdapter({
  name: "unicef-jmp-safely-managed",
  base: UNICEF_BASE,
  ua: BROWSER_UA,
  flows: [
    {
      spec: {
        id: "unicef_safely_managed_water",
        label_es: "Población con agua potable gestionada de forma segura",
        label_en: "Population using safely managed drinking water services",
        unit: "%",
        good_direction: "up",
        pillars: ["salud", "infraestructura"],
        source_key: "UNICEF",
        source_name: "UNICEF · Data Warehouse (JMP)",
        citation_prefix: "unicef-ws-water-sm",
      },
      agency: "UNICEF",
      flow: "GLOBAL_DATAFLOW",
      key: (iso3) => `${iso3}.WS_PPL_W-SM._T._T`,
      dimFilters: { SEX: ["_T"] },
      deepLink: deepLink("WS_PPL_W-SM"),
    },
    {
      spec: {
        id: "unicef_safely_managed_sanitation",
        label_es: "Población con saneamiento gestionado de forma segura",
        label_en: "Population using safely managed sanitation services",
        unit: "%",
        good_direction: "up",
        pillars: ["salud", "infraestructura"],
        source_key: "UNICEF",
        source_name: "UNICEF · Data Warehouse (JMP)",
        citation_prefix: "unicef-ws-sanitation-sm",
      },
      agency: "UNICEF",
      flow: "GLOBAL_DATAFLOW",
      key: (iso3) => `${iso3}.WS_PPL_S-SM._T._T`,
      dimFilters: { SEX: ["_T"] },
      deepLink: deepLink("WS_PPL_S-SM"),
    },
  ],
});
