/**
 * Curated Data360 indicator slices — five adapters over one keyless engine.
 *
 * Every code below was probed live against the 25 Futuros geos on 2026-08-17
 * (see scripts/sources/gap/data360.ts for the transport and its gotchas), and
 * every label/unit is the publisher's own, read from
 * `/data360/portal/v1/metadata?type=indicator&id={code}` — not inferred from the
 * code string. Yale EPI is the one exception: Data360 carries no metadata record
 * for its codes, so the names come from the publisher's own per-indicator pages
 * (`https://epi.yale.edu/measure/2024/{CODE}`), fetched and checked one by one.
 *
 * DELIBERATE OMISSIONS — Futuros already ships these from another source, and a
 * second copy of the same number under a different chip is noise, not coverage:
 *   • internet users (`it_net_user_zs` WDI, `cepal_internet_users`, `owid_internet_users`)
 *   • mobile / fixed-broadband subscriptions (`it_cel_sets_p2`, `it_net_bbnd_p2`)
 *   • households with internet (`cepal_hogares_internet`)
 *   • access to electricity, total (`eg_elc_accs_zs`, `unsdg_electricity_access`)
 *   • renewable share of final consumption (`eg_fec_rnew_zs`)
 * What IS taken from those same families is the cut nobody else gives us: the
 * gender and rural/urban splits of internet use, network-generation coverage,
 * affordability as a share of GNI per capita, rural electrification, and
 * learning POVERTY (which is not the same statistic as learning outcomes).
 * HCI+ LAYS/HLOS (`hd_hci_lays`, `hd_hci_hlos`) now come from Data360 WB_HCIP
 * (2025 edition) — the WDI HD.HCI.* mirror froze at the 2020 vintage.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, parseCsv, toSeries, unzipFindCsv,
} from "../lib";
import { makeData360Adapter, type Data360Spec } from "./data360";

type Bare = Omit<IndicatorSpec, "source_url">;

const itu = (o: Omit<Bare, "source_key" | "source_name">): Bare => ({
  ...o,
  source_key: "ITU_DH",
  source_name: "UIT · DataHub (vía Banco Mundial Data360)",
});
const wb = (db: string, name: string) => (o: Omit<Bare, "source_key" | "source_name">): Bare => ({
  ...o,
  source_key: db,
  source_name: name,
});
const gtmi = wb("WB_GTMI", "Banco Mundial · GovTech Maturity Index");
const spi = wb("WB_SPI", "Banco Mundial · Statistical Performance Indicators");
const rise = wb("WB_RISE", "Banco Mundial · RISE (Regulatory Indicators for Sustainable Energy)");
const se4all = wb("WB_SE4ALL", "Banco Mundial · Sustainable Energy for All");
const lpi = wb("WB_LPI", "Banco Mundial · Logistics Performance Index");
const wits = wb("WB_WITS", "Banco Mundial · WITS (World Integrated Trade Solution)");
const edstats = wb("WB_EDSTATS", "Banco Mundial · EdStats");
const hcip = wb("WB", "Banco Mundial · Human Capital Index+ (Data360 WB_HCIP)");
const boost = wb("WB_BOOST", "Banco Mundial · BOOST (gasto público ejecutado)");
const findex = wb("WB_FINDEX", "Banco Mundial · Global Findex");
const aspire = wb("WB_ASPIRE", "Banco Mundial · ASPIRE (protección social)");
const epi = (o: Omit<Bare, "source_key" | "source_name">): Bare => ({
  ...o,
  source_key: "YALE_EPI",
  source_name: "Yale · Environmental Performance Index",
});

// ─── ITU DataHub — the connectivity cuts Futuros did not have ────────────────
// Licence: CC BY-NC-SA 3.0 IGO (non-commercial; same posture as the wired WHO GHO).

const ITU_SPECS: Data360Spec[] = [
  {
    database: "ITU_DH", indicator: "MOB_COV_3G",
    spec: itu({
      id: "itu_mobile_coverage_3g", label_es: "Cobertura de red móvil 3G o superior",
      label_en: "Population covered by at least a 3G mobile network", unit: "% población",
      good_direction: "up", pillars: ["infraestructura"], citation_prefix: "itud-cov3g",
    }),
  },
  {
    database: "ITU_DH", indicator: "MOB_COV_4G",
    spec: itu({
      id: "itu_mobile_coverage_4g", label_es: "Cobertura de red móvil 4G o superior",
      label_en: "Population covered by at least a 4G mobile network", unit: "% población",
      good_direction: "up", pillars: ["infraestructura"], citation_prefix: "itud-cov4g",
    }),
  },
  {
    database: "ITU_DH", indicator: "MOB_COV_5G",
    spec: itu({
      id: "itu_mobile_coverage_5g", label_es: "Cobertura de red móvil 5G",
      label_en: "Population covered by at least a 5G mobile network", unit: "% población",
      good_direction: "up", pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
      citation_prefix: "itud-cov5g",
    }),
  },
  {
    database: "ITU_DH", indicator: "PRI_DO_MOB",
    unitMeasure: ["PT_GNI_PS"],
    spec: itu({
      id: "itu_price_mobile_data_basket",
      label_es: "Precio de la canasta de datos móviles (banda ancha de entrada)",
      label_en: "Price of a data-only mobile broadband basket",
      unit: "% del INB per cápita", good_direction: "down",
      pillars: ["infraestructura", "cohesion-social-inclusion"], citation_prefix: "itud-pricemob",
    }),
  },
  {
    database: "ITU_DH", indicator: "PRI_FIX_BB_5G",
    unitMeasure: ["PT_GNI_PS"],
    spec: itu({
      id: "itu_price_fixed_broadband_basket",
      label_es: "Precio de la canasta de banda ancha fija (5 GB)",
      label_en: "Price of a 5GB fixed-broadband basket",
      unit: "% del INB per cápita", good_direction: "down",
      pillars: ["infraestructura", "cohesion-social-inclusion"], citation_prefix: "itud-pricefix",
    }),
  },
  {
    database: "ITU_DH", indicator: "INT_BAND_PER_USR",
    spec: itu({
      id: "itu_intl_bandwidth_per_user",
      label_es: "Ancho de banda internacional por usuario de internet",
      label_en: "International bandwidth usage per internet user", unit: "kbit/s",
      good_direction: "up", pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
      citation_prefix: "itud-bwuser",
    }),
  },
  {
    database: "ITU_DH", indicator: "IT_HH_COMP",
    spec: itu({
      id: "itu_households_with_computer", label_es: "Hogares con computadora",
      label_en: "Households with a computer", unit: "% de hogares", good_direction: "up",
      pillars: ["infraestructura", "educacion"], citation_prefix: "itud-hhcomp",
    }),
  },
  // The digital divide cuts — same ITU indicator, different dimension member.
  {
    database: "ITU_DH", indicator: "IT_NET_USER", dims: { SEX: ["F"] },
    spec: itu({
      id: "itu_internet_users_female", label_es: "Mujeres que usan internet",
      label_en: "Female individuals using the internet", unit: "% de mujeres",
      good_direction: "up", pillars: ["cohesion-social-inclusion", "infraestructura"],
      citation_prefix: "itud-netuserf",
    }),
  },
  {
    database: "ITU_DH", indicator: "IT_NET_USER", dims: { SEX: ["M"] },
    spec: itu({
      id: "itu_internet_users_male", label_es: "Hombres que usan internet",
      label_en: "Male individuals using the internet", unit: "% de hombres",
      good_direction: "up", pillars: ["cohesion-social-inclusion"],
      citation_prefix: "itud-netuserm",
    }),
  },
  {
    database: "ITU_DH", indicator: "IT_NET_USER", dims: { URBANISATION: ["RUR"] },
    spec: itu({
      id: "itu_internet_users_rural", label_es: "Población rural que usa internet",
      label_en: "Rural individuals using the internet", unit: "% población rural",
      good_direction: "up", pillars: ["cohesion-social-inclusion", "infraestructura"],
      citation_prefix: "itud-netuserrur",
    }),
  },
  {
    database: "ITU_DH", indicator: "IT_NET_USER", dims: { URBANISATION: ["URB"] },
    spec: itu({
      id: "itu_internet_users_urban", label_es: "Población urbana que usa internet",
      label_en: "Urban individuals using the internet", unit: "% población urbana",
      good_direction: "up", pillars: ["cohesion-social-inclusion", "infraestructura"],
      citation_prefix: "itud-netuserurb",
    }),
  },
];

// ─── GovTech, statistical capacity and legal identity ────────────────────────

const GOV_SPECS: Data360Spec[] = [
  {
    database: "WB_GTMI", indicator: "GT_GTMI_OVRL",
    spec: gtmi({
      id: "gtmi_overall", label_es: "Índice de Madurez GovTech (GTMI)",
      label_en: "GovTech Maturity Index (GTMI), overall score", unit: "índice 0-1",
      good_direction: "up", pillars: ["gobernanza-democratica", "innovacion-soberania-tecnologica"],
      citation_prefix: "gtmi-overall",
    }),
  },
  {
    database: "WB_GTMI", indicator: "GT_GTMI_CGSI",
    spec: gtmi({
      id: "gtmi_core_gov_systems", label_es: "GovTech · sistemas centrales de gobierno",
      label_en: "GovTech Maturity Index: Core Government Systems", unit: "índice 0-1",
      good_direction: "up", pillars: ["gobernanza-democratica"], citation_prefix: "gtmi-cgsi",
    }),
  },
  {
    database: "WB_GTMI", indicator: "GT_GTMI_PSDI",
    spec: gtmi({
      id: "gtmi_public_service_delivery", label_es: "GovTech · prestación de servicios públicos digitales",
      label_en: "GovTech Maturity Index: Public Service Delivery", unit: "índice 0-1",
      good_direction: "up", pillars: ["gobernanza-democratica", "infraestructura"],
      citation_prefix: "gtmi-psdi",
    }),
  },
  {
    database: "WB_GTMI", indicator: "GT_GTMI_DCEI",
    spec: gtmi({
      id: "gtmi_digital_citizen_engagement", label_es: "GovTech · participación ciudadana digital",
      label_en: "GovTech Maturity Index: Digital Citizen Engagement", unit: "índice 0-1",
      good_direction: "up", pillars: ["gobernanza-democratica"], citation_prefix: "gtmi-dcei",
    }),
  },
  {
    database: "WB_GTMI", indicator: "GT_GTMI_GTEI",
    spec: gtmi({
      id: "gtmi_enablers", label_es: "GovTech · facilitadores (estrategia, normas, capacidades)",
      label_en: "GovTech Maturity Index: GovTech Enablers", unit: "índice 0-1",
      good_direction: "up", pillars: ["gobernanza-democratica", "innovacion-soberania-tecnologica"],
      citation_prefix: "gtmi-gtei",
    }),
  },
  {
    database: "WB_SPI", indicator: "SPI_INDEX",
    spec: spi({
      id: "spi_overall", label_es: "Índice de Desempeño Estadístico (SPI)",
      label_en: "Statistical Performance Indicators (SPI), overall index", unit: "índice 0-100",
      good_direction: "up", pillars: ["gobernanza-democratica"], citation_prefix: "spi-overall",
    }),
  },
  {
    database: "WB_SPI", indicator: "SPI_INDEX_PIL1",
    spec: spi({
      id: "spi_pillar_data_use", label_es: "SPI · uso de los datos",
      label_en: "SPI pillar 1: data use", unit: "índice 0-100", good_direction: "up",
      pillars: ["gobernanza-democratica"], citation_prefix: "spi-pil1",
    }),
  },
  {
    database: "WB_SPI", indicator: "SPI_INDEX_PIL2",
    spec: spi({
      id: "spi_pillar_data_services", label_es: "SPI · servicios de datos",
      label_en: "SPI pillar 2: data services", unit: "índice 0-100", good_direction: "up",
      pillars: ["gobernanza-democratica"], citation_prefix: "spi-pil2",
    }),
  },
  {
    database: "WB_SPI", indicator: "SPI_INDEX_PIL3",
    spec: spi({
      id: "spi_pillar_data_products", label_es: "SPI · productos de datos",
      label_en: "SPI pillar 3: data products", unit: "índice 0-100", good_direction: "up",
      pillars: ["gobernanza-democratica"], citation_prefix: "spi-pil3",
    }),
  },
  {
    database: "WB_SPI", indicator: "SPI_INDEX_PIL4",
    spec: spi({
      id: "spi_pillar_data_sources", label_es: "SPI · fuentes de datos",
      label_en: "SPI pillar 4: data sources", unit: "índice 0-100", good_direction: "up",
      pillars: ["gobernanza-democratica"], citation_prefix: "spi-pil4",
    }),
  },
  {
    database: "WB_SPI", indicator: "SPI_INDEX_PIL5",
    spec: spi({
      id: "spi_pillar_data_infrastructure", label_es: "SPI · infraestructura de datos",
      label_en: "SPI pillar 5: data infrastructure", unit: "índice 0-100", good_direction: "up",
      pillars: ["gobernanza-democratica", "infraestructura"], citation_prefix: "spi-pil5",
    }),
  },
  // WB_ID4D birth registration is NOT ingested: the Data360 slice carries 450
  // total-sex rows for our geos and exactly 5 of them have a value, so no
  // country reaches the two-observation floor. The indicator is real and
  // important (SDG 16.9) — the route to it is UNICEF/MICS, not Data360.
];

// ─── Energy regulation, energy access, logistics and trade policy ────────────

const INFRA_SPECS: Data360Spec[] = [
  {
    database: "WB_RISE", indicator: "WB_RISE_RE_ALL",
    spec: rise({
      id: "rise_renewable_energy_score", label_es: "Marco regulatorio de energías renovables (RISE)",
      label_en: "RISE renewable energy score", unit: "puntaje 0-100", good_direction: "up",
      pillars: ["medio-ambiente-clima", "infraestructura"], citation_prefix: "rise-re",
    }),
  },
  {
    database: "WB_RISE", indicator: "WB_RISE_EE_ALL",
    spec: rise({
      id: "rise_energy_efficiency_score", label_es: "Marco regulatorio de eficiencia energética (RISE)",
      label_en: "RISE energy efficiency score", unit: "puntaje 0-100", good_direction: "up",
      pillars: ["medio-ambiente-clima", "infraestructura"], citation_prefix: "rise-ee",
    }),
  },
  {
    database: "WB_SE4ALL", indicator: "WB_SE4ALL_EG_ACS_ELEC", dims: { URBANISATION: ["RUR"] },
    spec: se4all({
      id: "se4all_electricity_access_rural", label_es: "Acceso rural a la electricidad",
      label_en: "Access to electricity, rural population", unit: "% población rural",
      good_direction: "up", pillars: ["infraestructura", "cohesion-social-inclusion"],
      citation_prefix: "se4all-elecrur",
    }),
  },
  {
    // Stale vs UNSD EG_EGY_PRIM (SDG 7.3.1, MJ/US$ PPA 2021 tip 2023). Kept so
    // a Data360 re-run does not invent a second id; tip-year merge prefers UNSD.
    database: "WB_SE4ALL", indicator: "WB_SE4ALL_EG_INT_LVL",
    spec: se4all({
      id: "se4all_energy_intensity", label_es: "Intensidad energética de la energía primaria",
      label_en: "Energy intensity level of primary energy", unit: "MJ/US$ PPA 2017",
      good_direction: "down", pillars: ["medio-ambiente-clima", "trabajo-economia"],
      citation_prefix: "se4all-intensity",
    }),
  },
  {
    database: "WB_SE4ALL", indicator: "WB_SE4ALL_EG_EGY_CLEAN",
    spec: se4all({
      id: "se4all_clean_cooking_access", label_es: "Acceso a combustibles y tecnologías limpias para cocinar",
      label_en: "Access to clean fuels and technologies for cooking", unit: "% población",
      good_direction: "up", pillars: ["salud", "medio-ambiente-clima"],
      citation_prefix: "se4all-cleancook",
    }),
  },
  // LPI publishes score, rank and confidence bounds inside ONE indicator code;
  // COMP_BREAKDOWN_2 selects the score, COMP_BREAKDOWN_1 the dimension.
  {
    database: "WB_LPI", indicator: "LPI_OVR",
    dims: { COMP_BREAKDOWN_1: ["_T"], COMP_BREAKDOWN_2: ["WB_LPI_SC"] },
    spec: lpi({
      id: "lpi_overall_score", label_es: "Índice de Desempeño Logístico (LPI)",
      label_en: "Logistics Performance Index, overall score", unit: "puntaje 1-5",
      good_direction: "up", pillars: ["infraestructura", "trabajo-economia"],
      citation_prefix: "lpi-overall",
    }),
  },
  {
    database: "WB_LPI", indicator: "LPI_OVR",
    dims: { COMP_BREAKDOWN_1: ["WB_LPI_CTMS"], COMP_BREAKDOWN_2: ["WB_LPI_SC"] },
    spec: lpi({
      id: "lpi_customs_score", label_es: "LPI · eficiencia aduanera y de frontera",
      label_en: "LPI: customs and border management efficiency", unit: "puntaje 1-5",
      good_direction: "up", pillars: ["infraestructura", "trabajo-economia"],
      citation_prefix: "lpi-customs",
    }),
  },
  {
    database: "WB_LPI", indicator: "LPI_OVR",
    dims: { COMP_BREAKDOWN_1: ["WB_LPI_INF"], COMP_BREAKDOWN_2: ["WB_LPI_SC"] },
    spec: lpi({
      id: "lpi_infrastructure_score", label_es: "LPI · calidad de la infraestructura de transporte",
      label_en: "LPI: quality of trade and transport infrastructure", unit: "puntaje 1-5",
      good_direction: "up", pillars: ["infraestructura"], citation_prefix: "lpi-infra",
    }),
  },
  {
    database: "WB_LPI", indicator: "LPI_OVR",
    dims: { COMP_BREAKDOWN_1: ["WB_LPI_TML"], COMP_BREAKDOWN_2: ["WB_LPI_SC"] },
    spec: lpi({
      id: "lpi_timeliness_score", label_es: "LPI · puntualidad de los envíos",
      label_en: "LPI: timeliness of shipments", unit: "puntaje 1-5", good_direction: "up",
      pillars: ["infraestructura", "trabajo-economia"], citation_prefix: "lpi-timeliness",
    }),
  },
  {
    database: "WB_WITS", indicator: "WB_WITS_MFN_WGHTD_AVRG",
    spec: wits({
      id: "wits_mfn_weighted_tariff", label_es: "Arancel NMF promedio ponderado por comercio",
      label_en: "MFN weighted average tariff", unit: "%", good_direction: "neutral",
      pillars: ["trabajo-economia"], citation_prefix: "wits-mfnwavg",
    }),
  },
  {
    database: "WB_WITS", indicator: "WB_WITS_NDX_XPRT_MKT_PNRTTN",
    spec: wits({
      id: "wits_export_market_penetration", label_es: "Índice de penetración de mercados de exportación",
      label_en: "Index of export market penetration", unit: "índice 0-100", good_direction: "up",
      pillars: ["trabajo-economia"], citation_prefix: "wits-xmktpen",
    }),
  },
  {
    database: "WB_WITS", indicator: "WB_WITS_HH_MKT_CNCNTRTN_NDX",
    spec: wits({
      id: "wits_market_concentration_hhi", label_es: "Concentración de mercados de comercio (índice HH)",
      label_en: "Herfindahl-Hirschman trade market concentration index", unit: "índice 0-1",
      good_direction: "down", pillars: ["trabajo-economia"], citation_prefix: "wits-hhi",
    }),
  },
];

// ─── Learning poverty, HCI+, and social-protection reach ─────────────────────
//
// School life expectancy (formerly WB_EDSTATS_SE_SCH_LIFE) moved to UNESCO UIS
// SLE.1T8 in adapters.ts — EdStats lagged UIS by 1–3 years for most LAC geos.
// HCI+ (WB_HCIP) replaces the frozen WDI HD.HCI.LAYS / HD.HCI.HLOS 2020 mirror.

const SOCIAL_SPECS: Data360Spec[] = [
  {
    database: "WB_EDSTATS", indicator: "WB_EDSTATS_SE_LPV_PRIM",
    spec: edstats({
      id: "edstats_learning_poverty",
      label_es: "Pobreza de aprendizajes (10 años sin comprensión lectora mínima)",
      label_en: "Learning poverty: share of 10-year-olds below minimum reading proficiency",
      unit: "%", good_direction: "down", pillars: ["educacion"], citation_prefix: "edstat-lpv",
    }),
  },
  {
    database: "WB_EDSTATS", indicator: "WB_EDSTATS_SE_LPV_PRIM_LD",
    spec: edstats({
      id: "edstats_learning_deprivation",
      label_es: "Privación de aprendizajes (por debajo del mínimo, escolarizados)",
      label_en: "Learning deprivation: pupils below minimum reading proficiency",
      unit: "%", good_direction: "down", pillars: ["educacion"], citation_prefix: "edstat-lpvld",
    }),
  },
  {
    database: "WB_HCIP", indicator: "HD_HCIP_LAYS",
    startYear: 2010,
    spec: hcip({
      id: "hd_hci_lays",
      label_es: "Años de escolaridad ajustados por aprendizaje",
      label_en: "Learning-Adjusted Years of School",
      unit: "años", good_direction: "up",
      pillars: ["educacion"], citation_prefix: "wb-hd-hci-lays",
    }),
  },
  {
    database: "WB_HCIP", indicator: "HD_HCIP_HLOS",
    startYear: 2010,
    spec: hcip({
      id: "hd_hci_hlos",
      label_es: "Resultados de aprendizaje armonizados (HLOS)",
      label_en: "Harmonized Learning Outcomes",
      unit: "puntaje 300–625", good_direction: "up",
      pillars: ["educacion"], citation_prefix: "wb-hd-hci-hlos",
    }),
  },
  {
    database: "WB_ASPIRE", indicator: "SPL_POP_NPRG",
    spec: aspire({
      id: "aspire_population_no_program",
      label_es: "Población sin ningún programa de protección social o empleo",
      label_en: "Population not participating in any social protection or labor program",
      unit: "% población", good_direction: "down",
      pillars: ["cohesion-social-inclusion", "trabajo-economia"], citation_prefix: "aspire-nonprg",
    }),
  },
];

// ─── BOOST — executed public spending by COFOG function ──────────────────────
//
// The only cross-country, line-item-derived budget series open to us: 21 geos,
// 2006-2023. Two dimensions decide what a row means and BOTH are mandatory —
// `COMP_BREAKDOWN_1` is the budget stage and `UNIT_MEASURE` is either XDC
// (local currency, not comparable across countries) or PT_EXP ("Percentage of
// expenditure"). Codelist CL_WB_BOOST_BUDGET_PARAM (read 2026-10-15 from
// /data360/portal/v1/dimensions?database_id=WB_BOOST&indicator_id=WB_BOOST_EXP_FUNC_EDU):
//   WB_BOOST_BUDGET_PARAM_1 = "Confirmation: Approved"
//   WB_BOOST_BUDGET_PARAM_2 = "Confirmation: Executed"
// We pin PARAM_2 explicitly — EXECUTED as a share of total expenditure. PARAM_1
// carries a 2023 tip for CRI/HND/PER, but that is the approved budget, not
// execution; shipping it under an "ejecutado" label would be a false vintage.
//
// Only functions whose publisher-supplied name we could actually resolve are
// listed. WB_BOOST_EXP_FUNC_{JUD,TRA,ENE,AGR,WAT_SAN,ROA} return no metadata
// record from either endpoint, so they stay out rather than ship a guessed label.

const BOOST_FUNCTIONS: Array<{ code: string; id: string; es: string; en: string; pillars: string[] }> = [
  { code: "WB_BOOST_EXP_FUNC_EDU", id: "boost_spending_education", es: "Gasto público ejecutado en educación", en: "Executed public spending on education (COFOG 709)", pillars: ["educacion"] },
  { code: "WB_BOOST_EXP_FUNC_HEA", id: "boost_spending_health", es: "Gasto público ejecutado en salud", en: "Executed public spending on health (COFOG 707)", pillars: ["salud"] },
  { code: "WB_BOOST_EXP_FUNC_SOC_PRO", id: "boost_spending_social_protection", es: "Gasto público ejecutado en protección social", en: "Executed public spending on social protection (COFOG 710)", pillars: ["cohesion-social-inclusion"] },
  { code: "WB_BOOST_EXP_FUNC_PUB_ORD_SAF", id: "boost_spending_public_order", es: "Gasto público ejecutado en orden público y seguridad", en: "Executed public spending on public order and safety (COFOG 703)", pillars: ["seguridad", "justicia-estado-derecho"] },
  { code: "WB_BOOST_EXP_FUNC_ENV_PRO", id: "boost_spending_environment", es: "Gasto público ejecutado en protección ambiental", en: "Executed public spending on environmental protection (COFOG 705)", pillars: ["medio-ambiente-clima"] },
  { code: "WB_BOOST_EXP_FUNC_GEN_PUB_SER", id: "boost_spending_general_services", es: "Gasto público ejecutado en servicios públicos generales", en: "Executed public spending on general public services (COFOG 701)", pillars: ["gobernanza-democratica"] },
  { code: "WB_BOOST_EXP_FUNC_HOU", id: "boost_spending_housing", es: "Gasto público ejecutado en vivienda", en: "Executed public spending on housing (COFOG 706)", pillars: ["infraestructura", "cohesion-social-inclusion"] },
  { code: "WB_BOOST_EXP_ECON_CAP_EXP", id: "boost_spending_capital", es: "Gasto de capital ejecutado", en: "Executed capital expenditure", pillars: ["infraestructura", "trabajo-economia"] },
  { code: "WB_BOOST_EXP_ECON_INT_DEB", id: "boost_spending_debt_interest", es: "Intereses de la deuda ejecutados", en: "Executed interest on debt", pillars: ["trabajo-economia"] },
];

const BOOST_SPECS: Data360Spec[] = BOOST_FUNCTIONS.map((f) => ({
  database: "WB_BOOST",
  indicator: f.code,
  dims: { COMP_BREAKDOWN_1: ["WB_BOOST_BUDGET_PARAM_2"] },
  unitMeasure: ["PT_EXP"],
  startYear: 2006,
  spec: boost({
    id: f.id, label_es: f.es, label_en: f.en, unit: "% del gasto total",
    good_direction: "neutral", pillars: f.pillars,
    citation_prefix: `boost-${f.id.replace(/^boost_spending_/, "").replace(/_/g, "-")}`,
  }),
}));

// ─── Global Findex — financial inclusion, with the equity cuts ───────────────
//
// Findex's base population is `AGE = Y_GE15` (adults 15+); there is NO `_T`
// member on AGE, so the engine's all-total default would drop every row. Every
// spec below therefore pins AGE explicitly. Triennial survey (2011, 2014, 2017,
// 2021, 2024) across 22 of our 25 geos.

const FINDEX_AGE = { AGE: ["Y_GE15"] };

const FINDEX_SPECS: Data360Spec[] = [
  {
    database: "WB_FINDEX", indicator: "WB_FINDEX_ACCOUNT_T_D", dims: FINDEX_AGE, startYear: 2011,
    spec: findex({
      id: "findex_account_ownership", label_es: "Titularidad de una cuenta financiera (15+)",
      label_en: "Account ownership (age 15+)", unit: "% de adultos", good_direction: "up",
      pillars: ["cohesion-social-inclusion", "trabajo-economia"], citation_prefix: "findex-account",
    }),
  },
  {
    database: "WB_FINDEX", indicator: "WB_FINDEX_ACCOUNT_T_D",
    dims: { ...FINDEX_AGE, SEX: ["F"] }, startYear: 2011,
    spec: findex({
      id: "findex_account_ownership_female", label_es: "Titularidad de una cuenta financiera · mujeres",
      label_en: "Account ownership, women (age 15+)", unit: "% de mujeres adultas",
      good_direction: "up", pillars: ["cohesion-social-inclusion"], citation_prefix: "findex-accountf",
    }),
  },
  {
    database: "WB_FINDEX", indicator: "WB_FINDEX_ACCOUNT_T_D",
    dims: { ...FINDEX_AGE, COMP_BREAKDOWN_1: ["INCOME_Q1T2"] }, startYear: 2011,
    spec: findex({
      id: "findex_account_ownership_poorest40",
      label_es: "Titularidad de una cuenta financiera · 40% más pobre",
      label_en: "Account ownership, poorest 40% (age 15+)", unit: "% de adultos",
      good_direction: "up", pillars: ["cohesion-social-inclusion"], citation_prefix: "findex-accountq12",
    }),
  },
  // The rural cut of account ownership is NOT ingested: Findex publishes the
  // URBANISATION=RUR breakdown for no LAC country in the current release, so the
  // spec would only ever log a skip. The income and sex cuts above are populated.
  {
    database: "WB_FINDEX", indicator: "WB_FINDEX_FIN17A", dims: FINDEX_AGE, startYear: 2011,
    spec: findex({
      id: "findex_saved_at_financial_institution",
      label_es: "Ahorró en una institución financiera formal",
      label_en: "Saved at a bank or similar financial institution", unit: "% de adultos",
      good_direction: "up", pillars: ["trabajo-economia", "cohesion-social-inclusion"],
      citation_prefix: "findex-saved",
    }),
  },
  {
    database: "WB_FINDEX", indicator: "WB_FINDEX_FIN22A", dims: FINDEX_AGE, startYear: 2011,
    spec: findex({
      id: "findex_borrowed_from_institution",
      label_es: "Tomó crédito de una institución financiera formal o tarjeta",
      label_en: "Borrowed from a bank or similar financial institution", unit: "% de adultos",
      good_direction: "up", pillars: ["trabajo-economia"], citation_prefix: "findex-borrowed",
    }),
  },
  {
    database: "WB_FINDEX", indicator: "WB_FINDEX_FIN24AN", dims: FINDEX_AGE, startYear: 2011,
    spec: findex({
      id: "findex_no_emergency_funds",
      label_es: "No podría reunir fondos de emergencia en 30 días",
      label_en: "Not possible to come up with emergency funds in 30 days", unit: "% de adultos",
      good_direction: "down", pillars: ["cohesion-social-inclusion", "trabajo-economia"],
      citation_prefix: "findex-noemergency",
    }),
  },
  {
    database: "WB_FINDEX", indicator: "WB_FINDEX_FIN2_T_D", dims: FINDEX_AGE, startYear: 2011,
    spec: findex({
      id: "findex_used_debit_card", label_es: "Usó una tarjeta de débito para pagar",
      label_en: "Used a debit card", unit: "% de adultos", good_direction: "up",
      pillars: ["trabajo-economia", "innovacion-soberania-tecnologica"], citation_prefix: "findex-debit",
    }),
  },
  {
    database: "WB_FINDEX", indicator: "WB_FINDEX_FIN10", dims: FINDEX_AGE, startYear: 2011,
    spec: findex({
      id: "findex_owns_credit_card", label_es: "Posee una tarjeta de crédito",
      label_en: "Owns a credit card", unit: "% de adultos", good_direction: "up",
      pillars: ["trabajo-economia"], citation_prefix: "findex-credit",
    }),
  },
  {
    database: "WB_FINDEX", indicator: "WB_FINDEX_FIN30", dims: FINDEX_AGE, startYear: 2011,
    spec: findex({
      id: "findex_made_utility_payment", label_es: "Pagó servicios públicos (agua, luz, basura)",
      label_en: "Made a utility payment", unit: "% de adultos", good_direction: "neutral",
      pillars: ["trabajo-economia", "infraestructura"], citation_prefix: "findex-utility",
    }),
  },
];

// ─── Yale Environmental Performance Index ────────────────────────────────────
// 25 geos × 30 years (1995-2024). Names verified against epi.yale.edu/measure/2024/{CODE}.

// The headline EPI codes (YALE_EPI_EPI, _HLT, _ECO, _AIR, _H2O, _CCH…) carry ONLY
// the current 2024 edition in Data360 — one row per country, which never reaches
// the platform's two-observation floor. The COMPONENT indicators do carry the
// recalculated 1995-2024 panel, so those are what is ingested. Every name below
// is Yale's own, read from https://epi.yale.edu/measure/2024/{CODE}.
//
// EPI normalises every component to 0-100 against the observed performance
// frontier, so a HIGHER score is always better even where the underlying
// quantity is a harm (an "exposure" component scores 100 at least exposure).
// Labels therefore say "puntaje" so the direction cannot be misread.
const EPI_CODES: Array<{
  code: string; id: string; es: string; en: string; pillars: string[];
}> = [
  { code: "YALE_EPI_HPE", id: "epi_pm25_exposure_score", es: "EPI · exposición a PM2,5 antropogénico (puntaje)", en: "EPI: anthropogenic PM2.5 exposure (score)", pillars: ["salud", "medio-ambiente-clima"] },
  { code: "YALE_EPI_OZD", id: "epi_ozone_exposure_score", es: "EPI · exposición al ozono (puntaje)", en: "EPI: ozone exposure (score)", pillars: ["salud", "medio-ambiente-clima"] },
  { code: "YALE_EPI_NOD", id: "epi_no2_exposure_score", es: "EPI · exposición a NO2 (puntaje)", en: "EPI: NO2 exposure (score)", pillars: ["salud", "medio-ambiente-clima"] },
  { code: "YALE_EPI_SOE", id: "epi_so2_exposure_score", es: "EPI · exposición a SO2 (puntaje)", en: "EPI: SO2 exposure (score)", pillars: ["salud", "medio-ambiente-clima"] },
  { code: "YALE_EPI_LED", id: "epi_lead_exposure_score", es: "EPI · exposición al plomo (puntaje)", en: "EPI: lead exposure (score)", pillars: ["salud"] },
  { code: "YALE_EPI_UWD", id: "epi_unsafe_water_score", es: "EPI · agua potable insegura (puntaje)", en: "EPI: unsafe drinking water (score)", pillars: ["salud", "infraestructura"] },
  { code: "YALE_EPI_GTI", id: "epi_ghg_intensity_growth_score", es: "EPI · crecimiento de GEI ajustado por intensidad de emisiones (puntaje)", en: "EPI: GHG growth rate adjusted by emissions intensity (score)", pillars: ["medio-ambiente-clima"] },
  { code: "YALE_EPI_CDA", id: "epi_co2_growth_score", es: "EPI · tasa ajustada de crecimiento de emisiones de CO2 (puntaje)", en: "EPI: adjusted CO2 emissions growth rate (score)", pillars: ["medio-ambiente-clima"] },
  { code: "YALE_EPI_CHA", id: "epi_methane_growth_score", es: "EPI · tasa ajustada de crecimiento de emisiones de metano (puntaje)", en: "EPI: adjusted methane emissions growth rate (score)", pillars: ["medio-ambiente-clima"] },
  { code: "YALE_EPI_CBP", id: "epi_carbon_budget_score", es: "EPI · emisiones acumuladas proyectadas a 2050 frente al presupuesto de carbono (puntaje)", en: "EPI: projected cumulative emissions to 2050 vs carbon budget (score)", pillars: ["medio-ambiente-clima"] },
  { code: "YALE_EPI_WWT", id: "epi_wastewater_treated_score", es: "EPI · aguas residuales tratadas (puntaje)", en: "EPI: wastewater treated (score)", pillars: ["infraestructura", "medio-ambiente-clima"] },
  { code: "YALE_EPI_SMW", id: "epi_controlled_solid_waste_score", es: "EPI · residuos sólidos con manejo controlado (puntaje)", en: "EPI: controlled solid waste (score)", pillars: ["infraestructura", "medio-ambiente-clima"] },
  { code: "YALE_EPI_WPC", id: "epi_waste_per_capita_score", es: "EPI · residuos generados per cápita (puntaje)", en: "EPI: waste generated per capita (score)", pillars: ["medio-ambiente-clima"] },
  { code: "YALE_EPI_SPI", id: "epi_species_protection_score", es: "EPI · índice de protección de especies (puntaje)", en: "EPI: Species Protection Index (score)", pillars: ["medio-ambiente-clima"] },
  { code: "YALE_EPI_PHL", id: "epi_protected_human_land_score", es: "EPI · suelo humanizado bajo protección (puntaje)", en: "EPI: protected human land (score)", pillars: ["medio-ambiente-clima"] },
  { code: "YALE_EPI_TBN", id: "epi_terrestrial_biome_protection_score", es: "EPI · protección de biomas terrestres (puntaje)", en: "EPI: terrestrial biome protection, national weights (score)", pillars: ["medio-ambiente-clima"] },
  { code: "YALE_EPI_SNM", id: "epi_nitrogen_management_score", es: "EPI · gestión sostenible del nitrógeno (puntaje)", en: "EPI: Sustainable Nitrogen Management Index (score)", pillars: ["medio-ambiente-clima", "trabajo-economia"] },
  { code: "YALE_EPI_PRS", id: "epi_pesticide_risk_score", es: "EPI · riesgo de contaminación por plaguicidas (puntaje)", en: "EPI: pesticide pollution risk (score)", pillars: ["medio-ambiente-clima", "salud"] },
];

const EPI_SPECS: Data360Spec[] = EPI_CODES.map((c) => ({
  database: "YALE_EPI",
  indicator: c.code,
  startYear: 1995,
  spec: epi({
    id: c.id, label_es: c.es, label_en: c.en, unit: "puntaje 0-100",
    good_direction: "up", pillars: c.pillars,
    citation_prefix: `epi-${c.id.replace(/^epi_/, "").replace(/_score$/, "").replace(/_/g, "-")}`,
  }),
}));

export const adapterITUDataHub = makeData360Adapter({
  name: "ITU DataHub (Data360)",
  specs: ITU_SPECS,
});

export const adapterWBGovTech = makeData360Adapter({
  name: "World Bank GovTech, statistical capacity & legal identity (Data360)",
  specs: GOV_SPECS,
});

export const adapterWBInfraTrade = makeData360Adapter({
  name: "World Bank energy, logistics & trade policy (Data360)",
  specs: INFRA_SPECS,
});

export const adapterWBEducationSocial = makeData360Adapter({
  name: "World Bank learning poverty & social protection (Data360)",
  specs: SOCIAL_SPECS,
});

/**
 * Yale EPI 2026 direct zip (preferred) with Data360 2024 panel as fallback.
 * Data360's YALE_EPI mirror still ends at the 2024 edition; the publisher zip
 * on https://epi.yale.edu/2026/downloads carries recalculated panels through
 * the 2026 release. Series years are the publisher's `<TLA>.ind.<YYYY>`
 * columns only (no edition-year carry-forward).
 */
