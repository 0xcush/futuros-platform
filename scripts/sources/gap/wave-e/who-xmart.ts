/**
 * WHO xMart — NCD Country Capacity Survey + MPOWER (Global Tobacco Epidemic).
 *
 * Everything Futuros already ingests from WHO/PAHO is an OUTCOME: prevalence,
 * mortality, exposure, spending (`who_ncd_mort_3070`, `who_tobacco_use`,
 * `paho_raised_blood_pressure`…). Nothing in the corpus says whether a country
 * has an operational NCD plan, a population-based cancer registry, a tax on
 * sugary drinks, or what tobacco-control score it earned. WHO's public xMart
 * OData service publishes exactly that — institutional capacity and policy, self
 * -reported by ministries of health and audited by WHO — for 25/25 of our geos.
 * This is therefore the platform's first health POLICY/CAPACITY source, and it
 * overlaps nothing already wired (`grep -ril xmart` over the repo: no hits).
 *
 * Access (keyless, anonymous GET, verified live 2026-08-18):
 *   https://xmart-api-public.who.int/NCD/FACT_NCD_CCS       — 80,122 rows
 *   https://xmart-api-public.who.int/TOBACCO/FACT_TOBACCO   — 394,380 rows
 *   OData v4: `$filter` (incl. a 25-way `in (…)`), `$select`, `$top` all work;
 *   there is NO server page cap and no `@odata.nextLink`, so one filtered
 *   request per fact table is enough (7,675 and 2,600 rows respectively).
 *
 * Shape gotchas, all observed live — several of them are correctness traps:
 *   - A MISSING mart or table returns **HTTP 200 with a plain-text body**
 *     ("View NCD_CCS not found in mart DATA_"). Checking the status code alone
 *     would read a missing table as success, so we require `json.value` to be
 *     an array and bail otherwise.
 *   - The two marts use DIFFERENT column vocabularies. NCD: `COUNTRY__CODE`,
 *     `YEAR__CODE` (Edm.Int32), `INDICATOR__CODE`, `DISPLAY`, `PUBLISHSTATE__CODE`.
 *     TOBACCO: `COUNTRY_FK__CODE`, `YEAR_FK__CODE` (**Edm.String** — `eq 2024`
 *     400s, it must be `eq '2024'`), `INDICATOR_FK__CODE`, mixed-case
 *     `ValueNumeric`/`ValueString`, `SEX_FK__CODE`. Never share a column
 *     constant across the two.
 *
 * Dimensions pinned, and why (an unpinned dimension is a correctness bug):
 *   - CCS `PUBLISHSTATE__CODE eq 'PUBLISHED'` — MANDATORY. Without it the
 *     embargoed rows come through; measured, this removes essentially the whole
 *     2021 round (2,650 of 2,950 rows for our geos are NOTPUBLISHED). The honest
 *     usable rounds are therefore 2013 / 2015 / 2017 / 2019 / 2023.
 *   - CCS has no SEX and no AGEGROUP column; `(INDICATOR__CODE, YEAR__CODE,
 *     COUNTRY__CODE)` was verified to have zero duplicates across all 10,325
 *     LATAM rows, so that triple is the key.
 *   - TOBACCO `SEX_FK__CODE` is BTSX / MLE / FMLE / null. Every policy code we
 *     ship carries null (250/250 rows for each `*_Group`, re-verified here), so
 *     we accept ONLY the null member and drop anything else. Prevalence codes
 *     (`Adult_curr_tob_use`…) do carry BTSX/MLE/FMLE — they are excluded
 *     entirely because `who_tobacco_use` already covers that ground.
 *
 * Encoding of categorical answers — only where WHO itself publishes the scale:
 *   - CCS `DISPLAY` is a STRING (there is no numeric column in that table):
 *     Yes / No / Don't know / Not applicable / No response / NR / 88 / free
 *     text. We map **Yes→1, No→0 and DROP everything else**. Mapping "Don't
 *     know" or "No response" to 0 would fabricate a policy absence.
 *   - The MPOWER `*_Group` achievement scores and `P_count_places_sf` are
 *     published by WHO as numbers (1–5 and 0–8) in `ValueNumeric`; we pass them
 *     through untouched. We invent no encoding of our own anywhere.
 *   - `NCD/FACT_NCD_PM` (NCD Progress Monitor) is deliberately NOT ingested:
 *     its grades are a 2023-only cross-section (the stray 2016/2019 rows cover
 *     3 alcohol indicators in 2–3 countries), so no country reaches the
 *     two-observation minimum. A one-year scorecard is not a series.
 *
 * The two composites below are counts of WHO's own Yes answers over a FIXED
 * item list, emitted for a country-year only when EVERY item in the list was
 * answered Yes or No. A varying denominator would make the count
 * incomparable across years, which is the usual way this kind of index lies.
 *
 * Licence: WHO publishing policy (CC BY-NC-SA 3.0 IGO) — attribution,
 * non-commercial, share-alike. Same posture the repo already accepts for PAHO.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, toSeries,
} from "../../lib";

const XMART = "https://xmart-api-public.who.int";

/** `('ARG','BLZ',…,'VEN')` — xMart accepts the whole 25-way `in` in one filter. */
const IN_LIST = "(" + ISO3_COUNTRIES.map((c) => `'${c}'`).join(",") + ")";

