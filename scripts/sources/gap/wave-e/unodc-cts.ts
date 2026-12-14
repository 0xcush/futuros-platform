/**
 * Crime and criminal justice — UNODC CTS bulk workbooks (three of them).
 *
 * Futuros already carries UNODC's homicide numbers (the SDG mirror
 * `unsdg_homicide`, the firearm-mechanism split `unodc_homicide_firearm_rate`
 * and the prison-population rate `unodc_prison_pop_rate`, all wired in
 * `scripts/sources/adapters.ts`). What it does NOT carry is everything else the
 * United Nations Survey of Crime Trends and Operations of Criminal Justice
 * Systems (CTS) collects: the *non-lethal* violence and sexual-violence series,
 * the property / corruption / cyber / environmental offence series, and — the
 * most additive block of all — the **capacity and throughput of the justice
 * system itself**: police, prosecutors, judges and prison staff per 100,000
 * inhabitants, and how many people are arrested, prosecuted and convicted, in
 * total and for intentional homicide, rape, bribery and drug offences. Read
 * together those last two families are an attrition/impunity profile (how many
 * arrests become prosecutions become convictions) that nothing else in the
 * corpus can express.
 *
 * Three workbooks, one layout, one adapter:
 *   data_cts_violent_and_sexual_crime.xlsx        (~2.0 MB,  31,740 rows)
 *   data_cts_access_and_functioning_of_justice.xlsx (~7.0 MB, 113,138 rows)
 *   data_cts_corruption_and_economic_crime.xlsx   (~1.6 MB,  25,073 rows)
 *
 * Transport — why the file list is discovered instead of hard-coded (all
 * verified live 2026-08-18):
 *   - data.unodc.org is a Drupal site and the workbooks live under a rotating
 *     month folder (`/sites/dataportal.unodc.org/files/2025-12/…`), so a pinned
 *     path silently 404s a few months after it is written. The keyless JSON:API
 *     `…/jsonapi/file/file?filter[filename][operator]=CONTAINS&filter[filename]
 *     [value]=data_cts_<name>` lists every published copy with `created` and
 *     `uri.url`. Same discovery trick as the already-wired UNODC adapter.
 *   - **The newest copy is not necessarily readable.** An earlier 2026-07
 *     violent workbook returned HTTP 200 but was not a zip (`BadZipFile`).
 *     UNODC replaced it: the 2026-07 copies of all three workbooks parsed as
 *     xlsx on 2026-09-30. Candidates are still tried **newest-first until one
 *     actually parses**, with the last-verified path as the final fallback.
 *
 * Shape gotchas, all measured on the real files:
 *   - Rows 1–2 are a publisher banner; the header is on **row 3**. It is found
 *     dynamically as the first row containing `Iso3_code`, never by index.
 *   - 13 columns: Iso3_code | Country | Region | Subregion | Indicator |
 *     Dimension | Category | Sex | Age | Year | Unit of measurement | VALUE |
 *     Source. Geography is ISO3 already — no name matching.
 *   - **Every series exists twice**, once as `Counts` and once as
 *     `Rate per 100,000 population`. Mixing the two into one series is the
 *     classic failure with this source, so every pick below pins
 *     `Unit of measurement` explicitly and this adapter ingests ONLY rates —
 *     counts are not comparable across the 25 geographies.
 *   - Sex and Age are separate dimensions with `Total`, `Male`, `Female` and
 *     `Total`, `Adult`, `Juveniles` values. Every pick pins **Sex = Total and
 *     Age = Total**; the sex-split rates are published against the *whole*
 *     population denominator, so a "female rate" is not a rate among women and
 *     is deliberately left out rather than shipped mislabelled.
 *   - `Dimension`/`Category` are `Total`/`Total` for a headline series and
 *     `by type of offence` / `by selected crime` / `by type of personnel` +
 *     a category for a split. Both are pinned per pick.
 *   - Category strings are quoted verbatim from the file, typos included:
 *     **"Police personel"** (one n) and **"…species of faune and flora"**. Do
 *     not "fix" them in the match — the match would stop hitting.
 *   - No (indicator, dimension, category, sex, age, unit, iso3, year) key repeats
 *     in any of the three files, so no de-duplication is needed beyond `toSeries`.
 *   - `Source` is mixed: mostly `CTS`, but also `CTS/NGO`, `CTS/MoI`, `CTS/PPR`,
 *     `NGO`, `PPR`, `CTS/DATASUS` and, in the justice workbook, `Computed`
 *     (rates UNODC derived from the reported counts). All are UNODC-published
 *     values; the mix is recorded in the source methodology rather than filtered,
 *     because filtering to `CTS` alone would drop entire countries.
 *   - VALUE is a real number (int or float); missing observations are absent
 *     rows, never zeros. Years run 2003–2024 and are all *reported actuals* —
 *     CTS publishes no projection years, so nothing has to be truncated.
 *
 * Deliberate omissions (they would duplicate a fact the corpus already has):
 *   - `Prevalence rate of bribery (%)` (15 geos, 2004–2023) — this IS SDG 16.5.1
 *     `IU_COR_BRIB`, already ingested as `unsdg_bribery_prevalence` (verified
 *     value-for-value: BRA 11 % in 2019, CHL 13 % in 2019, COL 22.2 % in 2022).
 *   - Prison population and any homicide series — `unodc_prison_pop_rate`,
 *     `unodc_homicide_firearm_rate`, `unsdg_homicide`, `vc_ihr_psrc_p5`,
 *     `cepal_homicidios`, `paho_homicide_mortality` plus seven national
 *     statistical offices already cover them.
 *   - The `Counts` twin of every rate, and the sub-components of a total that is
 *     already shipped (`Sexual violence: Sexual assault`,
 *     `Sexual violence: Other acts`, `Corruption: Other acts of corruption`) —
 *     one granularity per concept.
 *   - Every combination that clears neither the 8-country floor nor the
 *     two-observation minimum (checked per country, not globally).
 *
 * Citations: there is **no per-country deep link** at UNODC. dataunodc.un.org
 * redirects to data.unodc.org and serves the identical 44,411-byte shell for
 * `/country/BRA`, `/countryprofile?country=BRA` and any other path (byte-compared,
 * so it is a shell and not a real page), the country profile itself is a
 * parameterless Power BI embed, and `dataportal.unodc.org` does not resolve at
 * all. So each indicator cites **the workbook it was read from** — the artifact
 * that literally contains the row — at the exact URL this run parsed. That is
 * strictly more specific than the `url_root` landing page, which is what the
 * fail-closed `check-source-links` gate requires.
 *
 * `good_direction` is deliberately `neutral` for every enforcement-output series
 * (personnel, arrests, prosecutions, convictions) and for offence types whose
 * recorded level tracks enforcement capacity as much as incidence (corruption,
 * bribery, money laundering, migrant smuggling, cybercrime, environmental acts):
 * more recorded corruption offences can mean more corruption or more policing of
 * it, and Futuros does not get to guess which. Only victim-side offences that
 * are unambiguously bad when they rise (assault, rape, sexual violence,
 * kidnapping, robbery, theft, burglary, fraud, intimidation) carry `down`.
 *
 * Licence: the workbooks are published openly and keylessly by UNODC and the
 * portal footer links the United Nations copyright notice as its terms. That
 * notice could not be read from this host (un.org/en/about-us/copyright returns
 * a CloudFront 403 here, measured), so rather than assert a licence we did not
 * see, the source record takes the **conservative** `non-commercial` posture and
 * states in its own methodology text that attribution to UNODC is required and
 * that the exact redistribution terms were not verifiable at build time.
 */
