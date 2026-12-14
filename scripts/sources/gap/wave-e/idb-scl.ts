/**
 * IDB SCL Data — harmonised LAC household surveys (data.iadb.org CKAN).
 *
 * The Inter-American Development Bank's Social Sector (SCL) re-processes every
 * national household survey in the region — EPH, PNADC, CASEN, GEIH, ENAHO,
 * ENEMDU, LFS, ECVMAS … — into ONE comparable variable dictionary. That is a
 * layer Futuros did not have: the corpus already carries poverty, Gini and
 * unemployment from twenty national statistical offices plus CEPALSTAT and the
 * World Bank, but nothing that says, on the same definition across 23 countries,
 * *what share of the labour force actually contributes to social security*,
 * *how many over-65s draw any pension at all*, *how many households live on a
 * dirt floor* or *how many are reached by a conditional-cash-transfer*. Those
 * are the facts this adapter ingests.
 *
 * Transport (keyless, verified live 2026-08-18)
 * ---------------------------------------------
 * data.iadb.org runs CKAN with the DataStore extension, and its
 * `datastore_search_sql` action answers real SQL against the uploaded table.
 * The SCL package (`social-indicators-of-latin-america-and-the-caribbean`)
 * publishes **one resource per indicator** — 531 of them — each a long-format
 * table of every disaggregation cell the surveys support. So the national-total
 * series is one selective `SELECT … WHERE` per indicator, ~450 rows, ~1 s. No
 * microdata is downloaded; nothing is aggregated client-side. Twenty-seven
 * indicators cost well under a minute and a few hundred KB.
 *
 * Shape gotchas, all measured on the live tables:
 *   - EVERY column is TEXT, including `year` and `value`. `"value"::float` works
 *     inside SQL; on the wire the values arrive as strings and are cast here.
 *   - `value` is a PROPORTION (0–1), not a percentage, even though the
 *     dictionary's own labels say "Porcentaje de…". The dictionary resource
 *     carries a `valuetype` column (`pct` | `dispersion` | `level` | …); every
 *     `pct` series is multiplied by 100 here and every non-`pct` one is left
 *     alone. Values outside [0, 1] on a `pct` series are dropped as malformed.
 *   - The national total is NOT `area='Total'` alone. Ten dimension columns must
 *     all be pinned: idgeo, area, sex, age, quintile, education_level,
 *     ethnicity, disability, migration, language, management, funding. Pinning
 *     only some of them silently sums a country-year three or five times over —
 *     CRI 2010 returns five rows (person_with_disability / no_disability /
 *     Migrant / Non-migrant / Total) that all look like national totals.
 *   - With all twelve pinned, one row per country-year is the rule; the one
 *     exception found while spot-checking resources is BRA 1998 in
 *     `empleo_publico`, which returns three BRA-PNAD rows
 *     with samples 151,963 / 150,750 / 155,732. Rule applied: keep the row with
 *     the LARGEST `sample`, tie-broken by the smaller value, so the pick is
 *     deterministic instead of dependent on row order.
 *   - `isoalpha3` also carries BHS and BRB, which are not Futuros geographies;
 *     they are filtered out. CUB is absent from every SCL indicator (no
 *     harmonisable public household survey), so 24 geos is the ceiling and 23
 *     the practical one — HTI has a single survey year (2012, ECVMAS) in most
 *     indicators and therefore fails the two-observation rule.
 *   - Coverage is per indicator, never uniform: the labour series reach back to
 *     1986 for BRA/CRI/URY while the poverty-class and housing series start in
 *     2003; GUY appears only 2017-2021, SUR 2017 & 2022, JAM stops in 2016,
 *     NIC in 2014, TTO in 2015. Latest-value logic must be per country.
 *   - No projections: every point is a survey round. The newest year in the
 *     whole package is 2023, so rule 7 (no forecasts as observations) is
 *     satisfied structurally, and a `year > current year` guard is kept anyway.
 *
 * Labels are NOT written here. They are read from the package's own
 * `Indicators Dictionary` resource (`label_es` / `label_en` per indicator code),
 * so the Spanish and English strings on the tile are the publisher's. An
 * indicator whose code is missing from the dictionary is skipped rather than
 * labelled by hand.
 *
 * Citations: `datastore_search` on the same resource, filtered to the country
 * and to the exact twelve-dimension national-total slice. Verified 200 with
 * different bodies per country (BRA 13,920 bytes / 19 records vs PER 15,161
 * bytes / 21 records on the vulnerability resource) — it returns the very rows
 * the series is built from. There is no per-country HTML page on data.iadb.org:
 * the CKAN resource view is a JS DataStore preview whose HTML shell is
 * byte-identical for every country, which would not survive check-source-links.
 *
 * What was deliberately NOT ingested
 * ----------------------------------
 *   - The **IDB SIMS** labour database (resource 31b6bf70…): its licence is
 *     CC BY-NC-**ND** (no derivatives) and its variables are the same
 *     harmonisation republished under a stricter licence — `formalidad_1/3`,
 *     `subempleo`, `pensionista_65_mas` are literally the same series. Its
 *     8.03-million-row single table also cannot be queried: any `SELECT` that
 *     must scan it (even one pinned to a single country) hits the endpoint's
 *     60 s limit with `{"query":["Query took too long"]}`; only early-exiting
 *     `LIMIT` probes return. SCL gives the same facts under CC BY 4.0 in 1 s.
 *   - The **OLAS/SCL WASH** table (resource fdfe9fab…): the same WASH variables
 *     (`aguafred_ch`, `sanred_ch`, …) again, but interpolated — it carries
 *     `status_value ∈ {observed, interpolated}` and `value_smooth`. Futuros
 *     takes the un-smoothed survey estimates from SCL instead.
 *   - Poverty / extreme poverty / Gini / unemployment / NEET / mean years of
 *     schooling / household internet / electricity access / improved-or-safely-
 *     managed water and sanitation: already in the corpus (see the DROPPED list
 *     at the bottom of this file for the exact colliding indicator ids).
 *
 * Licence: CC BY 4.0 (`license_id: "cc-by"`, "Creative Commons Attribution 4.0
 * International" from `package_show`). Attribution only — no non-commercial and
 * no share-alike leg, which is what makes SCL preferable to SIMS here.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, mapLimit, toSeries,
} from "../../lib";

const SQL_ENDPOINT = "https://data.iadb.org/api/3/action/datastore_search_sql?sql=";

/** The package's own variable dictionary: indicator code → label_es/label_en/valuetype. */
const DICT_RESOURCE = "f786c09e-7602-41a6-be52-d8a09f12f56e";