/**
 * xMart returns 200 + a plain-text body for a table that does not exist, so a
 * status check is not enough: the response is only trusted when `value` is an
 * array. `$top` is set far above the measured row count as a belt-and-braces
 * guard — if a server page cap ever appears we warn instead of silently
 * ingesting a truncated table.
 */
async function odata(
  path: string, filter: string, select: string, top: number, tag: string,
): Promise<Record<string, unknown>[] | null> {
  const url =
    `${XMART}/${path}?$filter=${encodeURIComponent(filter)}` +
    `&$select=${select}&$top=${top}`;
  const json = await fetchJson<{ value?: unknown }>(url, { timeoutMs: 90_000 });
  if (!json || !Array.isArray(json.value)) {
    console.warn(`  [who-xmart] ${tag}: no OData value array (missing table or bad body)`);
    return null;
  }
  const rows = json.value as Record<string, unknown>[];
  if (rows.length >= top) {
    console.warn(`  [who-xmart] ${tag}: hit the ${top}-row guard — response may be truncated`);
    return null;
  }
  return rows;
}

// ─── NCD Country Capacity Survey ─────────────────────────────────────────────

/** CCS survey rounds that survive the PUBLISHED pin (2021 is embargoed). */
const CCS_YEARS = [2013, 2015, 2017, 2019, 2021, 2023];

/**
 * A composite: how many of a fixed list of `NCD_CCS_*` items the country
 * answered Yes to. Emitted only for country-years where every item was
 * answered, so the denominator is constant.
 */
interface CcsComposite {
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  pillars: string[];
  citation_prefix: string;
  /** `NCD_CCS_` suffixes, in WHO's own coding. */
  items: string[];
  /** The item whose per-country record backs the citation link. */
  citeItem: string;
}

const CCS_COMPOSITES: CcsComposite[] = [
  {
    id: "whoxmart_ncd_plans_operational",
    // WHO REF_INDICATOR titles: "Existence of operational policy/strategy/action
    // plan for/to …" — one per NCD and per shared risk factor.
    label_es: "Planes nacionales operativos de ENT y factores de riesgo (de 8)",
    label_en: "Operational national NCD and risk-factor plans in force (out of 8)",
    unit: "planes vigentes (0-8)",
    pillars: ["salud", "gobernanza-democratica"],
    citation_prefix: "whoxmart-ncdplans",
    items: ["TobPlan", "AlcPlan", "DietPlan", "PAPlan", "DiabPlan", "CVDPlan", "CancerPlan", "CRDPlan"],
    citeItem: "TobPlan",
  },
  {
    id: "whoxmart_ncd_essential_medicines",
    // WHO REF_INDICATOR: "General availability of <drug> in the public health sector".
    label_es: "Medicamentos esenciales para ENT disponibles en el sector público (de 9)",
    label_en: "Essential NCD medicines generally available in the public sector (out of 9)",
    unit: "medicamentos disponibles (0-9)",
    pillars: ["salud"],
    citation_prefix: "whoxmart-ncdmeds",
    items: ["Insulin", "Aspirin", "Metformin", "Thiazide", "Steroid", "Bronchodilators", "Statins", "ACE", "CCBlkrs"],
    citeItem: "Insulin",
  },
];

