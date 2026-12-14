/**
 * High-frequency ingest adapters. Isolated from year-grained gap-sources
 * so a CHIRPS legal hold or a missing FIRMS key cannot block NASA POWER.
 */
import { adapterBanxicoSie } from "./banxico-sie";
import { adapterBanxicoSieCsv } from "./banxico-sie-csv";
import { adapterCammesaDemand } from "./cammesa-demand";
import { adapterChilecompraOc } from "./chilecompra-oc-monthly";
import { adapterChirps } from "./climateserv-chirps";
import { adapterEmberMonthly } from "./ember-monthly";
import { adapterEmberMonthlyMix } from "./ember-monthly-mix";
import { adapterFaoAsis } from "./fao-asis";
import { adapterGfwIntegrated } from "./gfw-integrated-alerts";
import { adapterGhsCountryStats } from "./ghs-country-stats";
import { adapterHdxWfpPrices } from "./hdx-wfp-prices";
import { adapterMercadoPublicoCl } from "./mercado-publico-cl";
import { adapterMetaMovement } from "./meta-movement";
import { adapterNasaFirms } from "./nasa-firms";
import { adapterNasaPower } from "./nasa-power";
import { adapterOnsLoad } from "./ons-load";
import { adapterOnsReservoirs } from "./ons-reservoirs";
import { adapterOpenaqArchive } from "./openaq-archive";
import { adapterPahoDengue } from "./paho-dengue";
import { adapterCaRemittances } from "./remittances-monthly-ca";
import { adapterSentinel5pCo, adapterSentinel5pNo2 } from "./sentinel5p-tropomi";
import { adapterWikimediaTop } from "./wikimedia-top";
import type { HfAdapter, HfSource } from "./types";
import { HF_SOURCES } from "./types";

export const HF_ADAPTERS: readonly HfAdapter[] = [
  adapterNasaPower,
  adapterNasaFirms,
  adapterChirps,
  adapterEmberMonthly,
  adapterWikimediaTop,
  adapterGhsCountryStats,
  adapterFaoAsis,
  adapterGfwIntegrated,
  adapterMetaMovement,
  adapterBanxicoSie,
  adapterBanxicoSieCsv,
  adapterCammesaDemand,
  adapterHdxWfpPrices,
  adapterChilecompraOc,
  adapterEmberMonthlyMix,
  adapterOpenaqArchive,
  adapterOnsLoad,
  adapterOnsReservoirs,
  adapterMercadoPublicoCl,
  adapterPahoDengue,
  adapterCaRemittances,
  adapterSentinel5pCo,
  adapterSentinel5pNo2,
];

export const HF_ADAPTER_BY_SOURCE: Record<HfSource, HfAdapter> = {
  NASA_POWER: adapterNasaPower,
  NASA_FIRMS: adapterNasaFirms,
  CHIRPS: adapterChirps,
  EMBER_MONTHLY: adapterEmberMonthly,
  WIKIMEDIA_TOP: adapterWikimediaTop,
  GHS_COUNTRY_STATS: adapterGhsCountryStats,
  FAO_ASIS: adapterFaoAsis,
  GFW_INTEGRATED: adapterGfwIntegrated,
  META_MOVEMENT: adapterMetaMovement,
  BANXICO_SIE: adapterBanxicoSie,
  BANXICO_SIE_CSV: adapterBanxicoSieCsv,
  CAMMESA_DEMAND: adapterCammesaDemand,
  WFP_PRICES: adapterHdxWfpPrices,
  CHILECOMPRA_OC: adapterChilecompraOc,
  EMBER_MONTHLY_MIX: adapterEmberMonthlyMix,
  OPENAQ_ARCHIVE: adapterOpenaqArchive,
  ONS_LOAD: adapterOnsLoad,
  ONS_RESERVOIRS: adapterOnsReservoirs,
  MERCADO_PUBLICO_CL: adapterMercadoPublicoCl,
  PAHO_DENGUE: adapterPahoDengue,
  CA_REMITTANCES: adapterCaRemittances,
  SENTINEL5P_CO: adapterSentinel5pCo,
  SENTINEL5P_NO2: adapterSentinel5pNo2,
};