/**
 * The twelve dimension columns that must ALL be pinned to get the national
 * total exactly once. Pinning fewer double-counts (see the header).
 */
const TOTAL_SLICE: Array<[string, string]> = [
  ["idgeo", "country"],
  ["area", "Total"],
  ["sex", "Total"],
  ["age", "Total"],
  ["quintile", "Total"],
  ["education_level", "Total"],
  ["ethnicity", "Total"],
  ["disability", "Total"],
  ["migration", "Total"],
  ["language", "Total"],
  ["management", "Total"],
  ["funding", "Total"],
];

const WHERE_TOTAL = TOTAL_SLICE.map(([c, v]) => `"${c}"='${v}'`).join(" AND ");

interface Pick {
  /** CKAN resource uuid — one resource per indicator, stable. */
  resource: string;
  /** The `indicator` code the resource must contain; guards a resource reshuffle. */
  code: string;
  id: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  citation_prefix: string;
}

/**
 * 27 indicators. Every one was measured against the live table before being
 * listed here; the geo counts in the comments are countries with >= 2 national
 * observations, which is what ingest actually keeps.
 */
const PICKS: Pick[] = [
  // ── Formalidad y seguridad social contributiva ─────────────────────────────
  {
    resource: "5cb9e985-5a68-4897-bf70-982671e5d09e", code: "formalidad_1",
    id: "idb_scl_formalidad_pea", unit: "% de la PEA", good_direction: "up",
    pillars: ["trabajo-economia", "cohesion-social-inclusion"],
    citation_prefix: "idbscl-formalidad-pea",
  }, // 20 geos, 2003-2023
  {
    resource: "bda00738-913e-4d6a-a065-e444fa389b3d", code: "formalidad_3",
    id: "idb_scl_formalidad_asalariados", unit: "% de los asalariados", good_direction: "up",
    pillars: ["trabajo-economia", "cohesion-social-inclusion"],
    citation_prefix: "idbscl-formalidad-asal",
  }, // 20 geos, 2003-2023
  // ── Estructura del empleo ──────────────────────────────────────────────────
  {
    resource: "6208c77a-a239-4fae-aad7-0709c41b80e5", code: "empleo_publico",
    id: "idb_scl_empleo_publico", unit: "% de los ocupados", good_direction: "neutral",
    pillars: ["trabajo-economia", "gobernanza-democratica"],
    citation_prefix: "idbscl-empleo-publico",
  }, // 23 geos, 1986-2023
  {
    resource: "0073815a-7968-43bc-a052-480cf3a26dda", code: "subempleo",
    id: "idb_scl_subempleo", unit: "% de los ocupados", good_direction: "down",
    pillars: ["trabajo-economia"], citation_prefix: "idbscl-subempleo",
  }, // 22 geos, 1986-2023
  {
    resource: "8bfbcf92-61d5-4bf5-8067-8351d668c242", code: "tasa_independientes",
    id: "idb_scl_autoempleo", unit: "% de los ocupados", good_direction: "neutral",
    pillars: ["trabajo-economia"], citation_prefix: "idbscl-autoempleo",
  }, // 23 geos, 1986-2023
  {
    resource: "2a80b351-c8cb-4427-bca6-f088a0ae3027", code: "tasa_contrato_indefinido",
    id: "idb_scl_contrato_indefinido", unit: "% de los asalariados", good_direction: "up",
    pillars: ["trabajo-economia"], citation_prefix: "idbscl-contrato-indef",
  }, // 18 geos, 1990-2023
  {
    resource: "aabe8dcf-a2f5-4289-8940-ac6edefecd83", code: "tasa_sinremuneracion",
    id: "idb_scl_ocupados_sin_remuneracion", unit: "% de los ocupados", good_direction: "down",
    pillars: ["trabajo-economia", "cohesion-social-inclusion"],
    citation_prefix: "idbscl-sin-remuneracion",
  }, // 23 geos, 1989-2023
  {
    resource: "12da4217-dc59-4356-b795-a2b87237d052", code: "saltotal_menor_salmin",
    id: "idb_scl_ingreso_bajo_salario_minimo", unit: "% de los ocupados", good_direction: "down",
    pillars: ["trabajo-economia", "cohesion-social-inclusion"],
    citation_prefix: "idbscl-bajo-salmin",
  }, // 22 geos, 1986-2023
  // ── Pensiones y protección social ──────────────────────────────────────────
  {
    resource: "bd87a663-767e-4b90-a8e4-4b532269d92f", code: "pensionista_65_mas",
    id: "idb_scl_cobertura_pension_65", unit: "% de la población de 65+", good_direction: "up",
    pillars: ["cohesion-social-inclusion", "trabajo-economia"],
    citation_prefix: "idbscl-pension-65",
  }, // 19 geos, 2003-2023
  {
    resource: "86bb1cf0-baea-4cc6-bfc6-6b1843c3d561", code: "pensionista_cont_65_mas",
    id: "idb_scl_pension_contributiva_65", unit: "% de la población de 65+", good_direction: "up",
    pillars: ["cohesion-social-inclusion", "trabajo-economia"],
    citation_prefix: "idbscl-pension-cont-65",
  }, // 19 geos, 2003-2023
  {
    resource: "273f85c0-162c-4b37-a2d3-0464d2b41246", code: "ptmc_ch",
    id: "idb_scl_poblacion_hogares_ptmc", unit: "% de la población", good_direction: "neutral",
    pillars: ["cohesion-social-inclusion"], citation_prefix: "idbscl-ptmc",
  }, // 13 geos, 2003-2023
  // ── Clases de ingreso y hogares ────────────────────────────────────────────
  {
    resource: "145dd6bf-ff56-4dbb-88db-04065cf2d3b0", code: "vulnerable",
    id: "idb_scl_poblacion_vulnerable", unit: "% de la población", good_direction: "down",
    pillars: ["cohesion-social-inclusion", "trabajo-economia"],
    citation_prefix: "idbscl-vulnerable",
  }, // 23 geos, 2003-2023
  {
    resource: "5dd44942-1e7a-47db-83f9-f35681cabd2c", code: "middle",
    id: "idb_scl_clase_media", unit: "% de la población", good_direction: "up",
    pillars: ["cohesion-social-inclusion", "trabajo-economia"],
    citation_prefix: "idbscl-clase-media",
  }, // 23 geos, 2003-2023
  {
    resource: "4f63fdb6-a974-4aa5-9cf0-fd4ff96b46fc", code: "ylmfem_ch",
    id: "idb_scl_ingreso_laboral_mujeres", unit: "% del ingreso laboral del hogar",
    good_direction: "up", pillars: ["cohesion-social-inclusion", "trabajo-economia"],
    citation_prefix: "idbscl-ingreso-mujeres",
  }, // 23 geos, 2003-2023
  {
    resource: "fd346121-77d7-4067-941a-89138d4260e2", code: "indexrem",
    id: "idb_scl_hogares_con_remesas", unit: "% de los hogares", good_direction: "neutral",
    pillars: ["trabajo-economia", "cohesion-social-inclusion"],
    citation_prefix: "idbscl-hogares-remesas",
  }, // 15 geos, 2003-2023
  {
    resource: "144cef5d-0301-42f6-8ab2-e93de0413519", code: "jefa_ch",
    id: "idb_scl_jefatura_femenina", unit: "% de los hogares", good_direction: "neutral",
    pillars: ["cohesion-social-inclusion"], citation_prefix: "idbscl-jefatura-fem",
  }, // 23 geos, 2003-2023
  {
    resource: "f5a95b3f-f430-4cb8-aeae-2de05d410618", code: "unip_ch",
    id: "idb_scl_hogares_unipersonales", unit: "% de los hogares", good_direction: "neutral",
    pillars: ["cohesion-social-inclusion"], citation_prefix: "idbscl-unipersonales",
  }, // 23 geos, 2003-2023
  {
    resource: "d9a348a0-8152-4eb0-bc5f-1a8637c99796", code: "pindi_ci",
    id: "idb_scl_poblacion_indigena", unit: "% de la población", good_direction: "neutral",
    pillars: ["cohesion-social-inclusion"], citation_prefix: "idbscl-indigena",
  }, // 11 geos, 2003-2023
  // ── Vivienda ───────────────────────────────────────────────────────────────
  {
    resource: "c25344ea-30b7-41ae-919d-9d8ff438647e", code: "dirtf_ch",
    id: "idb_scl_pisos_de_tierra", unit: "% de los hogares", good_direction: "down",
    pillars: ["cohesion-social-inclusion", "infraestructura"],
    citation_prefix: "idbscl-pisos-tierra",
  }, // 18 geos, 2003-2023
  {
    resource: "1f4da1a0-e5dd-427c-b63b-ca8382ee84d3", code: "hacinamiento_ch",
    id: "idb_scl_personas_por_habitacion", unit: "personas por habitación",
    good_direction: "down", pillars: ["cohesion-social-inclusion", "infraestructura"],
    citation_prefix: "idbscl-hacinamiento",
  }, // 17 geos, 2003-2023 — valuetype "dispersion": NOT rescaled
  {
    resource: "206ade28-01dc-4add-a745-0dc8577a8422", code: "estable_ch",
    id: "idb_scl_tenencia_estable", unit: "% de los hogares", good_direction: "up",
    pillars: ["cohesion-social-inclusion", "infraestructura"],
    citation_prefix: "idbscl-tenencia-estable",
  }, // 19 geos, 2003-2023
  // ── Agua y saneamiento: la MEZCLA de fuentes, no el agregado "mejorada" ─────
  {
    resource: "7266b40b-174a-4211-b641-c690334cd89b", code: "aguafred_ch",
    id: "idb_scl_agua_red_distribucion", unit: "% de los hogares", good_direction: "up",
    pillars: ["infraestructura", "salud"], citation_prefix: "idbscl-agua-red",
  }, // 21 geos, 2003-2023
  {
    resource: "762ecdef-a6c5-449b-b9f5-f40d92ea01e2", code: "aguafcamion_ch",
    id: "idb_scl_agua_camion_cisterna", unit: "% de los hogares", good_direction: "down",
    pillars: ["infraestructura", "salud"], citation_prefix: "idbscl-agua-camion",
  }, // 17 geos, 2003-2023
  {
    resource: "9857a763-ae0e-4099-bb34-5c68ce5a3c2d", code: "aguafsuperficial_ch",
    id: "idb_scl_agua_superficial", unit: "% de los hogares", good_direction: "down",
    pillars: ["infraestructura", "salud"], citation_prefix: "idbscl-agua-superficial",
  }, // 18 geos, 2003-2023
  {
    resource: "c399b7d4-fe23-4438-8247-183683d2d09e", code: "sanred_ch",
    id: "idb_scl_saneamiento_red_cloacal", unit: "% de los hogares", good_direction: "up",
    pillars: ["infraestructura", "salud"], citation_prefix: "idbscl-san-red",
  }, // 20 geos, 2003-2023
  {
    resource: "138d7d75-7deb-414a-9fac-ab124ea4ffc0", code: "sanseptic_ch",
    id: "idb_scl_saneamiento_septico", unit: "% de los hogares", good_direction: "neutral",
    pillars: ["infraestructura", "salud"], citation_prefix: "idbscl-san-septico",
  }, // 20 geos, 2003-2023
  {
    resource: "3877bb85-e2ea-48dd-a2cf-afeed6a51e6d", code: "sinsan_ch",
    id: "idb_scl_sin_instalacion_sanitaria", unit: "% de los hogares", good_direction: "down",
    pillars: ["infraestructura", "salud"], citation_prefix: "idbscl-sin-saneamiento",
  }, // 20 geos, 2003-2023
];