/** A single CCS Yes/No policy question shipped as a 1/0 series. */
interface CcsBinary {
  id: string;
  code: string;           // `NCD_CCS_` suffix
  label_es: string;
  label_en: string;       // WHO REF_INDICATOR TITLE, verbatim
  pillars: string[];
  citation_prefix: string;
}

const CCS_BINARIES: CcsBinary[] = [
  {
    id: "whoxmart_ssb_tax", code: "SSBTAX",
    label_es: "Existe un impuesto a las bebidas azucaradas",
    label_en: "Existence of tax on sugar-sweetened beverages",
    pillars: ["salud", "trabajo-economia"], citation_prefix: "whoxmart-ssbtax",
  },
  {
    id: "whoxmart_transfat_policy", code: "TransFat",
    label_es: "Existen políticas nacionales de eliminación de grasas trans",
    label_en: "Existence of national policies on trans-fatty acid elimination",
    pillars: ["salud"], citation_prefix: "whoxmart-transfat",
  },
  {
    id: "whoxmart_salt_policy", code: "SaltPol",
    label_es: "Existen políticas para reducir el consumo poblacional de sal",
    label_en: "Existence of any policies to reduce population salt consumption",
    pillars: ["salud"], citation_prefix: "whoxmart-saltpol",
  },
  {
    id: "whoxmart_cancer_registry", code: "PBCR",
    label_es: "Existe un registro poblacional de cáncer",
    label_en: "Existence of population-based cancer registry",
    pillars: ["salud", "innovacion-soberania-tecnologica"], citation_prefix: "whoxmart-pbcr",
  },
  {
    id: "whoxmart_ncd_unit", code: "NCDUnit_Operational",
    label_es: "Existe una unidad operativa de ENT en el Ministerio de Salud",
    label_en:
      "Existence of an Operational Unit, Branch, or Dept. in Ministry of Health with responsibility for NCDs",
    pillars: ["salud", "gobernanza-democratica"], citation_prefix: "whoxmart-ncdunit",
  },
];

/** The exact CCS record behind a country's series — the citable deep link. */
function ccsUrl(iso3: string, code: string): string {
  const filter = `COUNTRY__CODE eq '${iso3}' and INDICATOR__CODE eq 'NCD_CCS_${code}' and PUBLISHSTATE__CODE eq 'PUBLISHED'`;
  return `${XMART}/NCD/FACT_NCD_CCS?$filter=${encodeURIComponent(filter)}`;
}