const EPI_INDICATORS_ZIP =
  "https://epi.yale.edu/sites/default/files/2026-09/epi2026_indicators_na_2026-08-31.zip";
const EPI_DOWNLOADS = "https://epi.yale.edu/2026/downloads";

const adapterYaleEpiData360 = makeData360Adapter({
  name: "Yale Environmental Performance Index (Data360)",
  specs: EPI_SPECS,
});

async function runYaleEpi2026Zip(): Promise<IndicatorData[]> {
  const buf = await fetchBuffer(EPI_INDICATORS_ZIP, { timeoutMs: 180_000 });
  if (!buf) {
    console.warn("  [yale-epi] 2026 indicators zip download failed — Data360 fallback");
    return [];
  }
  const zip = Buffer.from(buf);
  const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
  const out: IndicatorData[] = [];
  for (const c of EPI_CODES) {
    // Data360 code is YALE_EPI_UWD → TLA is the suffix after YALE_EPI_
    const tla = c.code.replace(/^YALE_EPI_/, "");
    const member = `${tla}_ind_na.csv`;
    let csv: Buffer | null = null;
    try { csv = unzipFindCsv(zip, (n) => n === member); } catch { csv = null; }
    if (!csv) continue;
    const yearRe = new RegExp(`^${tla}\\.ind\\.(\\d{4})$`);
    const byIso = new Map<string, Map<number, number>>();
    for (const row of parseCsv(csv.toString("utf8"))) {
      const iso = (row.iso || "").trim();
      if (!ours.has(iso)) continue;
      const years = new Map<number, number>();
      for (const [k, raw] of Object.entries(row)) {
        const m = yearRe.exec(k);
        if (!m || raw == null || raw === "" || raw === "NA") continue;
        const v = Number(raw);
        const year = Number(m[1]);
        if (Number.isFinite(v) && Number.isFinite(year)) years.set(year, v);
      }
      if (years.size) byIso.set(iso, years);
    }
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, years] of byIso) {
      const pts = [...years.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([year, value]) => ({ year, value }));
      if (!pts.length) continue;
      const s = toSeries(pts);
      // Publisher panels often carry a single observation year for some geos
      // (e.g. WWT 2015 only). Emit that point; do not invent an edition year.
      if (s.length >= 1) byCountry.set(iso, s);
    }
    if (byCountry.size < 8) continue;
    out.push({
      spec: {
        id: c.id,
        label_es: c.es,
        label_en: c.en,
        unit: "puntaje 0-100",
        good_direction: "up",
        pillars: c.pillars,
        source_key: "YALE_EPI",
        source_name: "Yale · Environmental Performance Index 2026",
        citation_prefix: `epi-${c.id.replace(/^epi_/, "").replace(/_score$/, "").replace(/_/g, "-")}`,
        source_url: () => EPI_DOWNLOADS,
        minPoints: 1,
      },
      byCountry,
    });
  }
  return out;
}

export const adapterYaleEPI: Adapter = {
  name: "Yale Environmental Performance Index (Data360)",
  run: async () => {
    const direct = await runYaleEpi2026Zip();
    if (direct.length >= 3) {
      console.log(`  [yale-epi] 2026 zip → ${direct.length} component indicator(s)`);
      // Keep Data360 for codes the zip lacks (LED/CBP/WPC); newer tip wins on overlap.
      const fallback = await adapterYaleEpiData360.run();
      const covered = new Set(direct.map((d) => d.spec.id));
      return [...direct, ...fallback.filter((d) => !covered.has(d.spec.id))];
    }
    return adapterYaleEpiData360.run();
  },
};

export const adapterWBBoost = makeData360Adapter({
  name: "World Bank BOOST executed public spending (Data360)",
  specs: BOOST_SPECS,
});

export const adapterWBFindex = makeData360Adapter({
  name: "World Bank Global Findex (Data360)",
  specs: FINDEX_SPECS,
});