/** Daily keyless-or-optional-secret feed. CHIRPS is skippable via HF_SKIP_CHIRPS=1. */
export const HF_DAILY_SOURCES: readonly HfSource[] = ["NASA_POWER", "NASA_FIRMS", "CHIRPS", "GFW_INTEGRATED"];
export const HF_EMBER_SOURCES: readonly HfSource[] = ["EMBER_MONTHLY", "EMBER_MONTHLY_MIX"];
export const HF_WIKI_SOURCES: readonly HfSource[] = ["WIKIMEDIA_TOP"];
export const HF_GHS_SOURCES: readonly HfSource[] = ["GHS_COUNTRY_STATS"];
export const HF_ASIS_SOURCES: readonly HfSource[] = ["FAO_ASIS"];
export const HF_META_SOURCES: readonly HfSource[] = ["META_MOVEMENT"];
/** Remittances + SPEI (chart JSON) and FIX / target rate / TIIE / reserves (CSV). Distinct series, one feed. */
export const HF_BANXICO_SOURCES: readonly HfSource[] = ["BANXICO_SIE", "BANXICO_SIE_CSV"];
export const HF_WFP_SOURCES: readonly HfSource[] = ["WFP_PRICES"];
export const HF_CAMMESA_SOURCES: readonly HfSource[] = ["CAMMESA_DEMAND"];
export const HF_CHILECOMPRA_SOURCES: readonly HfSource[] = ["CHILECOMPRA_OC"];
export const HF_OPENAQ_SOURCES: readonly HfSource[] = ["OPENAQ_ARCHIVE"];
export const HF_ONS_SOURCES: readonly HfSource[] = ["ONS_LOAD", "ONS_RESERVOIRS"];
export const HF_PROCUREMENT_SOURCES: readonly HfSource[] = ["MERCADO_PUBLICO_CL"];
export const HF_PAHO_SOURCES: readonly HfSource[] = ["PAHO_DENGUE"];
export const HF_REMITTANCES_SOURCES: readonly HfSource[] = ["CA_REMITTANCES"];
export const HF_S5P_SOURCES: readonly HfSource[] = ["SENTINEL5P_CO", "SENTINEL5P_NO2"];

export function adaptersFor(sources: readonly HfSource[]): HfAdapter[] {
  return sources.map((s) => HF_ADAPTER_BY_SOURCE[s]);
}

export { HF_SOURCES };
export { adapterChirps } from "./climateserv-chirps";
export { adapterEmberMonthly, EMBER_MONTHLY_IN_FILE, EMBER_MONTHLY_NOT_IN_FILE } from "./ember-monthly";
export { adapterFaoAsis, asisAnnualUrl } from "./fao-asis";
export { adapterGfwIntegrated, GFW_KEY_ENV } from "./gfw-integrated-alerts";
export { adapterGhsCountryStats, GHS_ZIP_URL } from "./ghs-country-stats";
export { adapterMetaMovement, META_LANDING } from "./meta-movement";
export { adapterNasaFirms, FIRMS_KEY_ENV } from "./nasa-firms";
export { adapterNasaPower } from "./nasa-power";
export { adapterWikimediaTop } from "./wikimedia-top";
export { adapterBanxicoSie, BANXICO_SERIES, banxicoSeriesUrl } from "./banxico-sie";
export { adapterBanxicoSieCsv } from "./banxico-sie-csv";
export { adapterCammesaDemand, cammesaSeriesUrl, CAMMESA_CSV_URL } from "./cammesa-demand";
export { adapterHdxWfpPrices, wfpDatasetUrl, WFP_HDX_SLUGS } from "./hdx-wfp-prices";
export { adapterChilecompraOc } from "./chilecompra-oc-monthly";
export { adapterEmberMonthlyMix } from "./ember-monthly-mix";
export { adapterOpenaqArchive } from "./openaq-archive";
export { adapterOnsLoad, onsBalancoUrl, ONS_LOAD_DATASET_PAGE } from "./ons-load";
export { adapterOnsReservoirs, earUrl as onsEarUrl, enaUrl as onsEnaUrl } from "./ons-reservoirs";
export { adapterMercadoPublicoCl, MP_TICKET_ENV } from "./mercado-publico-cl";
export { adapterPahoDengue } from "./paho-dengue";
export { adapterCaRemittances, REMIT_GEOS, REMIT_SKIPPED } from "./remittances-monthly-ca";
export { adapterSentinel5pCo, adapterSentinel5pNo2, S5P_ATTRIBUTION } from "./sentinel5p-tropomi";
export { CAPITAL_POINTS, GEO_METHOD_CAPITAL, assertCapitalCoverage } from "./capitals";
export { COUNTRY_BBOXES, GEO_METHOD_BBOX } from "./bboxes";
export { loadStore, writeStore, snapshotHfCounts, storePath, HF_DIR, purgeUnpublishedHfStores } from "./store";
export type { HfAdapter, HfAdapterResult, HfObservation, HfSource } from "./types";
export { PUBLISHED_HF_SOURCES, isPublishedHfSource } from "./types";