async function runCcs(): Promise<IndicatorData[]> {
  const rows = await odata(
    "NCD/FACT_NCD_CCS",
    `COUNTRY__CODE in ${IN_LIST} and PUBLISHSTATE__CODE eq 'PUBLISHED'`,
    "INDICATOR__CODE,YEAR__CODE,COUNTRY__CODE,DISPLAY",
    60_000,
    "FACT_NCD_CCS",
  );
  if (!rows) return [];

  // `${code}|${year}|${iso3}` → 1 | 0. Yes/No only; every other DISPLAY value
  // ("Don't know", "No response", "NR", "Not applicable", "88", screening-method
  // free text) is dropped rather than coerced into a policy absence.
  const answer = new Map<string, number>();
  for (const r of rows) {
    const display = String(r.DISPLAY ?? "").trim();
    const value = display === "Yes" ? 1 : display === "No" ? 0 : null;
    if (value === null) continue;
    const code = String(r.INDICATOR__CODE ?? "");
    const year = Number(r.YEAR__CODE);
    const iso3 = String(r.COUNTRY__CODE ?? "");
    if (!code.startsWith("NCD_CCS_") || !Number.isFinite(year) || !iso3) continue;
    answer.set(`${code.slice(8)}|${year}|${iso3}`, value);
  }

  const out: IndicatorData[] = [];

  for (const c of CCS_COMPOSITES) {
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const iso3 of ISO3_COUNTRIES) {
      const pts: Array<{ year: number; value: number | null }> = [];
      for (const year of CCS_YEARS) {
        let answered = 0;
        let yes = 0;
        for (const item of c.items) {
          const v = answer.get(`${item}|${year}|${iso3}`);
          if (v === undefined) continue;
          answered++;
          yes += v;
        }
        // Fixed denominator or nothing: a count over a shrinking item list is
        // not comparable with the same count in another round.
        if (answered === c.items.length) pts.push({ year, value: yes });
      }
      const series = toSeries(pts);
      if (series.length >= 2) byCountry.set(iso3, series);
    }
    if (byCountry.size < 8) {
      console.warn(`  [who-xmart] ${c.id}: only ${byCountry.size} countries — skipped`);
      continue;
    }
    out.push({
      spec: {
        id: c.id, label_es: c.label_es, label_en: c.label_en, unit: c.unit,
        good_direction: "up", pillars: c.pillars,
        source_key: "WHO_XMART",
        source_name: "OMS · xMart, Encuesta de Capacidad de País para ENT",
        citation_prefix: c.citation_prefix,
        source_url: (iso3: string) => ccsUrl(iso3, c.citeItem),
      },
      byCountry,
    });
  }

  for (const b of CCS_BINARIES) {
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const iso3 of ISO3_COUNTRIES) {
      const pts = CCS_YEARS.map((year) => ({
        year,
        value: answer.get(`${b.code}|${year}|${iso3}`) ?? null,
      }));
      const series = toSeries(pts);
      if (series.length >= 2) byCountry.set(iso3, series);
    }
    if (byCountry.size < 8) {
      console.warn(`  [who-xmart] ${b.id}: only ${byCountry.size} countries — skipped`);
      continue;
    }
    out.push({
      spec: {
        id: b.id, label_es: b.label_es, label_en: b.label_en,
        unit: "1 = sí, 0 = no", good_direction: "up", pillars: b.pillars,
        source_key: "WHO_XMART",
        source_name: "OMS · xMart, Encuesta de Capacidad de País para ENT",
        citation_prefix: b.citation_prefix,
        source_url: (iso3: string) => ccsUrl(iso3, b.code),
      },
      byCountry,
    });
  }

  return out;
}

// ─── MPOWER / WHO Report on the Global Tobacco Epidemic ──────────────────────

interface TobaccoPick {
  id: string;
  code: string;           // INDICATOR_FK__CODE
  label_es: string;
  label_en: string;       // REF_GHO_INDICATOR TITLE, verbatim
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  citation_prefix: string;
}

/**
 * The seven MPOWER achievement scores are WHO's own 1–5 grading of each policy
 * measure (5 = complete, best-practice implementation), plus the numeric tax,
 * price-affordability and smoke-free-coverage companions. All of them carry a
 * null `SEX_FK__CODE`; none of them duplicates the prevalence series Futuros
 * already holds from GHO/PAHO.
 */