import * as XLSX from "xlsx";
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, fetchJson, toSeries,
} from "../../lib";

const OURS = new Set<string>(ISO3_COUNTRIES);

/** The three workbooks. `pinned` is the copy verified parsable on 2026-08-18. */
interface Workbook {
  id: "violent" | "justice" | "corruption";
  baseName: string;
  pinned: string;
}

const WORKBOOKS: Workbook[] = [
  {
    id: "violent",
    baseName: "data_cts_violent_and_sexual_crime",
    pinned: "https://data.unodc.org/sites/dataportal.unodc.org/files/2026-07/data_cts_violent_and_sexual_crime.xlsx",
  },
  {
    id: "justice",
    baseName: "data_cts_access_and_functioning_of_justice",
    pinned: "https://data.unodc.org/sites/dataportal.unodc.org/files/2026-07/data_cts_access_and_functioning_of_justice.xlsx",
  },
  {
    id: "corruption",
    baseName: "data_cts_corruption_and_economic_crime",
    pinned: "https://data.unodc.org/sites/dataportal.unodc.org/files/2026-07/data_cts_corruption_and_economic_crime.xlsx",
  },
];

/** Every pick is one CTS row family, with all five dimensions pinned. */
interface Pick {
  workbook: Workbook["id"];
  indicator: string;
  dimension: string;
  category: string;
  id: string;
  label_es: string;
  label_en: string;
  pillars: string[];
  good_direction: IndicatorSpec["good_direction"];
  citation_prefix: string;
}

