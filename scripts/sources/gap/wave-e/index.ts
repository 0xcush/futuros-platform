/**
 * gap/wave-e/ — source-gap wave E adapters.
 *
 * Same drop-in contract as `gap/` itself (see ../index.ts): one self-contained
 * module per source, spread into GAP_ADAPTERS. Citation metadata for each source
 * key lives in `src/lib/gap-sources-e/<slug>.ts` and must land in the same
 * commit — an adapter whose `source_key` has no registry entry resolves to
 * UNKNOWN and fails the fail-closed `check-source-links` build gate.
 *
 * Exception: `rsf-press-freedom` and `ndgain-country-index` reuse the `RSF`
 * and `NDGAIN` keys already registered in the MAIN `src/lib/source-registry.ts`
 * (they already back the isolated `press-freedom.json` / `risk-inputs.json`
 * side files these two adapters bridge into parameter-cache), so no new
 * `src/lib/gap-sources-e/<slug>.ts` file was needed for them.
 */
import type { Adapter } from "../../lib";
import { adapterBISCbpol } from "./bis-cbpol";
import { edgarGhgAdapter } from "./edgar-ghg";
import { adapterGITOCOCIndex } from "./gitoc-ocindex";
import { hdxHapiAdapter } from "./hdx-hapi";
import { adapterIDBSocialIndicators } from "./idb-scl";
import { adapterIgarapeHomicide } from "./igarape-homicide";
import { adapterIMFDataMapper } from "./imf-datamapper";
import { adapterImfGfsCofog, adapterImfGfsMainAggregates } from "./imf-gfs";
import { ripestatAdapter, mlabNdtAdapter } from "./net-measurement";
import { ochaFtsAdapter } from "./ocha-fts";
import { adapterOECComplexity, adapterOECTradeStructure } from "./oec-trade";
import { sipriMilexAdapter } from "./sipri-milex";
import { unEgdiAdapter } from "./un-egdi";
import { adapterUnodcCts } from "./unodc-cts";
import { adapterWorldBankEntrepreneurship, adapterWorldBankEnterpriseSurveys, adapterWorldBankInformalEconomy } from "./wb-business";
import { adapterWorldBankRemittances } from "./wb-remittances";
import { adapterUnicefJmpSafelyManaged } from "./unicef-jmp-safely-managed";
import { adapterPefaAssessments } from "./pefa";
import { adapterUruguayCkanCrime } from "./uruguay-ckan-crime";
import { adapterColombiaHomicide } from "./colombia-homicide";
import { adapterUniandesAiRegulation } from "./uniandes-ai-regulation";
import { adapterCeleAiLegislation } from "./cele-ai-legislation";
import { adapterGiraiResponsibleAi } from "./girai-responsible-ai";
import { adapterPeIneiHomicide } from "./pe-inei-homicide";
import { adapterEcHomicide } from "./ec-homicide";
import { adapterClVhcHomicide } from "./cl-vhc-homicide";
import { adapterGdeltProtestIntensity } from "./gdelt-protest-intensity";
import { adapterViirsNtlMean } from "./viirs-ntl-mean";
import { adapterIDEAElectoralSystemDesign } from "./idea-databases";
import { adapterIPUParline } from "./ipu-parline";
import { adapterOcdsProcurement } from "./ocds-procurement";
import { adapterWHOGHED } from "./who-ghed";
import { adapterWHOHIDR } from "./who-hidr";
import { adapterWHOxMart } from "./who-xmart";
import { adapterWHOGHODepth } from "./who-gho-depth";
import { adapterCepalstatExpansion } from "./cepalstat-expansion";
import { adapterDesInventarSendai } from "./desinventar-sendai";
import { adapterFreedomHouseFiw } from "./freedom-house-fiw";
import { adapterCckpTasAnomaly } from "./cckp-tas-anomaly";
import { adapterOecdStip } from "./oecd-stip";
import { rsfPressFreedomAdapter } from "./rsf-press-freedom";
import { ndgainCountryIndexAdapter } from "./ndgain-country-index";

export const WAVE_E_ADAPTERS: Adapter[] = [
  adapterCepalstatExpansion,
  adapterDesInventarSendai,
  adapterFreedomHouseFiw,
  adapterCckpTasAnomaly,
  adapterOecdStip,
  rsfPressFreedomAdapter,
  ndgainCountryIndexAdapter,
  adapterIDEAElectoralSystemDesign,
  adapterIPUParline,
  adapterOcdsProcurement,
  adapterWHOGHED,
  adapterWHOHIDR,
  adapterWHOxMart,
  adapterWHOGHODepth,
  adapterBISCbpol,
  edgarGhgAdapter,
  adapterGITOCOCIndex,
  hdxHapiAdapter,
  adapterIDBSocialIndicators,
  adapterIgarapeHomicide,
  adapterIMFDataMapper,
  adapterImfGfsCofog,
  adapterImfGfsMainAggregates,
  adapterWorldBankRemittances,
  adapterUnicefJmpSafelyManaged,
  adapterPefaAssessments,
  adapterUruguayCkanCrime,
  adapterColombiaHomicide,
  adapterUniandesAiRegulation,
  adapterCeleAiLegislation,
  adapterGiraiResponsibleAi,
  adapterPeIneiHomicide,
  adapterEcHomicide,
  adapterClVhcHomicide,
  adapterGdeltProtestIntensity,
  adapterViirsNtlMean,
  ripestatAdapter,
  mlabNdtAdapter,
  ochaFtsAdapter,
  adapterOECComplexity,
  adapterOECTradeStructure,
  sipriMilexAdapter,
  unEgdiAdapter,
  adapterUnodcCts,
  adapterWorldBankEntrepreneurship,
  adapterWorldBankEnterpriseSurveys,
  adapterWorldBankInformalEconomy,
];