const TOBACCO_PICKS: TobaccoPick[] = [
  {
    id: "whoxmart_mpower_monitor", code: "M_Group",
    label_es: "MPOWER · Vigilancia del consumo de tabaco (puntaje 1-5)",
    label_en: "Monitor", unit: "puntaje MPOWER (1-5)", good_direction: "up",
    pillars: ["salud"], citation_prefix: "whoxmart-mpowerm",
  },
  {
    id: "whoxmart_mpower_protect", code: "P_Group",
    label_es: "MPOWER · Protección frente al humo de tabaco (puntaje 1-5)",
    label_en: "Protect from tobacco smoke", unit: "puntaje MPOWER (1-5)",
    good_direction: "up", pillars: ["salud"], citation_prefix: "whoxmart-mpowerp",
  },
  {
    id: "whoxmart_mpower_warn", code: "W_Group",
    label_es: "MPOWER · Advertencias sanitarias en los envases (puntaje 1-5)",
    label_en: "Warn about the dangers of tobacco", unit: "puntaje MPOWER (1-5)",
    good_direction: "up", pillars: ["salud"], citation_prefix: "whoxmart-mpowerw",
  },
  {
    id: "whoxmart_mpower_massmedia", code: "W-MM_Group",
    label_es: "MPOWER · Campañas antitabaco en medios masivos (puntaje 1-5)",
    label_en: "Anti-tobacco mass media campaigns", unit: "puntaje MPOWER (1-5)",
    good_direction: "up", pillars: ["salud"], citation_prefix: "whoxmart-mpowerwmm",
  },
  {
    id: "whoxmart_mpower_enforce", code: "E_Group",
    label_es: "MPOWER · Prohibición de la publicidad de tabaco (puntaje 1-5)",
    label_en: "Enforce bans on tobacco advertising", unit: "puntaje MPOWER (1-5)",
    good_direction: "up", pillars: ["salud"], citation_prefix: "whoxmart-mpowere",
  },
  {
    id: "whoxmart_mpower_offer", code: "O_Group",
    label_es: "MPOWER · Ayuda para dejar de fumar (puntaje 1-5)",
    label_en: "Offer help to quit tobacco use", unit: "puntaje MPOWER (1-5)",
    good_direction: "up", pillars: ["salud"], citation_prefix: "whoxmart-mpowero",
  },
  {
    id: "whoxmart_mpower_raise_taxes", code: "R_Group",
    label_es: "MPOWER · Impuestos al tabaco (puntaje 1-5)",
    label_en: "Raise taxes on tobacco", unit: "puntaje MPOWER (1-5)",
    good_direction: "up", pillars: ["salud", "trabajo-economia"],
    citation_prefix: "whoxmart-mpowerr",
  },
  {
    id: "whoxmart_tobacco_total_tax", code: "R_total_tax_estimate",
    label_es: "Impuestos totales sobre el precio de la marca de cigarrillos más vendida",
    label_en: "Most sold brand of cigarettes - Taxes as a % of price: total tax",
    unit: "% del precio de venta", good_direction: "up",
    pillars: ["salud", "trabajo-economia"], citation_prefix: "whoxmart-tobtax",
  },
  {
    id: "whoxmart_tobacco_specific_excise", code: "R_Sp_excise_estimate",
    label_es: "Impuesto específico al consumo sobre el precio de la marca más vendida",
    label_en: "Most sold brand of cigarettes - Taxes as a % of price: specific excise",
    unit: "% del precio de venta", good_direction: "up",
    pillars: ["salud", "trabajo-economia"], citation_prefix: "whoxmart-tobexcise",
  },
  {
    // Higher = cigarettes cost more of an average income = LESS affordable,
    // which is the public-health goal; hence good_direction "up".
    id: "whoxmart_tobacco_affordability", code: "R_afford_gdp",
    label_es: "Asequibilidad del tabaco: % del PIB per cápita para comprar 2.000 cigarrillos",
    label_en:
      "Affordability of cigarettes: percentage of GDP per capita required to purchase 2000 cigarettes of the most sold brand",
    unit: "% del PIB per cápita", good_direction: "up",
    pillars: ["salud", "trabajo-economia"], citation_prefix: "whoxmart-tobafford",
  },
  {
    id: "whoxmart_smokefree_places", code: "P_count_places_sf",
    label_es: "Tipos de espacios públicos libres de humo por ley nacional (de 8)",
    label_en: "Number of places smoke-free (national legislation)",
    unit: "espacios cubiertos (0-8)", good_direction: "up",
    pillars: ["salud", "justicia-estado-derecho"], citation_prefix: "whoxmart-smokefree",
  },
];