/** The only unit this adapter reads. Counts are never ingested. */
const RATE_UNIT = "Rate per 100,000 population";
const UNIT_ES = "por 100.000 hab.";

const PICKS: Pick[] = [
  // ── Violent and sexual crime ──────────────────────────────────────────────
  {
    workbook: "violent", indicator: "Violent offences", dimension: "by type of offence",
    category: "Serious assault",
    id: "unodccts_serious_assault_rate",
    label_es: "Agresiones graves registradas (por 100.000 hab.)",
    label_en: "Serious assault offences recorded (rate per 100,000 population)",
    pillars: ["seguridad"], good_direction: "down",
    citation_prefix: "unodccts-serious-assault-rate",
  },
  {
    workbook: "violent", indicator: "Violent offences", dimension: "by type of offence",
    category: "Sexual violence",
    id: "unodccts_sexual_violence_rate",
    label_es: "Delitos de violencia sexual registrados (por 100.000 hab.)",
    label_en: "Sexual violence offences recorded (rate per 100,000 population)",
    pillars: ["seguridad", "cohesion-social-inclusion"], good_direction: "down",
    citation_prefix: "unodccts-sexual-violence-rate",
  },
  {
    workbook: "violent", indicator: "Violent offences", dimension: "by type of offence",
    category: "Sexual violence: Rape",
    id: "unodccts_rape_rate",
    label_es: "Violaciones registradas (por 100.000 hab.)",
    label_en: "Rape offences recorded (rate per 100,000 population)",
    pillars: ["seguridad", "cohesion-social-inclusion"], good_direction: "down",
    citation_prefix: "unodccts-rape-rate",
  },
  {
    workbook: "violent", indicator: "Violent offences", dimension: "by type of offence",
    category: "Sexual Exploitation",
    id: "unodccts_sexual_exploitation_rate",
    label_es: "Delitos de explotación sexual registrados (por 100.000 hab.)",
    label_en: "Sexual exploitation offences recorded (rate per 100,000 population)",
    pillars: ["seguridad", "cohesion-social-inclusion"], good_direction: "down",
    citation_prefix: "unodccts-sexual-exploitation-rate",
  },
  {
    workbook: "violent", indicator: "Violent offences", dimension: "by type of offence",
    category: "Kidnapping",
    id: "unodccts_kidnapping_rate",
    label_es: "Secuestros registrados (por 100.000 hab.)",
    label_en: "Kidnapping offences recorded (rate per 100,000 population)",
    pillars: ["seguridad"], good_direction: "down",
    citation_prefix: "unodccts-kidnapping-rate",
  },
  {
    workbook: "violent", indicator: "Violent offences", dimension: "by type of offence",
    category: "Robbery",
    id: "unodccts_robbery_rate",
    label_es: "Robos con violencia registrados (por 100.000 hab.)",
    label_en: "Robbery offences recorded (rate per 100,000 population)",
    pillars: ["seguridad"], good_direction: "down",
    citation_prefix: "unodccts-robbery-rate",
  },
  {
    workbook: "violent", indicator: "Violent offences", dimension: "by type of offence",
    category: "Acts intended to induce fear or emotional distress",
    id: "unodccts_intimidation_rate",
    label_es: "Actos de intimidación o acoso registrados (por 100.000 hab.)",
    label_en: "Acts intended to induce fear or emotional distress recorded (rate per 100,000 population)",
    pillars: ["seguridad"], good_direction: "down",
    citation_prefix: "unodccts-intimidation-rate",
  },

  // ── Access and functioning of justice · system capacity ───────────────────
  {
    workbook: "justice", indicator: "Criminal Justice Personnel", dimension: "by type of personnel",
    category: "Police personel", // publisher's spelling — do not correct
    id: "unodccts_police_personnel_rate",
    label_es: "Personal policial (por 100.000 hab.)",
    label_en: "Criminal justice personnel: police personnel (rate per 100,000 population)",
    pillars: ["seguridad", "justicia-estado-derecho"], good_direction: "neutral",
    citation_prefix: "unodccts-police-personnel-rate",
  },
  {
    workbook: "justice", indicator: "Criminal Justice Personnel", dimension: "by type of personnel",
    category: "Prosecution personnel",
    id: "unodccts_prosecution_personnel_rate",
    label_es: "Personal de fiscalía (por 100.000 hab.)",
    label_en: "Criminal justice personnel: prosecution personnel (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho"], good_direction: "neutral",
    citation_prefix: "unodccts-prosecution-personnel-rate",
  },
  {
    workbook: "justice", indicator: "Criminal Justice Personnel", dimension: "by type of personnel",
    category: "Professional Judges or Magistrate",
    id: "unodccts_judges_rate",
    label_es: "Jueces o magistrados profesionales (por 100.000 hab.)",
    label_en: "Criminal justice personnel: professional judges or magistrates (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho"], good_direction: "neutral",
    citation_prefix: "unodccts-judges-rate",
  },
  {
    workbook: "justice", indicator: "Criminal Justice Personnel", dimension: "by type of personnel",
    category: "Prison Staff",
    id: "unodccts_prison_staff_rate",
    label_es: "Personal penitenciario (por 100.000 hab.)",
    label_en: "Criminal justice personnel: prison staff (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "seguridad"], good_direction: "neutral",
    citation_prefix: "unodccts-prison-staff-rate",
  },

  // ── Access and functioning of justice · throughput (all crimes) ───────────
  {
    workbook: "justice", indicator: "Persons arrested/cautioned/suspected", dimension: "Total",
    category: "Total",
    id: "unodccts_persons_arrested_rate",
    label_es: "Personas detenidas, apercibidas o sospechosas (por 100.000 hab.)",
    label_en: "Persons arrested/cautioned/suspected (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho"], good_direction: "neutral",
    citation_prefix: "unodccts-persons-arrested-rate",
  },
  {
    workbook: "justice", indicator: "Persons brought before criminal courts", dimension: "Total",
    category: "Total",
    id: "unodccts_persons_before_courts_rate",
    label_es: "Personas llevadas ante tribunales penales (por 100.000 hab.)",
    label_en: "Persons brought before criminal courts (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho"], good_direction: "neutral",
    citation_prefix: "unodccts-persons-before-courts-rate",
  },
  {
    workbook: "justice", indicator: "Persons prosecuted", dimension: "Total",
    category: "Total",
    id: "unodccts_persons_prosecuted_rate",
    label_es: "Personas procesadas (por 100.000 hab.)",
    label_en: "Persons prosecuted (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho"], good_direction: "neutral",
    citation_prefix: "unodccts-persons-prosecuted-rate",
  },
  {
    workbook: "justice", indicator: "Persons convicted", dimension: "Total",
    category: "Total",
    id: "unodccts_persons_convicted_rate",
    label_es: "Personas condenadas (por 100.000 hab.)",
    label_en: "Persons convicted (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho"], good_direction: "neutral",
    citation_prefix: "unodccts-persons-convicted-rate",
  },

  // ── Access and functioning of justice · by selected crime ─────────────────
  {
    workbook: "justice", indicator: "Persons arrested/cautioned/suspected", dimension: "by selected crime",
    category: "Intentional Homicide",
    id: "unodccts_arrested_homicide_rate",
    label_es: "Personas detenidas o sospechosas por homicidio intencional (por 100.000 hab.)",
    label_en: "Persons arrested/cautioned/suspected for intentional homicide (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "seguridad"], good_direction: "neutral",
    citation_prefix: "unodccts-arrested-homicide-rate",
  },
  {
    workbook: "justice", indicator: "Persons prosecuted", dimension: "by selected crime",
    category: "Intentional Homicide",
    id: "unodccts_prosecuted_homicide_rate",
    label_es: "Personas procesadas por homicidio intencional (por 100.000 hab.)",
    label_en: "Persons prosecuted for intentional homicide (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "seguridad"], good_direction: "neutral",
    citation_prefix: "unodccts-prosecuted-homicide-rate",
  },
  {
    workbook: "justice", indicator: "Persons convicted", dimension: "by selected crime",
    category: "Intentional Homicide",
    id: "unodccts_convicted_homicide_rate",
    label_es: "Personas condenadas por homicidio intencional (por 100.000 hab.)",
    label_en: "Persons convicted of intentional homicide (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "seguridad"], good_direction: "neutral",
    citation_prefix: "unodccts-convicted-homicide-rate",
  },
  {
    workbook: "justice", indicator: "Persons arrested/cautioned/suspected", dimension: "by selected crime",
    category: "Rape",
    id: "unodccts_arrested_rape_rate",
    label_es: "Personas detenidas o sospechosas por violación (por 100.000 hab.)",
    label_en: "Persons arrested/cautioned/suspected for rape (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "cohesion-social-inclusion"], good_direction: "neutral",
    citation_prefix: "unodccts-arrested-rape-rate",
  },
  {
    workbook: "justice", indicator: "Persons prosecuted", dimension: "by selected crime",
    category: "Rape",
    id: "unodccts_prosecuted_rape_rate",
    label_es: "Personas procesadas por violación (por 100.000 hab.)",
    label_en: "Persons prosecuted for rape (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "cohesion-social-inclusion"], good_direction: "neutral",
    citation_prefix: "unodccts-prosecuted-rape-rate",
  },
  {
    workbook: "justice", indicator: "Persons convicted", dimension: "by selected crime",
    category: "Rape",
    id: "unodccts_convicted_rape_rate",
    label_es: "Personas condenadas por violación (por 100.000 hab.)",
    label_en: "Persons convicted of rape (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "cohesion-social-inclusion"], good_direction: "neutral",
    citation_prefix: "unodccts-convicted-rape-rate",
  },
  {
    workbook: "justice", indicator: "Persons convicted", dimension: "by selected crime",
    category: "Bribery",
    id: "unodccts_convicted_bribery_rate",
    label_es: "Personas condenadas por soborno (por 100.000 hab.)",
    label_en: "Persons convicted of bribery (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "gobernanza-democratica"], good_direction: "neutral",
    citation_prefix: "unodccts-convicted-bribery-rate",
  },
  {
    workbook: "justice", indicator: "Persons convicted", dimension: "by selected crime",
    category: "Drug trafficking",
    id: "unodccts_convicted_drug_trafficking_rate",
    label_es: "Personas condenadas por tráfico de drogas (por 100.000 hab.)",
    label_en: "Persons convicted of drug trafficking (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "seguridad"], good_direction: "neutral",
    citation_prefix: "unodccts-convicted-drug-trafficking-rate",
  },
  {
    workbook: "justice", indicator: "Persons convicted", dimension: "by selected crime",
    category: "Drug possession",
    id: "unodccts_convicted_drug_possession_rate",
    label_es: "Personas condenadas por posesión de drogas (por 100.000 hab.)",
    label_en: "Persons convicted of drug possession (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "seguridad"], good_direction: "neutral",
    citation_prefix: "unodccts-convicted-drug-possession-rate",
  },

  // ── Corruption and economic crime ─────────────────────────────────────────
  {
    workbook: "corruption", indicator: "Offences", dimension: "by type of offence",
    category: "Corruption",
    id: "unodccts_corruption_offences_rate",
    label_es: "Delitos de corrupción registrados (por 100.000 hab.)",
    label_en: "Corruption offences recorded (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "gobernanza-democratica"], good_direction: "neutral",
    citation_prefix: "unodccts-corruption-offences-rate",
  },
  {
    workbook: "corruption", indicator: "Offences", dimension: "by type of offence",
    category: "Corruption: Bribery",
    id: "unodccts_bribery_offences_rate",
    label_es: "Delitos de soborno registrados (por 100.000 hab.)",
    label_en: "Bribery offences recorded (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "gobernanza-democratica"], good_direction: "neutral",
    citation_prefix: "unodccts-bribery-offences-rate",
  },
  {
    workbook: "corruption", indicator: "Offences", dimension: "by type of offence",
    category: "Money laundering",
    id: "unodccts_money_laundering_rate",
    label_es: "Delitos de lavado de activos registrados (por 100.000 hab.)",
    label_en: "Money laundering offences recorded (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "trabajo-economia"], good_direction: "neutral",
    citation_prefix: "unodccts-money-laundering-rate",
  },
  {
    workbook: "corruption", indicator: "Offences", dimension: "by type of offence",
    category: "Fraud",
    id: "unodccts_fraud_rate",
    label_es: "Fraudes registrados (por 100.000 hab.)",
    label_en: "Fraud offences recorded (rate per 100,000 population)",
    pillars: ["seguridad", "trabajo-economia"], good_direction: "down",
    citation_prefix: "unodccts-fraud-rate",
  },
  {
    workbook: "corruption", indicator: "Offences", dimension: "by type of offence",
    category: "Theft",
    id: "unodccts_theft_rate",
    label_es: "Hurtos registrados (por 100.000 hab.)",
    label_en: "Theft offences recorded (rate per 100,000 population)",
    pillars: ["seguridad"], good_direction: "down",
    citation_prefix: "unodccts-theft-rate",
  },
  {
    workbook: "corruption", indicator: "Offences", dimension: "by type of offence",
    category: "Theft: of a motorized vehicle",
    id: "unodccts_vehicle_theft_rate",
    label_es: "Robos de vehículos registrados (por 100.000 hab.)",
    label_en: "Theft of a motorized vehicle recorded (rate per 100,000 population)",
    pillars: ["seguridad"], good_direction: "down",
    citation_prefix: "unodccts-vehicle-theft-rate",
  },
  {
    workbook: "corruption", indicator: "Offences", dimension: "by type of offence",
    category: "Burglary",
    id: "unodccts_burglary_rate",
    label_es: "Robos en domicilios o locales registrados (por 100.000 hab.)",
    label_en: "Burglary offences recorded (rate per 100,000 population)",
    pillars: ["seguridad"], good_direction: "down",
    citation_prefix: "unodccts-burglary-rate",
  },
  {
    workbook: "corruption", indicator: "Offences", dimension: "by type of offence",
    category: "Smuggling of migrants",
    id: "unodccts_migrant_smuggling_rate",
    label_es: "Delitos de tráfico ilícito de migrantes registrados (por 100.000 hab.)",
    label_en: "Smuggling of migrants offences recorded (rate per 100,000 population)",
    pillars: ["justicia-estado-derecho", "seguridad"], good_direction: "neutral",
    citation_prefix: "unodccts-migrant-smuggling-rate",
  },
  {
    workbook: "corruption", indicator: "Offences", dimension: "by type of offence",
    category: "Unlawful access to a computer system",
    id: "unodccts_cyber_unlawful_access_rate",
    label_es: "Accesos ilícitos a sistemas informáticos registrados (por 100.000 hab.)",
    label_en: "Unlawful access to a computer system recorded (rate per 100,000 population)",
    pillars: ["seguridad", "innovacion-soberania-tecnologica"], good_direction: "neutral",
    citation_prefix: "unodccts-cyber-access-rate",
  },
  {
    workbook: "corruption", indicator: "Acts against the environment", dimension: "by type of offence",
    category: "Acts that cause environmental pollution or degradation",
    id: "unodccts_env_pollution_offences_rate",
    label_es: "Delitos de contaminación o degradación ambiental registrados (por 100.000 hab.)",
    label_en: "Acts that cause environmental pollution or degradation recorded (rate per 100,000 population)",
    pillars: ["medio-ambiente-clima", "justicia-estado-derecho"], good_direction: "neutral",
    citation_prefix: "unodccts-env-pollution-rate",
  },
  {
    workbook: "corruption", indicator: "Acts against the environment", dimension: "by type of offence",
    // publisher's spelling ("faune") — matching is verbatim
    category: "Trade or possession of protected or prohibited species of faune and flora",
    id: "unodccts_wildlife_offences_rate",
    label_es: "Delitos de comercio o posesión de especies protegidas registrados (por 100.000 hab.)",
    label_en: "Trade or possession of protected or prohibited species of fauna and flora recorded (rate per 100,000 population)",
    pillars: ["medio-ambiente-clima", "justicia-estado-derecho"], good_direction: "neutral",
    citation_prefix: "unodccts-wildlife-rate",
  },
];