interface DictEntry { label_es: string; label_en: string; valuetype: string | null }

interface SqlRow { [k: string]: string | null }

/** POST-less CKAN SQL. Returns null on transport failure OR success:false. */
async function sql(query: string): Promise<SqlRow[] | null> {
  const url = SQL_ENDPOINT + encodeURIComponent(query);
  const json = await fetchJson<{ success?: boolean; result?: { records?: SqlRow[] } }>(url, {
    retries: 2, timeoutMs: 90_000,
  });
  if (!json?.success || !json.result?.records) return null;
  return json.result.records;
}

/** The per-country citation: the exact national-total rows, as CKAN returns them. */
function citationUrl(resource: string, iso3: string): string {
  const filters = JSON.stringify(
    Object.fromEntries([...TOTAL_SLICE, ["isoalpha3", iso3]]),
  );
  return (
    "https://data.iadb.org/api/3/action/datastore_search?resource_id=" +
    resource + "&limit=200&filters=" + encodeURIComponent(filters)
  );
}

export const adapterIDBSocialIndicators: Adapter = {
  name: "IDB SCL — Social Indicators of Latin America and the Caribbean",
  run: async () => {
    // 1. The publisher's own label dictionary. No dictionary ⇒ no labels ⇒ stop.
    const dictRows = await sql(
      `SELECT "indicator", "label_es", "label_en", "valuetype" FROM "${DICT_RESOURCE}"`,
    );
    if (!dictRows?.length) {
      console.warn("  [idb-scl] indicator dictionary unavailable — no labels, nothing emitted");
      return [];
    }
    const dict = new Map<string, DictEntry>();
    for (const r of dictRows) {
      const code = r.indicator;
      if (!code || !r.label_es || !r.label_en) continue;
      dict.set(code, { label_es: r.label_es, label_en: r.label_en, valuetype: r.valuetype });
    }

    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const thisYear = new Date().getUTCFullYear();
    const out: IndicatorData[] = [];

    // 2. One selective query per indicator. Concurrency 3: the endpoint enforces
    //    a 60 s per-query budget and starts timing out under heavier parallelism.
    const results = await mapLimit(PICKS, 3, async (pick) => {
      const meta = dict.get(pick.code);
      if (!meta) {
        console.warn(`  [idb-scl] ${pick.code}: absent from the dictionary — skipped`);
        return null;
      }
      const rows = await sql(
        `SELECT "isoalpha3", "year", "value", "sample", "indicator" ` +
        `FROM "${pick.resource}" WHERE ${WHERE_TOTAL} AND "value" IS NOT NULL`,
      );
      if (!rows?.length) {
        console.warn(`  [idb-scl] ${pick.code}: query returned nothing — skipped`);
        return null;
      }
      // Guard: the resource must actually hold the indicator we planned for.
      const seen = rows[0].indicator;
      if (seen !== pick.code) {
        console.warn(`  [idb-scl] ${pick.resource} holds "${seen}", expected "${pick.code}" — skipped`);
        return null;
      }

      const isPct = meta.valuetype === "pct";
      // iso3 → year → {value, sample}; largest sample wins, then smaller value.
      const best = new Map<string, Map<number, { value: number; sample: number }>>();
      for (const r of rows) {
        const iso = (r.isoalpha3 ?? "").toUpperCase();
        if (!ours.has(iso)) continue;                       // drops BHS / BRB
        const year = parseInt(r.year ?? "", 10);
        if (!Number.isFinite(year) || year < 1980 || year > thisYear) continue;
        const raw = Number(r.value);
        if (!Number.isFinite(raw)) continue;
        if (isPct && (raw < 0 || raw > 1.0001)) continue;   // malformed share
        const sample = Number(r.sample);
        const value = isPct ? raw * 100 : raw;
        const perYear = best.get(iso) ?? new Map();
        const prev = perYear.get(year);
        const cand = { value, sample: Number.isFinite(sample) ? sample : 0 };
        if (!prev || cand.sample > prev.sample ||
            (cand.sample === prev.sample && cand.value < prev.value)) {
          perYear.set(year, cand);
        }
        best.set(iso, perYear);
      }

      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, perYear] of best) {
        const series = toSeries(
          [...perYear.entries()].map(([year, v]) => ({ year, value: v.value })),
        );
        if (series.length >= 2) byCountry.set(iso, series);
      }
      if (byCountry.size < 8) {
        console.warn(`  [idb-scl] ${pick.code}: only ${byCountry.size} countries — skipped`);
        return null;
      }

      const spec: IndicatorSpec = {
        id: pick.id,
        label_es: meta.label_es,
        label_en: meta.label_en,
        unit: pick.unit,
        good_direction: pick.good_direction,
        pillars: pick.pillars,
        source_key: "IDB_SCL",
        source_name: "BID · SCL Data (encuestas de hogares armonizadas)",
        citation_prefix: pick.citation_prefix,
        source_url: (iso3: string) => citationUrl(pick.resource, iso3),
      };
      return { spec, byCountry } satisfies IndicatorData;
    });

    for (const r of results) if (r) out.push(r);
    return out;
  },
};