/** The exact MPOWER record behind a country's series. */
function tobaccoUrl(iso3: string, code: string): string {
  const filter = `COUNTRY_FK__CODE eq '${iso3}' and INDICATOR_FK__CODE eq '${code}'`;
  return `${XMART}/TOBACCO/FACT_TOBACCO?$filter=${encodeURIComponent(filter)}`;
}

async function runTobacco(): Promise<IndicatorData[]> {
  const codes = "(" + TOBACCO_PICKS.map((p) => `'${p.code}'`).join(",") + ")";
  const rows = await odata(
    "TOBACCO/FACT_TOBACCO",
    `COUNTRY_FK__CODE in ${IN_LIST} and INDICATOR_FK__CODE in ${codes}`,
    "INDICATOR_FK__CODE,YEAR_FK__CODE,COUNTRY_FK__CODE,SEX_FK__CODE,ValueNumeric",
    40_000,
    "FACT_TOBACCO",
  );
  if (!rows) return [];

  const thisYear = new Date().getFullYear();
  // code → iso3 → year → value
  const store = new Map<string, Map<string, Map<number, number>>>();
  for (const r of rows) {
    // SEX pin: every policy indicator we ship is sex-agnostic and WHO codes that
    // as a null member. A BTSX/MLE/FMLE row here would mean a prevalence code
    // slipped into the list — drop it rather than double-count across sexes.
    if (r.SEX_FK__CODE != null) continue;
    if (r.ValueNumeric == null) continue;          // discards the ". . ." / "—" sentinels
    const value = Number(r.ValueNumeric);
    const year = Number(r.YEAR_FK__CODE);          // Edm.String in this mart
    const iso3 = String(r.COUNTRY_FK__CODE ?? "");
    const code = String(r.INDICATOR_FK__CODE ?? "");
    if (!Number.isFinite(value) || !Number.isFinite(year) || year > thisYear || !iso3) continue;
    let byIso = store.get(code);
    if (!byIso) { byIso = new Map(); store.set(code, byIso); }
    let byYear = byIso.get(iso3);
    if (!byYear) { byYear = new Map(); byIso.set(iso3, byYear); }
    byYear.set(year, value);
  }

  const out: IndicatorData[] = [];
  for (const p of TOBACCO_PICKS) {
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso3, byYear] of store.get(p.code) ?? []) {
      const series = toSeries([...byYear].map(([year, value]) => ({ year, value })));
      if (series.length >= 2) byCountry.set(iso3, series);
    }
    if (byCountry.size < 8) {
      console.warn(`  [who-xmart] ${p.id}: only ${byCountry.size} countries — skipped`);
      continue;
    }
    out.push({
      spec: {
        id: p.id, label_es: p.label_es, label_en: p.label_en, unit: p.unit,
        good_direction: p.good_direction, pillars: p.pillars,
        source_key: "WHO_XMART",
        source_name: "OMS · xMart, Informe sobre la epidemia mundial de tabaquismo (MPOWER)",
        citation_prefix: p.citation_prefix,
        source_url: (iso3: string) => tobaccoUrl(iso3, p.code),
      },
      byCountry,
    });
  }
  return out;
}

export const adapterWHOxMart: Adapter = {
  name: "WHO xMart (NCD Country Capacity Survey + MPOWER)",
  run: async () => {
    // Failure-isolated per fact table: a dead TOBACCO mart must not cost us the
    // CCS series, and neither may ever throw into the ingest.
    const [ccs, tobacco] = await Promise.all([
      runCcs().catch((e) => {
        console.warn(`  [who-xmart] CCS failed: ${(e as Error).message}`);
        return [] as IndicatorData[];
      }),
      runTobacco().catch((e) => {
        console.warn(`  [who-xmart] MPOWER failed: ${(e as Error).message}`);
        return [] as IndicatorData[];
      }),
    ]);
    return [...ccs, ...tobacco];
  },
};