/**
 * Candidate URLs for a workbook, newest first, with the last-verified path last.
 * Keyless Drupal JSON:API; on any failure we still have the pinned fallback.
 */
async function candidateUrls(wb: Workbook): Promise<string[]> {
  const urls: string[] = [];
  try {
    const api =
      "https://data.unodc.org/jsonapi/file/file" +
      "?filter%5Bfilename%5D%5Boperator%5D=CONTAINS" +
      `&filter%5Bfilename%5D%5Bvalue%5D=${wb.baseName}`;
    const j: any = await fetchJson(api, { timeoutMs: 30_000 });
    const data = j?.data;
    if (Array.isArray(data)) {
      for (const d of data
        .filter((d: any) => {
          const fn = d?.attributes?.filename;
          return typeof fn === "string" && fn.startsWith(wb.baseName) &&
            fn.endsWith(".xlsx") && typeof d?.attributes?.uri?.url === "string";
        })
        .sort((a: any, b: any) =>
          String(b.attributes.created).localeCompare(String(a.attributes.created)))) {
        const uri = d.attributes.uri.url as string;
        urls.push(uri.startsWith("http") ? uri : `https://data.unodc.org${uri}`);
      }
    }
  } catch {
    /* discovery is best-effort; the pinned path below still works */
  }
  if (!urls.includes(wb.pinned)) urls.push(wb.pinned);
  return urls;
}

