import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * EIA International Energy Statistics (INTL) · energy use, intensity and grid
 * losses, wave I. Adapter: scripts/sources/gap/wave-i/eia-ies.ts.
 *
 * Why a separate key from "EIA": the existing EIA registry entry
 * (src/lib/registry/situational-awareness.ts) hard-codes a url_template that
 * points every `eia-*` citation at the electricity-generation facet. These
 * series need their own facet, so they get their own key and `eia-ies-*`
 * prefixes, which GAP_PREFIX_RULES resolve before the built-in `eia-` rule.
 * source_name stays identical to the EIA adapter's so the publisher is still
 * counted once as a "fuente primaria".
 *
 * License posture: US federal government work, public domain (17 U.S.C. §105;
 * eia.gov/about/copyrights_reuse.php). Attribution requested.
 */

export const EIA_IES_KEY = "EIA_IES";
export const EIA_IES_LANDING = "https://www.eia.gov/international/data/world";
const EIA_BROWSER = "https://www.eia.gov/opendata/browser/international";

/** One published series per concept: INTL.<productId>-<activityId>-<ISO3>-<unitId>.A */
export interface EiaFacet { productId: number; activityId: number; unitId: string }

export const EIA_IES_FACETS = {
  "eia-ies-epc": { productId: 47, activityId: 33, unitId: "MBTUPP" },
  "eia-ies-eint": { productId: 47, activityId: 34, unitId: "TBTUUSDPP" },
  "eia-ies-loss": { productId: 2, activityId: 9, unitId: "BKWH" },
} as const satisfies Record<string, EiaFacet>;

export type EiaIesPrefix = keyof typeof EIA_IES_FACETS;

/** Deep link to the exact INTL series in EIA's open-data browser, for one country. */
export function eiaBrowserUrl(f: EiaFacet, iso3: string): string {
  return (
    `${EIA_BROWSER}?frequency=annual&data=value&facets=` +
    `activityId%3A${f.activityId}%3BproductId%3A${f.productId}` +
    `%3BcountryRegionId%3A${iso3.toUpperCase()}%3BunitId%3A${f.unitId}`
  );
}

/** Citation id `<prefix>-<iso3>-<year>` back to its series deep link. */
export function eiaIesUrlForId(id: string): string {
  const lc = id.toLowerCase();
  for (const [prefix, facet] of Object.entries(EIA_IES_FACETS)) {
    if (!lc.startsWith(`${prefix}-`)) continue;
    const m = lc.slice(prefix.length + 1).match(/^([a-z]{3})(?:-|$)/);
    if (m) return eiaBrowserUrl(facet, m[1]); // "latam-<year>" never matches (5 letters)
  }
  return EIA_IES_LANDING;
}

export const SOURCES: SourceModule["SOURCES"] = {
  [EIA_IES_KEY]: {
    ...srcMeta({
      key: EIA_IES_KEY,
      acronym: "EIA",
      full: "EIA · U.S. Energy Information Administration (International Energy Statistics: uso, intensidad y pérdidas)",
      agency: "U.S. Energy Information Administration",
      jurisdiction: "Global (24-25 países Futuros según serie)",
      url_root: EIA_IES_LANDING,
      cadence: "Anual (archivo masivo INTL.zip, actualización continua; última revisión 2026-09-21).",
      cadence_en: "Annual (bulk INTL.zip file, continuous updates; last revision 2026-09-21).",
      cadence_pt: "Anual (arquivo em massa INTL.zip, atualização contínua; última revisão 2026-09-21).",
      methodology:
        "La EIA de EE.UU. armoniza estadísticas energéticas de casi todos los países a partir de fuentes nacionales e internacionales. Futuros toma del archivo masivo abierto INTL tres series anuales: consumo de energía primaria por habitante (millones de Btu por persona), consumo de energía por unidad de PIB (miles de Btu por dólar a paridad de poder adquisitivo, según la base de PIB de la EIA) y pérdidas de distribución eléctrica como porcentaje de la electricidad disponible (generación neta más importaciones menos exportaciones), este último calculado por Futuros con las cuatro series publicadas del mismo año. Se descarta el país cuyo dato más reciente supera el umbral de vigencia de dos años; nada se imputa. Trinidad y Tobago no tiene series por habitante ni de intensidad. Obra de dominio público del gobierno de EE.UU.",
      methodology_en:
        "The U.S. EIA harmonizes energy statistics for almost every country from national and international sources. Futuros takes three annual series from the open INTL bulk file: primary energy consumption per person (million Btu per person), energy consumption per unit of GDP (thousand Btu per dollar at purchasing power parity, on EIA's GDP basis) and electricity distribution losses as a percentage of available electricity (net generation plus imports minus exports), the last computed by Futuros from the four published series for the same year. A country whose latest point is older than the two-year freshness threshold is dropped; nothing is imputed. Trinidad and Tobago has no per-person or intensity series. Public-domain work of the U.S. government.",
      methodology_pt:
        "A EIA dos EUA harmoniza estatísticas energéticas de quase todos os países a partir de fontes nacionais e internacionais. A Futuros usa três séries anuais do arquivo em massa aberto INTL: consumo de energia primária por habitante (milhões de Btu por pessoa), consumo de energia por unidade de PIB (milhares de Btu por dólar em paridade de poder de compra, na base de PIB da EIA) e perdas de distribuição elétrica como percentual da eletricidade disponível (geração líquida mais importações menos exportações), este último calculado pela Futuros com as quatro séries publicadas do mesmo ano. O país cujo dado mais recente ultrapassa o limiar de vigência de dois anos é descartado; nada é imputado. Trinidad e Tobago não tem séries por habitante nem de intensidade. Obra de domínio público do governo dos EUA.",
      tier: "primary",
      license: "open",
    }),
    url_template: eiaIesUrlForId,
  },
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["eia-ies-epc-", EIA_IES_KEY],
  ["eia-ies-eint-", EIA_IES_KEY],
  ["eia-ies-loss-", EIA_IES_KEY],
];
