/**
 * Source registry — maps source-acronym keys to full agency metadata.
 *
 * The registry is the substrate of the Q8 moat: every number on screen
 * resolves to a primary-source record within 2 clicks. Each entry must
 * provide enough metadata to (a) attribute the data, (b) deep-link to a
 * dataset, (c) describe the methodology, and (d) state update cadence.
 *
 * Citation IDs in `public/data/citations.json` follow a prefix convention
 * (`wb-…`, `oecd-…`, `gov-…`, `corr-…`, `event-…`). `inferSourceKey`
 * resolves a citation_id back to a registry entry by prefix + heuristics.
 */

import type { Citation } from "../types/parameter";
import { countryByIso, extraCountryByIso } from "../data/geographies";
import { GAP_SOURCE_REGISTRY, GAP_PREFIX_RULES } from "./gap-sources";
import { GOVERNANCE_INDICES_SOURCES } from "./registry/governance-indices";
import { ISO3_TO_ISO2_WB, ISO3_TO_TI_SLUG, RSF_COUNTRY_SLUGS, parseMultiId } from "./registry/helpers";

/** Ember deep-link helpers (inlined from scripts/sources/gap/ember-links.ts). */
const EMBER_URL_ROOT = "https://ember-energy.org/data/yearly-electricity-data/";
const EMBER_EXPLORER = "https://ember-energy.org/data/electricity-data-explorer/";
const EMBER_COUNTRY_PAGES: Record<string, string> = {
  ARG: "argentina", BRA: "brazil", CHL: "chile", MEX: "mexico",
};
const EMBER_ENTITY: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belize", BOL: "Bolivia", BRA: "Brazil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "Dominican Republic (the)",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haiti",
  JAM: "Jamaica", MEX: "Mexico", NIC: "Nicaragua", PAN: "Panama", PER: "Peru",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Suriname", TTO: "Trinidad and Tobago",
  URY: "Uruguay", VEN: "Venezuela (Bolivarian Republic of)",
};
type EmberDataset = "generation" | "emissions" | "capacity" | "demand";
function emberDatasetFor(prefix: string): EmberDataset {
  if (/^ember-(co2-intensity|power-co2)/.test(prefix)) return "emissions";
  if (/capacity/.test(prefix)) return "capacity";
  if (/demand/.test(prefix)) return "demand";
  return "generation";
}
function emberCountryUrl(iso3: string | undefined, dataset: EmberDataset = "generation"): string {
  const iso = iso3?.toUpperCase();
  if (!iso) return EMBER_URL_ROOT;
  const slug = EMBER_COUNTRY_PAGES[iso];
  if (slug) return `https://ember-energy.org/countries-and-regions/${slug}/`;
  const entity = EMBER_ENTITY[iso];
  if (!entity) return EMBER_URL_ROOT;
  return `${EMBER_EXPLORER}?data=${dataset}&entity=${encodeURIComponent(entity)}`;
}

import { SITUATIONAL_AWARENESS_SOURCES } from "./registry/situational-awareness";
import instrumentSourceKeys from "../../public/data/regulation/_id-source-key.json";

export type SourceKey =
  | "WB"
  | "OECD"
  | "IDB"
  | "ECLAC"
  | "PAHO"
  | "INEGI"
  | "IBGE"
  | "INDEC"
  | "DANE"
  | "INE"
  | "INEI"
  | "INPE"
  | "ONEI"
  | "IHSI"
  | "STATIN"
  | "CSO_TT"
  | "BOS_GY"
  | "GBS_SR"
  | "BCB"
  | "BCB_PIX"
  | "SII_CHL"
  | "CONAB"
  | "DENUE"
  | "ICFES"
  | "IMSS"
  | "OSM_GEOFABRIK"
  | "PNCP_BRA"
  | "SECOP_COL"
  | "SIAP"
  | "TSE"
  | "BANXICO"
  | "BCRA"
  | "BCV"
  | "BCRP"
  | "BCRD"
  | "MEPYD"
  | "MIP_DO"
  | "BCB_BO"
  // Curated national NSO / central-bank layer (Caribbean + Central America).
  | "BANGUAT"
  | "INIDE"
  | "INEC_PA"
  | "MEF_PA"
  | "BOJ"
  | "PIOJ"
  | "SIB_BZ"
  | "CBB_BB"
  | "ENCOVI"
  | "BRH"
  | "CBOB"
  | "UDAPE"
  | "BCH"
  | "IUDPAS"
  // First-party expansion (BRA/CHL/CRI/ARG/URY/ECU/SLV national sources).
  | "IPEA"
  | "FBSP"
  | "BCCH"
  | "MDS_CL"
  | "CEAD"
  | "INEC_CR"
  | "BCCR"
  | "OIJ"
  | "SNIC"
  | "MI_UY"
  | "BCE"
  | "PNC_SV"
  | "BCR_SV"
  // Fiscal & external-sector (treasuries / finance ministries / central banks).
  | "STN"
  | "SHCP"
  | "MECON_AR"
  | "DIPRES"
  | "MHCP_CO"
  | "BANREP"
  | "BCU"
  // External financing & trade (remittances / FDI / exports).
  | "CREDPUB_DO"
  | "BCN"
  | "SE_MX"
  // Energy & digital sovereignty (grid operators / energy & telecom regulators).
  | "EPE"
  | "ANATEL"
  | "COORD_CL"
  | "SUBTEL"
  | "ICE_CR"
  | "SUTEL"
  | "MIEM_UY"
  | "URSEC"
  | "XM_CO"
  | "MINTIC"
  | "CAMMESA"
  | "SEN_AR"
  | "CONATEL_PY"
  | "ARCONEL"
  | "ARCOTEL"
  | "MEM_DO"
  | "AMM_GT"
  | "CNEE_GT"
  | "ASEP_PA"
  | "CNDC_BO"
  | "ATT_BO"
  | "MINEDUC"
  | "MINDEF"
  | "MININT"
  | "MEP"
  | "MICITT"
  | "INMLCF"
  | "SESNSP"
  | "JNE"
  | "CRE"
  | "SENER"
  | "COCHILCO"
  | "ITAIPU"
  | "ANDE"
  | "YLB"
  | "IMF"
  | "ITU"
  | "USGS"
  | "CELAC"
  | "UCA"
  | "COTIDIANO"
  | "CIFRA"
  | "FACTUM"
  | "OFISCAL"
  | "EPOCH"
  | "HAI"
  | "IEA"
  | "IRENA"
  | "ILOSTAT"
  | "UNICEF"
  | "UNCTAD"
  | "WTO"
  | "WHO"
  | "UIS"
  | "UIS_ERCE"
  | "GBIF"
  | "GFW_TCL"
  | "OPENALEX"
  | "CW"
  | "UNSD"
  | "UNHCR"
  | "OWID"
  | "GITHUB"
  | "PEERINGDB"
  | "TI_CPI"
  // Multi-source gap fill (medio-ambiente, seguridad, justicia, gobernanza).
  | "CLIMATE_TRACE"
  | "PTS"
  | "IDEA"
  | "EMBER"
  | "WID"
  | "WJP"
  | "BTI"
  | "IBP"
  | "HERITAGE"
  | "RSF"
  | "OGP"
  | "HFI"
  | "VDEM"
  | "PEN"
  | "EXA"
  | "PERPLEXITY"
  | "GDELT"
  | "RSS"
  | "GAZETTE"
  | "SIGNAL"
  // Social / real-time "pulse" layer (scripts/sources/social.ts, bake-trends.ts).
  | "REDDIT"
  | "YOUTUBE"
  | "GOOGLE_TRENDS"
  | "PULSE"
  | "GDL"
  // Phase: pilot/citation integrity — institutions referenced by pilot sources.
  | "BIS"
  | "CAF"
  | "CIDH"
  | "CNJ"
  | "CONAGUA"
  | "EITI"
  | "IFT"
  | "UNODC"
  | "WMO"
  | "NIST"
  | "W3C"
  | "AEPD"
  | "AGESIC"
  | "AFD"
  | "ALADI"
  | "ANTAQ"
  | "ASOBANCARIA"
  | "CADE"
  | "CIAT"
  | "CHILECOMPRA"
  | "CVM"
  | "DEIS"
  | "MSAL_AR"
  | "DGEEC"
  | "MAPBIOMAS"
  | "MEF_UY"
  | "MINEM_PE"
  | "MINJUS_AR"
  | "OEFA"
  | "SEP_MX"
  | "INEP_BR"
  | "MEC_UY"
  | "MEC_AR"
  | "SFC"
  | "TCU"
  | "URCDP"
  | "EMDAT"
  | "CARBONTRACKER"
  | "CLIMATEBONDS"
  | "IWA"
  | "IZA"
  | "DEFENSORIA_PE"
  | "LANCET"
  | "NEJM"
  // Climate-action layer (México por el Clima): named environmental data layers.
  | "CCKP"
  | "OPENAQ"
  | "NDGAIN"
  // First-party national femicide/feminicide registries (gender-violence layer).
  | "CSJN_OM"
  | "EGENERO_CL"
  | "CNIG_EC"
  | "FGN_CO"
  | "FGE_BO"
  | "MMUJER_PY"
  | "FGR_SV"
  | "OVG_PJ_CR"
  | "UTOPIX_VE"
  | "ONE_DO"
  | "PGN_PA"
  // WorldMonitor-inspired situational-awareness layer (conflict/disasters/food/energy).
  | "UCDP"
  | "GDACS"
  | "FAO"
  | "EIA"
  | "CLOUDFLARE"
  | "PORTWATCH"
  | "USGS_EQ"
  | "APNIC"
  | "TELEGEO"
  | "INFORM"
  | "OFAC"
  | "GEM"
  | "FSI"
  // Regulatory observatory (`public/data/regulation/_instruments.json`).
  | "CURATED_LAW"
  | "CLIMATE_LAWS"
  | "CONSTITUTE"
  | "AI_GOV"
  | "BILLS"
  | "CONST"
  | "NATLEX"
  | "ECOLEX"
  | "FAOLEX"
  | "WIPO_LEX"
  | "SHERLOC"
  | "CURATED"
  | "INTERNAL"
  | "GLOTTOLOG"
  | "UNCOMTRADE"
  | "DPALERT"
  | "EIA_IES"
  | "GEMAPS"
  | "HRMI"
  | "ITU_DH_V3"
  | "IUCNRLI"
  | "LAPOP"
  | "LATINOBAROMETRO"
  | "MEDIACLOUD_WAYBACK"
  | "OPENALEX_FACETS"
  | "OVERTURE"
  | "RELIEFWEB"
  | "WDPA"
  | "OECD_PISA"
  | "PSMSL"
  | "WIPO_IPSTATS"
  | "IMF_IFS"
  | "UNKNOWN";

export interface SourceMeta {
  key: SourceKey;
  acronym: string;       // chip label
  full: string;          // full institutional name
  agency: string;        // the issuing body
  jurisdiction: string;  // country/region of authority
  url_root: string;      // landing page
  url_template?: (citationId: string) => string;
  cadence: string;       // update frequency, human-readable
  methodology: string;   // 50–120 word description
  cadence_en?: string; cadence_pt?: string;
  methodology_en?: string; methodology_pt?: string;
  tier: "primary" | "secondary" | "curated";
  /** Redistribution posture. Absent ⇒ open/permissive. Used to gate baking. */
  license?: "open" | "cc-by" | "non-commercial" | "share-alike" | "cite-only";
}

// ─── Archived World Bank indicator codes ─────────────────────────────────────
// The six Worldwide Governance Indicators were retired off the World Bank's
// legacy v2 indicator paths (link audit 2026-09-04). The data endpoint answers
//   {"message":[{"id":"175", … "The indicator was not found. It may have been
//   deleted or archived."}]}
// for CC.EST / GE.EST / PV.EST / RL.EST / RQ.EST / VA.EST; the series now live
// under source=3 with a `GOV_WGI_` prefix and resolve normally there.
//
// The trap that let this ship: data.worldbank.org still returns HTTP 200 for
// the ARCHIVED indicator page, so a status-code probe reads the dead deep-link
// as healthy — only the API tells the truth. scripts/check-source-links.ts
// therefore gates on the code, not on the status code.
//
// Citation ids keep their historical `wb-cc-est-<iso>-<year>` stems: they are
// referenced from parameter-cache, the baked payloads and the public API, and
// an id is an opaque key, not a URL. The remap happens where the URL is built.
export const WGI_ARCHIVED_CODES = [
  "CC.EST", "GE.EST", "PV.EST", "RL.EST", "RQ.EST", "VA.EST",
] as const;
const WGI_ARCHIVED = new Set<string>(WGI_ARCHIVED_CODES);

/**
 * Map a World Bank indicator code onto the code the API actually serves today.
 * Non-archived codes pass through unchanged, so this is safe to apply to every
 * WB indicator URL built anywhere in the repo.
 */
export function liveWbIndicatorCode(code: string): string {
  return WGI_ARCHIVED.has(code.toUpperCase()) ? `GOV_WGI_${code.toUpperCase()}` : code;
}

// ─── Multi-source deep-link helpers ──────────────────────────────────────────
// The multi-source ingestion layer (scripts/ingest-multisource.ts) mints
// citation ids of the form `<prefix>-<iso>-<year>`, where <iso> is a lowercase
// ISO3 (or "latam" for the Futuros-derived regional mean). These helpers let a
// url_template reconstruct the per-indicator, per-country deep-link from the id
// alone — so every cited number resolves to its specific source record, not the
// provider's generic database landing.

// citation_prefix → CEPALSTAT indicator_id. Mirrors CEPALSTAT_INDICATORS in
// scripts/sources/adapters.ts (CELADE demographic estimates & projections).
const CEPAL_PREFIX_TO_INDICATOR_ID: Record<string, number> = {
  "cepal-pop-total": 4788,
  "cepal-pop-growth": 4795,
  "cepal-tgf": 4786,
  "cepal-natalidad": 4787,
  "cepal-mortalidad": 4785,
  "cepal-migracion": 4794,
  "cepal-dependencia": 4792,
  "cepal-femicidio": 2812,
  "cepal-q5q1": 3295,
  "cepal-gasto-social": 3127,
};

// citation_prefix → WHO GHO indicator code. The prefix is a human-readable slug
// that does not encode the GHO code, so the map is explicit. Mirrors
// WHO_INDICATORS in scripts/sources/adapters.ts.
const WHO_PREFIX_TO_GHO_CODE: Record<string, string> = {
  "who-uhc-index": "UHC_INDEX_REPORTED",
  "who-ncd-mort-3070": "NCDMORT3070",
  "who-suicide-rate": "MH_12",
  // The remaining WHO_INDICATORS in scripts/sources/adapters.ts — without these
  // their citations fell through to the GHO landing and tripped check-source-links
  // on every multisource refresh (re-ingest regenerated them to the root URL).
  "who-tb-incidence": "MDG_0000000020",
  "who-obesity-adults": "NCD_BMI_30C",
  "who-alcohol-percapita": "SA_0000001688",
  "who-road-traffic-deaths": "RS_198",
  "who-catastrophic-health-spending": "FINPROTECTION_CATA_TOT_10_POP",
  "who-tobacco-use": "M_Est_tob_curr",
  "who-hale": "WHOSIS_000002",
  "who-stunting-under5": "NUTRITION_ANT_HAZ_NE2",
  "who-maternal-mortality": "MDG_0000000026",
  // gap/wave-e/who-gho-depth.ts — immunization + hypertension cascade + HIV ART.
  "who-mcv2": "MCV2",
  "who-hyp-diagnosis": "NCD_HYP_DIAGNOSIS_C",
  "who-hyp-control": "NCD_HYP_CONTROL_C",
  "who-hiv-art-coverage": "HIV_ARTCOVERAGE",
};

// citation_prefix → OWID grapher slug. Mirrors OWID_GRAPHER + the renewables
// spec in scripts/sources/adapters.ts. A grapher chart accepts `?country=~ISO3`
// to pre-select a country, turning the indicator chart into the country record.
const OWID_PREFIX_TO_SLUG: Record<string, string> = {
  "owid-renewables-share-elec": "share-electricity-renewables",
  "owid-hdi": "human-development-index",
  "owid-ihdi": "inequality-adjusted-human-development-index",
  "owid-gii": "gender-inequality-index-from-the-human-development-report",
  "owid-co2-per-capita": "co-emissions-per-capita",
  "owid-political-regime": "political-regime",
  "owid-corruption-vdem": "political-corruption-index",
  "owid-rd-researchers": "researchers-in-rd-per-million-people",
  "owid-undernourishment": "prevalence-of-undernourishment",
  "owid-severe-food-insecur": "share-of-population-with-severe-food-insecurity",
  "owid-electricity-generation": "electricity-generation",
  "owid-under5-mortality": "child-mortality",
  "owid-maternal-mortality": "maternal-mortality-ratio-who-gho",
  "owid-life-expectancy": "life-expectancy",
  "owid-gini": "economic-inequality-gini-index",
  "owid-tax-revenue": "tax-revenues-as-a-share-of-gdp-unu-wider",
  "owid-mean-years-schooling": "average-years-of-schooling",
  "owid-physicians": "physicians-per-1000-people",
  "owid-hospital-beds": "hospital-beds-per-1000-people",
  "owid-health-expenditure": "total-healthcare-expenditure-gdp",
  "owid-internet-users": "share-of-individuals-using-the-internet",
  "owid-female-lfp": "female-labor-force-participation-rates",
};

// citation_prefix → ILOSTAT SDMX dataflow. Mirrors adapterILOSTAT in
// scripts/sources/adapters.ts. The SDMX-CSV query URL is the exact, reproducible
// primary record (the data explorer is a client-rendered SPA with no stable
// per-indicator route). Flows carrying an AGE dimension take a 5-segment key.
const ILO_PREFIX_TO_FLOW: Record<string, string> = {
  "ilo-emp-nifl-rt": "DF_EMP_NIFL_SEX_RT",
  "ilo-une-deap-rt": "DF_UNE_DEAP_SEX_AGE_RT",
  "ilo-eip-neet-rt": "DF_EIP_NEET_SEX_RT",
  "ilo-eap-dwap-rt": "DF_EAP_DWAP_SEX_AGE_RT",
  "ilo-eap-dwap-rt-f": "DF_EAP_DWAP_SEX_AGE_RT",
  "ilo-lap-2gdp-rt": "DF_LAP_2GDP_NOC_RT",
};

// citation_prefix → UNICEF GLOBAL_DATAFLOW indicator code. Mirrors adapterUNICEF
// in scripts/sources/adapters.ts. The SDMX-CSV query URL is the citable record.
const UNICEF_PREFIX_TO_CODE: Record<string, string> = {
  "unicef-im-dtp3": "IM_DTP3",
  "unicef-mnch-sab": "MNCH_SAB",
  "unicef-im-mcv1": "IM_MCV1",
  "unicef-ws-water-basic": "WS_PPL_W-ALB",
  "unicef-ws-open-def": "WS_PPL_S-OD",
  "unicef-mnch-anc4": "MNCH_ANC4",
};

export const SOURCE_REGISTRY: Record<SourceKey, SourceMeta> = {
  WB: {
    key: "WB",
    methodology_en: "The World Development Indicators aggregate official series from national statistical offices, multilateral agencies and censuses. Series are adjusted for cross-country comparability (exchange rates, deflators, SNA definitions). The World Bank documents the per-indicator methodology at data.worldbank.org and publishes an annual vintage; it revises series retroactively when countries correct them. For use in Futuros, provenance is stored with the citation_id and includes the reference year and the extraction date.",
    methodology_pt: "Os World Development Indicators agregam séries oficiais de institutos nacionais de estatística, agências multilaterais e censos. As séries são ajustadas para comparabilidade entre países (taxa de câmbio, deflatores, definições do SNA). O Banco Mundial documenta a metodologia por indicador em data.worldbank.org e publica um vintage anual; revisa retroativamente as séries quando os países as corrigem. Para uso no Futuros, a proveniência é armazenada com o citation_id e inclui o ano de referência e a data de extração.",
    cadence_en: "Annual; typically closes in Q3 of the year following the reference year.",
    cadence_pt: "Anual; fechamento típico no 3º trimestre do ano seguinte ao de referência.",
    acronym: "WB",
    full: "World Bank Open Data",
    agency: "Banco Mundial · World Development Indicators",
    jurisdiction: "Global",
    url_root: "https://data.worldbank.org/indicator",
    url_template: (id) => {
      // wb-<indicator-with-dashes>-<geo>[-<year>] where geo is an ISO3 or an
      // aggregate suffix (latam / latam-mean / subregion / world).
      //
      // `latam` (WB LAC aggregate, code ZJ) ≠ `latam-mean` (Futuros unweighted
      // mean over the 25-country roster). Only the former gets ?locations=ZJ.
      const parts = id.replace(/^wb-/, "").split("-");
      // 1. strip trailing year
      if (/^\d{4}$/.test(parts[parts.length - 1])) parts.pop();
      // 2. detect geography token
      let iso3: string | undefined;
      let wbLac = false;
      if (parts.length >= 2 && parts[parts.length - 1] === "mean" && parts[parts.length - 2] === "latam") {
        parts.pop(); parts.pop();
      } else if (parts[parts.length - 1] === "latam") {
        parts.pop();
        wbLac = true;
      } else if (parts[parts.length - 1] === "subregion" || parts[parts.length - 1] === "world") {
        parts.pop();
      } else if (/^[a-z]{3}$/.test(parts[parts.length - 1])) {
        iso3 = parts.pop()!.toUpperCase();
      }
      const indicator = parts.join(".").toUpperCase();
      // Sanity: WB indicator codes look like SE.PRM.CMPT.ZS or NY.GDP.PCAP.CD.
      // If the reconstructed string doesn't match, the citation_id is
      // non-standard and we fall back to the indicator portal.
      const looksLikeIndicator = /^[A-Z0-9]{2,8}(?:\.[A-Z0-9]{1,8}){1,5}$/.test(indicator);
      if (!looksLikeIndicator) return "https://data.worldbank.org/indicator";
      // Archived WGI codes (CC.EST …) must deep-link to their live GOV_WGI_*
      // replacement — the legacy path 200s but serves an archived record.
      const code = liveWbIndicatorCode(indicator);
      const iso2 = iso3 ? ISO3_TO_ISO2_WB[iso3] : wbLac ? "ZJ" : undefined;
      return iso2
        ? `https://data.worldbank.org/indicator/${code}?locations=${iso2}`
        : `https://data.worldbank.org/indicator/${code}`;
    },
    cadence: "Anual; cierre típico Q3 del año siguiente al de referencia.",
    methodology:
      "World Development Indicators agrega series oficiales de oficinas estadísticas nacionales, agencias multilaterales y censos. Las series se ajustan para comparabilidad transnacional (tipo de cambio, deflactores, definiciones SNA). El Banco Mundial documenta la metodología por indicador en data.worldbank.org y publica vintage anual; revisa retroactivamente cuando los países corrigen series. Para uso en Futuros, la procedencia se almacena con el citation_id e incluye año de referencia y fecha de extracción.",
    tier: "primary",
  },
  OECD: {
    key: "OECD",
    methodology_en: "OECD.Stat publishes indicators that are comparable across member countries, with harmonized definitions (SNA 2008, the Frascati / Oslo / Helsinki manuals). For LATAM, the OECD includes data for Mexico, Chile, Colombia and Costa Rica as members, and regional comparative statistics for the rest. 'OECD' references in Futuros are used as a benchmark, not as primary data for non-member countries.",
    methodology_pt: "O OECD.Stat publica indicadores comparáveis entre os países membros, com definições harmonizadas (SNA 2008, manuais de Frascati / Oslo / Helsinki). Para a América Latina, a OCDE inclui dados do México, Chile, Colômbia e Costa Rica como membros, e estatísticas comparativas regionais para os demais. As referências 'OECD' no Futuros são usadas como benchmark, não como dado primário para países não membros.",
    cadence_en: "Quarterly or annual depending on the indicator.",
    cadence_pt: "Trimestral ou anual conforme o indicador.",
    acronym: "OCDE",
    full: "OECD Statistics",
    agency: "Organización para la Cooperación y el Desarrollo Económicos",
    jurisdiction: "OECD member states + observers",
    url_root: "https://data.oecd.org",
    cadence: "Trimestral o anual según indicador.",
    methodology:
      "OECD.Stat publica indicadores comparables entre países miembros, con definiciones armonizadas (SNA 2008, manuales de Frascati / Oslo / Helsinki). Para LATAM, la OCDE incluye datos de México, Chile, Colombia y Costa Rica como miembros, y estadísticas comparativas regionales para el resto. Las referencias 'OECD' en Futuros se usan como benchmark, no como dato primario para países no-miembros.",
    tier: "primary",
  },
  IDB: {
    key: "IDB",
    methodology_en: "IDB Numbers consolidates socioeconomic indicators for the 26 borrowing member countries. It combines primary data produced by the IDB (SIMS surveys, sectoral observatories) with the harmonization of national official sources. The per-indicator methodology is documented at numbersforfevelopment.iadb.org.",
    methodology_pt: "O IDB Numbers consolida indicadores socioeconômicos para os 26 países membros mutuários. Combina dados primários produzidos pelo BID (pesquisas SIMS, observatórios setoriais) com a harmonização de fontes oficiais nacionais. A metodologia por indicador está documentada em numbersforfevelopment.iadb.org.",
    cadence_en: "Variable; annual macro series, operational surveys with their own periodicity.",
    cadence_pt: "Variável; séries macro anuais, pesquisas operacionais com periodicidade própria.",
    acronym: "BID",
    full: "IDB Numbers · Banco Interamericano de Desarrollo",
    agency: "Banco Interamericano de Desarrollo",
    jurisdiction: "América Latina y el Caribe",
    url_root: "https://www.iadb.org/en/research-and-data",
    cadence: "Variable; series macro anuales, encuestas operativas con periodicidad propia.",
    methodology:
      "IDB Numbers consolida indicadores socioeconómicos para los 26 países miembros prestatarios. Combina datos primarios producidos por el BID (encuestas SIMS, observatorios sectoriales) con armonización de fuentes oficiales nacionales. La metodología por indicador está documentada en numbersforfevelopment.iadb.org.",
    tier: "primary",
  },
  ECLAC: {
    key: "ECLAC",
    methodology_en: "CEPALSTAT integrates regionally harmonized economic, social and environmental data. The social series are built from household surveys processed with the Household Survey Data Bank (BADEHOG), under common protocols for imputation and outlier treatment. The demographic series (population, fertility, birth, mortality, migration, dependency) come from the estimates and projections of CELADE, the Population Division of ECLAC, produced together with the national statistical offices on the basis of censuses and vital statistics; current-year values are a short-term projection from the same revision.",
    methodology_pt: "O CEPALSTAT integra dados econômicos, sociais e ambientais harmonizados regionalmente. As séries sociais são construídas a partir de pesquisas domiciliares processadas com o Banco de Dados de Pesquisas Domiciliares (BADEHOG), sob protocolos comuns de imputação e tratamento de outliers. As séries demográficas (população, fecundidade, natalidade, mortalidade, migração, dependência) provêm das estimativas e projeções do CELADE, Divisão de População da CEPAL, elaboradas em conjunto com os institutos nacionais de estatística a partir de censos e estatísticas vitais; os valores do ano corrente são uma projeção de curto prazo da mesma revisão.",
    cadence_en: "Annual with intermediate updates; CELADE demographics on a biennial revision.",
    cadence_pt: "Anual com atualizações intermediárias; demografia do CELADE por revisão bienal.",
    acronym: "CEPAL",
    full: "CEPALSTAT",
    agency: "Comisión Económica para América Latina y el Caribe",
    jurisdiction: "América Latina y el Caribe",
    url_root: "https://statistics.cepal.org",
    // Demographic citation ids (`cepal-<slug>-<iso3>-<year>`) deep-link to the
    // CEPALSTAT dashboard for their indicator; anything else lands on the portal.
    url_template: (id) => {
      const { prefix } = parseMultiId(id);
      const indicatorId = CEPAL_PREFIX_TO_INDICATOR_ID[prefix];
      return indicatorId
        ? `https://statistics.cepal.org/portal/cepalstat/dashboard.html?indicator_id=${indicatorId}&lang=es`
        : "https://statistics.cepal.org";
    },
    cadence: "Anual con actualizaciones intermedias; demografía CELADE por revisión bienal.",
    methodology:
      "CEPALSTAT integra datos económicos, sociales y ambientales armonizados regionalmente. Las series sociales se construyen a partir de encuestas de hogares procesadas con el Banco de Datos de Encuestas de Hogares (BADEHOG), bajo protocolos comunes de imputación y tratamiento de outliers. Las series demográficas (población, fecundidad, natalidad, mortalidad, migración, dependencia) provienen de las estimaciones y proyecciones de CELADE, División de Población de la CEPAL, elaboradas con las oficinas nacionales de estadística a partir de censos y estadísticas vitales; los valores del año corriente son proyección de corto plazo de la misma revisión.",
    tier: "primary",
  },
  PAHO: {
    key: "PAHO",
    methodology_en: "PLISA and PAHO's open repositories aggregate surveillance reports from the health ministries of the 35 member states. Basic indicators follow WHO definitions and are published with an explicit vintage. Surveillance data (epidemic curves, outbreaks) have a weekly cadence and are provisional.",
    methodology_pt: "O PLISA e os repositórios abertos da OPS agregam relatórios de vigilância dos ministérios da saúde dos 35 estados membros. Os indicadores básicos seguem as definições da OMS e são publicados com vintage explícito. Os dados de vigilância (curva epidêmica, surtos) têm cadência semanal e são provisórios.",
    cadence_en: "Annual; epidemiological surveillance on a weekly cadence.",
    cadence_pt: "Anual; vigilância epidemiológica com cadência semanal.",
    acronym: "OPS",
    full: "Pan American Health Organization PLISA",
    agency: "Organización Panamericana de la Salud / OMS",
    jurisdiction: "Américas",
    url_root: "https://opendata.paho.org",
    cadence: "Anual; vigilancia epidemiológica con cadencia semanal.",
    methodology:
      "PLISA y los repositorios abiertos de OPS agregan reportes de vigilancia de los ministerios de salud de los 35 estados miembros. Indicadores básicos siguen las definiciones de la OMS y se publican con vintage explícito. Los datos de vigilancia (epicurva, brotes) tienen cadencia semanal y son provisionales.",
    tier: "primary",
  },
  INEGI: {
    key: "INEGI",
    methodology_en: "INEGI is Mexico's national statistical office. It publishes censuses, household surveys (ENOE, ENIGH, ENVIPE) and derived statistics. Microdata are available under an open license. For subnational indicators (federal entity, municipality), INEGI is the preferred primary source over the World Bank.",
    methodology_pt: "O INEGI é o instituto nacional de estatística do México. Publica censos, pesquisas domiciliares (ENOE, ENIGH, ENVIPE) e estatísticas derivadas. Os microdados estão disponíveis sob licença aberta. Para indicadores subnacionais (entidade federativa, município), o INEGI é a fonte primária preferencial em relação ao Banco Mundial.",
    cadence_en: "Variable: ENOE quarterly, censuses every five or ten years.",
    cadence_pt: "Variável: ENOE trimestral, censos quinquenais ou decenais.",
    acronym: "INEGI",
    full: "Instituto Nacional de Estadística y Geografía",
    agency: "INEGI · México",
    jurisdiction: "México",
    url_root: "https://www.inegi.org.mx",
    cadence: "Variable: ENOE trimestral, censos quinquenales o decenales.",
    methodology:
      "INEGI es la oficina nacional de estadística de México. Publica censos, encuestas en hogares (ENOE, ENIGH, ENVIPE) y estadísticas derivadas. Los microdatos están disponibles bajo licencia abierta. Para indicadores subnacionales (entidad federativa, municipio), INEGI es la fuente primaria preferente sobre el Banco Mundial.",
    tier: "primary",
  },
  IBGE: {
    key: "IBGE",
    methodology_en: "IBGE produces the demographic censuses, the national accounts system and the continuous surveys (PNAD Contínua, POF). Its methodology follows international standards (SNA, ICLS) and the microdata are public. For Brazil, IBGE is the primary source; the World Bank replicates IBGE with a lag.",
    methodology_pt: "O IBGE produz os censos demográficos, o sistema de contas nacionais e as pesquisas contínuas (PNAD Contínua, POF). A metodologia segue padrões internacionais (SNA, ICLS) e os microdados são públicos. Para o Brasil, o IBGE é a fonte primária; o Banco Mundial replica o IBGE com defasagem.",
    cadence_en: "Monthly/quarterly depending on the survey; census every ten years.",
    cadence_pt: "Mensal/trimestral conforme a pesquisa; censo decenal.",
    acronym: "IBGE",
    full: "Instituto Brasileiro de Geografia e Estatística",
    agency: "IBGE · Brasil",
    jurisdiction: "Brasil",
    url_root: "https://www.ibge.gov.br",
    cadence: "Mensal/trimestral según encuesta; censo decenal.",
    methodology:
      "IBGE produce los censos demográficos, el sistema de cuentas nacionales y las encuestas continuas (PNAD Contínua, POF). La metodología sigue estándares internacionales (SNA, ICLS) y los microdatos son públicos. Para Brasil, IBGE es la fuente primaria; el Banco Mundial replica IBGE con desfase.",
    tier: "primary",
  },
  INDEC: {
    key: "INDEC",
    methodology_en: "INDEC publishes the CPI, the EPH (labor market) and national accounts. Following the 2016 methodological normalization, the series are internationally comparable. For historical use, Futuros explicitly flags the 2007–2015 series with a discontinuity.",
    methodology_pt: "O INDEC publica o IPC, a EPH (mercado de trabalho) e as contas nacionais. Após a normalização metodológica de 2016, as séries são internacionalmente comparáveis. Para uso histórico, o Futuros marca explicitamente as séries de 2007–2015 com uma descontinuidade.",
    cadence_en: "Monthly (CPI, EPH), annual (accounts).",
    cadence_pt: "Mensal (IPC, EPH), anual (contas).",
    acronym: "INDEC",
    full: "Instituto Nacional de Estadística y Censos",
    agency: "INDEC · Argentina",
    jurisdiction: "Argentina",
    url_root: "https://www.indec.gob.ar",
    cadence: "Mensual (IPC, EPH), anual (cuentas).",
    methodology:
      "INDEC publica el IPC, EPH (mercado de trabajo) y cuentas nacionales. Tras la normalización metodológica de 2016, las series son comparables internacionalmente. Para uso histórico, Futuros marca explícitamente las series 2007–2015 con discontinuidad.",
    tier: "primary",
  },
  DANE: {
    key: "DANE",
    methodology_en: "DANE coordinates Colombia's national statistical system. Key surveys: GEIH (labor market), ECV, and the population census. Microdata are available under an open license. It is the preferred primary source for subnational indicators in Colombia.",
    methodology_pt: "O DANE coordena o sistema estatístico nacional colombiano. Pesquisas-chave: GEIH (mercado de trabalho), ECV, censo populacional. Microdados disponíveis sob licença aberta. É a fonte primária preferencial para indicadores subnacionais na Colômbia.",
    cadence_en: "Monthly to annual depending on the operation.",
    cadence_pt: "Mensal a anual conforme a operação.",
    acronym: "DANE",
    full: "Departamento Administrativo Nacional de Estadística",
    agency: "DANE · Colombia",
    jurisdiction: "Colombia",
    url_root: "https://www.dane.gov.co",
    cadence: "Mensual a anual según operación.",
    methodology:
      "DANE coordina el sistema estadístico nacional colombiano. Encuestas clave: GEIH (mercado laboral), ECV, censo poblacional. Microdatos disponibles bajo licencia abierta. Es la fuente primaria preferente para indicadores subnacionales en Colombia.",
    tier: "primary",
  },
  INE: {
    key: "INE",
    methodology_en: "For countries where no specific alias exists (INEGI, IBGE, INDEC, DANE, INEI, ONEI, IHSI, STATIN, CSO, BoS, GBS), Futuros references the national statistical office generically as INE. Each use must deep-link to the specific national portal.",
    methodology_pt: "Para os países onde não existe um alias específico (INEGI, IBGE, INDEC, DANE, INEI, ONEI, IHSI, STATIN, CSO, BoS, GBS), o Futuros referencia o instituto nacional de estatística genericamente como INE. Cada uso deve fazer deep-link ao portal nacional concreto.",
    cadence_en: "Variable.",
    cadence_pt: "Variável.",
    acronym: "INE",
    full: "Instituto Nacional de Estadística (varios)",
    agency: "Oficinas estadísticas nacionales (CHL, URY, BOL, GTM, HND, …)",
    jurisdiction: "País-específico",
    url_root: "https://stats.un.org/unsd/statcom",
    cadence: "Variable.",
    methodology:
      "Para los países donde no existe alias específico (INEGI, IBGE, INDEC, DANE, INEI, ONEI, IHSI, STATIN, CSO, BoS, GBS), Futuros referencia la oficina nacional de estadística genéricamente como INE. Cada uso debe deep-linkear al portal nacional concreto.",
    tier: "primary",
  },
  ONEI: {
    key: "ONEI",
    methodology_en: "ONEI is Cuba's national statistical office and publishes the Statistical Yearbook of Cuba (AEC) and the Demographic Yearbook, with population, births, deaths, fertility and migration by province and municipality. The data are disseminated as PDF and Excel/HTML tables at onei.gob.cu (there is no documented API nor an explicit open license), so the regional path for programmatic ingestion is CEPALSTAT (CELADE), which republishes the Cuban demographic series with `iso3=CUB`. Figures from the Special Period and afterward are published with a lag and should be treated as official but not independently audited.",
    methodology_pt: "A ONEI é o instituto nacional de estatística de Cuba e publica o Anuário Estatístico de Cuba (AEC) e o Anuário Demográfico, com população, nascimentos, óbitos, fecundidade e migração por província e município. Os dados são divulgados como PDF e tabelas Excel/HTML em onei.gob.cu (não há API documentada nem licença aberta explícita), de modo que a via de ingestão programática regional é o CEPALSTAT (CELADE), que republica as séries demográficas cubanas com `iso3=CUB`. As cifras do Período Especial e posteriores são publicadas com defasagem e devem ser tratadas como oficiais, porém não auditadas de forma independente.",
    cadence_en: "Annual (Statistical Yearbook of Cuba; demographic series in /poblacion).",
    cadence_pt: "Anual (Anuário Estatístico de Cuba; série demográfica em /poblacion).",
    acronym: "ONEI",
    full: "Oficina Nacional de Estadística e Información",
    agency: "ONEI · Cuba",
    jurisdiction: "Cuba",
    // El dominio histórico one.cu (listado por UNSD) ya no resuelve; el portal
    // vigente es onei.gob.cu (verificado 2026-06-13, HTTP 200).
    url_root: "https://www.onei.gob.cu",
    cadence: "Anual (Anuario Estadístico de Cuba; serie demográfica en /poblacion).",
    methodology:
      "La ONEI es la oficina nacional de estadística de Cuba y publica el Anuario Estadístico de Cuba (AEC) y el Anuario Demográfico, con población, nacimientos, defunciones, fecundidad y migración por provincia y municipio. Los datos se difunden como PDF y tablas Excel/HTML en onei.gob.cu (no hay API documentada ni licencia abierta explícita), por lo que la vía de ingesta programática regional es CEPALSTAT (CELADE), que republica las series demográficas cubanas con `iso3=CUB`. Las cifras del período especial y posteriores se publican con rezago y deben tratarse como oficiales no auditadas independientemente.",
    tier: "primary",
    license: "cite-only",
  },
  IHSI: {
    key: "IHSI",
    methodology_en: "The IHSI is Haiti's statistical office, under the Ministry of Economy and Finance. It publishes population estimates and projections by department and commune, area and density, as well as national accounts, in French, as downloadable files (with no API or declared open license). Haiti has not conducted a census since 2003, so its projections carry structural uncertainty. For demographic series that are comparable and traceable by `iso3=HTI`, Futuros ingests via CEPALSTAT (CELADE), which harmonizes the Haitian estimates with the rest of the region; the IHSI portal is cited as the sovereign source of the national figure.",
    methodology_pt: "O IHSI é o escritório estatístico do Haiti, subordinado ao Ministério da Economia e Finanças. Publica estimativas e projeções de população por departamento e comuna, superfície e densidade, além de contas nacionais, em francês, como arquivos para download (sem API nem licença aberta declarada). O Haiti não realiza um censo desde 2003, de modo que as projeções carregam incerteza estrutural. Para séries demográficas comparáveis e rastreáveis por `iso3=HTI`, o Futuros ingere via CEPALSTAT (CELADE), que harmoniza as estimativas haitianas com o restante da região; o portal do IHSI é citado como fonte soberana do dado nacional.",
    cadence_en: "Irregular (population projections by department and commune; last census 2003).",
    cadence_pt: "Irregular (projeções populacionais por departamento e comuna; último censo 2003).",
    acronym: "IHSI",
    full: "Institut Haïtien de Statistique et d'Informatique",
    agency: "IHSI · Haïti (Ministère de l'Économie et des Finances)",
    jurisdiction: "Haití",
    // El dominio ihsi.ht (listado por UNSD) ya no resuelve; el portal vigente es
    // ihsi.gouv.ht (verificado 2026-06-13, HTTP 200).
    url_root: "https://ihsi.gouv.ht",
    cadence: "Irregular (proyecciones poblacionales por departamento y comuna; último censo 2003).",
    methodology:
      "El IHSI es la oficina estadística de Haití, bajo el Ministerio de Economía y Finanzas. Publica estimaciones y proyecciones de población por departamento y comuna, superficie y densidad, además de cuentas nacionales, en francés, como archivos descargables (sin API ni licencia abierta declarada). Haití no realiza un censo desde 2003, por lo que las proyecciones arrastran incertidumbre estructural. Para series demográficas comparables y trazables por `iso3=HTI`, Futuros ingiere vía CEPALSTAT (CELADE), que armoniza las estimaciones haitianas con el resto de la región; el portal del IHSI se cita como fuente soberana del dato nacional.",
    tier: "primary",
    license: "cite-only",
  },
  STATIN: {
    key: "STATIN",
    methodology_en: "STATIN is Jamaica's national statistical office and publishes the Demographic Statistics yearbook (population, births, deaths, migration, life expectancy) and the Labour Force Survey, in English, as Excel/HTML tables and PDF (with no documented REST API or declared open-reuse license). For regional comparability and programmatic deep-linking by `iso3=JAM`, Futuros ingests the demographic series via CEPALSTAT (CELADE); the STATIN portal is referenced as the sovereign primary source. Jamaican vital figures come from the Registrar General's Department.",
    methodology_pt: "O STATIN é o escritório nacional de estatística da Jamaica e publica o anuário Demographic Statistics (população, nascimentos, óbitos, migração, expectativa de vida) e a Labour Force Survey, em inglês, como tabelas Excel/HTML e PDF (sem API REST documentada nem licença de reutilização aberta declarada). Para comparabilidade regional e deep-link programático por `iso3=JAM`, o Futuros ingere as séries demográficas via CEPALSTAT (CELADE); o portal do STATIN é referenciado como fonte primária soberana. As cifras vitais jamaicanas provêm do Registrar General's Department.",
    cadence_en: "Annual (Demographic Statistics); quarterly (Labour Force Survey).",
    cadence_pt: "Anual (Demographic Statistics); trimestral (pesquisa de força de trabalho).",
    acronym: "STATIN",
    full: "Statistical Institute of Jamaica",
    agency: "STATIN · Jamaica",
    jurisdiction: "Jamaica",
    url_root: "https://statinja.gov.jm",
    cadence: "Anual (Demographic Statistics); trimestral (encuesta de fuerza laboral).",
    methodology:
      "STATIN es la oficina nacional de estadística de Jamaica y publica el anuario Demographic Statistics (población, nacimientos, defunciones, migración, esperanza de vida) y la Labour Force Survey, en inglés, como tablas Excel/HTML y PDF (sin API REST documentada ni licencia de reutilización abierta declarada). Para comparabilidad regional y deep-link programático por `iso3=JAM`, Futuros ingiere las series demográficas vía CEPALSTAT (CELADE); el portal de STATIN se referencia como fuente primaria soberana. Las cifras vitales jamaicanas provienen del Registrar General's Department.",
    tier: "primary",
    license: "cite-only",
  },
  CSO_TT: {
    key: "CSO_TT",
    methodology_en: "The CSO is Trinidad and Tobago's statistical office, under the Ministry of Planning. It publishes Population and Vital Statistics (population by age and sex, births, deaths, marriages) and the decennial census, in English, as PDF and tables (with no documented API or declared open license). For demographic series traceable by `iso3=TTO` and comparable across the region, Futuros ingests via CEPALSTAT (CELADE); the CSO portal is cited as the national sovereign source. The 2011 census was the last full one published; the 2022 census is being released in stages.",
    methodology_pt: "A CSO é o escritório estatístico de Trinidad e Tobago, subordinado ao Ministério do Planejamento. Publica Population and Vital Statistics (população por idade e sexo, nascimentos, óbitos, casamentos) e o censo decenal, em inglês, como PDF e tabelas (sem API documentada nem licença aberta declarada). Para séries demográficas rastreáveis por `iso3=TTO` e comparáveis com a região, o Futuros ingere via CEPALSTAT (CELADE); o portal da CSO é citado como fonte soberana nacional. O censo de 2011 foi o último completo publicado; o de 2022 está em difusão escalonada.",
    cadence_en: "Annual (Population and Vital Statistics); decennial (census).",
    cadence_pt: "Anual (Population and Vital Statistics); decenal (censo).",
    acronym: "CSO",
    full: "Central Statistical Office",
    agency: "CSO · Trinidad y Tobago (Ministry of Planning and Development)",
    jurisdiction: "Trinidad y Tobago",
    url_root: "https://cso.gov.tt",
    cadence: "Anual (Population and Vital Statistics); decenal (censo).",
    methodology:
      "La CSO es la oficina estadística de Trinidad y Tobago, dependiente del Ministerio de Planificación. Publica Population and Vital Statistics (población por edad y sexo, nacimientos, defunciones, matrimonios) y el censo decenal, en inglés, como PDF y tablas (sin API documentada ni licencia abierta declarada). Para series demográficas trazables por `iso3=TTO` y comparables con la región, Futuros ingiere vía CEPALSTAT (CELADE); el portal de la CSO se cita como fuente soberana nacional. El censo 2011 fue el último completo publicado; el de 2022 está en difusión escalonada.",
    tier: "primary",
    license: "cite-only",
  },
  BOS_GY: {
    key: "BOS_GY",
    methodology_en: "Guyana's Bureau of Statistics, under the Ministry of Finance, publishes population estimates by administrative region, vital statistics, and the decennial census, in English, as PDF and spreadsheets (with no REST API or declared open license; the demographic section is at /subjects/demography-vital-and-social-statistics). The last census was in 2012; the 2022 census is being processed. For demographic series that are comparable and traceable by `iso3=GUY`, Futuros ingests via CEPALSTAT (CELADE), which republishes the harmonized Guyanese estimates; the BoS portal is referenced as the sovereign primary source.",
    methodology_pt: "O Bureau of Statistics da Guiana, subordinado ao Ministério das Finanças, publica estimativas de população por região administrativa, estatísticas vitais e o censo decenal, em inglês, como PDF e planilhas (sem API REST nem licença aberta declarada; a seção demográfica está em /subjects/demography-vital-and-social-statistics). O último censo foi em 2012; o de 2022 está em processamento. Para séries demográficas comparáveis e rastreáveis por `iso3=GUY`, o Futuros ingere via CEPALSTAT (CELADE), que republica as estimativas guianenses harmonizadas; o portal do BoS é referenciado como fonte primária soberana.",
    cadence_en: "Annual (population estimates); decennial (census, last in 2012).",
    cadence_pt: "Anual (estimativas de população); decenal (censo, último em 2012).",
    acronym: "BoS",
    full: "Bureau of Statistics · Guyana",
    agency: "Bureau of Statistics · Guyana (Ministry of Finance)",
    jurisdiction: "Guyana",
    url_root: "https://statisticsguyana.gov.gy",
    cadence: "Anual (estimaciones de población); decenal (censo, último 2012).",
    methodology:
      "El Bureau of Statistics de Guyana, bajo el Ministerio de Finanzas, publica estimaciones de población por región administrativa, estadísticas vitales y el censo decenal, en inglés, como PDF y hojas de cálculo (sin API REST ni licencia abierta declarada; la sección demográfica está en /subjects/demography-vital-and-social-statistics). El último censo fue 2012; el de 2022 está en procesamiento. Para series demográficas comparables y trazables por `iso3=GUY`, Futuros ingiere vía CEPALSTAT (CELADE), que republica las estimaciones guyanesas armonizadas; el portal del BoS se referencia como fuente primaria soberana.",
    tier: "primary",
    license: "cite-only",
  },
  GBS_SR: {
    key: "GBS_SR",
    methodology_en: "The Algemeen Bureau voor de Statistiek (ABS, General Bureau of Statistics) is Suriname's national office. It publishes population estimates by district, vital statistics, and the census, in Dutch and English, as PDF and tables (with no documented API; the statistics-suriname.org domain has shown unstable redirects for non-browser clients, so direct ingestion is unreliable). For demographic series traceable by `iso3=SUR` and comparable across the region, Futuros ingests via CEPALSTAT (CELADE); the ABS portal is cited as the sovereign source of the Surinamese national figure.",
    methodology_pt: "O Algemeen Bureau voor de Statistiek (ABS, General Bureau of Statistics) é o escritório nacional do Suriname. Publica estimativas de população por distrito, estatísticas vitais e o censo, em neerlandês e inglês, como PDF e tabelas (sem API documentada; o domínio statistics-suriname.org tem apresentado redirecionamentos instáveis para clientes não-navegador, de modo que a ingestão direta não é confiável). Para séries demográficas rastreáveis por `iso3=SUR` e comparáveis com a região, o Futuros ingere via CEPALSTAT (CELADE); o portal do ABS é citado como fonte soberana do dado nacional surinamês.",
    cadence_en: "Annual (demographic estimates); census ~decennial (last in 2012).",
    cadence_pt: "Anual (estimativas demográficas); censo ~decenal (último em 2012).",
    acronym: "ABS/GBS",
    full: "Algemeen Bureau voor de Statistiek (General Bureau of Statistics)",
    agency: "ABS/GBS · Suriname",
    jurisdiction: "Surinam",
    url_root: "https://statistics-suriname.org",
    cadence: "Anual (estimaciones demográficas); censo ~decenal (último 2012).",
    methodology:
      "El Algemeen Bureau voor de Statistiek (ABS, General Bureau of Statistics) es la oficina nacional de Surinam. Publica estimaciones de población por distrito, estadísticas vitales y el censo, en neerlandés e inglés, como PDF y tablas (sin API documentada; el dominio statistics-suriname.org ha mostrado redirecciones inestables a clientes no-navegador, por lo que la ingesta directa no es fiable). Para series demográficas trazables por `iso3=SUR` y comparables con la región, Futuros ingiere vía CEPALSTAT (CELADE); el portal del ABS se cita como fuente soberana del dato nacional surinamés.",
    tier: "primary",
    license: "cite-only",
  },
  BCB: {
    key: "BCB",
    methodology_en: "BCB's Sistema Gerenciador de Séries Temporales. Monetary, exchange-rate, balance-of-payments, and financial series. It is the primary source for Brazil's macro-financial variables.",
    methodology_pt: "Sistema Gerenciador de Séries Temporales do BCB. Séries monetárias, cambiais, de balanço de pagamentos e financeiras. É a fonte primária para variáveis macrofinanceiras do Brasil.",
    cadence_en: "Daily to monthly.",
    cadence_pt: "Diária a mensal.",
    acronym: "BCB",
    full: "Banco Central do Brasil · Sistema Gerenciador de Séries",
    agency: "Banco Central do Brasil",
    jurisdiction: "Brasil",
    url_root: "https://www3.bcb.gov.br/sgspub",
    cadence: "Diaria a mensual.",
    methodology:
      "Sistema Gerenciador de Séries Temporales del BCB. Series monetarias, cambiarias, de balanza de pagos y financieras. Es la fuente primaria para variables macrofinancieras de Brasil.",
    tier: "primary",
  },

  BCB_PIX: {
    key: "BCB_PIX",
    methodology_en: "The BCB publishes, per month and municipality, the values, counts and distinct persons paying or receiving through Pix, split into individuals (PF) and firms (PJ). Futuros sums each UF's municipalities and computes transactions initiated per individual payer per month: the annual sum of transactions divided by the sum of monthly distinct-payer counts. The national anchor applies the same ratio to the sum of the 27 UFs; rows without a UF are excluded. Only years with all 12 months are published (2020 and the current year are never annualised). Assumption: each payer is assigned to a single municipality. ODbL licence.",
    methodology_pt: "O BCB publica, por mês e município, valores, quantidades e pessoas distintas que pagam ou recebem via Pix, separando pessoas físicas (PF) e jurídicas (PJ). A Futuros soma os municípios de cada UF e calcula transações iniciadas por pagador PF ao mês: soma anual de transações dividida pela soma das contagens mensais de pagadores distintos. A âncora nacional aplica o mesmo quociente à soma das 27 UF; linhas sem UF são excluídas. Só são publicados anos com 12 meses (2020 e o ano corrente não são anualizados). Premissa: cada pagador é atribuído a um único município. Licença ODbL.",
    cadence_en: "Monthly (since Nov 2020); Futuros publishes complete calendar years.",
    cadence_pt: "Mensal (desde nov-2020); a Futuros publica anos-calendário completos.",
    acronym: "BCB Pix",
    full: "Banco Central do Brasil · Estatísticas do Pix (dados abertos, Olinda OData)",
    agency: "Banco Central do Brasil",
    jurisdiction: "Brasil (27 UF; microdato municipal agregado por Futuros)",
    url_root: "https://dadosabertos.bcb.gov.br/dataset/pix",
    cadence: "Mensual (desde nov-2020); Futuros publica años calendario completos.",
    methodology:
      "El BCB publica, por mes y municipio, valores, cantidades y personas distintas que pagan o reciben por Pix, separando personas físicas (PF) y jurídicas (PJ). Futuros suma los municipios de cada UF y calcula transacciones iniciadas por pagador PF al mes: suma anual de transacciones dividida por la suma de los conteos mensuales de pagadores distintos. El ancla nacional aplica el mismo cociente a la suma de las 27 UF; las filas sin UF se excluyen. Solo se publican años con 12 meses (2020 y el año en curso no se anualizan). Supuesto: cada pagador se asigna a un único municipio. Licencia ODbL.",
    tier: "primary",
    license: "share-alike",
  },

  SII_CHL: {
    key: "SII_CHL",
    methodology_en: "Aggregate statistics the SII builds from the tax returns of taxpayers identified as firms: number of firms, sales in UF and reported dependent workers (by gender), by commercial year, sales band and region. Futuros takes table PUB_TRAM5_REG (5 bands by region, 2005 onward) and publishes two regional series: number of firms and women's share of dependent workers. The region is the firm's domicile or head office, not the workplace, which over-represents the Metropolitan Region. The 'Sin Información' row is excluded; the national total is the sum of the 16 regions. No imputation.",
    methodology_pt: "Estatísticas agregadas que o SII constrói a partir das declarações tributárias dos contribuintes identificados como empresa: número de empresas, vendas em UF e trabalhadores dependentes informados (por gênero), por ano comercial, faixa de vendas e região. A Futuros usa a tabela PUB_TRAM5_REG (5 faixas por região, desde 2005) e publica duas séries regionais: número de empresas e participação feminina entre trabalhadores dependentes. A região é a do domicílio ou matriz da empresa, não a do local de trabalho, o que sobrerrepresenta a Região Metropolitana. A linha Sin Información é excluída; o total nacional é a soma das 16 regiões. Sem imputação.",
    cadence_en: "Annual (commercial year).",
    cadence_pt: "Anual (ano comercial).",
    acronym: "SII",
    full: "Servicio de Impuestos Internos · Estadísticas de Empresas",
    agency: "Servicio de Impuestos Internos (SII), Gobierno de Chile",
    jurisdiction: "Chile (16 regiones)",
    url_root: "https://www.sii.cl/sobre_el_sii/estadisticas_de_empresas.html",
    cadence: "Anual (año comercial).",
    methodology:
      "Estadísticas agregadas que el SII construye con las declaraciones tributarias de los contribuyentes identificados como empresa: número de empresas, ventas en UF y trabajadores dependientes informados (por género), por año comercial, tramo de ventas y región. Futuros toma la tabla PUB_TRAM5_REG (5 tramos por región, 2005 en adelante) y publica dos series regionales: número de empresas y participación femenina en trabajadores dependientes. La región es la del domicilio o casa matriz de la empresa, no la del lugar de trabajo, lo que sobrerrepresenta a la Región Metropolitana. Se excluye la fila Sin Información; el total nacional es la suma de las 16 regiones. Sin imputación.",
    tier: "primary",
  },

  CONAB: {
    key: "CONAB",
    methodology_en: "Conab publishes the historical series of Brazilian grain crops by federation unit (area, production and yield) for closed crop years. Futuros dates each crop year to its closing calendar year, drops the forecast column, and publishes UF yield (kg/ha) as the headline series with production and area in detail.",
    methodology_pt: "A Conab publica a série histórica de grãos do Brasil por unidade da federação (área, produção e produtividade) para safras fechadas. A Futuros data cada safra no ano-calendário de fechamento, descarta a coluna de previsão e publica a produtividade por UF (kg/ha) como série principal, com produção e área em detail.",
    cadence_en: "Monthly in season; Futuros uses closed crop years only.",
    cadence_pt: "Mensal na safra; a Futuros usa apenas safras fechadas.",
    acronym: "Conab",
    full: "Companhia Nacional de Abastecimento · Série histórica de grãos por UF",
    agency: "Companhia Nacional de Abastecimento (Conab)",
    jurisdiction: "Brasil (27 UF)",
    url_root: "https://www.gov.br/conab/pt-br/atuacao/informacoes-agropecuarias/safras/series-historicas/graos/graos-por-unidades-da-federacao",
    cadence: "Mensual en temporada; Futuros usa solo años de cosecha cerrados.",
    methodology:
      "Conab publica la serie histórica de granos de Brasil por unidad federativa (área, producción y rendimiento) para años de cosecha cerrados. Futuros data cada año de cosecha en su año calendario de cierre, descarta la columna de previsión y publica el rendimiento por UF (kg/ha) como serie principal, con producción y área en detail.",
    tier: "primary",
    license: "cite-only",
  },

  DENUE: {
    key: "DENUE",
    methodology_en: "INEGI DENUE is Mexico's national statistical directory of economic units. Futuros aggregates establishment counts by federal entity and SCIAN sector from the published state CSV zips, stores only aggregates (never establishment-level PII), and publishes the information-and-professional-services share into innovacion-soberania-tecnologica ADM1 cells.",
    methodology_pt: "O DENUE do INEGI é o diretório estatístico nacional de unidades econômicas do México. A Futuros agrega contagens de estabelecimentos por entidade federativa e setor SCIAN a partir dos ZIPs CSV estaduais publicados, guarda apenas agregados (nunca PII ao nível do estabelecimento) e publica a participação de informação e serviços profissionais nas células ADM1 de innovacion-soberania-tecnologica.",
    cadence_en: "Approximately semi-annual editions.",
    cadence_pt: "Edições aproximadamente semestrais.",
    acronym: "DENUE",
    full: "Directorio Estadístico Nacional de Unidades Económicas (INEGI)",
    agency: "Instituto Nacional de Estadística y Geografía (INEGI)",
    jurisdiction: "México (32 entidades)",
    url_root: "https://www.inegi.org.mx/app/descarga/?ti=6",
    cadence: "Ediciones aproximadamente semestrales.",
    methodology:
      "El DENUE de INEGI es el directorio estadístico nacional de unidades económicas de México. Futuros agrega conteos de establecimientos por entidad federativa y sector SCIAN a partir de los ZIP CSV estatales publicados, guarda solo agregados (nunca PII a nivel de establecimiento) y publica la participación de información y servicios profesionales en las celdas ADM1 de innovacion-soberania-tecnologica.",
    tier: "primary",
  },

  ICFES: {
    key: "ICFES",
    methodology_en: "Saber 11 is Colombia's end-of-secondary state exam. Futuros takes the global score (0-500 scale in force since 2014-2) from the calendar-A sitting and computes the mean by the school's department with a server-side aggregate query on datos.gov.co; it never downloads microdata. Published years: 2014-2017, 2019, 2020 and 2022. There is no open data for 2018-2 or 2021-2, and 2023-2025 exist only on DataIcfes; those years stay empty, never interpolated. Licence CC BY-SA 4.0.",
    methodology_pt: "O Saber 11 é o exame de Estado da Colômbia ao final do ensino médio. A Futuros usa a pontuação global (escala 0-500, vigente desde 2014-2) da aplicação do calendário A e calcula a média por departamento da escola com uma consulta agregada no servidor do datos.gov.co; nunca baixa microdados. Anos publicados: 2014-2017, 2019, 2020 e 2022. Licença CC BY-SA 4.0.",
    cadence_en: "Semiannual sittings; open aggregate on datos.gov.co frozen since 2023-08-23 (newest year 2022).",
    cadence_pt: "Aplicações semestrais; agregado aberto em datos.gov.co congelado desde 2023-08-23 (ano mais recente 2022).",
    acronym: "ICFES",
    full: "Instituto Colombiano para la Evaluación de la Educación · Saber 11 (datos.gov.co)",
    agency: "Instituto Colombiano para la Evaluación de la Educación (ICFES)",
    jurisdiction: "Colombia (33 departamentos + Bogotá D.C.)",
    url_root: "https://www.datos.gov.co/Educaci-n/Resultados-nicos-Saber-11/kgxf-xxbe",
    cadence: "Aplicaciones semestrales; agregado abierto en datos.gov.co congelado desde 2023-08-23 (año más reciente 2022).",
    methodology:
      "El Saber 11 es el examen de Estado de Colombia al final de la secundaria. Futuros toma el puntaje global (escala 0-500 vigente desde 2014-2) de la aplicación del calendario A y calcula la media por departamento del colegio con una consulta agregada en el servidor de datos.gov.co; nunca descarga microdatos. Años publicados: 2014-2017, 2019, 2020 y 2022. No hay datos abiertos de 2018-2 ni 2021-2, y 2023-2025 solo están en DataIcfes; esos años quedan vacíos, sin interpolar. Licencia CC BY-SA 4.0.",
    tier: "primary",
    license: "share-alike",
  },
  IMSS: {
    key: "IMSS",
    methodology_en: "IMSS administrative register: each monthly asg-YYYY-MM-DD.csv breaks down insured people, registered jobs (ta), urban and rural temporary jobs and wage mass by state. Futuros sums by INEGI cve_entidad and publishes registered jobs, total insured, average daily contribution base wage and temporary-job share. It measures formal registered employment, not total employment.",
    methodology_pt: "Registro administrativo do IMSS: cada arquivo mensal asg agrega segurados, postos filiados e massa salarial por estado. A Futuros soma por cve_entidad do INEGI e publica postos filiados, segurados totais, salário-base médio e participação do emprego eventual. Mede emprego formal filiado, não emprego total.",
    cadence_en: "Monthly (month-end snapshot; published ~8 days later).",
    cadence_pt: "Mensal (corte no último dia do mês; publicado ~8 dias depois).",
    acronym: "IMSS",
    full: "Instituto Mexicano del Seguro Social · Datos abiertos, Asegurados (asg)",
    agency: "Instituto Mexicano del Seguro Social (IMSS)",
    jurisdiction: "México (32 entidades federativas)",
    url_root: "http://datos.imss.gob.mx/",
    cadence: "Mensual (corte al último día del mes; publicado ~8 días después).",
    methodology:
      "Registro administrativo del IMSS: cada archivo mensual asg desagrega asegurados, puestos afiliados y masa salarial por entidad. Futuros suma por cve_entidad INEGI y publica puestos afiliados, asegurados totales, salario base de cotización diario promedio y proporción de empleo eventual. Mide empleo formal afiliado, no empleo total: la informalidad queda fuera por construcción.",
    tier: "primary",
    license: "open",
  },
  SECOP_COL: {
    key: "SECOP_COL",
    methodology_en:
      "Futuros runs a single aggregate SoQL query (department × signing year × procurement method) on SECOP II dataset jbjy-vk9h and never stores individual contracts. For each department it publishes the direct-award share of signed value, plus contract count, contracted value and direct-award value. Contracts above 1 trillion COP and the 'No Definido' bucket are excluded. Series starts in 2022.",
    methodology_pt:
      "A Futuros executa uma única consulta SoQL agregada (departamento × ano de assinatura × modalidade) sobre o SECOP II jbjy-vk9h e nunca armazena contratos individuais. Para cada departamento publica a participação da contratação direta no valor assinado, além do número de contratos, do valor contratado e do valor por contratação direta. A série começa em 2022.",
    cadence_en: "Daily on datos.gov.co; Futuros aggregates by full calendar year.",
    cadence_pt: "Diária no datos.gov.co; a Futuros agrega por ano civil completo.",
    acronym: "SECOP II",
    full: "SECOP II · Contratos Electrónicos (Sistema Electrónico de Contratación Pública)",
    agency: "Agencia Nacional de Contratación Pública · Colombia Compra Eficiente",
    jurisdiction: "Colombia (32 departamentos y Bogotá D.C.)",
    url_root:
      "https://www.datos.gov.co/Gastos-Gubernamentales/SECOP-II-Contratos-Electr-nicos/jbjy-vk9h",
    cadence:
      "Actualización diaria en datos.gov.co; Futuros agrega por año calendario completo (2022-2025).",
    methodology:
      "Futuros ejecuta una sola consulta SoQL agregada (departamento × año de firma × modalidad) sobre el conjunto jbjy-vk9h y nunca almacena contratos individuales. Por departamento publica la participación de la contratación directa en el valor firmado, más el número de contratos, el valor contratado y el valor por contratación directa. Se excluyen contratos de más de 1 billón COP y el grupo 'No Definido'. La serie empieza en 2022.",
    tier: "primary",
    license: "share-alike",
  },
  SIAP: {
    key: "SIAP",
    methodology_en:
      "SIAP publishes the definitive annual close of agricultural production by municipality, crop, cycle and water regime. Futuros downloads the keyless annual CSV and sums municipal rows by state code. Headline is the damaged-over-planted share; detail carries production value, planted area and grain maize tonnes.",
    methodology_pt:
      "O SIAP publica anualmente o fechamento definitivo da produção agrícola por município, cultura, ciclo e modalidade. A Futuros baixa o CSV anual sem chave e soma as linhas municipais por código de estado. A manchete é a sinistralidade; o detalhe traz valor, área plantada e milho grão.",
    cadence_en: "Annual (definitive close of the agricultural year).",
    cadence_pt: "Anual (fechamento definitivo do ano agrícola).",
    acronym: "SIAP",
    full: "Servicio de Información Agroalimentaria y Pesquera · Cierre de la producción agrícola",
    agency: "Secretaría de Agricultura y Desarrollo Rural (SADER), Dirección General del SIAP, México",
    jurisdiction: "MEX",
    url_root: "https://nube.agricultura.gob.mx/datosAbiertos/Agricola.php",
    cadence: "Anual (cierre definitivo del año agrícola)",
    methodology:
      "El SIAP publica cada año el cierre definitivo de la producción agrícola por municipio, cultivo, ciclo y modalidad. Futuros descarga el CSV anual sin clave y suma las filas municipales por clave de entidad. La siniestralidad es superficie siniestrada entre sembrada; el detalle publica valor, superficie sembrada y maíz grano.",
    tier: "primary",
    license: "cc-by",
  },
  TSE: {
    key: "TSE",
    methodology_en:
      "The TSE publishes per-municipality and per-electoral-zone tally detail under CC-BY. Futuros sums presidential first-round rows by federative unit and computes turnout as attendance over eligible voters. Municipal mayor turnout is published separately; the Federal District has no mayor series. Votes cast abroad enter only the national total. No year is imputed.",
    methodology_pt:
      "O TSE publica sob CC-BY o detalhe da apuração por município e zona. A Futuros soma as linhas do 1º turno presidencial por UF e calcula o comparecimento sobre eleitores aptos. O comparecimento municipal (prefeito) é publicado à parte; o DF não elege prefeito. O voto no exterior entra só no total nacional. Nenhum ano é imputado.",
    cadence_en: "Biennial (general and municipal elections alternate).",
    cadence_pt: "Bienal (eleições gerais e municipais alternadas).",
    acronym: "TSE",
    full: "Tribunal Superior Eleitoral · Portal de Dados Abertos",
    agency: "Tribunal Superior Eleitoral (Justiça Eleitoral do Brasil)",
    jurisdiction: "Brasil (27 unidades federativas)",
    url_root: "https://dadosabertos.tse.jus.br/",
    cadence: "Bienal (elecciones generales y municipales alternadas).",
    methodology:
      "El TSE publica bajo CC-BY el detalle de la apuración por municipio y zona electoral. Futuros suma las filas de la 1ª vuelta presidencial por UF y calcula la participación como comparecimiento sobre electores aptos. La participación municipal (prefecto) se publica aparte; el Distrito Federal no elige alcalde. El voto en el exterior entra solo en el total nacional. No se imputa ningún año.",
    tier: "primary",
    license: "cc-by",
  },
  UIS_ERCE: {
    key: "UIS_ERCE",
    methodology_en:
      "LLECE runs standardized reading and mathematics tests on representative samples of grade-6 students. Futuros takes from the public UIS API the share reaching the minimum proficiency level (SDG 4.1.1b), overall and for the poorest socioeconomic quintile. Only TERCE 2013 and ERCE 2019, which share a scale, are used; SERCE 2006 uses a different cut and is excluded. PIRLS values and Bolivia's 2017 national diagnostic are dropped. Chile has TERCE 2013 only in UIS. Nothing is imputed.",
    methodology_pt:
      "O LLECE aplica provas padronizadas de leitura e matemática a amostras representativas de estudantes do 6º ano. A Futuros extrai da API pública do UIS a porcentagem que atinge o nível mínimo de proficiência (ODS 4.1.1b), total e do quintil socioeconômico mais pobre. Só são usados TERCE 2013 e ERCE 2019; o SERCE 2006 é excluído. Descartam-se PIRLS e o diagnóstico nacional da Bolívia 2017. O Chile só tem TERCE 2013 no UIS. Nada é imputado.",
    cadence_en: "By edition (~6 years: TERCE 2013, ERCE 2019; next edition expected 2026-2027 [ASSUMPTION]).",
    cadence_pt: "Por edição (~6 anos: TERCE 2013, ERCE 2019; próxima edição esperada 2026-2027 [ASSUMPTION]).",
    acronym: "LLECE ERCE",
    full: "Estudio Regional Comparativo y Explicativo (ERCE 2019 / TERCE 2013), LLECE-UNESCO",
    agency: "UNESCO OREALC/Santiago · LLECE, publicado por el Instituto de Estadística de la UNESCO (UIS)",
    jurisdiction: "América Latina (17 de los 25 países Futuros con resultado comparable)",
    url_root: "https://www.unesco.org/es/articles/erce-2019",
    cadence: "Por edición (~6 años: TERCE 2013, ERCE 2019; próxima edición esperada 2026-2027 [ASSUMPTION]).",
    methodology:
      "El LLECE aplica pruebas estandarizadas de lectura y matemáticas a muestras representativas de estudiantes de 6º grado. Futuros toma de la API pública de UIS el porcentaje que alcanza el nivel mínimo de competencia (ODS 4.1.1b), total y del quintil socioeconómico más pobre. Solo se usan TERCE 2013 y ERCE 2019, que comparten escala; SERCE 2006 se excluye. Se descartan los valores PIRLS y el diagnóstico nacional de Bolivia 2017. Chile solo tiene TERCE 2013 en UIS. Nada se imputa.",
    tier: "primary",
    license: "share-alike",
  },
  GBIF: {
    key: "GBIF",
    methodology_en:
      "GBIF aggregates species occurrence records published by museums, herbaria, agencies and citizen-science platforms. Futuros queries the occurrence search API per country (ISO2) with the year facet and stores aggregate counts only: total records per year of observation, records published by institutions of the same country, and the share between them when the year totals at least 100 records. The current and previous years are omitted because they are still loading. Counts measure data-mobilization effort, not biodiversity, so they are neutral.",
    methodology_pt:
      "O GBIF agrega registros de ocorrência de espécies publicados por museus, herbários, agências e plataformas de ciência cidadã. A Futuros consulta a API de busca por país (ISO2) com a faceta year e guarda apenas contagens agregadas: registros totais por ano, registros publicados por instituições do próprio país e a proporção entre eles quando o ano soma pelo menos 100 registros. O ano corrente e o anterior são omitidos. As contagens medem esforço de mobilização de dados, não biodiversidade, por isso são neutras.",
    cadence_en: "Continuous index (weekly dataset crawls); Futuros publishes yearly totals up to year t-2.",
    cadence_pt: "Índice contínuo (rastreamento semanal); a Futuros publica totais anuais até o ano t-2.",
    acronym: "GBIF",
    full: "Global Biodiversity Information Facility (GBIF.org)",
    agency: "GBIF Secretariat (red intergubernamental de países participantes)",
    jurisdiction: "Global (25 de los 25 países Futuros con registros)",
    url_root: "https://www.gbif.org",
    cadence: "Índice continuo (rastreo semanal de conjuntos de datos); Futuros publica totales anuales hasta el año t-2.",
    methodology:
      "GBIF agrega registros de ocurrencia de especies publicados por museos, herbarios, agencias y plataformas de ciencia ciudadana. Futuros consulta la API de búsqueda de ocurrencias por país (código ISO2) con la faceta year y guarda solo conteos agregados: registros totales por año de observación, registros publicados por instituciones del mismo país y la proporción entre ambos, calculada solo si el año suma al menos 100 registros. Se omiten el año en curso y el anterior. Los conteos miden esfuerzo de movilización de datos, no biodiversidad, por eso son neutrales.",
    tier: "primary",
    license: "cc-by",
  },
  GFW_TCL: {
    key: "GFW_TCL",
    methodology_en:
      "Gross tree cover loss detected from Landsat (UMD/Hansen), aggregated by country by the GFW Data API (gadm__tcl__iso_change) at the 30% canopy threshold. Futuros ingests hectares lost per year, loss inside humid tropical primary forest (from 2002), associated gross emissions (Mt CO2e) and loss as a percent of 2000 tree cover extent. It is GROSS loss, not net deforestation. Countries with no primary forest get no such series; nothing is imputed. Licence CC BY 4.0.",
    methodology_pt:
      "Perda bruta de cobertura arbórea detectada por Landsat (UMD/Hansen), agregada por país pela API de dados do GFW (gadm__tcl__iso_change) com limiar de dossel de 30%. A Futuros ingere hectares perdidos por ano, perda dentro da floresta primária tropical úmida (desde 2002), emissões brutas associadas (Mt CO2e) e perda como % da extensão arbórea de 2000. É perda BRUTA, não desmatamento líquido. Países sem floresta primária não recebem essa série; nada é imputado. Licença CC BY 4.0.",
    cadence_en: "Annual (series 2001-2025; the new UMD year is released around April).",
    cadence_pt: "Anual (série 2001-2025; o novo ano UMD é publicado por volta de abril).",
    acronym: "GFW TCL",
    full: "Global Forest Watch · Tree Cover Loss (University of Maryland, Hansen et al.)",
    agency: "World Resources Institute (Global Forest Watch) / University of Maryland GLAD",
    jurisdiction: "Global (25 de 25 países Futuros; bosque primario en 23)",
    url_root: "https://www.globalforestwatch.org/",
    cadence: "Anual (serie 2001-2025; el nuevo año UMD se publica hacia abril).",
    methodology:
      "Pérdida bruta de cobertura arbórea detectada con Landsat (UMD/Hansen), agregada por país por la API de datos de GFW (gadm__tcl__iso_change) con el umbral de dosel de 30%. Futuros ingiere hectáreas perdidas por año, la pérdida dentro del bosque primario húmedo tropical (desde 2002), las emisiones brutas asociadas (Mt CO2e) y la pérdida como % de la extensión arbórea del año 2000. Es pérdida BRUTA, no deforestación neta. Países sin bosque primario no reciben esa serie; nada se imputa. Licencia CC BY 4.0.",
    tier: "primary",
    license: "cc-by",
  },
  OSM_GEOFABRIK: {
    key: "OSM_GEOFABRIK",
    methodology_en: "Counts OpenStreetMap objects tagged amenity=hospital, clinic, school or bank inside each Geofabrik national extract. Taginfo chronology is accumulated to December 31 of each year and divided by World Bank population. It measures mapping coverage as much as real facilities and stays out of the composite. Data © OpenStreetMap contributors, ODbL 1.0.",
    methodology_pt: "Conta objetos do OpenStreetMap com amenity=hospital, clinic, school ou bank em cada extrato nacional da Geofabrik. A cronologia do taginfo é acumulada até 31 de dezembro e dividida pela população do Banco Mundial. Mede cobertura de mapeamento tanto quanto instalações reais e fica fora do composto. Dados © colaboradores do OpenStreetMap, ODbL 1.0.",
    cadence_en: "Continuous edits; Geofabrik taginfo recomputed daily. Futuros publishes each closed year-end.",
    cadence_pt: "Edições contínuas; taginfo Geofabrik recalculado diariamente. A Futuros publica cada fim de ano fechado.",
    acronym: "OSM",
    full: "OpenStreetMap · estadísticas de etiquetas (Geofabrik taginfo)",
    agency: "Colaboradores de OpenStreetMap / OpenStreetMap Foundation; extractos y taginfo de Geofabrik GmbH",
    jurisdiction: "Global (22 de los 25 países Futuros)",
    url_root: "https://taginfo.geofabrik.de/",
    cadence: "Continua; taginfo de Geofabrik se recalcula a diario. Futuros publica el valor al 31 de diciembre de cada año cerrado.",
    methodology:
      "Cuenta los objetos de OpenStreetMap etiquetados amenity=hospital, clinic, school o bank dentro del extracto nacional de Geofabrik. La cronología de taginfo se acumula hasta el 31 de diciembre de cada año y se divide por la población del Banco Mundial. Mide cobertura de mapeo tanto como instalaciones reales y queda fuera del índice compuesto. Datos © colaboradores de OpenStreetMap, licencia ODbL 1.0.",
    tier: "primary",
    license: "share-alike",
  },
  PNCP_BRA: {
    key: "PNCP_BRA",
    methodology_en: "Brazil's National Public Procurement Portal (PNCP) consulta API: Futuros records the annual count of Pregão Eletrônico processes published per UF for complete calendar years, from totalRegistros, never storing record-level data.",
    methodology_pt: "Portal Nacional de Contratações Públicas (PNCP): a Futuros registra a contagem anual de processos de Pregão Eletrônico publicados por UF em anos-calendário completos, a partir de totalRegistros, sem guardar dados ao nível do registro.",
    cadence_en: "Continuous publications; Futuros publishes complete calendar years only.",
    cadence_pt: "Publicações contínuas; a Futuros publica apenas anos-calendário completos.",
    acronym: "PNCP",
    full: "Portal Nacional de Contratações Públicas (Brasil)",
    agency: "Ministério da Gestão e da Inovação em Serviços Públicos (Brasil)",
    jurisdiction: "Brasil (27 UF)",
    url_root: "https://pncp.gov.br/",
    cadence: "Publicaciones continuas; Futuros publica solo años calendario completos.",
    methodology:
      "Portal Nacional de Contratações Públicas (PNCP): Futuros registra el conteo anual de procesos de Pregão Eletrônico publicados por UF en años calendario completos, a partir de totalRegistros de la API de consulta, sin guardar datos a nivel de registro.",
    tier: "primary",
    license: "open",
  },
  BCRP: {
    key: "BCRP",
    methodology_en: "The BCRP exposes a public statistical-series API (estadisticas.bcrp.gob.pe/.../series/api): inflation (CPI for Metropolitan Lima), GDP and GDP per capita, monetary and financial aggregates. Primary reference source for Peru's inflation and national accounts.",
    methodology_pt: "O BCRP expõe uma API pública de séries estatísticas (estadisticas.bcrp.gob.pe/.../series/api): inflação (IPC de Lima Metropolitana), PIB e PIB per capita, agregados monetários e financeiros. Fonte primária de referência para a inflação e as contas nacionais do Peru.",
    cadence_en: "Daily to annual (public series API).",
    cadence_pt: "Diária a anual (API pública de séries).",
    acronym: "BCRP",
    full: "Banco Central de Reserva del Perú",
    agency: "Banco Central de Reserva del Perú",
    jurisdiction: "Perú",
    url_root: "https://estadisticas.bcrp.gob.pe",
    cadence: "Diaria a anual (API pública de series).",
    methodology:
      "El BCRP expone una API pública de series estadísticas (estadisticas.bcrp.gob.pe/.../series/api): inflación (IPC Lima Metropolitana), PBI y PBI per cápita, agregados monetarios y financieros. Fuente primaria de referencia para inflación y cuentas nacionales del Perú.",
    tier: "primary",
  },
  BCRD: {
    key: "BCRD",
    methodology_en: "The BCRD publishes the national accounts (GDP by sector), the CPI, and the Dominican Republic's labor-market statistics as Excel annexes and bulletins. The country's primary macroeconomic source.",
    methodology_pt: "O BCRD publica as contas nacionais (PIB por setores), o IPC e as estatísticas do mercado de trabalho da República Dominicana como anexos Excel e boletins. Fonte primária macroeconômica do país.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "BCRD",
    full: "Banco Central de la República Dominicana",
    agency: "Banco Central de la República Dominicana",
    jurisdiction: "República Dominicana",
    url_root: "https://www.bancentral.gov.do",
    cadence: "Mensual a anual.",
    methodology:
      "El BCRD publica las cuentas nacionales (PIB por sectores), el IPC y las estadísticas del mercado de trabajo de la República Dominicana como anexos Excel y boletines. Fuente primaria macroeconómica del país.",
    tier: "primary",
  },
  BCB_BO: {
    key: "BCB_BO",
    methodology_en: "The Banco Central de Bolivia publishes the official inflation series (CPI, twelve-month change) in its weekly, machine-readable bulletin. It is explicitly distinguished from Brazil's BCB (Banco Central do Brasil) in this registry.",
    methodology_pt: "O Banco Central de Bolivia publica a série oficial de inflação (IPC, variação em doze meses) em seu boletim semanal, legível por máquina. Distingue-se explicitamente do BCB do Brasil (Banco Central do Brasil) neste registro.",
    cadence_en: "Weekly to annual.",
    cadence_pt: "Semanal a anual.",
    acronym: "BCB",
    full: "Banco Central de Bolivia",
    agency: "Banco Central de Bolivia",
    jurisdiction: "Bolivia",
    url_root: "https://www.bcb.gob.bo",
    cadence: "Semanal a anual.",
    methodology:
      "El Banco Central de Bolivia publica la serie oficial de inflación (IPC, variación a doce meses) en su boletín semanal, máquina-legible. Se distingue explícitamente del BCB de Brasil (Banco Central do Brasil) en este registro.",
    tier: "primary",
  },
  MEPYD: {
    key: "MEPYD",
    methodology_en: "The MEPyD, through the Comité Técnico Interinstitucional de Medición de la Pobreza, publishes the official monetary-poverty series (general and extreme) and the national Gini coefficient, computed from the microdata of the Central Bank's ENCFT. National authority for the official measurement of Dominican poverty.",
    methodology_pt: "O MEPyD, por meio do Comité Técnico Interinstitucional de Medición de la Pobreza, publica a série oficial de pobreza monetária (geral e extrema) e o coeficiente de Gini nacional, calculados a partir dos microdados da ENCFT do Banco Central. Autoridade nacional da medição oficial da pobreza dominicana.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "MEPyD",
    full: "Ministerio de Economía, Planificación y Desarrollo",
    agency: "Comité Técnico Interinstitucional de Medición de la Pobreza (CTP)",
    jurisdiction: "República Dominicana",
    url_root: "https://mepyd.gob.do",
    cadence: "Anual.",
    methodology:
      "El MEPyD, a través del Comité Técnico Interinstitucional de Medición de la Pobreza, publica la serie oficial de pobreza monetaria (general y extrema) y el coeficiente de Gini nacional, calculados a partir de los microdatos de la ENCFT del Banco Central. Autoridad nacional de la medición oficial de pobreza dominicana.",
    tier: "primary",
  },
  MIP_DO: {
    key: "MIP_DO",
    methodology_en: "The Ministerio de Interior y Policía and the Policía Nacional publish the national homicide rate per 100,000 inhabitants through official press releases (via the Presidency/PN). There is no downloadable tabulated file; the values are taken from the official press releases with their specific link.",
    methodology_pt: "O Ministerio de Interior y Policía e a Policía Nacional publicam a taxa nacional de homicídios por 100.000 habitantes por meio de comunicados oficiais (via Presidência/PN). Não existe arquivo tabulado para download; os valores são retirados dos comunicados oficiais com seu link específico.",
    cadence_en: "Annual (official press releases).",
    cadence_pt: "Anual (comunicados oficiais).",
    acronym: "MIP",
    full: "Ministerio de Interior y Policía",
    agency: "Ministerio de Interior y Policía / Policía Nacional",
    jurisdiction: "República Dominicana",
    url_root: "https://mip.gob.do",
    cadence: "Anual (comunicados oficiales).",
    methodology:
      "El Ministerio de Interior y Policía y la Policía Nacional publican la tasa nacional de homicidios por 100 000 habitantes mediante comunicados oficiales (vía Presidencia/PN). No existe archivo tabulado descargable; los valores se toman de los comunicados oficiales con su enlace específico.",
    tier: "primary",
  },
  // ── Curated national NSO / central-bank layer (Caribbean + Central America) ──
  // Sources whose only machine-readable surface is a PDF, legacy .xls or official
  // press release; values transcribed from first-party national records (recipes in
  // state/recipes/) and emitted by adapterCuratedNSO. First-party only — never an
  // aggregator (WB/CEPAL/IMF) relabeled as the NSO.
  BANGUAT: {
    key: "BANGUAT",
    methodology_en: "El Banco de Guatemala (central bank) publishes the national accounts (real GDP, base year 2013) and the country's official macroeconomic statistics. It is the primary source for Guatemala's national accounts and monetary variables; series are taken from its official tables at banguat.gob.gt.",
    methodology_pt: "O Banco de Guatemala (banco central) publica as contas nacionais (PIB real, base 2013) e as estatísticas macroeconômicas oficiais do país. É a fonte primária de contas nacionais e variáveis monetárias da Guatemala; as séries são obtidas de seus quadros oficiais em banguat.gob.gt.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "Banguat",
    full: "Banco de Guatemala",
    agency: "Banco de Guatemala",
    jurisdiction: "Guatemala",
    url_root: "https://www.banguat.gob.gt",
    cadence: "Mensual a anual.",
    methodology:
      "El Banco de Guatemala (banco central) publica las cuentas nacionales (PIB real, base 2013) y las estadísticas macroeconómicas oficiales del país. Es la fuente primaria de cuentas nacionales y variables monetarias de Guatemala; las series se toman de sus cuadros oficiales en banguat.gob.gt.",
    tier: "primary",
  },
  INIDE: {
    key: "INIDE",
    methodology_en: "INIDE is Nicaragua's national statistics institute. It publishes the CPI, the Encuesta Nacional de Hogares sobre Medición de Nivel de Vida / ENIF, and the unsatisfied basic needs (NBI) indicators. It is the country's primary statistical source; values are transcribed from its official bulletins and annexes.",
    methodology_pt: "O INIDE é o instituto nacional de estatística da Nicarágua. Publica o IPC, a Encuesta Nacional de Hogares sobre Medición de Nivel de Vida / ENIF e os indicadores de necessidades básicas insatisfeitas (NBI). Fonte estatística primária do país; os valores são transcritos de seus boletins e anexos oficiais.",
    cadence_en: "Monthly (CPI) to multi-year (surveys and censuses).",
    cadence_pt: "Mensal (IPC) a plurianual (pesquisas e censos).",
    acronym: "INIDE",
    full: "Instituto Nacional de Información de Desarrollo",
    agency: "Instituto Nacional de Información de Desarrollo",
    jurisdiction: "Nicaragua",
    url_root: "https://www.inide.gob.ni",
    cadence: "Mensual (IPC) a multianual (encuestas y censos).",
    methodology:
      "El INIDE es el instituto nacional de estadística de Nicaragua. Publica el IPC, la Encuesta Nacional de Hogares sobre Medición de Nivel de Vida / ENIF y los indicadores de necesidades básicas insatisfechas (NBI). Fuente primaria estadística del país; los valores se transcriben de sus boletines y anexos oficiales.",
    tier: "primary",
  },
  INEC_PA: {
    key: "INEC_PA",
    methodology_en: "The INEC, part of the Contraloría General de la República, is Panama's official statistics producer: national accounts (GDP and GDP per capita), CPI, and the Encuesta de Mercado Laboral (EML). It is the country's primary statistical source; series come from its official tables at inec.gob.pa.",
    methodology_pt: "O INEC, vinculado à Contraloría General de la República, é o produtor oficial de estatísticas do Panamá: contas nacionais (PIB e PIB per capita), IPC e a Encuesta de Mercado Laboral (EML). Fonte estatística primária do país; as séries provêm de seus quadros oficiais em inec.gob.pa.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "INEC",
    full: "Instituto Nacional de Estadística y Censo",
    agency: "Contraloría General de la República (INEC)",
    jurisdiction: "Panamá",
    url_root: "https://www.inec.gob.pa",
    cadence: "Mensual a anual.",
    methodology:
      "El INEC, adscrito a la Contraloría General de la República, es el productor oficial de estadísticas de Panamá: cuentas nacionales (PIB y PIB per cápita), IPC y la Encuesta de Mercado Laboral (EML). Fuente primaria estadística del país; las series provienen de sus cuadros oficiales en inec.gob.pa.",
    tier: "primary",
  },
  MEF_PA: {
    key: "MEF_PA",
    methodology_en: "The Dirección de Análisis Económico y Social (DAES) of Panama's MEF publishes the official series on monetary poverty (general and extreme), multidimensional poverty (IPM), and the Gini coefficient, based on the INEC's EML. It is the national authority for the official measurement of Panamanian poverty.",
    methodology_pt: "A Dirección de Análisis Económico y Social (DAES) do MEF do Panamá publica as séries oficiais de pobreza monetária (geral e extrema), pobreza multidimensional (IPM) e o coeficiente de Gini, a partir da EML do INEC. Autoridade nacional da medição oficial da pobreza panamenha.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "MEF",
    full: "Ministerio de Economía y Finanzas · Dirección de Análisis Económico y Social",
    agency: "Ministerio de Economía y Finanzas (DAES)",
    jurisdiction: "Panamá",
    url_root: "https://www.mef.gob.pa",
    cadence: "Anual.",
    methodology:
      "La Dirección de Análisis Económico y Social (DAES) del MEF de Panamá publica las series oficiales de pobreza monetaria (general y extrema), pobreza multidimensional (IPM) y el coeficiente de Gini, a partir de la EML del INEC. Autoridad nacional de la medición oficial de la pobreza panameña.",
    tier: "primary",
  },
  BOJ: {
    key: "BOJ",
    methodology_en: "The Bank of Jamaica (central bank) publishes Jamaica's official inflation (CPI) and monetary statistics. It is the country's primary monetary source; series are transcribed from its reports and the bank's economic database.",
    methodology_pt: "O Bank of Jamaica (banco central) publica a inflação oficial (IPC) e as estatísticas monetárias da Jamaica. Fonte monetária primária do país; as séries são transcritas de seus relatórios e da base de dados econômica do banco.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "BOJ",
    full: "Bank of Jamaica",
    agency: "Bank of Jamaica",
    jurisdiction: "Jamaica",
    url_root: "https://boj.org.jm",
    cadence: "Mensual a anual.",
    methodology:
      "El Bank of Jamaica (banco central) publica la inflación oficial (IPC) y las estadísticas monetarias de Jamaica. Fuente primaria monetaria del país; las series se transcriben de sus reportes y la base de datos económica del banco.",
    tier: "primary",
  },
  PIOJ: {
    key: "PIOJ",
    methodology_en: "The Planning Institute of Jamaica, together with STATIN, produces the Jamaica Survey of Living Conditions (JSLC) and the official indicators of poverty and living conditions. It is the country's primary source on living conditions; values come from the Economic and Social Survey Jamaica (ESSJ) and the JSLC.",
    methodology_pt: "O Planning Institute of Jamaica, em conjunto com o STATIN, produz a Jamaica Survey of Living Conditions (JSLC) e os indicadores oficiais de pobreza e condições de vida. Fonte primária de condições de vida do país; os valores provêm do Economic and Social Survey Jamaica (ESSJ) e da JSLC.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "PIOJ",
    full: "Planning Institute of Jamaica",
    agency: "Planning Institute of Jamaica",
    jurisdiction: "Jamaica",
    url_root: "https://www.pioj.gov.jm",
    cadence: "Anual.",
    methodology:
      "El Planning Institute of Jamaica, junto con STATIN, produce la Jamaica Survey of Living Conditions (JSLC) y los indicadores oficiales de pobreza y condiciones de vida. Fuente primaria de condiciones de vida del país; los valores provienen del Economic and Social Survey Jamaica (ESSJ) y la JSLC.",
    tier: "primary",
  },
  SIB_BZ: {
    key: "SIB_BZ",
    methodology_en: "The Statistical Institute of Belize is Belize's national statistics institute: CPI, national accounts (GDP), tourism, and the Labour Force Survey (LFS). It is the country's primary statistical source; series are transcribed from its official releases and tables at sib.org.bz.",
    methodology_pt: "O Statistical Institute of Belize é o instituto nacional de estatística de Belize: IPC, contas nacionais (PIB), turismo e a Labour Force Survey (LFS). Fonte estatística primária do país; as séries são transcritas de seus comunicados e quadros oficiais em sib.org.bz.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "SIB",
    full: "Statistical Institute of Belize",
    agency: "Statistical Institute of Belize",
    jurisdiction: "Belice",
    url_root: "https://sib.org.bz",
    cadence: "Mensual a anual.",
    methodology:
      "El Statistical Institute of Belize es el instituto nacional de estadística de Belice: IPC, cuentas nacionales (PIB), turismo y la Labour Force Survey (LFS). Fuente primaria estadística del país; las series se transcriben de sus comunicados y cuadros oficiales en sib.org.bz.",
    tier: "primary",
  },
  CBB_BB: {
    key: "CBB_BB",
    methodology_en: "The Central Bank of Barbados publishes the official economic statistics (real GDP, CPI, public debt, and unemployment) in its reports and its economic database (Economic Press Release / Annual Statistical Digest). It is the country's primary macroeconomic source.",
    methodology_pt: "O Central Bank of Barbados publica as estatísticas econômicas oficiais (PIB real, IPC, dívida pública e desemprego) em seus relatórios e em sua base de dados econômica (Economic Press Release / Annual Statistical Digest). Fonte macroeconômica primária do país.",
    cadence_en: "Quarterly to annual.",
    cadence_pt: "Trimestral a anual.",
    acronym: "CBB",
    full: "Central Bank of Barbados",
    agency: "Central Bank of Barbados",
    jurisdiction: "Barbados",
    url_root: "https://www.centralbank.org.bb",
    cadence: "Trimestral a anual.",
    methodology:
      "El Central Bank of Barbados publica las estadísticas económicas oficiales (PIB real, IPC, deuda pública y desempleo) en sus reportes y su base de datos económica (Economic Press Release / Annual Statistical Digest). Fuente primaria macroeconómica del país.",
    tier: "primary",
  },
  ENCOVI: {
    key: "ENCOVI",
    methodology_en: "ENCOVI is the Encuesta Nacional de Condiciones de Vida conducted by the Universidad Católica Andrés Bello (IIES, with UCV and USB) in the absence of comparable official Venezuelan statistics. It measures poverty (general and extreme, by income) and inequality (Gini). It is an independent academic source, explicitly NON-governmental, used as the primary field reference on living conditions in Venezuela; it must not be attributed to the state INE.",
    methodology_pt: "A ENCOVI é a Encuesta Nacional de Condiciones de Vida realizada pela Universidad Católica Andrés Bello (IIES, com UCV e USB) diante da ausência de estatísticas oficiais venezuelanas comparáveis. Mede pobreza (geral e extrema, por renda) e desigualdade (Gini). É uma fonte acadêmica independente, explicitamente NÃO governamental, usada como a referência de campo primária sobre condições de vida na Venezuela; não deve ser atribuída ao INE estatal.",
    cadence_en: "Annual (years available).",
    cadence_pt: "Anual (anos disponíveis).",
    acronym: "ENCOVI",
    full: "Encuesta Nacional de Condiciones de Vida (UCAB)",
    agency: "Universidad Católica Andrés Bello · IIES (académica independiente, no gubernamental)",
    jurisdiction: "Venezuela",
    url_root: "https://www.proyectoencovi.com",
    cadence: "Anual (años disponibles).",
    methodology:
      "ENCOVI es la Encuesta Nacional de Condiciones de Vida levantada por la Universidad Católica Andrés Bello (IIES, con UCV y USB) ante la ausencia de estadísticas oficiales venezolanas comparables. Mide pobreza (general y extrema, por ingresos) y desigualdad (Gini). Es una fuente académica independiente, explícitamente NO gubernamental, usada como la referencia de campo primaria sobre condiciones de vida en Venezuela; no debe atribuirse al INE estatal.",
    tier: "secondary",
  },
  BRH: {
    key: "BRH",
    methodology_en: "The Banque de la République d'Haïti (central bank) publishes the reference exchange rate (gourde/US$) and Haiti's official monetary statistics. It is the country's primary monetary source; series are transcribed from its official bulletins and notes at brh.ht.",
    methodology_pt: "A Banque de la République d'Haïti (banco central) publica a taxa de câmbio de referência (gourde/US$) e as estatísticas monetárias oficiais do Haiti. Fonte monetária primária do país; as séries são transcritas de seus boletins e notas oficiais em brh.ht.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "BRH",
    full: "Banque de la République d'Haïti",
    agency: "Banque de la République d'Haïti",
    jurisdiction: "Haití",
    url_root: "https://www.brh.ht",
    cadence: "Mensual a anual.",
    methodology:
      "La Banque de la République d'Haïti (banco central) publica el tipo de cambio de referencia (gourde/US$) y las estadísticas monetarias oficiales de Haití. Fuente primaria monetaria del país; las series se transcriben de sus boletines y notas oficiales en brh.ht.",
    tier: "primary",
  },
  CBOB: {
    key: "CBOB",
    methodology_en: "The Central Bank of The Bahamas publishes the Quarterly Statistical Digest (QSD), which compiles the Retail Price Index (the Bahamian CPI, source: Bahamas National Statistical Institute), tourist arrivals (source: Ministry of Tourism), and national debt/GDP (Treasury Accounts and Department of Statistics). It is the national primary macroeconomic source and a verifiable route for series that the BNSI portal no longer updates; each indicator credits its underlying producer.",
    methodology_pt: "O Central Bank of The Bahamas publica o Quarterly Statistical Digest (QSD), que reúne o Retail Price Index (o IPC bahamense, fonte: Bahamas National Statistical Institute), as chegadas de turistas (fonte: Ministry of Tourism) e a dívida nacional/PIB (Treasury Accounts e Department of Statistics). Fonte macroeconômica primária nacional e via verificável para séries que o portal do BNSI já não atualiza; cada indicador credita seu produtor subjacente.",
    cadence_en: "Quarterly (Quarterly Statistical Digest).",
    cadence_pt: "Trimestral (Quarterly Statistical Digest).",
    acronym: "CBOB",
    full: "Central Bank of The Bahamas",
    agency: "Central Bank of The Bahamas",
    jurisdiction: "Bahamas",
    url_root: "https://www.centralbankbahamas.com",
    cadence: "Trimestral (Quarterly Statistical Digest).",
    methodology:
      "El Central Bank of The Bahamas publica el Quarterly Statistical Digest (QSD), que recoge el Retail Price Index (el IPC bahamés, fuente: Bahamas National Statistical Institute), las llegadas turísticas (fuente: Ministry of Tourism) y la deuda nacional/PIB (Treasury Accounts y Department of Statistics). Fuente primaria macroeconómica nacional y vía verificable para series que el portal del BNSI ya no actualiza; cada indicador acredita a su productor subyacente.",
    tier: "primary",
  },
  UDAPE: {
    key: "UDAPE",
    methodology_en: "UDAPE is the technical unit of the Bolivian State that produces the official poverty series (moderate and extreme, by poverty line) and the national Gini coefficient, calculated from the INE Household Survey. It publishes the Dossier de Estadísticas as downloadable .ods/.xlsx files. It is the national authority for the official measurement of Bolivian poverty (analogous to the Dominican MEPyD).",
    methodology_pt: "A UDAPE é a unidade técnica do Estado boliviano que produz as séries oficiais de pobreza (moderada e extrema, por linha de pobreza) e o coeficiente de Gini nacional, calculados a partir da Encuesta de Hogares do INE. Publica o Dossier de Estadísticas em arquivos .ods/.xlsx para download. É a autoridade nacional da medição oficial da pobreza boliviana (análoga ao MEPyD dominicano).",
    cadence_en: "Annual (Dossier de Estadísticas Sociales y Económicas).",
    cadence_pt: "Anual (Dossier de Estadísticas Sociales y Económicas).",
    acronym: "UDAPE",
    full: "Unidad de Análisis de Políticas Sociales y Económicas",
    agency: "Unidad de Análisis de Políticas Sociales y Económicas (UDAPE)",
    jurisdiction: "Bolivia",
    url_root: "https://www.udape.gob.bo",
    cadence: "Anual (Dossier de Estadísticas Sociales y Económicas).",
    methodology:
      "UDAPE es la unidad técnica del Estado boliviano que produce las series oficiales de pobreza (moderada y extrema, por línea de pobreza) y el coeficiente de Gini nacional, calculadas a partir de la Encuesta de Hogares del INE. Publica el Dossier de Estadísticas en archivos .ods/.xlsx descargables. Autoridad nacional de la medición oficial de la pobreza boliviana (análoga al MEPyD dominicano).",
    tier: "primary",
  },
  BCH: {
    key: "BCH",
    methodology_en: "The Banco Central de Honduras publishes the official inflation series (CPI, year-on-year variation to December) and the national accounts (real GDP) of the country on its price series and real sector pages. It is the primary source for monetary and national accounts data for Honduras. It is distinguished from the BCB (Banco Central do Brasil) and the BCB_BO (Banco Central de Bolivia) by the bch- routing token.",
    methodology_pt: "O Banco Central de Honduras publica a série oficial de inflação (IPC, variação interanual a dezembro) e as contas nacionais (PIB real) do país em suas páginas de séries de preços e setor real. É a fonte primária monetária e de contas nacionais de Honduras. Distingue-se do BCB (Banco Central do Brasil) e do BCB_BO (Banco Central de Bolivia) pelo token de roteamento bch-.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "BCH",
    full: "Banco Central de Honduras",
    agency: "Banco Central de Honduras",
    jurisdiction: "Honduras",
    url_root: "https://www.bch.hn",
    cadence: "Mensual a anual.",
    methodology:
      "El Banco Central de Honduras publica la serie oficial de inflación (IPC, variación interanual a diciembre) y las cuentas nacionales (PIB real) del país en sus páginas de series de precios y sector real. Fuente primaria monetaria y de cuentas nacionales de Honduras. Se distingue del BCB (Banco Central do Brasil) y del BCB_BO (Banco Central de Bolivia) por el token de ruteo bch-.",
    tier: "primary",
  },
  IUDPAS: {
    key: "IUDPAS",
    methodology_en: "The Observatorio Nacional de la Violencia (ONV) of IUDPAS, at the Universidad Nacional Autónoma de Honduras (UNAH, an autonomous public university), produces the national reference series of the homicide rate per 100,000 inhabitants in its Boletines Nacionales. It is Honduras's de facto homicide source: academic/autonomous (non-ministerial), so it is classified as tier secondary, but it is first-hand national data, not an aggregator.",
    methodology_pt: "O Observatorio Nacional de la Violencia (ONV) do IUDPAS, na Universidad Nacional Autónoma de Honduras (UNAH, universidade pública autônoma), produz a série nacional de referência da taxa de homicídios por 100 000 habitantes em seus Boletines Nacionales. É a fonte de fato de homicídios de Honduras: acadêmica/autônoma (não ministerial), por isso é classificada como tier secondary, mas é um dado nacional de primeira mão, não um agregador.",
    cadence_en: "Annual (Boletín Nacional).",
    cadence_pt: "Anual (Boletín Nacional).",
    acronym: "ONV-IUDPAS",
    full: "Observatorio Nacional de la Violencia · IUDPAS-UNAH",
    agency: "Instituto Universitario en Democracia, Paz y Seguridad, Universidad Nacional Autónoma de Honduras",
    jurisdiction: "Honduras",
    url_root: "https://iudpas.unah.edu.hn",
    cadence: "Anual (Boletín Nacional).",
    methodology:
      "El Observatorio Nacional de la Violencia (ONV) del IUDPAS, en la Universidad Nacional Autónoma de Honduras (UNAH, universidad pública autónoma), produce la serie nacional de referencia de la tasa de homicidios por 100 000 habitantes en sus Boletines Nacionales. Es la fuente de facto de homicidios de Honduras: académica/autónoma (no ministerial), por lo que se clasifica tier secondary, pero es un dato nacional de primera mano, no un agregador.",
    tier: "secondary",
  },
  // ── First-party expansion: BRA/CHL/CRI/ARG/URY/ECU/SLV national sources ──
  // National statistics offices, central banks and security/justice producers whose
  // series the live adapters do not cover (web-retrieved + verified 2026-06-14,
  // deep-linked to a specific record). First-party only — never an aggregator.
  IPEA: {
    key: "IPEA",
    methodology_en: "IPEA, the Brazilian federal institute of applied economic research, publishes the Atlas da Violência with the national homicide rate per 100,000 inhabitants, built on the mortality records of SIM/DataSUS (Ministério da Saúde). It is the reference government source for homicides in Brazil.",
    methodology_pt: "O IPEA, instituto federal brasileiro de pesquisa econômica aplicada, publica o Atlas da Violência com a taxa nacional de homicídios por 100 000 habitantes construída sobre os registros de mortalidade do SIM/DataSUS (Ministério da Saúde). Fonte governamental de referência para homicídios no Brasil.",
    cadence_en: "Annual (Atlas da Violência).",
    cadence_pt: "Anual (Atlas da Violência).",
    acronym: "IPEA",
    full: "Instituto de Pesquisa Econômica Aplicada · Atlas da Violência",
    agency: "Instituto de Pesquisa Econômica Aplicada (IPEA), en alianza con el FBSP",
    jurisdiction: "Brasil",
    url_root: "https://www.ipea.gov.br/atlasviolencia",
    cadence: "Anual (Atlas da Violência).",
    methodology:
      "El IPEA, instituto federal brasileño de investigación económica aplicada, publica el Atlas da Violência con la tasa nacional de homicidios por 100 000 habitantes construida sobre los registros de mortalidad del SIM/DataSUS (Ministério da Saúde). Fuente gubernamental de referencia para homicidios en Brasil.",
    tier: "primary",
  },
  FBSP: {
    key: "FBSP",
    methodology_en: "The FBSP publishes the Anuário Brasileiro de Segurança Pública with Mortes Violentas Intencionais (MVI) per 100,000 inhabitants, compiled from the data of the state police forces. It is an independent/academic organization of national reference (tier secondary), distinct from IPEA's Atlas da Violência in methodology and base source.",
    methodology_pt: "O FBSP publica o Anuário Brasileiro de Segurança Pública com as Mortes Violentas Intencionais (MVI) por 100 000 habitantes, compiladas a partir dos dados das polícias estaduais. Organização independente/acadêmica de referência nacional (tier secondary), distinta do Atlas da Violência do IPEA em metodologia e fonte base.",
    cadence_en: "Annual (Anuário).",
    cadence_pt: "Anual (Anuário).",
    acronym: "FBSP",
    full: "Fórum Brasileiro de Segurança Pública · Anuário Brasileiro de Segurança Pública",
    agency: "Fórum Brasileiro de Segurança Pública (FBSP)",
    jurisdiction: "Brasil",
    url_root: "https://forumseguranca.org.br",
    cadence: "Anual (Anuário).",
    methodology:
      "El FBSP publica el Anuário Brasileiro de Segurança Pública con las Mortes Violentas Intencionais (MVI) por 100 000 habitantes, compiladas a partir de los datos de las policías estaduales. Organización independiente/académica de referencia nacional (tier secondary), distinta del Atlas da Violência del IPEA en metodología y fuente base.",
    tier: "secondary",
  },
  CSJN_OM: {
    key: "CSJN_OM",
    methodology_en: "The Oficina de la Mujer of the Corte Suprema de Justicia de la Nación compiles the Registro Nacional de Femicidios de la Justicia Argentina from the judicial cases surveyed across all the country's jurisdictions. It publishes the number of direct femicide victims and the rate per 100,000 women. It is the reference official judicial source (tier primary), distinct from the surveys conducted by civil society organizations.",
    methodology_pt: "A Oficina de la Mujer da Corte Suprema de Justicia de la Nación compila o Registro Nacional de Femicidios de la Justicia Argentina a partir das causas judiciais levantadas em todas as jurisdições do país. Publica o número de vítimas diretas de femicídio e a taxa por 100.000 mulheres. É a fonte judicial oficial de referência (tier primary), distinta dos levantamentos de organizações civis.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "CSJN-OM",
    full: "Registro Nacional de Femicidios de la Justicia Argentina · Oficina de la Mujer, Corte Suprema de Justicia de la Nación",
    agency: "Corte Suprema de Justicia de la Nación (Oficina de la Mujer) · Argentina",
    jurisdiction: "Argentina",
    url_root: "https://www.csjn.gov.ar",
    cadence: "Anual.",
    methodology:
      "La Oficina de la Mujer de la Corte Suprema de Justicia de la Nación compila el Registro Nacional de Femicidios de la Justicia Argentina a partir de las causas judiciales relevadas en todas las jurisdicciones del país. Publica el número de víctimas directas de femicidio y la tasa por cada 100.000 mujeres. Es la fuente judicial oficial de referencia (tier primary), distinta de los relevamientos de organizaciones civiles.",
    tier: "primary",
  },
  EGENERO_CL: {
    key: "EGENERO_CL",
    methodology_en: "The Estadísticas de Género portal (INE Chile together with the Ministerio de la Mujer y la Equidad de Género) publishes the series of consummated femicides and the rate per 100,000 women at the national and regional level, in accordance with the definition of femicide in Ley 21.212 (\"Ley Gabriela\"). Official source (tier primary).",
    methodology_pt: "O portal Estadísticas de Género (INE Chile em conjunto com o Ministerio de la Mujer y la Equidad de Género) publica a série de femicídios consumados e a taxa por 100.000 mulheres em nível nacional e regional, conforme a tipificação do femicídio na Ley 21.212 (\"Ley Gabriela\"). Fonte oficial (tier primary).",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "INE-EG",
    full: "Estadísticas de Género · Instituto Nacional de Estadísticas / Ministerio de la Mujer y la Equidad de Género",
    agency: "INE / Ministerio de la Mujer y la Equidad de Género · Chile",
    jurisdiction: "Chile",
    url_root: "https://www.estadisticasdegenero.cl",
    cadence: "Anual.",
    methodology:
      "El portal Estadísticas de Género (INE Chile junto al Ministerio de la Mujer y la Equidad de Género) publica la serie de femicidios consumados y la tasa por cada 100.000 mujeres a nivel nacional y regional, conforme a la tipificación del femicidio en la Ley 21.212 (\"Ley Gabriela\"). Fuente oficial (tier primary).",
    tier: "primary",
  },
  CNIG_EC: {
    key: "CNIG_EC",
    methodology_en: "The CNIG compiles the series of legally defined femicides (the offense of femicide, Art. 141 of the COIP) from the records of the Consejo de la Judicatura and the Fiscalía General del Estado. It is the official count of the offense of femicide (tier primary), narrower than the total of violent deaths of women surveyed by civil society observatories.",
    methodology_pt: "O CNIG compila a série de femicídios tipificados (delito de femicídio, Art. 141 do COIP) a partir dos registros do Consejo de la Judicatura e da Fiscalía General del Estado. É a contagem oficial do delito de femicídio (tier primary), mais restrita que o total de mortes violentas de mulheres levantado por observatórios civis.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "CNIG",
    full: "Consejo Nacional para la Igualdad de Género · Ecuador",
    agency: "Consejo Nacional para la Igualdad de Género (con datos del Consejo de la Judicatura / Fiscalía) · Ecuador",
    jurisdiction: "Ecuador",
    url_root: "https://www.igualdadgenero.gob.ec",
    cadence: "Anual.",
    methodology:
      "El CNIG compila la serie de femicidios tipificados (delito de femicidio, Art. 141 del COIP) a partir de los registros del Consejo de la Judicatura y la Fiscalía General del Estado. Es el conteo oficial del delito de femicidio (tier primary), más restringido que el total de muertes violentas de mujeres relevado por observatorios civiles.",
    tier: "primary",
  },
  FGN_CO: {
    key: "FGN_CO", acronym: "FGN",
    methodology_en: "Count of distinct victims of consummated feminicide as legally defined under Art. 104A of the Penal Code (Ley 1761 of 2015, 'Ley Rosa Elvira Cely'), derived from the official judicial microdata of the Fiscalía (SPOA, the 'Víctimas Fiscalía' dataset on datos.gov.co). It is feminicide in the strict legal sense, distinct from the homicide of women reported by Medicina Legal/Forensis (which does not classify gender-based motive) and from the broad counts of civil society observatories. Official judicial source (tier primary).",
    methodology_pt: "Contagem de vítimas distintas de feminicídio consumado tipificado sob o Art. 104A do Código Penal (Ley 1761 de 2015, 'Ley Rosa Elvira Cely'), derivada do microdado judicial oficial da Fiscalía (SPOA, conjunto 'Víctimas Fiscalía' em datos.gov.co). É o feminicídio em sentido jurídico estrito, distinto do homicídio de mulheres de Medicina Legal/Forensis (que não classifica motivação de gênero) e das contagens amplas de observatórios civis. Fonte judicial oficial (tier primary).",
    cadence_en: "Continuous (SPOA microdata on datos.gov.co).",
    cadence_pt: "Contínua (microdado SPOA em datos.gov.co).",
    full: "Fiscalía General de la Nación · Colombia (registro SPOA, datos abiertos 'Víctimas Fiscalía')",
    agency: "Fiscalía General de la Nación · Colombia",
    jurisdiction: "Colombia",
    url_root: "https://www.fiscalia.gov.co",
    cadence: "Continua (microdato SPOA en datos.gov.co).",
    methodology:
      "Conteo de víctimas distintas de feminicidio consumado tipificado bajo el Art. 104A del Código Penal (Ley 1761 de 2015, 'Ley Rosa Elvira Cely'), derivado del microdato judicial oficial de la Fiscalía (SPOA, conjunto 'Víctimas Fiscalía' en datos.gov.co). Es el feminicidio en sentido jurídico estricto, distinto del homicidio de mujeres de Medicina Legal/Forensis (que no clasifica móvil de género) y de los conteos amplios de observatorios civiles. Fuente judicial oficial (tier primary).",
    tier: "primary",
  },
  FGE_BO: {
    key: "FGE_BO", acronym: "FGE",
    methodology_en: "Official count of feminicide cases recorded by the Fiscalía Especializada en Delitos contra la Vida, in accordance with the definition in Ley N° 348 (CP art. 252 bis). Annual end-of-term totals from the Bolivian Ministerio Público (tier primary).",
    methodology_pt: "Contagem oficial de casos de feminicídio registrados pela Fiscalía Especializada en Delitos contra la Vida, conforme a tipificação da Ley N° 348 (CP art. 252 bis). Totais anuais de encerramento de gestão do Ministerio Público boliviano (tier primary).",
    cadence_en: "Annual (end-of-term report).",
    cadence_pt: "Anual (balanço de gestão).",
    full: "Fiscalía General del Estado · Bolivia (Ministerio Público)",
    agency: "Fiscalía General del Estado · Bolivia",
    jurisdiction: "Bolivia",
    url_root: "https://www.fiscalia.gob.bo",
    cadence: "Anual (balance de gestión).",
    methodology:
      "Conteo oficial de casos de feminicidio registrados por la Fiscalía Especializada en Delitos contra la Vida, conforme a la tipificación de la Ley N° 348 (CP art. 252 bis). Totales anuales de cierre de gestión del Ministerio Público boliviano (tier primary).",
    tier: "primary",
  },
  MMUJER_PY: {
    key: "MMUJER_PY", acronym: "MinMujer",
    methodology_en: "Official count of feminicides compiled by the Ministerio de la Mujer of Paraguay from the records of the Policía Nacional and the Ministerio Público, in accordance with the definition of feminicide (Ley 5777/2016). Official government source (tier primary).",
    methodology_pt: "Contagem oficial de feminicídios compilada pelo Ministerio de la Mujer do Paraguai a partir de registros da Policía Nacional e do Ministerio Público, conforme a tipificação do feminicídio (Ley 5777/2016). Fonte governamental oficial (tier primary).",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    full: "Ministerio de la Mujer · Paraguay (Observatorio / datos nacionales de violencia)",
    agency: "Ministerio de la Mujer · Paraguay",
    jurisdiction: "Paraguay",
    url_root: "https://mujer.gov.py",
    cadence: "Anual.",
    methodology:
      "Conteo oficial de feminicidios compilado por el Ministerio de la Mujer del Paraguay a partir de registros de la Policía Nacional y el Ministerio Público, conforme a la tipificación del feminicidio (Ley 5777/2016). Fuente gubernamental oficial (tier primary).",
    tier: "primary",
  },
  FGR_SV: {
    key: "FGR_SV", acronym: "FGR",
    methodology_en: "Official count of the offense of feminicide (Art. 45 of the Special Comprehensive Law for a Life Free of Violence for Women, LEIV) recorded by the Fiscalía General de la República. Official judicial source (tier primary); distinct from the total number of homicides of women.",
    methodology_pt: "Contagem oficial do crime de feminicídio (Art. 45 da Ley Especial Integral para una Vida Libre de Violencia para las Mujeres, LEIV) registrado pela Fiscalía General de la República. Fonte judicial oficial (tier primary); distinta do total de homicídios de mulheres.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    full: "Fiscalía General de la República · El Salvador",
    agency: "Fiscalía General de la República · El Salvador",
    jurisdiction: "El Salvador",
    url_root: "https://www.fiscalia.gob.sv",
    cadence: "Anual.",
    methodology:
      "Conteo oficial del delito de feminicidio (Art. 45 de la Ley Especial Integral para una Vida Libre de Violencia para las Mujeres, LEIV) registrado por la Fiscalía General de la República. Fuente judicial oficial (tier primary); distinta del total de homicidios de mujeres.",
    tier: "primary",
  },
  OVG_PJ_CR: {
    key: "OVG_PJ_CR", acronym: "OVG-PJ",
    methodology_en: "Official count of femicides recorded by the Observatorio de Violencia de Género of the Poder Judicial of Costa Rica, in accordance with the Ley de Penalización de la Violencia contra las Mujeres and the broadened concept of femicide. Official judicial source (tier primary).",
    methodology_pt: "Contagem oficial de femicídios registrados pelo Observatorio de Violencia de Género do Poder Judicial da Costa Rica, conforme a Ley de Penalización de la Violencia contra las Mujeres e o conceito ampliado de femicídio. Fonte judicial oficial (tier primary).",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    full: "Observatorio de Violencia de Género contra las Mujeres y Acceso a la Justicia · Poder Judicial, Costa Rica",
    agency: "Poder Judicial (Observatorio de Violencia de Género) · Costa Rica",
    jurisdiction: "Costa Rica",
    url_root: "https://observatoriodegenero.poder-judicial.go.cr",
    cadence: "Anual.",
    methodology:
      "Conteo oficial de femicidios registrados por el Observatorio de Violencia de Género del Poder Judicial de Costa Rica, conforme a la Ley de Penalización de la Violencia contra las Mujeres y al concepto ampliado de femicidio. Fuente judicial oficial (tier primary).",
    tier: "primary",
  },
  UTOPIX_VE: {
    key: "UTOPIX_VE", acronym: "Utopix",
    methodology_en: "Monitoring of femicides in Venezuela based on press tracking and records, maintained by the feminist organization Utopix. It is NOT a governmental source: the Venezuelan State does not publish an official register of femicides, so Utopix is the de facto national reference, widely cited (incl. UN Women). Tier secondary (civil society); explicitly labeled as unofficial.",
    methodology_pt: "Monitoramento de femicídios da Venezuela baseado no acompanhamento da imprensa e em registros, mantido pela organização feminista Utopix. NÃO é uma fonte governamental: o Estado venezuelano não publica um registro oficial de femicídios, de modo que a Utopix é a referência nacional de facto, amplamente citada (incl. ONU Mulheres). Tier secondary (sociedade civil); rotulada explicitamente como não oficial.",
    cadence_en: "Annual / monthly (press monitoring).",
    cadence_pt: "Anual / mensal (monitoramento da imprensa).",
    full: "Utopix · Monitor de femicidios de Venezuela (organización de la sociedad civil)",
    agency: "Utopix (sociedad civil) · Venezuela",
    jurisdiction: "Venezuela",
    url_root: "https://utopix.cc",
    cadence: "Anual / mensual (monitoreo de prensa).",
    methodology:
      "Monitoreo de femicidios de Venezuela basado en seguimiento de prensa y registros, mantenido por la organización feminista Utopix. NO es una fuente gubernamental: el Estado venezolano no publica un registro oficial de femicidios, por lo que Utopix es la referencia nacional de facto, ampliamente citada (incl. ONU Mujeres). Tier secondary (sociedad civil); se etiqueta explícitamente como no oficial.",
    tier: "secondary",
  },
  ONE_DO: {
    key: "ONE_DO", acronym: "ONE",
    methodology_en: "Official count of feminicides (all categories: intimate, non-intimate, familial, by connection, among others; Table 1.4 of the Compendio) compiled by the ONE from records of the Policía Nacional and the CADSECI. Official statistical source (tier primary).",
    methodology_pt: "Contagem oficial de feminicídios (todas as categorias: íntimo, não íntimo, familiar, por conexão, entre outras; Quadro 1.4 do Compendio) compilada pela ONE a partir de registros da Policía Nacional e do CADSECI. Fonte estatística oficial (tier primary).",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    full: "Oficina Nacional de Estadística · República Dominicana (Compendio de mujeres fallecidas en condiciones de violencia)",
    agency: "Oficina Nacional de Estadística (ONE) · República Dominicana",
    jurisdiction: "República Dominicana",
    url_root: "https://www.one.gob.do",
    cadence: "Anual.",
    methodology:
      "Conteo oficial de feminicidios (todas las categorías: íntimo, no íntimo, familiar, por conexión, entre otras; Cuadro 1.4 del Compendio) compilado por la ONE a partir de registros de la Policía Nacional y el CADSECI. Fuente estadística oficial (tier primary).",
    tier: "primary",
  },
  PGN_PA: {
    key: "PGN_PA", acronym: "MP-PA",
    methodology_en: "Official count of consummated statutory feminicides (Ley 82 de 2013) published by the Ministerio Público of Panama on the national open-data portal. Official judicial source (tier primary); distinct from the total number of violent deaths of women.",
    methodology_pt: "Contagem oficial de feminicídios consumados tipificados (Ley 82 de 2013) publicada pelo Ministerio Público do Panamá no portal nacional de dados abertos. Fonte judicial oficial (tier primary); distinta do total de mortes violentas de mulheres.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    full: "Ministerio Público / Procuraduría General de la Nación · Panamá (datos abiertos de femicidio)",
    agency: "Ministerio Público · Panamá",
    jurisdiction: "Panamá",
    url_root: "https://www.datosabiertos.gob.pa",
    cadence: "Anual.",
    methodology:
      "Conteo oficial de femicidios consumados tipificados (Ley 82 de 2013) publicado por el Ministerio Público de Panamá en el portal nacional de datos abiertos. Fuente judicial oficial (tier primary); distinta del total de muertes violentas de mujeres.",
    tier: "primary",
  },
  BCCH: {
    key: "BCCH",
    methodology_en: "The Banco Central de Chile publishes the national accounts (real GDP) and official macroeconomic statistics in its Base de Datos Estadísticos and Cuentas Nacionales documents. Primary source for Chile's national accounts.",
    methodology_pt: "O Banco Central de Chile publica as contas nacionais (PIB real) e estatísticas macroeconômicas oficiais em sua Base de Datos Estadísticos e nos documentos de Cuentas Nacionales. Fonte primária das contas nacionais do Chile.",
    cadence_en: "Quarterly to annual.",
    cadence_pt: "Trimestral a anual.",
    acronym: "BCCh",
    full: "Banco Central de Chile",
    agency: "Banco Central de Chile · Cuentas Nacionales",
    jurisdiction: "Chile",
    url_root: "https://www.bcentral.cl",
    cadence: "Trimestral a anual.",
    methodology:
      "El Banco Central de Chile publica las cuentas nacionales (PIB real) y estadísticas macroeconómicas oficiales en su Base de Datos Estadísticos y documentos de Cuentas Nacionales. Fuente primaria de cuentas nacionales de Chile.",
    tier: "primary",
  },
  MDS_CL: {
    key: "MDS_CL",
    methodology_en: "The Ministerio de Desarrollo Social y Familia conducts the Encuesta CASEN and publishes Chile's official series for income poverty, multidimensional poverty and the Gini coefficient. It is the official governmental producer of Chile's poverty measurement (the poverty-line methodology follows CEPAL criteria applied to the national microdata).",
    methodology_pt: "O Ministerio de Desarrollo Social y Familia realiza a Encuesta CASEN e publica as séries oficiais de pobreza por renda, pobreza multidimensional e coeficiente de Gini do Chile. É o produtor governamental oficial da medição de pobreza chilena (a metodologia das linhas de pobreza segue critérios da CEPAL aplicados aos microdados nacionais).",
    cadence_en: "Biennial/triennial (Encuesta CASEN).",
    cadence_pt: "Bienal/trienal (Encuesta CASEN).",
    acronym: "MDSF",
    full: "Ministerio de Desarrollo Social y Familia · Encuesta CASEN",
    agency: "Ministerio de Desarrollo Social y Familia (Observatorio Social)",
    jurisdiction: "Chile",
    url_root: "https://observatorio.ministeriodesarrollosocial.gob.cl",
    cadence: "Bienal/trienal (Encuesta CASEN).",
    methodology:
      "El Ministerio de Desarrollo Social y Familia levanta la Encuesta CASEN y publica las series oficiales de pobreza por ingresos, pobreza multidimensional y coeficiente de Gini de Chile. Es el productor gubernamental oficial de la medición de pobreza chilena (la metodología de líneas sigue criterios CEPAL aplicados a los microdatos nacionales).",
    tier: "primary",
  },
  CEAD: {
    key: "CEAD",
    methodology_en: "The Subsecretaría de Prevención del Delito, through the Centro para la Prevención de Homicidios y Delitos Violentos, publishes the national homicide rate per 100,000 inhabitants in its Informe de víctimas de homicidio consumado. Official governmental source for homicides in Chile.",
    methodology_pt: "A Subsecretaría de Prevención del Delito, por meio do Centro para la Prevención de Homicidios y Delitos Violentos, publica a taxa nacional de homicídios por 100.000 habitantes em seu Informe de víctimas de homicidio consumado. Fonte governamental oficial de homicídios do Chile.",
    cadence_en: "Annual (Informe de víctimas de homicidio).",
    cadence_pt: "Anual (Informe de víctimas de homicidio).",
    acronym: "CEAD",
    full: "Centro de Estudios y Análisis del Delito / Subsecretaría de Prevención del Delito",
    agency: "Subsecretaría de Prevención del Delito (Centro para la Prevención de Homicidios)",
    jurisdiction: "Chile",
    url_root: "https://prevenciondehomicidios.cl",
    cadence: "Anual (Informe de víctimas de homicidio).",
    methodology:
      "La Subsecretaría de Prevención del Delito, a través del Centro para la Prevención de Homicidios y Delitos Violentos, publica la tasa nacional de homicidios por 100 000 habitantes en su Informe de víctimas de homicidio consumado. Fuente gubernamental oficial de homicidios de Chile.",
    tier: "primary",
  },
  INEC_CR: {
    key: "INEC_CR",
    methodology_en: "The INEC of Costa Rica conducts the Encuesta Nacional de Hogares (ENAHO) and publishes the official series for monetary poverty (poverty line), multidimensional poverty and the Gini coefficient. Official statistical producer of Costa Rica.",
    methodology_pt: "O INEC da Costa Rica realiza a Encuesta Nacional de Hogares (ENAHO) e publica as séries oficiais de pobreza monetária (linha de pobreza), pobreza multidimensional e coeficiente de Gini. Produtor estatístico oficial da Costa Rica.",
    cadence_en: "Annual (ENAHO).",
    cadence_pt: "Anual (ENAHO).",
    acronym: "INEC CR",
    full: "Instituto Nacional de Estadística y Censos (Costa Rica)",
    agency: "Instituto Nacional de Estadística y Censos · Encuesta Nacional de Hogares (ENAHO)",
    jurisdiction: "Costa Rica",
    url_root: "https://inec.cr",
    cadence: "Anual (ENAHO).",
    methodology:
      "El INEC de Costa Rica levanta la Encuesta Nacional de Hogares (ENAHO) y publica las series oficiales de pobreza monetaria (línea de pobreza), pobreza multidimensional y coeficiente de Gini. Productor estadístico oficial de Costa Rica.",
    tier: "primary",
  },
  BCCR: {
    key: "BCCR",
    methodology_en: "The Banco Central de Costa Rica publishes the national accounts (real GDP) and the CPI in its Informe de Política Monetaria and its economic indicators database. Primary macroeconomic source for Costa Rica.",
    methodology_pt: "O Banco Central de Costa Rica publica as contas nacionais (PIB real) e o IPC em seu Informe de Política Monetaria e em sua base de indicadores econômicos. Fonte primária macroeconômica da Costa Rica.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "BCCR",
    full: "Banco Central de Costa Rica",
    agency: "Banco Central de Costa Rica",
    jurisdiction: "Costa Rica",
    url_root: "https://www.bccr.fi.cr",
    cadence: "Mensual a anual.",
    methodology:
      "El Banco Central de Costa Rica publica las cuentas nacionales (PIB real) y el IPC en su Informe de Política Monetaria y su base de indicadores económicos. Fuente primaria macroeconómica de Costa Rica.",
    tier: "primary",
  },
  OIJ: {
    key: "OIJ",
    methodology_en: "The Organismo de Investigación Judicial of the Poder Judicial of Costa Rica publishes the official series of intentional homicides and the rate per 100,000 inhabitants in its yearbooks and statistical reports. Official governmental source for homicides in Costa Rica.",
    methodology_pt: "O Organismo de Investigación Judicial do Poder Judicial da Costa Rica publica a série oficial de homicídios dolosos e a taxa por 100.000 habitantes em seus anuários e relatórios estatísticos. Fonte governamental oficial de homicídios da Costa Rica.",
    cadence_en: "Annual (yearbook of intentional homicides).",
    cadence_pt: "Anual (anuário de homicídios dolosos).",
    acronym: "OIJ",
    full: "Organismo de Investigación Judicial · Poder Judicial (Costa Rica)",
    agency: "Organismo de Investigación Judicial / Poder Judicial",
    jurisdiction: "Costa Rica",
    url_root: "https://www.poder-judicial.go.cr",
    cadence: "Anual (anuario de homicidios dolosos).",
    methodology:
      "El Organismo de Investigación Judicial del Poder Judicial de Costa Rica publica la serie oficial de homicidios dolosos y la tasa por 100 000 habitantes en sus anuarios y reportes estadísticos. Fuente gubernamental oficial de homicidios de Costa Rica.",
    tier: "primary",
  },
  SNIC: {
    key: "SNIC",
    methodology_en: "The SNIC, managed by the Dirección Nacional de Estadística Criminal of the Ministerio de Seguridad, publishes the national intentional homicide rate (victims per 100,000 inhabitants) in machine-readable series at datos.gob.ar. It is Argentina's official government source for criminal statistics.",
    methodology_pt: "O SNIC, gerido pela Dirección Nacional de Estadística Criminal do Ministerio de Seguridad, publica a taxa nacional de homicídios dolosos (vítimas por 100.000 habitantes) em séries machine-readable em datos.gob.ar. É a fonte governamental oficial de estatística criminal da Argentina.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "SNIC",
    full: "Sistema Nacional de Información Criminal",
    agency: "Dirección Nacional de Estadística Criminal, Ministerio de Seguridad de la Nación",
    jurisdiction: "Argentina",
    url_root: "https://www.argentina.gob.ar/seguridad/estadisticascriminales",
    cadence: "Anual.",
    methodology:
      "El SNIC, gestionado por la Dirección Nacional de Estadística Criminal del Ministerio de Seguridad, publica la tasa nacional de homicidios dolosos (víctimas por 100 000 habitantes) en series machine-readable en datos.gob.ar. Fuente gubernamental oficial de estadística criminal de Argentina.",
    tier: "primary",
  },
  MI_UY: {
    key: "MI_UY",
    methodology_en: "Uruguay's Ministerio del Interior, through the Área de Estadística y Criminología Aplicada (AECA), publishes the Anuario with the national homicide series and the rate per 100,000 inhabitants. It is Uruguay's official government source for homicides.",
    methodology_pt: "O Ministerio del Interior do Uruguai, por meio do Área de Estadística y Criminología Aplicada (AECA), publica o Anuario com a série nacional de homicídios e a taxa por 100.000 habitantes. É a fonte governamental oficial de homicídios do Uruguai.",
    cadence_en: "Annual (AECA Anuario).",
    cadence_pt: "Anual (Anuario AECA).",
    acronym: "MI-AECA",
    full: "Ministerio del Interior · AECA (Uruguay)",
    agency: "Ministerio del Interior, Área de Estadística y Criminología Aplicada (AECA)",
    jurisdiction: "Uruguay",
    url_root: "https://www.gub.uy/ministerio-interior",
    cadence: "Anual (Anuario AECA).",
    methodology:
      "El Ministerio del Interior de Uruguay, a través del Área de Estadística y Criminología Aplicada (AECA), publica el Anuario con la serie nacional de homicidios y la tasa por 100 000 habitantes. Fuente gubernamental oficial de homicidios de Uruguay.",
    tier: "primary",
  },
  BCE: {
    key: "BCE",
    methodology_en: "The Banco Central del Ecuador publishes the national accounts (real GDP, 2018 base year) and official macroeconomic statistics in its bulletins and press releases. It is the primary source for Ecuador's national accounts.",
    methodology_pt: "O Banco Central del Ecuador publica as contas nacionais (PIB real, base 2018) e estatísticas macroeconômicas oficiais em seus boletins e comunicados. É a fonte primária das contas nacionais do Equador.",
    cadence_en: "Quarterly to annual.",
    cadence_pt: "Trimestral a anual.",
    acronym: "BCE",
    full: "Banco Central del Ecuador",
    agency: "Banco Central del Ecuador · Cuentas Nacionales",
    jurisdiction: "Ecuador",
    url_root: "https://www.bce.fin.ec",
    cadence: "Trimestral a anual.",
    methodology:
      "El Banco Central del Ecuador publica las cuentas nacionales (PIB real, base 2018) y estadísticas macroeconómicas oficiales en sus boletines y comunicados. Fuente primaria de cuentas nacionales de Ecuador.",
    tier: "primary",
  },
  PNC_SV: {
    key: "PNC_SV",
    methodology_en: "El Salvador's Policía Nacional Civil publishes the national homicide rate per 100,000 inhabitants in its official year-end press releases. It is the official government source; the counting criterion excludes deaths of alleged gang members in confrontations (series not directly comparable with the pre-2019 one).",
    methodology_pt: "A Policía Nacional Civil de El Salvador publica a taxa nacional de homicídios por 100.000 habitantes em seus comunicados oficiais de fechamento de ano. É a fonte governamental oficial; o critério de contagem exclui mortes de supostos membros de gangues em confrontos (série não comparável diretamente com a anterior a 2019).",
    cadence_en: "Annual (year-end press releases).",
    cadence_pt: "Anual (comunicados de fechamento).",
    acronym: "PNC",
    full: "Policía Nacional Civil (El Salvador)",
    agency: "Policía Nacional Civil",
    jurisdiction: "El Salvador",
    url_root: "https://www.pnc.gob.sv",
    cadence: "Anual (comunicados de cierre).",
    methodology:
      "La Policía Nacional Civil de El Salvador publica la tasa nacional de homicidios por 100 000 habitantes en sus comunicados oficiales de cierre de año. Fuente gubernamental oficial; el criterio de conteo excluye muertes de presuntos pandilleros en enfrentamientos (serie no comparable directamente con la pre-2019).",
    tier: "primary",
  },
  BCR_SV: {
    key: "BCR_SV",
    methodology_en: "El Salvador's Banco Central de Reserva publishes the Encuesta de Hogares de Propósitos Múltiples (EHPM) result PDFs (unemployment, monetary and multidimensional poverty) and macro series. Futuros transcribes annual prints from the documental PDF URLs (text-extractable as of 2026-09). The Livewire portal (estadisticas.bcr.gob.sv) remains JS-gated for CSV export.",
    methodology_pt: "O Banco Central de Reserva de El Salvador publica os PDFs de resultados da EHPM (desemprego, pobreza monetária e multidimensional) e séries macro. A Futuros transcreve prints anuais dos URLs documentais (extraíveis por texto desde 2026-09). O portal Livewire permanece bloqueado para export CSV.",
    cadence_en: "Annual (EHPM) to monthly (CPI portal).",
    cadence_pt: "Anual (EHPM) a mensal (portal IPC).",
    acronym: "BCR",
    full: "Banco Central de Reserva de El Salvador",
    agency: "Banco Central de Reserva de El Salvador",
    jurisdiction: "El Salvador",
    url_root: "https://www.bcr.gob.sv",
    cadence: "Anual (EHPM) a mensual (portal IPC).",
    methodology:
      "El Banco Central de Reserva de El Salvador publica los PDF de resultados de la EHPM (desempleo, pobreza monetaria y multidimensional) y series macro. Futuros transcribe prints anuales desde las URLs documentales (extraíbles por texto desde 2026-09). El portal Livewire (estadisticas.bcr.gob.sv) sigue gated para export CSV.",
    tier: "primary",
  },
  // ── Fiscal & external-sector: treasuries, finance ministries, central banks ──
  // Public debt, fiscal balance, international reserves and current-account series
  // (web-retrieved + verified 2026-06-14/15, deep-linked to a specific record).
  STN: {
    key: "STN",
    methodology_en: "The Secretaria do Tesouro Nacional (STN), of the Ministério da Fazenda, publishes the Resultado do Tesouro Nacional with the primary balance of Brazil's central government. It is the reference fiscal source of the Brazilian federal government.",
    methodology_pt: "A Secretaria do Tesouro Nacional (STN), do Ministério da Fazenda, publica o Resultado do Tesouro Nacional com o resultado primário do governo central do Brasil. É a fonte fiscal de referência do governo federal brasileiro.",
    cadence_en: "Monthly to annual (Resultado do Tesouro Nacional).",
    cadence_pt: "Mensal a anual (Resultado do Tesouro Nacional).",
    acronym: "STN",
    full: "Secretaria do Tesouro Nacional (Ministério da Fazenda)",
    agency: "Secretaria do Tesouro Nacional",
    jurisdiction: "Brasil",
    url_root: "https://www.gov.br/tesouronacional",
    cadence: "Mensual a anual (Resultado do Tesouro Nacional).",
    methodology:
      "La Secretaria do Tesouro Nacional (STN), del Ministério da Fazenda, publica el Resultado do Tesouro Nacional con el resultado primario del gobierno central de Brasil. Fuente fiscal de referencia del gobierno federal brasileño.",
    tier: "primary",
  },
  SHCP: {
    key: "SHCP",
    methodology_en: "The SHCP publishes the Informes sobre las Finanzas Públicas with the Saldo Histórico de los Requerimientos Financieros del Sector Público (SHRFSP, the official broad debt metric) and the Requerimientos Financieros del Sector Público (RFSP, the fiscal balance). It is Mexico's official fiscal source.",
    methodology_pt: "A SHCP publica os Informes sobre las Finanzas Públicas com o Saldo Histórico de los Requerimientos Financieros del Sector Público (SHRFSP, métrica oficial de dívida ampla) e os Requerimientos Financieros del Sector Público (RFSP, resultado fiscal). É a fonte fiscal oficial do México.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "SHCP",
    full: "Secretaría de Hacienda y Crédito Público · Finanzas Públicas",
    agency: "Secretaría de Hacienda y Crédito Público (SHCP)",
    jurisdiction: "México",
    url_root: "https://www.finanzaspublicas.hacienda.gob.mx",
    cadence: "Mensual a anual.",
    methodology:
      "La SHCP publica los Informes sobre las Finanzas Públicas con el Saldo Histórico de los Requerimientos Financieros del Sector Público (SHRFSP, métrica oficial de deuda amplia) y los Requerimientos Financieros del Sector Público (RFSP, balance fiscal). Fuente fiscal oficial de México.",
    tier: "primary",
  },
  MSAL_AR: {
    key: "MSAL_AR",
    methodology_en: "Argentina's Ministerio de Salud (Dirección de Estadísticas e Información en Salud, DEIS) publishes Estadísticas vitales: births, deaths, infant mortality by jurisdiction, and maternal mortality. It is the official vital-registration source for Argentine health baselines.",
    methodology_pt: "O Ministerio de Salud da Argentina (Dirección de Estadísticas e Información en Salud, DEIS) publica as Estadísticas vitales: nascimentos, óbitos, mortalidade infantil por jurisdição e mortalidade materna. É a fonte oficial de registro vital para linhas de base sanitárias argentinas.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "MSAL",
    full: "Ministerio de Salud · DEIS (Estadísticas vitales, Argentina)",
    agency: "Ministerio de Salud / DEIS",
    jurisdiction: "Argentina",
    url_root: "https://www.argentina.gob.ar/salud",
    cadence: "Anual.",
    methodology:
      "El Ministerio de Salud de Argentina (Dirección de Estadísticas e Información en Salud, DEIS) publica Estadísticas vitales: nacimientos, defunciones, mortalidad infantil por jurisdicción y mortalidad materna. Fuente oficial de registro vital para líneas base sanitarias argentinas.",
    tier: "primary",
  },
  MECON_AR: {
    key: "MECON_AR",
    methodology_en: "Argentina's Ministerio de Economía (Secretaría de Finanzas / Secretaría de Hacienda) publishes the result of the Sector Público Nacional (primary and overall balance, % of GDP) and the monthly public debt bulletin. It is Argentina's official fiscal source.",
    methodology_pt: "O Ministerio de Economía da Argentina (Secretaría de Finanzas / Secretaría de Hacienda) publica o resultado do Sector Público Nacional (resultado primário e financeiro, % do PIB) e o boletim mensal de dívida pública. É a fonte fiscal oficial da Argentina.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "MECON",
    full: "Ministerio de Economía · Secretaría de Finanzas (Argentina)",
    agency: "Ministerio de Economía / Secretaría de Finanzas",
    jurisdiction: "Argentina",
    url_root: "https://www.argentina.gob.ar/economia",
    cadence: "Mensual a anual.",
    methodology:
      "El Ministerio de Economía de Argentina (Secretaría de Finanzas / Secretaría de Hacienda) publica el resultado del Sector Público Nacional (resultado primario y financiero, % del PBI) y el Boletín mensual de deuda pública. Fuente fiscal oficial de Argentina.",
    tier: "primary",
  },
  DIPRES: {
    key: "DIPRES",
    methodology_en: "The Dirección de Presupuestos (DIPRES) of Chile's Ministerio de Hacienda publishes the Estadísticas de las Finanzas Públicas: gross central government debt and the actual/structural balance (% of GDP). It is Chile's official fiscal source.",
    methodology_pt: "A Dirección de Presupuestos (DIPRES) do Ministerio de Hacienda do Chile publica as Estadísticas de las Finanzas Públicas: dívida bruta do governo central e resultado efetivo/estrutural (% do PIB). É a fonte fiscal oficial do Chile.",
    cadence_en: "Quarterly to annual.",
    cadence_pt: "Trimestral a anual.",
    acronym: "DIPRES",
    full: "Dirección de Presupuestos (Ministerio de Hacienda, Chile)",
    agency: "Dirección de Presupuestos (DIPRES)",
    jurisdiction: "Chile",
    url_root: "https://www.dipres.gob.cl",
    cadence: "Trimestral a anual.",
    methodology:
      "La Dirección de Presupuestos (DIPRES) del Ministerio de Hacienda de Chile publica las Estadísticas de las Finanzas Públicas: deuda bruta del gobierno central y balance efectivo/estructural (% del PIB). Fuente fiscal oficial de Chile.",
    tier: "primary",
  },
  MHCP_CO: {
    key: "MHCP_CO",
    methodology_en: "Colombia's Ministerio de Hacienda y Crédito Público publishes, in the Marco Fiscal de Mediano Plazo, the fiscal balance and the debt of the Gobierno Nacional Central (% of GDP). It is Colombia's official fiscal source.",
    methodology_pt: "O Ministerio de Hacienda y Crédito Público da Colômbia publica, no Marco Fiscal de Mediano Plazo, o resultado fiscal e a dívida do Gobierno Nacional Central (% do PIB). É a fonte fiscal oficial da Colômbia.",
    cadence_en: "Annual (Marco Fiscal de Mediano Plazo).",
    cadence_pt: "Anual (Marco Fiscal de Mediano Plazo).",
    acronym: "MinHacienda",
    full: "Ministerio de Hacienda y Crédito Público (Colombia)",
    agency: "Ministerio de Hacienda y Crédito Público · Dirección General de Política Macroeconómica",
    jurisdiction: "Colombia",
    url_root: "https://www.minhacienda.gov.co",
    cadence: "Anual (Marco Fiscal de Mediano Plazo).",
    methodology:
      "El Ministerio de Hacienda y Crédito Público de Colombia publica en el Marco Fiscal de Mediano Plazo el balance fiscal y la deuda del Gobierno Nacional Central (% del PIB). Fuente fiscal oficial de Colombia.",
    tier: "primary",
  },
  BANREP: {
    key: "BANREP",
    methodology_en: "The Banco de la República (Colombia's central bank) publishes the balance of payments (current account, % of GDP) and international reserves in its Boletín de Indicadores Económicos. It is the primary source for Colombia's external sector.",
    methodology_pt: "O Banco de la República (banco central da Colômbia) publica o balanço de pagamentos (conta corrente, % do PIB) e as reservas internacionais em seu Boletín de Indicadores Económicos. É a fonte primária do setor externo colombiano.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "BanRep",
    full: "Banco de la República (Colombia)",
    agency: "Banco de la República",
    jurisdiction: "Colombia",
    url_root: "https://www.banrep.gov.co",
    cadence: "Mensual a anual.",
    methodology:
      "El Banco de la República (banco central de Colombia) publica la balanza de pagos (cuenta corriente, % del PIB) y las reservas internacionales en su Boletín de Indicadores Económicos. Fuente primaria del sector externo colombiano.",
    tier: "primary",
  },
  BCU: {
    key: "BCU",
    methodology_en: "The Banco Central del Uruguay publishes the national accounts (real GDP), the balance of payments (current account) and international reserves. It is the primary source for Uruguay's macroeconomics and external sector.",
    methodology_pt: "O Banco Central del Uruguay publica as contas nacionais (PIB real), o balanço de pagamentos (conta corrente) e as reservas internacionais. É a fonte primária macroeconômica e do setor externo do Uruguai.",
    cadence_en: "Quarterly to annual.",
    cadence_pt: "Trimestral a anual.",
    acronym: "BCU",
    full: "Banco Central del Uruguay",
    agency: "Banco Central del Uruguay",
    jurisdiction: "Uruguay",
    url_root: "https://www.bcu.gub.uy",
    cadence: "Trimestral a anual.",
    methodology:
      "El Banco Central del Uruguay publica las cuentas nacionales (PIB real), la balanza de pagos (cuenta corriente) y las reservas internacionales. Fuente primaria macroeconómica y del sector externo de Uruguay.",
    tier: "primary",
  },
  // ── External financing & trade: remittances, FDI, exports/imports ──
  CREDPUB_DO: {
    key: "CREDPUB_DO",
    methodology_en: "The Dirección General de Crédito Público publishes the official public-debt series (consolidated SPNF + Central Bank, and of the Non-Financial Public Sector) of the Dominican Republic, in downloadable files. National authority for debt statistics.",
    methodology_pt: "A Dirección General de Crédito Público publica a série oficial de dívida pública (consolidada SPNF + Banco Central, e do Setor Público Não Financeiro) da República Dominicana, em arquivos para download. Autoridade nacional da estatística de dívida.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "Crédito Público",
    full: "Dirección General de Crédito Público · Ministerio de Hacienda y Economía (RD)",
    agency: "Dirección General de Crédito Público (Ministerio de Hacienda y Economía)",
    jurisdiction: "República Dominicana",
    url_root: "https://www.creditopublico.gob.do",
    cadence: "Mensual a anual.",
    methodology:
      "La Dirección General de Crédito Público publica la serie oficial de deuda pública (consolidada SPNF + Banco Central, y del Sector Público No Financiero) de la República Dominicana, en archivos descargables. Autoridad nacional de la estadística de deuda.",
    tier: "primary",
  },
  BCN: {
    key: "BCN",
    methodology_en: "The Banco Central de Nicaragua publishes the national accounts (real GDP), family remittances, foreign direct investment, exports and international reserves in its Annual Report and balance-of-payments reports. Primary macroeconomic and external-sector source for Nicaragua.",
    methodology_pt: "O Banco Central de Nicaragua publica as contas nacionais (PIB real), as remessas familiares, o investimento estrangeiro direto, as exportações e as reservas internacionais em seu Informe Anual e informes de balanço de pagamentos. Fonte primária macroeconômica e do setor externo da Nicarágua.",
    cadence_en: "Quarterly to annual (Annual Report / balance-of-payments reports).",
    cadence_pt: "Trimestral a anual (Informe Anual / informes de balanço de pagamentos).",
    acronym: "BCN",
    full: "Banco Central de Nicaragua",
    agency: "Banco Central de Nicaragua",
    jurisdiction: "Nicaragua",
    url_root: "https://www.bcn.gob.ni",
    cadence: "Trimestral a anual (Informe Anual / informes de balanza de pagos).",
    methodology:
      "El Banco Central de Nicaragua publica las cuentas nacionales (PIB real), las remesas familiares, la inversión extranjera directa, las exportaciones y las reservas internacionales en su Informe Anual e informes de balanza de pagos. Fuente primaria macroeconómica y del sector externo de Nicaragua.",
    tier: "primary",
  },
  SE_MX: {
    key: "SE_MX",
    methodology_en: "The Secretaría de Economía of Mexico, through the Registro Nacional de Inversiones Extranjeras (RNIE), publishes the country's official foreign direct investment (FDI) flow series. Official producer of Mexican FDI statistics.",
    methodology_pt: "A Secretaría de Economía do México, por meio do Registro Nacional de Inversiones Extranjeras (RNIE), publica a série oficial de fluxos de investimento estrangeiro direto (IED) do país. Produtor oficial da estatística de IED mexicana.",
    cadence_en: "Quarterly to annual.",
    cadence_pt: "Trimestral a anual.",
    acronym: "SE (RNIE)",
    full: "Secretaría de Economía · Registro Nacional de Inversiones Extranjeras (México)",
    agency: "Secretaría de Economía (RNIE)",
    jurisdiction: "México",
    url_root: "https://www.gob.mx/se",
    cadence: "Trimestral a anual.",
    methodology:
      "La Secretaría de Economía de México, a través del Registro Nacional de Inversiones Extranjeras (RNIE), publica la serie oficial de flujos de inversión extranjera directa (IED) del país. Productor oficial de la estadística de IED mexicana.",
    tier: "primary",
  },
  // ── Energy & digital sovereignty: grid operators, energy & telecom regulators ──
  EPE: {
    key: "EPE",
    methodology_en: "EPE, a federal public company linked to the Ministério de Minas e Energia, publishes the Balanço Energético Nacional (BEN) with Brazil's electricity and energy mix (renewable share) and installed capacity by source. Official source of Brazilian energy statistics.",
    methodology_pt: "A EPE, empresa pública federal vinculada ao Ministério de Minas e Energia, publica o Balanço Energético Nacional (BEN) com a matriz elétrica e energética do Brasil (participação renovável) e a capacidade instalada por fonte. Fonte oficial de estatísticas energéticas brasileiras.",
    cadence_en: "Annual (Balanço Energético Nacional).",
    cadence_pt: "Anual (Balanço Energético Nacional).",
    acronym: "EPE",
    full: "Empresa de Pesquisa Energética · Balanço Energético Nacional",
    agency: "Empresa de Pesquisa Energética (vinculada ao MME)",
    jurisdiction: "Brasil",
    url_root: "https://www.epe.gov.br",
    cadence: "Anual (Balanço Energético Nacional).",
    methodology:
      "La EPE, empresa pública federal vinculada al Ministério de Minas e Energia, publica el Balanço Energético Nacional (BEN) con la matriz eléctrica y energética de Brasil (participación renovable) y la capacidad instalada por fuente. Fuente oficial de estadísticas energéticas brasileñas.",
    tier: "primary",
  },
  ANATEL: {
    key: "ANATEL",
    methodology_en: "Anatel, Brazil's federal telecommunications regulatory agency, publishes the country's fixed broadband and mobile telephony accesses. Official source of Brazilian telecommunications statistics.",
    methodology_pt: "A Anatel, agência reguladora federal de telecomunicações do Brasil, publica os acessos de banda larga fixa e telefonia móvel do país. Fonte oficial de estatísticas de telecomunicações brasileiras.",
    cadence_en: "Monthly to annual.",
    cadence_pt: "Mensal a anual.",
    acronym: "Anatel",
    full: "Agência Nacional de Telecomunicações",
    agency: "Agência Nacional de Telecomunicações (Anatel)",
    jurisdiction: "Brasil",
    url_root: "https://www.anatel.gov.br/dados",
    cadence: "Mensual a anual.",
    methodology:
      "Anatel, la agencia reguladora federal de telecomunicaciones de Brasil, publica los accesos de banda ancha fija y telefonía móvil del país. Fuente oficial de estadísticas de telecomunicaciones brasileñas.",
    tier: "primary",
  },
  COORD_CL: {
    key: "COORD_CL",
    methodology_en: "The Coordinador Eléctrico Nacional, operator of Chile's Sistema Eléctrico Nacional, publishes the Annual Performance Report with generation by source (ERNC share) and the installed capacity of the SEN. Official operational source for the Chilean electricity system.",
    methodology_pt: "O Coordinador Eléctrico Nacional, operador do Sistema Eléctrico Nacional do Chile, publica o Reporte Anual de Desempeño com a geração por fonte (participação ERNC) e a capacidade instalada do SEN. Fonte oficial de operação do sistema elétrico chileno.",
    cadence_en: "Annual (SEN Performance Report).",
    cadence_pt: "Anual (Reporte de Desempeño do SEN).",
    acronym: "Coordinador",
    full: "Coordinador Eléctrico Nacional (Chile)",
    agency: "Coordinador Eléctrico Nacional",
    jurisdiction: "Chile",
    url_root: "https://www.coordinador.cl",
    cadence: "Anual (Reporte de Desempeño del SEN).",
    methodology:
      "El Coordinador Eléctrico Nacional, operador del Sistema Eléctrico Nacional de Chile, publica el Reporte Anual de Desempeño con la generación por fuente (participación ERNC) y la capacidad instalada del SEN. Fuente oficial de operación del sistema eléctrico chileno.",
    tier: "primary",
  },
  SUBTEL: {
    key: "SUBTEL",
    methodology_en: "Subtel publishes the Statistical Series of Chile's telecommunications sector, with fixed broadband and mobile telephony penetration per 100 inhabitants. Official source of Chilean telecommunications statistics.",
    methodology_pt: "A Subtel publica as Series Estadísticas do setor de telecomunicações do Chile, com a penetração de banda larga fixa e telefonia móvel por cada 100 habitantes. Fonte oficial de estatísticas de telecomunicações chilenas.",
    cadence_en: "Quarterly to annual (Statistical Series).",
    cadence_pt: "Trimestral a anual (Series Estadísticas).",
    acronym: "Subtel",
    full: "Subsecretaría de Telecomunicaciones (Chile)",
    agency: "Subsecretaría de Telecomunicaciones (Ministerio de Transportes y Telecomunicaciones)",
    jurisdiction: "Chile",
    url_root: "https://www.subtel.gob.cl",
    cadence: "Trimestral a anual (Series Estadísticas).",
    methodology:
      "Subtel publica las Series Estadísticas del sector telecomunicaciones de Chile, con la penetración de banda ancha fija y telefonía móvil por cada 100 habitantes. Fuente oficial de estadísticas de telecomunicaciones chilenas.",
    tier: "primary",
  },
  ICE_CR: {
    key: "ICE_CR",
    methodology_en: "ICE, through CENCE (operator of the Sistema Eléctrico Nacional), publishes the official renewable-generation reports: share of production and of demand met with renewable sources, and the installed capacity of the SEN. Costa Rica operates an electricity mix that is ~99% renewable. Official operational source for the Costa Rican electricity system.",
    methodology_pt: "O ICE, por meio do CENCE (operador do Sistema Eléctrico Nacional), publica os informes oficiais de geração renovável: porcentagem de produção e de atendimento da demanda com fontes renováveis, e a capacidade instalada do SEN. A Costa Rica opera uma matriz elétrica ~99% renovável. Fonte oficial de operação do sistema elétrico costa-riquenho.",
    cadence_en: "Annual (renewable-generation report).",
    cadence_pt: "Anual (informe de geração renovável).",
    acronym: "ICE-CENCE",
    full: "Instituto Costarricense de Electricidad · CENCE",
    agency: "ICE / CENCE (Centro Nacional de Control de Energía)",
    jurisdiction: "Costa Rica",
    url_root: "https://apps.grupoice.com/CenceWeb/",
    cadence: "Anual (informe de generación renovable).",
    methodology:
      "El ICE, a través del CENCE (operador del Sistema Eléctrico Nacional), publica los informes oficiales de generación renovable: porcentaje de producción y de atención de la demanda con fuentes renovables, y la capacidad instalada del SEN. Costa Rica opera una matriz eléctrica ~99% renovable. Fuente oficial de operación del sistema eléctrico costarricense.",
    tier: "primary",
  },
  SUTEL: {
    key: "SUTEL",
    methodology_en: "Sutel, Costa Rica's telecommunications regulator, publishes the Sector Statistics with the penetration of fixed internet, mobile internet and mobile telephony per 100 inhabitants. Official source of Costa Rican telecommunications statistics.",
    methodology_pt: "A Sutel, regulador de telecomunicações da Costa Rica, publica as Estadísticas del Sector com a penetração de internet fixa, internet móvel e telefonia móvel por cada 100 habitantes. Fonte oficial de estatísticas de telecomunicações costa-riquenhas.",
    cadence_en: "Annual (Telecommunications Sector Statistics).",
    cadence_pt: "Anual (Estadísticas del Sector Telecomunicaciones).",
    acronym: "Sutel",
    full: "Superintendencia de Telecomunicaciones (Costa Rica)",
    agency: "Superintendencia de Telecomunicaciones (Sutel)",
    jurisdiction: "Costa Rica",
    url_root: "https://www.sutel.go.cr",
    cadence: "Anual (Estadísticas del Sector Telecomunicaciones).",
    methodology:
      "Sutel, el regulador de telecomunicaciones de Costa Rica, publica las Estadísticas del Sector con la penetración de internet fijo, internet móvil y telefonía móvil por cada 100 habitantes. Fuente oficial de estadísticas de telecomunicaciones costarricenses.",
    tier: "primary",
  },
  MIEM_UY: {
    key: "MIEM_UY",
    methodology_en: "MIEM, through the Dirección Nacional de Energía, publishes the National Energy Balance with the renewable share of electricity generation and installed capacity by source. Uruguay operates an electricity mix that is ~95%+ renewable. Official source of Uruguayan energy statistics.",
    methodology_pt: "O MIEM, por meio da Dirección Nacional de Energía, publica o Balance Energético Nacional com a participação renovável da geração elétrica e a potência instalada por fonte. O Uruguai opera uma matriz elétrica ~95%+ renovável. Fonte oficial de estatísticas energéticas uruguaias.",
    cadence_en: "Annual (National Energy Balance).",
    cadence_pt: "Anual (Balance Energético Nacional).",
    acronym: "MIEM-DNE",
    full: "Ministerio de Industria, Energía y Minería · Dirección Nacional de Energía (Uruguay)",
    agency: "MIEM · Dirección Nacional de Energía (DNE)",
    jurisdiction: "Uruguay",
    url_root: "https://www.gub.uy/ministerio-industria-energia-mineria",
    cadence: "Anual (Balance Energético Nacional).",
    methodology:
      "El MIEM, a través de la Dirección Nacional de Energía, publica el Balance Energético Nacional con la participación renovable de la generación eléctrica y la potencia instalada por fuente. Uruguay opera una matriz eléctrica ~95%+ renovable. Fuente oficial de estadísticas energéticas uruguayas.",
    tier: "primary",
  },
  URSEC: {
    key: "URSEC",
    methodology_en: "URSEC, Uruguay's communications regulator, publishes the country's fixed broadband services and mobile telephony subscriptions. Official source of Uruguayan telecommunications statistics.",
    methodology_pt: "A URSEC, regulador de comunicações do Uruguai, publica os serviços de banda larga fixa e as assinaturas de telefonia móvel do país. Fonte oficial de estatísticas de telecomunicações uruguaias.",
    cadence_en: "Quarterly to annual (telecommunications market report).",
    cadence_pt: "Trimestral a anual (relatório do mercado de telecomunicações).",
    acronym: "URSEC",
    full: "Unidad Reguladora de Servicios de Comunicaciones (Uruguay)",
    agency: "Unidad Reguladora de Servicios de Comunicaciones (URSEC)",
    jurisdiction: "Uruguay",
    url_root: "https://www.gub.uy/unidad-reguladora-servicios-comunicaciones",
    cadence: "Trimestral a anual (reporte del mercado de telecomunicaciones).",
    methodology:
      "URSEC, el regulador de comunicaciones de Uruguay, publica los servicios de banda ancha fija y las suscripciones de telefonía móvil del país. Fuente oficial de estadísticas de telecomunicaciones uruguayas.",
    tier: "primary",
  },
  XM_CO: {
    key: "XM_CO",
    methodology_en: "XM, operator of the Sistema Interconectado Nacional and administrator of Colombia's electricity market, publishes the SIN's net effective installed capacity and the composition of the generation mix. Official source for the operation of the Colombian electricity system.",
    methodology_pt: "A XM, operadora do Sistema Interconectado Nacional e administradora do mercado elétrico da Colômbia, publica a capacidade efetiva líquida instalada do SIN e a composição da matriz. Fonte oficial de operação do sistema elétrico colombiano.",
    cadence_en: "Annual (SIN operation reports).",
    cadence_pt: "Anual (relatórios de operação do SIN).",
    acronym: "XM",
    full: "XM S.A. E.S.P. · operador del Sistema Interconectado Nacional (Colombia)",
    agency: "XM (CND/ASIC, operador del SIN)",
    jurisdiction: "Colombia",
    url_root: "https://www.xm.com.co",
    cadence: "Anual (informes de operación del SIN).",
    methodology:
      "XM, operador del Sistema Interconectado Nacional y administrador del mercado eléctrico de Colombia, publica la capacidad efectiva neta instalada del SIN y la composición de la matriz. Fuente oficial de operación del sistema eléctrico colombiano.",
    tier: "primary",
  },
  MINTIC: {
    key: "MINTIC",
    methodology_en: "MinTIC publishes the Boletín Trimestral de las TIC with Colombia's fixed internet access lines and mobile internet penetration. Official source of statistics for the Colombian ICT sector.",
    methodology_pt: "O MinTIC publica o Boletín Trimestral de las TIC com os acessos fixos à internet e a penetração de internet móvel da Colômbia. Fonte oficial de estatísticas do setor de TIC colombiano.",
    cadence_en: "Quarterly (Boletín Trimestral de las TIC).",
    cadence_pt: "Trimestral (Boletín Trimestral de las TIC).",
    acronym: "MinTIC",
    full: "Ministerio de Tecnologías de la Información y las Comunicaciones (Colombia)",
    agency: "Ministerio de Tecnologías de la Información y las Comunicaciones",
    jurisdiction: "Colombia",
    url_root: "https://www.mintic.gov.co",
    cadence: "Trimestral (Boletín Trimestral de las TIC).",
    methodology:
      "El MinTIC publica el Boletín Trimestral de las TIC con los accesos fijos a internet y la penetración de internet móvil de Colombia. Fuente oficial de estadísticas del sector TIC colombiano.",
    tier: "primary",
  },
  CAMMESA: {
    key: "CAMMESA",
    methodology_en: "CAMMESA, operator of the Argentine wholesale electricity market, publishes total installed capacity and capacity by source (wind, solar) in machine-readable series (datos.gob.ar). Official source for the operation of the Argentine electricity system.",
    methodology_pt: "A CAMMESA, operadora do mercado elétrico atacadista argentino, publica a potência instalada total e por fonte (eólica, solar) em séries machine-readable (datos.gob.ar). Fonte oficial de operação do sistema elétrico argentino.",
    cadence_en: "Monthly to annual (wholesale electricity market data).",
    cadence_pt: "Mensal a anual (dados do mercado elétrico atacadista).",
    acronym: "CAMMESA",
    full: "Compañía Administradora del Mercado Mayorista Eléctrico (Argentina)",
    agency: "CAMMESA",
    jurisdiction: "Argentina",
    url_root: "https://cammesaweb.cammesa.com",
    cadence: "Mensual a anual (datos del mercado eléctrico mayorista).",
    methodology:
      "CAMMESA, operadora del mercado eléctrico mayorista argentino, publica la potencia instalada total y por fuente (eólica, solar) en series machine-readable (datos.gob.ar). Fuente oficial de operación del sistema eléctrico argentino.",
    tier: "primary",
  },
  SEN_AR: {
    key: "SEN_AR",
    methodology_en: "The Secretaría de Energía of Argentina publishes the Informe Estadístico Anual for the electricity sector, with generation by technology (including renewables). Official source of Argentine energy statistics.",
    methodology_pt: "A Secretaría de Energía da Argentina publica o Informe Estadístico Anual do setor elétrico com a geração por tecnologia (inclusive a renovável). Fonte oficial de estatísticas energéticas argentinas.",
    cadence_en: "Annual (Informe Estadístico del Sector Eléctrico).",
    cadence_pt: "Anual (Informe Estadístico del Sector Eléctrico).",
    acronym: "Sec. Energía",
    full: "Secretaría de Energía (Ministerio de Economía, Argentina)",
    agency: "Secretaría de Energía",
    jurisdiction: "Argentina",
    url_root: "https://www.argentina.gob.ar/economia/energia",
    cadence: "Anual (Informe Estadístico del Sector Eléctrico).",
    methodology:
      "La Secretaría de Energía de Argentina publica el Informe Estadístico Anual del sector eléctrico con la generación por tecnología (incluida la renovable). Fuente oficial de estadísticas energéticas argentinas.",
    tier: "primary",
  },
  CONATEL_PY: {
    key: "CONATEL_PY",
    methodology_en: "CONATEL, Paraguay's telecommunications regulator, publishes the country's fixed and mobile broadband penetration in its market reports. Official source of Paraguayan telecommunications statistics.",
    methodology_pt: "A CONATEL, órgão regulador de telecomunicações do Paraguai, publica a penetração de banda larga fixa e móvel do país em seus relatórios de mercado. Fonte oficial de estatísticas de telecomunicações paraguaias.",
    cadence_en: "Annual (market report).",
    cadence_pt: "Anual (relatório de mercados).",
    acronym: "CONATEL",
    full: "Comisión Nacional de Telecomunicaciones (Paraguay)",
    agency: "Comisión Nacional de Telecomunicaciones (CONATEL)",
    jurisdiction: "Paraguay",
    url_root: "https://www.conatel.gov.py",
    cadence: "Anual (informe de mercados).",
    methodology:
      "CONATEL, el regulador de telecomunicaciones de Paraguay, publica la penetración de banda ancha fija y móvil del país en sus informes de mercado. Fuente oficial de estadísticas de telecomunicaciones paraguayas.",
    tier: "primary",
  },
  ARCONEL: {
    key: "ARCONEL",
    methodology_en: "ARCONEL, Ecuador's electricity regulator, publishes the Estadística Anual del Sector Eléctrico with the renewable share of generation and installed capacity by source. Ecuador has a predominantly hydroelectric mix (Coca Codo Sinclair). Official source of Ecuadorian electricity statistics.",
    methodology_pt: "A ARCONEL, órgão regulador do setor elétrico do Equador, publica a Estadística Anual del Sector Eléctrico com a participação renovável da geração e a capacidade instalada por fonte. O Equador tem matriz hidrelétrica dominante (Coca Codo Sinclair). Fonte oficial de estatísticas elétricas equatorianas.",
    cadence_en: "Annual (Estadística Anual y Multianual del Sector Eléctrico).",
    cadence_pt: "Anual (Estadística Anual y Multianual del Sector Eléctrico).",
    acronym: "ARCONEL",
    full: "Agencia de Regulación y Control de Electricidad (Ecuador)",
    agency: "Agencia de Regulación y Control de Electricidad (ARCONEL)",
    jurisdiction: "Ecuador",
    url_root: "https://www.controlrecursosyenergia.gob.ec",
    cadence: "Anual (Estadística Anual y Multianual del Sector Eléctrico).",
    methodology:
      "ARCONEL, el regulador eléctrico de Ecuador, publica la Estadística Anual del Sector Eléctrico con la participación renovable de la generación y la capacidad instalada por fuente. Ecuador es de matriz hidroeléctrica dominante (Coca Codo Sinclair). Fuente oficial de estadísticas eléctricas ecuatorianas.",
    tier: "primary",
  },
  ARCOTEL: {
    key: "ARCOTEL",
    methodology_en: "ARCOTEL, Ecuador's telecommunications regulator, publishes the Boletín Estadístico with fixed internet penetration and the density of the advanced mobile service (SMA). Official source of Ecuadorian telecommunications statistics.",
    methodology_pt: "A ARCOTEL, órgão regulador de telecomunicações do Equador, publica o Boletín Estadístico com a penetração de internet fixa e a densidade do serviço móvel avançado (SMA). Fonte oficial de estatísticas de telecomunicações equatorianas.",
    cadence_en: "Quarterly to annual (Boletín Estadístico).",
    cadence_pt: "Trimestral a anual (Boletín Estadístico).",
    acronym: "ARCOTEL",
    full: "Agencia de Regulación y Control de las Telecomunicaciones (Ecuador)",
    agency: "Agencia de Regulación y Control de las Telecomunicaciones (ARCOTEL)",
    jurisdiction: "Ecuador",
    url_root: "https://www.arcotel.gob.ec",
    cadence: "Trimestral a anual (Boletín Estadístico).",
    methodology:
      "ARCOTEL, el regulador de telecomunicaciones de Ecuador, publica el Boletín Estadístico con la penetración de internet fijo y la densidad del servicio móvil avanzado (SMA). Fuente oficial de estadísticas de telecomunicaciones ecuatorianas.",
    tier: "primary",
  },
  MEM_DO: {
    key: "MEM_DO",
    methodology_en: "The Ministerio de Energía y Minas of the Dominican Republic publishes the Boletín de Generación y Gestión de Energía with the SENI's installed capacity and capacity by source (solar, wind, hydro). Official source for the Dominican electricity sector.",
    methodology_pt: "O Ministerio de Energía y Minas da República Dominicana publica o Boletín de Generación y Gestión de Energía com a capacidade instalada do SENI e a capacidade por fonte (solar, eólica, hídrica). Fonte oficial do setor elétrico dominicano.",
    cadence_en: "Annual (Boletín de Generación y Gestión de Energía).",
    cadence_pt: "Anual (Boletín de Generación y Gestión de Energía).",
    acronym: "MEM RD",
    full: "Ministerio de Energía y Minas (República Dominicana)",
    agency: "Ministerio de Energía y Minas · Viceministerio de Energía",
    jurisdiction: "República Dominicana",
    url_root: "https://mem.gob.do",
    cadence: "Anual (Boletín de Generación y Gestión de Energía).",
    methodology:
      "El Ministerio de Energía y Minas de la República Dominicana publica el Boletín de Generación y Gestión de Energía con la capacidad instalada del SENI y la capacidad por fuente (solar, eólica, hidro). Fuente oficial del sector eléctrico dominicano.",
    tier: "primary",
  },
  AMM_GT: {
    key: "AMM_GT",
    methodology_en: "The AMM, operator of Guatemala's wholesale electricity market, publishes the Informe Estadístico with production by type of resource (renewable share). Official source for the operation of the Guatemalan electricity system.",
    methodology_pt: "O AMM, operador do mercado elétrico atacadista da Guatemala, publica o Informe Estadístico com a produção por tipo de recurso (participação renovável). Fonte oficial de operação do sistema elétrico guatemalteco.",
    cadence_en: "Annual (Informe Estadístico).",
    cadence_pt: "Anual (Informe Estadístico).",
    acronym: "AMM",
    full: "Administrador del Mercado Mayorista (Guatemala)",
    agency: "Administrador del Mercado Mayorista (AMM)",
    jurisdiction: "Guatemala",
    url_root: "https://www.amm.org.gt",
    cadence: "Anual (Informe Estadístico).",
    methodology:
      "El AMM, operador del mercado eléctrico mayorista de Guatemala, publica el Informe Estadístico con la producción por tipo de recurso (participación renovable). Fuente oficial de operación del sistema eléctrico guatemalteco.",
    tier: "primary",
  },
  CNEE_GT: {
    key: "CNEE_GT",
    methodology_en: "The CNEE, Guatemala's electricity regulator, publishes the Compendio Estadístico with the peak power demand of the Sistema Nacional Interconectado. Official source of Guatemalan electricity statistics.",
    methodology_pt: "A CNEE, órgão regulador do setor elétrico da Guatemala, publica o Compendio Estadístico com a demanda máxima de potência do Sistema Nacional Interconectado. Fonte oficial de estatísticas elétricas guatemaltecas.",
    cadence_en: "Annual (Compendio Estadístico).",
    cadence_pt: "Anual (Compendio Estadístico).",
    acronym: "CNEE",
    full: "Comisión Nacional de Energía Eléctrica (Guatemala)",
    agency: "Comisión Nacional de Energía Eléctrica (CNEE)",
    jurisdiction: "Guatemala",
    url_root: "https://www.cnee.gob.gt",
    cadence: "Anual (Compendio Estadístico).",
    methodology:
      "La CNEE, regulador eléctrico de Guatemala, publica el Compendio Estadístico con la demanda máxima de potencia del Sistema Nacional Interconectado. Fuente oficial de estadísticas eléctricas guatemaltecas.",
    tier: "primary",
  },
  ASEP_PA: {
    key: "ASEP_PA",
    methodology_en: "ASEP, Panama's public-utilities regulator, publishes the electricity generation supply (renewable share and installed capacity) and telecommunications statistics (mobile penetration). Official Panamanian regulatory source for electricity and telecommunications.",
    methodology_pt: "A ASEP, órgão regulador de serviços públicos do Panamá, publica a oferta de geração elétrica (participação renovável e capacidade instalada) e as estatísticas de telecomunicações (penetração móvel). Fonte oficial reguladora panamenha de eletricidade e telecomunicações.",
    cadence_en: "Annual (electricity supply and telecommunications reports).",
    cadence_pt: "Anual (relatórios de oferta elétrica e telecomunicações).",
    acronym: "ASEP",
    full: "Autoridad Nacional de los Servicios Públicos (Panamá)",
    agency: "Autoridad Nacional de los Servicios Públicos (ASEP)",
    jurisdiction: "Panamá",
    url_root: "https://www.asep.gob.pa",
    cadence: "Anual (informes de oferta eléctrica y telecomunicaciones).",
    methodology:
      "ASEP, el regulador de servicios públicos de Panamá, publica la oferta de generación eléctrica (participación renovable y capacidad instalada) y las estadísticas de telecomunicaciones (penetración móvil). Fuente oficial reguladora panameña de electricidad y telecomunicaciones.",
    tier: "primary",
  },
  CNDC_BO: {
    key: "CNDC_BO",
    methodology_en: "The CNDC, operator of Bolivia's Sistema Interconectado Nacional, publishes the Memoria Anual with the effective capacity of the SIN and the hydroelectric share in generation. Official source for the operation of the Bolivian electricity system.",
    methodology_pt: "O CNDC, operador do Sistema Interconectado Nacional da Bolívia, publica a Memoria Anual com a capacidade efetiva do SIN e a participação hidrelétrica na geração. Fonte oficial de operação do sistema elétrico boliviano.",
    cadence_en: "Annual (Memoria Anual).",
    cadence_pt: "Anual (Memoria Anual).",
    acronym: "CNDC",
    full: "Comité Nacional de Despacho de Carga (Bolivia)",
    agency: "Comité Nacional de Despacho de Carga (CNDC)",
    jurisdiction: "Bolivia",
    url_root: "https://www.cndc.bo",
    cadence: "Anual (Memoria Anual).",
    methodology:
      "El CNDC, operador del Sistema Interconectado Nacional de Bolivia, publica la Memoria Anual con la capacidad efectiva del SIN y la participación hidroeléctrica en la generación. Fuente oficial de operación del sistema eléctrico boliviano.",
    tier: "primary",
  },
  ATT_BO: {
    key: "ATT_BO",
    methodology_en: "The ATT, Bolivia's telecommunications regulator, publishes fixed-internet penetration (% of households) and mobile internet (per 100 inhabitants). Official source for Bolivian telecommunications statistics.",
    methodology_pt: "A ATT, reguladora de telecomunicações da Bolívia, publica a penetração de internet fixa (% de domicílios) e de internet móvel (por 100 habitantes). Fonte oficial de estatísticas de telecomunicações bolivianas.",
    cadence_en: "Annual (state of telecommunications).",
    cadence_pt: "Anual (estado das telecomunicações).",
    acronym: "ATT",
    full: "Autoridad de Regulación y Fiscalización de Telecomunicaciones y Transportes (Bolivia)",
    agency: "Autoridad de Regulación y Fiscalización de Telecomunicaciones y Transportes (ATT)",
    jurisdiction: "Bolivia",
    url_root: "https://www.att.gob.bo",
    cadence: "Anual (estado de las telecomunicaciones).",
    methodology:
      "La ATT, regulador de telecomunicaciones de Bolivia, publica la penetración de internet fijo (% hogares) e internet móvil (por 100 habitantes). Fuente oficial de estadísticas de telecomunicaciones bolivianas.",
    tier: "primary",
  },
  BANXICO: {
    key: "BANXICO",
    methodology_en: "Banxico's SIE publishes macro-financial series: monetary policy, balance of payments, public finances. It is the primary source for Mexican monetary and exchange-rate variables.",
    methodology_pt: "O SIE do Banxico publica séries macrofinanceiras: política monetária, balanço de pagamentos, finanças públicas. É a fonte primária para variáveis monetárias e cambiais mexicanas.",
    cadence_en: "Daily to monthly.",
    cadence_pt: "Diária a mensal.",
    acronym: "BdM",
    full: "Banco de México · Sistema de Información Económica",
    agency: "Banco de México",
    jurisdiction: "México",
    url_root: "https://www.banxico.org.mx/SieInternet",
    cadence: "Diaria a mensual.",
    methodology:
      "El SIE de Banxico publica series macrofinancieras: política monetaria, balanza de pagos, finanzas públicas. Es la fuente primaria para variables monetarias y cambiarias mexicanas.",
    tier: "primary",
  },
  EPOCH: {
    key: "EPOCH",
    methodology_en: "Epoch AI maintains curated databases on frontier models (parameters, training FLOP, cost, release date) and on hardware/compute. The data come from papers, official announcements and public triangulation. Each entry includes provenance notes and a confidence level. It is the preferred source for frontier-tech indicators that the WB does not cover.",
    methodology_pt: "A Epoch AI mantém bases de dados curadas sobre modelos de fronteira (parâmetros, FLOP de treinamento, custo, data de lançamento) e sobre hardware/compute. Os dados vêm de papers, anúncios oficiais e triangulação pública. Cada entrada inclui notas de procedência e nível de confiança. É a fonte preferencial para indicadores frontier-tech que o WB não cobre.",
    cadence_en: "Continuous (monthly review of the dataset).",
    cadence_pt: "Contínuo (revisão mensal do dataset).",
    acronym: "Epoch",
    full: "Epoch AI · Frontier Models / Compute database",
    agency: "Epoch AI (research org)",
    jurisdiction: "Global",
    url_root: "https://epoch.ai/data",
    cadence: "Continuo (revisión mensual del dataset).",
    methodology:
      "Epoch AI mantiene bases de datos curadas sobre modelos frontera (parámetros, FLOP de entrenamiento, costo, fecha de lanzamiento) y sobre hardware/compute. Los datos vienen de papers, anuncios oficiales y triangulación pública. Cada entrada incluye notas de procedencia y nivel de confianza. Es la fuente preferente para indicadores frontier-tech que el WB no cubre.",
    tier: "primary",
  },
  HAI: {
    key: "HAI",
    methodology_en: "The AI Index Report compiles annual indicators of AI activity: research, private capital, talent, hardware, public policy. It combines proprietary sources (surveys of companies and universities) with third-party databases (Crunchbase, Pitchbook, indexed papers). LATAM coverage is sparse but growing.",
    methodology_pt: "O AI Index Report compila indicadores anuais da atividade de IA: pesquisa, capital privado, talento, hardware, política pública. Combina fontes próprias (pesquisas com empresas e universidades) com bases de dados de terceiros (Crunchbase, Pitchbook, papers indexados). A cobertura da LATAM é escassa, mas crescente.",
    cadence_en: "Annual (published in April).",
    cadence_pt: "Anual (publicação em abril).",
    acronym: "HAI",
    full: "Stanford HAI · AI Index Report",
    agency: "Stanford Institute for Human-Centered AI",
    jurisdiction: "Global, énfasis OECD",
    url_root: "https://hai.stanford.edu/ai-index",
    cadence: "Anual (publicación en abril).",
    methodology:
      "El AI Index Report compila indicadores anuales de la actividad de IA: investigación, capital privado, talento, hardware, política pública. Combina fuentes propias (encuestas a empresas y universidades) con bases de datos de terceros (Crunchbase, Pitchbook, papers indexados). Cobertura LATAM es escasa pero creciente.",
    tier: "primary",
  },
  IEA: {
    key: "IEA",
    methodology_en: "The IEA publishes detailed energy balances by country and subsector. For LATAM, Mexico and Chile are members of the OECD/IEA; the rest participate as observers. The series for electricity (capacity, generation, plant factor) are the preferred source over the WB aggregate when discussing energy infrastructure.",
    methodology_pt: "A AIE publica balanços energéticos detalhados por país e subsetor. Para a LATAM, México e Chile são membros da OCDE/AIE; os demais entram como observadores. As séries de eletricidade (capacidade, geração, fator de planta) são a fonte preferencial sobre o agregado do WB quando se discute infraestrutura energética.",
    cadence_en: "Annual with monthly bulletins.",
    cadence_pt: "Anual com boletins mensais.",
    acronym: "AIE",
    full: "International Energy Agency · Energy Statistics",
    agency: "International Energy Agency / OECD",
    jurisdiction: "Global",
    url_root: "https://www.iea.org/data-and-statistics",
    cadence: "Anual con boletines mensuales.",
    methodology:
      "AIE publica balances energéticos detallados por país y subsector. Para LATAM, México y Chile son miembros de la OCDE/AIE; el resto entra como observadores. Las series para electricidad (capacidad, generación, factor de planta) son la fuente preferente sobre el agregado WB cuando se discute infraestructura energética.",
    tier: "primary",
  },
  IRENA: {
    key: "IRENA",
    methodology_en: "IRENA publishes renewable capacity and generation by technology and country, as well as levelized costs (LCOE) and utilized capacity. It is the preferred source for the renewables-compute bottleneck that defines the Anchor 0 proposal; its PPA cost figures are the ones that replaced the erroneous $2.5/MWh in the falsification log.",
    methodology_pt: "A IRENA publica capacidade e geração renovável por tecnologia e país, bem como custos nivelados (LCOE) e capacidade utilizada. É a fonte preferencial para o gargalo renováveis-compute que define a proposta do Anchor 0; seus números de custos PPA foram os que substituíram o valor errôneo de US$ 2,5/MWh na bitácora de falsificação.",
    cadence_en: "Annual (closing in March of the following year).",
    cadence_pt: "Anual (fechamento em março do ano seguinte).",
    acronym: "IRENA",
    full: "International Renewable Energy Agency · Renewable Capacity Statistics",
    agency: "IRENA",
    jurisdiction: "Global",
    url_root: "https://www.irena.org/Statistics",
    cadence: "Anual (cierre marzo del año siguiente).",
    methodology:
      "IRENA publica capacidad y generación renovable por tecnología y país, así como costos nivelados (LCOE) y capacidad utilizada. Es la fuente preferente para el cuello de botella renovables-compute que define la propuesta de Anchor 0; sus números de costos PPA son los que sustituyeron al $2.5/MWh erróneo en la bitácora de falsificación.",
    tier: "primary",
  },
  EXA: {
    key: "EXA",
    methodology_en: "Exa indexes the public web with a neural model. Futuros uses it for the pulse layer (recent headlines and notes); each item carries a primary URL and date. It is not a primary source of quantitative data: only of discursive events in the public record.",
    methodology_pt: "A Exa indexa a web pública com um modelo neural. A Futuros a utiliza para a camada de pulso (manchetes e notas recentes); cada item traz URL primária e data. Não é fonte primária de dados quantitativos: apenas de eventos discursivos do registro público.",
    cadence_en: "Real time (on-demand query).",
    cadence_pt: "Tempo real (consulta on-demand).",
    acronym: "Exa",
    full: "Exa neural search · pulse layer",
    agency: "Exa Labs",
    jurisdiction: "Web pública",
    url_root: "https://exa.ai",
    cadence: "Tiempo real (consulta on-demand).",
    methodology:
      "Exa indexa la web pública con un modelo neural. Futuros la usa para la capa de pulso (titulares y notas recientes); cada item lleva URL primaria y fecha. No es fuente primaria de datos cuantitativos: solo de eventos discursivos del registro público.",
    tier: "secondary",
  },
  PERPLEXITY: {
    key: "PERPLEXITY",
    methodology_en: "Perplexity Sonar answers a question with a synthesis grounded in the current web and the list of cited sources. Futuros uses it in two ways: (1) in the chat, as a live research tool (perplexity_search) for recent events, flagged as an external source, never as corpus data; (2) in ingestion, as a source discoverer: it takes the cited URLs (not the synthesis) and incorporates them as linked documents. Figures are extracted only afterward from the primary sources, not from the synthesized prose.",
    methodology_pt: "O Perplexity Sonar responde a uma pergunta com uma síntese fundamentada na web atual e a lista de fontes citadas. A Futuros o utiliza de duas formas: (1) no chat, como ferramenta de pesquisa ao vivo (perplexity_search) para eventos recentes, marcada como fonte externa, nunca como dado do corpus; (2) na ingestão, como descobridor de fontes: toma as URLs citadas (não a síntese) e as incorpora como documentos vinculados. As cifras só são extraídas depois das fontes primárias, não da prosa sintetizada.",
    cadence_en: "Real time (on-demand query).",
    cadence_pt: "Tempo real (consulta on-demand).",
    acronym: "Perplexity",
    full: "Perplexity Sonar · búsqueda web sintetizada y citada",
    agency: "Perplexity AI",
    jurisdiction: "Web pública",
    url_root: "https://www.perplexity.ai",
    cadence: "Tiempo real (consulta on-demand).",
    methodology:
      "Perplexity Sonar responde una pregunta con una síntesis fundamentada en la web actual y la lista de fuentes citadas. Futuros la usa de dos formas: (1) en el chat, como herramienta de investigación en vivo (perplexity_search) para eventos recientes, marcada como fuente externa, nunca como dato del corpus; (2) en la ingesta, como descubridor de fuentes: toma las URLs citadas (no la síntesis) y las incorpora como documentos enlazados. Las cifras solo se extraen luego de las fuentes primarias, no de la prosa sintetizada.",
    tier: "secondary",
    license: "cite-only",
  },
  CURATED_LAW: {
    key: "CURATED_LAW",
    methodology_en:
      "National statutes, codes and decrees catalogued in the Regulatory Observatory from official government normative registers, verified by title and deep-link. Citation ids are the instrument's own id (`<ISO3>-cur-…`). Article text is reproduced only when the source publishes it machine-readably.",
    methodology_pt:
      "Estatutos, códigos e decretos nacionais catalogados no Observatório Regulatório a partir de registros normativos oficiais do governo, verificados por título e deep-link. Os ids de citação são o id do instrumento (`<ISO3>-cur-…`). O texto dos artigos é reproduzido apenas quando a fonte o publica em formato legível por máquina.",
    cadence_en: "Semiannual refresh.",
    cadence_pt: "Atualização semestral.",
    acronym: "Futuros",
    full: "Futuros curated legal catalog (web-verified)",
    agency: "Equipo Futuros",
    jurisdiction: "Nacional (25 países)",
    url_root: "/governance/regulacion/instrumentos",
    cadence: "Actualización semestral.",
    methodology:
      "Leyes, códigos y decretos nacionales catalogados en el Observatorio Regulatorio desde registros normativos oficiales de gobierno, verificados por título y enlace directo. Los ids de cita son el id del instrumento (`<ISO3>-cur-…`). El texto de artículos se reproduce solo cuando la fuente lo publica en formato machine-readable.",
    tier: "curated",
  },
  CLIMATE_LAWS: {
    key: "CLIMATE_LAWS",
    methodology_en:
      "Climate and energy laws and policies ingested from Climate Change Laws of the World (Grantham/LSE + Climate Policy Radar), CC-BY. Citation ids carry `<ISO3>-medio-ambiente-clima-…`.",
    methodology_pt:
      "Leis e políticas climáticas e energéticas ingeridas de Climate Change Laws of the World (Grantham/LSE + Climate Policy Radar), CC-BY. Os ids de citação trazem `<ISO3>-medio-ambiente-clima-…`.",
    cadence_en: "Quarterly.",
    cadence_pt: "Trimestral.",
    acronym: "CCLW",
    full: "Climate Change Laws of the World",
    agency: "Climate Policy Radar / Grantham Research Institute",
    jurisdiction: "Global (nacional)",
    url_root: "https://climate-laws.org",
    url_template: () => "https://climate-laws.org",
    cadence: "Trimestral.",
    methodology:
      "Leyes y políticas climáticas y energéticas ingeridas desde Climate Change Laws of the World (Grantham/LSE + Climate Policy Radar), CC-BY. Los ids de cita llevan `<ISO3>-medio-ambiente-clima-…`.",
    tier: "secondary",
    license: "cc-by",
  },
  CONSTITUTE: {
    key: "CONSTITUTE",
    methodology_en:
      "Constitutions ingested from the Constitute Project (CC-BY), with topic tags and machine-readable article text where published. Citation ids end in `constitucion` or mirror the upstream slug.",
    methodology_pt:
      "Constituições ingeridas do Constitute Project (CC-BY), com tags de tópico e texto de artigos legível por máquina quando publicado. Os ids de citação terminam em `constitucion` ou espelham o slug upstream.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "Constitute",
    full: "Constitute Project (constitutions)",
    agency: "Comparative Constitutions Project",
    jurisdiction: "Global (nacional)",
    url_root: "https://www.constituteproject.org",
    url_template: () => "https://www.constituteproject.org",
    cadence: "Anual.",
    methodology:
      "Constituciones ingeridas desde Constitute Project (CC-BY), con etiquetas temáticas y texto de artículos machine-readable cuando la fuente lo publica. Los ids de cita terminan en `constitucion` o reflejan el slug upstream.",
    tier: "secondary",
    license: "cc-by",
  },
  AI_GOV: {
    key: "AI_GOV",
    methodology_en:
      "Per-country AI-governance consolidation: data-protection law, national AI strategy, AI law, sandbox and authority, from public records. Powers /governance/ia.",
    methodology_pt:
      "Consolidação de governança de IA por país: lei de proteção de dados, estratégia nacional de IA, lei de IA, sandbox e autoridade, a partir de registros públicos. Alimenta /governance/ia.",
    cadence_en: "Monthly.",
    cadence_pt: "Mensal.",
    acronym: "Futuros",
    full: "Futuros AI-governance map",
    agency: "Equipo Futuros",
    jurisdiction: "Nacional (25 países)",
    url_root: "/governance/ia",
    cadence: "Mensual.",
    methodology:
      "Consolidación de gobernanza de IA por país: ley de protección de datos, estrategia nacional de IA, ley de IA, sandbox y autoridad, desde registros públicos. Alimenta /governance/ia.",
    tier: "curated",
  },
  BILLS: {
    key: "BILLS",
    methodology_en:
      "Tracked legislative bills across all 10 pillars with flag, analysis and official/track URLs. Synthetic demo scenarios are always marked unverified.",
    methodology_pt:
      "Projetos de lei rastreados nos 10 pilares com flag, análise e URLs oficiais/de rastreamento. Cenários sintéticos de demonstração são sempre marcados como não verificados.",
    cadence_en: "Biweekly.",
    cadence_pt: "Quinzenal.",
    acronym: "Futuros",
    full: "Futuros legislative bill tracker",
    agency: "Equipo Futuros",
    jurisdiction: "Nacional (25 países)",
    url_root: "/governance/propuestas",
    cadence: "Quincenal.",
    methodology:
      "Proyectos de ley rastreados en los 10 pilares con flag, análisis y URLs oficiales/de seguimiento. Los escenarios sintéticos de demostración siempre se marcan como no verificados.",
    tier: "curated",
  },
  CONST: {
    key: "CONST",
    methodology_en:
      "Constitutional reforms, referenda and assemblies tracked per country; powers /governance/constitucional.",
    methodology_pt:
      "Reformas constitucionais, referendos e assembleias rastreadas por país; alimenta /governance/constitucional.",
    cadence_en: "Monthly.",
    cadence_pt: "Mensal.",
    acronym: "Futuros",
    full: "Futuros constitutional-process tracker",
    agency: "Equipo Futuros",
    jurisdiction: "Nacional (25 países)",
    url_root: "/governance/constitucional",
    cadence: "Mensual.",
    methodology:
      "Reformas constitucionales, referendos y asambleas rastreadas por país; alimenta /governance/constitucional.",
    tier: "curated",
  },
  NATLEX: {
    key: "NATLEX",
    acronym: "NATLEX",
    full: "NATLEX (ILO — labour & social-security law)",
    agency: "International Labour Organization",
    jurisdiction: "Global (nacional)",
    url_root: "https://natlex.ilo.org",
    url_template: () => "https://natlex.ilo.org",
    cadence: "Trimestral.",
    cadence_en: "Quarterly.",
    cadence_pt: "Trimestral.",
    methodology:
      "Base legislativa de la OIT sobre trabajo, seguridad social y derechos humanos en el trabajo. Cite-only: título y enlace al registro oficial; el texto no se rehospeda.",
    methodology_en:
      "ILO national labour, social-security and human-rights-at-work legislation database. Cite-only: title and deep-link to the official record; text is not re-hosted.",
    methodology_pt:
      "Base legislativa da OIT sobre trabalho, seguridade social e direitos humanos no trabalho. Cite-only: título e deep-link ao registro oficial; o texto não é re-hospedado.",
    tier: "secondary",
    license: "cite-only",
  },
  ECOLEX: {
    key: "ECOLEX",
    acronym: "ECOLEX",
    full: "ECOLEX (IUCN/FAO/UNEP — environmental law)",
    agency: "IUCN / FAO / UNEP",
    jurisdiction: "Global (nacional)",
    url_root: "https://www.ecolex.org",
    url_template: () => "https://www.ecolex.org",
    cadence: "Trimestral.",
    cadence_en: "Quarterly.",
    cadence_pt: "Trimestral.",
    methodology:
      "Portal de legislación ambiental (IUCN, FAO, PNUMA). Cite-only: referencia y enlace; sin rehospedaje del texto legal.",
    methodology_en:
      "Environmental law gateway (IUCN, FAO, UNEP). Cite-only: reference and deep-link; legal text is not re-hosted.",
    methodology_pt:
      "Portal de legislação ambiental (IUCN, FAO, PNUMA). Cite-only: referência e deep-link; texto legal não é re-hospedado.",
    tier: "secondary",
    license: "cite-only",
  },
  FAOLEX: {
    key: "FAOLEX",
    acronym: "FAOLEX",
    full: "FAOLEX (FAO — food, agriculture & natural-resources law)",
    agency: "Food and Agriculture Organization",
    jurisdiction: "Global (nacional)",
    url_root: "https://www.fao.org/faolex",
    url_template: () => "https://www.fao.org/faolex",
    cadence: "Trimestral.",
    cadence_en: "Quarterly.",
    cadence_pt: "Trimestral.",
    methodology:
      "Legislación de agricultura, agua, pesca y seguridad alimentaria de la FAO. Cite-only.",
    methodology_en: "FAO legislative database on agriculture, water, fisheries and food safety. Cite-only.",
    methodology_pt: "Base legislativa da FAO sobre agricultura, água, pesca e segurança alimentar. Cite-only.",
    tier: "secondary",
    license: "cite-only",
  },
  WIPO_LEX: {
    key: "WIPO_LEX",
    acronym: "WIPO Lex",
    full: "WIPO Lex (intellectual-property & tech law)",
    agency: "World Intellectual Property Organization",
    jurisdiction: "Global (nacional)",
    url_root: "https://www.wipo.int/wipolex",
    url_template: () => "https://www.wipo.int/wipolex",
    cadence: "Semestral.",
    cadence_en: "Semiannual.",
    cadence_pt: "Semestral.",
    methodology:
      "Leyes de propiedad intelectual y normativa tecnológica por jurisdicción. Cite-only.",
    methodology_en: "IP and technology legislation by jurisdiction. Cite-only.",
    methodology_pt: "Leis de propriedade intelectual e normativa tecnológica por jurisdição. Cite-only.",
    tier: "secondary",
    license: "cite-only",
  },
  SHERLOC: {
    key: "SHERLOC",
    acronym: "SHERLOC",
    full: "UNODC SHERLOC (crime & criminal-justice law)",
    agency: "United Nations Office on Drugs and Crime",
    jurisdiction: "Global (nacional)",
    url_root: "https://sherloc.unodc.org",
    url_template: () => "https://sherloc.unodc.org",
    cadence: "Semestral.",
    cadence_en: "Semiannual.",
    cadence_pt: "Semestral.",
    methodology:
      "Legislación sobre crimen organizado, trata, ciberdelito y terrorismo (UNODC). Cite-only.",
    methodology_en: "Legislation on organized crime, trafficking, cybercrime and terrorism (UNODC). Cite-only.",
    methodology_pt: "Legislação sobre crime organizado, tráfico, cibercrime e terrorismo (UNODC). Cite-only.",
    tier: "secondary",
    license: "cite-only",
  },
  CURATED: {
    key: "CURATED",
    methodology_en: "There are three classes of citation_id that Futuros produces internally: (1) gov-*: sectoral governance maps, derived from official records and manually verified; (2) event-*: political and crisis events with a date and attached primary source; (3) corr-*: cross-parameter correlations computed over the loaded data. Each is documented in /metodologia with its procedure.",
    methodology_pt: "Há três classes de citation_id que a Futuros produz internamente: (1) gov-*: mapas de governança setorial, derivados de registros oficiais e verificados manualmente; (2) event-*: eventos políticos e de crise com data e fonte primária anexada; (3) corr-*: correlações cross-parameter calculadas sobre os dados carregados. Cada uma é documentada em /metodologia com seu procedimento.",
    cadence_en: "Continuous.",
    cadence_pt: "Contínuo.",
    acronym: "Futuros",
    full: "Curated Futuros registry (governance / events / correlations)",
    agency: "Equipo Futuros",
    jurisdiction: "Regional",
    url_root: "/metodologia",
    cadence: "Continuo.",
    methodology:
      "Hay tres clases de citation_id que Futuros produce internamente: (1) gov-*: mapas de gobernanza sectorial, derivados de registros oficiales y verificados manualmente; (2) event-*: eventos políticos y de crisis con fecha y fuente primaria adjunta; (3) corr-*: correlaciones cross-parameter calculadas sobre los datos cargados. Cada uno se documenta en /metodologia con su procedimiento.",
    tier: "curated",
  },
  INTERNAL: {
    key: "INTERNAL",
    methodology_en: "Derived values (LATAM averages, subregional aggregates, composite indices) computed on the basis of the primary citations listed within the payload. The formula for each index is in /metodologia.",
    methodology_pt: "Valores derivados (médias da LATAM, agregados sub-regionais, índices compostos) calculados com base nas citações primárias listadas dentro do payload. A fórmula de cada índice está em /metodologia.",
    cadence_en: "Recomputed when the parameter cache is regenerated.",
    cadence_pt: "Recalculado ao regenerar o cache de parâmetros.",
    acronym: "calc",
    full: "Calculation derived inside Futuros",
    agency: "Futuros",
    jurisdiction: "—",
    url_root: "/metodologia",
    cadence: "Recomputado al regenerar el cache de parámetros.",
    methodology:
      "Valores derivados (promedios LATAM, agregados subregionales, índices compuestos) calculados sobre la base de citas primarias listadas dentro del payload. La fórmula para cada índice está en /metodologia.",
    tier: "curated",
  },
  INEI: {
    key: "INEI",
    methodology_en: "INEI is Peru's national statistics office and conducts the annual Encuesta Nacional de Hogares (ENAHO) on poverty, employment and income, the Population and Housing Census, and the Sistema de Información Económica. For measurements of Peruvian monetary poverty, INEI is the preferred primary source over World Bank estimates; the ENAHO series follow the basic-basket-adjusted poverty-line method and are published with open microdata on INEI. Departmental breakdowns are quarterly for employment and annual for poverty.",
    methodology_pt: "O INEI é o escritório nacional de estatística do Peru e conduz a Encuesta Nacional de Hogares (ENAHO) anual sobre pobreza, emprego e renda, o Censo de População e Habitação e o Sistema de Información Económica. Para medições de pobreza monetária peruana, o INEI é a fonte primária preferencial em relação às estimativas do Banco Mundial; as séries ENAHO seguem o método da linha de pobreza ajustada pela cesta básica e são publicadas com microdados abertos no INEI. As desagregações departamentais são trimestrais para emprego e anuais para pobreza.",
    cadence_en: "Annual ENAHO; monthly CPI; quarterly GDP.",
    cadence_pt: "Anual ENAHO; mensal IPC; trimestral PIB.",
    acronym: "INEI",
    full: "Instituto Nacional de Estadística e Informática",
    agency: "INEI · Perú",
    jurisdiction: "Perú",
    url_root: "https://www.inei.gob.pe",
    cadence: "Anual ENAHO; mensual IPC; trimestral PIB.",
    methodology:
      "El INEI es la oficina nacional de estadística del Perú y conduce la Encuesta Nacional de Hogares (ENAHO) anual sobre pobreza, empleo e ingresos, el Censo de Población y Vivienda, y el Sistema de Información Económica. Para mediciones de pobreza monetaria peruana, el INEI es la fuente primaria preferente sobre estimaciones del Banco Mundial; las series ENAHO siguen el método de la línea de pobreza ajustada por canasta básica y se publican con microdatos abiertos en INEI. Las desagregaciones departamentales son trimestrales para empleo y anuales para pobreza.",
    tier: "primary",
  },
  INPE: {
    key: "INPE",
    methodology_en: "INPE operates two satellite deforestation-monitoring systems that are world references: PRODES (Programa de Cálculo del Desbosque de la Amazonía) publishes the official annual rate of primary-forest loss for the August-July cycle, validated with 30m Landsat/Sentinel imagery and human confirmation; DETER (Detección de Deforestación en Tiempo Real) issues near-daily alerts based on MODIS and CBERS imagery, used by IBAMA for enforcement. The PRODES series are the basis of the Brazilian carbon baseline before the UNFCCC.",
    methodology_pt: "O INPE opera dois sistemas de monitoramento por satélite do desmatamento que são referência mundial: o PRODES (Programa de Cálculo del Desbosque de la Amazonía) publica a taxa anual oficial de perda de floresta primária para o ciclo agosto-julho, validada por imagens Landsat/Sentinel a 30m com confirmação humana; o DETER (Detección de Deforestación en Tiempo Real) emite alertas quase diários a partir de imagens MODIS e CBERS, usados pelo IBAMA para fiscalização. As séries PRODES são a base da linha de carbono brasileira perante a UNFCCC.",
    cadence_en: "PRODES annual (August); DETER daily/fortnightly.",
    cadence_pt: "PRODES anual (agosto); DETER diário/quinzenal.",
    acronym: "INPE",
    full: "Instituto Nacional de Pesquisas Espaciais",
    agency: "INPE · Brasil",
    jurisdiction: "Brasil (Amazonía Legal y bioma)",
    url_root: "http://terrabrasilis.dpi.inpe.br",
    cadence: "PRODES anual (agosto); DETER diario/quincenal.",
    methodology:
      "El INPE opera dos sistemas de monitoreo satelital de deforestación que son referencia mundial: PRODES (Programa de Cálculo del Desbosque de la Amazonía) publica la tasa anual oficial de pérdida de bosque primario para el ciclo agosto-julio, validada por imágenes Landsat/Sentinel a 30m con confirmación humana; DETER (Detección de Deforestación en Tiempo Real) emite alertas casi-diarias a partir de imágenes MODIS y CBERS, usadas por el IBAMA para fiscalización. Las series PRODES son la base de la línea de carbono brasileña ante UNFCCC.",
    tier: "primary",
  },
  BCRA: {
    key: "BCRA",
    methodology_en: "The BCRA publishes monetary, exchange-rate, financial and balance-of-payments statistics for Argentina, in addition to the Relevamiento de Expectativas de Mercado (REM), a monthly survey of consultancies and banks on inflation, GDP and the exchange rate. The series on international reserves, monetary base and M2/M3 aggregates are the primary reference over IMF International Financial Statistics. Following the 2016 statistical realignment, the series are internationally comparable; before that, flag a discontinuity.",
    methodology_pt: "O BCRA publica estatísticas monetárias, cambiais, financeiras e de balanço de pagamentos para a Argentina, além do Relevamiento de Expectativas de Mercado (REM), pesquisa mensal junto a consultorias e bancos sobre inflação, PIB e taxa de câmbio. As séries de reservas internacionais, base monetária e agregados M2/M3 são referência primária em relação ao IMF International Financial Statistics. Após o reordenamento estatístico de 2016, as séries são comparáveis internacionalmente; antes disso, sinalizar descontinuidade.",
    cadence_en: "Daily (quotation, rates); monthly (REM); quarterly (exchange balance).",
    cadence_pt: "Diária (cotação, taxas); mensal (REM); trimestral (balanço cambial).",
    acronym: "BCRA",
    full: "Banco Central de la República Argentina",
    agency: "BCRA · Argentina",
    jurisdiction: "Argentina",
    url_root: "https://www.bcra.gob.ar/PublicacionesEstadisticas/Principales_variables.asp",
    cadence: "Diaria (cotización, tasas); mensual (REM); trimestral (balance cambiario).",
    methodology:
      "El BCRA publica estadísticas monetarias, cambiarias, financieras y de balanza de pagos para Argentina, además del Relevamiento de Expectativas de Mercado (REM), encuesta mensual a consultoras y bancos sobre inflación, PIB y tipo de cambio. Las series de reservas internacionales, base monetaria y agregados M2/M3 son referencia primaria sobre IMF International Financial Statistics. Tras el reordenamiento estadístico de 2016, las series son comparables internacionalmente; previo, marcar discontinuidad.",
    tier: "primary",
  },
  BCV: {
    key: "BCV",
    methodology_en: "The BCV publishes Venezuelan monetary indicators, balance of payments and national accounts. Since 2016 its cadence and availability have been irregular and discontinuous; the official publications have been questioned by independent economists (OVF, Ecoanalítica) for divergences with alternative estimates. Futuros flags BCV series with an explicit coverage_warning and, where possible, cites parallel sources alongside (FMI WEO, OVF). The reported level should be treated as an official figure, not as an independently verifiable measure.",
    methodology_pt: "O BCV publica indicadores monetários, balanço de pagamentos e contas nacionais venezuelanas. Desde 2016 a cadência e a disponibilidade são irregulares e descontínuas; as publicações oficiais têm sido questionadas por economistas independentes (OVF, Ecoanalítica) por divergências com estimativas alternativas. A Futuros marca as séries do BCV com coverage_warning explícito e, quando possível, cita em paralelo fontes paralelas (FMI WEO, OVF). O nível reportado deve ser tratado como cifra oficial, não como medida independente verificável.",
    cadence_en: "Irregular (quarterly/annual closings with lag).",
    cadence_pt: "Irregular (fechamentos trimestrais/anuais com defasagem).",
    acronym: "BCV",
    full: "Banco Central de Venezuela",
    agency: "BCV · Venezuela",
    jurisdiction: "Venezuela",
    url_root: "https://www.bcv.org.ve",
    cadence: "Irregular (cierres trimestrales/anuales con desfase).",
    methodology:
      "El BCV publica indicadores monetarios, balanza de pagos y cuentas nacionales venezolanas. Desde 2016 la cadencia y disponibilidad es irregular y discontinua; las publicaciones oficiales han sido cuestionadas por economistas independientes (OVF, Ecoanalítica) por divergencias con estimaciones alternativas. Futuros marca series BCV con coverage_warning explícito y cuando sea posible cita en paralelo a fuentes paralelas (FMI WEO, OVF). El nivel reportado debe tratarse como cifra oficial, no como medida independiente verificable.",
    tier: "primary",
  },
  MINEDUC: {
    key: "MINEDUC",
    methodology_en: "The national Ministries of Education publish enrollment, coverage, standardized-assessment results and education spending. In Chile, MINEDUC runs the SIMCE test and publishes annual indicators as open data; in Guatemala and Ecuador, the ministries publish more sporadic bulletins. Ministerial figures tend to be higher than those of UNESCO UIS due to definitional differences (enrollment vs. effectively registered students), so Futuros prefers UIS or WB for international comparison and MINEDUC for national narrative.",
    methodology_pt: "Os Ministérios de Educação nacionais publicam matrícula, cobertura, resultados de avaliação padronizada e gasto educacional. No Chile, o MINEDUC opera o teste SIMCE e publica indicadores anuais em dados abertos; na Guatemala e no Equador, os ministérios publicam boletins mais esporádicos. As cifras ministeriais tendem a ser superiores às da UNESCO UIS por diferenças de definição (matrícula vs. inscritos efetivos), razão pela qual a Futuros prefere UIS ou WB para comparação internacional e MINEDUC para narrativa nacional.",
    cadence_en: "Annual (enrollment, SIMCE/SABER); irregular (thematic reports).",
    cadence_pt: "Anual (matrícula, SIMCE/SABER); irregular (relatórios temáticos).",
    acronym: "MINEDUC",
    full: "Ministerios de Educación nacionales",
    agency: "MINEDUC (varios: CHL, GTM, ECU, …)",
    jurisdiction: "País-específico",
    url_root: "https://www.mineduc.cl",
    cadence: "Anual (matrícula, SIMCE/SABER); irregular (informes temáticos).",
    methodology:
      "Los Ministerios de Educación nacionales publican matrícula, cobertura, resultados de evaluación estandarizada y gasto educativo. En Chile, MINEDUC opera la prueba SIMCE y publica indicadores anuales en datos abiertos; en Guatemala y Ecuador, los ministerios publican boletines más esporádicos. Las cifras ministeriales tienden a ser superiores a las de UNESCO UIS por diferencias de definición (matrícula vs. inscritos efectivos), por lo que Futuros prefiere UIS o WB para comparación internacional y MINEDUC para narrativa nacional.",
    tier: "primary",
  },
  MINDEF: {
    key: "MINDEF",
    methodology_en: "The Ministries of Defense publish operational statistics on the public security forces, homicides attributed to armed actors, captures and operation results. In Colombia, MinDefensa coordinates with the National Police and Medicina Legal and publishes the monthly citizen-security bulletin, with departmental rates. MinDef homicide figures may diverge slightly from those of Medicina Legal (INMLCF) due to classification rules; Futuros notes both when there is a material discrepancy.",
    methodology_pt: "Os Ministérios de Defesa publicam estatísticas operacionais da força pública, homicídios atribuídos a atores armados, capturas e resultados de operações. Na Colômbia, o MinDefensa coordena com a Policía Nacional e a Medicina Legal e publica o boletim mensal de segurança cidadã, com taxas departamentais. As cifras de homicídio do MinDef podem divergir levemente das da Medicina Legal (INMLCF) por regras de classificação; a Futuros assinala ambas quando há discrepância material.",
    cadence_en: "Monthly (security bulletins); annual (accountability report).",
    cadence_pt: "Mensal (boletins de segurança); anual (prestação de contas).",
    acronym: "MinDef",
    full: "Ministerios de Defensa nacionales",
    agency: "Ministerios de Defensa (varios: COL, CHL, BRA, …)",
    jurisdiction: "País-específico",
    url_root: "https://www.mindefensa.gov.co",
    cadence: "Mensual (boletines de seguridad); anual (rendición de cuentas).",
    methodology:
      "Los Ministerios de Defensa publican estadísticas operativas de fuerza pública, homicidios atribuidos a actores armados, capturas y resultados de operativos. En Colombia, MinDefensa coordina con Policía Nacional y Medicina Legal y publica el boletín mensual de seguridad ciudadana, con tasas departamentales. Las cifras de homicidio del MinDef pueden divergir levemente de las de Medicina Legal (INMLCF) por reglas de clasificación; Futuros señala ambas cuando hay discrepancia material.",
    tier: "primary",
  },
  MININT: {
    key: "MININT",
    methodology_en: "The Ministries of the Interior publish official statistics on crime, victimization and femicides, generally based on police-report data. In Uruguay, the Observatorio Nacional sobre Violencia y Criminalidad of the MinInterior publishes monthly data by department. The MinInterior femicide figures use the legal definition of the national law and may be lower than estimates from CSOs (Cotidiano Mujer, MUMALÁ) that include attempts and related femicides.",
    methodology_pt: "Os Ministérios do Interior publicam estatísticas oficiais de crimes, vitimização e feminicídios, geralmente com dados de denúncias policiais. No Uruguai, o Observatorio Nacional sobre Violencia y Criminalidad do MinInterior publica dados mensais por departamento. As cifras de feminicídio do MinInterior usam a definição jurídica da lei nacional e podem ser inferiores às estimativas de OSCs (Cotidiano Mujer, MUMALÁ) que incluem tentativas e feminicídios vinculados.",
    cadence_en: "Monthly (crime bulletin); annual (accountability report).",
    cadence_pt: "Mensal (boletim criminal); anual (prestação de contas).",
    acronym: "MinInt",
    full: "Ministerios del Interior",
    agency: "Ministerios del Interior (varios: URY, CHL, ARG, …)",
    jurisdiction: "País-específico",
    url_root: "https://www.minterior.gub.uy",
    cadence: "Mensual (boletín delictivo); anual (rendición).",
    methodology:
      "Los Ministerios del Interior publican estadísticas oficiales de delitos, victimización y femicidios, generalmente con datos de denuncias policiales. En Uruguay, el Observatorio Nacional sobre Violencia y Criminalidad del MinInterior publica datos mensuales por departamento. Las cifras de femicidio del MinInterior usan la definición jurídica de la ley nacional y pueden ser inferiores a estimaciones de OSC (Cotidiano Mujer, MUMALÁ) que incluyen tentativas y femicidios vinculados.",
    tier: "primary",
  },
  MEP: {
    key: "MEP",
    methodology_en: "Costa Rica's MEP produces the official statistics of the Costa Rican education system: coverage by level, intra-year and inter-year dropout, quality indicators and FARO test results. The series are published by the Departamento de Análisis Estadístico and are the main input for the Estado de la Educación (CONARE). Coverage is exhaustive for preschool/primary/secondary; less disaggregated for technical education.",
    methodology_pt: "O MEP da Costa Rica produz as estatísticas oficiais do sistema educacional costarriquenho: cobertura por nível, evasão intra-anual e interanual, indicadores de qualidade e resultados das provas FARO. As séries são publicadas no Departamento de Análisis Estadístico e são o principal insumo do Estado de la Educación (CONARE). A cobertura é exaustiva na pré-escola/ensino primário/ensino secundário; menos desagregada para educação técnica.",
    cadence_en: "Annual (coverage, enrollment, dropout); triennial (status report).",
    cadence_pt: "Anual (cobertura, matrícula, evasão); trienal (relatório de estado).",
    acronym: "MEP",
    full: "Ministerio de Educación Pública",
    agency: "MEP · Costa Rica",
    jurisdiction: "Costa Rica",
    url_root: "https://www.mep.go.cr",
    cadence: "Anual (cobertura, matrícula, deserción); trianual (informe estado).",
    methodology:
      "El MEP de Costa Rica produce las estadísticas oficiales del sistema educativo costarricense: cobertura por nivel, deserción intra-anual e inter-anual, indicadores de calidad y resultados de pruebas FARO. Las series se publican en el Departamento de Análisis Estadístico y son insumo principal del Estado de la Educación (CONARE). Cobertura es exhaustiva en preescolar/primaria/secundaria; menos desagregada para educación técnica.",
    tier: "primary",
  },
  MICITT: {
    key: "MICITT",
    methodology_en: "MICITT publishes Costa Rica's official science, technology and innovation indicators: R&D investment (% of GDP), scientific personnel, patents and bibliometrics, as well as ICT indicators (Internet penetration, broadband, digital divide). It conducts the Encuesta Nacional de Ciencia, Tecnología e Innovación every 2-3 years. For internationally comparable indicators, MICITT aligns with the RICYT/OEI manual; its Internet-penetration figures may be higher than ITU's because they include data-only mobile connections.",
    methodology_pt: "O MICITT publica os indicadores oficiais costarriquenhos de ciência, tecnologia e inovação: investimento em P&D (% do PIB), pessoal científico, patentes e bibliometria, bem como indicadores de TIC (penetração de Internet, banda larga, brecha digital). Conduz a Encuesta Nacional de Ciencia, Tecnología e Innovación a cada 2-3 anos. Para indicadores comparáveis internacionalmente, o MICITT alinha-se ao manual RICYT/OEI; suas cifras de penetração de Internet podem ser superiores às da ITU por incluir conexões móveis somente de dados.",
    cadence_en: "Annual (ICT and STI indicators); irregular (thematic surveys).",
    cadence_pt: "Anual (indicadores de TIC e CTI); irregular (pesquisas temáticas).",
    acronym: "MICITT",
    full: "Ministerio de Ciencia, Innovación, Tecnología y Telecomunicaciones",
    agency: "MICITT · Costa Rica",
    jurisdiction: "Costa Rica",
    url_root: "https://www.micitt.go.cr",
    cadence: "Anual (indicadores TIC y CTI); irregular (encuestas temáticas).",
    methodology:
      "El MICITT publica los indicadores oficiales costarricenses de ciencia, tecnología e innovación: inversión I+D (% PIB), personal científico, patentes y bibliometría, así como indicadores TIC (penetración de Internet, banda ancha, brecha digital). Conduce la Encuesta Nacional de Ciencia, Tecnología e Innovación cada 2-3 años. Para indicadores comparables internacionalmente, MICITT alinea con el manual RICYT/OEI; sus cifras de penetración de Internet pueden ser superiores a ITU por incluir conexiones móviles solo-datos.",
    tier: "primary",
  },
  INMLCF: {
    key: "INMLCF",
    methodology_en: "The INMLCF is Colombia's official forensic entity and publishes the Forensis yearbook with exhaustive statistics on violent deaths (homicides, suicides, traffic accidents, others), personal injuries and domestic/sexual violence. The figures are based on autopsies and forensic reports carried out directly by the institute. INMLCF homicide rates tend to be slightly higher than MinDefensa's because they include deaths under judicial clarification. For the time series of Colombian homicides, Forensis is the primary reference.",
    methodology_pt: "O INMLCF é a entidade forense oficial da Colômbia e publica o anuário Forensis com estatísticas exaustivas de mortes violentas (homicídios, suicídios, acidentes de trânsito, outras), lesões pessoais e violência intrafamiliar/sexual. As cifras baseiam-se em necropsias e laudos realizados diretamente pelo instituto. As taxas de homicídio do INMLCF tendem a ser ligeiramente superiores às do MinDefensa por incluir mortes em processo de esclarecimento judicial. Para a série temporal de homicídios colombianos, o Forensis é a referência primária.",
    cadence_en: "Annual Forensis; monthly bulletins.",
    cadence_pt: "Anual Forensis; mensal boletins.",
    acronym: "MedLegal",
    full: "Instituto Nacional de Medicina Legal y Ciencias Forenses",
    agency: "INMLCF · Colombia",
    jurisdiction: "Colombia",
    url_root: "https://www.medicinalegal.gov.co",
    cadence: "Anual Forensis; mensual boletines.",
    methodology:
      "El INMLCF es la entidad forense oficial de Colombia y publica el anuario Forensis con estadísticas exhaustivas de muertes violentas (homicidios, suicidios, accidentes de tránsito, otras), lesiones personales y violencia intrafamiliar/sexual. Las cifras se basan en necropsias y dictámenes realizados directamente por el instituto. Las tasas de homicidio del INMLCF tienden a ser ligeramente superiores a las del MinDefensa por incluir muertes en proceso de aclaración judicial. Para serie temporal de homicidios colombianos, Forensis es la referencia primaria.",
    tier: "primary",
  },
  SESNSP: {
    key: "SESNSP",
    methodology_en: "The SESNSP consolidates Mexico's official statistics on common-jurisdiction criminal incidence (intentional homicides, femicides, kidnappings, extortion, thefts) reported monthly by the 32 federal entities. The figures are published with municipal disaggregation. For homicides, SESNSP statistics (investigation files) are lower than INEGI's (deaths by assault), because some homicides never reach a formal investigation; Futuros prefers INEGI for the absolute rate and SESNSP for monthly subnational trend.",
    methodology_pt: "O SESNSP consolida as estatísticas oficiais mexicanas de incidência criminal do foro comum (homicídios dolosos, feminicídios, sequestros, extorsão, roubos) reportadas mensalmente pelas 32 entidades federativas. As cifras são publicadas com desagregação municipal. Para homicídios, as estatísticas do SESNSP (inquéritos de investigação) são inferiores às do INEGI (óbitos por agressão), porque alguns homicídios não chegam a investigação formal; a Futuros prefere INEGI para a taxa absoluta e SESNSP para a tendência mensal subnacional.",
    cadence_en: "Monthly (criminal incidence).",
    cadence_pt: "Mensal (incidência criminal).",
    acronym: "SESNSP",
    full: "Secretariado Ejecutivo del Sistema Nacional de Seguridad Pública",
    agency: "SESNSP · México",
    jurisdiction: "México",
    url_root: "https://www.gob.mx/sesnsp",
    cadence: "Mensual (incidencia delictiva).",
    methodology:
      "El SESNSP consolida las estadísticas oficiales mexicanas de incidencia delictiva del fuero común (homicidios dolosos, feminicidios, secuestros, extorsión, robos) reportadas mensualmente por las 32 entidades federativas. Las cifras se publican con desagregación municipal. Para homicidios, las estadísticas del SESNSP (carpetas de investigación) son inferiores a las de INEGI (defunciones por agresión), porque algunos homicidios no llegan a investigación formal; Futuros prefiere INEGI para tasa absoluta y SESNSP para tendencia mensual subnacional.",
    tier: "primary",
  },
  JNE: {
    key: "JNE",
    methodology_en: "The JNE is Peru's electoral authority responsible for organizing and validating general, regional, municipal elections and referendums. It publishes official results, the electoral roll, the register of political organizations and campaign financing. Its figures are the legally binding source of electoral results in Peru; INFOgob (a JNE subportal) provides open historical datasets.",
    methodology_pt: "O JNE é a autoridade eleitoral peruana encarregada de organizar e validar eleições gerais, regionais, municipais e referendos. Publica resultados oficiais, cadastro eleitoral, registro de organizações políticas e financiamento. Suas cifras são a fonte juridicamente vinculante dos resultados eleitorais no Peru; o INFOgob (subportal do JNE) fornece datasets abertos históricos.",
    cadence_en: "Per electoral process.",
    cadence_pt: "Por processo eleitoral.",
    acronym: "JNE",
    full: "Jurado Nacional de Elecciones",
    agency: "JNE · Perú",
    jurisdiction: "Perú",
    url_root: "https://www.jne.gob.pe",
    cadence: "Por proceso electoral.",
    methodology:
      "El JNE es la autoridad electoral peruana encargada de organizar y validar elecciones generales, regionales, municipales y referéndums. Publica resultados oficiales, padrón electoral, registro de organizaciones políticas y financiamiento. Sus cifras son la fuente jurídicamente vinculante de resultados electorales en Perú; el INFOgob (subportal del JNE) provee datasets abiertos históricos.",
    tier: "primary",
  },
  CRE: {
    key: "CRE",
    methodology_en: "The energy regulatory commissions publish regulated tariffs, wholesale market dispatch data, capacity factor by technology, and generation permits. In Mexico, the CRE consolidates statistics of the Sistema Eléctrico Nacional; in Chile, its counterpart (CNE) publishes the Anuario Estadístico de Energía. For actual (not installed) renewable generation indicators, CRE/CNE are the preferred source over IRENA because they include unavailability and curtailment.",
    methodology_pt: "As comissões reguladoras de energia publicam tarifas reguladas, dados de despacho do mercado atacadista, fator de capacidade por tecnologia e permissões de geração. No México, a CRE consolida estatísticas do Sistema Eléctrico Nacional; no Chile, a equivalente (CNE) publica o Anuario Estadístico de Energía. Para indicadores de geração renovável real (não instalada), CRE/CNE são a fonte preferencial em relação à IRENA por incluírem indisponibilidade e curtailment.",
    cadence_en: "Monthly (tariffs, dispatch); annual (sector statistics).",
    cadence_pt: "Mensal (tarifas, despacho); anual (estatísticas setoriais).",
    acronym: "CRE",
    full: "Comisión Reguladora de Energía",
    agency: "CRE (varios: MEX, CHL como Comisión Nacional de Energía)",
    jurisdiction: "México / Chile",
    url_root: "https://www.gob.mx/cre",
    cadence: "Mensual (tarifas, despacho); anual (estadísticas sectoriales).",
    methodology:
      "Las Comisiones Reguladoras de Energía publican tarifas reguladas, datos de despacho del mercado mayorista, factor de capacidad por tecnología y permisos de generación. En México, la CRE consolida estadísticas del Sistema Eléctrico Nacional; en Chile, la equivalente (CNE) publica el Anuario Estadístico de Energía. Para indicadores de generación renovable real (no instalada), CRE/CNE son la fuente preferente sobre IRENA por incluir indisponibilidad y curtailment.",
    tier: "primary",
  },
  SENER: {
    key: "SENER",
    methodology_en: "SENER is the Mexican federal body responsible for energy policy. It publishes the annual Balance Nacional de Energía (BNE) with complete flows of production, transformation and consumption by sector and by source, and the decennial Programa de Desarrollo del Sistema Eléctrico Nacional (PRODESEN). The BNE is the primary national source for the Mexican energy matrix; its clean-generation figures under the LIE differ from the IRENA renewable definition because they include efficient cogeneration, nuclear and large hydroelectric plants.",
    methodology_pt: "A SENER é o órgão federal mexicano responsável pela política energética. Publica o Balance Nacional de Energía (BNE) anual com fluxos completos de produção, transformação e consumo por setor e por fonte, e o Programa de Desarrollo del Sistema Eléctrico Nacional (PRODESEN) decenal. O BNE é a fonte primária nacional para a matriz energética mexicana; seus números de geração limpa sob a LIE diferem da definição renovável da IRENA por incluírem cogeração eficiente, nuclear e grandes hidrelétricas.",
    cadence_en: "Annual (Balance Nacional de Energía); monthly (bulletins).",
    cadence_pt: "Anual (Balance Nacional de Energía); mensal (boletins).",
    acronym: "SENER",
    full: "Secretaría de Energía",
    agency: "SENER · México",
    jurisdiction: "México",
    url_root: "https://www.gob.mx/sener",
    cadence: "Anual (Balance Nacional de Energía); mensual (boletines).",
    methodology:
      "La SENER es el órgano federal mexicano responsable de la política energética. Publica el Balance Nacional de Energía (BNE) anual con flujos completos de producción, transformación y consumo por sector y por fuente, y el Programa de Desarrollo del Sistema Eléctrico Nacional (PRODESEN) decenal. El BNE es la fuente primaria nacional para la matriz energética mexicana; sus números de generación limpia bajo la LIE difieren de la definición renovable IRENA por incluir cogeneración eficiente, nuclear y grandes hidroeléctricas.",
    tier: "primary",
  },
  COCHILCO: {
    key: "COCHILCO",
    methodology_en: "COCHILCO is the Chilean state technical body specialized in copper and other strategic minerals (lithium, molybdenum). It publishes the Anuario de Estadísticas del Cobre y Otros Minerales with national and world production by mine, average ore grades, C1/C2/C3 costs, and market projections. It is the preferred primary source over USGS Mineral Commodity Summaries for Chilean figures and for a disaggregated historical series of the world copper market. Lithium figures have been migrating to monthly publication since 2024.",
    methodology_pt: "A COCHILCO é o organismo técnico do Estado chileno especializado em cobre e outros minerais estratégicos (lítio, molibdênio). Publica o Anuario de Estadísticas del Cobre y Otros Minerales com produção nacional e mundial por mina, teores médios, custos C1/C2/C3 e projeções de mercado. É a fonte primária preferencial em relação ao USGS Mineral Commodity Summaries para cifras chilenas e para a série histórica desagregada do mercado mundial do cobre. As cifras de lítio estão migrando para publicação mensal desde 2024.",
    cadence_en: "Monthly (production and price bulletins); annual (yearbook).",
    cadence_pt: "Mensal (boletins de produção e preço); anual (anuário).",
    acronym: "COCHILCO",
    full: "Comisión Chilena del Cobre",
    agency: "COCHILCO · Chile",
    jurisdiction: "Chile (mercado mundial cobre y litio)",
    url_root: "https://www.cochilco.cl",
    cadence: "Mensual (boletines de producción y precio); anual (anuario).",
    methodology:
      "COCHILCO es el organismo técnico del Estado chileno especializado en cobre y otros minerales estratégicos (litio, molibdeno). Publica el Anuario de Estadísticas del Cobre y Otros Minerales con producción nacional y mundial por mina, leyes promedio, costos C1/C2/C3, y proyecciones de mercado. Es la fuente primaria preferente sobre USGS Mineral Commodity Summaries para cifras chilenas y para serie histórica desagregada del mercado mundial del cobre. Las cifras de litio están migrando a publicación mensual desde 2024.",
    tier: "primary",
  },
  ITAIPU: {
    key: "ITAIPU",
    methodology_en: "Itaipu Binacional operates the 14 GW dam on the Paraná River shared between Brazil and Paraguay under the 1973 treaty. It publishes annual reports with generation, distribution between ANDE (Paraguay) and Eletrobras (Brazil), tariff, and operating costs. The assignment tariff (modality A) and contracted-capacity tariff (modality B) are renegotiated annually; Annex C of the treaty was renegotiated in 2024 and the new terms have been in force since 2024-2025. It is the primary source for analysis of Paraguayan energy sovereignty.",
    methodology_pt: "A Itaipu Binacional opera a barragem de 14 GW sobre o rio Paraná compartilhada entre Brasil e Paraguai sob o tratado de 1973. Publica informes anuais com geração, distribuição entre ANDE (Paraguai) e Eletrobras (Brasil), tarifa e custos operacionais. A tarifa de cessão (modalidade A) e de potência contratada (modalidade B) é renegociada anualmente; o Anexo C do tratado foi renegociado em 2024 e os novos termos vigoram desde 2024-2025. É a fonte primária para análise de soberania energética paraguaia.",
    cadence_en: "Annual (technical report); ad hoc (tariff, distribution).",
    cadence_pt: "Anual (informe técnico); pontual (tarifa, distribuição).",
    acronym: "Itaipú",
    full: "Itaipu Binacional",
    agency: "Itaipu Binacional (Brasil/Paraguay)",
    jurisdiction: "Brasil y Paraguay (hidroeléctrica binacional)",
    url_root: "https://www.itaipu.gov.br",
    cadence: "Anual (informe técnico); puntual (tarifa, distribución).",
    methodology:
      "Itaipu Binacional opera la represa de 14 GW sobre el río Paraná compartida entre Brasil y Paraguay bajo el tratado de 1973. Publica informes anuales con generación, distribución entre ANDE (Paraguay) y Eletrobras (Brasil), tarifa, y costos operativos. La tarifa de cesión (modalidad A) y de potencia contratada (modalidad B) se renegocia anualmente; el Anexo C del tratado se renegoció en 2024 y los nuevos términos rigen desde 2024-2025. Es la fuente primaria para análisis de soberanía energética paraguaya.",
    tier: "primary",
  },
  ANDE: {
    key: "ANDE",
    methodology_en: "ANDE is the vertically integrated state-owned company that supplies electricity to Paraguay, the exclusive importer of Paraguay's share of Itaipú and Yacyretá. It publishes an annual report with generation, distribution, sales by sector, technical and non-technical losses (~25%), and revenues. Its industrial and residential tariff schedules are a primary reference for analysis of electricity competitiveness in the Southern Cone.",
    methodology_pt: "A ANDE é a empresa estatal verticalmente integrada que fornece eletricidade ao Paraguai, importadora exclusiva da cota paraguaia de Itaipú e de Yacyretá. Publica relatório anual com geração, distribuição, vendas por setor, perdas técnicas e não técnicas (~25%) e receitas. Seus quadros tarifários industriais e residenciais são referência primária para análise de competitividade elétrica do Cone Sul.",
    cadence_en: "Annual (report); monthly (operating statistics).",
    cadence_pt: "Anual (relatório); mensal (estatísticas operacionais).",
    acronym: "ANDE",
    full: "Administración Nacional de Electricidad",
    agency: "ANDE · Paraguay",
    jurisdiction: "Paraguay",
    url_root: "https://www.ande.gov.py",
    cadence: "Anual (memoria); mensual (estadísticas operativas).",
    methodology:
      "ANDE es la empresa estatal verticalmente integrada que provee electricidad a Paraguay, importadora exclusiva de la cuota paraguaya de Itaipú y de Yacyretá. Publica memoria anual con generación, distribución, ventas por sector, pérdidas técnicas y no-técnicas (~25%), e ingresos. Sus pliegos tarifarios industriales y residenciales son referencia primaria para análisis de competitividad eléctrica del Cono Sur.",
    tier: "primary",
  },
  YLB: {
    key: "YLB",
    methodology_en: "YLB is the Bolivian state-owned company responsible for the state lithium value chain, from exploration to industrialization (carbonate, hydroxide, batteries). It publishes executive reports with certified reserves (23 Mt in 2024 per SRK certification), installed capacity of pilot and industrial plants, and progress on the agreements with the CBC (China) and Uranium One (Russia) consortia for direct lithium extraction. YLB reserve figures are significantly higher than the proven reserves reported by USGS, because they use a contingent-resources definition rather than commercial reserves.",
    methodology_pt: "A YLB é a empresa pública boliviana responsável pela cadeia estatal do lítio, desde a exploração até a industrialização (carbonato, hidróxido, baterias). Publica informes executivos com reservas certificadas (23 Mt em 2024 segundo certificação da SRK), capacidade instalada de plantas piloto e industriais, e o andamento dos acordos com os consórcios CBC (China) e Uranium One (Rússia) para extração direta de lítio. Os dados de reservas da YLB são significativamente superiores às reservas provadas reportadas pelo USGS, por usarem a definição de recursos contingentes em vez de reservas comerciais.",
    cadence_en: "Irregular (executive reports by project).",
    cadence_pt: "Irregular (informes executivos por projeto).",
    acronym: "YLB",
    full: "Yacimientos de Litio Bolivianos",
    agency: "YLB · Bolivia (Ministerio de Hidrocarburos y Energías)",
    jurisdiction: "Bolivia (Salar de Uyuni y otros)",
    url_root: "https://www.ylb.gob.bo",
    cadence: "Irregular (informes ejecutivos por proyecto).",
    methodology:
      "YLB es la empresa pública boliviana responsable de la cadena estatal del litio, desde exploración hasta industrialización (carbonato, hidróxido, baterías). Publica informes ejecutivos con reservas certificadas (23 Mt en 2024 según certificación SRK), capacidad instalada de plantas piloto e industriales, y avance de los acuerdos con consorcios CBC (China) y Uranium One (Rusia) para extracción directa de litio. Los datos de reservas YLB son significativamente superiores a las reservas probadas reportadas por USGS, por usar definición de recursos contingentes vs. reservas comerciales.",
    tier: "primary",
  },
  IMF: {
    key: "IMF",
    methodology_en: "The IMF publishes the World Economic Outlook (WEO) with harmonized macro projections and estimates for 195 economies: GDP, inflation, unemployment, fiscal balance and debt. International Financial Statistics (IFS) provides monthly balance-of-payments, monetary and exchange-rate series. The annual Article IV reports document per-country diagnostics and recommendations. For LATAM, WEO figures are usually cited as a macro benchmark alongside national ones; the IMF uses primary data from central banks but applies its own harmonization.",
    methodology_pt: "O FMI publica o World Economic Outlook (WEO) com projeções e estimativas macro harmonizadas para 195 economias: PIB, inflação, desemprego, balanço fiscal e dívida. As International Financial Statistics (IFS) fornecem séries mensais de balanço de pagamentos, monetárias e cambiais. Os informes Article IV anuais por país documentam diagnósticos e recomendações. Para a LATAM, as cifras do WEO costumam ser citadas como benchmark macro ao lado das nacionais; o FMI utiliza dados primários dos bancos centrais, mas aplica harmonização própria.",
    cadence_en: "WEO semiannual (April/October); IFS monthly; Article IV annual.",
    cadence_pt: "WEO semestral (abril/outubro); IFS mensal; Article IV anual.",
    acronym: "FMI",
    full: "International Monetary Fund · World Economic Outlook / IFS",
    agency: "Fondo Monetario Internacional",
    jurisdiction: "Global",
    url_root: "https://www.imf.org/en/Publications/WEO",
    // WEO citation ids are `imf-weo-<code>-<iso3>[-<year>]`; the <code> slug maps
    // 1:1 to the IMF WEO indicator (dashes → underscores, e.g. ngdp-rpch →
    // NGDP_RPCH). Deep-link to the IMF DataMapper per-country indicator view
    // (the primary source) instead of any re-publisher. Country is ISO3
    // (verified: …/NGDP_RPCH@WEO/ARG renders "Argentina · Real GDP growth").
    url_template: (id) => {
      const m = id.match(/^imf-weo-(.+?)-([a-z]{3})(?:-\d{4})?$/i);
      if (m && ISO3_TO_ISO2_WB[m[2].toUpperCase()]) {
        return `https://www.imf.org/external/datamapper/${m[1].replace(/-/g, "_").toUpperCase()}@WEO/${m[2].toUpperCase()}`;
      }
      // latam/world aggregate or unparseable → indicator-level page if derivable.
      const a = id.match(/^imf-weo-(.+?)-(?:latam|world)(?:-\d{4})?$/i);
      if (a) return `https://www.imf.org/external/datamapper/${a[1].replace(/-/g, "_").toUpperCase()}@WEO`;
      return "https://www.imf.org/external/datamapper/datasets/WEO";
    },
    cadence: "WEO semestral (abril/octubre); IFS mensual; Article IV anual.",
    methodology:
      "El FMI publica el World Economic Outlook (WEO) con proyecciones y estimaciones macro armonizadas para 195 economías: PIB, inflación, desempleo, balanza fiscal y deuda. International Financial Statistics (IFS) provee series mensuales de balanza de pagos, monetario y cambiario. Los informes Article IV anuales por país documentan diagnósticos y recomendaciones. Para LATAM, las cifras WEO suelen citarse como benchmark macro junto a las nacionales; el FMI utiliza datos primarios de bancos centrales pero aplica armonización propia.",
    tier: "primary",
  },
  ITU: {
    key: "ITU",
    methodology_en: "The ITU is the UN specialized agency for information and communication technologies. It publishes Measuring Digital Development annually with harmonized ICT indicators: mobile telephony penetration, fixed and mobile broadband, Internet users, and the gender and age digital divide. The data come from national regulators (in LATAM: CRC Colombia, SUBTEL Chile, MICITT Costa Rica, IFT Mexico) and are the canonical basis for international comparison. ITU series can diverge from demand-side measurements (household surveys) because they measure subscriptions, not effective users.",
    methodology_pt: "A UIT é a agência especializada da ONU para tecnologias da informação e comunicação. Publica anualmente o Measuring Digital Development com indicadores de TIC harmonizados: penetração de telefonia móvel, banda larga fixa e móvel, usuários de Internet, e a brecha digital de gênero e idade. Os dados provêm dos reguladores nacionais (na LATAM: CRC Colômbia, SUBTEL Chile, MICITT Costa Rica, IFT México) e são a base canônica de comparação internacional. As séries da UIT podem divergir de medições de demanda (pesquisas domiciliares) porque medem assinaturas, não usuários efetivos.",
    cadence_en: "Annual (ICT statistics); irregular (thematic studies).",
    cadence_pt: "Anual (estatísticas de TIC); irregular (estudos temáticos).",
    acronym: "UIT",
    full: "International Telecommunications Union · DataHub",
    agency: "Unión Internacional de Telecomunicaciones (ONU)",
    jurisdiction: "Global",
    url_root: "https://datahub.itu.int",
    cadence: "Anual (Estadísticas TIC); irregular (estudios temáticos).",
    methodology:
      "La UIT es la agencia especializada de la ONU para tecnologías de la información y comunicación. Publica anualmente Measuring Digital Development con indicadores TIC armonizados: penetración de telefonía móvil, banda ancha fija y móvil, usuarios de Internet, brecha digital de género y edad. Los datos provienen de los reguladores nacionales (en LATAM: CRC Colombia, SUBTEL Chile, MICITT Costa Rica, IFT México) y son la base canónica de comparación internacional. Las series UIT pueden divergir de mediciones de demanda (encuestas de hogares) porque miden suscripciones, no usuarios efectivos.",
    tier: "primary",
  },
  USGS: {
    key: "USGS",
    methodology_en: "The USGS publishes Mineral Commodity Summaries (MCS) annually, with world production, reserves, identified resources, trade and apparent consumption for ~90 non-fuel minerals, including copper, lithium, iron, gold, silver and rare earths. The data come from corporate reports, national agencies (in LATAM: COCHILCO, SGM Mexico, ANM Brazil) and USGS monitoring. USGS reserves use a restrictive definition (proven, currently commercial); they differ from contingent resources reported by national agencies (YLB, ENAMI). It is the primary global reference for analysis of critical-mineral markets.",
    methodology_pt: "O USGS publica anualmente os Mineral Commodity Summaries (MCS) com produção mundial, reservas, recursos identificados, comércio e consumo aparente para ~90 minerais não combustíveis, incluindo cobre, lítio, ferro, ouro, prata e terras raras. Os dados provêm de relatórios corporativos, agências nacionais (na LATAM: COCHILCO, SGM México, ANM Brasil) e do monitoramento do USGS. As reservas do USGS usam definição restritiva (provadas, comercialmente atuais); diferem dos recursos contingentes reportados por agências nacionais (YLB, ENAMI). É a referência primária global para análise de mercados de minerais críticos.",
    cadence_en: "Annual (Mineral Commodity Summaries, January).",
    cadence_pt: "Anual (Mineral Commodity Summaries, janeiro).",
    acronym: "USGS",
    full: "U.S. Geological Survey · Mineral Commodity Summaries",
    agency: "U.S. Geological Survey",
    jurisdiction: "Global (mercados de minerales)",
    url_root: "https://www.usgs.gov/centers/national-minerals-information-center",
    cadence: "Anual (Mineral Commodity Summaries, enero).",
    methodology:
      "El USGS publica anualmente Mineral Commodity Summaries (MCS) con producción mundial, reservas, recursos identificados, comercio y consumo aparente para ~90 minerales no-combustibles, incluyendo cobre, litio, hierro, oro, plata y tierras raras. Los datos provienen de reportes corporativos, agencias nacionales (en LATAM: COCHILCO, SGM México, ANM Brasil) y monitoreo del USGS. Las reservas USGS usan definición restrictiva (probadas, comerciales actuales); difieren de recursos contingentes reportados por agencias nacionales (YLB, ENAMI). Es la referencia primaria global para análisis de mercados de minerales críticos.",
    tier: "primary",
  },
  CELAC: {
    key: "CELAC",
    methodology_en: "CELAC is the intergovernmental mechanism that brings together the 33 states of Latin America and the Caribbean, without a permanent secretariat and under a rotating pro-tempore presidency. Its instruments relevant to Futuros are summit declarations (including the digital and AI agenda), action plans, and coordination with CARICOM, MERCOSUR, CAN, SICA, ALBA and AP. CELAC does not produce primary statistics; the citations mark consensus positions or documented dissents of the member states. The 2024 Antigua and Barbuda declaration on AI is a recent regional reference.",
    methodology_pt: "A CELAC é o mecanismo intergovernamental que reúne os 33 estados da América Latina e do Caribe, sem secretaria permanente e sob presidência pro-tempore rotativa. Seus instrumentos relevantes para o Futuros são declarações de cúpula (incluindo agenda digital e de IA), planos de ação e a articulação com CARICOM, MERCOSUL, CAN, SICA, ALBA e AP. A CELAC não produz estatísticas primárias; as citações marcam posições consensuadas ou dissensos documentados dos estados membros. A declaração de Antígua e Barbuda de 2024 sobre IA é referência regional recente.",
    cadence_en: "Annual summits; ad-hoc declarations.",
    cadence_pt: "Cúpulas anuais; declarações ad-hoc.",
    acronym: "CELAC",
    full: "Comunidad de Estados Latinoamericanos y Caribeños",
    agency: "CELAC (mecanismo intergubernamental, sin secretaría permanente)",
    jurisdiction: "América Latina y el Caribe (33 estados)",
    url_root: "https://celacinternational.org",
    cadence: "Cumbres anuales; declaraciones ad-hoc.",
    methodology:
      "La CELAC es el mecanismo intergubernamental que reúne a los 33 estados de América Latina y el Caribe, sin secretaría permanente y bajo presidencia pro-tempore rotatoria. Sus instrumentos relevantes para Futuros son declaraciones de cumbre (incluyendo agenda digital y IA), planes de acción y la articulación con CARICOM, MERCOSUR, CAN, SICA, ALBA y AP. CELAC no produce estadísticas primarias; las citas marcan posiciones consensuadas o disensos documentados de los estados miembros. La declaración de Antigua y Barbuda 2024 sobre IA es referente regional reciente.",
    tier: "primary",
  },
  UCA: {
    key: "UCA",
    methodology_en: "The Argentine Social Debt Observatory (ODSA) of the Universidad Católica Argentina (UCA) runs the Encuesta de la Deuda Social Argentina (EDSA), a quarterly household survey with a representative urban sample of large and medium-sized metropolitan areas since 2004. It measures multidimensional poverty, income, housing conditions, health, employment and subjective well-being. UCA poverty figures are usually released earlier than, and are sometimes higher than, those of INDEC because they use updated regional consumption baskets and are published more quickly. It is the leading academic source for tracking poverty in Argentina, complementary to INDEC-EPH.",
    methodology_pt: "O Observatório da Dívida Social Argentina (ODSA) da Universidad Católica Argentina (UCA) conduz a Encuesta de la Deuda Social Argentina (EDSA), pesquisa domiciliar trimestral com amostra urbana representativa de aglomerados grandes e médios desde 2004. Mede pobreza multidimensional, renda, habitação, saúde, trabalho e bem-estar subjetivo. Os números de pobreza da UCA costumam ser divulgados antes e, por vezes, são superiores aos do INDEC, pois utilizam cestas regionais atualizadas e publicação mais rápida. É a principal fonte acadêmica de acompanhamento da pobreza argentina, complementar ao INDEC-EPH.",
    cadence_en: "Quarterly and annual (social debt survey).",
    cadence_pt: "Trimestral e anual (pesquisa da dívida social).",
    acronym: "UCA",
    full: "Observatorio de la Deuda Social Argentina · Universidad Católica Argentina",
    agency: "ODSA · UCA",
    jurisdiction: "Argentina",
    url_root: "https://uca.edu.ar/es/observatorio-de-la-deuda-social-argentina",
    cadence: "Trimestral y anual (encuesta de la deuda social).",
    methodology:
      "El Observatorio de la Deuda Social Argentina (ODSA) de la Universidad Católica Argentina (UCA) opera la Encuesta de la Deuda Social Argentina (EDSA), encuesta de hogares trimestral con muestra representativa urbana de aglomerados grandes y medianos desde 2004. Mide pobreza multidimensional, ingresos, hábitat, salud, trabajo y bienestar subjetivo. Las cifras de pobreza UCA suelen ser anteriores y a veces superiores a las del INDEC porque utilizan canastas regionales actualizadas y publicación más rápida. Es la principal fuente académica de seguimiento de pobreza argentina, complementaria a INDEC-EPH.",
    tier: "secondary",
  },
  COTIDIANO: {
    key: "COTIDIANO",
    methodology_en: "Cotidiano Mujer is a Uruguayan feminist organization that has run the observatory Mujeres Aún Caminamos since 1985, with independent monitoring of femicides and gender-based violence. Its count broadens the legal definition used by the MinInterior by including linked femicides (the murder of children, partners, or third parties connected to the femicide) and documented attempts. Cotidiano figures are typically 30-50% higher than those of the MinInterior and are the reference point for analysis of regional feminist movements. To be triangulated with Casa de la Mujer (Paraguay), MUMALÁ (Argentina) and Red Chilena Contra la Violencia.",
    methodology_pt: "A Cotidiano Mujer é uma organização feminista uruguaia que opera desde 1985 o observatório Mujeres Aún Caminamos, com monitoramento independente de femicídios e violência de gênero. Sua contagem amplia a definição legal do MinInterior ao incluir femicídios vinculados (assassinato de crianças, parceiros e terceiros relacionados ao femicídio) e tentativas documentadas. Os números da Cotidiano são tipicamente 30-50% superiores aos do MinInterior e são a referência para análise de movimentos feministas regionais. Triangular com a Casa de la Mujer (Paraguai), a MUMALÁ (Argentina) e a Red Chilena Contra la Violencia.",
    cadence_en: "Annual (main report); monthly (alerts).",
    cadence_pt: "Anual (relatório principal); mensal (alertas).",
    acronym: "Cotidiano",
    full: "Cotidiano Mujer · Observatorio de Femicidios",
    agency: "Cotidiano Mujer (OSC, Uruguay)",
    jurisdiction: "Uruguay",
    url_root: "https://www.cotidianomujer.org.uy",
    cadence: "Anual (informe principal); mensual (alertas).",
    methodology:
      "Cotidiano Mujer es una organización feminista uruguaya que opera desde 1985 el observatorio Mujeres Aún Caminamos con monitoreo independiente de femicidios y violencia de género. Su conteo amplía la definición legal del MinInterior incluyendo femicidios vinculados (asesinato de niñas/os, parejas, terceros relacionados al femicidio) y tentativas documentadas. Las cifras Cotidiano son típicamente 30-50% superiores a las del MinInterior y son la referencia para análisis de movimientos feministas regionales. Triangular con Casa de la Mujer (Paraguay), MUMALÁ (Argentina) y Red Chilena Contra la Violencia.",
    tier: "secondary",
  },
  CIFRA: {
    key: "CIFRA",
    methodology_en: "Cifra is a Uruguayan consultancy founded by Adriana Raga that conducts a monthly national survey of public opinion and government performance, evaluation of political figures and agenda topics. Urban telephone sample of ~1,000 cases, margin of ±3pp. It has a strong track record of accuracy in Uruguayan electoral forecasts (2014, 2019, 2024). It is cited alongside Equipos Consultores, Factum and Opción for triangulation; none of the firms has a publicly known party affiliation.",
    methodology_pt: "A Cifra é uma consultoria uruguaia fundada por Adriana Raga, com pesquisa mensal nacional de opinião pública e desempenho governamental, avaliação de figuras políticas e temas de agenda. Amostra urbana telefônica de ~1.000 casos, margem de ±3pp. Possui histórico de alta precisão em previsões eleitorais uruguaias (2014, 2019, 2024). É citada junto a Equipos Consultores, Factum e Opción para triangulação; nenhuma dessas casas tem filiação partidária pública.",
    cadence_en: "Monthly (opinion survey); ad hoc (electoral studies).",
    cadence_pt: "Mensal (pesquisa de opinião); ad hoc (estudos eleitorais).",
    acronym: "Cifra",
    full: "Cifra Consultora",
    agency: "Cifra (consultora privada, Uruguay)",
    jurisdiction: "Uruguay",
    url_root: "https://www.cifra.com.uy",
    cadence: "Mensual (encuesta de opinión); ad-hoc (estudios electorales).",
    methodology:
      "Cifra es una consultora uruguaya fundada por Adriana Raga con encuesta mensual nacional de opinión pública y desempeño gubernamental, evaluación de figuras políticas y temas de agenda. Muestra urbana telefónica, ~1.000 casos, margen ±3pp. Histórico de exactitud alta en pronósticos electorales uruguayos (2014, 2019, 2024). Se cita junto a Equipos Consultores, Factum y Opción para triangulación; ninguna casa tiene afiliación partidaria pública.",
    tier: "secondary",
  },
  FACTUM: {
    key: "FACTUM",
    methodology_en: "Factum is a Uruguayan consultancy led by Eduardo Bottinelli that conducts a monthly national public-opinion survey, thematic panels and government evaluation. Urban face-to-face or telephone sample of ~1,000 cases. Together with Cifra, Equipos and Opción, it forms the set of firms with a documentable track record across three electoral cycles. To be triangulated when reporting margins and trends; report breakdown by age and region when available.",
    methodology_pt: "A Factum é uma consultoria uruguaia dirigida por Eduardo Bottinelli, com pesquisa mensal nacional de opinião pública, painéis temáticos e avaliação governamental. Amostra urbana presencial ou telefônica de ~1.000 casos. Junto a Cifra, Equipos e Opción, integra o conjunto de casas com histórico documentável ao longo de três ciclos eleitorais. Triangular para reportar margens e tendências; reportar a desagregação por idade e região quando disponível.",
    cadence_en: "Monthly and bimonthly (opinion survey).",
    cadence_pt: "Mensal e bimestral (pesquisa de opinião).",
    acronym: "Factum",
    full: "Factum Consultora",
    agency: "Factum (consultora privada, Uruguay)",
    jurisdiction: "Uruguay",
    url_root: "https://www.factum.uy",
    cadence: "Mensual y bimestral (encuesta de opinión).",
    methodology:
      "Factum es una consultora uruguaya dirigida por Eduardo Bottinelli con encuesta mensual de opinión pública nacional, paneles temáticos y evaluación gubernamental. Muestra urbana cara-a-cara o telefónica de ~1.000 casos. Junto a Cifra, Equipos y Opción conforma el conjunto de casas con histórico documentable de tres ciclos electorales. Triangular para reportar márgenes y tendencias; reportar disagregación por edad y región cuando disponible.",
    tier: "secondary",
  },
  OFISCAL: {
    key: "OFISCAL",
    methodology_en: "Fiscal Observatories are academic or civil-society centers that produce independent analysis of the budget, public debt, social spending, tax exemptions and fiscal rules. In Costa Rica, the Fiscal Observatory of the UCR publishes quarterly bulletins tracking the fiscal rule of Law 9635 and the composition of spending. For comparative analysis, Fiscal Observatory series complement those of the Ministerio de Hacienda with documented critical interpretation. Coverage is mainly Central America and the Southern Cone.",
    methodology_pt: "Os Observatórios Fiscais são centros acadêmicos ou de sociedade civil que produzem análise independente sobre orçamento, dívida pública, gasto social, isenções tributárias e regras fiscais. Na Costa Rica, o Observatório Fiscal da UCR publica boletins trimestrais com acompanhamento da regra fiscal da Lei 9635 e da composição do gasto. Para análises comparativas, as séries do Observatório Fiscal complementam as do Ministerio de Hacienda com interpretação crítica documentada. A cobertura é principalmente da América Central e do Cone Sul.",
    cadence_en: "Quarterly (public-finance bulletin); ad hoc.",
    cadence_pt: "Trimestral (boletim de finanças públicas); ad hoc.",
    acronym: "OFiscal",
    full: "Observatorio Fiscal",
    agency: "Observatorio Fiscal (varios; en CRI: Universidad de Costa Rica)",
    jurisdiction: "Costa Rica (otros: CO, MX, BR)",
    url_root: "https://www.observatoriofiscal.ucr.ac.cr",
    cadence: "Trimestral (boletín de finanzas públicas); ad-hoc.",
    methodology:
      "Los Observatorios Fiscales son centros académicos o de sociedad civil que producen análisis independiente sobre presupuesto, deuda pública, gasto social, exoneraciones tributarias y reglas fiscales. En Costa Rica, el Observatorio Fiscal de la UCR publica boletines trimestrales con seguimiento de la regla fiscal Ley 9635 y composición del gasto. Para análisis comparativos, las series Observatorio Fiscal complementan a las del Ministerio de Hacienda con interpretación crítica documentada. Cobertura es Centroamérica y Cono Sur principalmente.",
    tier: "secondary",
  },
  WHO: {
    key: "WHO",
    methodology_en: "The WHO Global Health Observatory (GHO) is the canonical repository of global health statistics: universal health coverage (UHC index), mortality from noncommunicable diseases, maternal and child mortality, suicide, immunization, risk factors and health-system capacity. The data come from national information systems harmonized by WHO and, in LATAM, are coordinated with PAHO. The OData API exposes each indicator disaggregated by sex and year; Futuros uses the total dimension (both sexes) unless otherwise indicated. It complements the World Bank with health indicators the latter does not publish (UHC, NCDs, mental health).",
    methodology_pt: "O Global Health Observatory (GHO) da OMS é o repositório canônico de estatísticas sanitárias globais: cobertura universal de saúde (índice CSU), mortalidade por doenças não transmissíveis, mortalidade materna e infantil, suicídio, imunização, fatores de risco e capacidade dos sistemas de saúde. Os dados provêm de sistemas de informação nacionais harmonizados pela OMS e, na América Latina, são coordenados com a OPS. A API OData expõe cada indicador com desagregação por sexo e ano; a Futuros utiliza a dimensão total (ambos os sexos) salvo indicação. Complementa o Banco Mundial com indicadores sanitários que este não publica (CSU, DNT, saúde mental).",
    cadence_en: "Annual (most indicators); some every 3-5 years.",
    cadence_pt: "Anual (maioria dos indicadores); alguns a cada 3-5 anos.",
    acronym: "OMS",
    full: "World Health Organization · Global Health Observatory",
    agency: "Organización Mundial de la Salud (ONU)",
    jurisdiction: "Global",
    url_root: "https://www.who.int/data/gho",
    // GHO OData record for the exact indicator + country. The legacy
    // /indicator-details/GHO/<code> pages were retired (now data.who.int with
    // opaque ids); the OData endpoint is the stable, citable primary record.
    url_template: (id) => {
      const { iso3, prefix } = parseMultiId(id);
      const code = WHO_PREFIX_TO_GHO_CODE[prefix];
      if (!code) return "https://www.who.int/data/gho";
      const base = `https://ghoapi.azureedge.net/api/${code}`;
      return iso3 ? `${base}?$filter=SpatialDim%20eq%20'${iso3}'` : base;
    },
    cadence: "Anual (mayoría de indicadores); algunos cada 3–5 años.",
    methodology:
      "El Global Health Observatory (GHO) de la OMS es el repositorio canónico de estadísticas sanitarias globales: cobertura sanitaria universal (índice CSU), mortalidad por enfermedades no transmisibles, mortalidad materna e infantil, suicidio, inmunización, factores de riesgo y capacidad de los sistemas de salud. Los datos provienen de sistemas de información nacionales armonizados por la OMS y, en LATAM, se coordinan con la OPS. La API OData expone cada indicador con desagregación por sexo y año; Futuros utiliza la dimensión total (ambos sexos) salvo indicación. Complementa al Banco Mundial con indicadores sanitarios que éste no publica (CSU, ENT, salud mental).",
    tier: "primary",
  },
  UIS: {
    key: "UIS",
    methodology_en: "The UNESCO Institute for Statistics (UIS) is the authoritative global source of comparable education data: public expenditure on education (% of GDP), completion and enrollment rates by level and sex, literacy, out-of-school children and the pupil-teacher ratio. The data come from national statistical offices and ministries of education, harmonized under the ISCED (CINE) classification. It is the primary source that the World Bank re-exports for its education indicators; Futuros cites it directly for greater granularity and freshness. LATAM coverage is high for the large economies and partial for the small Caribbean.",
    methodology_pt: "O Instituto de Estatística da UNESCO (UIS) é a fonte autoritativa global de dados educacionais comparáveis: gasto público em educação (% do PIB), taxas de conclusão e matrícula por nível e sexo, alfabetização, crianças fora da escola e razão aluno-docente. Os dados provêm dos institutos nacionais de estatística e ministérios da educação, harmonizados sob a CINE (ISCED). É a fonte primária que o Banco Mundial reexporta para seus indicadores educacionais; a Futuros a cita diretamente para maior granularidade e atualidade. A cobertura da América Latina é alta para as economias grandes e parcial para o Caribe pequeno.",
    cadence_en: "Annual (typically published in Q1).",
    cadence_pt: "Anual (publicação típica no Q1).",
    acronym: "UNESCO-UIS",
    full: "UNESCO Institute for Statistics",
    agency: "Instituto de Estadística de la UNESCO (ONU)",
    jurisdiction: "Global",
    url_root: "https://databrowser.uis.unesco.org",
    // UIS public API record for the exact indicator + country. The databrowser
    // is a client-rendered SPA with no stable per-indicator route, so the API
    // endpoint is the citable primary record.
    url_template: (id) => {
      const { iso3, prefix, year } = parseMultiId(id);
      const code = prefix.replace(/^uis-/, "").toUpperCase().replace(/-/g, ".");
      const end = year ?? 2030;
      const base =
        `https://api.uis.unesco.org/api/public/data/indicators?indicator=${code}` +
        `&start=2010&end=${end}&format=json`;
      // `geoUnit` (singular) is the server-side country filter; the plural
      // forms used at bulk-ingest time do NOT filter and return every country.
      return iso3 ? `${base}&geoUnit=${iso3}` : base;
    },
    cadence: "Anual (publicación típica en Q1).",
    methodology:
      "El Instituto de Estadística de la UNESCO (UIS) es la fuente autoritativa global de datos educativos comparables: gasto público en educación (% PIB), tasas de finalización y matrícula por nivel y sexo, alfabetización, niñez fuera de la escuela y razón alumno-docente. Los datos provienen de las oficinas nacionales de estadística y ministerios de educación, armonizados bajo la CINE (ISCED). Es la fuente primaria que el Banco Mundial reexporta para sus indicadores educativos; Futuros la cita directamente para mayor granularidad y frescura. La cobertura LATAM es alta para las economías grandes y parcial para el Caribe pequeño.",
    tier: "primary",
  },
  ILOSTAT: {
    key: "ILOSTAT",
    methodology_en: "ILOSTAT is the ILO's authoritative statistical database on the world of work: unemployment rates, informal employment, NEET (youth not in employment, education or training), wages, productivity and social protection, broken down by sex and age. The data come from national labour-force and household surveys, harmonized under international standards (the 2023 informality definition, the ISCO for occupations). For LATAM, informality is the region's defining labour variable. Futuros ingests ILOSTAT via its SDMX channel (1,207 dataflows), filtering to the total member of each dimension; the per-country SDMX-CSV endpoint is the primary citable record. Data under CC BY 4.0.",
    methodology_pt: "O ILOSTAT é a base de dados estatística autoritativa da OIT sobre o mundo do trabalho: taxas de desemprego, emprego informal, NEET (jovens sem emprego, educação ou formação), salários, produtividade e proteção social, desagregados por sexo e idade. Os dados provêm de pesquisas de força de trabalho e domiciliares nacionais, harmonizados sob padrões internacionais (a definição de informalidade de 2023, a CIUO para ocupações). Para a América Latina, a informalidade é a variável trabalhista definidora da região. A Futuros ingere o ILOSTAT via seu canal SDMX (1.207 dataflows), filtrando ao membro total de cada dimensão; o endpoint SDMX-CSV por país é o registro primário citável. Dados sob CC BY 4.0.",
    cadence_en: "Continuous; annual update by country.",
    cadence_pt: "Contínua; atualização anual por país.",
    acronym: "OIT-ILOSTAT",
    full: "ILOSTAT · Organización Internacional del Trabajo",
    agency: "Organización Internacional del Trabajo (OIT/ONU)",
    jurisdiction: "Global",
    url_root: "https://ilostat.ilo.org/data/",
    // ILOSTAT SDMX-CSV record for the exact dataflow + country — the explorer is
    // a client-rendered SPA, so the SDMX query URL is the citable primary record.
    url_template: (id) => {
      const { iso3, prefix } = parseMultiId(id);
      const flow = ILO_PREFIX_TO_FLOW[prefix];
      if (flow && iso3) {
        const key = flow.includes("AGE") ? `${iso3}.A...` : `${iso3}.A..`;
        return `https://sdmx.ilo.org/rest/data/ILO,${flow},1.0/${key}?format=csv&startPeriod=2000`;
      }
      return "https://ilostat.ilo.org/data/";
    },
    cadence: "Continua; actualización anual por país.",
    methodology:
      "ILOSTAT es la base de datos estadística autoritativa de la OIT sobre el mundo del trabajo: tasas de desempleo, empleo informal, NINI (jóvenes sin empleo, educación ni formación), salarios, productividad y protección social, desglosadas por sexo y edad. Los datos provienen de encuestas de fuerza laboral y de hogares nacionales, armonizados bajo estándares internacionales (la definición de informalidad de 2023, la CIUO para ocupaciones). Para LATAM la informalidad es la variable laboral definitoria de la región. Futuros ingiere ILOSTAT vía su canal SDMX (1.207 dataflows), filtrando al miembro total de cada dimensión; el endpoint SDMX-CSV por país es el registro primario citable. Datos bajo CC BY 4.0.",
    tier: "primary",
    license: "cc-by",
  },
  UNICEF: {
    key: "UNICEF",
    methodology_en: "The UNICEF Data Warehouse consolidates indicators on children and adolescents: child mortality, immunization coverage (DTP3, measles), nutrition, skilled birth attendance, water and sanitation, education and protection. The figures come from interagency estimates (UN-IGME for mortality, WHO/UNICEF WUENIC for immunization) and from national surveys (MICS, DHS), with confidence intervals and links to the primary source embedded in each observation. Futuros ingests UNICEF via its SDMX API (GLOBAL_DATAFLOW), filtering to the total by sex and age; the per-country SDMX-CSV endpoint is the citable record. Open data with attribution.",
    methodology_pt: "O Data Warehouse da UNICEF consolida indicadores sobre a infância e a adolescência: mortalidade infantil, cobertura de imunização (DTP3, sarampo), nutrição, atenção qualificada ao parto, água e saneamento, educação e proteção. Os números provêm de estimativas interagenciais (UN-IGME para mortalidade, OMS/UNICEF para imunização WUENIC) e de pesquisas nacionais (MICS, DHS), com intervalos de confiança e links para a fonte primária embutidos em cada observação. A Futuros ingere a UNICEF via sua API SDMX (GLOBAL_DATAFLOW), filtrando ao total por sexo e idade; o endpoint SDMX-CSV por país é o registro citável. Dados abertos com atribuição.",
    cadence_en: "Continuous; annual update (SOWC, interagency estimates).",
    cadence_pt: "Contínua; atualização anual (SOWC, estimativas interagenciais).",
    acronym: "UNICEF",
    full: "UNICEF · Data Warehouse",
    agency: "Fondo de las Naciones Unidas para la Infancia (UNICEF)",
    jurisdiction: "Global",
    url_root: "https://data.unicef.org",
    // UNICEF SDMX-CSV record for the exact indicator + country (REF_AREA=ISO3,
    // SEX/AGE pinned to the total member `_T`). The data.unicef.org profiles are
    // SPA-rendered, so the SDMX query URL is the citable primary record.
    url_template: (id) => {
      const { iso3, prefix } = parseMultiId(id);
      const code = UNICEF_PREFIX_TO_CODE[prefix];
      if (code && iso3) {
        return (
          `https://sdmx.data.unicef.org/ws/public/sdmxapi/rest/data/UNICEF,GLOBAL_DATAFLOW,1.0/` +
          `${iso3}.${code}._T._T?format=csv&startPeriod=2000`
        );
      }
      return "https://data.unicef.org";
    },
    cadence: "Continua; actualización anual (SOWC, estimaciones interagenciales).",
    methodology:
      "El Data Warehouse de UNICEF consolida indicadores sobre la infancia y la adolescencia: mortalidad infantil, cobertura de inmunización (DTP3, sarampión), nutrición, atención calificada del parto, agua y saneamiento, educación y protección. Las cifras provienen de estimaciones interagenciales (UN-IGME para mortalidad, OMS/UNICEF para inmunización WUENIC) y de encuestas nacionales (MICS, DHS), con intervalos de confianza y enlaces a la fuente primaria embebidos en cada observación. Futuros ingiere UNICEF vía su API SDMX (GLOBAL_DATAFLOW), filtrando al total por sexo y edad; el endpoint SDMX-CSV por país es el registro citable. Datos abiertos con atribución.",
    tier: "primary",
  },
  UNCTAD: {
    key: "UNCTAD",
    methodology_en: "UNCTADstat is UNCTAD's statistical system on trade, investment and development: foreign direct investment stocks and flows, container-port traffic, maritime connectivity (LSCI), trade in goods and services, and the digital economy. Futuros ingests UNCTAD through DBnomics -an open transport that exposes each series with a stable URL- because the direct portal blocks automated clients. The country dimension uses slug-names (e.g. 'venezuela-bolivarian-rep-of'); each observation is cited to the DBnomics series page, which preserves the original UNCTAD code. The available annual series run through 2019.",
    methodology_pt: "O UNCTADstat é o sistema estatístico da UNCTAD sobre comércio, investimento e desenvolvimento: estoque e fluxos de investimento estrangeiro direto, tráfego de portos de contêineres, conectividade marítima (LSCI), comércio de bens e serviços e economia digital. A Futuros ingere a UNCTAD por meio do DBnomics -um transporte aberto que expõe cada série com uma URL estável- porque o portal direto bloqueia clientes automatizados. A dimensão de país usa nomes-slug (p. ex. 'venezuela-bolivarian-rep-of'); cada observação é citada à página de série do DBnomics, que preserva o código UNCTAD original. As séries anuais disponíveis vão até 2019.",
    cadence_en: "Annual (the annual series in DBnomics are historical snapshots through 2019; the quarterly ones are current).",
    cadence_pt: "Anual (as séries anuais no DBnomics são snapshots históricos até 2019; as trimestrais são correntes).",
    acronym: "UNCTAD",
    full: "UNCTADstat · UN Conference on Trade and Development",
    agency: "Conferencia de las Naciones Unidas sobre Comercio y Desarrollo (UNCTAD)",
    jurisdiction: "Global",
    url_root: "https://unctadstat.unctad.org/datacentre/",
    cadence: "Anual (las series anuales en DBnomics son snapshots históricos hasta 2019; las trimestrales son corrientes).",
    methodology:
      "UNCTADstat es el sistema estadístico de la UNCTAD sobre comercio, inversión y desarrollo: stock y flujos de inversión extranjera directa, tráfico de puertos de contenedores, conectividad marítima (LSCI), comercio de bienes y servicios, y economía digital. Futuros ingiere UNCTAD a través de DBnomics (un transporte abierto que expone cada serie con una URL estable) porque el portal directo bloquea clientes automatizados. La dimensión de país usa nombres-slug (p. ej. 'venezuela-bolivarian-rep-of'); cada observación se cita a la página de serie de DBnomics, que preserva el código UNCTAD original. Las series anuales disponibles llegan hasta 2019.",
    tier: "primary",
  },
  WTO: {
    key: "WTO",
    methodology_en: "The WTO publishes the authoritative statistics on international trade: the value of exports and imports of goods and of commercial services by reporting economy, product sector and trading partner. Futuros ingests total export values (goods and commercial services to the world) via DBnomics, which exposes each series with a stable, citable URL. The country dimension uses the UN's M49 numeric codes (e.g. Brazil=076). These are gross-value figures in current USD -they complement, without duplicating, the IMF macro indicators and the ILO labour indicators already ingested.",
    methodology_pt: "A OMC publica as estatísticas autoritativas do comércio internacional: valor das exportações e importações de mercadorias e de serviços comerciais por economia declarante, setor de produto e parceiro comercial. A Futuros ingere os valores totais de exportação (mercadorias e serviços comerciais para o mundo) via DBnomics, que expõe cada série com uma URL citável estável. A dimensão de país usa os códigos numéricos M49 da ONU (p. ex. Brasil=076). São cifras de valor bruto em USD correntes -complementam, sem duplicar, os indicadores macro do FMI e trabalhistas da OIT já ingeridos.",
    cadence_en: "Annual (with updates; current series through 2025).",
    cadence_pt: "Anual (com atualizações; séries correntes até 2025).",
    acronym: "OMC",
    full: "OMC · Estadísticas de comercio (vía DBnomics)",
    agency: "Organización Mundial del Comercio (OMC/WTO)",
    jurisdiction: "Global",
    url_root: "https://stats.wto.org",
    cadence: "Anual (con actualizaciones; series corrientes hasta 2025).",
    methodology:
      "La OMC publica las estadísticas autoritativas de comercio internacional: valor de las exportaciones e importaciones de mercancías y de servicios comerciales por economía declarante, sector de producto y socio comercial. Futuros ingiere los valores totales de exportación (mercancías y servicios comerciales hacia el mundo) vía DBnomics, que expone cada serie con una URL citable estable. La dimensión de país usa códigos numéricos M49 de la ONU (p. ej. Brasil=076). Son cifras de valor bruto en USD corrientes. Complementan, sin duplicar, los indicadores macro del FMI y laborales de la OIT ya ingeridos.",
    tier: "primary",
  },
  OPENALEX: {
    key: "OPENALEX",
    methodology_en: "OpenAlex is an open, free index of global scientific output (works, authors, institutions, concepts). It allows filtering by concept (Artificial Intelligence = C154945302) and by the country of the author's institution, returning publication counts per year for Futuros' 25 countries. It is the only source that provides a citable, comparable count of scientific AI output for the entire region, including small economies with low but non-zero volumes. It replaces the previously synthesized AI metric. Metadata under CC0 license. For small countries it is advisable to normalize by population or growth rate.",
    methodology_pt: "O OpenAlex é um índice aberto e gratuito da produção científica mundial (works, autores, instituições, conceitos). Permite filtrar por conceito (Inteligência Artificial = C154945302) e pelo país da instituição do autor, retornando contagens de publicações por ano para os 25 países da Futuros. É a única fonte que oferece uma contagem citável e comparável da produção científica em IA para toda a região, incluindo economias pequenas com volumes baixos mas não nulos. Substitui a métrica de IA anteriormente sintetizada. Metadados sob licença CC0. Para países pequenos convém normalizar por população ou taxa de crescimento.",
    cadence_en: "Continuous (near-daily ingestion from Crossref, PubMed, DOAJ).",
    cadence_pt: "Contínua (ingestão quase diária a partir de Crossref, PubMed, DOAJ).",
    acronym: "OpenAlex",
    full: "OpenAlex · Open Index of Scholarly Works",
    agency: "OurResearch (organización sin fines de lucro)",
    jurisdiction: "Global",
    url_root: "https://openalex.org",
    // AI concept C154945302 + institution country. LATAM ids OR the 25-country
    // roster — never a single-country stand-in (ingest used to bake BRA).
    url_template: (id) => {
      const CONCEPT = "C154945302";
      const { iso3, isLatam } = parseMultiId(id);
      const codes = isLatam
        ? Object.entries(ISO3_TO_ISO2_WB)
            .filter(([iso]) => iso !== "USA" && iso !== "CAN")
            .map(([, iso2]) => iso2.toLowerCase())
            .join("|")
        : iso3
          ? (ISO3_TO_ISO2_WB[iso3]?.toLowerCase() ?? "")
          : "";
      if (!codes) return "https://openalex.org";
      return (
        `https://openalex.org/works?filter=concepts.id:${CONCEPT},` +
        `authorships.institutions.country_code:${codes}`
      );
    },
    cadence: "Continua (ingesta casi diaria desde Crossref, PubMed, DOAJ).",
    methodology:
      "OpenAlex es un índice abierto y gratuito de la producción científica mundial (works, autores, instituciones, conceptos). Permite filtrar por concepto (Inteligencia Artificial = C154945302) y por país de la institución del autor, devolviendo conteos de publicaciones por año para los 25 países de Futuros. Es la única fuente que da un recuento citable y comparable de producción científica en IA para toda la región, incluidas economías pequeñas con volúmenes bajos pero no nulos. Reemplaza la métrica de IA previamente sintetizada. Metadatos bajo licencia CC0. Para países pequeños conviene normalizar por población o tasa de crecimiento.",
    tier: "primary",
  },
  CW: {
    key: "CW",
    methodology_en: "Climate Watch (WRI) consolidates CAIT greenhouse gas emissions inventories by country, sector (energy, agriculture, LULUCF, industrial processes, waste) and gas (CO₂, CH₄, N₂O, F-gases). The open REST API delivers series by ISO3 without authentication. For LATAM it is central because of land-use-change emissions (Amazon deforestation) that dominate the profile of Brazil, Colombia, Peru and Bolivia. Futuros uses the aggregate «Total including LULUCF, all GHGs». Data under CC BY 4.0; it complements the World Bank's discrete climate indicators with sectoral decomposition.",
    methodology_pt: "O Climate Watch (WRI) consolida os inventários de emissões de gases de efeito estufa CAIT por país, setor (energia, agricultura, LULUCF, processos industriais, resíduos) e gás (CO₂, CH₄, N₂O, gases-F). A API REST aberta entrega séries por ISO3 sem autenticação. Para a LATAM é central pelas emissões de mudança de uso do solo (desmatamento amazônico) que dominam o perfil do Brasil, Colômbia, Peru e Bolívia. A Futuros usa o agregado «Total incluindo LULUCF, todos os GEE». Dados sob CC BY 4.0; complementa os indicadores climáticos pontuais do Banco Mundial com decomposição setorial.",
    cadence_en: "Annual (typical lag of 1–2 years).",
    cadence_pt: "Anual (defasagem típica de 1–2 anos).",
    acronym: "Climate Watch",
    full: "Climate Watch (CAIT) · World Resources Institute",
    agency: "World Resources Institute (WRI)",
    jurisdiction: "Global",
    url_root: "https://www.climatewatchdata.org",
    cadence: "Anual (rezago típico de 1–2 años).",
    methodology:
      "Climate Watch (WRI) consolida los inventarios de emisiones de gases de efecto invernadero CAIT por país, sector (energía, agricultura, UTCUTS, procesos industriales, residuos) y gas (CO₂, CH₄, N₂O, gases-F). La API REST abierta entrega series por ISO3 sin autenticación. Para LATAM es central por las emisiones de cambio de uso de suelo (deforestación amazónica) que dominan el perfil de Brasil, Colombia, Perú y Bolivia. Futuros usa el agregado «Total incluyendo UTCUTS, todos los GEI». Datos bajo CC BY 4.0; complementa los indicadores climáticos puntuales del Banco Mundial con descomposición sectorial.",
    tier: "primary",
  },
  UNSD: {
    key: "UNSD",
    methodology_en: "The Global SDG Database brings together the official tracking series for the Sustainable Development Goals, fed by the custodian agencies (UNODC for homicides and unsentenced detainees, ILO for informal employment, IPU for women in parliament, World Bank for poverty). It is the cleanest API route for indicators that otherwise lack a programmatic portal, notably labor informality, a defining metric of Latin American labor markets. Country coverage is uneven (voluntary reporting); Futuros treats it as a primary source of the custodian agency and discards gaps rather than imputing them.",
    methodology_pt: "A Base de Dados Global dos ODS reúne as séries oficiais de acompanhamento dos Objetivos de Desenvolvimento Sustentável, alimentadas pelas agências custódias (UNODC para homicídios e presos sem condenação, OIT para emprego informal, UIP para mulheres no parlamento, Banco Mundial para pobreza). É a via de API mais limpa para indicadores que de outro modo carecem de portal programático, notadamente a informalidade laboral, métrica definidora dos mercados de trabalho latino-americanos. A cobertura por país é desigual (reporte voluntário); a Futuros a trata como fonte primária da agência custódia e descarta lacunas em vez de imputá-las.",
    cadence_en: "Quarterly (releases); data as reported voluntarily by each country.",
    cadence_pt: "Trimestral (versões); dados conforme reporte voluntário por país.",
    acronym: "ONU-ODS",
    full: "UN SDG Global Database",
    agency: "División de Estadística de la ONU (UNSD)",
    jurisdiction: "Global",
    url_root: "https://unstats.un.org/sdgs/dataportal",
    // Country profile (per-ISO3) lands on the country's SDG dashboard, the
    // human-facing record for every indicator we cite from it. The regional
    // mean (latam) has no country profile → indicator-level series record.
    url_template: (id) => {
      const { iso3, prefix } = parseMultiId(id);
      if (iso3) return `https://unstats.un.org/sdgs/dataportal/countryprofiles/${iso3}`;
      const series = prefix.replace(/^unsdg-/, "").toUpperCase().replace(/-/g, "_");
      if (/^[A-Z0-9_]+$/.test(series)) {
        return `https://unstats.un.org/sdgapi/v1/sdg/Series/Data?seriesCode=${series}`;
      }
      return "https://unstats.un.org/sdgs/dataportal";
    },
    cadence: "Trimestral (versiones); datos según reporte voluntario por país.",
    methodology:
      "La Base de Datos Global de los ODS reúne las series oficiales de seguimiento de los Objetivos de Desarrollo Sostenible, alimentadas por las agencias custodias (UNODC para homicidios y reclusos sin condena, OIT para empleo informal, UIP para mujeres en el parlamento, Banco Mundial para pobreza). Es la vía API más limpia para indicadores que de otro modo carecen de portal programático, notablemente la informalidad laboral, métrica definitoria de los mercados de trabajo latinoamericanos. La cobertura por país es desigual (reporte voluntario); Futuros la trata como fuente primaria de la agencia custodia y descarta vacíos en vez de imputarlos.",
    tier: "primary",
  },
  UNHCR: {
    key: "UNHCR",
    methodology_en: "UNHCR's Refugee Data Finder publishes populations of refugees, asylum seekers, internally displaced persons and stateless persons by country of origin and of asylum, with an open REST API. For LATAM it is indispensable: it documents the Venezuelan displacement crisis, the largest in the Western Hemisphere, from both the host-country side (Colombia, Peru, Ecuador, Brazil, Chile) and the country of origin, as well as Haitian and Central American displacement. Futuros reports the sum of refugees and asylum seekers. Data under CC BY 4.0.",
    methodology_pt: "O Refugee Data Finder do ACNUR publica populações de pessoas refugiadas, solicitantes de asilo, deslocadas internas e apátridas por país de origem e de asilo, com API REST aberta. Para a LATAM é indispensável: documenta a crise de deslocamento venezuelana, a maior do hemisfério ocidental, tanto do lado dos países de acolhimento (Colômbia, Peru, Equador, Brasil, Chile) como do país de origem, além do deslocamento haitiano e centro-americano. A Futuros reporta a soma de pessoas refugiadas e solicitantes de asilo. Dados sob CC BY 4.0.",
    cadence_en: "Annual (data closes ~June of the following year).",
    cadence_pt: "Anual (fechamento de dados ~junho do ano seguinte).",
    acronym: "ACNUR",
    full: "UNHCR Refugee Data Finder",
    agency: "Alto Comisionado de la ONU para los Refugiados",
    jurisdiction: "Global",
    url_root: "https://www.unhcr.org/refugee-statistics",
    // Refugee Data Finder population API, filtered by country of asylum (coa,
    // people hosted) or country of origin (coo, nationals displaced abroad).
    // The /refugee-statistics SPA is bot-gated and has no stable per-country
    // route, so the API endpoint is the citable primary record.
    url_template: (id) => {
      const { iso3, prefix, year } = parseMultiId(id);
      const dir = prefix === "unhcr-abroad" ? "coo" : "coa";
      const yearTo = year ?? 2026;
      const base =
        `https://api.unhcr.org/population/v1/population/?dataset=population` +
        `&displayType=totals&yearFrom=2010&yearTo=${yearTo}&cf_type=ISO&limit=10000`;
      return iso3 ? `${base}&${dir}=${iso3}` : base;
    },
    cadence: "Anual (cierre de datos ~junio del año siguiente).",
    methodology:
      "El Refugee Data Finder de ACNUR publica poblaciones de personas refugiadas, solicitantes de asilo, desplazadas internas y apátridas por país de origen y de asilo, con API REST abierta. Para LATAM es indispensable: documenta la crisis de desplazamiento venezolana, la mayor del hemisferio occidental, tanto del lado de los países de acogida (Colombia, Perú, Ecuador, Brasil, Chile) como del país de origen, además del desplazamiento haitiano y centroamericano. Futuros reporta la suma de personas refugiadas y solicitantes de asilo. Datos bajo CC BY 4.0.",
    tier: "primary",
  },
  OWID: {
    key: "OWID",
    methodology_en: "Our World in Data (Global Change Data Lab, University of Oxford) publishes harmonized, open datasets on energy, CO₂, health and development, integrating primary sources (Energy Institute, Ember, Global Carbon Project) into documented CSVs with a codebook. Futuros uses the share of renewables in electricity generation by country (ISO3, 1985–present). OWID performs the multi-source harmonization and provenance attribution; the series carry a CC BY license. It is a stable and traceable complement to the World Bank's energy indicators.",
    methodology_pt: "O Our World in Data (Global Change Data Lab, Universidade de Oxford) publica conjuntos de dados harmonizados e abertos sobre energia, CO₂, saúde e desenvolvimento, integrando fontes primárias (Energy Institute, Ember, Global Carbon Project) em CSV documentados com codebook. A Futuros usa a participação de renováveis na geração elétrica por país (ISO3, 1985–presente). O OWID realiza a harmonização multifonte e a atribuição de proveniência; as séries têm licença CC BY. É um complemento estável e rastreável aos indicadores energéticos do Banco Mundial.",
    cadence_en: "Annual (continuous updates according to upstream sources).",
    cadence_pt: "Anual (atualização contínua conforme fontes upstream).",
    acronym: "OWID",
    full: "Our World in Data",
    agency: "Global Change Data Lab / University of Oxford",
    jurisdiction: "Global",
    url_root: "https://ourworldindata.org",
    // Grapher chart for the exact indicator, pre-filtered to the country. The
    // regional mean (latam) keeps the all-country chart.
    url_template: (id) => {
      const { iso3, prefix } = parseMultiId(id);
      const slug = OWID_PREFIX_TO_SLUG[prefix];
      if (!slug) return "https://ourworldindata.org";
      const base = `https://ourworldindata.org/grapher/${slug}`;
      return iso3 ? `${base}?country=~${iso3}` : base;
    },
    cadence: "Anual (actualización continua según fuentes upstream).",
    methodology:
      "Our World in Data (Global Change Data Lab, Universidad de Oxford) publica conjuntos de datos armonizados y abiertos sobre energía, CO₂, salud y desarrollo, integrando fuentes primarias (Energy Institute, Ember, Global Carbon Project) en CSV documentados con codebook. Futuros usa la participación de renovables en la generación eléctrica por país (ISO3, 1985–presente). OWID realiza la armonización multi-fuente y la atribución de proveniencia; las series llevan licencia CC BY. Es un complemento estable y trazable a los indicadores energéticos del Banco Mundial.",
    tier: "primary",
  },
  GITHUB: {
    key: "GITHUB",
    methodology_en: "The GitHub Innovation Graph publishes quarterly metrics by economy: active developers, repositories, organizations, git pushes, languages and topics, for 250+ economies since 2020. It is the only open and consistent source of software development activity by country, a direct indicator of the vitality of the technical ecosystem and digital-economy capacity. Futuros uses the number of active developers (latest quarter available per year). Data published in an open repository (CSV) under a permissive license. Useful as a proxy for innovation capacity complementary to OpenAlex's scientific output.",
    methodology_pt: "O GitHub Innovation Graph publica métricas trimestrais por economia: desenvolvedores ativos, repositórios, organizações, git pushes, linguagens e temas, para mais de 250 economias desde 2020. É a única fonte aberta e consistente de atividade de desenvolvimento de software por país, um indicador direto da vitalidade do ecossistema técnico e da capacidade de economia digital. A Futuros usa o número de desenvolvedores ativos (último trimestre disponível por ano). Dados publicados em repositório aberto (CSV) sob licença permissiva. Útil como proxy de capacidade de inovação complementar à produção científica do OpenAlex.",
    cadence_en: "Quarterly.",
    cadence_pt: "Trimestral.",
    acronym: "GitHub IG",
    full: "GitHub Innovation Graph",
    agency: "GitHub Inc.",
    jurisdiction: "Global",
    url_root: "https://innovationgraph.github.com",
    // Per-economy page (keyed by ISO2). The regional mean (latam) keeps the
    // landing — there is no single-economy page for an aggregate.
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      const iso2 = iso3 ? ISO3_TO_ISO2_WB[iso3] : undefined;
      return iso2
        ? `https://innovationgraph.github.com/economies/${iso2}`
        : "https://innovationgraph.github.com";
    },
    cadence: "Trimestral.",
    methodology:
      "El GitHub Innovation Graph publica métricas trimestrales por economía: desarrolladores activos, repositorios, organizaciones, git pushes, lenguajes y temas, para 250+ economías desde 2020. Es la única fuente abierta y consistente de actividad de desarrollo de software por país, un indicador directo de la vitalidad del ecosistema técnico y la capacidad de economía digital. Futuros usa el número de desarrolladores activos (último trimestre disponible por año). Datos publicados en repositorio abierto (CSV) bajo licencia permisiva. Útil como proxy de capacidad de innovación complementario a la producción científica de OpenAlex.",
    tier: "secondary",
  },
  PEERINGDB: {
    key: "PEERINGDB",
    methodology_en: "PeeringDB is the open, community-maintained registry of Internet interconnection infrastructure: exchange points (IXPs), colocation facilities (data centers) and networks, by country. It does not publish a direct historical series, but each record carries its creation date, from which Futuros derives a cumulative count per year, an honest measure of the growth of connectivity infrastructure. Data under CC-BY; good coverage in the region's large digital economies. It complements ITU/WB broadband indicators with physical interconnection density.",
    methodology_pt: "O PeeringDB é o registro aberto e comunitário da infraestrutura de interconexão da Internet: pontos de troca (IXP), instalações de colocation (data centers) e redes, por país. Não publica uma série histórica direta, mas cada registro traz sua data de criação, da qual a Futuros deriva uma contagem acumulada por ano, uma medida honesta do crescimento da infraestrutura de conectividade. Dados sob CC-BY; boa cobertura nas grandes economias digitais da região. Complementa os indicadores de banda larga da ITU/WB com densidade física de interconexão.",
    cadence_en: "Continuous (real-time community registry).",
    cadence_pt: "Contínua (registro comunitário em tempo real).",
    acronym: "PeeringDB",
    full: "PeeringDB · Internet exchange & facility registry",
    agency: "PeeringDB (organización sin fines de lucro)",
    jurisdiction: "Global",
    url_root: "https://www.peeringdb.com",
    cadence: "Continua (registro comunitario en tiempo real).",
    methodology:
      "PeeringDB es el registro abierto y comunitario de infraestructura de interconexión de Internet: puntos de intercambio (IXP), instalaciones de colocación (data centers) y redes, por país. No publica una serie histórica directa, pero cada registro lleva su fecha de creación, de la que Futuros deriva un conteo acumulado por año, una medida honesta del crecimiento de la infraestructura de conectividad. Datos bajo CC-BY; cobertura buena en las economías digitales grandes de la región. Complementa los indicadores de banda ancha de ITU/WB con densidad física de interconexión.",
    tier: "secondary",
    license: "cc-by",
  },
  TI_CPI: {
    key: "TI_CPI",
    methodology_en: "Transparency International's Corruption Perceptions Index (CPI) scores ~180 countries from 0 (highly corrupt) to 100 (highly clean) in the public sector, aggregating 13 surveys and expert assessments from independent institutions (World Bank, Bertelsmann, World Justice Project, etc.). Futuros ingests the 'CPI Timeseries 2012–2025' series by country, a primary source for the integrity/corruption dimension of the governance and rule-of-law pillars. Data reusable with attribution (the report's methodological note is CC BY-ND).",
    methodology_pt: "O Índice de Percepção da Corrupção (CPI) da Transparency International pontua cerca de 180 países de 0 (muito corrupto) a 100 (muito íntegro) no setor público, agregando 13 pesquisas e avaliações de especialistas de instituições independentes (Banco Mundial, Bertelsmann, World Justice Project, etc.). A Futuros ingere a série 'CPI Timeseries 2012–2025' por país, fonte primária para a dimensão de integridade/corrupção dos pilares de governança e Estado de direito. Dados reutilizáveis com atribuição (a nota metodológica do relatório é CC BY-ND).",
    cadence_en: "Annual (typically published in January/February).",
    cadence_pt: "Anual (publicação típica em janeiro/fevereiro).",
    acronym: "TI-CPI",
    full: "Transparency International · Corruption Perceptions Index",
    agency: "Transparency International",
    jurisdiction: "Global",
    url_root: "https://www.transparency.org/en/cpi",
    // Per-country page carries the country's CPI score, rank and trend — the
    // human-facing record for the cited value.
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      const slug = iso3 ? ISO3_TO_TI_SLUG[iso3] : undefined;
      return slug
        ? `https://www.transparency.org/en/countries/${slug}`
        : "https://www.transparency.org/en/cpi";
    },
    cadence: "Anual (publicación típica en enero/febrero).",
    methodology:
      "El Índice de Percepción de la Corrupción (CPI) de Transparency International puntúa a ~180 países de 0 (muy corrupto) a 100 (muy íntegro) en el sector público, agregando 13 encuestas y evaluaciones de expertos de instituciones independientes (Banco Mundial, Bertelsmann, World Justice Project, etc.). Futuros ingesta la serie 'CPI Timeseries 2012–2025' por país, fuente primaria para la dimensión de integridad/corrupción de los pilares de gobernanza y estado de derecho. Datos reutilizables con atribución (la nota metodológica del informe es CC BY-ND).",
    tier: "primary",
    license: "cc-by",
  },
  GDELT: {
    key: "GDELT",
    methodology_en: "GDELT indexes the global online press in 100+ languages in near real time. Futuros uses it in the documental layer: for each (parameter × country) it queries headlines by country of origin (FIPS) and language (es/pt/en). It is not a primary source of quantitative data: each item is a headline with a URL and date linking to the original outlet. An aggregator, not a producer; figures are only extracted as signals when they appear verbatim in the cited excerpt.",
    methodology_pt: "O GDELT indexa a imprensa mundial online em mais de 100 idiomas quase em tempo real. A Futuros o usa na camada documental: para cada (parâmetro × país) consulta manchetes por país de origem (FIPS) e idioma (es/pt/en). Não é fonte primária de dados quantitativos: cada item é uma manchete com URL e data que remete ao veículo original. Agregador, não produtor; as cifras só são extraídas como sinais quando aparecem textualmente no trecho citado.",
    cadence_en: "Near-real-time (indexed every 15 min).",
    cadence_pt: "Quase tempo real (índice a cada 15 min).",
    acronym: "GDELT",
    full: "GDELT Project · Global newspaper monitor",
    agency: "The GDELT Project",
    jurisdiction: "Global (prensa pública)",
    url_root: "https://www.gdeltproject.org",
    cadence: "Casi-tiempo-real (índice cada 15 min).",
    methodology:
      "GDELT indexa la prensa mundial en línea en 100+ idiomas casi en tiempo real. Futuros la usa en la capa documental: para cada (parámetro × país) consulta titulares por país de origen (FIPS) e idioma (es/pt/en). No es fuente primaria de datos cuantitativos: cada ítem es un titular con URL y fecha que enlaza al medio original. Agregador, no productor; las cifras solo se extraen como señales cuando aparecen textualmente en el extracto citado.",
    tier: "secondary",
    license: "open",
  },
  RSS: {
    key: "RSS",
    methodology_en: "Futuros reads RSS/Atom feeds from a curated list of quality national press and government portals by country (fair use: headline + lede + link, never the full body). Feeds from official domains (.gob/.gov) are marked as a primary source; the press, as secondary. Each item links to the original source; figures are only elevated to a signal when they appear verbatim in the excerpt.",
    methodology_pt: "A Futuros lê feeds RSS/Atom de uma lista curada de imprensa nacional de qualidade e portais de governo por país (uso legítimo: manchete + linha-fina + link, nunca o corpo completo). Os feeds de domínios oficiais (.gob/.gov) são marcados como fonte primária; a imprensa, como secundária. Cada item remete à fonte original; as cifras só são elevadas a sinal quando aparecem textualmente no trecho.",
    cadence_en: "Continuous (RSS/Atom feeds).",
    cadence_pt: "Contínua (feeds RSS/Atom).",
    acronym: "RSS",
    full: "Curated national-press & government feeds",
    agency: "Medios nacionales y portales oficiales (lista curada)",
    jurisdiction: "País-específico",
    url_root: "/metodologia",
    cadence: "Continua (feeds RSS/Atom).",
    methodology:
      "Futuros lee feeds RSS/Atom de una lista curada de prensa nacional de calidad y portales de gobierno por país (uso legítimo: titular + entradilla + enlace, nunca el cuerpo completo). Los feeds de dominios oficiales (.gob/.gov) se marcan como fuente primaria; la prensa, como secundaria. Cada ítem enlaza a la fuente original; las cifras solo se elevan a señal cuando aparecen textualmente en el extracto.",
    tier: "secondary",
    license: "cite-only",
  },
  GAZETTE: {
    key: "GAZETTE",
    methodology_en: "Official gazettes and bulletins (Diário Oficial, DOF, Boletín Oficial) publish the State's legal acts: laws, decrees, appointments and tenders. Futuros treats them as a primary source of acts of government, linking to the official edition. Public-domain text. Programmatic coverage is uneven across the region (the Querido Diário API for Brazil is the most complete, currently subject to anti-bot protection).",
    methodology_pt: "Os diários e boletins oficiais (Diário Oficial, DOF, Boletín Oficial) publicam os atos legais do Estado: leis, decretos, nomeações e licitações. A Futuros os trata como fonte primária de atos de governo, remetendo à edição oficial. Texto de domínio público. A cobertura programática é desigual na região (a API do Querido Diário para o Brasil é a mais completa, hoje sujeita a proteção anti-bot).",
    cadence_en: "Daily (official editions).",
    cadence_pt: "Diária (edições oficiais).",
    acronym: "Gaceta",
    full: "Diarios y boletines oficiales",
    agency: "Imprentas / diarios oficiales nacionales",
    jurisdiction: "País-específico",
    url_root: "/metodologia",
    cadence: "Diaria (ediciones oficiales).",
    methodology:
      "Los diarios y boletines oficiales (Diário Oficial, DOF, Boletín Oficial) publican los actos legales del Estado: leyes, decretos, nombramientos y licitaciones. Futuros los trata como fuente primaria de actos de gobierno, enlazando a la edición oficial. Texto de dominio público. La cobertura programática es desigual en la región (la API de Querido Diário para Brasil es la más completa, hoy sujeta a protección anti-bot).",
    tier: "primary",
    license: "open",
  },
  SIGNAL: {
    key: "SIGNAL",
    methodology_en: "A signal is a structured fact (a policy announcement, financing, incident, milestone, risk, or contradiction) extracted by a language model from a cited document. Each signal retains the URL of its source and, if it carries a figure, that figure is a LITERAL substring of the source excerpt, deterministically verified by the `check-signals` gate on every build. Never a made-up number nor a hallucinated URL: the validator discards any signal that does not trace back to its document.",
    methodology_pt: "Um sinal é um fato estruturado (anúncio de política, financiamento, incidente, marco, risco ou contradição) extraído por um modelo de linguagem a partir de um documento citado. Cada sinal preserva a URL de sua fonte e, se contém uma cifra, esta é uma subcadeia LITERAL do trecho de origem, verificada de forma determinística pela barreira `check-signals` em cada build. Nunca um número inventado nem uma URL alucinada: o validador descarta todo sinal que não seja rastreável até seu documento.",
    cadence_en: "Continuous (re-extracted when documents are refreshed).",
    cadence_pt: "Contínua (reextraída ao atualizar os documentos).",
    acronym: "Señal",
    full: "Señal estructurada extraída de un documento citado",
    agency: "Futuros · extracción asistida por LLM, verificada",
    jurisdiction: "Regional",
    url_root: "/metodologia",
    cadence: "Continua (re-extraída al refrescar documentos).",
    methodology:
      "Una señal es un hecho estructurado (anuncio de política, financiamiento, incidente, hito, riesgo o contradicción) extraído por un modelo de lenguaje a partir de un documento citado. Cada señal conserva la URL de su fuente y, si lleva una cifra, ésta es una subcadena LITERAL del extracto de origen, verificada de forma determinista por la barrera `check-signals` en cada build. Nunca un número inventado ni una URL alucinada: el validador descarta toda señal que no trace a su documento.",
    tier: "curated",
    license: "cite-only",
  },
  REDDIT: {
    key: "REDDIT",
    methodology_en: "Reddit contributes citizen discourse to the pulse layer: for each (parameter × country), Futuros queries the national subreddits (and those of some cities) with the pillar's terms via the official API. Only the title, excerpt, and link to the original post, plus the interaction score, are retained, never the full body. It is not a quantitative source: the aggregates (volume, trend) are derived; each item traces to its public URL.",
    methodology_pt: "O Reddit aporta à camada de pulso o discurso cidadão: para cada (parâmetro × país), o Futuros consulta os subreddits nacionais (e de algumas cidades) com os termos do pilar via a API oficial. Conservam-se apenas o título, o trecho e o link para o post original, além da pontuação de interação, nunca o corpo completo. Não é fonte quantitativa: os agregados (volume, tendência) são derivados; cada item é rastreável até sua URL pública.",
    cadence_en: "Real time (on-demand query).",
    cadence_pt: "Tempo real (consulta on-demand).",
    acronym: "Reddit",
    full: "Reddit · foros nacionales (capa de pulso social)",
    agency: "Reddit, Inc.",
    jurisdiction: "Foros públicos por país",
    url_root: "https://www.reddit.com",
    cadence: "Tiempo real (consulta on-demand).",
    methodology:
      "Reddit aporta a la capa de pulso el discurso ciudadano: para cada (parámetro × país) Futuros consulta los subreddits nacionales (y de algunas ciudades) con los términos del pilar vía la API oficial. Solo se conservan título, extracto y enlace al post original más la puntuación de interacción, nunca el cuerpo completo. No es fuente cuantitativa: los agregados (volumen, tendencia) son derivados; cada ítem traza a su URL pública.",
    tier: "secondary",
    license: "cite-only",
  },
  YOUTUBE: {
    key: "YOUTUBE",
    methodology_en: "YouTube contributes to the pulse layer which topics and creators are trending by country: Futuros queries the Data API by region and language with the pillar's terms. Only the title, channel, date, and link to the video are retained: public metadata, never downloaded content. The aggregates (volume, trend) are derived; each item traces to its public URL.",
    methodology_pt: "O YouTube aporta à camada de pulso quais temas e criadores são tendência por país: o Futuros consulta a Data API por região e idioma com os termos do pilar. Conservam-se apenas o título, o canal, a data e o link para o vídeo: metadados públicos, nunca conteúdo baixado. Os agregados (volume, tendência) são derivados; cada item é rastreável até sua URL pública.",
    cadence_en: "Real time (on-demand query).",
    cadence_pt: "Tempo real (consulta on-demand).",
    acronym: "YouTube",
    full: "YouTube Data API (capa de pulso social)",
    agency: "Google LLC",
    jurisdiction: "Plataforma de video por país (regionCode)",
    url_root: "https://www.youtube.com",
    cadence: "Tiempo real (consulta on-demand).",
    methodology:
      "YouTube aporta a la capa de pulso qué temas y creadores son tendencia por país: Futuros consulta la Data API por región e idioma con los términos del pilar. Solo se conservan título, canal, fecha y enlace al video: metadatos públicos, nunca contenido descargado. Los agregados (volumen, tendencia) son derivados; cada ítem traza a su URL pública.",
    tier: "secondary",
    license: "cite-only",
  },
  GOOGLE_TRENDS: {
    key: "GOOGLE_TRENDS",
    methodology_en: "Google Trends measures relative search interest. Futuros queries the rising related searches by country and pillar as seeds for emerging topics; the subregion (ADM1) is a phase-2 layer. It does not measure opinion or absolute volume: it is an attention signal. Each term links to the Trends query. Access is via SerpApi's licensed API (the unofficial route is fragile and ambiguous in its terms).",
    methodology_pt: "O Google Trends mede o interesse de busca relativo. O Futuros consulta as buscas relacionadas em ascensão (rising) por país e pilar como sementes de temas emergentes; a sub-região (ADM1) é uma camada de fase 2. Não mede opinião nem volume absoluto: é sinal de atenção. Cada termo enlaça à consulta do Trends. Acesso pela API licenciada da SerpApi (a rota não oficial é frágil e de termos ambíguos).",
    cadence_en: "Real time (rolling 7-day window).",
    cadence_pt: "Tempo real (janela móvel de 7 dias).",
    acronym: "G-Trends",
    full: "Google Trends · búsquedas emergentes (capa de pulso)",
    agency: "Google LLC (vía SerpApi)",
    jurisdiction: "Interés de búsqueda por país y subregión",
    url_root: "https://trends.google.com",
    cadence: "Tiempo real (ventana móvil de 7 días).",
    methodology:
      "Google Trends mide el interés de búsqueda relativo. Futuros consulta las búsquedas relacionadas en ascenso (rising) por país y pilar como semillas de temas emergentes; la subregión (ADM1) es una capa de fase 2. No mide opinión ni volumen absoluto: es señal de atención. Cada término enlaza a la consulta de Trends. Acceso por la API licenciada de SerpApi (la ruta no oficial es frágil y de términos ambiguos).",
    tier: "secondary",
    license: "cite-only",
  },
  PULSE: {
    key: "PULSE",
    methodology_en: "A pulse trend is a DERIVED aggregate (mention volume, average tone, velocity/peak) computed over cited social posts: GDELT, Reddit, YouTube, Google Trends. Sentiment carries its method (gdelt_tone) and is never presented as hard data; the breakdown by state is an assignment to the nearest centroid of geolocated mentions (not polygon containment). Each topic retains sample posts with their URL. It is an attention and discourse layer, complementary to (not a substitute for) official indicators.",
    methodology_pt: "Uma tendência de pulso é um agregado DERIVADO (volume de menções, tom médio, velocidade/pico) calculado sobre publicações sociais citadas: GDELT, Reddit, YouTube, Google Trends. O sentimento leva seu método (gdelt_tone) e nunca é apresentado como dado duro; o desdobramento por estado é uma atribuição por centroide mais próximo de menções geolocalizadas (não contenção poligonal). Cada tema conserva publicações de amostra com sua URL. Camada de atenção e discurso, complementar (não substituta) dos indicadores oficiais.",
    cadence_en: "Near-real-time (re-baked by cadence).",
    cadence_pt: "Quase tempo real (re-horneada por cadência).",
    acronym: "Pulso",
    full: "Pulso social · tendencia agregada y citada",
    agency: "Futuros · agregación determinista sobre fuentes sociales citadas",
    jurisdiction: "Regional (país × subregión)",
    url_root: "/metodologia",
    cadence: "Casi tiempo real (se regenera por cadencia).",
    methodology:
      "Una tendencia de pulso es un agregado DERIVADO (volumen de menciones, tono medio, velocidad/pico) calculado sobre publicaciones sociales citadas: GDELT, Reddit, YouTube, Google Trends. El sentimiento lleva su método (gdelt_tone) y nunca se presenta como dato duro; el desglose por estado es una asignación por centroide más cercano de menciones geolocalizadas (no contención poligonal). Cada tema conserva publicaciones de muestra con su URL. Capa de atención y discurso, complementaria (no sustituta) de los indicadores oficiales.",
    tier: "curated",
    license: "cite-only",
  },
  BIS: {
    key: "BIS",
    methodology_en: "The BIS publishes research on financial stability, cross-border payments, and tokenization (Innovation Hub: projects Guardian, Mariana, Agorá), as well as banking and market statistics. Futuros cites specific BIS documents and technical notes as a reference for regulatory design and financial infrastructure.",
    methodology_pt: "O BIS publica pesquisa sobre estabilidade financeira, pagamentos transfronteiriços e tokenização (Innovation Hub: projetos Guardian, Mariana, Agorá), além de estatísticas bancárias e de mercados. O Futuros cita documentos e notas técnicas específicas do BIS como referência de desenho regulatório e de infraestrutura financeira.",
    cadence_en: "Continuous; reports and projects published irregularly.",
    cadence_pt: "Contínua; relatórios e projetos publicados de forma irregular.",
    acronym: "BIS",
    full: "Bank for International Settlements",
    agency: "Bank for International Settlements · Innovation Hub & CPMI",
    jurisdiction: "Global",
    url_root: "https://www.bis.org",
    cadence: "Continua; informes y proyectos publicados de forma irregular.",
    methodology:
      "El BIS publica investigación sobre estabilidad financiera, pagos transfronterizos y tokenización (Innovation Hub: proyectos Guardian, Mariana, Agorá) además de estadísticas bancarias y de mercados. Futuros cita documentos y notas técnicas específicas del BIS como referencia de diseño regulatorio y de infraestructura financiera.",
    tier: "primary",
  },
  CAF: {
    key: "CAF",
    methodology_en: "CAF finances infrastructure, digital transformation, and regional integration in Latin America and publishes economic research (RED), project evaluations, and sectoral statistics. Futuros cites CAF reports as a basis for infrastructure costing and multilateral financing benchmarks.",
    methodology_pt: "A CAF financia infraestrutura, transformação digital e integração regional na América Latina e publica pesquisa econômica (RED), avaliações de projeto e estatísticas setoriais. O Futuros cita relatórios da CAF como base de custeio de infraestrutura e benchmarks de financiamento multilateral.",
    cadence_en: "Variable; annual and per-program reports.",
    cadence_pt: "Variável; relatórios anuais e por programa.",
    acronym: "CAF",
    full: "CAF · Banco de Desarrollo de América Latina y el Caribe",
    agency: "Corporación Andina de Fomento",
    jurisdiction: "América Latina y el Caribe",
    url_root: "https://www.caf.com",
    cadence: "Variable; informes anuales y por programa.",
    methodology:
      "CAF financia infraestructura, transformación digital e integración regional en América Latina y publica investigación económica (RED), evaluaciones de proyecto y estadísticas sectoriales. Futuros cita informes CAF como base de costeo de infraestructura y benchmarks de financiamiento multilateral.",
    tier: "primary",
  },
  CIDH: {
    key: "CIDH",
    methodology_en: "The CIDH is the autonomous body of the OEA that monitors human rights in the Americas: press releases, thematic reports (surveillance, citizen security, due process), and precautionary measures. Futuros cites specific press releases and reports as a normative source and a source on rights safeguards.",
    methodology_pt: "A CIDH é o órgão autônomo da OEA que monitora direitos humanos nas Américas: comunicados de imprensa, relatórios temáticos (vigilância, segurança cidadã, devido processo) e medidas cautelares. O Futuros cita comunicados e relatórios específicos como fonte normativa e de salvaguardas de direitos.",
    cadence_en: "Continuous; press releases, thematic and country reports.",
    cadence_pt: "Contínua; comunicados, relatórios temáticos e de país.",
    acronym: "CIDH",
    full: "Comisión Interamericana de Derechos Humanos (IACHR)",
    agency: "Organización de los Estados Americanos (OEA)",
    jurisdiction: "Sistema Interamericano",
    url_root: "https://www.oas.org/es/cidh",
    cadence: "Continua; comunicados, informes temáticos y de país.",
    methodology:
      "La CIDH es el órgano autónomo de la OEA que monitorea derechos humanos en las Américas: comunicados de prensa, informes temáticos (vigilancia, seguridad ciudadana, debido proceso) y medidas cautelares. Futuros cita comunicados e informes específicos como fuente normativa y de salvaguardas de derechos.",
    tier: "primary",
  },
  CNJ: {
    key: "CNJ",
    methodology_en: "The CNJ oversees the administration of the Brazilian judiciary and publishes 'Justiça em Números' (case stock, congestion, court productivity) and governance resolutions, including Res. 332/2020 on AI in the Judiciary. Futuros cites these reports for baselines of judicial caseload and frameworks for judicial AI.",
    methodology_pt: "O CNJ supervisiona a administração do poder judiciário brasileiro e publica a 'Justiça em Números' (acervo, congestionamento, produtividade dos tribunais) e resoluções de governança, incluída a Res. 332/2020 sobre IA no Poder Judiciário. O Futuros cita estes relatórios para linhas de base de carga judicial e marcos de IA judicial.",
    cadence_en: "Annual (Justiça em Números) + ad hoc resolutions.",
    cadence_pt: "Anual (Justiça em Números) + resoluções pontuais.",
    acronym: "CNJ",
    full: "Conselho Nacional de Justiça",
    agency: "Conselho Nacional de Justiça · Brasil",
    jurisdiction: "Brasil",
    url_root: "https://www.cnj.jus.br",
    cadence: "Anual (Justiça em Números) + resoluciones puntuales.",
    methodology:
      "El CNJ supervisa la administración del poder judicial brasileño y publica 'Justiça em Números' (acervo, congestión, productividad de tribunales) y resoluciones de gobernanza, incluida la Res. 332/2020 sobre IA en el Poder Judicial. Futuros cita estos informes para line bases de carga judicial y marcos de IA judicial.",
    tier: "primary",
  },
  CONAGUA: {
    key: "CONAGUA",
    methodology_en: "CONAGUA manages Mexico's water resources and publishes the Estadísticas del Agua, river-basin organizations, availability, and water stress. Futuros cites CONAGUA as a primary source of basin management and water data for water digital-twin pilots.",
    methodology_pt: "A CONAGUA administra os recursos hídricos do México e publica as Estadísticas del Agua, organismos de bacia, disponibilidade e estresse hídrico. O Futuros cita a CONAGUA como fonte primária de gestão de bacias e dados de água para pilotos de gêmeos digitais hídricos.",
    cadence_en: "Continuous; annual water statistics.",
    cadence_pt: "Contínua; estatísticas da água anuais.",
    acronym: "CONAGUA",
    full: "Comisión Nacional del Agua",
    agency: "CONAGUA · SEMARNAT, México",
    jurisdiction: "México",
    url_root: "https://www.gob.mx/conagua",
    cadence: "Continua; estadísticas del agua anuales.",
    methodology:
      "CONAGUA administra los recursos hídricos de México y publica las Estadísticas del Agua, organismos de cuenca, disponibilidad y estrés hídrico. Futuros cita CONAGUA como fuente primaria de gestión de cuencas y datos de agua para pilotos de gemelos digitales hídricos.",
    tier: "primary",
  },
  EITI: {
    key: "EITI",
    methodology_en: "EITI is the global standard for extractive-industry transparency: disclosure of payments, beneficial owners, and contracts by implementing country, with periodic board validations. Futuros cites board decisions and EITI country data as a source on extractive governance.",
    methodology_pt: "A EITI é o padrão global de transparência das indústrias extrativas: divulgação de pagamentos, beneficiários finais e contratos por país implementador, com validações periódicas do conselho. O Futuros cita decisões do conselho e dados de país da EITI como fonte de governança extrativa.",
    cadence_en: "By country validation (multi-year cycle) + annual reports.",
    cadence_pt: "Por validação de país (ciclo plurianual) + relatórios anuais.",
    acronym: "EITI",
    full: "Extractive Industries Transparency Initiative",
    agency: "EITI International Secretariat",
    jurisdiction: "Global (países implementadores)",
    url_root: "https://eiti.org",
    cadence: "Por validación de país (ciclo plurianual) + informes anuales.",
    methodology:
      "EITI es el estándar global de transparencia de industrias extractivas: divulgación de pagos, beneficiarios finales y contratos por país implementador, con validaciones periodicas del consejo. Futuros cita decisiones del consejo y datos de país EITI como fuente de gobernanza extractiva.",
    tier: "primary",
  },
  IFT: {
    key: "IFT",
    methodology_en: "The IFT is Mexico's autonomous telecommunications and broadcasting regulator: coverage, broadband penetration, spectrum and competition. Futuros cites the IFT's Banco de Información de Telecomunicaciones for connectivity baselines.",
    methodology_pt: "O IFT é o regulador autônomo de telecomunicações e radiodifusão do México: cobertura, penetração de banda larga, espectro e concorrência. A Futuros cita o Banco de Información de Telecomunicaciones do IFT para linhas de base de conectividade.",
    cadence_en: "Continuous; statistical information bank quarterly/annual.",
    cadence_pt: "Contínua; banco de informação estatística trimestral/anual.",
    acronym: "IFT",
    full: "Instituto Federal de Telecomunicaciones",
    agency: "IFT · México",
    jurisdiction: "México",
    url_root: "https://www.ift.org.mx",
    cadence: "Continua; banco de información estadística trimestral/anual.",
    methodology:
      "El IFT es el regulador autónomo de telecomunicaciones y radiodifusión de México: cobertura, penetración de banda ancha, espectro y competencia. Futuros cita el Banco de Información de Telecomunicaciones del IFT para líneas base de conectividad.",
    tier: "primary",
  },
  UNODC: {
    key: "UNODC",
    methodology_en: "UNODC compiles global statistics on homicide, organized crime, drugs and criminal justice, harmonized from national sources (police and health). The Global Study on Homicide is the reference for comparable homicide rates. Futuros cites dataUNODC for citizen-security baselines.",
    methodology_pt: "O UNODC compila estatísticas globais de homicídio, crime organizado, drogas e justiça penal harmonizadas a partir de fontes nacionais (polícia e saúde). O Global Study on Homicide é a referência de taxas de homicídio comparáveis. A Futuros cita o dataUNODC para linhas de base de segurança cidadã.",
    cadence_en: "Annual; Global Study on Homicide and crime series.",
    cadence_pt: "Anual; Global Study on Homicide e séries de crime.",
    acronym: "UNODC",
    full: "United Nations Office on Drugs and Crime",
    agency: "UNODC · dataUNODC",
    jurisdiction: "Global",
    url_root: "https://dataunodc.un.org",
    cadence: "Anual; Global Study on Homicide y series de delito.",
    methodology:
      "UNODC compila estadísticas globales de homicidio, delito organizado, drogas y justicia penal armonizadas desde fuentes nacionales (policía y salud). El Global Study on Homicide es la referencia de tasas de homicidio comparables. Futuros cita dataUNODC para líneas base de seguridad ciudadana.",
    tier: "primary",
  },
  EMBER: {
    key: "EMBER",
    methodology_en: "Ember compiles the world's reference open electricity database: generation by fuel (coal, gas, hydro, wind, solar, nuclear), demand, capacity and power-sector emissions, by country and year since 2000. It reconciles official sources (ENTSO-E, EIA, national grid operators) with UN energy data to produce a cross-country comparable series. Futuros ingests three energy-transition indicators (share of renewables in generation, share of wind+solar, and electricity demand per capita), key to the environment and infrastructure pillars in a region with the world's cleanest electricity matrix (hydro-dominant) but uneven access. Coverage of all 25 countries. Data under CC BY 4.0.",
    methodology_pt: "A Ember compila a base aberta de eletricidade de referência mundial: geração por combustível (carvão, gás, hidro, eólica, solar, nuclear), demanda, capacidade e emissões do setor elétrico, por país e ano desde 2000. Reconcilia fontes oficiais (ENTSO-E, EIA, operadores de rede nacionais) com os dados energéticos da ONU para produzir uma série comparável entre países. A Futuros ingere três indicadores de transição energética (participação de renováveis na geração, participação de eólica+solar e demanda elétrica per capita), fundamentais para os pilares de meio ambiente e infraestrutura em uma região com a matriz elétrica mais limpa do mundo (hidrelétrica dominante), mas com acesso desigual. Cobertura dos 25 países. Dados sob CC BY 4.0.",
    cadence_en: "Annual (with semiannual update).",
    cadence_pt: "Anual (com atualização semestral).",
    acronym: "Ember",
    full: "Ember · Yearly Electricity Data",
    agency: "Ember (think tank energético independiente)",
    jurisdiction: "Global",
    url_root: "https://ember-energy.org/data/yearly-electricity-data/",
    // Per-country record: Ember's country page where one exists (ARG/BRA/CHL/MEX),
    // else the Electricity Data Explorer filtered to the country. Other
    // country-page slugs 301 to /page-not-found/ (see registry/ember-links.ts).
    url_template: (id) => {
      const { prefix, iso3 } = parseMultiId(id);
      return emberCountryUrl(iso3, emberDatasetFor(prefix));
    },
    cadence: "Anual (con actualización semestral).",
    methodology:
      "Ember compila la base abierta de electricidad de referencia mundial: generación por combustible (carbón, gas, hidro, eólica, solar, nuclear), demanda, capacidad y emisiones del sector eléctrico, por país y año desde 2000. Reconcilia fuentes oficiales (ENTSO-E, EIA, operadores de red nacionales) con los datos energéticos de la ONU para dar una serie comparable entre países. Futuros ingiere tres indicadores de transición energética (participación de renovables en la generación, participación de eólica+solar, y demanda eléctrica per cápita), claves para los pilares de medio ambiente e infraestructura en una región con la matriz eléctrica más limpia del mundo (hidroeléctrica dominante) pero desigual acceso. Cobertura de los 25 países. Datos bajo CC BY 4.0.",
    tier: "primary",
    license: "cc-by",
  },
  WID: {
    key: "WID",
    methodology_en: "The World Inequality Database (WID), from the World Inequality Lab, is the world's reference source for the distribution of income and wealth, built with the DINA method (Distributional National Accounts), which reconciles household surveys, tax records and national accounts, correcting the underreporting of top incomes that affects traditional surveys. Futuros ingests the pre-tax share of the top 10% and the top 1% (variable sptincj992, adults with equal-split) plus the pre-tax national-income Gini (gptincj992, p0p100) on the 0–1 scale — distinct from survey Ginis such as CASEN. The values are modeled estimates covering all 25 countries with long historical series (1980–2024). Openly usable data with citation.",
    methodology_pt: "A World Inequality Database (WID), do World Inequality Lab, é a fonte de referência mundial para a distribuição da renda e da riqueza, construída com o método DINA (Distributional National Accounts), que reconcilia pesquisas domiciliares, registros fiscais e contas nacionais, corrigindo a subdeclaração das rendas altas que afeta as pesquisas tradicionais. A Futuros ingere a participação pré-impostos dos 10% e do 1% mais ricos (variável sptincj992, adultos com repartição igualitária) e o Gini da renda nacional pré-impostos (gptincj992, p0p100) na escala 0–1 — distinto de Ginis de pesquisa como o CASEN. Os valores são estimativas modeladas que cobrem os 25 países com séries históricas longas (1980–2024). Dados de uso aberto com citação.",
    cadence_en: "Annual (with DINA methodological revisions).",
    cadence_pt: "Anual (com revisões metodológicas DINA).",
    acronym: "WID",
    full: "World Inequality Database",
    agency: "World Inequality Lab (París School of Economics)",
    jurisdiction: "Global",
    url_root: "https://wid.world/data/",
    // The per-country bulk CSV is the literal, stable provenance record for every
    // value we cite (HTTP 200, ISO2-keyed). It contains the exact variable/year/
    // value rows ingested — country-specific verification, not a generic landing.
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      const iso2 = iso3 ? ISO3_TO_ISO2_WB[iso3] : undefined;
      return iso2
        ? `https://wid.world/bulk_download/WID_data_${iso2}.csv`
        : "https://wid.world/data/";
    },
    cadence: "Anual (con revisiones metodológicas DINA).",
    methodology:
      "La World Inequality Database (WID), del World Inequality Lab, es la fuente de referencia mundial para la distribución del ingreso y la riqueza, construida con el método DINA (Distributional National Accounts) que reconcilia encuestas de hogares, registros fiscales y cuentas nacionales, corrigiendo la subdeclaración de los ingresos altos que afecta a las encuestas tradicionales. Futuros ingiere la participación pre-impuestos del 10% y del 1% más ricos (variable sptincj992, adultos con reparto igualitario) y el Gini del ingreso nacional pre-impuestos (gptincj992, p0p100) en escala 0–1 — distinto de Ginis de encuesta como CASEN. Los valores son estimaciones modeladas que cubren los 25 países con series históricas largas (1980–2024). Datos de uso abierto con cita.",
    tier: "primary",
  },
  ...GOVERNANCE_INDICES_SOURCES,
  ...SITUATIONAL_AWARENESS_SOURCES,
  CLIMATE_TRACE: {
    key: "CLIMATE_TRACE",
    methodology_en: "Climate TRACE is an independent greenhouse-gas emissions inventory built with satellite observation, sensors, and artificial intelligence, without relying on national self-reporting. It covers all 25 countries in the region with CO2e totals (GWP-100, which weights methane and nitrous oxide over 100 years) including land use (LULUCF), so its figures differ from fossil-only inventories (Climate Watch, EDGAR). Its value for Futuros is independent verification against official figures: sovereign third-party measurement, reporting and verification (MRV). Open API, data under CC BY 4.0.",
    methodology_pt: "O Climate TRACE é um inventário independente de emissões de gases de efeito estufa construído com observação por satélite, sensores e inteligência artificial, sem depender dos autorrelatos nacionais. Cobre os 25 países da região com totais de CO2e (GWP-100, que pondera o metano e o óxido nitroso em 100 anos) incluindo o uso da terra (LULUCF), de modo que seus números diferem dos inventários somente fósseis (Climate Watch, EDGAR). Seu valor para a Futuros é a verificação independente frente às cifras oficiais: medição, relato e verificação (MRV) soberana de terceiros. API aberta, dados sob CC BY 4.0.",
    cadence_en: "Annual (with sector-level updates).",
    cadence_pt: "Anual (com atualizações por setor).",
    acronym: "Climate TRACE",
    full: "Climate TRACE · independent emissions inventory",
    agency: "Coalición Climate TRACE",
    jurisdiction: "Global",
    url_root: "https://climatetrace.org",
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      return iso3
        ? `https://api.climatetrace.org/v6/country/emissions?since=2023&to=2023&countries=${iso3}`
        : "https://climatetrace.org";
    },
    cadence: "Anual (con actualizaciones por sector).",
    methodology:
      "Climate TRACE es un inventario independiente de emisiones de gases de efecto invernadero construido con observación satelital, sensores e inteligencia artificial, sin depender de los autorreportes nacionales. Cubre los 25 países de la región con totales de CO2e (GWP-100, que pondera metano y óxido nitroso a 100 años) incluyendo el uso de la tierra (LULUCF), por lo que sus cifras difieren de los inventarios solo-fósiles (Climate Watch, EDGAR). Su valor para Futuros es la verificación independiente frente a las cifras oficiales: medición, reporte y verificación (MRV) soberana de terceros. API abierta, datos bajo CC BY 4.0.",
    tier: "primary",
    license: "cc-by",
  },
  PEN: {
    key: "PEN",
    methodology_en: "The Programa Estado de la Nación (PEN) is a research center of CONARE (the council of rectors of Costa Rica's public universities) that since 1994 has produced the Informe Estado de la Nación on sustainable human development and its sister reports (Education, Justice, Central American Region, Capacities in Science, Technology and Innovation). Its Statistical Compendium (estadisticas.estadonacion.or.cr) exposes ~745 indicators as time series, and the DSpace repository (repositorio.conare.ac.cr; OAI-PMH, persistent Handle identifiers) archives each report down to the chapter level. PEN compiles statistics from national producers (INEC, MEP, Poder Judicial, Organismo Judicial, CCP-UCR); the provenance of each series is preserved in the citation. The Compendium's reuse license is not explicitly declared: the data are served openly and treated as primary factual data, cited and linked to its specific record.",
    methodology_pt: "O Programa Estado de la Nación (PEN) é um centro de pesquisa do CONARE (o conselho de reitores das universidades públicas da Costa Rica) que desde 1994 produz o Informe Estado de la Nación sobre desenvolvimento humano sustentável e seus informes irmãos (Educação, Justiça, Região centro-americana, Capacidades em Ciência, Tecnologia e Inovação). Seu Compêndio Estatístico (estadisticas.estadonacion.or.cr) expõe ~745 indicadores como séries temporais e o repositório DSpace (repositorio.conare.ac.cr; OAI-PMH, identificadores Handle persistentes) arquiva cada informe até o nível de capítulo. O PEN compila estatísticas de produtores nacionais (INEC, MEP, Poder Judicial, Organismo Judicial, CCP-UCR); a procedência de cada série é conservada na citação. A licença de reutilização do Compêndio não está declarada explicitamente: os dados são disponibilizados de forma aberta e tratados como dado factual primário, citado e vinculado ao seu registro específico.",
    cadence_en: "Annual (Informe Estado de la Nación); biennial/periodic for the sister reports (Education, Justice, Region, Capacities in STI).",
    cadence_pt: "Anual (Informe Estado de la Nación); bienal/periódico os informes irmãos (Educação, Justiça, Região, Capacidades em CTI).",
    acronym: "PEN",
    full: "Programa Estado de la Nación (CONARE)",
    agency: "Consejo Nacional de Rectores · universidades públicas de Costa Rica",
    jurisdiction: "Costa Rica (informe regional para Centroamérica)",
    url_root: "https://estadisticas.estadonacion.or.cr",
    // Citation ids `pen-<indicadorId>-cri-<año>` reconstruyen el registro exacto
    // del Compendio Estadístico. La UI del visualizador es una SPA sin ruta estable
    // por indicador, así que el registro canónico es el endpoint de datos del API.
    url_template: (id) => {
      const { prefix } = parseMultiId(id);
      const m = prefix.match(/^pen-(\d+)$/);
      if (!m) return "https://estadisticas.estadonacion.or.cr";
      return `https://estadisticas.estadonacion.or.cr/api/datos_indicadores?indicators=%5B${m[1]}%5D&regions=%5B%5D&years=%5B%5D`;
    },
    cadence: "Anual (Informe Estado de la Nación); bienal/periódico los informes hermanos (Educación, Justicia, Región, Capacidades en CTI).",
    methodology:
      "El Programa Estado de la Nación (PEN) es un centro de investigación del CONARE (el consejo de rectores de las universidades públicas de Costa Rica) que desde 1994 produce el Informe Estado de la Nación sobre desarrollo humano sostenible y sus informes hermanos (Educación, Justicia, Región centroamericana, Capacidades en Ciencia, Tecnología e Innovación). Su Compendio Estadístico (estadisticas.estadonacion.or.cr) expone ~745 indicadores como series temporales y el repositorio DSpace (repositorio.conare.ac.cr; OAI-PMH, identificadores Handle persistentes) archiva cada informe hasta el nivel de capítulo. PEN compila estadísticas de productores nacionales (INEC, MEP, Poder Judicial, Organismo Judicial, CCP-UCR); la procedencia de cada serie se conserva en la cita. La licencia de reutilización del Compendio no está declarada explícitamente: los datos se sirven de forma abierta y se tratan como dato factual primario, citado y enlazado a su registro específico.",
    tier: "primary",
  },
  WMO: {
    key: "WMO",
    methodology_en: "The WMO coordinates global meteorology, hydrology, and climate services, and co-leads 'Early Warnings for All' (EW4All). It publishes the status of multi-hazard early-warning systems and the 'triple dividend' of early warning. Futuros cites the WMO for the design and costing of early-warning pilots.",
    methodology_pt: "A OMM coordena a meteorologia, a hidrologia e os serviços climáticos globais, e colidera o 'Early Warnings for All' (EW4All). Publica o estado dos sistemas de alerta multiperigo e o 'triplo dividendo' do alerta precoce. A Futuros cita a OMM para o desenho e o custeio de pilotos de alerta precoce.",
    cadence_en: "Continuous; reports and status of warning systems.",
    cadence_pt: "Contínua; informes e estado dos sistemas de alerta.",
    acronym: "WMO/OMM",
    full: "World Meteorological Organization",
    agency: "Organización Meteorológica Mundial · ONU",
    jurisdiction: "Global",
    url_root: "https://wmo.int",
    cadence: "Continua; informes y estado de los sistemas de alerta.",
    methodology:
      "La OMM coordina meteorología, hidrología y servicios climáticos globales, y co-lidera 'Early Warnings for All' (EW4All). Publica el estado de los sistemas de alerta multipeligro y el 'triple dividendo' de la alerta temprana. Futuros cita la OMM para diseño y costeo de pilotos de alerta temprana.",
    tier: "primary",
  },
  NIST: {
    key: "NIST",
    methodology_en: "NIST sets world-reference technical standards: the Face Recognition Vendor Test (FRVT) evaluates the accuracy and bias of biometric algorithms, and the Post-Quantum Cryptography (PQC) program standardizes quantum-resistant cryptography. Futuros cites NIST as a technical reference for identity and cryptography pilots.",
    methodology_pt: "O NIST fixa padrões técnicos de referência mundial: o Face Recognition Vendor Test (FRVT) avalia a precisão e o viés de algoritmos biométricos, e o programa Post-Quantum Cryptography (PQC) padroniza a criptografia resistente a quântica. A Futuros cita o NIST como referência técnica para pilotos de identidade e criptografia.",
    cadence_en: "Continuous; benchmarks (FRVT) and standards (PQC) by program.",
    cadence_pt: "Contínua; benchmarks (FRVT) e padrões (PQC) por programa.",
    acronym: "NIST",
    full: "National Institute of Standards and Technology",
    agency: "NIST · U.S. Department of Commerce",
    jurisdiction: "Estados Unidos (referencia global)",
    url_root: "https://www.nist.gov",
    cadence: "Continua; benchmarks (FRVT) y estándares (PQC) por programa.",
    methodology:
      "NIST fija estándares técnicos de referencia mundial: el Face Recognition Vendor Test (FRVT) evalúa precisión y sesgo de algoritmos biométricos, y el programa Post-Quantum Cryptography (PQC) estandariza criptografía resistente a cuántica. Futuros cita NIST como referencia técnica para pilotos de identidad y criptografía.",
    tier: "primary",
  },
  W3C: {
    key: "W3C",
    methodology_en: "The W3C standardizes open web technologies, including the Verifiable Credentials (VC) and Decentralized Identifiers (DID) that underpin decentralized digital identity. Futuros cites W3C recommendations as a normative reference for sovereign identity pilots.",
    methodology_pt: "O W3C padroniza tecnologias web abertas, incluídas as Verifiable Credentials (VC) e os Decentralized Identifiers (DID) que sustentam a identidade digital descentralizada. A Futuros cita recomendações do W3C como referência normativa para pilotos de identidade soberana.",
    cadence_en: "Per recommendation (versioned).",
    cadence_pt: "Por recomendação (versionada).",
    acronym: "W3C",
    full: "World Wide Web Consortium",
    agency: "W3C · Web Standards",
    jurisdiction: "Global",
    url_root: "https://www.w3.org/TR",
    cadence: "Por recomendación (versionada).",
    methodology:
      "El W3C estandariza tecnologías web abiertas, incluidas las Verifiable Credentials (VC) y los Decentralized Identifiers (DID) que sustentan la identidad digital descentralizada. Futuros cita recomendaciones del W3C como referencia normativa para pilotos de identidad soberana.",
    tier: "primary",
  },
  AEPD: {
    key: "AEPD",
    methodology_en: "The AEPD is Spain's data protection authority; its guidance on data processing, biometrics, and automated decisions is a frequent reference for Latin American regulators. Futuros cites it as a benchmark for personal-data safeguards.",
    methodology_pt: "A AEPD é a autoridade de proteção de dados espanhola; suas diretrizes sobre tratamento de dados, biometria e decisões automatizadas são referência frequente para reguladores latino-americanos. A Futuros a cita como benchmark de salvaguardas de dados pessoais.",
    cadence_en: "Continuous; guidance and resolutions.",
    cadence_pt: "Contínua; diretrizes e resoluções.",
    acronym: "AEPD",
    full: "Agencia Española de Protección de Datos",
    agency: "AEPD · España",
    jurisdiction: "España (referencia para LATAM)",
    url_root: "https://www.aepd.es",
    cadence: "Continua; guías y resoluciones.",
    methodology:
      "La AEPD es la autoridad de protección de datos española; sus guías sobre tratamiento de datos, biometría y decisiones automatizadas son referencia frecuente para reguladores latinoamericanos. Futuros la cita como benchmark de salvaguardas de datos personales.",
    tier: "secondary",
  },
  AGESIC: {
    key: "AGESIC",
    methodology_en: "AGESIC leads Uruguay's digital government: digital identity, interoperability and government cloud. Uruguay is a regional benchmark for e-gov; Futuros cites AGESIC for the design of digital identity and public digital infrastructure.",
    methodology_pt: "A AGESIC lidera o governo digital uruguaio: identidade digital, interoperabilidade e nuvem de governo. O Uruguai é uma referência regional em e-gov; a Futuros cita a AGESIC para o desenho de identidade digital e infraestrutura pública digital.",
    cadence_en: "Continuous.",
    cadence_pt: "Contínua.",
    acronym: "AGESIC",
    full: "Agencia de Gobierno Electrónico y Sociedad de la Información (Uruguay)",
    agency: "AGESIC · Presidencia, Uruguay",
    jurisdiction: "Uruguay",
    url_root: "https://www.gub.uy/agencia-gobierno-electronico-sociedad-informacion-conocimiento",
    cadence: "Continua.",
    methodology:
      "AGESIC dirige el gobierno digital uruguayo: identidad digital, interoperabilidad y nube de gobierno. Uruguay es un referente regional de e-gov; Futuros cita a AGESIC para diseño de identidad e infraestructura pública digital.",
    tier: "primary",
  },
  AFD: {
    key: "AFD",
    methodology_en: "AFD finances development and infrastructure with a presence in Latin America and publishes research and project evaluations. Futuros cites it as a source of concessional financing and cooperation benchmarks.",
    methodology_pt: "A AFD financia desenvolvimento e infraestrutura com presença na América Latina e publica pesquisas e avaliações de projeto. A Futuros a cita como fonte de financiamento concessional e benchmarks de cooperação.",
    cadence_en: "Variable; by project and report.",
    cadence_pt: "Variável; por projeto e relatório.",
    acronym: "AFD",
    full: "Agence Française de Développement",
    agency: "AFD · Francia",
    jurisdiction: "Global (cooperación)",
    url_root: "https://www.afd.fr",
    cadence: "Variable; por proyecto e informe.",
    methodology:
      "La AFD financia desarrollo e infraestructura con presencia en América Latina y publica investigación y evaluaciones de proyecto. Futuros la cita como fuente de financiamiento concesional y benchmarks de cooperación.",
    tier: "secondary",
  },
  ALADI: {
    key: "ALADI",
    methodology_en: "ALADI is the largest Latin American integration bloc; it publishes intraregional trade statistics, agreements and facilitation frameworks. Futuros cites it for regional trade and digital integration.",
    methodology_pt: "A ALADI é o maior bloco de integração latino-americano; publica estatísticas de comércio intrarregional, acordos e marcos de facilitação. A Futuros a cita para integração comercial e digital regional.",
    cadence_en: "Continuous; trade statistics.",
    cadence_pt: "Contínua; estatísticas de comércio.",
    acronym: "ALADI",
    full: "Asociación Latinoamericana de Integración",
    agency: "ALADI",
    jurisdiction: "América Latina",
    url_root: "https://www.aladi.org",
    cadence: "Continua; estadísticas de comercio.",
    methodology:
      "ALADI es el mayor bloque de integración latinoamericano; publica estadísticas de comercio intrarregional, acuerdos y marcos de facilitación. Futuros la cita para integración comercial y digital regional.",
    tier: "secondary",
  },
  ANTAQ: {
    key: "ANTAQ",
    methodology_en: "ANTAQ regulates Brazilian waterway transport and publishes the Anuário Estatístico Aquaviário (cargo movement, port performance). Futuros cites it for logistics and port baselines.",
    methodology_pt: "A ANTAQ regula o transporte aquaviário brasileiro e publica o Anuário Estatístico Aquaviário (movimentação de carga, desempenho portuário). A Futuros o cita para linhas de base de logística e portos.",
    cadence_en: "Annual (Anuário) + continuous port statistics.",
    cadence_pt: "Anual (Anuário) + estatísticas portuárias contínuas.",
    acronym: "ANTAQ",
    full: "Agência Nacional de Transportes Aquaviários",
    agency: "ANTAQ · Brasil",
    jurisdiction: "Brasil",
    url_root: "https://www.gov.br/antaq",
    cadence: "Anual (Anuário) + estadísticas portuarias continuas.",
    methodology:
      "ANTAQ regula el transporte acuaviario brasileño y publica el Anuário Estatístico Aquaviário (movimiento de carga, desempeño portuario). Futuros lo cita para líneas base de logística y puertos.",
    tier: "primary",
  },
  ASOBANCARIA: {
    key: "ASOBANCARIA",
    methodology_en: "Asobancaria brings together Colombian banks and publishes the Reporte de Inclusión Financiera and sector analyses. Futuros cites it for financial inclusion and credit in Colombia (a sector source, not a state one).",
    methodology_pt: "A Asobancaria reúne a banca colombiana e publica o Reporte de Inclusión Financiera e análises setoriais. A Futuros a cita para inclusão financeira e crédito na Colômbia (fonte setorial, não estatal).",
    cadence_en: "Continuous; inclusion reports and economic weeklies.",
    cadence_pt: "Contínua; relatórios de inclusão e semanas econômicas.",
    acronym: "Asobancaria",
    full: "Asociación Bancaria y de Entidades Financieras de Colombia",
    agency: "Asobancaria",
    jurisdiction: "Colombia",
    url_root: "https://www.asobancaria.com",
    cadence: "Continua; informes de inclusión y semanas económicas.",
    methodology:
      "Asobancaria agrupa a la banca colombiana y publica el Reporte de Inclusión Financiera y análisis sectoriales. Futuros la cita para inclusión financiera y crédito en Colombia (fuente sectorial, no estatal).",
    tier: "secondary",
  },
  CADE: {
    key: "CADE",
    methodology_en: "CADE is the Brazilian antitrust authority; it investigates cartels (including collusion in public procurement) and publishes decisions and compliance guidelines. Futuros cites it for cartel detection in procurement.",
    methodology_pt: "O CADE é a autoridade antitruste brasileira; investiga cartéis (incluindo conluio em compras públicas) e publica decisões e guias de conformidade. A Futuros o cita para detecção de cartéis em contratações.",
    cadence_en: "Continuous; decisions and guidelines.",
    cadence_pt: "Contínua; decisões e guias.",
    acronym: "CADE",
    full: "Conselho Administrativo de Defesa Econômica",
    agency: "CADE · Brasil",
    jurisdiction: "Brasil",
    url_root: "https://www.gov.br/cade",
    cadence: "Continua; decisiones y guías.",
    methodology:
      "CADE es la autoridad antimonopolio brasileña; investiga carteles (incluida colusión en compras públicas) y publica decisiones y guías de cumplimiento. Futuros lo cita para detección de carteles en contratación.",
    tier: "primary",
  },
  CIAT: {
    key: "CIAT",
    methodology_en: "CIAT brings together the region's tax administrations and publishes research on the tax gap, VAT/income-tax efficiency and taxpayer rights. Futuros cites CIAT working papers for tax AI pilots.",
    methodology_pt: "O CIAT reúne as administrações tributárias da região e publica pesquisas sobre a lacuna tributária, eficiência do IVA/imposto de renda e direitos do contribuinte. A Futuros cita working papers do CIAT para pilotos de IA tributária.",
    cadence_en: "Continuous; working papers and comparative data.",
    cadence_pt: "Contínua; working papers e dados comparados.",
    acronym: "CIAT",
    full: "Centro Interamericano de Administraciones Tributarias",
    agency: "CIAT",
    jurisdiction: "América Latina y el Caribe",
    url_root: "https://www.ciat.org",
    cadence: "Continua; working papers y datos comparados.",
    methodology:
      "CIAT reúne a las administraciones tributarias de la región y publica investigación sobre brecha tributaria, eficiencia del IVA/ISR y derechos del contribuyente. Futuros cita working papers del CIAT para pilotos de IA tributaria.",
    tier: "primary",
  },
  CHILECOMPRA: {
    key: "CHILECOMPRA",
    methodology_en: "ChileCompra operates Chile's public procurement system and its Observatorio for detecting irregularities. Futuros cites it as a reference case and baseline for open-procurement pilots.",
    methodology_pt: "A ChileCompra opera o sistema de compras públicas do Chile e seu Observatorio de detecção de irregularidades. A Futuros a cita como caso de referência e linha de base para pilotos de compras abertas.",
    cadence_en: "Continuous; observatory and open procurement data.",
    cadence_pt: "Contínua; observatório e dados abertos de compras.",
    acronym: "ChileCompra",
    full: "Dirección de Compras y Contratación Pública (ChileCompra)",
    agency: "ChileCompra · Ministerio de Hacienda, Chile",
    jurisdiction: "Chile",
    url_root: "https://www.chilecompra.cl",
    cadence: "Continua; observatorio y datos abiertos de compras.",
    methodology:
      "ChileCompra opera el sistema de compras públicas de Chile y su Observatorio de detección de irregularidades. Futuros lo cita como caso de referencia y línea base para pilotos de compras abiertas.",
    tier: "primary",
  },
  CVM: {
    key: "CVM",
    methodology_en: "The CVM regulates the Brazilian securities market; Resolution 175/22 enables tokenized funds, a basis for institutional DeFi pilots. Futuros cites CVM resolutions and data as a regulatory framework.",
    methodology_pt: "A CVM regula o mercado de valores mobiliários brasileiro; a Resolução 175/22 habilita fundos tokenizados, base para pilotos de DeFi institucional. A Futuros cita resoluções e dados da CVM como marco regulatório.",
    cadence_en: "Continuous; resolutions and market data.",
    cadence_pt: "Contínua; resoluções e dados de mercado.",
    acronym: "CVM",
    full: "Comissão de Valores Mobiliários",
    agency: "CVM · Brasil",
    jurisdiction: "Brasil",
    url_root: "https://www.gov.br/cvm",
    cadence: "Continua; resoluciones y datos de mercado.",
    methodology:
      "La CVM regula el mercado de valores brasileño; la Resolución 175/22 habilita fondos tokenizados, base para pilotos DeFi institucional. Futuros cita resoluciones y datos de la CVM como marco regulatorio.",
    tier: "primary",
  },
  DEIS: {
    key: "DEIS",
    methodology_en: "DEIS publishes Chile's official health statistics: mortality, hospital discharges, waiting lists and cancer. Futuros cites it for health baselines in Chilean health pilots.",
    methodology_pt: "O DEIS publica as estatísticas oficiais de saúde do Chile: mortalidade, altas hospitalares, listas de espera e câncer. A Futuros o cita para linhas de base sanitárias em pilotos de saúde chilenos.",
    cadence_en: "Continuous; vital and morbidity statistics.",
    cadence_pt: "Contínua; estatísticas vitais e de morbidade.",
    acronym: "DEIS",
    full: "Departamento de Estadísticas e Información de Salud (Chile)",
    agency: "DEIS · Ministerio de Salud, Chile",
    jurisdiction: "Chile",
    url_root: "https://deis.minsal.cl",
    cadence: "Continua; estadísticas vitales y de morbilidad.",
    methodology:
      "El DEIS publica las estadísticas oficiales de salud de Chile: mortalidad, egresos hospitalarios, listas de espera y cáncer. Futuros lo cita para líneas base sanitarias en pilotos de salud chilenos.",
    tier: "primary",
  },
  DGEEC: {
    key: "DGEEC",
    methodology_en: "Paraguay's INE (formerly DGEEC) produces the censuses, the Encuesta Permanente de Hogares and official socioeconomic statistics. Futuros cites it as the primary source of Paraguayan data.",
    methodology_pt: "O INE do Paraguai (antiga DGEEC) produz os censos, a Encuesta Permanente de Hogares e estatísticas socioeconômicas oficiais. A Futuros o cita como fonte primária de dados do Paraguai.",
    cadence_en: "Continuous; censuses and household surveys.",
    cadence_pt: "Contínua; censos e pesquisas domiciliares.",
    acronym: "INE-PY",
    full: "Instituto Nacional de Estadística (ex-DGEEC), Paraguay",
    agency: "INE · Paraguay",
    jurisdiction: "Paraguay",
    url_root: "https://www.ine.gov.py",
    cadence: "Continua; censos y encuestas de hogares.",
    methodology:
      "El INE de Paraguay (antes DGEEC) produce los censos, la Encuesta Permanente de Hogares y estadísticas socioeconómicas oficiales. Futuros lo cita como fuente primaria de datos de Paraguay.",
    tier: "primary",
  },
  MAPBIOMAS: {
    key: "MAPBIOMAS",
    methodology_en: "MapBiomas maps land use and land cover, deforestation and fire using satellite imagery processed in the cloud with open scientific validation. It is a regional benchmark for forest monitoring. Futuros cites it for deforestation-radar pilots.",
    methodology_pt: "O MapBiomas mapeia uso e cobertura do solo, desmatamento e fogo com imagens de satélite processadas na nuvem e validação científica aberta. É referência regional de monitoramento florestal. A Futuros o cita para pilotos de radar de desmatamento.",
    cadence_en: "Annual; land-cover and deforestation series.",
    cadence_pt: "Anual; séries de cobertura e desmatamento.",
    acronym: "MapBiomas",
    full: "MapBiomas",
    agency: "MapBiomas · red colaborativa (RAISG/Brasil)",
    jurisdiction: "Brasil / Amazonía / pan-LATAM",
    url_root: "https://mapbiomas.org",
    cadence: "Anual; series de cobertura y deforestación.",
    methodology:
      "MapBiomas mapea uso y cobertura del suelo, deforestación y fuego con imágenes satelitales procesadas en la nube y validación científica abierta. Es referencia regional de monitoreo forestal. Futuros lo cita para pilotos de radar de deforestación.",
    tier: "primary",
  },
  MEF_UY: {
    key: "MEF_UY",
    methodology_en: "Uruguay's MEF publishes public finances, fiscal policy and official economic data. Futuros cites it for fiscal and financing parameters in Uruguayan pilots.",
    methodology_pt: "O MEF uruguaio publica finanças públicas, política fiscal e dados econômicos oficiais. A Futuros o cita para parâmetros fiscais e de financiamento em pilotos uruguaios.",
    cadence_en: "Continuous; public finances and reports.",
    cadence_pt: "Contínua; finanças públicas e relatórios.",
    acronym: "MEF-UY",
    full: "Ministerio de Economía y Finanzas (Uruguay)",
    agency: "MEF · Uruguay",
    jurisdiction: "Uruguay",
    url_root: "https://www.gub.uy/ministerio-economia-finanzas",
    cadence: "Continua; finanzas públicas e informes.",
    methodology:
      "El MEF uruguayo publica finanzas públicas, política fiscal y datos económicos oficiales. Futuros lo cita para parámetros fiscales y de financiamiento en pilotos uruguayos.",
    tier: "primary",
  },
  MINEM_PE: {
    key: "MINEM_PE",
    methodology_en: "Peru's MINEM leads energy and mining policy, including rural electrification (FONIE/DGER). Futuros cites it for rural electricity-access baselines in Andean mini-grid pilots.",
    methodology_pt: "O MINEM peruano dirige a política energética e mineradora, incluindo a eletrificação rural (FONIE/DGER). A Futuros o cita para linhas de base de acesso elétrico rural em pilotos de mini-redes andinas.",
    cadence_en: "Continuous; energy plans and statistics.",
    cadence_pt: "Contínua; planos e estatísticas energéticas.",
    acronym: "MINEM-PE",
    full: "Ministerio de Energía y Minas (Perú)",
    agency: "MINEM · Perú",
    jurisdiction: "Perú",
    url_root: "https://www.gob.pe/minem",
    cadence: "Continua; planes y estadísticas energéticas.",
    methodology:
      "El MINEM peruano dirige la política energética y minera, incluida la electrificación rural (FONIE/DGER). Futuros lo cita para líneas base de acceso eléctrico rural en pilotos de mini-redes andinas.",
    tier: "primary",
  },
  MINJUS_AR: {
    key: "MINJUS_AR",
    methodology_en: "Argentina's Ministry of Justice publishes data on access to justice, public defense and judicial statistics. Futuros cites it for legal-aid pilots.",
    methodology_pt: "O Ministério da Justiça argentino publica dados de acesso à justiça, defensoria pública e estatística judicial. A Futuros o cita para pilotos de assistência jurídica.",
    cadence_en: "Continuous; justice and access data.",
    cadence_pt: "Contínua; dados de justiça e acesso.",
    acronym: "MINJUS-AR",
    full: "Ministerio de Justicia y Derechos Humanos (Argentina)",
    agency: "MINJUS · Argentina",
    jurisdiction: "Argentina",
    url_root: "https://www.argentina.gob.ar/justicia",
    cadence: "Continua; datos de justicia y acceso.",
    methodology:
      "El Ministerio de Justicia argentino publica datos de acceso a la justicia, defensa pública y estadística judicial. Futuros lo cita para pilotos de asistencia legal.",
    tier: "primary",
  },
  OEFA: {
    key: "OEFA",
    methodology_en: "OEFA oversees environmental compliance in Peru (mining, hydrocarbons) and publishes monitoring reports. Futuros cites it for open mining-environmental data pilots.",
    methodology_pt: "A OEFA fiscaliza o cumprimento ambiental no Peru (mineração, hidrocarbonetos) e publica relatórios de monitoramento. A Futuros a cita para pilotos de dados abertos mínero-ambientais.",
    cadence_en: "Continuous; oversight and environmental data.",
    cadence_pt: "Contínua; fiscalização e dados ambientais.",
    acronym: "OEFA",
    full: "Organismo de Evaluación y Fiscalización Ambiental (Perú)",
    agency: "OEFA · Perú",
    jurisdiction: "Perú",
    url_root: "https://www.gob.pe/oefa",
    cadence: "Continua; fiscalización y datos ambientales.",
    methodology:
      "OEFA fiscaliza el cumplimiento ambiental en Perú (minería, hidrocarburos) y publica reportes de monitoreo. Futuros lo cita para pilotos de datos abiertos minero-ambientales.",
    tier: "primary",
  },
  SEP_MX: {
    key: "SEP_MX",
    methodology_en: "The SEP administers the Mexican education system and publishes statistics on enrollment, coverage and programs (including tablet rollouts). Futuros cites it for education baselines in AI-tutoring pilots.",
    methodology_pt: "A SEP administra o sistema educacional mexicano e publica estatística de matrícula, cobertura e programas (incluindo distribuições de tablets). A Futuros a cita para linhas de base educacionais em pilotos de tutoria com IA.",
    cadence_en: "Continuous; annual education statistics.",
    cadence_pt: "Contínua; estatística educacional anual.",
    acronym: "SEP",
    full: "Secretaría de Educación Pública (México)",
    agency: "SEP · México",
    jurisdiction: "México",
    url_root: "https://www.gob.mx/sep",
    cadence: "Continua; estadística educativa anual.",
    methodology:
      "La SEP administra el sistema educativo mexicano y publica estadística de matrícula, cobertura y programas (incluidos despliegues de tabletas). Futuros la cita para líneas base educativas en pilotos de tutoría IA.",
    tier: "primary",
  },
  INEP_BR: {
    key: "INEP_BR",
    methodology_en: "INEP runs Brazil's Censo Escolar da Educação Básica and publishes annual enrolment, schools and quality indicators. Futuros cites the official Censo Escolar decks for national education baselines.",
    methodology_pt: "O INEP realiza o Censo Escolar da Educação Básica e publica matrícula, escolas e indicadores de qualidade. A Futuros cita os decks oficiais do Censo Escolar para linhas de base educacionais nacionais.",
    cadence_en: "Annual (Censo Escolar).",
    cadence_pt: "Anual (Censo Escolar).",
    acronym: "INEP",
    full: "Instituto Nacional de Estudos e Pesquisas Educacionais Anísio Teixeira",
    agency: "INEP · Brasil",
    jurisdiction: "Brasil",
    url_root: "https://www.gov.br/inep",
    cadence: "Anual (Censo Escolar).",
    methodology:
      "El INEP realiza el Censo Escolar da Educação Básica y publica matrícula, escuelas e indicadores de calidad. Futuros cita los decks oficiales del Censo Escolar para líneas base educativas nacionales.",
    tier: "primary",
  },
  MEC_UY: {
    key: "MEC_UY",
    methodology_en: "Uruguay's Ministerio de Educación y Cultura publishes the Anuario Estadístico de Educación (xlsx) with system-wide enrolment by level since 2002. Futuros cites the anuario for education baselines.",
    methodology_pt: "O Ministério da Educação e Cultura do Uruguai publica o Anuario Estadístico de Educación (xlsx) com matrícula do sistema por nível desde 2002. A Futuros cita o anuário para linhas de base educacionais.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "MEC",
    full: "Ministerio de Educación y Cultura (Uruguay)",
    agency: "MEC · Uruguay",
    jurisdiction: "Uruguay",
    url_root: "https://www.gub.uy/ministerio-educacion-cultura",
    cadence: "Anual.",
    methodology:
      "El Ministerio de Educación y Cultura de Uruguay publica el Anuario Estadístico de Educación (xlsx) con matrícula del sistema por nivel desde 2002. Futuros lo cita para líneas base educativas.",
    tier: "primary",
  },
  MEC_AR: {
    key: "MEC_AR",
    methodology_en: "Argentina's Ministerio de Educación (DIEE) publishes the Anuario Estadístico Educativo with national pupil counts by level from the Relevamiento Anual. Futuros cites the RESUMEN tables for education baselines.",
    methodology_pt: "O Ministério da Educação da Argentina (DIEE) publica o Anuario Estadístico Educativo com alunos por nível a partir do Relevamiento Anual. A Futuros cita as tabelas RESUMEN para linhas de base educacionais.",
    cadence_en: "Annual (Relevamiento Anual).",
    cadence_pt: "Anual (Relevamiento Anual).",
    acronym: "MEC",
    full: "Ministerio de Educación · DIEE (Argentina)",
    agency: "MEC / DIEE · Argentina",
    jurisdiction: "Argentina",
    url_root: "https://www.argentina.gob.ar/educacion",
    cadence: "Anual (Relevamiento Anual).",
    methodology:
      "El Ministerio de Educación de Argentina (DIEE) publica el Anuario Estadístico Educativo con alumnos por nivel a partir del Relevamiento Anual. Futuros cita las tablas RESUMEN para líneas base educativas.",
    tier: "primary",
  },
  SFC: {
    key: "SFC",
    methodology_en: "The SFC supervises the Colombian financial system and operates the regulatory sandbox (laArenera) for fintech. Futuros cites it as a supervisory framework for informal-credit and DeFi pilots.",
    methodology_pt: "A SFC supervisiona o sistema financeiro colombiano e opera o sandbox regulatório (laArenera) para fintech. A Futuros a cita como marco de supervisão para pilotos de crédito informal e DeFi.",
    cadence_en: "Continuous; supervision and sandbox.",
    cadence_pt: "Contínua; supervisão e sandbox.",
    acronym: "SFC",
    full: "Superintendencia Financiera de Colombia",
    agency: "SFC · Colombia",
    jurisdiction: "Colombia",
    url_root: "https://www.superfinanciera.gov.co",
    cadence: "Continua; supervisión y sandbox.",
    methodology:
      "La SFC supervisa el sistema financiero colombiano y opera el sandbox regulatorio (laArenera) para fintech. Futuros la cita como marco de supervisión para pilotos de crédito informal y DeFi.",
    tier: "primary",
  },
  TCU: {
    key: "TCU",
    methodology_en: "The TCU audits Brazilian federal spending, including the SUS and public procurement, and publishes acórdãos and oversight data. Futuros cites it for spending audits and transparency pilots.",
    methodology_pt: "O TCU audita o gasto federal brasileiro, incluindo o SUS e as compras públicas, e publica acórdãos e dados de controle. A Futuros o cita para auditoria do gasto e pilotos de transparência.",
    cadence_en: "Continuous; audits and rulings.",
    cadence_pt: "Contínua; auditorias e acórdãos.",
    acronym: "TCU",
    full: "Tribunal de Contas da União",
    agency: "TCU · Brasil",
    jurisdiction: "Brasil",
    url_root: "https://www.gov.br/tcu",
    cadence: "Continua; auditorías y acuerdos.",
    methodology:
      "El TCU audita el gasto federal brasileño, incluido el SUS y compras públicas, y publica acórdãos y datos de control. Futuros lo cita para auditoría del gasto y pilotos de transparencia.",
    tier: "primary",
  },
  URCDP: {
    key: "URCDP",
    methodology_en: "The URCDP is Uruguay's personal-data protection authority; it issues resolutions and guidelines (RPDP) that serve as a regional benchmark. Futuros cites it for data safeguards in identity pilots.",
    methodology_pt: "A URCDP é a autoridade uruguaia de proteção de dados pessoais; emite resoluções e diretrizes (RPDP) que são referência regional. A Futuros a cita para salvaguardas de dados em pilotos de identidade.",
    cadence_en: "Continuous; resolutions and guidelines.",
    cadence_pt: "Contínua; resoluções e diretrizes.",
    acronym: "URCDP",
    full: "Unidad Reguladora y de Control de Datos Personales (Uruguay)",
    agency: "URCDP · AGESIC, Uruguay",
    jurisdiction: "Uruguay",
    url_root: "https://www.gub.uy/unidad-reguladora-control-datos-personales",
    cadence: "Continua; resoluciones y guías.",
    methodology:
      "La URCDP es la autoridad uruguaya de protección de datos personales; emite resoluciones y guías (RPDP) que son referencia regional. Futuros la cita para salvaguardas de datos en pilotos de identidad.",
    tier: "primary",
  },
  EMDAT: {
    key: "EMDAT",
    methodology_en: "EM-DAT (CRED/UCLouvain) catalogs global disasters using homogeneous inclusion criteria (deaths, affected, damages). It is the standard benchmark for disaster losses. Futuros cites it for risk and early-warning baselines.",
    methodology_pt: "O EM-DAT (CRED/UCLouvain) cataloga desastres globais com critérios de inclusão homogêneos (mortes, afetados, danos). É a referência padrão de perdas por desastre. A Futuros o cita para linhas de base de risco e alerta precoce.",
    cadence_en: "Continuous; cataloged disaster events.",
    cadence_pt: "Contínua; eventos de desastre catalogados.",
    acronym: "EM-DAT",
    full: "EM-DAT · The International Disaster Database",
    agency: "CRED · Université catholique de Louvain",
    jurisdiction: "Global",
    url_root: "https://www.emdat.be",
    cadence: "Continua; eventos de desastre catalogados.",
    methodology:
      "EM-DAT (CRED/UCLouvain) cataloga desastres globales con criterios de inclusión homogéneos (muertes, afectados, daños). Es la referencia estándar de pérdidas por desastre. Futuros la cita para líneas base de riesgo y alerta temprana.",
    tier: "primary",
  },
  CARBONTRACKER: {
    key: "CARBONTRACKER",
    methodology_en: "Carbon Tracker analyzes the financial risk of the energy transition (stranded assets, viability of fossil fuels). Futuros cites it as a climate-financial risk benchmark (think tank, not a state source).",
    methodology_pt: "A Carbon Tracker analisa o risco financeiro da transição energética (ativos encalhados, viabilidade dos combustíveis fósseis). A Futuros a cita como referência de risco climático-financeiro (think tank, não fonte estatal).",
    cadence_en: "Variable; reports by topic.",
    cadence_pt: "Variável; relatórios por tema.",
    acronym: "Carbon Tracker",
    full: "Carbon Tracker Initiative",
    agency: "Carbon Tracker · think tank financiero-climático",
    jurisdiction: "Global",
    url_root: "https://carbontracker.org",
    cadence: "Variable; informes por tema.",
    methodology:
      "Carbon Tracker analiza el riesgo financiero de la transición energética (activos varados, viabilidad de combustibles fósiles). Futuros lo cita como referencia de riesgo climático-financiero (think tank, no fuente estatal).",
    tier: "secondary",
  },
  CLIMATEBONDS: {
    key: "CLIMATEBONDS",
    methodology_en: "Climate Bonds Initiative defines the taxonomy and certification of green bonds and publishes the state of the climate debt market, including LATAM. Futuros cites it for structuring green financing.",
    methodology_pt: "A Climate Bonds Initiative define a taxonomia e a certificação de títulos verdes e publica o estado do mercado de dívida climática, incluindo a LATAM. O Futuros a cita para a estruturação de financiamento verde.",
    cadence_en: "Continuous; taxonomy and market data.",
    cadence_pt: "Contínua; taxonomia e dados de mercado.",
    acronym: "Climate Bonds",
    full: "Climate Bonds Initiative",
    agency: "Climate Bonds Initiative",
    jurisdiction: "Global",
    url_root: "https://www.climatebonds.net",
    cadence: "Continua; taxonomía y datos de mercado.",
    methodology:
      "Climate Bonds Initiative define la taxonomía y certificación de bonos verdes y publica el estado del mercado de deuda climática, incluida LATAM. Futuros la cita para estructuración de financiamiento verde.",
    tier: "secondary",
  },
  IWA: {
    key: "IWA",
    methodology_en: "The IWA is the global professional water network; it publishes technical standards and water-management benchmarks (non-revenue water, efficiency). Futuros cites it as a technical reference for water digital-twin pilots.",
    methodology_pt: "A IWA é a rede profissional global da água; publica normas técnicas e benchmarks de gestão hídrica (água não faturada, eficiência). O Futuros a cita como referência técnica para pilotos de gêmeo digital da água.",
    cadence_en: "Continuous; standards and technical publications.",
    cadence_pt: "Contínua; normas e publicações técnicas.",
    acronym: "IWA",
    full: "International Water Association",
    agency: "IWA",
    jurisdiction: "Global",
    url_root: "https://iwa-network.org",
    cadence: "Continua; estándares y publicaciones técnicas.",
    methodology:
      "La IWA es la red profesional global del agua; publica estándares técnicos y benchmarks de gestión hídrica (agua no facturada, eficiencia). Futuros la cita como referencia técnica para pilotos de gemelo digital del agua.",
    tier: "secondary",
  },
  IZA: {
    key: "IZA",
    methodology_en: "IZA publishes peer-reviewed research in labor economics (active employment policies, matching, impact evaluations). Futuros cites IZA discussion papers as an evidence base for youth-employment pilots.",
    methodology_pt: "O IZA publica pesquisa revisada por pares em economia do trabalho (políticas ativas de emprego, matching, avaliações de impacto). O Futuros cita os discussion papers do IZA como base de evidências para pilotos de emprego juvenil.",
    cadence_en: "Continuous; discussion papers.",
    cadence_pt: "Contínua; discussion papers.",
    acronym: "IZA",
    full: "IZA Institute of Labor Economics",
    agency: "IZA · Bonn",
    jurisdiction: "Global",
    url_root: "https://www.iza.org",
    cadence: "Continua; discussion papers.",
    methodology:
      "IZA publica investigación revisada por pares en economía laboral (políticas activas de empleo, matching, evaluaciones de impacto). Futuros cita discussion papers del IZA como base de evidencia para pilotos de empleo juvenil.",
    tier: "secondary",
  },
  DEFENSORIA_PE: {
    key: "DEFENSORIA_PE",
    methodology_en: "Peru's Defensoría del Pueblo (Ombudsman's Office) oversees the fulfillment of rights and access to public services, with reports on justice, social conflicts and services. Futuros cites it for access to justice and citizen services.",
    methodology_pt: "A Defensoría del Pueblo do Peru (Defensoria do Povo) fiscaliza o cumprimento de direitos e o acesso a serviços públicos, com relatórios sobre justiça, conflitos sociais e serviços. O Futuros a cita para acesso à justiça e serviços ao cidadão.",
    cadence_en: "Continuous; ombudsman reports.",
    cadence_pt: "Contínua; relatórios defensoriais.",
    acronym: "Defensoría-PE",
    full: "Defensoría del Pueblo (Perú)",
    agency: "Defensoría del Pueblo · Perú",
    jurisdiction: "Perú",
    url_root: "https://www.defensoria.gob.pe",
    cadence: "Continua; informes defensoriales.",
    methodology:
      "La Defensoría del Pueblo peruana supervisa el cumplimiento de derechos y el acceso a servicios públicos, con informes sobre justicia, conflictos sociales y servicios. Futuros la cita para acceso a la justicia y servicios al ciudadano.",
    tier: "primary",
  },
  LANCET: {
    key: "LANCET",
    methodology_en: "The Lancet and its sister journals publish high-impact peer-reviewed clinical and public-health research. Futuros cites specific articles as evidence for health pilots (sepsis, surveillance, screening).",
    methodology_pt: "The Lancet e suas revistas irmãs publicam pesquisa clínica e de saúde pública revisada por pares de alto impacto. O Futuros cita artigos específicos como evidência para pilotos de saúde (sepse, vigilância, triagem).",
    cadence_en: "Continuous (per-article publication).",
    cadence_pt: "Contínua (publicação por artigo).",
    acronym: "Lancet",
    full: "The Lancet (incl. Regional Health – Americas)",
    agency: "Elsevier · revista médica revisada por pares",
    jurisdiction: "Global",
    url_root: "https://www.thelancet.com",
    cadence: "Continua (publicación por artículo).",
    methodology:
      "The Lancet y sus revistas hermanas publican investigación clínica y de salud pública revisada por pares de alto impacto. Futuros cita artículos específicos como evidencia para pilotos de salud (sepsis, vigilancia, tamizaje).",
    tier: "primary",
  },
  NEJM: {
    key: "NEJM",
    methodology_en: "The NEJM publishes peer-reviewed clinical research of the highest rigor, including the validation of diagnostic AI. Futuros cites NEJM articles as clinical evidence for tele-diagnosis pilots.",
    methodology_pt: "O NEJM publica pesquisa clínica revisada por pares do mais alto rigor, incluindo a validação de IA diagnóstica. O Futuros cita artigos do NEJM como evidência clínica para pilotos de telediagnóstico.",
    cadence_en: "Continuous (per-article publication).",
    cadence_pt: "Contínua (publicação por artigo).",
    acronym: "NEJM",
    full: "The New England Journal of Medicine",
    agency: "Massachusetts Medical Society",
    jurisdiction: "Global",
    url_root: "https://www.nejm.org",
    cadence: "Continua (publicación por artículo).",
    methodology:
      "El NEJM publica investigación clínica revisada por pares de máximo rigor, incluida la validación de IA diagnóstica. Futuros cita artículos del NEJM como evidencia clínica para pilotos de tele-diagnóstico.",
    tier: "primary",
  },
  GDL: {
    key: "GDL",
    methodology_en: "Global Data Lab publishes the Subnational Human Development Index (SHDI), the only open source of human-development indicators at the ADM1 level (state/department/province) for all of Latin America, using UNDP's methodology: health, education and income subindices by region. Futuros uses it to replace synthetic subnational values with real data where the GDL region name matches the platform's state exactly; regions without an exact match retain their previous state (a match is never invented). Release v10.2 (published 13 May 2026, data 1990–2023), read from GDL's open per-indicator table views (globaldatalab.org/shdi/table/<indicator>/<ISO3>/), which every citation deep-links to; GDL's bulk CSV download requires an account, the table views do not.",
    methodology_pt: "O Global Data Lab publica o Índice de Desenvolvimento Humano Subnacional (IDH-S), a única fonte aberta de indicadores de desenvolvimento humano em nível ADM1 (estado/departamento/província) para toda a América Latina, com a metodologia do PNUD: subíndices de saúde, educação e renda por região. O Futuros o utiliza para substituir os valores subnacionais sintéticos por dados reais onde o nome de região do GDL coincide exatamente com o estado da plataforma; as regiões sem coincidência exata conservam seu estado anterior (nunca se inventa uma coincidência). Versão v10.2 (publicada em 13 de maio de 2026, dados de 1990–2023), lida das tabelas abertas por indicador do GDL (globaldatalab.org/shdi/table/<indicador>/<ISO3>/), para as quais cada citação faz link direto; o download do arquivo completo do GDL exige conta, as tabelas não.",
    cadence_en: "Annual (v10.2, 1990–2023).",
    cadence_pt: "Anual (v10.2, 1990–2023).",
    acronym: "GDL",
    full: "Global Data Lab · Subnational HDI",
    agency: "Global Data Lab (Radboud University) / metodología PNUD",
    jurisdiction: "Subnacional global (ADM1)",
    url_root: "https://globaldatalab.org/shdi/",
    // gdl-<indicador>-<iso3>[-<región>][-<año>] → la tabla abierta de ese
    // indicador y país; «latam» ⇒ la tabla de todos los países.
    url_template: (id) => {
      const parts = id.replace(/^gdl-/, "").split("-");
      const raw = parts.shift() ?? "shdi";
      // GNI per capita is published as its log (`lgnic`); `gnic` is our own
      // exponentiated label and has no table of its own.
      const ind = raw === "gnic" ? "lgnic" : raw;
      const geo = parts.shift() ?? "";
      if (!geo || geo === "latam") return `https://globaldatalab.org/shdi/table/${ind}/`;
      return `https://globaldatalab.org/shdi/table/${ind}/${geo.toUpperCase()}/`;
    },
    cadence: "Anual (v10.2, 1990–2023).",
    methodology:
      "Global Data Lab publica el Índice de Desarrollo Humano Subnacional (IDH-S), la única fuente abierta de indicadores de desarrollo humano a nivel ADM1 (estado/departamento/provincia) para toda América Latina, con la metodología del PNUD: subíndices de salud, educación e ingreso por región. Futuros lo usa para reemplazar los valores subnacionales sintéticos por datos reales donde el nombre de región de GDL coincide exactamente con el estado de la plataforma; las regiones sin coincidencia exacta conservan su estado previo (nunca se inventa una coincidencia). Versión v10.2 (publicada el 13 de mayo de 2026, datos 1990–2023), leída de las tablas abiertas por indicador de GDL (globaldatalab.org/shdi/table/<indicador>/<ISO3>/), a las que enlaza cada cita; la descarga del archivo completo de GDL exige cuenta, las tablas no.",
    tier: "primary",
    license: "cc-by",
  },
  CCKP: {
    key: "CCKP",
    methodology_en: "The World Bank's Climate Change Knowledge Portal publishes historical climatology and projections (temperature, precipitation, anomalies) by country and subregion, derived from CMIP6 ensembles and observational reanalyses, alongside risk and exposure indicators aligned with the IPCC frameworks. Its REST API (cckpapi.worldbank.org) is open and reachable. Futuros registers it as a climate-risk and thermal-anomaly layer to enrich the IAC; it is not yet incorporated into the score, in order to keep every figure traceable to a verified record.",
    methodology_pt: "O Climate Change Knowledge Portal do Banco Mundial publica climatologia histórica e projeções (temperatura, precipitação, anomalias) por país e sub-região, derivadas de ensembles CMIP6 e reanálises observacionais, junto a indicadores de risco e exposição alinhados aos marcos do IPCC. Sua API REST (cckpapi.worldbank.org) é aberta e acessível. O Futuros a registra como camada de risco climático e anomalia térmica para enriquecer o IAC; ainda não é incorporada à pontuação, para manter cada cifra rastreável a um registro verificado.",
    cadence_en: "Periodic (CMIP6 ensembles; ERA5 / CRU observations).",
    cadence_pt: "Periódica (ensembles CMIP6; observações ERA5 / CRU).",
    acronym: "CCKP",
    full: "World Bank Climate Change Knowledge Portal",
    agency: "Grupo Banco Mundial",
    jurisdiction: "Global (nacional y subnacional)",
    url_root: "https://climateknowledgeportal.worldbank.org",
    // Per-country profile keyed by ISO3; the API base serves machine records.
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      return iso3
        ? `https://climateknowledgeportal.worldbank.org/country/${iso3.toLowerCase()}`
        : "https://climateknowledgeportal.worldbank.org";
    },
    cadence: "Periódica (ensambles CMIP6; observaciones ERA5 / CRU).",
    methodology:
      "El Climate Change Knowledge Portal del Banco Mundial publica climatología histórica y proyecciones (temperatura, precipitación, anomalías) por país y subregión, derivadas de ensambles CMIP6 y reanálisis observacionales, junto a indicadores de riesgo y exposición alineados con los marcos del IPCC. Su API REST (cckpapi.worldbank.org) es abierta y reachable. Futuros la registra como capa de riesgo climático y anomalía térmica para enriquecer el IAC; aún no se incorpora al puntaje para mantener cada cifra trazable a un registro verificado.",
    tier: "primary",
    license: "cc-by",
  },
  OPENAQ: {
    key: "OPENAQ",
    methodology_en: "OpenAQ aggregates air-quality measurements (PM2.5, PM10, NO₂, O₃) from official networks and reference sensors into an open, standardized API by station and country. Futuros ingests the annual mean PM2.5 concentration: for each country it enumerates the reference monitors (monitor=true), takes each sensor's precomputed annual mean (filtering out years with <50% coverage) and averages the sensors to obtain the country-year value. Reference monitors with series of two or more years exist only in the region's largest economies (Mexico, Brazil, Chile, Colombia, Peru, Argentina and Ecuador; since ~2016), so the indicator covers that subset and not the 25 countries (a real limitation of the monitoring network, not an omitted datum). The v3 API requires an access key; without it the adapter remains inactive and figures are never fabricated. Data under the CC BY 4.0 license.",
    methodology_pt: "A OpenAQ agrega medições de qualidade do ar (PM2.5, PM10, NO₂, O₃) de redes oficiais e sensores de referência em uma API aberta e padronizada por estação e país. O Futuros ingere a concentração média anual de PM2.5: para cada país enumera os monitores de referência (monitor=true), toma a média anual pré-calculada de cada sensor (filtrando anos com cobertura <50%) e faz a média dos sensores para obter o valor país-ano. Os monitores de referência com séries de dois ou mais anos só existem nas maiores economias da região (México, Brasil, Chile, Colômbia, Peru, Argentina e Equador; desde ~2016), de modo que o indicador cobre esse subconjunto e não os 25 países (uma limitação real da rede de monitoramento, não um dado omitido). A API v3 requer chave de acesso; sem ela o adaptador permanece inativo e nunca se fabricam cifras. Dados sob a licença CC BY 4.0.",
    cadence_en: "Continuous (series by station, aggregated).",
    cadence_pt: "Contínua (séries por estação, agregadas).",
    acronym: "OpenAQ",
    full: "OpenAQ · Calidad del aire abierta",
    agency: "OpenAQ (organización sin fines de lucro)",
    jurisdiction: "Global (estaciones de monitoreo)",
    url_root: "https://openaq.org",
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      const iso2 = iso3 ? ISO3_TO_ISO2_WB[iso3] : undefined;
      return iso2 ? `https://explore.openaq.org/?countries=${iso2}` : "https://openaq.org";
    },
    cadence: "Continua (series por estación, agregadas).",
    methodology:
      "OpenAQ agrega mediciones de calidad del aire (PM2.5, PM10, NO₂, O₃) de redes oficiales y sensores de referencia en una API abierta y estandarizada por estación y país. Futuros ingiere la concentración media anual de PM2.5: para cada país enumera los monitores de referencia (monitor=true), toma la media anual precalculada de cada sensor (filtrando años con cobertura <50%) y promedia los sensores para obtener el valor país-año. Los monitores de referencia con series de dos o más años solo existen en las mayores economías de la región (México, Brasil, Chile, Colombia, Perú, Argentina y Ecuador; desde ~2016), por lo que el indicador cubre ese subconjunto y no los 25 países (una limitación real de la red de monitoreo, no un dato omitido). La API v3 requiere clave de acceso; sin ella el adaptador queda inactivo y nunca se fabrican cifras. Datos bajo licencia CC BY 4.0.",
    tier: "secondary",
    license: "cc-by",
  },
  NDGAIN: {
    key: "NDGAIN",
    methodology_en: "The ND-GAIN Country Index summarizes each country's vulnerability to climate change and its readiness to adapt, combining 45 indicators of exposure, sensitivity and adaptive capacity across six sectors (food, water, health, ecosystem services, human habitat, infrastructure). It is a direct complement to the IPCC climate-risk models cited by «México por el Clima». Open data (CC BY); Futuros registers it as a vulnerability/adaptation layer, not yet incorporated into the IAC score.",
    methodology_pt: "O ND-GAIN Country Index resume a vulnerabilidade de cada país às mudanças climáticas e sua disposição para se adaptar, combinando 45 indicadores de exposição, sensibilidade e capacidade de adaptação em seis setores (alimentos, água, saúde, serviços ecossistêmicos, habitat humano, infraestrutura). É complemento direto dos modelos de risco climático do IPCC citados por «México por el Clima». Dados abertos (CC BY); o Futuros o registra como camada de vulnerabilidade/adaptação, ainda não incorporada à pontuação do IAC.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "ND-GAIN",
    full: "Notre Dame Global Adaptation Initiative · Country Index",
    agency: "University of Notre Dame",
    jurisdiction: "Global (nacional)",
    url_root: "https://gain.nd.edu",
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      // gain.nd.edu itself has no per-country URL, only the rankings landing
      // — but that same rankings page links out to the actual interactive
      // tool at gain-new.crc.nd.edu, which DOES publish one page per country
      // (verified 200 for all 25 LAC geos, 2026-08-24). Same "lowercase,
      // hyphen-joined English name" slug convention as RSF_COUNTRY_SLUGS,
      // cross-checked slug by slug.
      const slug = iso3 ? RSF_COUNTRY_SLUGS[iso3] : undefined;
      return slug
        ? `https://gain-new.crc.nd.edu/country/${slug}`
        : "https://gain.nd.edu/our-work/country-index/rankings/";
    },
    cadence: "Anual.",
    methodology:
      "El ND-GAIN Country Index resume la vulnerabilidad de cada país al cambio climático y su disposición para adaptarse, combinando 45 indicadores de exposición, sensibilidad y capacidad de adaptación en seis sectores (alimentos, agua, salud, servicios ecosistémicos, hábitat humano, infraestructura). Es complemento directo de los modelos de riesgo climático IPCC citados por «México por el Clima». Datos abiertos (CC BY); Futuros lo registra como capa de vulnerabilidad/adaptación, aún no incorporada al puntaje del IAC.",
    tier: "secondary",
    license: "cc-by",
  },
  UNKNOWN: {
    key: "UNKNOWN",
    methodology_en: "This citation does not resolve to a registered source. A citation without a source is a failure of the truth barrier: it must be corrected before publishing. Report the inconsistency from the drawer.",
    methodology_pt: "Esta citação não resolve para uma fonte registrada. Uma citação sem fonte é uma falha da barreira da verdade: deve ser corrigida antes de publicar. Reporte a inconsistência a partir da gaveta.",
    cadence_en: "—",
    cadence_pt: "—",
    acronym: "?",
    full: "Source unresolved",
    agency: "—",
    jurisdiction: "—",
    url_root: "/metodologia",
    cadence: "—",
    methodology:
      "Esta cita no resuelve a una fuente registrada. Una cita sin fuente es un fallo de la barrera de verdad: debe corregirse antes de publicar. Reporta la inconsistencia desde el cajón.",
    tier: "secondary",
  },

  GLOTTOLOG: {
    key: "GLOTTOLOG",
    acronym: "Glottolog",
    full: "Glottolog · catálogo de lenguas del mundo y estatus de peligro agregado (AES)",
    agency: "Max Planck Institute for Evolutionary Anthropology (Leipzig)",
    jurisdiction: "Global (los 25 países Futuros tienen lenguas asignadas)",
    url_root: "https://glottolog.org/",
    cadence: "Por edición (1 a 2 publicaciones al año; v5.3 = marzo 2026; sin serie anual).",
    cadence_en: "By release (1 to 2 per year; v5.3 = March 2026; no annual series).",
    cadence_pt: "Por edição (1 a 2 por ano; v5.3 = março 2026; sem série anual).",
    methodology:
      "Glottolog cataloga las lenguas del mundo y les asigna países (ISO 3166) y un estatus de peligro agregado (AES). Futuros lee la edición CLDF v5.3 (CC BY 4.0), cuenta por país solo languoids de nivel lengua, excluye bookkeeping (book1242) y clasifica vivas/en peligro/extintas. Nada se imputa.",
    methodology_en:
      "Glottolog catalogues the world's languages with AES endangerment. Futuros reads CLDF v5.3 (CC BY 4.0), counts language-level languoids per country, drops bookkeeping entries, and classifies living/endangered/extinct. Nothing is imputed.",
    methodology_pt:
      "O Glottolog cataloga as línguas do mundo com status AES. A Futuros lê a edição CLDF v5.3 (CC BY 4.0), conta languoids de nível língua por país, exclui entradas contábeis e classifica vivas/em perigo/extintas. Nada é imputado.",
    tier: "primary",
    license: "cc-by",
  },
  UNCOMTRADE: {
    key: "UNCOMTRADE",
    acronym: "UN Comtrade",
    full: "UN Comtrade Database (comercio de bienes, SA, anual)",
    agency: "División de Estadística de las Naciones Unidas (UNSD)",
    jurisdiction: "Global (declaraciones de cada país informante; 25 países Futuros consultados)",
    url_root: "https://comtradeplus.un.org/",
    cadence: "Anual; cada país informa con rezago de 6 a 18 meses.",
    cadence_en: "Annual; each reporter files with a 6 to 18 month lag.",
    cadence_pt: "Anual; cada país informa com defasagem de 6 a 18 meses.",
    methodology:
      "UN Comtrade reúne exportaciones de bienes en dólares corrientes por Sistema Armonizado. Futuros consulta la API preview sin clave y calcula participaciones extractiva, agroalimentos y maquinaria sobre el total propio. No se imputan años.",
    methodology_en:
      "UN Comtrade collects goods exports in current dollars by HS chapter. Futuros queries the keyless preview API and computes extractive, agri-food and machinery shares of each country's own total. No years are imputed.",
    methodology_pt:
      "O UN Comtrade reúne exportações de bens em dólares correntes pelo SH. A Futuros consulta a API preview sem chave e calcula participações extrativa, agroalimentos e maquinaria sobre o total próprio. Nenhum ano é imputado.",
    tier: "primary",
    license: "cite-only",
  },
  DPALERT: {
    key: "DPALERT",
    acronym: "DPA",
    full: "Digital Policy Alert",
    agency: "St. Gallen Endowment for Prosperity through Trade (SGEPT)",
    jurisdiction: "Global (16 de los 25 países Futuros sobre el umbral de cobertura)",
    url_root: "https://digitalpolicyalert.org/",
    cadence: "Diaria (eventos); Futuros agrega por año calendario completo.",
    cadence_en: "Daily (events); Futuros aggregates by complete calendar year.",
    cadence_pt: "Diária (eventos); a Futuros agrega por ano civil completo.",
    methodology:
      "Rastreador de acciones de política digital. Futuros cuenta eventos por país y año calendario completo desde 2021 en que DPA nombra al país como implementador. Solo países con al menos 10 eventos. Licencia CC BY-NC 4.0.",
    methodology_en:
      "Tracker of digital-policy actions. Futuros counts events per country and complete calendar year since 2021 where DPA names the country as implementer. Only countries with at least 10 events. Licence CC BY-NC 4.0.",
    methodology_pt:
      "Rastreador de ações de política digital. A Futuros conta eventos por país e ano civil completo desde 2021 em que a DPA nomeia o país como implementador. Só países com pelo menos 10 eventos. Licença CC BY-NC 4.0.",
    tier: "secondary",
    license: "non-commercial",
  },
  EIA_IES: {
    key: "EIA_IES",
    acronym: "EIA",
    full: "EIA · U.S. Energy Information Administration (International Energy Statistics: uso, intensidad y pérdidas)",
    agency: "U.S. Energy Information Administration",
    jurisdiction: "Global (24-25 países Futuros según serie)",
    url_root: "https://www.eia.gov/international/data/world",
    url_template: (id) => {
      const lc = id.toLowerCase();
      const facets: Record<string, { productId: number; activityId: number; unitId: string }> = {
        "eia-ies-epc": { productId: 47, activityId: 33, unitId: "MBTUPP" },
        "eia-ies-eint": { productId: 47, activityId: 34, unitId: "TBTUUSDPP" },
        "eia-ies-loss": { productId: 2, activityId: 9, unitId: "BKWH" },
      };
      for (const [prefix, f] of Object.entries(facets)) {
        if (!lc.startsWith(`${prefix}-`)) continue;
        const m = lc.slice(prefix.length + 1).match(/^([a-z]{3})(?:-|$)/);
        if (m) {
          return (
            `https://www.eia.gov/opendata/browser/international?frequency=annual&data=value&facets=` +
            `activityId%3A${f.activityId}%3BproductId%3A${f.productId}` +
            `%3BcountryRegionId%3A${m[1].toUpperCase()}%3BunitId%3A${f.unitId}`
          );
        }
      }
      return "https://www.eia.gov/international/data/world";
    },
    cadence: "Anual (archivo masivo INTL.zip, actualización continua).",
    cadence_en: "Annual (bulk INTL.zip file, continuous updates).",
    cadence_pt: "Anual (arquivo em massa INTL.zip, atualização contínua).",
    methodology:
      "La EIA armoniza estadísticas energéticas. Futuros toma del archivo INTL uso per cápita, intensidad por PIB PPP y pérdidas de red como % de electricidad disponible. Nada se imputa. Dominio público de EE.UU.",
    methodology_en:
      "The U.S. EIA harmonizes energy statistics. Futuros takes from the INTL bulk file per-capita use, PPP intensity and grid losses as % of available electricity. Nothing is imputed. U.S. public domain.",
    methodology_pt:
      "A EIA dos EUA harmoniza estatísticas energéticas. A Futuros usa do arquivo INTL uso per capita, intensidade PPP e perdas de rede como % da eletricidade disponível. Nada é imputado. Domínio público dos EUA.",
    tier: "primary",
    license: "open",
  },
  GEMAPS: {
    key: "GEMAPS",
    acronym: "GEM APS",
    full: "Global Entrepreneurship Monitor (GEM) · Adult Population Survey, indicadores nacionales clave",
    agency: "Global Entrepreneurship Research Association (GERA)",
    jurisdiction: "Países con encuesta APS reciente (10 de 25 Futuros con dato ≥2024)",
    url_root: "https://www.gemconsortium.org/data/key-aps",
    cadence: "Anual (por ola nacional del APS).",
    cadence_en: "Annual (by national APS wave).",
    cadence_pt: "Anual (por onda nacional do APS).",
    methodology:
      "GEM APS mide emprendimiento en la población adulta. Futuros publica ocho indicadores nacionales clave (TEA, negocios establecidos, oportunidades, capacidades, miedo al fracaso, intenciones, ratio mujer/hombre TEA, expectativa de alto empleo) sin microdatos. Países con dato anterior a 2024 se omiten.",
    methodology_en:
      "GEM APS measures adult-population entrepreneurship. Futuros publishes eight national key indicators without microdata. Countries whose newest point predates 2024 are dropped.",
    methodology_pt:
      "O GEM APS mede empreendedorismo na população adulta. A Futuros publica oito indicadores nacionais-chave sem microdados. Países cujo dado mais recente é anterior a 2024 são omitidos.",
    tier: "primary",
    license: "cite-only",
  },
  HRMI: {
    key: "HRMI",
    acronym: "HRMI",
    full: "Human Rights Measurement Initiative · Rights Tracker (economic and social rights)",
    agency: "Human Rights Measurement Initiative (HRMI)",
    jurisdiction: "Global (23 de los 25 países Futuros con puntaje ESR; sin Cuba ni Venezuela)",
    url_root: "https://rightstracker.org/",
    url_template: (id) => {
      const m = id.toLowerCase().match(/hrmi-esr-[a-z]+-([a-z]{3})(?:-|$)/);
      if (m) return `https://rightstracker.org/en/country/${m[1].toUpperCase()}`;
      return "https://rightstracker.org/";
    },
    cadence: "Anual por edición; la réplica abierta es la edición 2022 (datos hasta 2019).",
    cadence_en: "Annual by release; the open mirror is the 2022 release (data through 2019).",
    cadence_pt: "Anual por edição; a réplica aberta é a edição 2022 (dados até 2019).",
    methodology:
      "HRMI mide derechos económicos y sociales con SERF (0-100 frente al deber inmediato). Futuros toma el CSV abierto esr-scores_2022_final.csv (estándar Core, grupo All). Cuba y Venezuela no tienen filas. Licencia CC BY-NC 4.0.",
    methodology_en:
      "HRMI measures economic and social rights with SERF (0-100 vs immediate duty). Futuros takes the open esr-scores_2022_final.csv (Core, All). Cuba and Venezuela have no rows. License CC BY-NC 4.0.",
    methodology_pt:
      "A HRMI mede direitos econômicos e sociais com SERF (0-100 frente ao dever imediato). A Futuros usa o CSV aberto esr-scores_2022_final.csv (Core, All). Cuba e Venezuela não têm linhas. Licença CC BY-NC 4.0.",
    tier: "primary",
    license: "non-commercial",
  },
  ITU_DH_V3: {
    key: "ITU_DH_V3",
    acronym: "UIT",
    full: "Unión Internacional de Telecomunicaciones · World Telecommunication/ICT Indicators Database (DataHub v3)",
    agency: "Unión Internacional de Telecomunicaciones (UIT/ITU)",
    jurisdiction: "Global (18-25 países Futuros según serie)",
    url_root: "https://datahub.itu.int",
    url_template: (id) => {
      const lc = id.toLowerCase();
      const codes: Record<string, number> = {
        "itu3-mobown": 28027,
        "itu3-imtspec": 33436,
        "itu3-mbb100": 11632,
      };
      for (const [prefix, code] of Object.entries(codes)) {
        if (!lc.startsWith(`${prefix}-`)) continue;
        const m = lc.slice(prefix.length + 1).match(/^([a-z]{3})(?:-|$)/);
        if (m) {
          return `https://api.datahub.itu.int/v3/data/bycode/${code}/byiso/${m[1].toUpperCase()}`;
        }
        return `https://api.datahub.itu.int/v3/data/bycode/${code}`;
      }
      return "https://datahub.itu.int";
    },
    cadence: "Anual (cuestionario a reguladores y operadores).",
    cadence_en: "Annual (questionnaire to regulators and operators).",
    cadence_pt: "Anual (questionário a reguladores e operadoras).",
    methodology:
      "Estadísticas oficiales de TIC de la UIT vía api.datahub.itu.int/v3: posesión de móvil, espectro IMT y banda ancha móvil por 100 hab. Sin imputación. CC BY-NC-SA 3.0 IGO.",
    methodology_en:
      "Official ITU ICT statistics via api.datahub.itu.int/v3: mobile ownership, IMT spectrum and mobile broadband per 100. No imputation. CC BY-NC-SA 3.0 IGO.",
    methodology_pt:
      "Estatísticas oficiais de TIC da UIT via api.datahub.itu.int/v3: posse de celular, espectro IMT e banda larga móvel por 100. Sem imputação. CC BY-NC-SA 3.0 IGO.",
    tier: "primary",
    license: "non-commercial",
  },
  IUCNRLI: {
    key: "IUCNRLI",
    acronym: "UICN-RLI",
    full: "IUCN Red List Index (SDG 15.5.1) via UN SDG Global Database",
    agency: "UICN y BirdLife International · División de Estadística de la ONU",
    jurisdiction: "Global (25 de 25 países Futuros)",
    url_root: "https://unstats.un.org/sdgs/metadata/?Text=&Goal=15&Target=15.5",
    url_template: (id) => {
      const m = id.toLowerCase().match(/iucn-rli-([a-z]{3})(?:-|$)/);
      const m49: Record<string, string> = {
        arg: "32", bol: "68", bra: "76", chl: "152", col: "170", cri: "188",
        cub: "192", dom: "214", ecu: "218", slv: "222", gtm: "320", hti: "332",
        hnd: "340", jam: "388", mex: "484", nic: "558", pan: "591", pry: "600",
        per: "604", tto: "780", ury: "858", ven: "862", blz: "84", guy: "328",
        sur: "740",
      };
      if (!m || !m49[m[1]]) {
        return "https://unstats.un.org/sdgs/metadata/?Text=&Goal=15&Target=15.5";
      }
      return `https://unstats.un.org/SDGAPI/v1/sdg/Series/Data?seriesCode=ER_RSK_LST&areaCode=${m49[m[1]]}`;
    },
    cadence: "Anual (versión de la Base de Datos ODS).",
    cadence_en: "Annual (SDG Database release).",
    cadence_pt: "Anual (versão da Base de Dados ODS).",
    methodology:
      "Índice de extinción agregada (0-1) desde la serie ER_RSK_LST de la Base ODS. Solo agregados nacionales. Términos UICN: no comercial.",
    methodology_en:
      "Aggregate extinction-risk index (0-1) from SDG series ER_RSK_LST. National aggregates only. IUCN Terms: non-commercial.",
    methodology_pt:
      "Índice agregado de risco de extinção (0-1) da série ER_RSK_LST dos ODS. Só agregados nacionais. Termos UICN: não comercial.",
    tier: "primary",
    license: "non-commercial",
  },
  LAPOP: {
    key: "LAPOP",
    acronym: "LAPOP",
    full: "AmericasBarometer · LAPOP Lab (Vanderbilt Center for Global Democracy)",
    agency: "LAPOP Lab, Vanderbilt University",
    jurisdiction: "Américas (24 de los 25 países Futuros; Venezuela sin ronda en el archivo)",
    url_root: "https://www.vanderbilt.edu/cgd/americasbarometer/",
    cadence: "Por ronda, cada 2-3 años (ronda 2025/26 en campo).",
    cadence_en: "Per wave, every 2-3 years (2025/26 wave in the field).",
    cadence_pt: "Por rodada, a cada 2-3 anos (rodada 2025/26 em campo).",
    methodology:
      "Encuesta probabilística nacional. Futuros calcula porcentajes ponderados (weight1500) desde el archivo del Data Playground en Hugging Face. Solo agregados; sin microdatos.",
    methodology_en:
      "National probability survey. Futuros computes weight1500-weighted shares from the Hugging Face Data Playground file. Aggregates only; no microdata.",
    methodology_pt:
      "Pesquisa probabilística nacional. A Futuros calcula proporções ponderadas (weight1500) do arquivo do Data Playground no Hugging Face. Só agregados; sem microdados.",
    tier: "primary",
    license: "non-commercial",
  },
  LATINOBAROMETRO: {
    key: "LATINOBAROMETRO",
    acronym: "Latinobarómetro",
    full: "Encuesta Latinobarómetro (Corporación Latinobarómetro)",
    agency: "Corporación Latinobarómetro (Santiago de Chile)",
    jurisdiction: "Regional (17 de 25 países Futuros)",
    url_root: "https://www.latinobarometro.org/latContents.jsp",
    cadence: "Anual en principio; oleadas 2016-2024 en la serie usada.",
    cadence_en: "Annual in principle; waves 2016-2024 in the series used.",
    cadence_pt: "Anual em princípio; ondas 2016-2024 na série utilizada.",
    methodology:
      "Encuesta cara a cara. Futuros calcula, con ponderación wt, apoyo a la democracia y satisfacción con su funcionamiento. Solo agregados.",
    methodology_en:
      "Face-to-face survey. Futuros computes, with wt weights, support for democracy and satisfaction with how it works. Aggregates only.",
    methodology_pt:
      "Pesquisa presencial. A Futuros calcula, com ponderação wt, apoio à democracia e satisfação com seu funcionamento. Só agregados.",
    tier: "primary",
    license: "cite-only",
  },
  MEDIACLOUD_WAYBACK: {
    key: "MEDIACLOUD_WAYBACK",
    acronym: "Media Cloud · Wayback",
    full: "Media Cloud · Internet Archive Wayback news-search collection",
    agency: "Internet Archive / Media Cloud",
    jurisdiction: "Global (medios en el dominio nacional de los 25 países Futuros)",
    url_root: "https://wayback-api.archive.org/colsearch/v1/mediacloud/",
    cadence: "Diaria (~4 días de desfase); Futuros agrega por año calendario.",
    cadence_en: "Daily (~4-day lag); Futuros aggregates by calendar year.",
    cadence_pt: "Diária (~4 dias de defasagem); a Futuros agrega por ano civil.",
    methodology:
      "Conteo de noticias en ccTLD nacional que mencionan inteligencia artificial, por 10.000 historias. Años con <5.000 historias se omiten. Solo conteos agregados.",
    methodology_en:
      "Count of national-ccTLD news mentioning artificial intelligence, per 10,000 stories. Years with <5,000 stories dropped. Aggregate counts only.",
    methodology_pt:
      "Contagem de notícias em ccTLD nacional que mencionam inteligência artificial, por 10.000 matérias. Anos com <5.000 matérias omitidos. Só contagens agregadas.",
    tier: "secondary",
    license: "cite-only",
  },

  OPENALEX_FACETS: {
    key: "OPENALEX_FACETS",
    acronym: "OpenAlex",
    full: "OpenAlex · acceso abierto y ODS por país",
    agency: "OurResearch (organización sin fines de lucro)",
    jurisdiction: "Global (25 países Futuros)",
    url_root: "https://openalex.org/works",
    url_template: (id) => {
      const m = /^openalex-(oa-share|sdg(\d{1,2}))-([a-z]{3}|latam)-\d{4}$/.exec(id.toLowerCase());
      if (!m) return "https://openalex.org/works";
      const geo = m[3];
      const codes =
        geo === "latam"
          ? Object.entries(ISO3_TO_ISO2_WB)
              .filter(([iso]) => iso !== "USA" && iso !== "CAN")
              .map(([, iso2]) => iso2.toLowerCase())
              .join("|")
          : (ISO3_TO_ISO2_WB[geo.toUpperCase()]?.toLowerCase() ?? "");
      if (!codes) return "https://openalex.org/works";
      const facet =
        m[1] === "oa-share"
          ? "open_access.is_oa:true"
          : `sustainable_development_goals.id:sdgs/${m[2]}`;
      return `https://openalex.org/works?filter=authorships.institutions.country_code:${codes},${facet}`;
    },
    cadence: "Continua; Futuros agrega por año de publicación y excluye el año en curso.",
    cadence_en: "Continuous; Futuros aggregates by publication year and excludes the current year.",
    cadence_pt: "Contínua; a Futuros agrega por ano de publicação e exclui o ano corrente.",
    methodology:
      "OpenAlex es un índice abierto (CC0) de la producción científica mundial. Futuros cuenta obras por año de publicación con al menos un autor afiliado a una institución del país. La proporción de acceso abierto divide las obras con is_oa verdadero entre el total del mismo año, y solo se publica si ese total alcanza 30 obras. Los conteos por ODS (3, 4, 7, 10, 13 y 16) usan la etiqueta que asigna el clasificador automático de OpenAlex, no una declaración del autor, y crecen con el tamaño del sistema científico: compárelos con la producción total. Como el etiquetado ODS llega con rezago, se descarta todo año final cuya tasa regional de etiquetado caiga por debajo del 80 % de la del año previo, o cuyo conteo ya sea superado por el año en curso parcial. Se excluyen el año en curso, los años sin respuesta y las series cuyo último año tenga más de dos años de antigüedad; nada se imputa.",
    methodology_en:
      "OpenAlex is an open (CC0) index of global scholarly output. Futuros counts works per publication year with at least one author affiliated to an institution in the country. The open-access share divides works flagged is_oa true by the total for the same year, and is only published when that total reaches 30 works. The SDG counts (3, 4, 7, 10, 13 and 16) use the tag assigned by OpenAlex's automated classifier, not an author declaration, and scale with the size of the research system: read them against total output. Because SDG tagging lags, any trailing year whose pooled regional tag rate falls below 80% of the prior year's, or whose count is already exceeded by the partial current year, is dropped. The current year, years with no response and series whose latest year is more than two years old are excluded; nothing is imputed.",
    methodology_pt:
      "O OpenAlex é um índice aberto (CC0) da produção científica mundial. A Futuros conta obras por ano de publicação com ao menos um autor afiliado a uma instituição do país. A proporção de acesso aberto divide as obras com is_oa verdadeiro pelo total do mesmo ano, e só é publicada quando esse total chega a 30 obras. As contagens por ODS (3, 4, 7, 10, 13 e 16) usam a etiqueta atribuída pelo classificador automático do OpenAlex, não uma declaração do autor, e crescem com o tamanho do sistema científico: leia-as frente à produção total. Como a etiquetagem ODS chega com atraso, descarta-se todo ano final cuja taxa regional de etiquetagem fique abaixo de 80% da do ano anterior, ou cuja contagem já seja superada pelo ano corrente parcial. O ano corrente, os anos sem resposta e as séries cujo último ano tenha mais de dois anos são excluídos; nada é imputado.",
    tier: "primary",
    license: "open",
  },
  OVERTURE: {
    key: "OVERTURE",
    acronym: "Overture Places",
    full: "Overture Maps Foundation · Places theme (monthly GeoParquet release)",
    agency: "Overture Maps Foundation (Linux Foundation; datos de Meta, Microsoft, Foursquare y otros)",
    jurisdiction: "Global (25 países Futuros)",
    url_root: "https://docs.overturemaps.org/guides/places/",
    url_template: (id) => {
      const m = id.toLowerCase().match(/overture-places-[a-z]+-([a-z]{3})(?:-|$)/);
      const VIEW: Record<string, [number, number, number]> = {
        ARG: [5, -34.6, -58.38], BLZ: [8, 17.25, -88.77], BOL: [6, -16.5, -68.15],
        BRA: [4, -15.79, -47.88], CHL: [5, -33.45, -70.67], COL: [6, 4.71, -74.07],
        CRI: [8, 9.93, -84.09], CUB: [7, 23.11, -82.37], DOM: [8, 18.49, -69.93],
        ECU: [7, -0.18, -78.47], GTM: [8, 14.63, -90.51], GUY: [7, 6.8, -58.16],
        HND: [8, 14.07, -87.19], HTI: [8, 18.59, -72.31], JAM: [9, 18.02, -76.81],
        MEX: [5, 19.43, -99.13], NIC: [8, 12.14, -86.25], PAN: [8, 8.98, -79.52],
        PER: [6, -12.05, -77.04], PRY: [7, -25.28, -57.64], SLV: [9, 13.69, -89.19],
        SUR: [7, 5.85, -55.2], TTO: [9, 10.65, -61.52], URY: [7, -34.9, -56.16],
        VEN: [6, 10.49, -66.88],
      };
      if (!m) return "https://explore.overturemaps.org/";
      const v = VIEW[m[1].toUpperCase()];
      if (!v) return "https://explore.overturemaps.org/";
      return `https://explore.overturemaps.org/#${v[0]}/${v[1]}/${v[2]}`;
    },
    cadence: "Mensual (cada release es una foto del presente; sin historia hacia atrás).",
    cadence_en: "Monthly (each release is a snapshot of the present; no back history).",
    cadence_pt: "Mensal (cada release é uma foto do presente; sem histórico retroativo).",
    methodology:
      "Overture publica cada mes un conjunto abierto de lugares (POI) con categoría jerárquica, derivado de fuentes como Meta, Microsoft y Foursquare. Futuros cuenta, por país, los lugares cuya primera dirección lleva el código ISO2 del país, dentro de una caja LAC, y agrupa por categoría de primer nivel (taxonomy.hierarchy[1]): salud, educación, comunidad y gobierno. Divide por la población WDI SP.POP.TOTL más reciente. Son lugares registrados, no un censo de empresas: la cobertura cartográfica varía por país, los lugares sin código de país no se cuentan y no hay filtro de abierto o cerrado. Por eso todos los indicadores son neutrales y no entran al índice compuesto. Cálculo fuera de línea con DuckDB; se guardan solo agregados.",
    methodology_en:
      "Overture publishes a monthly open set of places (POI) with a hierarchical category, drawn from sources such as Meta, Microsoft and Foursquare. Per country, Futuros counts places whose first address carries the country's ISO2 code, inside a LAC bounding box, grouped by top-level category (taxonomy.hierarchy[1]): health care, education, community and government. It divides by the latest WDI SP.POP.TOTL population. These are mapped places, not a business census: mapping coverage varies by country, places with no country code are not counted, and there is no open/closed filter. All indicators are therefore neutral and stay out of the composite index. Computed offline with DuckDB; only aggregates are stored.",
    methodology_pt:
      "A Overture publica mensalmente um conjunto aberto de lugares (POI) com categoria hierárquica, derivado de fontes como Meta, Microsoft e Foursquare. Por país, a Futuros conta os lugares cujo primeiro endereço traz o código ISO2 do país, dentro de uma caixa LAC, agrupados pela categoria de primeiro nível (taxonomy.hierarchy[1]): saúde, educação, comunidade e governo. Divide pela população WDI SP.POP.TOTL mais recente. São lugares mapeados, não um censo de empresas: a cobertura cartográfica varia por país, lugares sem código de país não são contados e não há filtro de aberto ou fechado. Por isso todos os indicadores são neutros e ficam fora do índice composto. Cálculo offline com DuckDB; apenas agregados são guardados.",
    tier: "secondary",
    license: "open",
  },
  RELIEFWEB: {
    key: "RELIEFWEB",
    acronym: "ReliefWeb",
    full: "ReliefWeb · lista de desastres (publicada en HDX)",
    agency: "Oficina de las Naciones Unidas para la Coordinación de Asuntos Humanitarios (OCHA)",
    jurisdiction: "Global (25 países Futuros de América Latina y el Caribe)",
    url_root: "https://reliefweb.int/disasters",
    url_template: (id) => {
      const m = id.toLowerCase().match(/reliefweb-disasters-[a-z]+-([a-z]{3})(?:-|$)/);
      const RW: Record<string, number> = {
        ARG: 22, BLZ: 35, BOL: 39, BRA: 42, CHL: 57, COL: 64, CRI: 68, CUB: 71, DOM: 79,
        ECU: 81, GTM: 109, GUY: 112, HND: 116, HTI: 113, JAM: 127, MEX: 156, NIC: 173,
        PAN: 184, PER: 187, PRY: 186, SLV: 83, SUR: 221, TTO: 234, URY: 247, VEN: 250,
      };
      if (!m) return "https://reliefweb.int/disasters";
      const cid = RW[m[1].toUpperCase()];
      return cid
        ? `https://reliefweb.int/disasters?advanced-search=%28C${cid}%29`
        : "https://reliefweb.int/disasters";
    },
    cadence: "Exportación diaria en HDX; Futuros publica solo años calendario completos (2000 hasta el año anterior).",
    cadence_en: "Daily export on HDX; Futuros publishes complete calendar years only (2000 to the previous year).",
    cadence_pt: "Exportação diária no HDX; a Futuros publica apenas anos civis completos (2000 até o ano anterior).",
    methodology:
      "ReliefWeb, el servicio de información de OCHA, abre una ficha por cada desastre sobre el que informan actores humanitarios, con número GLIDE, países afectados y tipo de amenaza. Futuros lee la lista completa que ReliefWeb publica en HDX (CC BY 4.0) y cuenta desastres únicos por país afectado y año de inicio del evento, desde 2000 y solo años completos. Un desastre multinacional suma uno en cada país afectado. La variante climática incluye inundaciones, ciclones, sequías, olas de frío o calor, tormentas y fuegos forestales. Es un registro de relevancia humanitaria, no un censo de amenazas: neutral en el índice compuesto. Los países sin ningún desastre en el período no reciben serie.",
    methodology_en:
      "ReliefWeb, OCHA's information service, opens a page for every disaster humanitarian actors report on, with GLIDE number, affected countries and hazard type. Futuros reads the full list ReliefWeb publishes on HDX (CC BY 4.0) and counts unique disasters per affected country and event-start year, from 2000 and complete years only. A multi-country disaster adds one to each affected country. The climate variant covers floods, cyclones, droughts, cold or heat waves, storms and wildfires. It is a humanitarian-relevance register, not a hazard census: neutral in the composite. Countries with no disaster over the period get no series.",
    methodology_pt:
      "O ReliefWeb, serviço de informação do OCHA, abre uma ficha para cada desastre sobre o qual atores humanitários informam, com número GLIDE, países afetados e tipo de ameaça. A Futuros lê a lista completa que o ReliefWeb publica no HDX (CC BY 4.0) e conta desastres únicos por país afetado e ano de início do evento, desde 2000 e apenas anos completos. Um desastre multinacional soma um em cada país afetado. A variante climática inclui inundações, ciclones, secas, ondas de frio ou calor, tempestades e incêndios florestais. É um registro de relevância humanitária, não um censo de ameaças: neutro no índice composto. Países sem nenhum desastre no período não recebem série.",
    tier: "primary",
    license: "cc-by",
  },
  WDPA: {
    key: "WDPA",
    acronym: "WDPA",
    full: "World Database on Protected Areas / Protected Planet (UNEP-WCMC, IUCN)",
    agency: "UNEP-WCMC e IUCN; agregados nacionales publicados por el Banco Mundial (WDI)",
    jurisdiction: "Global (25 países Futuros en áreas terrestres; 23 en marinas, BOL y PRY sin litoral)",
    url_root: "https://www.protectedplanet.net/en/thematic-areas/wdpa",
    url_template: (id) => {
      const lc = id.toLowerCase();
      const code = lc.startsWith("wdpa-marine-")
        ? "ER.MRN.PTMR.ZS"
        : lc.startsWith("wdpa-terr-")
          ? "ER.LND.PTLD.ZS"
          : null;
      const m = lc.match(/wdpa-(?:terr|marine)-([a-z]{3})(?:-|$)/);
      if (!code || !m) return "https://www.protectedplanet.net/en/thematic-areas/wdpa";
      const iso2 = ISO3_TO_ISO2_WB[m[1].toUpperCase()];
      if (!iso2) return "https://www.protectedplanet.net/en/thematic-areas/wdpa";
      return `https://data.worldbank.org/indicator/${code}?locations=${iso2}`;
    },
    cadence: "WDPA mensual; el Banco Mundial actualiza el agregado anual (última actualización 2026-07-13, dato 2025).",
    cadence_en: "WDPA monthly; the World Bank refreshes the annual aggregate (last updated 2026-07-13, data year 2025).",
    cadence_pt: "WDPA mensal; o Banco Mundial atualiza o agregado anual (última atualização 2026-07-13, dado 2025).",
    methodology:
      "Porcentaje de la superficie terrestre y de las aguas territoriales cubierto por áreas protegidas designadas, calculado por UNEP-WCMC e IUCN a partir de la World Database on Protected Areas (WDPA) y publicado por el Banco Mundial como ER.LND.PTLD.ZS y ER.MRN.PTMR.ZS (CC BY 4.0). Futuros ingiere la serie anual 2013-2025 sin clave, en lugar de la API de Protected Planet, que exige aprobación. Los países sin litoral no tienen dato marino y se omiten, nunca se imputan como cero. No se redistribuyen filas del WDPA a nivel de sitio: sus términos lo prohíben.",
    methodology_en:
      "Share of land area and territorial waters covered by designated protected areas, computed by UNEP-WCMC and IUCN from the World Database on Protected Areas (WDPA) and published by the World Bank as ER.LND.PTLD.ZS and ER.MRN.PTMR.ZS (CC BY 4.0). Futuros ingests the 2013-2025 annual series keylessly instead of the approval-gated Protected Planet API. Landlocked countries have no marine value and are omitted, never imputed as zero. Site-level WDPA rows are not redistributed: their terms forbid it.",
    methodology_pt:
      "Percentual da superfície terrestre e das águas territoriais coberto por áreas protegidas designadas, calculado pelo UNEP-WCMC e pela IUCN a partir da World Database on Protected Areas (WDPA) e publicado pelo Banco Mundial como ER.LND.PTLD.ZS e ER.MRN.PTMR.ZS (CC BY 4.0). A Futuros ingere a série anual 2013-2025 sem chave, em vez da API do Protected Planet, que exige aprovação. Países sem litoral não têm valor marinho e são omitidos, nunca imputados como zero. Linhas do WDPA por sítio não são redistribuídas: seus termos o proíbem.",
    tier: "primary",
    license: "cc-by",
  },

  OECD_PISA: {
    key: "OECD_PISA",
    acronym: "PISA",
    full: "OECD Programme for International Student Assessment (PISA 2022 Results, Volume I)",
    agency: "OCDE · Dirección de Educación y Competencias",
    jurisdiction: "Internacional (14 de los 25 países Futuros participan en PISA)",
    url_root: "https://doi.org/10.1787/53f23881-en",
    url_template: (id) => {
      const m = id.toLowerCase().match(/pisa-(?:math|read|sci)-([a-z]{3})(?:-|$)/);
      if (!m || m[1] === "lat") return "https://doi.org/10.1787/53f23881-en";
      return `https://gpseducation.oecd.org/CountryProfile?primaryCountry=${m[1].toUpperCase()}&treshold=10&topic=PI`;
    },
    cadence: "Trienal por ciclo (2015, 2018, 2022 tras la demora por COVID); PISA 2025 se publica hacia diciembre de 2026.",
    cadence_en: "Triennial by cycle (2015, 2018, 2022 after the COVID delay); PISA 2025 is due around December 2026.",
    cadence_pt: "Trienal por ciclo (2015, 2018, 2022 após o atraso da COVID); o PISA 2025 sai por volta de dezembro de 2026.",
    methodology:
      "PISA evalúa a estudiantes de 15 años escolarizados en matemáticas, lectura y ciencias con pruebas comparables entre países. Futuros toma el puntaje promedio por ciclo de las tablas de tendencia I.B1.5.4-6 del Volumen I de PISA 2022 (StatLink https://stat.link/wh9d4z, CC BY-NC-SA 3.0 IGO, uso no comercial). Solo 14 países de la región participan; los demás quedan sin dato y no se imputan. Jamaica y Panamá llevan la advertencia OCDE (*) por no cumplir todos los estándares de muestreo en 2022. Costa Rica rindió PISA 2009 en 2010 y Guatemala y Paraguay aparecen en 2017 (PISA para el Desarrollo), según las notas de la tabla. El enlace por país lleva al perfil PISA de Education GPS.",
    methodology_en:
      "PISA tests 15-year-old students in school on mathematics, reading and science with cross-country comparable assessments. Futuros takes the mean score per cycle from trend tables I.B1.5.4-6 of PISA 2022 Volume I (StatLink https://stat.link/wh9d4z, CC BY-NC-SA 3.0 IGO, non-commercial use). Only 14 countries in the region take part; the rest have no value and are never imputed. Jamaica and Panama carry the OECD caution (*) for not meeting every sampling standard in 2022. Costa Rica sat PISA 2009 in 2010, and Guatemala and Paraguay appear in 2017 (PISA for Development), per the table notes. The per-country link opens the Education GPS PISA profile.",
    methodology_pt:
      "O PISA avalia estudantes de 15 anos matriculados em matemática, leitura e ciências com provas comparáveis entre países. A Futuros usa a pontuação média por ciclo das tabelas de tendência I.B1.5.4-6 do Volume I do PISA 2022 (StatLink https://stat.link/wh9d4z, CC BY-NC-SA 3.0 IGO, uso não comercial). Apenas 14 países da região participam; os demais ficam sem dado e nunca são imputados. Jamaica e Panamá levam a advertência da OCDE (*) por não cumprirem todos os padrões de amostragem em 2022. A Costa Rica fez o PISA 2009 em 2010, e Guatemala e Paraguai aparecem em 2017 (PISA para o Desenvolvimento), conforme as notas da tabela. O link por país abre o perfil PISA do Education GPS.",
    tier: "primary",
    license: "non-commercial",
  },
  PSMSL: {
    key: "PSMSL",
    acronym: "PSMSL",
    full: "Permanent Service for Mean Sea Level · Revised Local Reference (RLR) annual data",
    agency: "National Oceanography Centre (NOC, Reino Unido) / IOC GLOSS",
    jurisdiction: "Global (mareógrafo de referencia pinneado en 11 países Futuros; 9 con datos 2024+)",
    url_root: "https://psmsl.org/data/obtaining/",
    cadence: "Anual (medias anuales RLR; nuevos años se publican cada diciembre/enero).",
    cadence_en: "Annual (RLR annual means; new years released each December/January).",
    cadence_pt: "Anual (médias anuais RLR; novos anos publicados a cada dezembro/janeiro).",
    methodology:
      "Nivel medio anual del mar relativo en un mareógrafo de referencia por país (el registro RLR más largo con datos 2024+), descargado sin clave desde psmsl.org. El dato RLR está en milímetros sobre un datum arbitrario de cada estación, por eso Futuros publica la anomalía respecto de la media 2015-2024 de la propia estación y, cuando hay al menos 20 años válidos desde 1995, la tendencia lineal en mm/año. Los años faltantes (-99999) o marcados por PSMSL se descartan, nunca se imputan. No se corrige el movimiento vertical del terreno ni ENSO (Callao muestra levantamiento), así que la dirección es neutral y no entra al índice compuesto.",
    methodology_en:
      "Annual relative mean sea level at one reference tide gauge per country (the longest RLR record with 2024+ data), fetched keyless from psmsl.org. RLR values are millimetres above an arbitrary per-station datum, so Futuros publishes the anomaly against the station's own 2015-2024 mean and, when at least 20 valid years exist since 1995, the linear trend in mm/yr. Missing (-99999) or PSMSL-flagged years are dropped, never imputed. Vertical land motion and ENSO are not corrected (Callao shows uplift), so the direction is neutral and the indicator stays out of the composite index.",
    methodology_pt:
      "Nível médio anual do mar relativo em um marégrafo de referência por país (o registro RLR mais longo com dados 2024+), baixado sem chave de psmsl.org. O valor RLR está em milímetros sobre um datum arbitrário de cada estação, por isso a Futuros publica a anomalia em relação à média 2015-2024 da própria estação e, quando há pelo menos 20 anos válidos desde 1995, a tendência linear em mm/ano. Anos ausentes (-99999) ou sinalizados pelo PSMSL são descartados, nunca imputados. Movimento vertical do terreno e ENSO não são corrigidos (Callao mostra soerguimento), então a direção é neutra e o indicador fica fora do índice composto.",
    tier: "primary",
    license: "cc-by",
  },
  WIPO_IPSTATS: {
    key: "WIPO_IPSTATS",
    acronym: "OMPI IP Stats",
    full: "WIPO IP Statistics Data Center (patentes y marcas por origen)",
    agency: "Organización Mundial de la Propiedad Intelectual (OMPI / WIPO)",
    jurisdiction: "Global (23-24 de los 25 países Futuros con serie por origen)",
    url_root: "https://www3.wipo.int/ipstats/",
    cadence: "Anual (base actualizada cada año; edición mayo 2026 llega hasta 2024).",
    cadence_en: "Annual (database updated yearly; May 2026 release runs through 2024).",
    cadence_pt: "Anual (base atualizada anualmente; edição de maio de 2026 vai até 2024).",
    methodology:
      "La OMPI compila solicitudes de patente y de marca reportadas por las oficinas nacionales y regionales de propiedad intelectual y las reasigna al país de origen del primer solicitante. Futuros toma, por país de origen: solicitudes de patente totales (directas más fase nacional PCT), de residentes y presentadas en el extranjero; solicitudes de patente de residentes por millón de habitantes; solicitudes de marca totales (directas más sistema de Madrid) y clases de marca de residentes por millón de habitantes. Las celdas vacías se omiten y no se imputan; los países cuyo último dato es anterior a 2024 se excluyen. Los conteos absolutos escalan con el tamaño del país y quedan fuera del índice compuesto; sólo cuentan las series por millón.",
    methodology_en:
      "WIPO compiles patent and trademark applications reported by national and regional IP offices and reassigns them to the country of origin of the first-named applicant. Futuros takes, by origin: total patent applications (direct plus PCT national phase), resident filings and filings abroad; resident patent applications per million population; total trademark applications (direct plus Madrid system) and resident trademark class count per million population. Blank cells are omitted, never imputed; countries whose latest value predates 2024 are excluded. Absolute counts scale with country size and are kept out of the composite index; only the per-million series count.",
    methodology_pt:
      "A OMPI compila pedidos de patente e de marca informados pelos escritórios nacionais e regionais de propriedade intelectual e os reatribui ao país de origem do primeiro requerente. A Futuros usa, por país de origem: pedidos de patente totais (diretos mais fase nacional PCT), de residentes e depositados no exterior; pedidos de patente de residentes por milhão de habitantes; pedidos de marca totais (diretos mais sistema de Madri) e classes de marca de residentes por milhão de habitantes. Células vazias são omitidas, nunca imputadas; países cujo último dado é anterior a 2024 ficam de fora. Contagens absolutas crescem com o tamanho do país e ficam fora do índice composto; só as séries por milhão entram.",
    tier: "primary",
    license: "cc-by",
  },
  IMF_IFS: {
    key: "IMF_IFS",
    acronym: "FMI IFS",
    full: "Fondo Monetario Internacional · International Financial Statistics (vía DBnomics)",
    agency: "Fondo Monetario Internacional (FMI / IMF), Departamento de Estadística; espejo DBnomics (CEPREMAP)",
    jurisdiction: "Global (23 de los 25 países Futuros con tipo de cambio 2024; Cuba y Venezuela sin dato reciente)",
    url_root: "https://db.nomics.world/IMF/IFS",
    url_template: (id) => {
      const m = id.toLowerCase().match(/imf-ifs-(fxdep|reserves)-([a-z]{3})(?:-|$)/);
      if (!m) return "https://db.nomics.world/IMF/IFS";
      const iso2 = ISO3_TO_ISO2_WB[m[2].toUpperCase()];
      if (!iso2) return "https://db.nomics.world/IMF/IFS";
      const code = m[1] === "fxdep" ? "ENDA_XDC_USD_RATE" : "RAXG_USD";
      return `https://db.nomics.world/IMF/IFS/A.${iso2}.${code}`;
    },
    cadence:
      "Anual (el FMI publica también mensual). El espejo DBnomics de IFS se reindexó por última vez el 2025-08-26; última observación anual 2024.",
    cadence_en:
      "Annual (the IMF also publishes monthly). The DBnomics IFS mirror was last re-indexed 2025-08-26; latest annual observation 2024.",
    cadence_pt:
      "Anual (o FMI publica também mensal). O espelho DBnomics do IFS foi reindexado pela última vez em 2025-08-26; última observação anual 2024.",
    methodology:
      "Las IFS del FMI compilan tipos de cambio oficiales y reservas internacionales reportados por cada banco central. FRED las republica con sus propios códigos y exige clave; Futuros lee las mismas series del FMI en DBnomics, sin clave. Se toman dos cortes: (1) el tipo de cambio promedio del período (moneda nacional por USD), convertido en variación anual %: positivo = depreciación; solo hay punto cuando existen el año t y el t-1; (2) reservas totales sin oro en millones de USD, tal como se reportan. Países cuya última observación tiene más de dos años de antigüedad (Cuba, Venezuela; Jamaica y Paraguay en reservas) se omiten, no se imputan.",
    methodology_en:
      "The IMF's IFS compiles official exchange rates and international reserves reported by each central bank. FRED republishes them under its own codes and requires a key; Futuros reads the same IMF series on DBnomics, keyless. Two cuts are taken: (1) the period-average exchange rate (national currency per USD), converted to an annual % change: positive = depreciation; a point exists only when both year t and t-1 are observed; (2) total reserves excluding gold in USD millions, as reported. Countries whose latest observation is more than two years old (Cuba, Venezuela; Jamaica and Paraguay for reserves) are omitted, never imputed.",
    methodology_pt:
      "As IFS do FMI compilam taxas de câmbio oficiais e reservas internacionais reportadas por cada banco central. O FRED as republica com códigos próprios e exige chave; a Futuros lê as mesmas séries do FMI no DBnomics, sem chave. São tomados dois recortes: (1) a taxa de câmbio média do período (moeda nacional por USD), convertida em variação anual %: positivo = depreciação; só há ponto quando existem o ano t e o t-1; (2) reservas totais excluindo ouro em milhões de USD, tal como reportadas. Países cuja última observação tem mais de dois anos (Cuba, Venezuela; Jamaica e Paraguai em reservas) são omitidos, nunca imputados.",
    tier: "primary",
    license: "cite-only",
  },


};

export function inferSourceKey(citationId: string): SourceKey {
  if (!citationId) return "UNKNOWN";
  const id = citationId.toLowerCase();
  // Gap sources: each wired gap source owns its own citation-id namespace
  // and is consulted first, so a new prefix never falls through to a broader
  // built-in rule below (e.g. `wb-projects-` must not resolve to plain `WB`).
  for (const [pfx, key] of GAP_PREFIX_RULES) {
    if (id.startsWith(pfx)) return key as SourceKey;
  }
  if (id.startsWith("wb-")) return "WB";
  if (id.startsWith("pisa-")) return "OECD_PISA"; // before oecd-
  if (id.startsWith("oecd-") || id.startsWith("ocde-")) return "OECD";
  if (id.startsWith("idb-") || id.startsWith("bid-")) return "IDB";
  if (id.startsWith("cepal-") || id.startsWith("eclac-")) return "ECLAC";
  if (id.startsWith("paho-") || id.startsWith("ops-") || id.startsWith("plisa-")) return "PAHO";
  if (id.startsWith("inegi-")) return "INEGI";
  if (id.startsWith("ibge-")) return "IBGE";
  if (id.startsWith("indec-")) return "INDEC";
  if (id.startsWith("dane-")) return "DANE";
  if (id.startsWith("ine-")) return "INE";
  if (id.startsWith("inei-")) return "INEI";
  if (id.startsWith("inpe-")) return "INPE";
  if (id.startsWith("onei-")) return "ONEI";
  if (id.startsWith("ihsi-")) return "IHSI";
  if (id.startsWith("statin-")) return "STATIN";
  if (id.startsWith("cso-")) return "CSO_TT";
  if (id.startsWith("bos-")) return "BOS_GY";
  if (id.startsWith("gbs-") || id.startsWith("abs-")) return "GBS_SR";
  if (id.startsWith("bcb-pix-")) return "BCB_PIX";
  if (id.startsWith("bcb-")) return "BCB";
  if (id.startsWith("banxico-") || id.startsWith("bdm-")) return "BANXICO";
  if (id.startsWith("bcra-")) return "BCRA";
  if (id.startsWith("bcv-")) return "BCV";
  if (id.startsWith("bcrp-")) return "BCRP";
  if (id.startsWith("bcrd-")) return "BCRD";
  if (id.startsWith("bcbol-")) return "BCB_BO"; // Banco Central de Bolivia (distinct from BCB = Brasil)
  if (id.startsWith("mineduc-")) return "MINEDUC";
  if (id.startsWith("mindef-")) return "MINDEF";
  if (id.startsWith("minint-")) return "MININT";
  if (id.startsWith("mepyd-")) return "MEPYD"; // MUST precede mep- (CR education ministry)
  if (id.startsWith("mip-")) return "MIP_DO";
  if (id.startsWith("mep-")) return "MEP";
  if (id.startsWith("micitt-")) return "MICITT";
  if (id.startsWith("inmlcf-")) return "INMLCF";
  if (id.startsWith("sesnsp-")) return "SESNSP";
  if (id.startsWith("jne-")) return "JNE";
  if (id.startsWith("cre-")) return "CRE";
  if (id.startsWith("sener-")) return "SENER";
  if (id.startsWith("cochilco-")) return "COCHILCO";
  if (id.startsWith("itaipu-")) return "ITAIPU";
  if (id.startsWith("ande-")) return "ANDE";
  if (id.startsWith("ylb-")) return "YLB";
  if (id.startsWith("imf-ifs-")) return "IMF_IFS"; // before imf-
  if (id.startsWith("imf-") || id.startsWith("fmi-")) return "IMF";
  if (id.startsWith("itu-") || id.startsWith("uit-")) return "ITU";
  if (id.startsWith("apnic-")) return "APNIC";
  if (id.startsWith("telegeo-")) return "TELEGEO";
  if (id.startsWith("inform-")) return "INFORM";
  if (id.startsWith("ofac-")) return "OFAC";
  if (id.startsWith("gem-")) return "GEM";
  if (id.startsWith("fsi-")) return "FSI";
  if (id.startsWith("usgseq-")) return "USGS_EQ";
  if (id.startsWith("usgs-")) return "USGS";
  if (id.startsWith("ucdp-")) return "UCDP";
  if (id.startsWith("gdacs-")) return "GDACS";
  if (id.startsWith("faostat-")) return "FAO";
  if (id.startsWith("eia-")) return "EIA";
  if (id.startsWith("cloudflare-")) return "CLOUDFLARE";
  if (id.startsWith("portwatch-")) return "PORTWATCH";
  if (id.startsWith("celac-")) return "CELAC";
  if (id.startsWith("uca-")) return "UCA";
  if (id.startsWith("cotidiano-")) return "COTIDIANO";
  if (id.startsWith("cifra-")) return "CIFRA";
  if (id.startsWith("factum-")) return "FACTUM";
  if (id.startsWith("ofiscal-")) return "OFISCAL";
  if (id.startsWith("epoch-")) return "EPOCH";
  if (id.startsWith("hai-") || id.startsWith("aiindex-")) return "HAI";
  if (id.startsWith("iea-")) return "IEA";
  if (id.startsWith("irena-")) return "IRENA";
  // Curated national NSO / central-bank layer (scripts/sources/nso/*.json).
  // Tokens are unique and dash-terminated, so none shadows ine-/inei-/bcb-/bos-.
  if (id.startsWith("banguat-")) return "BANGUAT";
  if (id.startsWith("inide-")) return "INIDE";
  if (id.startsWith("inec-pa-")) return "INEC_PA";
  if (id.startsWith("mef-pa-")) return "MEF_PA";
  if (id.startsWith("boj-")) return "BOJ";
  if (id.startsWith("pioj-")) return "PIOJ";
  if (id.startsWith("sib-")) return "SIB_BZ";
  if (id.startsWith("cbob-")) return "CBOB"; // Central Bank of The Bahamas (distinct from cbb- = Barbados)
  if (id.startsWith("cbb-")) return "CBB_BB";
  if (id.startsWith("encovi-")) return "ENCOVI";
  if (id.startsWith("brh-")) return "BRH";
  if (id.startsWith("udape-")) return "UDAPE";
  if (id.startsWith("bch-")) return "BCH"; // Banco Central de Honduras (distinct from bcb- = Brasil, bcbol- = Bolivia)
  if (id.startsWith("iudpas-")) return "IUDPAS";
  // First-party expansion (BRA/CHL/CRI/ARG/URY/ECU/SLV). Tokens dash-terminated +
  // unique; none shadows ine-/inec-pa-/bcb-/bch-/bcra- etc.
  if (id.startsWith("ipea-")) return "IPEA";
  if (id.startsWith("fbsp-")) return "FBSP";
  // First-party national femicide/feminicide registries (gender-violence layer).
  if (id.startsWith("csjn-om-")) return "CSJN_OM"; // Argentina — CSJN Oficina de la Mujer (Registro Nacional de Femicidios)
  if (id.startsWith("egenero-cl-")) return "EGENERO_CL"; // Chile — INE/Min. Mujer, Estadísticas de Género
  if (id.startsWith("cnig-ec-")) return "CNIG_EC"; // Ecuador — Consejo Nacional para la Igualdad de Género
  if (id.startsWith("fgn-co-")) return "FGN_CO"; // Colombia — Fiscalía General de la Nación (SPOA)
  if (id.startsWith("fge-bo-")) return "FGE_BO"; // Bolivia — Fiscalía General del Estado
  if (id.startsWith("mmujer-py-")) return "MMUJER_PY"; // Paraguay — Ministerio de la Mujer
  if (id.startsWith("fgr-sv-")) return "FGR_SV"; // El Salvador — Fiscalía General de la República
  if (id.startsWith("ovg-cr-")) return "OVG_PJ_CR"; // Costa Rica — Observatorio de Violencia de Género, Poder Judicial
  if (id.startsWith("utopix-ve-")) return "UTOPIX_VE"; // Venezuela — Utopix (monitor de sociedad civil)
  if (id.startsWith("one-do-")) return "ONE_DO"; // R. Dominicana — Oficina Nacional de Estadística
  if (id.startsWith("pgn-pa-")) return "PGN_PA"; // Panamá — Ministerio Público (datos abiertos)
  if (id.startsWith("bcch-")) return "BCCH"; // Banco Central de Chile (distinct from bch-=Honduras, bccr-=Costa Rica)
  if (id.startsWith("casen-")) return "MDS_CL";
  if (id.startsWith("cead-")) return "CEAD";
  if (id.startsWith("inec-cr-")) return "INEC_CR"; // Costa Rica (distinct from inec-pa-=Panamá)
  if (id.startsWith("bccr-")) return "BCCR"; // Banco Central de Costa Rica
  if (id.startsWith("oij-")) return "OIJ";
  if (id.startsWith("snic-")) return "SNIC";
  if (id.startsWith("mi-uy-")) return "MI_UY";
  if (id.startsWith("bce-")) return "BCE"; // Banco Central del Ecuador
  if (id.startsWith("pnc-sv-")) return "PNC_SV";
  if (id.startsWith("bcr-sv-")) return "BCR_SV";
  // Fiscal & external-sector (treasuries / finance ministries / central banks).
  if (id.startsWith("stn-")) return "STN";
  if (id.startsWith("shcp-")) return "SHCP";
  if (id.startsWith("msal-ar-")) return "MSAL_AR";
  if (id.startsWith("mecon-")) return "MECON_AR";
  if (id.startsWith("dipres-")) return "DIPRES";
  if (id.startsWith("minhacienda-co-")) return "MHCP_CO";
  if (id.startsWith("banrep-")) return "BANREP";
  if (id.startsWith("bcu-")) return "BCU"; // Banco Central del Uruguay (distinct from bcb-/bce-/bcch-/bccr-)
  // External financing & trade (remittances / FDI / exports).
  if (id.startsWith("creditopublico-do-")) return "CREDPUB_DO";
  if (id.startsWith("bcn-")) return "BCN"; // Banco Central de Nicaragua (distinct from bcb-/bce-/bcu-)
  if (id.startsWith("se-mx-")) return "SE_MX";
  // Energy & digital sovereignty (grid operators / energy & telecom regulators).
  if (id.startsWith("epe-")) return "EPE";
  if (id.startsWith("sii-empresas-")) return "SII_CHL";
  if (id.startsWith("conab-")) return "CONAB";
  if (id.startsWith("denue-")) return "DENUE";
  if (id.startsWith("icfes-saber11-")) return "ICFES";
  if (id.startsWith("imss-asg-")) return "IMSS";
  if (id.startsWith("osm-amenity-")) return "OSM_GEOFABRIK";
  if (id.startsWith("pncp-bra-")) return "PNCP_BRA";
  if (id.startsWith("secop-dept-")) return "SECOP_COL";
  if (id.startsWith("siap-agricola-")) return "SIAP";
  if (id.startsWith("tse-br-turnout-") || id.startsWith("tse-br-")) return "TSE";
  if (id.startsWith("anatel-")) return "ANATEL";
  if (id.startsWith("coordinador-cl-")) return "COORD_CL";
  if (id.startsWith("subtel-")) return "SUBTEL";
  if (id.startsWith("ice-cr-")) return "ICE_CR";
  if (id.startsWith("sutel-")) return "SUTEL"; // Costa Rica telecom regulator (distinct from subtel- = Chile)
  if (id.startsWith("miem-uy-")) return "MIEM_UY"; // distinct from mi-uy- (MI_UY, interior ministry)
  if (id.startsWith("ursec-")) return "URSEC";
  if (id.startsWith("xm-co-")) return "XM_CO";
  if (id.startsWith("mintic-")) return "MINTIC";
  if (id.startsWith("cammesa-")) return "CAMMESA";
  if (id.startsWith("senergia-ar-")) return "SEN_AR"; // distinct from sener- (Mexico)
  if (id.startsWith("conatel-py-")) return "CONATEL_PY";
  if (id.startsWith("arconel-")) return "ARCONEL";
  if (id.startsWith("arcotel-")) return "ARCOTEL";
  if (id.startsWith("mem-do-")) return "MEM_DO";
  if (id.startsWith("amm-gt-")) return "AMM_GT";
  if (id.startsWith("cnee-gt-")) return "CNEE_GT";
  if (id.startsWith("asep-pa-")) return "ASEP_PA";
  if (id.startsWith("cndc-bo-")) return "CNDC_BO";
  if (id.startsWith("att-bo-")) return "ATT_BO";
  // Multi-source ingestion layer (scripts/ingest-multisource.ts):
  if (id.startsWith("who-")) return "WHO";
  if (id.startsWith("uis-erce-")) return "UIS_ERCE";
  if (id.startsWith("glottolog-")) return "GLOTTOLOG";
  if (id.startsWith("comtrade-")) return "UNCOMTRADE";
  if (id.startsWith("dpalert-")) return "DPALERT";
  if (id.startsWith("eia-ies-")) return "EIA_IES";
  if (id.startsWith("gemaps-")) return "GEMAPS";
  if (id.startsWith("emdat-hdx-")) return "EMDAT";
  if (id.startsWith("ember-co2-intensity-") || id.startsWith("ember-power-co2-mt-") || id.startsWith("ember-gas-pct-")) return "EMBER";
  if (id.startsWith("hrmi-esr-") || id.startsWith("hrmi-")) return "HRMI";
  if (id.startsWith("itu3-mobown-") || id.startsWith("itu3-imtspec-") || id.startsWith("itu3-mbb100-")) return "ITU_DH_V3";
  if (id.startsWith("iucn-rli-")) return "IUCNRLI";
  if (id.startsWith("lapop-")) return "LAPOP";
  if (id.startsWith("latinobarometro-apoyo-") || id.startsWith("latinobarometro-satisf-")) return "LATINOBAROMETRO";
  if (id.startsWith("mcwayback-ainews-") || id.startsWith("mcwayback-")) return "MEDIACLOUD_WAYBACK";

  if (id.startsWith("uis-") || id.startsWith("unesco-")) return "UIS";
  if (id.startsWith("gbif-")) return "GBIF";
  if (
    id.startsWith("gfw-tclemis-") ||
    id.startsWith("gfw-primloss-") ||
    id.startsWith("gfw-tclpct-") ||
    id.startsWith("gfw-tcl-")
  ) return "GFW_TCL";
  if (id.startsWith("ilo-")) return "ILOSTAT";
  if (id.startsWith("unicef-")) return "UNICEF";
  if (id.startsWith("unctad-")) return "UNCTAD";
  if (id.startsWith("wto-")) return "WTO";
  if (
    id.startsWith("openalex-oa-share-") ||
    /^openalex-sdg\d+-/.test(id)
  ) return "OPENALEX_FACETS";
  if (id.startsWith("openalex-")) return "OPENALEX";
  if (id.startsWith("overture-places-") || id.startsWith("overture-")) return "OVERTURE";
  if (id.startsWith("wdpa-")) return "WDPA";
  if (id.startsWith("reliefweb-")) return "RELIEFWEB";
  if (id.startsWith("psmsl-")) return "PSMSL";
  if (id.startsWith("wipo-pat-") || id.startsWith("wipo-tm-")) return "WIPO_IPSTATS";
  if (id.startsWith("climatewatch-") || id.startsWith("cw-")) return "CW";
  if (id.startsWith("unsdg-") || id.startsWith("sdg-")) return "UNSD";
  if (id.startsWith("unhcr-") || id.startsWith("acnur-")) return "UNHCR";
  if (id.startsWith("owid-")) return "OWID";
  if (id.startsWith("github-") || id.startsWith("ghub-")) return "GITHUB";
  if (id.startsWith("peeringdb-")) return "PEERINGDB";
  if (id.startsWith("ticpi-") || id.startsWith("cpi-")) return "TI_CPI";
  // Document layer (scripts/ingest-documents.ts): doc-<provider>-<hash>.
  // MUST precede the bare `gdl-` (Global Data Lab) rule — `gdelt-` starts with `gdl`.
  if (id.startsWith("doc-gdelt-") || id.startsWith("gdelt-")) return "GDELT";
  if (id.startsWith("doc-exa-")) return "EXA";
  if (id.startsWith("doc-rss-")) return "RSS";
  if (id.startsWith("doc-gaz-") || id.startsWith("doc-gazette-")) return "GAZETTE";
  // Signal layer (scripts/bake-signals.ts): sig-<hash>.
  if (id.startsWith("sig-")) return "SIGNAL";
  // Subnational (scripts/ingest-adm1-series-gdl.ts): gdl-<index>-<iso>-<slug>.
  if (id.startsWith("gdl-")) return "GDL";
  if (id.startsWith("exa-") || id.startsWith("news-")) return "EXA";
  // Pilot/citation-integrity institutions. Multi-token prefixes first so they
  // win over any shorter prefix.
  // Specific documents routed to their issuing body (records also live in
  // citations.json; this lets the synchronous drawer resolve them too).
  if (id === "belem-do-para") return "CIDH";          // OAS treaty
  if (id.startsWith("lnet-")) return "IDB";           // BID Lab — LACChain LNET
  if (id.startsWith("lei-14478")) return "CVM";       // BR crypto markets law
  if (id.startsWith("carbon-tracker-")) return "CARBONTRACKER";
  if (id.startsWith("climate-bonds-")) return "CLIMATEBONDS";
  if (id.startsWith("defensoria-pe-")) return "DEFENSORIA_PE";
  if (id.startsWith("minem-pe-")) return "MINEM_PE";
  if (id.startsWith("minjus-arg-") || id.startsWith("minjus-")) return "MINJUS_AR";
  if (id.startsWith("mef-uy-")) return "MEF_UY";
  if (id.startsWith("cred-emdat-") || id.startsWith("emdat-")) return "EMDAT";
  if (id.startsWith("bis-")) return "BIS";
  if (id.startsWith("caf-")) return "CAF";
  if (id.startsWith("cidh-")) return "CIDH";
  if (id.startsWith("cnj-")) return "CNJ";
  if (id.startsWith("conagua-")) return "CONAGUA";
  if (id.startsWith("eiti-")) return "EITI";
  if (id.startsWith("ift-")) return "IFT";
  if (id.startsWith("unodc-")) return "UNODC";
  // Multi-source gap fill.
  if (id.startsWith("climatetrace-")) return "CLIMATE_TRACE";
  if (id.startsWith("pts-")) return "PTS";
  if (id.startsWith("idea-")) return "IDEA";
  if (id.startsWith("ember-")) return "EMBER";
  if (id.startsWith("wid-")) return "WID";
  if (id.startsWith("wjp-")) return "WJP";
  if (id.startsWith("bti-")) return "BTI";
  if (id.startsWith("ibp-")) return "IBP";
  if (id.startsWith("heritage-")) return "HERITAGE";
  if (id.startsWith("rsf-")) return "RSF";
  if (id.startsWith("ogp-")) return "OGP";
  if (id.startsWith("hfi-")) return "HFI";
  if (id.startsWith("vdem-")) return "VDEM";
  if (id.startsWith("pen-")) return "PEN";
  if (id.startsWith("wmo-") || id.startsWith("omm-")) return "WMO";
  if (id.startsWith("nist-")) return "NIST";
  if (id.startsWith("w3c-")) return "W3C";
  if (id.startsWith("aepd-")) return "AEPD";
  if (id.startsWith("agesic-")) return "AGESIC";
  if (id.startsWith("afd-")) return "AFD";
  if (id.startsWith("aladi-")) return "ALADI";
  if (id.startsWith("antaq-")) return "ANTAQ";
  if (id.startsWith("asobancaria-")) return "ASOBANCARIA";
  if (id.startsWith("cade-")) return "CADE";
  if (id.startsWith("ciat-")) return "CIAT";
  if (id.startsWith("chilecompra-")) return "CHILECOMPRA";
  if (id.startsWith("cvm-")) return "CVM";
  if (id.startsWith("deis-")) return "DEIS";
  if (id.startsWith("dgeec-")) return "DGEEC";
  if (id.startsWith("mapbiomas-")) return "MAPBIOMAS";
  if (id.startsWith("oefa-")) return "OEFA";
  if (id.startsWith("sep-")) return "SEP_MX";
  if (id.startsWith("inep-br-") || id.startsWith("inep-")) return "INEP_BR";
  if (id.startsWith("mec-uy-")) return "MEC_UY";
  if (id.startsWith("mec-ar-")) return "MEC_AR";
  if (id.startsWith("sfc-")) return "SFC";
  if (id.startsWith("tcu-")) return "TCU";
  if (id.startsWith("urcdp-")) return "URCDP";
  if (id.startsWith("iwa-")) return "IWA";
  if (id.startsWith("iza-")) return "IZA";
  if (id.startsWith("lancet-")) return "LANCET";
  if (id.startsWith("nejm-")) return "NEJM";
  // Climate-action environmental layers (México por el Clima):
  if (id.startsWith("cckp-")) return "CCKP";
  if (id.startsWith("openaq-")) return "OPENAQ";
  if (id.startsWith("ndgain-") || id.startsWith("nd-gain-")) return "NDGAIN";
  // INEGI/IBGE flagship surveys cited by their own acronym:
  if (id.startsWith("endutih-") || id.startsWith("enoe-") || id.startsWith("enigh-")) return "INEGI";
  if (id.startsWith("pnadc-") || id.startsWith("pnad-")) return "IBGE";
  // Regulation observatory ids (`ARG-cur-…`, `MEX-medio-ambiente-clima-…`) must
  // resolve before the lowercase country-prefix catch-alls below — `MEX-…`
  // lowercases to `mex-…` and would otherwise land in CURATED.
  const regKey = inferRegulationInstrumentKey(citationId);
  if (regKey) return regKey;
  // Ambiguous country-prefix without specific agency (legal docs, decrees, etc.):
  // route to CURATED (rendered as Futuros curated registry) so the URL_root
  // points to /metodologia. The citation row itself carries the actual URL.
  // `mex-lte-2015` → Ley de Transición Energética (legal text);
  // `chl-enl-2023` → Estrategia Nacional de Litio (gov strategy);
  // `altoComisionado-...` → Office of the High Commissioner (ad-hoc forecast input).
  if (id.startsWith("mex-")) return "CURATED";
  if (id.startsWith("chl-")) return "CURATED";
  if (id.startsWith("altocomisionado-")) return "CURATED";
  if (id.startsWith("gov-") || id.startsWith("event-") || id.startsWith("corr-")) return "CURATED";
  // `icr-...` rows are minted by the regulatory observatory (/governance/
  // regulacion); the streamed citations record carries the real title/URL and
  // wins on resolution — this branch only keeps the chip from rendering "?"
  // before that record lands.
  if (id.startsWith("icr-")) return "CURATED";
  // `bench-...` rows are curated peer-pilot benchmarks (e.g. NHS, Rwanda IMCI)
  // and `frontier-...` rows are Futuros frontier-tech aggregates synthesised
  // from multiple primary sources — both belong with CURATED.
  if (id.startsWith("bench-") || id.startsWith("frontier-")) return "CURATED";
  if (id.startsWith("calc-") || id.startsWith("agg-") || id.startsWith("idx-")) return "INTERNAL";
  return "UNKNOWN";
}

/**
 * Regulation observatory instrument ids always start with an uppercase ISO3
 * (`ARG-cur-…`, `MEX-medio-ambiente-clima-…`). Partition verified across all
 * 2,257 baked instruments — no other citation family mints that prefix.
 */
export function inferRegulationInstrumentKey(citationId: string): SourceKey | null {
  const m = /^([A-Z]{3})-/.exec(citationId);
  if (!m) return null;
  const iso = m[1];
  if (!countryByIso(iso) && !extraCountryByIso(iso)) return null;

  const mapped = (instrumentSourceKeys as Record<string, SourceKey>)[citationId];
  if (mapped) return mapped;

  const low = citationId.toLowerCase();
  if (low.includes("-natlex-")) return "NATLEX";
  if (low.includes("-ecolex-")) return "ECOLEX";
  if (low.includes("-faolex-")) return "FAOLEX";
  if (low.includes("-wipo-") || low.includes("-wipolex-")) return "WIPO_LEX";
  if (low.includes("-sherloc-")) return "SHERLOC";
  if (low.includes("-cur-")) return "CURATED_LAW";
  if (low.includes("-const-")) return "CONST";
  if (low.includes("__")) return "BILLS";
  if (low.includes("medio-ambiente-clima")) return "CLIMATE_LAWS";
  if (low.includes("constitucion")) return "CONSTITUTE";
  if (low.includes("innovacion-soberania-tecnologica")) return "AI_GOV";
  if (low.includes("justicia-estado-derecho")) return "AI_GOV";
  return "CURATED_LAW";
}

export function sourceFor(citationId: string): SourceMeta {
  return metaForKey(inferSourceKey(citationId));
}

/**
 * Resolve a source key to its metadata across BOTH registries, never undefined.
 *
 * Gap-source keys live in GAP_SOURCE_REGISTRY, not in the SourceKey union, so a
 * bare `SOURCE_REGISTRY[key]` index returns undefined for them and every caller
 * that then reads `.acronym` throws. Route all lookups through here.
 */
export function metaForKey(key: SourceKey): SourceMeta {
  return lookupSourceMeta(key) ?? SOURCE_REGISTRY.UNKNOWN;
}

/** Same lookup without the UNKNOWN fallback — for callers that must distinguish
 *  "registered nowhere" from "registered as the unknown bucket". */
export function lookupSourceMeta(key: SourceKey): SourceMeta | undefined {
  return SOURCE_REGISTRY[key] ?? GAP_SOURCE_REGISTRY[key];
}

/** Generic registry buckets whose acronym ("Futuros", "calc", "?") names the
 *  pipeline, not the actual publisher — chips prefer the resolved record. */
export function isGenericSourceKey(key: SourceKey): boolean {
  return key === "CURATED" || key === "INTERNAL" || key === "UNKNOWN";
}

/**
 * Is this citation from OUTSIDE the Futuros corpus?
 *
 * External facts (web_search / fetch_url) are namespaced `web-…` at ingestion,
 * and that prefix is the only carrier of the flag that survives registration —
 * the registry record itself keeps no `external` boolean. Every surface that
 * draws the in-corpus / out-of-corpus distinction (the gold citation marker,
 * the provenance legend, chat's source list) must test it identically, so the
 * predicate lives here instead of being re-inlined per component.
 */
export function isExternalCitationId(citationId: string): boolean {
  return citationId.startsWith("web-");
}

/** Short display form of a record's `source`: first segment before "·", "(" or
 *  ",", trimmed, clipped to the same 22 chars the external chip path uses. */
export function shortSourceLabel(source: string): string {
  return source.split(/[·(,]/)[0].trim().slice(0, 22);
}

/**
 * Visible chip label for an internal (non `web-`) citation id. Specific
 * buckets keep their stable acronym ([WB], [FMI]…) so labels never churn;
 * generic buckets (CURATED / INTERNAL / UNKNOWN) defer to the resolved
 * record's real publisher when one exists — a frontier-* row carries
 * "TeleGeography Submarine Cable Map 2025", not "Futuros". Pass the RESOLVED
 * record's `source` (never a synthetic fallback's, which is just the bucket's
 * full name) as `resolvedSource`; without one, the bucket acronym stands
 * (UNKNOWN's is "?").
 */
export function internalChipLabel(citationId: string, resolvedSource?: string | null): string {
  const key = inferSourceKey(citationId);
  if (isGenericSourceKey(key) && resolvedSource?.trim()) {
    return shortSourceLabel(resolvedSource);
  }
  return metaForKey(key).acronym;
}

export function deepLinkFor(citationId: string): string {
  const meta = sourceFor(citationId);
  if (meta.url_template) return meta.url_template(citationId);
  return meta.url_root;
}

/**
 * Build a Citation purely from a citation id via the source registry — no file
 * load, no in-memory record needed. Lets any chip whose id resolves to a known
 * institution deep-link to that source even when the full citations.json record
 * isn't registered on the current page (matches the drawer's sync-fallback
 * design). Returns null only when the id resolves to no real source (UNKNOWN).
 */
export function syntheticCitation(citationId: string): Citation | null {
  const key = inferSourceKey(citationId);
  if (key === "UNKNOWN") return null;
  const meta = metaForKey(key);
  const year = extractYear(citationId);
  return {
    id: citationId,
    source: meta.full,
    title: meta.full,
    url: deepLinkFor(citationId),
    retrieved_at: "",
    ...(year ? { year } : {}),
  };
}

export function extractYear(citationId: string): number | undefined {
  const m = citationId.match(/-(\d{4})(?:[-_]|$)/);
  return m ? Number(m[1]) : undefined;
}

export function extractGeography(citationId: string): string | undefined {
  // Common pattern: prefix-...-<iso3>(-year)?
  const m = citationId.match(/-([a-z]{3})(?:-\d{4})?$/i);
  if (!m) return undefined;
  const code = m[1].toUpperCase();
  const known = new Set([
    "ARG","BLZ","BOL","BRA","CHL","COL","CRI","CUB","DOM","ECU","SLV","GTM","GUY","HTI","HND",
    "JAM","MEX","NIC","PAN","PRY","PER","SUR","TTO","URY","VEN","USA","CAN",
    "WORLD","LATAM","OECD",
  ]);
  return known.has(code) ? code : undefined;
}