interface Parsed { url: string; rows: any[][]; header: string[]; headerRow: number }

/**
 * Download candidates newest-first until one PARSES. A 200 is not enough: UNODC
 * has a corrupt (non-zip) copy of the violent-crime workbook published as the
 * newest file, and XLSX.read throws on it.
 */
async function loadWorkbook(wb: Workbook): Promise<Parsed | null> {
  for (const url of await candidateUrls(wb)) {
    const buf = await fetchBuffer(url, { timeoutMs: 180_000 });
    if (!buf) continue;
    try {
      const book = XLSX.read(new Uint8Array(buf), { type: "array" });
      // Excel truncates sheet names to 31 chars, so the sheet is
      // "data_cts_violent_and_sexual_cri", a PREFIX of the file's base name.
      const sheetName =
        book.SheetNames.find((n) => wb.baseName.startsWith(n)) ?? book.SheetNames[0];
      const ws = book.Sheets[sheetName];
      if (!ws) throw new Error(`no sheet in ${sheetName}`);
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null }) as any[][];
      const headerRow = rows.findIndex(
        (r) => Array.isArray(r) && r.some((c) => String(c ?? "").trim() === "Iso3_code"),
      );
      if (headerRow < 0) throw new Error("no Iso3_code header row");
      const header = rows[headerRow].map((h) => String(h ?? "").trim());
      console.warn(`  [unodc-cts] ${wb.id}: parsed ${rows.length} rows from ${url}`);
      return { url, rows, header, headerRow };
    } catch (e) {
      console.warn(`  [unodc-cts] ${wb.id}: unreadable copy ${url} — ${(e as Error).message}`);
    }
  }
  console.warn(`  [unodc-cts] ${wb.id}: no readable copy, skipping workbook`);
  return null;
}