/**
 * DROPPED AS DUPLICATES — checked against the 674 indicator ids currently in
 * public/data/parameter-cache before any of the above was written:
 *   pobreza / pobreza_extrema / pobreza_moderada  → cepal_pobreza, wb_pip_pov300,
 *       wb_pip_pov830, unsdg_extreme_poverty and 14 national-office series
 *       (indec_pobreza, casen_chl_pobreza_ingresos, inei_per_pobreza, …).
 *   gini / gini per hora                          → si_pov_gini, cepal_gini,
 *       owid_gini + 12 national Ginis.
 *   tasa_desempleo                                → ilo_unemployment_rate,
 *       sl_uem_totl_zs, cepal_desempleo + 12 national series.
 *   nini (NEET)                                   → ilo_neet_rate, sl_uem_neet_zs.
 *   años de escolaridad promedio                  → owid_mean_years_schooling.
 *   asistencia / conclusión por nivel             → UNESCO UIS (already wired).
 *   hogares con internet                          → cepal_hogares_internet,
 *       itu_households_with_computer.
 *   hogares con electricidad                      → unsdg_electricity_access,
 *       se4all_electricity_access_rural.
 *   agua mejorada / agua gestionada de forma segura → sh_h2o_smdw_zs,
 *       unicef_basic_water, cepal_agua_potable.
 *   saneamiento mejorado / gestionado de forma segura → cepal_saneamiento,
 *       hidr_sanitation_urban_rural_gap.
 *   migrantes como % de la población              → cepal_net_migration.
 *   tasa de informalidad laboral (ICLS)           → ilo_informal_rate. The two
 *       `formalidad_*` series shipped above are the social-security-contribution
 *       definition on an EAP and a salaried-worker denominator — a different
 *       measurement, and the one the pension series is consistent with — so they
 *       are ingested, but the ICLS-style informality rate is NOT re-ingested.
 *
 * DROPPED FOR COVERAGE (measured, below the 8-country floor or below 2 obs):
 *   discapacidad (Washington Group) 6 geos · población afrodescendiente 7 geos ·
 *   defecación al aire libre 4 geos · tratamiento del agua en el hogar 5 geos ·
 *   pensión no contributiva de la vejez 11 geos but values up to 4.15 on a `pct`
 *   variable (malformed) · razón de dependencia de ingresos 8 geos with the same
 *   out-of-range problem · "hogares con jefatura económica femenina" 23 geos but
 *   values 1.75–4.35 on a `pct` variable, i.e. not a share — reported upstream-
 *   shaped, not ingested.
 */