export const adapterUnodcCts: Adapter = {
  name: "UNODC CTS (violent/sexual crime · justice · corruption)",
  run: async () => {
    const out: IndicatorData[] = [];

    for (const wb of WORKBOOKS) {
      const picks = PICKS.filter((p) => p.workbook === wb.id);
      if (!picks.length) continue;

      let parsed: Parsed | null = null;
      try {
        parsed = await loadWorkbook(wb);
      } catch (e) {
        console.warn(`  [unodc-cts] ${wb.id} failed: ${(e as Error).message}`);
      }
      if (!parsed) continue;

      const { rows, header, headerRow, url } = parsed;
      const col = (name: string) => header.indexOf(name);
      const cIso = col("Iso3_code"), cInd = col("Indicator"), cDim = col("Dimension");
      const cCat = col("Category"), cSex = col("Sex"), cAge = col("Age");
      const cYear = col("Year"), cUnit = col("Unit of measurement"), cVal = col("VALUE");
      if ([cIso, cInd, cDim, cCat, cSex, cAge, cYear, cUnit, cVal].some((i) => i < 0)) {
        console.warn(`  [unodc-cts] ${wb.id}: unexpected columns [${header.join("|")}]`);
        continue;
      }

      // pick key → iso3 → raw points
      const wanted = new Map<string, Pick>();
      for (const p of picks) wanted.set(`${p.indicator}|${p.dimension}|${p.category}`, p);
      const acc = new Map<string, Map<string, Array<{ year: number; value: number | null }>>>();

      for (let r = headerRow + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!Array.isArray(row)) continue;
        // Sex and Age are pinned to Total for every pick — never mix denominators.
        if (String(row[cSex] ?? "").trim() !== "Total") continue;
        if (String(row[cAge] ?? "").trim() !== "Total") continue;
        if (String(row[cUnit] ?? "").trim() !== RATE_UNIT) continue;
        const iso = String(row[cIso] ?? "").trim().toUpperCase();
        if (!OURS.has(iso)) continue;
        const key =
          `${String(row[cInd] ?? "").trim()}|${String(row[cDim] ?? "").trim()}` +
          `|${String(row[cCat] ?? "").trim()}`;
        const pick = wanted.get(key);
        if (!pick) continue;
        const year = parseInt(String(row[cYear] ?? ""), 10);
        const value = Number(row[cVal]);
        if (!Number.isFinite(year) || !Number.isFinite(value)) continue;
        let byIso = acc.get(pick.id);
        if (!byIso) { byIso = new Map(); acc.set(pick.id, byIso); }
        const arr = byIso.get(iso) ?? [];
        arr.push({ year, value });
        byIso.set(iso, arr);
      }

      for (const pick of picks) {
        const byIso = acc.get(pick.id);
        const byCountry = new Map<string, SeriesPoint[]>();
        for (const [iso, pts] of byIso ?? []) {
          const s = toSeries(pts);
          if (s.length >= 2) byCountry.set(iso, s); // two-observation minimum
        }
        if (byCountry.size < 8) {
          console.warn(
            `  [unodc-cts] dropping ${pick.id}: ${byCountry.size} geos, under the 8-country floor`,
          );
          continue;
        }
        out.push({
          spec: {
            id: pick.id,
            label_es: pick.label_es,
            label_en: pick.label_en,
            unit: UNIT_ES,
            good_direction: pick.good_direction,
            pillars: pick.pillars,
            source_key: "UNODC_CTS",
            source_name: "UNODC · Encuesta de Tendencias Delictivas (CTS)",
            citation_prefix: pick.citation_prefix,
            // No per-country page exists at UNODC (see header): cite the exact
            // workbook this run read the row from.
            source_url: () => url,
          },
          byCountry,
        });
      }
    }

    return out;
  },
};
