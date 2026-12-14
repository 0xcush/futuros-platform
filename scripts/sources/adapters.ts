/**
 * Multi-source adapters. Each returns IndicatorData[] (normalized per-country
 * series). Adapters are independent and failure-isolated: a dead endpoint
 * yields [] for that source, never a thrown ingest.
 *
 * Live-verified reachable from a normal network (2026-06-03):
 *   WHO GHO, UNESCO UIS, OpenAlex, Climate Watch, UN SDG, UNHCR,
 *   OWID (GitHub CSV), GitHub Innovation Graph (CSV).
 * IMF DataMapper is included but Akamai-blocks some datacenter IPs; it
 * degrades to [] when unreachable.
 */

import * as XLSX from "xlsx";
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  ISO3_COUNTRIES, ISO3_TO_ISO2, ISO3_TO_M49, M49_TO_ISO3,
  fetchJson, fetchText, fetchBuffer, parseCsv, toSeries, mapLimit, sleep,
  makeSdmxAdapter, makeDbnomicsAdapter, unzipFindCsv, BROWSER_UA,
} from "./lib";
import { GAP_ADAPTERS } from "./gap";
import { FRONTIER_ADAPTERS } from "./frontier";
import { emberCountryUrl } from "./gap/ember-links";
import { liveWbIndicatorCode } from "../../src/lib/source-registry";
import zlib from "node:zlib";
import { downloadTemp, xlsxSheetNames, xlsxSheet } from "./xlsx";
import { adapterPeeringDB, cumulativeCountByYear } from "./adapters/peeringdb";
import { adapterGEM } from "./adapters/gem";

export { cumulativeCountByYear };

const THIS_YEAR = new Date().getFullYear();
const isOurs = (iso3: string) => (ISO3_COUNTRIES as readonly string[]).includes(iso3);

// ─── WHO Global Health Observatory (OData) → salud ───────────────────────────

const WHO_INDICATORS: Array<{ code: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  // NB UHC_INDEX_REPORTED is registered once, further down, with the canonical
  // ES unit ("índice 0–100"). It used to appear twice, so the adapter fetched
  // the same WHO series twice and the ingest wrote `who_uhc_index` TWICE into
  // every salud cell — one 2023 observation counted twice in every freshness
  // census. Same defect as `human-development-index` in the OWID grapher list.
  {
    // WHO/UN MMEIG estimates run to 2023 here. The OWID grapher
    // (`maternal-mortality-ratio-who-gho`) now carries the same 2023 MMEIG
    // vintage; WHO stays as the GHO OData mirror.
    code: "MDG_0000000026",
    spec: {
      id: "who_maternal_mortality", label_es: "Razón de mortalidad materna (OMS)",
      label_en: "Maternal mortality ratio (WHO)", unit: "/100k nac.", good_direction: "down",
      pillars: ["salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-maternal-mortality",
    },
  },
  {
    code: "NCDMORT3070",
    spec: {
      id: "who_ncd_mort_3070", label_es: "Mortalidad prematura por ENT (30–70)",
      label_en: "Premature NCD mortality (30–70)", unit: "%", good_direction: "down",
      pillars: ["salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-ncd-mort-3070",
    },
  },
  {
    code: "MH_12",
    spec: {
      id: "who_suicide_rate", label_es: "Tasa de mortalidad por suicidio",
      label_en: "Suicide mortality rate", unit: "/100k", good_direction: "down",
      pillars: ["salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-suicide-rate",
    },
  },
  {
    code: "RS_198",
    spec: {
      id: "who_road_traffic_deaths", label_es: "Mortalidad por accidentes de tránsito",
      label_en: "Road traffic death rate", unit: "/100k", good_direction: "down",
      pillars: ["seguridad", "salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-road-traffic-deaths",
    },
  },
  {
    code: "MDG_0000000020",
    spec: {
      id: "who_tb_incidence", label_es: "Incidencia de tuberculosis",
      label_en: "Tuberculosis incidence", unit: "/100k", good_direction: "down",
      pillars: ["salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-tb-incidence",
    },
  },
  {
    code: "NCD_BMI_30C",
    spec: {
      id: "who_obesity_adults", label_es: "Prevalencia de obesidad en adultos (IMC ≥ 30)",
      label_en: "Adult obesity prevalence (BMI ≥ 30)", unit: "%", good_direction: "down",
      pillars: ["salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-obesity-adults",
    },
  },
  {
    code: "SA_0000001688",
    spec: {
      id: "who_alcohol_percapita", label_es: "Consumo de alcohol per cápita (15+)",
      label_en: "Alcohol consumption per capita (15+)", unit: "L", good_direction: "down",
      pillars: ["salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-alcohol-percapita",
    },
  },
  {
    code: "UHC_INDEX_REPORTED",
    spec: {
      id: "who_uhc_index", label_es: "Índice de cobertura sanitaria universal (CSU)",
      label_en: "UHC service coverage index", unit: "índice 0–100", good_direction: "up",
      pillars: ["salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-uhc-index",
    },
  },
  {
    code: "FINPROTECTION_CATA_TOT_10_POP",
    spec: {
      id: "who_catastrophic_health_spending",
      label_es: "Gasto sanitario catastrófico (>10% del hogar)",
      label_en: "Catastrophic health spending (>10% of household)", unit: "%", good_direction: "down",
      pillars: ["salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-catastrophic-health-spending",
    },
  },
  {
    code: "M_Est_tob_curr",
    spec: {
      id: "who_tobacco_use",
      label_es: "Consumo actual de tabaco (≥15 años) · estimación modelada OMS",
      label_en: "Current tobacco use (≥15 years) · WHO modelled estimate",
      unit: "%", good_direction: "down",
      pillars: ["salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-tobacco-use",
    },
  },
  {
    code: "WHOSIS_000002",
    spec: {
      id: "who_hale", label_es: "Esperanza de vida saludable al nacer (EVAS)",
      label_en: "Healthy life expectancy at birth (HALE)", unit: "años", good_direction: "up",
      pillars: ["salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-hale",
    },
  },
  {
    // Medical doctors (per 10,000) — GHO HWF_0001. Distinct from WB
    // `sh_med_phys_zs` / OWID `owid_physicians` (different publisher); do not
    // overwrite those series. Dim1 is null on national totals.
    code: "HWF_0001",
    spec: {
      id: "who_physicians_density",
      label_es: "Densidad de médicos (por 10.000 hab.)",
      label_en: "Medical doctors (per 10,000 population)",
      unit: "por 10.000 hab.", good_direction: "up",
      pillars: ["salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-physicians-density",
    },
  },
  {
    code: "NUTRITION_ANT_HAZ_NE2",
    spec: {
      id: "who_stunting_under5", label_es: "Retraso del crecimiento en menores de 5 años",
      label_en: "Stunting prevalence, under-5", unit: "%", good_direction: "down",
      pillars: ["salud"], source_key: "WHO", source_name: "OMS · Global Health Observatory",
      citation_prefix: "who-stunting-under5",
    },
  },
];

/** Last published estimate year for M_Est_tob_curr (GHO record Date 2026-01-15). */
const WHO_TOBACCO_LAST_ESTIMATE_YEAR = 2024;

const WHO_TOTAL_DIMS = new Set(["BTSX", "SEX_BTSX", "TOTL", "ALL", "_T"]);

const adapterWHO: Adapter = {
  name: "WHO GHO",
  run: async () => {
    const out: IndicatorData[] = [];
    // The chained 25-country OData $filter 400s; fetch the whole indicator and
    // filter client-side (a few thousand rows per indicator — cheap).
    for (const { code, spec } of WHO_INDICATORS) {
      const url = `https://ghoapi.azureedge.net/api/${code}`;
      const json = await fetchJson<{ value: any[] }>(url, { timeoutMs: 45_000 });
      if (!json?.value?.length) continue;
      const byCountry = new Map<string, SeriesPoint[]>();
      const picked = new Map<string, Map<number, { v: number; total: boolean }>>();
      for (const r of json.value) {
        const iso = String(r.SpatialDim || "");
        if (!isOurs(iso)) continue;
        const year = parseInt(r.TimeDim, 10);
        const v = r.NumericValue == null ? null : Number(r.NumericValue);
        if (v == null || !Number.isFinite(v) || !Number.isFinite(year)) continue;
        if (year > THIS_YEAR) continue; // drop WHO forward projections past the running year
        // Tobacco (M_Est_tob_curr): post-survey years are WHO projections kept
        // as the official SDG 3.a.1 estimate series and labelled as modelled.
        // Drop only the forward horizon past WHO_TOBACCO_LAST_ESTIMATE_YEAR
        // (2025, 2030). Other GHO codes still drop Comment-flagged projections.
        if (code === "M_Est_tob_curr") {
          if (year > WHO_TOBACCO_LAST_ESTIMATE_YEAR) continue;
        } else if (/this is a projection/i.test(String(r.Comments ?? ""))) {
          continue;
        }
        const dim1 = r.Dim1 == null ? null : String(r.Dim1);
        // WHO spells "total" differently per dimension family — the literal set
        // misses residence-area totals (RESIDENCEAREATYPE_TOTL), which silently
        // demoted catastrophic-health-spending to an arbitrary sub-population.
        const total = dim1 == null || WHO_TOTAL_DIMS.has(dim1) || /_(TOTL|BTSX)$/.test(dim1);
        const m = picked.get(iso) ?? new Map();
        const prev = m.get(year);
        if (!prev || (total && !prev.total)) m.set(year, { v, total });
        picked.set(iso, m);
      }
      for (const [iso, m] of picked) {
        const series = toSeries([...m.entries()].map(([year, x]) => ({ year, value: x.v })));
        if (series.length >= 2) byCountry.set(iso, series);
      }
      if (byCountry.size >= 8) {
        out.push({
          spec: {
            ...spec,
            // GHO OData record for the exact indicator + country. The legacy
            // /indicator-details/GHO/<code> pages were retired; the OData
            // endpoint is the stable, citable primary record.
            source_url: (iso3) =>
              `https://ghoapi.azureedge.net/api/${code}?$filter=SpatialDim eq '${iso3}'`,
          },
          byCountry,
        });
      } else {
        console.warn(`  [WHO] ${code}: only ${byCountry.size} countries · skipped`);
      }
    }
    return out;
  },
};

// ─── UNESCO Institute for Statistics → educacion ─────────────────────────────

const UIS_INDICATORS: Array<{ code: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  {
    code: "XGDP.FSGOV",
    spec: {
      id: "uis_gov_exp_edu", label_es: "Gasto público en educación (% PIB) · UNESCO",
      label_en: "Government expenditure on education (% GDP)", unit: "%", good_direction: "up",
      pillars: ["educacion"], source_key: "UIS", source_name: "UNESCO · Institute for Statistics",
      citation_prefix: "uis-xgdp-fsgov",
    },
  },
  {
    code: "ROFST.1.CP",
    spec: {
      id: "uis_oosc_primary", label_es: "Tasa de niñez sin escolarizar (primaria)",
      label_en: "Out-of-school rate, primary", unit: "%", good_direction: "down",
      pillars: ["educacion"], source_key: "UIS", source_name: "UNESCO · Institute for Statistics",
      citation_prefix: "uis-rofst-1-cp",
    },
  },
  {
    // R&D intensity — the canonical AI-readiness / frontier-tech input, and the
    // platform's core pillar. New (the platform's other innovación indicators are
    // OpenAlex AI works, GitHub activity, and OWID researchers-per-million).
    code: "EXPGDP.TOT",
    spec: {
      id: "uis_gerd_gdp", label_es: "Gasto en investigación y desarrollo (% PIB)",
      label_en: "R&D expenditure (% GDP)", unit: "%", good_direction: "up",
      pillars: ["innovacion-soberania-tecnologica"],
      source_key: "UIS", source_name: "UNESCO · Institute for Statistics",
      citation_prefix: "uis-expgdp-tot",
    },
  },
  {
    // Female share of researchers — LAC's distinctive strength in this metric;
    // bridges the innovación and inclusion pillars.
    code: "FRESP.TFTE",
    spec: {
      id: "uis_female_researchers", label_es: "Investigadoras (% del total, EJC)",
      label_en: "Female researchers (% of total, FTE)", unit: "%", good_direction: "up",
      pillars: ["innovacion-soberania-tecnologica", "cohesion-social-inclusion"],
      source_key: "UIS", source_name: "UNESCO · Institute for Statistics",
      citation_prefix: "uis-fresp-tfte",
    },
  },
];

const adapterUNESCO: Adapter = {
  name: "UNESCO UIS",
  run: async () => {
    const out: IndicatorData[] = [];
    const geo = ISO3_COUNTRIES.join("+");
    for (const { code, spec } of UIS_INDICATORS) {
      const url =
        `https://api.uis.unesco.org/api/public/data/indicators?indicator=${code}` +
        `&geography=${geo}&start=2000&end=${THIS_YEAR}&format=json`;
      const json = await fetchJson<{ records: any[] }>(url);
      if (!json?.records?.length) continue;
      const byCountryRaw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of json.records) {
        const iso = String(r.geoUnit || "");
        if (!isOurs(iso)) continue;
        const arr = byCountryRaw.get(iso) ?? [];
        arr.push({ year: Number(r.year), value: r.value == null ? null : Number(r.value) });
        byCountryRaw.set(iso, arr);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, arr] of byCountryRaw) {
        const s = toSeries(arr);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      if (byCountry.size >= 6) {
        out.push({
          spec: {
            ...spec,
            // UIS public API record for the exact indicator + country. The
            // databrowser SPA has no stable per-indicator route; `geoUnit` is
            // the server-side country filter (the bulk `geography` form does
            // not filter).
            source_url: (iso3) =>
              `https://api.uis.unesco.org/api/public/data/indicators?indicator=${code}` +
              `&start=2000&end=${THIS_YEAR}&format=json&geoUnit=${iso3}`,
          },
          byCountry,
        });
      } else {
        console.warn(`  [UIS] ${code}: only ${byCountry.size} countries · skipped`);
      }
    }
    return out;
  },
};

// ─── OpenAlex → innovacion (AI research output) ──────────────────────────────

const OPENALEX_AI_CONCEPT = "C154945302"; // Artificial intelligence

const adapterOpenAlex: Adapter = {
  name: "OpenAlex",
  run: async () => {
    const byCountry = new Map<string, SeriesPoint[]>();
    await mapLimit([...ISO3_COUNTRIES], 5, async (iso3) => {
      const iso2 = ISO3_TO_ISO2[iso3]?.toLowerCase();
      if (!iso2) return;
      const url =
        `https://api.openalex.org/works?filter=concepts.id:${OPENALEX_AI_CONCEPT},` +
        `authorships.institutions.country_code:${iso2}` +
        `&group_by=publication_year&per_page=200&mailto=hola@futuros.xyz`;
      const json = await fetchJson<{ group_by: Array<{ key: string; count: number }> }>(url);
      if (!json?.group_by?.length) return;
      const pts = json.group_by
        .map((g) => ({ year: parseInt(g.key, 10), value: g.count }))
        // Exclude the current year: its publication_year bucket is incomplete
        // (year-to-date), which would otherwise read as a large spurious drop.
        .filter((p) => Number.isFinite(p.year) && p.year >= 2000 && p.year < THIS_YEAR);
      const series = toSeries(pts);
      if (series.length >= 2) byCountry.set(iso3, series);
    });
    if (byCountry.size < 8) return [];
    return [{
      spec: {
        id: "openalex_ai_works", label_es: "Publicaciones científicas de IA",
        label_en: "AI research publications", unit: "art./año", good_direction: "up",
        pillars: ["innovacion-soberania-tecnologica"], source_key: "OPENALEX",
        source_name: "OpenAlex · índice de investigación abierta",
        citation_prefix: "openalex-ai-works",
        source_url: (iso3) =>
          `https://openalex.org/works?filter=concepts.id:${OPENALEX_AI_CONCEPT},` +
          `authorships.institutions.country_code:${ISO3_TO_ISO2[iso3]?.toLowerCase() ?? ""}`,
      },
      byCountry,
    }];
  },
};

// ─── GitHub Innovation Graph → innovacion (developer ecosystem) ───────────────

/** Parse a GitHub Innovation Graph CSV (iso2_code/year/quarter/<field>) into a
 *  per-iso3 series, keeping the latest quarter per year. */
function githubSeries(csv: string, valueField: string): Map<string, SeriesPoint[]> {
  const rows = parseCsv(csv);
  const byIso = new Map<string, Map<number, { q: number; v: number }>>();
  for (const r of rows) {
    const iso3 = Object.entries(ISO3_TO_ISO2).find(([, i2]) => i2 === r.iso2_code)?.[0];
    if (!iso3) continue;
    const year = parseInt(r.year, 10);
    const q = parseInt(r.quarter, 10);
    const v = parseInt(r[valueField], 10);
    if (!Number.isFinite(year) || !Number.isFinite(v)) continue;
    const m = byIso.get(iso3) ?? new Map();
    const prev = m.get(year);
    if (!prev || q > prev.q) m.set(year, { q, v });
    byIso.set(iso3, m);
  }
  const byCountry = new Map<string, SeriesPoint[]>();
  for (const [iso3, m] of byIso) {
    const series = toSeries([...m.entries()].map(([year, x]) => ({ year, value: x.v })));
    if (series.length >= 2) byCountry.set(iso3, series);
  }
  return byCountry;
}

const adapterGitHub: Adapter = {
  name: "GitHub Innovation Graph",
  run: async () => {
    const out: IndicatorData[] = [];
    const devCsv = await fetchText(
      "https://raw.githubusercontent.com/github/innovationgraph/main/data/developers.csv",
    );
    if (devCsv) {
      const byCountry = githubSeries(devCsv, "developers");
      if (byCountry.size >= 8) {
        out.push({
          spec: {
            id: "github_developers", label_es: "Desarrolladores activos (GitHub)",
            label_en: "Active developers (GitHub)", unit: "personas", good_direction: "up",
            pillars: ["innovacion-soberania-tecnologica"], source_key: "GITHUB",
            source_name: "GitHub Innovation Graph", citation_prefix: "github-developers",
            source_url: (iso3) =>
              ISO3_TO_ISO2[iso3]
                ? `https://innovationgraph.github.com/economies/${ISO3_TO_ISO2[iso3]}`
                : "https://innovationgraph.github.com",
          },
          byCountry,
        });
      }
    }
    const pushCsv = await fetchText(
      "https://raw.githubusercontent.com/github/innovationgraph/main/data/git_pushes.csv",
    );
    if (pushCsv) {
      const byCountry = githubSeries(pushCsv, "git_pushes");
      if (byCountry.size >= 8) {
        out.push({
          spec: {
            id: "github_git_pushes", label_es: "Git pushes (actividad de desarrollo)",
            label_en: "Git pushes (developer activity)", unit: "pushes/trim.", good_direction: "up",
            pillars: ["innovacion-soberania-tecnologica"], source_key: "GITHUB",
            source_name: "GitHub Innovation Graph", citation_prefix: "github-git-pushes",
            source_url: (iso3) =>
              ISO3_TO_ISO2[iso3]
                ? `https://innovationgraph.github.com/economies/${ISO3_TO_ISO2[iso3]}`
                : "https://innovationgraph.github.com",
          },
          byCountry,
        });
      }
    }
    return out;
  },
};

// ─── Climate Watch (CAIT) → medio-ambiente-clima ─────────────────────────────

const adapterClimateWatch: Adapter = {
  name: "Climate Watch",
  run: async () => {
    const byCountry = new Map<string, SeriesPoint[]>();
    await mapLimit([...ISO3_COUNTRIES], 5, async (iso3) => {
      const url =
        `https://www.climatewatchdata.org/api/v1/data/historical_emissions` +
        `?regions[]=${iso3}&start_year=2000&end_year=${THIS_YEAR}`;
      const json = await fetchJson<{ data: any[] }>(url);
      if (!json?.data?.length) return;
      // Prefer Total including LUCF, gas All GHG, source Climate Watch.
      const candidates = json.data.filter(
        (d) => d.gas === "All GHG" && /total/i.test(String(d.sector)),
      );
      const pick =
        candidates.find((d) => /incl/i.test(d.sector) && d.data_source === "Climate Watch") ??
        candidates.find((d) => /incl/i.test(d.sector)) ??
        candidates[0];
      if (!pick?.emissions?.length) return;
      const series = toSeries(
        pick.emissions.map((e: any) => ({ year: Number(e.year), value: e.value == null ? null : Number(e.value) })),
      );
      if (series.length >= 2) byCountry.set(iso3, series);
    });
    if (byCountry.size < 8) return [];
    return [{
      spec: {
        id: "climatewatch_ghg_total", label_es: "Emisiones GEI totales (incl. UTCUTS)",
        label_en: "Total GHG emissions (incl. LUCF)", unit: "MtCO₂e", good_direction: "down",
        pillars: ["medio-ambiente-clima"], source_key: "CW",
        source_name: "Climate Watch (WRI) · CAIT",
        citation_prefix: "climatewatch-ghg-total",
        source_url: (iso3) => `https://www.climatewatchdata.org/ghg-emissions?regions=${iso3}`,
      },
      byCountry,
    }];
  },
};

// ─── Our World in Data (energy) → medio-ambiente-clima ───────────────────────

const adapterOWID: Adapter = {
  name: "OWID energy",
  run: async () => {
    const csv = await fetchText(
      "https://raw.githubusercontent.com/owid/energy-data/master/owid-energy-data.csv",
    );
    if (!csv) return [];
    const rows = parseCsv(csv);
    const byCountry = new Map<string, SeriesPoint[]>();
    const raw = new Map<string, Array<{ year: number; value: number | null }>>();
    for (const r of rows) {
      const iso3 = String(r.iso_code || "");
      if (!isOurs(iso3)) continue;
      const year = parseInt(r.year, 10);
      const cell = r.renewables_share_elec;
      const value = cell === "" || cell == null ? null : Number(cell);
      const arr = raw.get(iso3) ?? [];
      arr.push({ year, value });
      raw.set(iso3, arr);
    }
    for (const [iso3, arr] of raw) {
      const s = toSeries(arr);
      if (s.length >= 2) byCountry.set(iso3, s);
    }
    if (byCountry.size < 8) return [];
    return [{
      spec: {
        id: "owid_renewables_share_elec", label_es: "Electricidad de fuentes renovables (%)",
        label_en: "Renewable electricity share (%)", unit: "%", good_direction: "up",
        pillars: ["medio-ambiente-clima"], source_key: "OWID",
        source_name: "Our World in Data · Energy",
        citation_prefix: "owid-renewables-share-elec",
        source_url: (iso3) => `https://ourworldindata.org/grapher/share-electricity-renewables?country=~${iso3}`,
      },
      byCountry,
    }];
  },
};

// ─── Our World in Data (grapher CSVs) → multiple pillars ─────────────────────
// One config-driven adapter over OWID's open grapher CSV endpoint. Every dataset
// is Entity,Code(ISO3),Year,<value>[,owid_region] — so the value is always the
// 4th column. Adding an OWID indicator = one row here. Free, no key, CC-BY.

const OWID_GRAPHER: Array<{ slug: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  // NB `human-development-index` is registered once, further down, with the
  // canonical ES unit ("índice 0–1"). It used to appear twice: the ingest
  // appended both, so every cohesion cell shipped `owid_hdi` TWICE — the same
  // 2023 observation counted twice in the freshness census and rendered twice
  // in the indicator list, with whichever copy came first winning any
  // `find(i => i.id === "owid_hdi")`. Same defect as UHC_INDEX_REPORTED above.
  {
    slug: "gender-inequality-index-from-the-human-development-report",
    spec: {
      id: "owid_gii", label_es: "Índice de Desigualdad de Género (IDG)",
      label_en: "Gender Inequality Index", unit: "0–1", good_direction: "down",
      pillars: ["cohesion-social-inclusion"], source_key: "OWID",
      source_name: "Our World in Data · UNDP HDR", citation_prefix: "owid-gii",
    },
  },
  {
    slug: "co-emissions-per-capita",
    spec: {
      id: "owid_co2_per_capita", label_es: "Emisiones de CO₂ per cápita",
      label_en: "CO₂ emissions per capita", unit: "tCO₂/persona", good_direction: "down",
      pillars: ["medio-ambiente-clima"], source_key: "OWID",
      source_name: "Our World in Data · Global Carbon Project", citation_prefix: "owid-co2-per-capita",
    },
  },
  {
    slug: "political-regime",
    spec: {
      id: "owid_political_regime", label_es: "Tipo de régimen político (RoW, 0–3)",
      label_en: "Political regime (RoW, 0–3)", unit: "0–3", good_direction: "up",
      pillars: ["gobernanza-democratica"], source_key: "OWID",
      source_name: "Our World in Data · Regimes of the World (V-Dem)", citation_prefix: "owid-political-regime",
    },
  },
  {
    slug: "political-corruption-index",
    spec: {
      id: "owid_corruption_vdem", label_es: "Índice de corrupción política (V-Dem)",
      label_en: "Political corruption index (V-Dem)", unit: "0–1", good_direction: "down",
      pillars: ["gobernanza-democratica", "justicia-estado-derecho"], source_key: "OWID",
      source_name: "Our World in Data · V-Dem", citation_prefix: "owid-corruption-vdem",
    },
  },
  {
    slug: "researchers-in-rd-per-million-people",
    spec: {
      id: "owid_rd_researchers", label_es: "Investigadores en I+D (por millón hab.)",
      label_en: "Researchers in R&D (per million people)", unit: "por millón", good_direction: "up",
      pillars: ["innovacion-soberania-tecnologica"], source_key: "OWID",
      source_name: "Our World in Data · UNESCO UIS", citation_prefix: "owid-rd-researchers",
    },
  },
  {
    slug: "prevalence-of-undernourishment",
    spec: {
      id: "owid_undernourishment", label_es: "Prevalencia de subalimentación",
      label_en: "Prevalence of undernourishment", unit: "%", good_direction: "down",
      pillars: ["cohesion-social-inclusion", "salud"], source_key: "OWID",
      source_name: "Our World in Data · FAO", citation_prefix: "owid-undernourishment",
    },
  },
  {
    slug: "electricity-generation",
    spec: {
      id: "owid_electricity_generation", label_es: "Generación eléctrica total",
      label_en: "Total electricity generation", unit: "TWh", good_direction: "up",
      pillars: ["infraestructura"], source_key: "OWID",
      source_name: "Our World in Data · Ember/EI", citation_prefix: "owid-electricity-generation",
    },
  },
  {
    slug: "child-mortality",
    spec: {
      id: "owid_under5_mortality", label_es: "Mortalidad de menores de 5 años",
      label_en: "Under-5 mortality rate", unit: "%", good_direction: "down",
      pillars: ["salud"], source_key: "OWID",
      source_name: "Our World in Data · UN IGME", citation_prefix: "owid-under5-mortality",
    },
  },
  {
    // 2023 MMEIG vintage grapher (COL through 2023). Old slug `maternal-mortality`
    // was stuck at the 2020 release and tripped data-health overdue. Same indicator
    // id so ingest overwrites in place.
    slug: "maternal-mortality-ratio-who-gho",
    spec: {
      id: "owid_maternal_mortality", label_es: "Razón de mortalidad materna",
      label_en: "Maternal mortality ratio", unit: "/100k nac.", good_direction: "down",
      pillars: ["salud"], source_key: "OWID",
      source_name: "Our World in Data · WHO/UN MMEIG", citation_prefix: "owid-maternal-mortality",
    },
  },
  {
    slug: "life-expectancy",
    spec: {
      id: "owid_life_expectancy", label_es: "Esperanza de vida al nacer",
      label_en: "Life expectancy at birth", unit: "años", good_direction: "up",
      pillars: ["salud"], source_key: "OWID",
      source_name: "Our World in Data · UN WPP / HMD", citation_prefix: "owid-life-expectancy",
    },
  },
  {
    slug: "economic-inequality-gini-index",
    spec: {
      id: "owid_gini", label_es: "Coeficiente de Gini (ingreso)",
      label_en: "Gini coefficient (income)", unit: "0–1", good_direction: "down",
      pillars: ["cohesion-social-inclusion", "trabajo-economia"], source_key: "OWID",
      source_name: "Our World in Data · World Bank PIP", citation_prefix: "owid-gini",
    },
  },
  {
    slug: "tax-revenues-as-a-share-of-gdp-unu-wider",
    spec: {
      id: "owid_tax_revenue", label_es: "Ingresos tributarios (% del PIB)",
      label_en: "Tax revenue (% of GDP)", unit: "%", good_direction: "up",
      pillars: ["trabajo-economia"], source_key: "OWID",
      source_name: "Our World in Data · UNU-WIDER GRD", citation_prefix: "owid-tax-revenue",
    },
  },
  {
    // Swapped from "mean-years-of-schooling-long-run" (Barro-Lee, frozen at 2020)
    // to the UNDP HDR grapher, which runs to 2023.
    slug: "average-years-of-schooling",
    spec: {
      id: "owid_mean_years_schooling", label_es: "Años promedio de escolaridad (25+)",
      label_en: "Mean years of schooling (25+)", unit: "años", good_direction: "up",
      pillars: ["educacion"], source_key: "OWID",
      source_name: "Our World in Data · PNUD (IDH)", citation_prefix: "owid-mean-years-schooling",
    },
  },
  {
    slug: "physicians-per-1000-people",
    spec: {
      id: "owid_physicians", label_es: "Médicos por 1.000 habitantes",
      label_en: "Physicians per 1,000 people", unit: "/1.000", good_direction: "up",
      pillars: ["salud"], source_key: "OWID",
      source_name: "Our World in Data · WHO/World Bank", citation_prefix: "owid-physicians",
    },
  },
  {
    slug: "hospital-beds-per-1000-people",
    spec: {
      id: "owid_hospital_beds", label_es: "Camas de hospital por 1.000 hab.",
      label_en: "Hospital beds per 1,000 people", unit: "/1.000", good_direction: "up",
      pillars: ["salud"], source_key: "OWID",
      source_name: "Our World in Data · WHO/OECD/World Bank", citation_prefix: "owid-hospital-beds",
    },
  },
  {
    slug: "total-healthcare-expenditure-gdp",
    spec: {
      id: "owid_health_expenditure", label_es: "Gasto en salud (% del PIB)",
      label_en: "Current health expenditure (% of GDP)", unit: "%", good_direction: "up",
      pillars: ["salud"], source_key: "OWID",
      source_name: "Our World in Data · WHO GHED", citation_prefix: "owid-health-expenditure",
    },
  },
  {
    slug: "share-of-individuals-using-the-internet",
    spec: {
      id: "owid_internet_users", label_es: "Personas que usan Internet (%)",
      label_en: "Individuals using the Internet (%)", unit: "%", good_direction: "up",
      pillars: ["infraestructura"], source_key: "OWID",
      source_name: "Our World in Data · ITU", citation_prefix: "owid-internet-users",
    },
  },
  {
    slug: "female-labor-force-participation-rates",
    spec: {
      id: "owid_female_lfp", label_es: "Participación laboral femenina (%)",
      label_en: "Female labour-force participation (%)", unit: "%", good_direction: "up",
      pillars: ["trabajo-economia", "cohesion-social-inclusion"], source_key: "OWID",
      source_name: "Our World in Data · ILO", citation_prefix: "owid-female-lfp",
    },
  },
  {
    slug: "human-development-index",
    spec: {
      id: "owid_hdi", label_es: "Índice de Desarrollo Humano (IDH)",
      label_en: "Human Development Index (HDI)", unit: "índice 0–1", good_direction: "up",
      pillars: ["cohesion-social-inclusion"], source_key: "OWID",
      source_name: "Our World in Data · PNUD (HDR)", citation_prefix: "owid-hdi",
    },
  },
  {
    slug: "inequality-adjusted-human-development-index",
    spec: {
      id: "owid_ihdi", label_es: "IDH ajustado por desigualdad (IDH-D)",
      label_en: "Inequality-adjusted HDI (IHDI)", unit: "índice 0–1", good_direction: "up",
      pillars: ["cohesion-social-inclusion"], source_key: "OWID",
      source_name: "Our World in Data · PNUD (HDR)", citation_prefix: "owid-ihdi",
    },
  },
];

const adapterOWIDGrapher: Adapter = {
  name: "OWID (grapher)",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const { slug, spec } of OWID_GRAPHER) {
      const csv = await fetchText(
        `https://ourworldindata.org/grapher/${slug}.csv?csvType=full&useColumnShortNames=true`,
      );
      if (!csv) continue;
      const rows = parseCsv(csv);
      if (!rows.length) continue;
      // Entity,Code,Year,<value>[,owid_region] — value is always the 4th column.
      const valueKey = Object.keys(rows[0])[3];
      if (!valueKey) continue;
      const raw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of rows) {
        const iso = String(r.code ?? r.Code ?? "").toUpperCase();
        if (!isOurs(iso)) continue;
        const year = parseInt(r.year ?? r.Year, 10);
        if (!Number.isFinite(year) || year < 2000 || year > THIS_YEAR) continue;
        const cell = r[valueKey];
        const value = cell === "" || cell == null ? null : Number(cell);
        const arr = raw.get(iso) ?? [];
        arr.push({ year, value });
        raw.set(iso, arr);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, arr] of raw) {
        const s = toSeries(arr);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      if (byCountry.size >= 8) {
        out.push({
          // Grapher chart pre-filtered to the country via `?country=~ISO3`.
          spec: { ...spec, source_url: (iso3) => `https://ourworldindata.org/grapher/${slug}?country=~${iso3}` },
          byCountry,
        });
      } else {
        console.warn(`  [OWID grapher] ${slug}: only ${byCountry.size} countries · skipped`);
      }
    }
    return out;
  },
};

// ─── UNHCR Refugee Data Finder → cohesion-social-inclusion ───────────────────

const adapterUNHCR: Adapter = {
  name: "UNHCR",
  run: async () => {
    const hosted = new Map<string, SeriesPoint[]>();
    const abroad = new Map<string, SeriesPoint[]>();
    const base =
      `https://api.unhcr.org/population/v1/population/?dataset=population` +
      `&displayType=totals&yearFrom=2000&yearTo=${THIS_YEAR}&cf_type=ISO&limit=10000`;
    await mapLimit([...ISO3_COUNTRIES], 5, async (iso3) => {
      const collect = (items: any[], isoField: string) => {
        const raw: Array<{ year: number; value: number | null }> = [];
        for (const it of items ?? []) {
          if (String(it[isoField]) !== iso3) continue;
          const year = Number(it.year);
          const ref = Number(it.refugees ?? 0);
          const asy = Number(it.asylum_seekers ?? 0);
          raw.push({ year, value: (Number.isFinite(ref) ? ref : 0) + (Number.isFinite(asy) ? asy : 0) });
        }
        return toSeries(raw);
      };
      const hostedJson = await fetchJson<{ items: any[] }>(`${base}&coa=${iso3}`);
      if (hostedJson?.items?.length) {
        const s = collect(hostedJson.items, "coa_iso");
        if (s.length >= 2) hosted.set(iso3, s);
      }
      const abroadJson = await fetchJson<{ items: any[] }>(`${base}&coo=${iso3}`);
      if (abroadJson?.items?.length) {
        const s = collect(abroadJson.items, "coo_iso");
        if (s.length >= 2) abroad.set(iso3, s);
      }
    });
    const out: IndicatorData[] = [];
    if (hosted.size >= 8) {
      out.push({
        spec: {
          id: "unhcr_hosted", label_es: "Personas refugiadas y solicitantes acogidas",
          label_en: "Refugees & asylum-seekers hosted", unit: "personas", good_direction: "neutral",
          pillars: ["cohesion-social-inclusion"], source_key: "UNHCR",
          source_name: "ACNUR · Refugee Data Finder",
          citation_prefix: "unhcr-hosted",
          // Refugee Data Finder population API, filtered by country of asylum.
          source_url: (iso3) =>
            `https://api.unhcr.org/population/v1/population/?dataset=population` +
            `&displayType=totals&yearFrom=2000&yearTo=${THIS_YEAR}&cf_type=ISO&limit=10000&coa=${iso3}`,
        },
        byCountry: hosted,
      });
    }
    if (abroad.size >= 8) {
      out.push({
        spec: {
          id: "unhcr_abroad", label_es: "Connacionales refugiados/solicitantes en el exterior",
          label_en: "Nationals displaced abroad", unit: "personas", good_direction: "down",
          pillars: ["cohesion-social-inclusion"], source_key: "UNHCR",
          source_name: "ACNUR · Refugee Data Finder",
          citation_prefix: "unhcr-abroad",
          // Refugee Data Finder population API, filtered by country of origin.
          source_url: (iso3) =>
            `https://api.unhcr.org/population/v1/population/?dataset=population` +
            `&displayType=totals&yearFrom=2000&yearTo=${THIS_YEAR}&cf_type=ISO&limit=10000&coo=${iso3}`,
        },
        byCountry: abroad,
      });
    }
    return out;
  },
};

// ─── UN SDG Global Database → multiple pillars ───────────────────────────────

// Dimension values that represent an aggregate ("total") rather than a slice.
// Includes "15+" because several labour series (e.g. SL_EMP_PCAP) carry that as
// their only, non-disaggregating age band.
const UNSD_TOTAL_DIMS = new Set([
  "BOTHSEX", "_T", "ALLAGE", "ALLAREA", "ALL", "TOTAL", "_Z", "15+", "ALLSEX", "BTSX",
]);
const UNSD_SEX_TOTAL = new Set(["BOTHSEX", "_T", "ALLSEX", "BTSX", "TOTAL"]);
const UNSD_SKIP_DIM_KEYS = new Set(["Units", "Nature", "Reporting Type", "Observation Status"]);

const UNSD_SERIES: Array<{ code: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  {
    code: "VC_IHR_PSRC",
    spec: {
      id: "unsdg_homicide", label_es: "Homicidios intencionales (UNODC)",
      label_en: "Intentional homicide rate (UNODC)", unit: "/100k", good_direction: "down",
      pillars: ["seguridad"], source_key: "UNSD", source_name: "UNODC vía ONU · Base de datos ODS",
      citation_prefix: "unsdg-vc-ihr-psrc",
    },
  },
  {
    code: "SL_EMP_PCAP",
    spec: {
      id: "unsdg_labour_productivity", label_es: "Productividad laboral (crec. anual real)",
      label_en: "Labour productivity growth (real, annual)", unit: "%", good_direction: "up",
      pillars: ["trabajo-economia"], source_key: "UNSD", source_name: "OIT vía ONU · Base de datos ODS",
      citation_prefix: "unsdg-sl-emp-pcap",
    },
  },
  {
    code: "SI_POV_DAY1",
    spec: {
      id: "unsdg_extreme_poverty", label_es: "Pobreza extrema (<$2,15/día)",
      label_en: "Extreme poverty (<$2.15/day)", unit: "%", good_direction: "down",
      pillars: ["cohesion-social-inclusion"], source_key: "UNSD", source_name: "Banco Mundial vía ONU · Base de datos ODS",
      citation_prefix: "unsdg-si-pov-day1",
    },
  },
  {
    code: "SG_GEN_PARL",
    spec: {
      id: "unsdg_women_parliament", label_es: "Mujeres en el parlamento nacional (%)",
      label_en: "Women in national parliament (%)", unit: "%", good_direction: "up",
      pillars: ["gobernanza-democratica"], source_key: "UNSD", source_name: "UIP vía ONU · Base de datos ODS",
      citation_prefix: "unsdg-sg-gen-parl",
    },
  },
  {
    code: "EG_ACS_ELEC",
    spec: {
      id: "unsdg_electricity_access", label_es: "Acceso a electricidad (%)",
      label_en: "Access to electricity (%)", unit: "%", good_direction: "up",
      pillars: ["infraestructura"], source_key: "UNSD", source_name: "ONU · Base de datos ODS",
      citation_prefix: "unsdg-eg-acs-elec",
    },
  },
  {
    code: "VC_PRS_UNSNT",
    spec: {
      id: "unsdg_unsentenced_detainees", label_es: "Reclusos sin condena (%)",
      label_en: "Unsentenced detainees (%)", unit: "%", good_direction: "down",
      pillars: ["justicia-estado-derecho"], source_key: "UNSD", source_name: "UNODC vía ONU · Base de datos ODS",
      citation_prefix: "unsdg-vc-prs-unsnt",
    },
  },
  {
    code: "VC_DSR_MORT",
    spec: {
      id: "unsdg_disaster_deaths", label_es: "Muertes atribuidas a desastres",
      label_en: "Deaths attributed to disasters", unit: "muertes", good_direction: "down",
      pillars: ["medio-ambiente-clima"], source_key: "UNSD", source_name: "UNDRR vía ONU · Base de datos ODS",
      citation_prefix: "unsdg-vc-dsr-mort",
    },
  },
  {
    code: "SI_COV_BENFTS",
    spec: {
      id: "unsdg_social_protection", label_es: "Cobertura de protección social (%)",
      label_en: "Social protection coverage (%)", unit: "%", good_direction: "up",
      pillars: ["cohesion-social-inclusion"], source_key: "UNSD", source_name: "OIT vía ONU · Base de datos ODS",
      citation_prefix: "unsdg-si-cov-benfts",
    },
  },
  {
    code: "VC_HTF_DETV",
    spec: {
      id: "unsdg_trafficking_victims", label_es: "Víctimas de trata detectadas",
      label_en: "Detected trafficking victims", unit: "víctimas", good_direction: "neutral",
      pillars: ["seguridad"], source_key: "UNSD", source_name: "UNODC vía ONU · Base de datos ODS",
      citation_prefix: "unsdg-vc-htf-detv",
    },
  },
  {
    code: "IU_COR_BRIB",
    spec: {
      id: "unsdg_bribery_prevalence", label_es: "Prevalencia de soborno (%)",
      label_en: "Bribery prevalence (%)", unit: "%", good_direction: "down",
      pillars: ["justicia-estado-derecho"], source_key: "UNSD", source_name: "UNODC vía ONU · Base de datos ODS",
      citation_prefix: "unsdg-iu-cor-brib",
    },
  },
  // SDG 7.2.1 — same concept as CEPALSTAT 3883 / retired WB EG.FEC.RNEW.ZS tip.
  // Keep id `eg_fec_rnew_zs` so climate-action + atlas consumers stay wired;
  // empty-series retirement of `cepal_energia_renovable` drops the duplicate card.
  {
    code: "EG_FEC_RNEW",
    spec: {
      id: "eg_fec_rnew_zs",
      label_es: "Energía renovable (% del consumo final)",
      label_en: "Renewable energy share in total final energy consumption (%)",
      unit: "%", good_direction: "up",
      pillars: ["medio-ambiente-clima"],
      source_key: "UNSD", source_name: "ONU · Base de datos ODS (SDG 7.2.1)",
      citation_prefix: "unsdg-eg-fec-rnew",
    },
  },
  // SDG 7.3.1 — supersedes stale Data360 WB_SE4ALL_EG_INT_LVL (still 2021/2022).
  {
    code: "EG_EGY_PRIM",
    spec: {
      id: "se4all_energy_intensity",
      label_es: "Intensidad energética de la energía primaria",
      label_en: "Energy intensity level of primary energy",
      unit: "MJ/US$ PPA 2021", good_direction: "down",
      pillars: ["medio-ambiente-clima", "trabajo-economia"],
      source_key: "UNSD", source_name: "ONU · Base de datos ODS (SDG 7.3.1)",
      citation_prefix: "unsdg-eg-egy-prim",
    },
  },
];

/** Duplicate of `eg_fec_rnew_zs` (CEPALSTAT 3883 = SDG 7.2.1). Empty series
 *  on re-ingest drops the second card so one renewable-share tip remains. */
const RETIRED_CEPAL_ENERGIA_RENOVABLE: Omit<IndicatorSpec, "source_url"> = {
  id: "cepal_energia_renovable",
  label_es: "Energía renovable en el consumo final",
  label_en: "Renewable share of final energy consumption",
  unit: "%",
  good_direction: "up",
  pillars: ["medio-ambiente-clima"],
  source_key: "CEPALSTAT",
  source_name: "CEPALSTAT (retirado · alias SDG 7.2.1)",
  citation_prefix: "cepal-energia-renovable",
  minPoints: 1,
};

/** A record is eligible only if its Sex dimension is total/absent (so we never
 *  double-count male+female). */
function unsdSexTotal(dims: Record<string, any> | undefined): boolean {
  if (!dims) return true;
  const s = dims["Sex"];
  return s == null || UNSD_SEX_TOTAL.has(String(s));
}

/** Count of non-total disaggregating dimensions — lower means more aggregate.
 *  Among sex-total candidates for a (country, year) we keep the most aggregate. */
function unsdNonTotalScore(dims: Record<string, any> | undefined): number {
  if (!dims) return 0;
  let n = 0;
  for (const [k, v] of Object.entries(dims)) {
    if (UNSD_SKIP_DIM_KEYS.has(k)) continue;
    if (v == null) continue;
    if (!UNSD_TOTAL_DIMS.has(String(v))) n++;
  }
  return n;
}

const adapterUNSD: Adapter = {
  name: "UN SDG",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const { code, spec } of UNSD_SERIES) {
      const byCountry = new Map<string, SeriesPoint[]>();
      await mapLimit([...ISO3_COUNTRIES], 4, async (iso3) => {
        const m49 = ISO3_TO_M49[iso3];
        if (!m49) return;
        const url =
          `https://unstats.un.org/SDGAPI/v1/sdg/Series/Data` +
          `?seriesCode=${code}&areaCode=${m49}&pageSize=4000`;
        const json = await fetchJson<{ data: any[] }>(url);
        if (!json?.data?.length) return;
        // Group candidate records per year, then pick the most-aggregate one.
        // Prefer a sex-total record; if none exists but the series is inherently
        // single-sex (e.g. women-in-parliament → Sex=FEMALE only), accept it.
        // Skip a year only when multiple sexes exist with no total (ambiguous).
        type Rec = { v: number; sexTotal: boolean; sex: string | null; score: number };
        const byYear = new Map<number, Rec[]>();
        for (const r of json.data) {
          if (M49_TO_ISO3[String(r.geoAreaCode)] !== iso3) continue;
          const year = parseInt(r.timePeriodStart ?? r.timePeriod, 10);
          const v = r.value == null || r.value === "" ? null : Number(r.value);
          if (v == null || !Number.isFinite(v) || !Number.isFinite(year)) continue;
          const dims = r.dimensions as Record<string, any> | undefined;
          const sex = dims?.["Sex"] == null ? null : String(dims["Sex"]);
          byYear.set(year, [
            ...(byYear.get(year) ?? []),
            { v, sexTotal: unsdSexTotal(dims), sex, score: unsdNonTotalScore(dims) },
          ]);
        }
        const pts: Array<{ year: number; value: number }> = [];
        for (const [year, recs] of byYear) {
          const totals = recs.filter((r) => r.sexTotal);
          let chosen: Rec | undefined;
          if (totals.length) {
            chosen = totals.reduce((a, b) => (b.score < a.score ? b : a));
          } else if (new Set(recs.map((r) => r.sex)).size <= 1) {
            chosen = recs.reduce((a, b) => (b.score < a.score ? b : a));
          }
          if (chosen) pts.push({ year, value: chosen.v });
        }
        const series = toSeries(pts);
        if (series.length >= 2) byCountry.set(iso3, series);
      });
      if (byCountry.size >= 8) {
        out.push({
          spec: {
            ...spec,
            // Country profile (per-ISO3) — the human-facing SDG dashboard that
            // carries every indicator we cite, far more specific than the
            // global database landing.
            source_url: (iso3) =>
              `https://unstats.un.org/sdgs/dataportal/countryprofiles/${iso3}`,
          },
          byCountry,
        });
      } else {
        console.warn(`  [UNSD] ${code}: only ${byCountry.size} countries · skipped`);
      }
    }
    // Retire the CEPALSTAT 3883 twin of EG_FEC_RNEW so only eg_fec_rnew_zs remains.
    out.push({
      spec: {
        ...RETIRED_CEPAL_ENERGIA_RENOVABLE,
        source_url: () => "https://statistics.cepal.org/portal/cepalstat/dashboard.html?indicator_id=3883&lang=es",
      },
      byCountry: new Map(),
    });
    return out;
  },
};

// ─── IMF DataMapper (WEO) → trabajo-economia (forecast-bearing) ───────────────
// Akamai-blocks some IPs; degrades to [] when unreachable.

const IMF_INDICATORS: Array<{ code: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  {
    code: "PCPIPCH",
    spec: {
      id: "imf_inflation", label_es: "Inflación (precios al consumidor, var. %)",
      label_en: "Inflation, consumer prices (%)", unit: "%", good_direction: "down",
      pillars: ["trabajo-economia"], source_key: "IMF", source_name: "FMI · World Economic Outlook",
      citation_prefix: "imf-pcpipch",
    },
  },
  {
    code: "GGXWDG_NGDP",
    spec: {
      id: "imf_govt_debt", label_es: "Deuda pública bruta (% PIB)",
      label_en: "General government gross debt (% GDP)", unit: "%", good_direction: "down",
      pillars: ["trabajo-economia"], source_key: "IMF", source_name: "FMI · World Economic Outlook",
      citation_prefix: "imf-ggxwdg-ngdp",
    },
  },
];

const adapterIMF: Adapter = {
  name: "IMF DataMapper",
  run: async () => {
    const out: IndicatorData[] = [];
    const isos = [...ISO3_COUNTRIES].join("/");
    for (const { code, spec } of IMF_INDICATORS) {
      const url = `https://www.imf.org/external/datamapper/api/v1/${code}/${isos}`;
      const json = await fetchJson<{ values?: Record<string, Record<string, Record<string, number>>> }>(url);
      const block = json?.values?.[code];
      if (!block) continue;
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, years] of Object.entries(block)) {
        if (!isOurs(iso)) continue;
        const pts = Object.entries(years).map(([y, v]) => ({ year: parseInt(y, 10), value: Number(v) }));
        const series = toSeries(pts).filter((p) => p.year <= THIS_YEAR + 1);
        if (series.length >= 2) byCountry.set(iso, series);
      }
      if (byCountry.size >= 8) {
        out.push({
          spec: {
            ...spec,
            source_url: (iso3) => `https://www.imf.org/external/datamapper/${code}@WEO/${iso3}`,
          },
          byCountry,
        });
      }
    }
    return out;
  },
};

// ─── Transparency International CPI → gobernanza + justicia (BulkAdapter) ──────
// Annual XLSX, no key. The "CPI Timeseries 2012 - 2025" sheet carries a CPI
// score per country per year. A BulkAdapter is just a SeriesAdapter whose run()
// downloads + parses a file — so it slots into ALL_ADAPTERS unchanged.
// CPI 2025 published 2026-02-10; file verified 2026-07-23 (CPI2025_Results.xlsx).

// ISO3 → Transparency International country-page slug (verified resolvable).
const ISO3_TO_TI_SLUG: Record<string, string> = {
  ARG: "argentina", BLZ: "belize", BOL: "bolivia", BRA: "brazil", CHL: "chile",
  COL: "colombia", CRI: "costa-rica", CUB: "cuba", DOM: "dominican-republic",
  ECU: "ecuador", GTM: "guatemala", GUY: "guyana", HND: "honduras", HTI: "haiti",
  JAM: "jamaica", MEX: "mexico", NIC: "nicaragua", PAN: "panama", PER: "peru",
  PRY: "paraguay", SLV: "el-salvador", SUR: "suriname", TTO: "trinidad-and-tobago",
  URY: "uruguay", VEN: "venezuela",
};

const adapterTransparencyCPI: Adapter = {
  name: "Transparency CPI",
  run: async () => {
    const buf = await fetchBuffer(
      "https://images.transparencycdn.org/images/CPI2025_Results.xlsx",
    );
    if (!buf) return [];
    let rows: any[][];
    try {
      const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
      const ws =
        wb.Sheets["CPI Timeseries 2012 - 2025"] ??
        wb.Sheets[wb.SheetNames.find((n) => /timeseries/i.test(n)) ?? ""];
      if (!ws) return [];
      rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null }) as any[][];
    } catch (e) {
      console.warn(`  [CPI] parse failed: ${(e as Error).message}`);
      return [];
    }
    const hi = rows.findIndex((r) => Array.isArray(r) && r.includes("ISO3"));
    if (hi < 0) return [];
    const header = rows[hi];
    const isoCol = header.indexOf("ISO3");
    const yearCols: Array<{ col: number; year: number }> = [];
    header.forEach((h: any, col: number) => {
      const m = String(h).match(/CPI score\s+(\d{4})/i);
      if (m) yearCols.push({ col, year: Number(m[1]) });
    });
    if (!yearCols.length || isoCol < 0) return [];
    const byCountry = new Map<string, SeriesPoint[]>();
    for (let r = hi + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;
      const iso = String(row[isoCol] ?? "").toUpperCase();
      if (!isOurs(iso)) continue;
      const pts = yearCols.map(({ col, year }) => ({
        year,
        value: row[col] == null || row[col] === "" ? null : Number(row[col]),
      }));
      const series = toSeries(pts);
      if (series.length >= 2) byCountry.set(iso, series);
    }
    if (byCountry.size < 8) return [];
    return [{
      spec: {
        id: "ticpi_score", label_es: "Índice de Percepción de la Corrupción (CPI)",
        label_en: "Corruption Perceptions Index (CPI)", unit: "0–100", good_direction: "up",
        pillars: ["gobernanza-democratica", "justicia-estado-derecho"], source_key: "TI_CPI",
        source_name: "Transparency International · CPI",
        citation_prefix: "ticpi-score",
        // Per-country page carries the country's CPI score, rank and trend.
        source_url: (iso3) =>
          ISO3_TO_TI_SLUG[iso3]
            ? `https://www.transparency.org/en/countries/${ISO3_TO_TI_SLUG[iso3]}`
            : "https://www.transparency.org/en/cpi",
      },
      byCountry,
    }];
  },
};

// ─── CEPALSTAT (CELADE) → demografía: salud + cohesión + trabajo ──────────────
// The CEPALSTAT public API republishes CELADE population estimates/projections
// (the same demographic statistics the NSOs publish nationally — INEC CR,
// INEGI, IBGE, …) with a uniform JSON shape and `iso3` on every row. It is the
// only no-auth API covering all 25 Futuros countries for demographic structure:
// UN WPP's data portal now requires an API key (401 as of 2026-06) and most
// NSO portals are bot-gated (e.g. inec.cr 403s) or file-only.
// Endpoint pattern (verified 2026-06-13):
//   …/cepalstat/api/v1/indicator/{id}/dimensions?lang=es  → year-id map + dims
//   …/cepalstat/api/v1/indicator/{id}/data?lang=es        → rows {value, iso3, dim_*}
// Extra dimensions (sex, age groups) are collapsed to their "total" member;
// an indicator with no resolvable total member is skipped, never mixed.

const CEPALSTAT_API = "https://api-cepalstat.cepal.org/cepalstat/api/v1";

const CEPALSTAT_INDICATORS: Array<{
  cepalId: number;
  spec: Omit<IndicatorSpec, "source_url">;
  /**
   * For indicators whose aggregate isn't named "total"/"nacional" (e.g. social
   * expenditure, where the wanted member is "Gasto social" under one dim and
   * "Gobierno General" under another). Maps a dimension-name substring → the
   * exact member name to select. Dims not listed here still collapse via
   * CEPAL_TOTAL_MEMBER; a listed dim whose member is absent skips the indicator.
   */
  dimPick?: Record<string, string>;
}> = [
  {
    cepalId: 4788,
    spec: {
      id: "cepal_pop_total", label_es: "Población total (a mitad de año)",
      label_en: "Total population (mid-year)", unit: "miles de hab.", good_direction: "neutral",
      pillars: ["cohesion-social-inclusion"], source_key: "ECLAC",
      source_name: "CEPALSTAT · CELADE, estimaciones y proyecciones",
      citation_prefix: "cepal-pop-total",
    },
  },
  {
    cepalId: 4795,
    spec: {
      id: "cepal_pop_growth", label_es: "Crecimiento anual de la población",
      label_en: "Annual population growth rate", unit: "/1.000 hab.", good_direction: "neutral",
      pillars: ["cohesion-social-inclusion"], source_key: "ECLAC",
      source_name: "CEPALSTAT · CELADE, estimaciones y proyecciones",
      citation_prefix: "cepal-pop-growth",
    },
  },
  {
    cepalId: 4786,
    spec: {
      id: "cepal_fertility", label_es: "Tasa global de fecundidad",
      label_en: "Total fertility rate", unit: "hijos/mujer", good_direction: "neutral",
      pillars: ["salud"], source_key: "ECLAC",
      source_name: "CEPALSTAT · CELADE, estimaciones y proyecciones",
      citation_prefix: "cepal-tgf",
    },
  },
  {
    cepalId: 4787,
    spec: {
      id: "cepal_birth_rate", label_es: "Tasa bruta de natalidad",
      label_en: "Crude birth rate", unit: "/1.000 hab.", good_direction: "neutral",
      pillars: ["salud"], source_key: "ECLAC",
      source_name: "CEPALSTAT · CELADE, estimaciones y proyecciones",
      citation_prefix: "cepal-natalidad",
    },
  },
  {
    cepalId: 4785,
    spec: {
      id: "cepal_death_rate", label_es: "Tasa bruta de mortalidad",
      label_en: "Crude death rate", unit: "/1.000 hab.", good_direction: "neutral",
      pillars: ["salud"], source_key: "ECLAC",
      source_name: "CEPALSTAT · CELADE, estimaciones y proyecciones",
      citation_prefix: "cepal-mortalidad",
    },
  },
  {
    cepalId: 4794,
    spec: {
      id: "cepal_net_migration", label_es: "Tasa de migración neta",
      label_en: "Net migration rate", unit: "/1.000 hab.", good_direction: "neutral",
      pillars: ["cohesion-social-inclusion"], source_key: "ECLAC",
      source_name: "CEPALSTAT · CELADE, estimaciones y proyecciones",
      citation_prefix: "cepal-migracion",
    },
  },
  {
    cepalId: 4792,
    spec: {
      id: "cepal_dependency", label_es: "Relación de dependencia demográfica",
      label_en: "Demographic dependency ratio", unit: "%", good_direction: "neutral",
      pillars: ["trabajo-economia"], source_key: "ECLAC",
      source_name: "CEPALSTAT · CELADE, estimaciones y proyecciones",
      citation_prefix: "cepal-dependencia",
    },
  },
  // ── Social / gender indicators (CEPAL household surveys + Observatorio de
  //    Igualdad de Género) — genuinely new types, not replicas of WB/OWID.
  //    Coverage is the ~18–20 Latin American countries with these series; the
  //    small-Caribbean gaps are dropped honestly, never imputed.
  {
    cepalId: 2812,
    spec: {
      id: "cepal_femicide_rate", label_es: "Tasa de femicidios/feminicidios",
      label_en: "Femicide rate (per 100k women)", unit: "/100k mujeres", good_direction: "down",
      pillars: ["cohesion-social-inclusion", "seguridad"], source_key: "ECLAC",
      source_name: "CEPALSTAT · Observatorio de Igualdad de Género (OIG)",
      citation_prefix: "cepal-femicidio",
    },
  },
  {
    cepalId: 3295,
    spec: {
      id: "cepal_income_q5q1", label_es: "Desigualdad de ingreso (ratio Q5/Q1)",
      label_en: "Income inequality (Q5/Q1 ratio)", unit: "razón", good_direction: "down",
      pillars: ["cohesion-social-inclusion"], source_key: "ECLAC",
      source_name: "CEPALSTAT · distribución del ingreso (encuestas de hogares)",
      citation_prefix: "cepal-q5q1",
    },
  },
  {
    cepalId: 3127,
    spec: {
      id: "cepal_social_spend", label_es: "Gasto público social (% del PIB)",
      label_en: "Public social expenditure (% of GDP)", unit: "% PIB", good_direction: "up",
      pillars: ["cohesion-social-inclusion"], source_key: "ECLAC",
      source_name: "CEPALSTAT · gasto público social (clasificación funcional)",
      citation_prefix: "cepal-gasto-social",
    },
    // Aggregate social function under central-government coverage — the cut
    // reported consistently across the region (24 countries; "Gobierno General"
    // is only populated for 9, "Sector público no financiero" for 3).
    dimPick: {
      "funciones del gobierno": "Gasto social",
      "Cobertura institucional": "Gobierno Central",
    },
  },
];

const CEPAL_YEAR_FLOOR = 1990;
// "nacional" collapses the área geográfica dim (Nacional/Urbana/Rural) on the
// social/income indicators; the demographic ones collapse sex/age via the rest.
const CEPAL_TOTAL_MEMBER = /^(ambos sexos|total|todas las edades|nacional|país)$/i;

const adapterCEPALSTAT: Adapter = {
  name: "CEPALSTAT",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const { cepalId, spec, dimPick } of CEPALSTAT_INDICATORS) {
      const dims = await fetchJson<{ body: { dimensions: any[] } }>(
        `${CEPALSTAT_API}/indicator/${cepalId}/dimensions?lang=es`,
        { timeoutMs: 45_000 },
      );
      if (!dims?.body?.dimensions?.length) {
        console.warn(`  [CEPAL] ${cepalId}: no dimensions · skipped`);
        continue;
      }
      let yearDimId: number | null = null;
      const yearById = new Map<number, number>();
      // Every dimension that is neither country nor year must collapse to a
      // single "total" member, or the indicator would mix disaggregations.
      const totalFilters: Array<{ key: string; memberId: number }> = [];
      let unsafe = false;
      for (const dim of dims.body.dimensions) {
        const name = String(dim.name ?? "");
        if (/^años/i.test(name)) {
          yearDimId = Number(dim.id);
          for (const m of dim.members ?? []) {
            const y = parseInt(String(m.name), 10);
            if (Number.isFinite(y)) yearById.set(Number(m.id), y);
          }
        } else if (/^país/i.test(name)) {
          // country resolves from the row-level `iso3` field
        } else {
          // Prefer an explicit dimPick for this dimension (member chosen by
          // exact name); otherwise collapse to the generic total member.
          const pickName = dimPick
            ? Object.entries(dimPick).find(([dimSub]) =>
                name.toLowerCase().includes(dimSub.toLowerCase()))?.[1]
            : undefined;
          const member = pickName
            ? (dim.members ?? []).find((m: any) => String(m.name ?? "").trim() === pickName)
            : (dim.members ?? []).find((m: any) =>
                CEPAL_TOTAL_MEMBER.test(String(m.name ?? "").trim()));
          if (!member) { unsafe = true; break; }
          totalFilters.push({ key: `dim_${dim.id}`, memberId: Number(member.id) });
        }
      }
      if (unsafe || yearDimId == null || !yearById.size) {
        console.warn(`  [CEPAL] ${cepalId}: unresolvable dimensions · skipped`);
        continue;
      }

      const data = await fetchJson<{ body: { data: any[] } }>(
        `${CEPALSTAT_API}/indicator/${cepalId}/data?lang=es&format=json`,
        { timeoutMs: 90_000 },
      );
      const rows = data?.body?.data;
      if (!rows?.length) {
        console.warn(`  [CEPAL] ${cepalId}: no data rows · skipped`);
        continue;
      }
      const yearKey = `dim_${yearDimId}`;
      const byCountryRaw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of rows) {
        const iso = String(r.iso3 ?? "").toUpperCase();
        if (!isOurs(iso)) continue;
        if (totalFilters.some((t) => Number(r[t.key]) !== t.memberId)) continue;
        const year = yearById.get(Number(r[yearKey]));
        // CELADE series run 1950–2100; keep estimates + the current-year value,
        // never long-horizon projections.
        if (year == null || year < CEPAL_YEAR_FLOOR || year > THIS_YEAR) continue;
        const v = Number(r.value);
        if (!Number.isFinite(v)) continue;
        const arr = byCountryRaw.get(iso) ?? [];
        arr.push({ year, value: v });
        byCountryRaw.set(iso, arr);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, arr] of byCountryRaw) {
        const s = toSeries(arr);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      if (byCountry.size >= 15) {
        out.push({
          spec: {
            ...spec,
            source_url: () =>
              `https://statistics.cepal.org/portal/cepalstat/dashboard.html?indicator_id=${cepalId}&lang=es`,
          },
          byCountry,
        });
      } else {
        console.warn(`  [CEPAL] ${cepalId}: only ${byCountry.size} countries · skipped`);
      }
      await sleep(300);
    }
    return out;
  },
};

// ─── ILOSTAT (SDMX-CSV) → trabajo-economia + cohesion ────────────────────────
//
// First consumer of the generic SDMX engine (scripts/sources/lib.ts).
// ILOSTAT is the largest verified source in the catalog (1,207 dataflows; the
// SDMX REST channel is canonical now that the bulk file paths 404). Informality
// is the region's defining labor variable. Needs BROWSER_UA. Each flow's key is
// REF_AREA-first + annual freq + dimension wildcards; the engine filters rows to
// the total members (SEX_T, 15+) by column name. The SDMX-CSV query URL is the
// exact, reproducible primary record — used directly as the citation deep link.
const ILO_SDMX_BASE = "https://sdmx.ilo.org/rest/data";
const iloDeepLink =
  (flow: string, key: (iso3: string) => string) => (iso3: string) =>
    `${ILO_SDMX_BASE}/ILO,${flow},1.0/${key(iso3)}?format=csv&startPeriod=2000`;

/**
 * Annual LFS survey flows (unemployment, informality, participation) sometimes
 * publish a quarterly or provisional row stamped with the calendar year still
 * in progress. Keep only complete years: year ≤ current UTC year − 1.
 */
export function iloAnnualSurveyMaxYear(now = new Date()): number {
  return now.getUTCFullYear() - 1;
}

export function iloAnnualSurveyYearAllowed(year: number, now = new Date()): boolean {
  return Number.isFinite(year) && year <= iloAnnualSurveyMaxYear(now);
}

const iloSurveyPeriod = (_iso3: string, timePeriod: string) =>
  iloAnnualSurveyYearAllowed(parseInt(timePeriod, 10));

const adapterILOSTAT: Adapter = makeSdmxAdapter({
  name: "ILOSTAT",
  base: ILO_SDMX_BASE,
  ua: BROWSER_UA,
  flows: [
    {
      spec: {
        id: "ilo_informal_rate", label_es: "Tasa de empleo informal",
        label_en: "Informal employment rate", unit: "%", good_direction: "down",
        pillars: ["trabajo-economia", "cohesion-social-inclusion"],
        source_key: "ILOSTAT", source_name: "OIT · ILOSTAT",
        citation_prefix: "ilo-emp-nifl-rt",
      },
      agency: "ILO", flow: "DF_EMP_NIFL_SEX_RT",
      key: (iso3) => `${iso3}.A..`,
      dimFilters: { SEX: ["SEX_T"] },
      keepPeriod: iloSurveyPeriod,
      deepLink: iloDeepLink("DF_EMP_NIFL_SEX_RT", (iso3) => `${iso3}.A..`),
    },
    {
      spec: {
        id: "ilo_unemployment_rate", label_es: "Tasa de desempleo (15+)",
        label_en: "Unemployment rate (15+)", unit: "%", good_direction: "down",
        pillars: ["trabajo-economia"],
        source_key: "ILOSTAT", source_name: "OIT · ILOSTAT",
        citation_prefix: "ilo-une-deap-rt",
      },
      agency: "ILO", flow: "DF_UNE_DEAP_SEX_AGE_RT",
      key: (iso3) => `${iso3}.A...`,
      dimFilters: { SEX: ["SEX_T"], AGE: ["AGE_YTHADULT_YGE15"] },
      keepPeriod: iloSurveyPeriod,
      deepLink: iloDeepLink("DF_UNE_DEAP_SEX_AGE_RT", (iso3) => `${iso3}.A...`),
    },
    {
      spec: {
        id: "ilo_neet_rate", label_es: "Jóvenes sin empleo, educación ni formación (NINI)",
        label_en: "Youth not in employment, education or training (NEET)", unit: "%",
        good_direction: "down",
        pillars: ["educacion", "cohesion-social-inclusion"],
        source_key: "ILOSTAT", source_name: "OIT · ILOSTAT",
        citation_prefix: "ilo-eip-neet-rt",
      },
      agency: "ILO", flow: "DF_EIP_NEET_SEX_RT",
      key: (iso3) => `${iso3}.A..`,
      dimFilters: { SEX: ["SEX_T"] },
      keepPeriod: iloSurveyPeriod,
      deepLink: iloDeepLink("DF_EIP_NEET_SEX_RT", (iso3) => `${iso3}.A..`),
    },
    {
      spec: {
        id: "ilo_labour_participation", label_es: "Tasa de participación laboral (15+)",
        label_en: "Labour force participation rate (15+)", unit: "%", good_direction: "up",
        pillars: ["trabajo-economia"],
        source_key: "ILOSTAT", source_name: "OIT · ILOSTAT",
        citation_prefix: "ilo-eap-dwap-rt",
      },
      agency: "ILO", flow: "DF_EAP_DWAP_SEX_AGE_RT",
      key: (iso3) => `${iso3}.A...`,
      dimFilters: { SEX: ["SEX_T"], AGE: ["AGE_YTHADULT_YGE15"] },
      keepPeriod: iloSurveyPeriod,
      deepLink: iloDeepLink("DF_EAP_DWAP_SEX_AGE_RT", (iso3) => `${iso3}.A...`),
    },
    {
      spec: {
        id: "ilo_labour_participation_female", label_es: "Participación laboral femenina (15+)",
        label_en: "Female labour force participation rate (15+)", unit: "%", good_direction: "up",
        pillars: ["cohesion-social-inclusion", "trabajo-economia"],
        source_key: "ILOSTAT", source_name: "OIT · ILOSTAT",
        citation_prefix: "ilo-eap-dwap-rt-f",
      },
      agency: "ILO", flow: "DF_EAP_DWAP_SEX_AGE_RT",
      key: (iso3) => `${iso3}.A...`,
      dimFilters: { SEX: ["SEX_F"], AGE: ["AGE_YTHADULT_YGE15"] },
      keepPeriod: iloSurveyPeriod,
      deepLink: iloDeepLink("DF_EAP_DWAP_SEX_AGE_RT", (iso3) => `${iso3}.A...`),
    },
    {
      spec: {
        id: "ilo_labour_income_share", label_es: "Participación del trabajo en el PIB",
        label_en: "Labour income share of GDP", unit: "%", good_direction: "up",
        pillars: ["trabajo-economia", "cohesion-social-inclusion"],
        source_key: "ILOSTAT", source_name: "OIT · ILOSTAT (estimaciones modeladas)",
        citation_prefix: "ilo-lap-2gdp-rt",
      },
      agency: "ILO", flow: "DF_LAP_2GDP_NOC_RT",
      key: (iso3) => `${iso3}.A.`,
      deepLink: iloDeepLink("DF_LAP_2GDP_NOC_RT", (iso3) => `${iso3}.A.`),
    },
    {
      spec: {
        id: "ilo_working_poverty", label_es: "Pobreza laboral (ocupados bajo US$2,15/día)",
        label_en: "Working poverty rate (employed below US$2.15/day)", unit: "%",
        good_direction: "down",
        pillars: ["cohesion-social-inclusion", "trabajo-economia"],
        source_key: "ILOSTAT", source_name: "OIT · ILOSTAT (estimaciones modeladas)",
        citation_prefix: "ilo-sdg-0111-rt",
      },
      agency: "ILO", flow: "DF_SDG_0111_SEX_AGE_RT",
      key: (iso3) => `${iso3}.A...`,
      dimFilters: { SEX: ["SEX_T"], AGE: ["AGE_YTHADULT_YGE15"] },
      deepLink: iloDeepLink("DF_SDG_0111_SEX_AGE_RT", (iso3) => `${iso3}.A...`),
    },
    {
      spec: {
        id: "ilo_social_protection", label_es: "Cobertura de protección social (SDG 1.3.1)",
        label_en: "Social protection coverage (SDG 1.3.1)", unit: "%", good_direction: "up",
        pillars: ["cohesion-social-inclusion"],
        source_key: "ILOSTAT", source_name: "OIT · ILOSTAT (Social Security Inquiry)",
        citation_prefix: "ilo-sdg-0131-rt",
      },
      agency: "ILO", flow: "DF_SDG_0131_SEX_SOC_RT",
      key: (iso3) => `${iso3}.A..SEX_T.SOC_CONTIG_TOTAL`,
      deepLink: iloDeepLink("DF_SDG_0131_SEX_SOC_RT", (iso3) => `${iso3}.A..SEX_T.SOC_CONTIG_TOTAL`),
    },
  ],
});

// ─── IMF World Economic Outlook → economía (RETIRED HERE; see ingest-weo.ts) ──
//
// This adapter used to pull the seven WEO indicators through DBnomics
// (`IMF/WEO:latest`). It is retired because that alias goes stale silently:
// verified 2026-07-23, `IMF/WEO:latest` still 302s to `IMF/WEO:2025-04`, so
// every refresh renewed `retrieved_at` without advancing the vintage and the
// platform showed April-2025 projections (horizon 2030) as current forecasts
// months after the April-2026 round (horizon 2031) had revised them — e.g.
// Argentina 2026 growth 4.52% on screen vs 3.5% in the live IMF release.
//
// The WEO now has a dedicated ingest that pulls from the IMF's own SDMX 3.0 API
// and ASSERTS THE VINTAGE (projection horizon must reach release year + 5),
// so a fresh-but-superseded pull aborts loudly instead of writing:
//
//     bun run scripts/ingest-weo.ts
//
// This stub stays wired into ALL_ADAPTERS so a plain `ingest:multisource` run
// is a no-op for WEO rather than silently overwriting the current vintage with
// the stale mirror. Do not re-point it at DBnomics; fix ingest-weo.ts instead.
const adapterIMFWEO: Adapter = {
  name: "IMF WEO (retired · use scripts/ingest-weo.ts)",
  run: async () => {
    console.warn(
      "  [IMF WEO] skipped · this source is ingested by scripts/ingest-weo.ts " +
      "(IMF SDMX, vintage-asserted). DBnomics' WEO:latest alias serves a superseded vintage.",
    );
    return [];
  },
};

// ─── UNICEF Data Warehouse (SDMX-CSV) → salud ────────────────────────────────
//
// Same generic makeSdmxAdapter engine as ILOSTAT, pointed at a different
// institution (different base/agency) — the "one engine, many institutions"
// proof. UNICEF's GLOBAL_DATAFLOW keys REF_AREA by ISO3 and totals by `_T`, so
// the indicator code lives in the key and SEX/AGE are pinned to `_T`. Both
// indicators are NEW (the platform's WHO/OWID slices don't carry DTP3 coverage
// or skilled-birth-attendance). UNICEF rows even carry a DATA_SOURCE/SOURCE_LINK
// column; the SDMX-CSV query URL is the reproducible citable record.
const UNICEF_BASE = "https://sdmx.data.unicef.org/ws/public/sdmxapi/rest/data";
const unicefDeepLink = (code: string) => (iso3: string) =>
  `${UNICEF_BASE}/UNICEF,GLOBAL_DATAFLOW,1.0/${iso3}.${code}._T._T?format=csv&startPeriod=2000`;

const adapterUNICEF: Adapter = makeSdmxAdapter({
  name: "UNICEF",
  base: UNICEF_BASE,
  ua: BROWSER_UA,
  flows: [
    {
      spec: {
        id: "unicef_dtp3_coverage", label_es: "Cobertura de vacunación DTP3 (infantil)",
        label_en: "DTP3 immunization coverage", unit: "%", good_direction: "up",
        pillars: ["salud"],
        source_key: "UNICEF", source_name: "UNICEF · Data Warehouse",
        citation_prefix: "unicef-im-dtp3",
      },
      agency: "UNICEF", flow: "GLOBAL_DATAFLOW",
      key: (iso3) => `${iso3}.IM_DTP3._T._T`,
      dimFilters: { SEX: ["_T"] },
      deepLink: unicefDeepLink("IM_DTP3"),
    },
    {
      spec: {
        id: "unicef_skilled_birth", label_es: "Partos atendidos por personal calificado",
        label_en: "Births attended by skilled health personnel", unit: "%", good_direction: "up",
        pillars: ["salud"],
        source_key: "UNICEF", source_name: "UNICEF · Data Warehouse",
        citation_prefix: "unicef-mnch-sab",
      },
      agency: "UNICEF", flow: "GLOBAL_DATAFLOW",
      key: (iso3) => `${iso3}.MNCH_SAB._T._T`,
      dimFilters: { SEX: ["_T"] },
      deepLink: unicefDeepLink("MNCH_SAB"),
    },
    {
      spec: {
        id: "unicef_mcv1_coverage", label_es: "Cobertura de vacunación contra el sarampión (MCV1)",
        label_en: "Measles immunization coverage (MCV1)", unit: "%", good_direction: "up",
        pillars: ["salud"],
        source_key: "UNICEF", source_name: "UNICEF · Data Warehouse",
        citation_prefix: "unicef-im-mcv1",
      },
      agency: "UNICEF", flow: "GLOBAL_DATAFLOW",
      key: (iso3) => `${iso3}.IM_MCV1._T._T`,
      dimFilters: { SEX: ["_T"] },
      deepLink: unicefDeepLink("IM_MCV1"),
    },
    {
      spec: {
        id: "unicef_basic_water", label_es: "Población con al menos servicios básicos de agua potable",
        label_en: "Population using at least basic drinking water services", unit: "%", good_direction: "up",
        pillars: ["infraestructura", "salud"],
        source_key: "UNICEF", source_name: "UNICEF · Data Warehouse (JMP)",
        citation_prefix: "unicef-ws-water-basic",
      },
      agency: "UNICEF", flow: "GLOBAL_DATAFLOW",
      key: (iso3) => `${iso3}.WS_PPL_W-ALB._T._T`,
      dimFilters: { SEX: ["_T"] },
      deepLink: unicefDeepLink("WS_PPL_W-ALB"),
    },
    {
      spec: {
        id: "unicef_open_defecation", label_es: "Población que practica defecación al aire libre",
        label_en: "Population practising open defecation", unit: "%", good_direction: "down",
        pillars: ["infraestructura", "salud"],
        source_key: "UNICEF", source_name: "UNICEF · Data Warehouse (JMP)",
        citation_prefix: "unicef-ws-open-def",
      },
      agency: "UNICEF", flow: "GLOBAL_DATAFLOW",
      key: (iso3) => `${iso3}.WS_PPL_S-OD._T._T`,
      dimFilters: { SEX: ["_T"] },
      deepLink: unicefDeepLink("WS_PPL_S-OD"),
    },
    {
      spec: {
        id: "unicef_antenatal_care4", label_es: "Atención prenatal: 4+ consultas durante el embarazo",
        label_en: "Antenatal care, 4+ visits", unit: "%", good_direction: "up",
        pillars: ["salud"],
        source_key: "UNICEF", source_name: "UNICEF · Data Warehouse",
        citation_prefix: "unicef-mnch-anc4",
      },
      agency: "UNICEF", flow: "GLOBAL_DATAFLOW",
      key: (iso3) => `${iso3}.MNCH_ANC4._T._T`,
      dimFilters: { SEX: ["_T"] },
      deepLink: unicefDeepLink("MNCH_ANC4"),
    },
    {
      spec: {
        id: "unicef_early_breastfeeding", label_es: "Inicio temprano de la lactancia materna",
        label_en: "Early initiation of breastfeeding", unit: "%", good_direction: "up",
        pillars: ["salud"],
        source_key: "UNICEF", source_name: "UNICEF · Data Warehouse",
        citation_prefix: "unicef-nt-bf-eibf",
      },
      agency: "UNICEF", flow: "GLOBAL_DATAFLOW",
      key: (iso3) => `${iso3}.NT_BF_EIBF._T._T`,
      dimFilters: { SEX: ["_T"] },
      deepLink: unicefDeepLink("NT_BF_EIBF"),
    },
    // NOTE: child marriage (PT_F_20-24_MRD_U18) was probed but dropped — it is
    // single-survey-point per country (one year), so it cannot form the ≥2-point
    // series the model requires. Left out honestly rather than shown as a flat line.
  ],
});

// ─── OECD Revenue Statistics in LAC (SDMX-CSV) → economía / gobernanza ───────
//
// makeSdmxAdapter again — a 4th institution on the same engine (OECD needs
// format=csvfile, version 2.0; engine handles both via config). OECD's own R&D
// (MSTI) covers only 5 LAC countries — below our 8-geo floor, correctly excluded
// by the probe — so we ingest the region-purpose-built Revenue Statistics in LAC
// (23/25 geos; HTI/VEN absent). Tax STRUCTURE components (income, social-security
// contributions, goods&services) are additive — the platform's OWID tax line is
// the total only. Fully-pinned 7-dim key; SECTOR=S13 (consolidated general govt,
// avoids central/local double-count); UNIT_MEASURE=PT_B1GQ (% of GDP).
const OECD_RSLAC_BASE = "https://sdmx.oecd.org/public/rest/data";
const oecdRslacDeepLink = (stdRev: string) => (iso3: string) =>
  `${OECD_RSLAC_BASE}/OECD.CTP.TPS,DSD_REV_COMP_LAC@DF_RSLAC,2.0/` +
  `${iso3}.TAX_REV.S13.${stdRev}._T.PT_B1GQ.A?startPeriod=2000&format=csvfile`;
const oecdRslacFilters = (stdRev: string) => ({
  MEASURE: ["TAX_REV"], SECTOR: ["S13"], STANDARD_REVENUE: [stdRev],
  CTRY_SPECIFIC_REVENUE: ["_T"], UNIT_MEASURE: ["PT_B1GQ"], FREQ: ["A"],
});
/**
 * One wildcard SDMX pull per revenue code. A per-country fan-out (and the
 * older joined-ISO key) stopped after the first nine geos, so T_5000 never
 * reached ECU…URY and JAM dropped off T_2000.
 */
async function oecdRslacByCountry(stdRev: string): Promise<Map<string, SeriesPoint[]>> {
  const url =
    `${OECD_RSLAC_BASE}/OECD.CTP.TPS,DSD_REV_COMP_LAC@DF_RSLAC,2.0/` +
    `.TAX_REV.S13.${stdRev}._T.PT_B1GQ.A?startPeriod=2000&format=csvfile`;
  const csv = await fetchText(url, { ua: BROWSER_UA, timeoutMs: 120_000 });
  const byCountry = new Map<string, SeriesPoint[]>();
  if (!csv) return byCountry;
  const filters = oecdRslacFilters(stdRev);
  const points = new Map<string, Array<{ year: number; value: number | null }>>();
  for (const r of parseCsv(csv)) {
    const iso3 = (r.REF_AREA ?? "").toUpperCase();
    if (!isOurs(iso3)) continue;
    let ok = true;
    for (const [col, accepted] of Object.entries(filters)) {
      if (!accepted.includes(r[col] ?? "")) { ok = false; break; }
    }
    if (!ok) continue;
    const year = parseInt(r.TIME_PERIOD ?? "", 10);
    const value = r.OBS_VALUE === "" || r.OBS_VALUE == null ? null : Number(r.OBS_VALUE);
    const arr = points.get(iso3) ?? [];
    arr.push({ year, value });
    points.set(iso3, arr);
  }
  for (const [iso, pts] of points) {
    const series = toSeries(pts);
    if (series.length >= 2) byCountry.set(iso, series);
  }
  return byCountry;
}

const OECD_RSLAC_FLOWS: Array<{
  spec: Omit<IndicatorSpec, "source_url">;
  stdRev: string;
}> = [
    {
      spec: {
        id: "oecd_lac_tax_income", label_es: "Impuestos sobre la renta y ganancias (% PIB)",
        label_en: "Taxes on income, profits & capital gains (% GDP)", unit: "% PIB",
        good_direction: "neutral", pillars: ["trabajo-economia", "gobernanza-democratica"],
        source_key: "OECD", source_name: "OCDE · Estadísticas tributarias en ALC",
        citation_prefix: "oecd-rslac-income",
      },
      stdRev: "T_1000",
    },
    {
      spec: {
        id: "oecd_lac_tax_ssc", label_es: "Contribuciones a la seguridad social (% PIB)",
        label_en: "Social security contributions (% GDP)", unit: "% PIB",
        good_direction: "neutral", pillars: ["trabajo-economia", "cohesion-social-inclusion"],
        source_key: "OECD", source_name: "OCDE · Estadísticas tributarias en ALC",
        citation_prefix: "oecd-rslac-ssc",
      },
      stdRev: "T_2000",
    },
    {
      spec: {
        id: "oecd_lac_tax_goods_services", label_es: "Impuestos sobre bienes y servicios (% PIB)",
        label_en: "Taxes on goods & services (% GDP)", unit: "% PIB",
        good_direction: "neutral", pillars: ["trabajo-economia", "gobernanza-democratica"],
        source_key: "OECD", source_name: "OCDE · Estadísticas tributarias en ALC",
        citation_prefix: "oecd-rslac-goods-services",
      },
      stdRev: "T_5000",
    },
];

const adapterOECDRevLAC: Adapter = {
  name: "OECD Revenue Statistics LAC",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const f of OECD_RSLAC_FLOWS) {
      const byCountry = await oecdRslacByCountry(f.stdRev);
      if (byCountry.size < 8) {
        console.warn(`  [OECD Revenue Statistics LAC] ${f.stdRev}: only ${byCountry.size} countries, skipped`);
        continue;
      }
      out.push({
        spec: { ...f.spec, source_url: oecdRslacDeepLink(f.stdRev) },
        byCountry,
      });
    }
    return out;
  },
};

// ─── UNCTAD via UNCTADstat Data Centre (first-party bulk) → economía ─────────
//
// WHY NOT DBNOMICS ANY MORE. The FDI series used to come from the DBnomics
// mirror UNCTAD/FDIIAOFASA. That mirror is dead: the DBnomics dataset reports
// `updated_at: 2020-12-01`, so every country sat frozen at 2019 while UNCTAD
// itself published through 2024. Fixing the artifact would have re-frozen on
// the next ingest, so the fetch path itself is replaced.
//
// THE FIRST-PARTY PATH (keyless, verified 2026-07-23):
//   GET  https://unctadstat-api.unctad.org/api/reportMetadata/<report>   → version
//   POST https://unctadstat-api.unctad.org/api/download/downloaddata     → text/csv
// This is the same endpoint the Data Centre's own "download CSV" button calls,
// with no API key and no login. Note the alternative /bulkdownload/<report>
// route serves a 7-Zip (LZMA2) archive: Node and Bun ship no LZMA, so reading
// it would mean shelling out to a 7-Zip binary that may not exist on the host
// and would fail *silently* into an empty ingest. The CSV endpoint needs no
// external binary, which is why it is the one wired here.
//
// The report `Version` is read at run time rather than pinned: UNCTAD bumps it
// on each release and the download rejects a stale one.
//
// WHY THE RATIO IS COMPUTED. UNCTADstat's current FDI report (US.FdiFlowsStock)
// publishes only "US$ at current prices" and "% of total world" — the legacy
// "% of GDP" measure is no longer exposed. So the indicator is rebuilt exactly
// as UNCTAD defines it, from two UNCTADstat reports at the same vintage:
//   inward FDI stock (% GDP) = US.FdiFlowsStock[Stock, Inward, US$ m]
//                              ÷ US.GDPTotal[US$ at current prices, m] × 100
// Cross-check (2026-07-23): the old frozen DBnomics value for Uruguay 2019 was
// 50.31; recomputing 2019 from today's UNCTADstat files gives 50.87 — the gap
// is UNCTAD's own GDP revision since 2020, not a methodology change. The whole
// series is recomputed from one vintage, so it is internally consistent.
const UNCTAD_FDI_REPORT = "US.FdiFlowsStock";
const UNCTAD_GDP_REPORT = "US.GDPTotal";
const UNCTADSTAT_API = "https://unctadstat-api.unctad.org";

/** UNCTADstat economy codes are zero-padded M49 ("032", "858"). */
const UNCTAD_M49_BY_ISO3: Record<string, string> = Object.fromEntries(
  Object.entries(ISO3_TO_M49).map(([iso3, m49]) => [iso3, m49.padStart(3, "0")]),
);
const UNCTAD_ISO3_BY_M49: Record<string, string> = Object.fromEntries(
  Object.entries(UNCTAD_M49_BY_ISO3).map(([iso3, m49]) => [m49, iso3]),
);

// Latest observation year the UNCTADstat FDI report MUST reach. UNCTAD publishes
// the previous calendar year with the World Investment Report each June, so this
// floor is deliberately one full edition behind "now" — it does not fire on a
// normal publication lag, only when the feed has actually stopped moving. That
// is the exact failure this indicator suffered: the DBnomics mirror kept serving
// 2019 for six years while the ingest timestamp refreshed on every run. Raise it
// when UNCTAD publishes a new annual edition.
const UNCTAD_FDI_MIN_LATEST_YEAR = 2024;

/** Current report version. UNCTAD rejects a download that names a stale one. */
async function unctadReportVersion(report: string): Promise<number | null> {
  const meta = await fetchJson<{ version?: number }>(
    `${UNCTADSTAT_API}/api/reportMetadata/${report}`,
    { timeoutMs: 60_000 },
  );
  return typeof meta?.version === "number" ? meta.version : null;
}

/** Download one UNCTADstat report as CSV rows via the Data Centre download API. */
async function unctadCsv(report: string): Promise<Record<string, string>[]> {
  const version = await unctadReportVersion(report);
  if (version == null) {
    console.warn(`  [unctad] ${report}: no report version · skipped`);
    return [];
  }
  try {
    const res = await fetch(`${UNCTADSTAT_API}/api/download/downloaddata`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/csv", "User-Agent": BROWSER_UA },
      body: JSON.stringify({
        Report: report, Version: version, Select: "", Filter: "", Order: "",
        Compute: "", IsPivot: false, IncludeMetadata: false, LanguageCode: "en",
      }),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) {
      console.warn(`  [unctad] ${report} v${version} → HTTP ${res.status}`);
      return [];
    }
    // The response is UTF-8 with a BOM; strip it so the first header key parses.
    return parseCsv((await res.text()).replace(/^﻿/, ""));
  } catch (e) {
    console.warn(`  [unctad] ${report} download failed: ${(e as Error).message}`);
    return [];
  }
}

const adapterUNCTAD: Adapter = {
  // NOTE: container-port throughput lives in adapterWBExpansion (WB code
  // IS.SHP.GOOD.TU) — WB republishes UNCTAD's maritime series and runs to 2024.
  name: "UNCTAD (UNCTADstat)",
  run: async () => {
    const [fdiRows, gdpRows] = await Promise.all([
      unctadCsv(UNCTAD_FDI_REPORT),
      unctadCsv(UNCTAD_GDP_REPORT),
    ]);
    if (!fdiRows.length || !gdpRows.length) {
      console.warn(`  [unctad] download empty (fdi=${fdiRows.length}, gdp=${gdpRows.length}) · skipped`);
      return [];
    }

    // M0100_Value is absolute US$ at current prices in both reports, so the
    // quotient needs no unit reconciliation. key = `${iso3}:${year}`.
    const stock = new Map<string, number>();
    let latestStockYear = 0;
    for (const r of fdiRows) {
      if (r["Flow_Label"] !== "Stock" || r["Direction_Label"] !== "Inward") continue;
      const iso3 = UNCTAD_ISO3_BY_M49[r["Economy_Code"] ?? ""];
      if (!iso3) continue;
      const v = Number(r["M0100_Value"]);
      const y = Number(r["Year"]);
      if (!Number.isFinite(v) || !Number.isFinite(y)) continue;
      stock.set(`${iso3}:${y}`, v);
      if (y > latestStockYear) latestStockYear = y;
    }
    // Fail loudly rather than re-publishing a frozen panel under a fresh
    // timestamp. This is the guard the DBnomics path never had.
    if (latestStockYear < UNCTAD_FDI_MIN_LATEST_YEAR) {
      throw new Error(
        `UNCTAD FDI: newest inward-stock observation is ${latestStockYear}, expected ` +
        `≥ ${UNCTAD_FDI_MIN_LATEST_YEAR} · the feed has stopped moving, do not republish it.`,
      );
    }
    const gdp = new Map<string, number>();
    for (const r of gdpRows) {
      if (r["Series_Code"] !== "5100") continue; // Total gross domestic product
      const iso3 = UNCTAD_ISO3_BY_M49[r["Economy_Code"] ?? ""];
      if (!iso3) continue;
      const v = Number(r["M0100_Value"]);
      const y = Number(r["Year"]);
      if (Number.isFinite(v) && v > 0 && Number.isFinite(y)) gdp.set(`${iso3}:${y}`, v);
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const iso3 of ISO3_COUNTRIES) {
      const pts: Array<{ year: number; value: number }> = [];
      for (let year = 2000; year <= THIS_YEAR; year++) {
        const s = stock.get(`${iso3}:${year}`);
        const g = gdp.get(`${iso3}:${year}`);
        if (s == null || g == null) continue;
        pts.push({ year, value: Number(((s / g) * 100).toFixed(4)) });
      }
      const series = toSeries(pts);
      if (series.length >= 2) byCountry.set(iso3, series);
    }
    if (!byCountry.size) return [];

    return [{
      spec: {
        id: "unctad_fdi_inward_stock", label_es: "Stock de IED entrante (% PIB)",
        label_en: "Inward FDI stock (% GDP)", unit: "% PIB", good_direction: "neutral",
        pillars: ["trabajo-economia"],
        source_key: "UNCTAD", source_name: "UNCTADstat · Data Centre (UNCTAD)",
        citation_prefix: "unctad-fdi-inward-stock",
        // The Data Centre is an Angular app whose per-country view is client-side
        // state with no stable URL; the report view is the deepest addressable
        // record (indicator-level), one level below the datacentre landing.
        source_url: () => `https://unctadstat.unctad.org/datacentre/dataviewer/${UNCTAD_FDI_REPORT}`,
      },
      byCountry,
    }];
  },
};

// ─── WTO via DBnomics (meta) → economía (trade) ──────────────────────────────
//
// makeDbnomicsAdapter with M49 numeric country codes in the FIRST position.
// A DBnomics mask must follow the dataset's `dimensions_codes_order`, which for
// WTO/ITS_MTV_AX is ['frequency','partner-economies','products-sector',
// 'reporting-economies'] — i.e. A.{partner}.{sector}.{m49}. That is the REVERSE
// of the order in the series_code DBnomics returns ("076.TO.000.A"), which is
// what the previous mask ({m49}.000.{sector}.A) was mistakenly built from: it
// matched zero series, fetchJson returned null, and all four WTO indicators
// baked nothing while looking merely "unwired". Verified 2026-07-28:
// A.000.TO.076 → 1 series to 2025; 076.000.TO.A → 0 series.
// isoFromCode still reads segment 0 of the RETURNED code, which stays
// reporter-first, so it needs no change.
const WTO_M49_BY_ISO3: Record<string, string> = {
  ARG: "032", BLZ: "084", BOL: "068", BRA: "076", CHL: "152", COL: "170", CRI: "188",
  CUB: "192", DOM: "214", ECU: "218", GTM: "320", GUY: "328", HND: "340", HTI: "332",
  JAM: "388", MEX: "484", NIC: "558", PAN: "591", PER: "604", PRY: "600", SLV: "222",
  SUR: "740", TTO: "780", URY: "858", VEN: "862",
};
const WTO_ISO3_BY_M49: Record<string, string> = Object.fromEntries(
  Object.entries(WTO_M49_BY_ISO3).map(([iso, m49]) => [m49, iso]),
);
const wtoIsoFromCode = (code: string) => WTO_ISO3_BY_M49[code.split(".")[0] ?? ""] ?? "";
const wtoMask = (sector: string) => (isos: string[]) =>
  `A.000.${sector}.${isos.map((i) => WTO_M49_BY_ISO3[i]).filter(Boolean).join("+")}`;

const adapterWTO: Adapter = makeDbnomicsAdapter({
  name: "WTO (DBnomics)",
  specs: [
    {
      spec: {
        id: "wto_merchandise_exports", label_es: "Exportaciones de mercancías (al mundo)",
        label_en: "Merchandise exports (to World)", unit: "USD millones", good_direction: "up",
        pillars: ["trabajo-economia"],
        source_key: "WTO", source_name: "OMC · Estadísticas de comercio (vía DBnomics)",
        citation_prefix: "wto-merch-exports",
      },
      provider: "WTO", dataset: "ITS_MTV_AX", indicator: "merch",
      mask: wtoMask("TO"),
      isoFromCode: wtoIsoFromCode,
      deepLink: (iso3) =>
        `https://api.db.nomics.world/v22/series/WTO/ITS_MTV_AX/${WTO_M49_BY_ISO3[iso3]}.TO.000.A?observations=1`,
    },
    {
      spec: {
        id: "wto_services_exports", label_es: "Exportaciones de servicios comerciales (al mundo)",
        label_en: "Commercial services exports (to World)", unit: "USD millones", good_direction: "up",
        pillars: ["trabajo-economia"],
        source_key: "WTO", source_name: "OMC · Estadísticas de comercio (vía DBnomics)",
        citation_prefix: "wto-services-exports",
      },
      provider: "WTO", dataset: "ITS_CS_QAX", indicator: "services",
      mask: wtoMask("SOX"),
      isoFromCode: wtoIsoFromCode,
      deepLink: (iso3) =>
        `https://api.db.nomics.world/v22/series/WTO/ITS_CS_QAX/${WTO_M49_BY_ISO3[iso3]}.SOX.000.A?observations=1`,
    },
    {
      spec: {
        id: "wto_merchandise_imports", label_es: "Importaciones de mercancías (desde el mundo)",
        label_en: "Merchandise imports (from World)", unit: "USD millones", good_direction: "neutral",
        pillars: ["trabajo-economia"],
        source_key: "WTO", source_name: "OMC · Estadísticas de comercio (vía DBnomics)",
        citation_prefix: "wto-merch-imports",
      },
      provider: "WTO", dataset: "ITS_MTV_AM", indicator: "merch_m",
      mask: wtoMask("TO"),
      isoFromCode: wtoIsoFromCode,
      deepLink: (iso3) =>
        `https://api.db.nomics.world/v22/series/WTO/ITS_MTV_AM/${WTO_M49_BY_ISO3[iso3]}.TO.000.A?observations=1`,
    },
    {
      spec: {
        id: "wto_services_imports", label_es: "Importaciones de servicios comerciales (desde el mundo)",
        label_en: "Commercial services imports (from World)", unit: "USD millones", good_direction: "neutral",
        pillars: ["trabajo-economia"],
        source_key: "WTO", source_name: "OMC · Estadísticas de comercio (vía DBnomics)",
        citation_prefix: "wto-services-imports",
      },
      provider: "WTO", dataset: "ITS_CS_QAM", indicator: "services_m",
      mask: wtoMask("SOX"),
      isoFromCode: wtoIsoFromCode,
      deepLink: (iso3) =>
        `https://api.db.nomics.world/v22/series/WTO/ITS_CS_QAM/${WTO_M49_BY_ISO3[iso3]}.SOX.000.A?observations=1`,
    },
  ],
});

// ─── Climate TRACE (independent emissions inventory, JSON API) → ambiente ────
//
// Gap-pillar fill (medio-ambiente-clima). Independent satellite-derived MRV —
// additive to Climate Watch (different methodology incl. LULUCF; sovereignty
// framing). The /v6/country/emissions endpoint SUMS over the since..to window,
// so we issue one call per year (all 25 ISO3 at once) and stamp the year. Value
// at obj.emissions.co2e_100yr (GWP-100). Keyless, CC-BY. ISO3 in `country`.
const CLIMATETRACE_COUNTRIES = [...ISO3_COUNTRIES].join(",");
const adapterClimateTrace: Adapter = {
  name: "Climate TRACE",
  run: async () => {
    const raw = new Map<string, Array<{ year: number; value: number | null }>>();
    // Climate TRACE accumulates the CURRENT year month by month, so the running
    // year is always a partial: on 2026-07-28 BRA 2026 = 455 Mt against 1,368 Mt
    // for full-year 2025 (33%, i.e. ~4 months). Baking it understates every
    // country and draws a fabricated cliff at the end of the series. Stop at the
    // last COMPLETE year.
    for (let year = 2015; year < THIS_YEAR; year++) {
      const url =
        `https://api.climatetrace.org/v6/country/emissions?since=${year}&to=${year}` +
        `&countries=${CLIMATETRACE_COUNTRIES}`;
      const arr = await fetchJson<any[]>(url, { timeoutMs: 45_000 });
      if (!Array.isArray(arr)) continue;
      for (const o of arr) {
        const iso = String(o?.country || "");
        if (!isOurs(iso)) continue;
        const v = o?.emissions?.co2e_100yr;
        if (v == null || !Number.isFinite(Number(v))) continue;
        const a = raw.get(iso) ?? [];
        a.push({ year, value: Number(v) });
        raw.set(iso, a);
      }
    }
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, pts] of raw) {
      const s = toSeries(pts);
      // Belt-and-braces against a future partial slipping through: an annual
      // inventory does not fall by >30% year on year. If the final point does,
      // it is an incomplete accumulation, not a real collapse — drop it.
      while (s.length >= 2) {
        const last = s[s.length - 1], prev = s[s.length - 2];
        if (last.value != null && prev.value != null && prev.value > 0 && last.value < prev.value * 0.7) {
          console.warn(`  [Climate TRACE] ${iso} ${last.year}=${last.value} is <70% of ${prev.year}=${prev.value} · dropping partial year`);
          s.pop();
        } else break;
      }
      if (s.length >= 2) byCountry.set(iso, s);
    }
    if (byCountry.size < 8) {
      console.warn(`  [Climate TRACE] only ${byCountry.size} countries · skipped`);
      return [];
    }
    return [{
      spec: {
        id: "climatetrace_co2e_total",
        label_es: "Emisiones totales de GEI (CO2e, GWP-100) · inventario independiente",
        label_en: "Total GHG emissions (CO2e, GWP-100)", unit: "t CO2e/año",
        good_direction: "down", pillars: ["medio-ambiente-clima"],
        source_key: "CLIMATE_TRACE", source_name: "Climate TRACE",
        citation_prefix: "climatetrace-co2e",
        source_url: (iso3) =>
          `https://api.climatetrace.org/v6/country/emissions?since=${THIS_YEAR - 1}&to=${THIS_YEAR - 1}&countries=${iso3}`,
      },
      byCountry,
    }];
  },
};

// ─── Political Terror Scale (bulk CSV) → justicia + seguridad ────────────────
//
// Gap-pillar fill. State-violence scale 1-5 (higher = worse), 1976-2024. Use the
// US State Dept column PTS_S (full 25/25 coverage; Amnesty/HRW columns are gappy).
// File is LATIN-1, not UTF-8 — decode the buffer accordingly. ISO3 in
// WordBank_Code_A; missing values are the literal string "NA".
const adapterPTS: Adapter = {
  name: "Political Terror Scale",
  run: async () => {
    const buf = await fetchBuffer(
      "https://www.politicalterrorscale.org/Data/Files/PTS-2025.csv",
      { timeoutMs: 60_000 },
    );
    if (!buf) return [];
    const rows = parseCsv(Buffer.from(buf).toString("latin1"));
    const raw = new Map<string, Array<{ year: number; value: number | null }>>();
    for (const r of rows) {
      const iso = (r.WordBank_Code_A || "").trim();
      if (!isOurs(iso)) continue;
      const sc = r.PTS_S;
      if (!sc || sc === "NA" || sc === ".") continue;
      const v = Number(sc);
      const year = parseInt(r.Year, 10);
      if (!Number.isFinite(v) || !Number.isFinite(year)) continue;
      const a = raw.get(iso) ?? [];
      a.push({ year, value: v });
      raw.set(iso, a);
    }
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, pts] of raw) {
      const s = toSeries(pts);
      if (s.length >= 2) byCountry.set(iso, s);
    }
    if (byCountry.size < 8) {
      console.warn(`  [PTS] only ${byCountry.size} countries · skipped`);
      return [];
    }
    return [{
      spec: {
        id: "pts_state_terror",
        label_es: "Escala de Terror Político (puntaje Depto. de Estado EE.UU.)",
        label_en: "Political Terror Scale (US State Dept score)", unit: "1–5",
        good_direction: "down", pillars: ["justicia-estado-derecho", "seguridad"],
        source_key: "PTS", source_name: "Political Terror Scale",
        citation_prefix: "pts-state",
        source_url: () => "https://www.politicalterrorscale.org/Data/Download.html",
      },
      byCountry,
    }];
  },
};

// ─── International IDEA — Global State of Democracy Indices v10 (bulk CSV) ────
//
// Gap-pillar fill (gobernanza-democratica + justicia-estado-derecho). One CSV,
// country-year, ISO3 in `iso3c`, attribute point-estimates in the *_est columns
// (0–1, higher=better). 24/25 geos (Belize unscored). UTF-8, fully quoted.
//
// v10 (published 2026-06) covers 1975–2025 for 174 countries and supersedes v9
// (1975–2024). IDEA also RESTATES history in each edition, so the whole series
// is re-read from the new file rather than appending a 2025 point to v9 values.
// The version lives in the URL path, so bumping the edition is a one-line change
// here — and that one line is the thing that goes stale, which is why the year
// coverage is asserted below instead of trusted.
// Latest year the pinned GSoD file MUST reach. v10 runs through 2025; raise
// this together with the URL when IDEA publishes the next edition.
const GSOD_MIN_LATEST_YEAR = 2025;

const GSOD_INDICATORS: Array<{ col: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  {
    col: "rule_law_est",
    spec: {
      id: "idea_gsod_rule_law", label_es: "Estado de derecho (Índice de Democracia, IDEA)",
      label_en: "Rule of Law (Global State of Democracy)", unit: "0–1", good_direction: "up",
      pillars: ["justicia-estado-derecho", "gobernanza-democratica"],
      source_key: "IDEA", source_name: "International IDEA · Global State of Democracy",
      citation_prefix: "idea-gsod-rule-law",
    },
  },
  {
    col: "representation_est",
    spec: {
      id: "idea_gsod_representation", label_es: "Representación (Índice de Democracia, IDEA)",
      label_en: "Representation (Global State of Democracy)", unit: "0–1", good_direction: "up",
      pillars: ["gobernanza-democratica"],
      source_key: "IDEA", source_name: "International IDEA · Global State of Democracy",
      citation_prefix: "idea-gsod-representation",
    },
  },
  {
    col: "rights_est",
    spec: {
      id: "idea_gsod_rights", label_es: "Derechos (Índice de Democracia, IDEA)",
      label_en: "Rights (Global State of Democracy)", unit: "0–1", good_direction: "up",
      pillars: ["gobernanza-democratica", "justicia-estado-derecho"],
      source_key: "IDEA", source_name: "International IDEA · Global State of Democracy",
      citation_prefix: "idea-gsod-rights",
    },
  },
];
const adapterGSOD: Adapter = {
  name: "International IDEA GSoD",
  run: async () => {
    const buf = await fetchBuffer(
      "https://www.idea.int/sites/default/files/2026-06/gsod_indices_v10.csv",
      { timeoutMs: 120_000 },
    );
    if (!buf) return [];
    const rows = parseCsv(Buffer.from(buf).toString("utf8"));
    // Fail loudly if the pinned file is not the edition we think it is. Without
    // this, a silently-superseded URL just keeps serving an older panel and the
    // staleness is invisible — which is exactly how this indicator got stuck a
    // full edition behind.
    const maxYear = Math.max(
      ...rows.map((r) => parseInt(r.year, 10)).filter((y) => Number.isFinite(y)),
    );
    if (maxYear < GSOD_MIN_LATEST_YEAR) {
      throw new Error(
        `IDEA GSoD: file ends at ${maxYear}, expected ≥ ${GSOD_MIN_LATEST_YEAR} · the pinned CSV is a superseded edition, bump the URL.`,
      );
    }
    const out: IndicatorData[] = [];
    for (const ind of GSOD_INDICATORS) {
      const raw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of rows) {
        const iso = (r.iso3c || "").trim();
        if (!isOurs(iso)) continue;
        const sc = r[ind.col];
        if (!sc || sc === "NA") continue;
        const v = Number(sc);
        const year = parseInt(r.year, 10);
        if (!Number.isFinite(v) || !Number.isFinite(year)) continue;
        const a = raw.get(iso) ?? [];
        a.push({ year, value: v });
        raw.set(iso, a);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of raw) {
        const s = toSeries(pts);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      if (byCountry.size >= 8) {
        out.push({
          spec: {
            ...ind.spec,
            source_url: () => "https://www.idea.int/gsod-indices/",
          },
          byCountry,
        });
      }
    }
    return out;
  },
};

// ─── Ember — Yearly Electricity Data (bulk CSV, long format) ─────────────────
//
// Gap-pillar fill (medio-ambiente-clima + infraestructura). One long-format CSV,
// country-year. Each indicator = a (Category, Subcategory, Variable, Unit) tuple
// — the SAME Variable appears under %, TWh and GW, so Unit MUST be part of the
// filter. ISO3 in the native "ISO 3 code" column (country names carry
// parentheticals, so never key on Area). Filter Area type='Country or economy'
// to drop regional/global aggregate rows. 25/25 geos, latest year 2024.
const EMBER_INDICATORS: Array<{
  category: string; subcategory: string; variable: string; unit: string;
  spec: Omit<IndicatorSpec, "source_url">;
}> = [
  {
    category: "Electricity generation", subcategory: "Aggregate fuel",
    variable: "Renewables", unit: "%",
    spec: {
      id: "ember_renewables_pct_generation",
      label_es: "Renovables (% de la generación eléctrica)",
      label_en: "Renewables (% of electricity generation)", unit: "%",
      good_direction: "up", pillars: ["medio-ambiente-clima", "infraestructura"],
      source_key: "EMBER", source_name: "Ember · Yearly Electricity Data",
      citation_prefix: "ember-renewables-pct",
    },
  },
  {
    category: "Electricity generation", subcategory: "Aggregate fuel",
    variable: "Wind and Solar", unit: "%",
    spec: {
      id: "ember_wind_solar_pct_generation",
      label_es: "Eólica y solar (% de la generación eléctrica)",
      label_en: "Wind and solar (% of electricity generation)", unit: "%",
      good_direction: "up", pillars: ["medio-ambiente-clima", "infraestructura"],
      source_key: "EMBER", source_name: "Ember · Yearly Electricity Data",
      citation_prefix: "ember-wind-solar-pct",
    },
  },
  {
    category: "Electricity demand", subcategory: "Demand per capita",
    variable: "Demand per capita", unit: "MWh",
    spec: {
      id: "ember_demand_per_capita_mwh",
      label_es: "Demanda eléctrica per cápita",
      label_en: "Electricity demand per capita", unit: "MWh per capita",
      good_direction: "neutral", pillars: ["infraestructura", "medio-ambiente-clima"],
      source_key: "EMBER", source_name: "Ember · Yearly Electricity Data",
      citation_prefix: "ember-demand-per-capita",
    },
  },
];
const adapterEmber: Adapter = {
  name: "Ember Yearly Electricity",
  run: async () => {
    const buf = await fetchBuffer(
      "https://storage.googleapis.com/emb-prod-bkt-publicdata/public-downloads/yearly_full_release_long_format.csv",
      { timeoutMs: 120_000 },
    );
    if (!buf) return [];
    const rows = parseCsv(Buffer.from(buf).toString("utf8"));
    const out: IndicatorData[] = [];
    for (const ind of EMBER_INDICATORS) {
      const raw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of rows) {
        if ((r["Area type"] || "").trim() !== "Country or economy") continue;
        if ((r.Category || "").trim() !== ind.category) continue;
        if ((r.Subcategory || "").trim() !== ind.subcategory) continue;
        if ((r.Variable || "").trim() !== ind.variable) continue;
        if ((r.Unit || "").trim() !== ind.unit) continue;
        const iso = (r["ISO 3 code"] || "").trim();
        if (!isOurs(iso)) continue;
        const sc = r.Value;
        if (sc === undefined || sc === "" || sc === "NA") continue;
        const v = Number(sc);
        const year = parseInt(r.Year, 10);
        if (!Number.isFinite(v) || !Number.isFinite(year)) continue;
        const a = raw.get(iso) ?? [];
        a.push({ year, value: v });
        raw.set(iso, a);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of raw) {
        const s = toSeries(pts);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      if (byCountry.size >= 8) {
        out.push({
          spec: {
            ...ind.spec,
            source_url: () => "https://ember-energy.org/data/yearly-electricity-data/",
          },
          byCountry,
        });
      }
    }
    return out;
  },
};

// ─── World Inequality Database (WID) — top pre-tax income shares ─────────────
//
// Deepen cohesion + economy. Per-country bulk CSV (ISO2 URL pattern), SEMICOLON
// delimited (not comma) — parsed line-wise here rather than via the comma-only
// shared parseCsv. Header: country;variable;percentile;year;value;age;pop.
// The pre-tax NATIONAL income share for equal-split adults (20+) is variable
// 'sptincj992' (concept+pop+age ordering); percentile p90p100=top10%,
// p99p100=top1%. Values are fractions 0–1 → ×100 for %. 25/25 geos (WID provides
// DINA-modeled estimates region-wide; full historical series are distinct/real).
/** WID bulk `data_quality` 0 = regional imputation, not a national observation. */
export const WID_REGIONAL_IMPUTATION_TAG = "imputación regional WID";

export function widQualityIsRegionalImputation(flag: string | undefined | null): boolean {
  return String(flag ?? "").trim() === "0";
}

const WID_SHARE_VARIABLE = "sptincj992";
const WID_GINI_VARIABLE = "gptincj992"; // Gini of pre-tax national income (adults equal-split)
const WID_SHARE_INDICATORS: Array<{ percentile: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  {
    percentile: "p90p100",
    spec: {
      id: "wid_top10_pretax_income_share",
      label_es: "Participación del 10% más rico (ingreso antes de impuestos)",
      label_en: "Top 10% pre-tax income share", unit: "%", good_direction: "down",
      pillars: ["cohesion-social-inclusion", "trabajo-economia"],
      source_key: "WID", source_name: "World Inequality Database",
      citation_prefix: "wid-top10-income",
    },
  },
  {
    percentile: "p99p100",
    spec: {
      id: "wid_top1_pretax_income_share",
      label_es: "Participación del 1% más rico (ingreso antes de impuestos)",
      label_en: "Top 1% pre-tax income share", unit: "%", good_direction: "down",
      pillars: ["cohesion-social-inclusion", "trabajo-economia"],
      source_key: "WID", source_name: "World Inequality Database",
      citation_prefix: "wid-top1-income",
    },
  },
];
const WID_GINI_SPEC: Omit<IndicatorSpec, "source_url"> = {
  id: "wid_gini_pretax_income",
  label_es: "Coeficiente de Gini (ingreso nacional antes de impuestos, WID)",
  label_en: "Gini coefficient (pre-tax national income, WID)",
  unit: "índice (0–1)",
  good_direction: "down",
  pillars: ["cohesion-social-inclusion", "trabajo-economia"],
  source_key: "WID",
  source_name: "World Inequality Database",
  citation_prefix: "wid-gini-pretax",
};
const adapterWID: Adapter = {
  name: "World Inequality Database",
  run: async () => {
    // percentile → iso3 → raw points (shares)
    const acc = new Map<string, Map<string, Array<{ year: number; value: number | null; quality: string }>>>();
    for (const ind of WID_SHARE_INDICATORS) acc.set(ind.percentile, new Map());
    const giniAcc = new Map<string, Array<{ year: number; value: number | null; quality: string }>>();
    await mapLimit([...ISO3_COUNTRIES], 4, async (iso3) => {
      const iso2 = ISO3_TO_ISO2[iso3];
      if (!iso2) return;
      const buf = await fetchBuffer(
        `https://wid.world/bulk_download/WID_data_${iso2}.csv`,
        { timeoutMs: 120_000 },
      );
      if (!buf) return;
      const text = Buffer.from(buf).toString("utf8");
      for (const line of text.split("\n")) {
        if (!line.includes(WID_SHARE_VARIABLE) && !line.includes(WID_GINI_VARIABLE)) continue;
        const f = line.split(";");
        const year = parseInt(f[3], 10);
        const v = Number(f[4]);
        if (!Number.isFinite(year) || !Number.isFinite(v)) continue;
        const quality = (f[7] ?? "").trim();
        if (f[1] === WID_SHARE_VARIABLE) {
          const target = acc.get(f[2]);
          if (!target) continue;
          const a = target.get(iso3) ?? [];
          a.push({ year, value: v * 100, quality }); // fraction → %
          target.set(iso3, a);
        } else if (f[1] === WID_GINI_VARIABLE && f[2] === "p0p100") {
          const a = giniAcc.get(iso3) ?? [];
          a.push({ year, value: v, quality }); // keep 0–1 Gini scale
          giniAcc.set(iso3, a);
        }
      }
    });
    const tagSource = (base: string, imputed: boolean) =>
      imputed ? `${base} · ${WID_REGIONAL_IMPUTATION_TAG}` : base;
    const withQuality = (
      spec: Omit<IndicatorSpec, "source_url">,
      rows: Map<string, Array<{ year: number; value: number | null; quality: string }>>,
    ): IndicatorData | null => {
      const byCountry = new Map<string, SeriesPoint[]>();
      const sourceNameByCountry = new Map<string, string>();
      for (const [iso, pts] of rows) {
        const s = toSeries(pts);
        if (s.length < 2) continue;
        const tip = s[s.length - 1]!.year;
        const tipQuality = [...pts].reverse().find((p) => p.year === tip)?.quality;
        byCountry.set(iso, s);
        sourceNameByCountry.set(
          iso,
          tagSource(spec.source_name, widQualityIsRegionalImputation(tipQuality)),
        );
      }
      if (byCountry.size < 8) return null;
      const data: IndicatorData & { sourceNameByCountry: Map<string, string> } = {
        spec: { ...spec, source_url: () => "https://wid.world/data/" },
        byCountry,
        sourceNameByCountry,
      };
      return data;
    };
    const out: IndicatorData[] = [];
    for (const ind of WID_SHARE_INDICATORS) {
      const built = withQuality(ind.spec, acc.get(ind.percentile)!);
      if (built) out.push(built);
    }
    {
      const built = withQuality(WID_GINI_SPEC, giniAcc);
      if (built) out.push(built);
    }
    return out;
  },
};

// ─── UNODC — Crime & Criminal Justice (CTS) bulk XLSX ────────────────────────
//
// Gap-pillar fill (seguridad + justicia-estado-derecho). Two long-format
// workbooks: prison population rate (per 100k) and firearm-homicide rate (per
// 100k, homicide-by-mechanism — distinct from the SDG total-homicide rate we
// already carry via UNSD). Header sits on row 3 (rows 1–2 are a publisher
// banner) → found dynamically by locating the row that contains "Iso3_code".
// Drupal rotates the month-folder path and appends a dedup suffix, so the live
// URL is discovered via the JSON:API, falling back to the last-verified path.
async function fetchUnodcXlsx(
  keyword: string, baseName: string, fallback: string,
): Promise<ArrayBuffer | null> {
  let url = fallback;
  try {
    const api =
      "https://data.unodc.org/jsonapi/file/file" +
      "?filter%5Bfilename%5D%5Boperator%5D=CONTAINS" +
      `&filter%5Bfilename%5D%5Bvalue%5D=${keyword}`;
    const j: any = await fetchJson(api, { timeoutMs: 30_000 });
    const data = j?.data;
    if (Array.isArray(data)) {
      const matches = data
        .filter((d: any) => {
          const fn = d?.attributes?.filename;
          return typeof fn === "string" && fn.startsWith(baseName) &&
            fn.endsWith(".xlsx") && d?.attributes?.uri?.url;
        })
        .sort((a: any, b: any) =>
          String(b.attributes.created).localeCompare(String(a.attributes.created)));
      if (matches.length) {
        const uri = matches[0].attributes.uri.url as string;
        url = uri.startsWith("http") ? uri : `https://data.unodc.org${uri}`;
      }
    }
  } catch { /* fall back to last-verified URL */ }
  return fetchBuffer(url, { timeoutMs: 120_000 });
}
const UNODC_INDICATORS: Array<{
  keyword: string; baseName: string; fallback: string; sheet: string;
  match: Record<string, string>;
  spec: Omit<IndicatorSpec, "source_url">;
}> = [
  {
    keyword: "prisons", baseName: "data_cts_prisons_and_prisoners",
    // 2026-05/..._0.xlsx now 404s; UNODC republished under 2026-07 without the
    // `_0` suffix (verified 200, 2026-07-28).
    fallback: "https://data.unodc.org/sites/dataportal.unodc.org/files/2026-07/data_cts_prisons_and_prisoners.xlsx",
    sheet: "data_cts_prisons_and_prisoners",
    match: {
      Indicator: "Persons held", Dimension: "Total", Category: "Total",
      Sex: "Total", Age: "Total", "Unit of measurement": "Rate per 100,000 population",
    },
    spec: {
      id: "unodc_prison_pop_rate",
      label_es: "Tasa de población penitenciaria (por 100.000 habitantes)",
      label_en: "Prison population rate (per 100,000 population)",
      unit: "por 100.000 hab.", good_direction: "down",
      pillars: ["seguridad", "justicia-estado-derecho"],
      source_key: "UNODC", source_name: "UNODC · Crime & Criminal Justice (CTS)",
      citation_prefix: "unodc-prison-pop-rate",
    },
  },
  {
    keyword: "intentional_homicide", baseName: "data_cts_intentional_homicide",
    fallback: "https://data.unodc.org/sites/dataportal.unodc.org/files/2026-07/data_cts_intentional_homicide.xlsx",
    sheet: "data_cts_intentional_homicide",
    match: {
      Indicator: "Victims of intentional homicide", Dimension: "by mechanisms",
      Category: "Firearms or explosives - firearms", Sex: "Total", Age: "Total",
      "Unit of measurement": "Rate per 100,000 population",
    },
    spec: {
      id: "unodc_homicide_firearm_rate",
      label_es: "Tasa de homicidios por arma de fuego (por 100.000 habitantes)",
      label_en: "Firearm-related homicide rate (per 100,000 population)",
      unit: "por 100.000 hab.", good_direction: "down",
      pillars: ["seguridad", "justicia-estado-derecho"],
      source_key: "UNODC", source_name: "UNODC · Crime & Criminal Justice (CTS)",
      citation_prefix: "unodc-homicide-firearm-rate",
    },
  },
];
const adapterUNODC: Adapter = {
  name: "UNODC CTS",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const ind of UNODC_INDICATORS) {
      const buf = await fetchUnodcXlsx(ind.keyword, ind.baseName, ind.fallback);
      if (!buf) continue;
      let rows: any[][];
      try {
        const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
        const ws =
          wb.Sheets[ind.sheet] ??
          wb.Sheets[wb.SheetNames.find((n) => n.includes(ind.baseName)) ?? wb.SheetNames[0]];
        if (!ws) continue;
        rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null }) as any[][];
      } catch (e) {
        console.warn(`  [UNODC] ${ind.keyword} parse failed: ${(e as Error).message}`);
        continue;
      }
      const hi = rows.findIndex((r) => Array.isArray(r) && r.includes("Iso3_code"));
      if (hi < 0) continue;
      const header = rows[hi].map((h) => String(h));
      const col = (name: string) => header.indexOf(name);
      const isoCol = col("Iso3_code"), yearCol = col("Year"), valCol = col("VALUE");
      const matchCols = Object.keys(ind.match).map((k) => ({ idx: col(k), want: ind.match[k] }));
      if (isoCol < 0 || yearCol < 0 || valCol < 0 || matchCols.some((m) => m.idx < 0)) continue;
      const raw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (let r = hi + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!Array.isArray(row)) continue;
        if (matchCols.some((m) => String(row[m.idx] ?? "").trim() !== m.want)) continue;
        const iso = String(row[isoCol] ?? "").trim().toUpperCase();
        if (!isOurs(iso)) continue;
        const year = parseInt(String(row[yearCol] ?? ""), 10);
        const v = Number(row[valCol]);
        if (!Number.isFinite(year) || !Number.isFinite(v)) continue;
        const a = raw.get(iso) ?? [];
        a.push({ year, value: v });
        raw.set(iso, a);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of raw) {
        const s = toSeries(pts);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      if (byCountry.size >= 8) {
        out.push({
          spec: {
            ...ind.spec,
            source_url: () => "https://dataunodc.un.org/",
          },
          byCountry,
        });
      }
    }
    return out;
  },
};

// ─── World Justice Project — Rule of Law Index (bulk XLSX) ───────────────────
//
// Gap-pillar fill (justicia-estado-derecho + gobernanza + seguridad). The
// "Historical Data" sheet is long-format (one row per country-year, all 12
// survey rounds); each index is its own column. ISO3 in "Country Code". Year is
// mixed-type — most rounds are ints, the first two are string labels
// '2012-2013' / '2017-2018' → take first 4 chars. 24/25 (Cuba unsurveyed).
const WJP_INDICATORS: Array<{ col: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  {
    col: "WJP Rule of Law Index: Overall Score",
    spec: {
      id: "wjp_rol_overall",
      label_es: "Índice de Estado de Derecho (puntuación general)",
      label_en: "Rule of Law Index: Overall Score", unit: "0–1", good_direction: "up",
      pillars: ["justicia-estado-derecho", "gobernanza-democratica"],
      source_key: "WJP", source_name: "World Justice Project · Rule of Law Index",
      citation_prefix: "wjp-rol-overall",
    },
  },
  {
    col: "Factor 8: Criminal Justice",
    spec: {
      id: "wjp_factor8_criminal_justice",
      label_es: "Estado de derecho · Factor 8: Justicia penal",
      label_en: "Rule of Law · Factor 8: Criminal Justice", unit: "0–1", good_direction: "up",
      pillars: ["justicia-estado-derecho", "seguridad"],
      source_key: "WJP", source_name: "World Justice Project · Rule of Law Index",
      citation_prefix: "wjp-factor8-criminal-justice",
    },
  },
  {
    col: "Factor 1: Constraints on Government Powers",
    spec: {
      id: "wjp_factor1_constraints_on_gov",
      label_es: "Estado de derecho · Factor 1: Límites al poder gubernamental",
      label_en: "Rule of Law · Factor 1: Constraints on Government Powers",
      unit: "0–1", good_direction: "up",
      pillars: ["gobernanza-democratica", "justicia-estado-derecho"],
      source_key: "WJP", source_name: "World Justice Project · Rule of Law Index",
      citation_prefix: "wjp-factor1-constraints-on-gov",
    },
  },
];
const adapterWJP: Adapter = {
  name: "WJP Rule of Law",
  run: async () => {
    const buf = await fetchBuffer(
      "https://worldjusticeproject.org/rule-of-law-index/downloads/2025_wjp_rule_of_law_index_HISTORICAL_DATA_FILE.xlsx",
      { timeoutMs: 90_000 },
    );
    if (!buf) return [];
    let rows: any[][];
    try {
      const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
      const ws =
        wb.Sheets["Historical Data"] ??
        wb.Sheets[wb.SheetNames.find((n) => /historical/i.test(n)) ?? wb.SheetNames[wb.SheetNames.length - 1]];
      if (!ws) return [];
      rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null }) as any[][];
    } catch (e) {
      console.warn(`  [WJP] parse failed: ${(e as Error).message}`);
      return [];
    }
    const hi = rows.findIndex((r) => Array.isArray(r) && r.includes("Country Code"));
    if (hi < 0) return [];
    const header = rows[hi].map((h) => String(h ?? ""));
    const findCol = (name: string) => {
      const i = header.indexOf(name);
      return i >= 0 ? i : header.findIndex((h) => h.trim() === name.trim());
    };
    const isoCol = findCol("Country Code"), yearCol = findCol("Year");
    if (isoCol < 0 || yearCol < 0) return [];
    const out: IndicatorData[] = [];
    for (const ind of WJP_INDICATORS) {
      const vCol = findCol(ind.col);
      if (vCol < 0) continue;
      const raw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (let r = hi + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!Array.isArray(row)) continue;
        const iso = String(row[isoCol] ?? "").trim().toUpperCase();
        if (!isOurs(iso)) continue;
        const year = parseInt(String(row[yearCol] ?? "").slice(0, 4), 10);
        const cell = row[vCol];
        if (cell == null || cell === "") continue;
        const v = Number(cell);
        if (!Number.isFinite(year) || !Number.isFinite(v)) continue;
        const a = raw.get(iso) ?? [];
        a.push({ year, value: v });
        raw.set(iso, a);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of raw) {
        const s = toSeries(pts);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      if (byCountry.size >= 8) {
        out.push({
          spec: { ...ind.spec, source_url: () => "https://worldjusticeproject.org/rule-of-law-index/" },
          byCountry,
        });
      }
    }
    return out;
  },
};

// ─── Bertelsmann Transformation Index (BTI) — bulk XLSX, multi-edition ────────
//
// Gap-pillar fill (gobernanza-democratica). Each edition file is a single-year
// snapshot (no year column), so to form a series (the ingest drops <2-point
// series) we read three biennial editions: 2026→2025, 2024→2023, 2022→2021.
// Country is an English NAME in column 0 (no ISO); index columns by header label
// (the "Code | Label" headers carry a leading indent → trim + endsWith match).
// 22/25 (BTI does not assess Belize, Guyana, Suriname).
const BTI_NAME_TO_ISO3: Record<string, string> = {
  "Argentina": "ARG", "Bolivia": "BOL", "Brazil": "BRA", "Chile": "CHL",
  "Colombia": "COL", "Costa Rica": "CRI", "Cuba": "CUB", "Dominican Republic": "DOM",
  "Ecuador": "ECU", "El Salvador": "SLV", "Guatemala": "GTM", "Haiti": "HTI",
  "Honduras": "HND", "Jamaica": "JAM", "Mexico": "MEX", "Nicaragua": "NIC",
  "Panama": "PAN", "Paraguay": "PRY", "Peru": "PER", "Trinidad and Tobago": "TTO",
  "Uruguay": "URY", "Venezuela": "VEN",
};
const BTI_EDITIONS: Array<{ url: string; year: number }> = [
  { url: "https://bti-project.org/fileadmin/api/content/en/downloads/data/BTI_2026_Scores.xlsx", year: 2025 },
  { url: "https://bti-project.org/fileadmin/api/content/en/downloads/data/BTI_2024_Scores.xlsx", year: 2023 },
  { url: "https://bti-project.org/fileadmin/api/content/en/downloads/data/BTI_2022_Scores.xlsx", year: 2021 },
];

/** Edition workbook for a vintage year. /en/data is a 500; the xlsx is the record. */
function btiRecordUrl(_iso3: string, year?: number): string {
  const hit = BTI_EDITIONS.find((e) => e.year === year);
  return (hit ?? BTI_EDITIONS[0]).url;
}
// Match the exact pipe-prefixed SCORE label (1–10), not the "Ranking …" rank
// columns nor the duplicate second block — findIndex takes the first (primary).
const BTI_INDICATORS: Array<{ label: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  {
    label: "SI | Democracy Status",
    spec: {
      id: "bti_democracy_status",
      label_es: "Estatus de democracia (BTI)", label_en: "Democracy Status (BTI)",
      unit: "1–10", good_direction: "up", pillars: ["gobernanza-democratica"],
      source_key: "BTI", source_name: "Bertelsmann Transformation Index",
      citation_prefix: "bti-democracy-status",
    },
  },
  {
    label: "G | Governance Index",
    spec: {
      id: "bti_governance_index",
      label_es: "Índice de gobernanza (BTI)", label_en: "Governance Index (BTI)",
      unit: "1–10", good_direction: "up", pillars: ["gobernanza-democratica"],
      source_key: "BTI", source_name: "Bertelsmann Transformation Index",
      citation_prefix: "bti-governance-index",
    },
  },
];
const adapterBTI: Adapter = {
  name: "Bertelsmann Transformation Index",
  run: async () => {
    const acc = new Map<string, Map<string, Array<{ year: number; value: number | null }>>>();
    for (const ind of BTI_INDICATORS) acc.set(ind.spec.id, new Map());
    for (const ed of BTI_EDITIONS) {
      const buf = await fetchBuffer(ed.url, { timeoutMs: 60_000 });
      if (!buf) continue;
      let rows: any[][];
      try {
        const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        if (!ws) continue;
        rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null }) as any[][];
      } catch (e) {
        console.warn(`  [BTI] ${ed.year} parse failed: ${(e as Error).message}`);
        continue;
      }
      const header = (rows[0] ?? []).map((h) => String(h ?? "").trim());
      for (const ind of BTI_INDICATORS) {
        const vCol = header.findIndex((h) => h === ind.label);
        if (vCol < 0) continue;
        const target = acc.get(ind.spec.id)!;
        for (let r = 1; r < rows.length; r++) {
          const row = rows[r];
          if (!Array.isArray(row)) continue;
          const iso = BTI_NAME_TO_ISO3[String(row[0] ?? "").trim()];
          if (!iso) continue;
          const v = Number(row[vCol]);
          if (!Number.isFinite(v)) continue;
          const a = target.get(iso) ?? [];
          a.push({ year: ed.year, value: v });
          target.set(iso, a);
        }
      }
    }
    const out: IndicatorData[] = [];
    for (const ind of BTI_INDICATORS) {
      const target = acc.get(ind.spec.id)!;
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of target) {
        const s = toSeries(pts);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      if (byCountry.size >= 8) {
        out.push({
          // /en/data answers HTTP 500 (confirmed 2026-10-16). Country rows
          // deep-link via the registry to /en/reports/country-report/{ISO3}
          // (200). The LATAM aggregate has no country report, so it cites the
          // edition workbook the mean was read from. That xlsx is 200.
          spec: { ...ind.spec, source_url: btiRecordUrl },
          byCountry,
        });
      }
    }
    return out;
  },
};

// ─── IRENA — Renewable Capacity Statistics (PxWeb JSON API) ──────────────────
//
// Gap-pillar fill (medio-ambiente-clima + infraestructura). PxWeb table id
// rotates each release. The 2026 H2 release retired Country_ELECCAP; capacity
// is Data Type "1" on Country_ELECSTAT. Technology "1" is Total Renewable and
// Grid "0" is All — the old codes ("0" / "0"+"1") now mean Total Non-Renewable
// and All+On-grid, which would double-count or pull the wrong slice.
// Country is clean ISO3; Year is a positional code mapped via metadata.
const adapterIRENA: Adapter = {
  name: "IRENA Renewable Capacity",
  run: async () => {
    const branch = "https://pxweb.irena.org/api/v1/en/IRENASTAT/Power%20Capacity%20and%20Generation";
    const listing: any = await fetchJson(branch, { timeoutMs: 30_000 });
    if (!Array.isArray(listing)) return [];
    const table = listing.find(
      (t: any) => typeof t?.id === "string" && t.id.startsWith("Country_ELECSTAT"));
    if (!table) return [];
    const tableUrl = `${branch}/${encodeURIComponent(table.id)}`;
    const meta: any = await fetchJson(tableUrl, { timeoutMs: 30_000 });
    const yearVar = meta?.variables?.find((v: any) => v.code === "Year");
    const yearMap = new Map<string, number>();
    if (Array.isArray(yearVar?.values) && Array.isArray(yearVar?.valueTexts)) {
      yearVar.values.forEach((code: string, i: number) => {
        const lit = parseInt(yearVar.valueTexts[i], 10);
        if (Number.isFinite(lit)) yearMap.set(String(code), lit);
      });
    }
    const body = {
      query: [
        { code: "Country/area", selection: { filter: "item", values: [...(ISO3_COUNTRIES as readonly string[])] } },
        { code: "Technology", selection: { filter: "item", values: ["1"] } },
        { code: "Data Type", selection: { filter: "item", values: ["1"] } },
        { code: "Grid connection", selection: { filter: "item", values: ["0"] } },
        { code: "Year", selection: { filter: "all", values: ["*"] } },
      ],
      response: { format: "json" },
    };
    let res: any;
    try {
      const r = await fetch(tableUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": BROWSER_UA },
        body: JSON.stringify(body),
      });
      if (!r.ok) return [];
      res = await r.json();
    } catch (e) {
      console.warn(`  [IRENA] query failed: ${(e as Error).message}`);
      return [];
    }
    const cols = res?.columns, data = res?.data;
    if (!Array.isArray(cols) || !Array.isArray(data)) return [];
    const dimCodes = cols.filter((c: any) => c.type !== "c").map((c: any) => c.code);
    const ci = dimCodes.indexOf("Country/area"), yi = dimCodes.indexOf("Year");
    if (ci < 0 || yi < 0) return [];
    const agg = new Map<string, Map<number, number>>(); // iso → year → summed MW
    for (const row of data) {
      const key = row?.key, vals = row?.values;
      if (!Array.isArray(key) || !Array.isArray(vals)) continue;
      const iso = String(key[ci] ?? "").toUpperCase();
      if (!isOurs(iso)) continue;
      const yr = yearMap.get(String(key[yi]));
      if (!yr) continue;
      const raw = vals[0];
      if (raw == null || raw === ".." || raw === "-" || raw === "") continue;
      const v = Number(raw);
      if (!Number.isFinite(v)) continue;
      const ym = agg.get(iso) ?? new Map<number, number>();
      ym.set(yr, (ym.get(yr) ?? 0) + v);
      agg.set(iso, ym);
    }
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, ym] of agg) {
      const s = toSeries([...ym.entries()].map(([year, value]) => ({ year, value })));
      if (s.length >= 2) byCountry.set(iso, s);
    }
    if (byCountry.size < 8) return [];
    return [{
      spec: {
        id: "irena_re_capacity_mw",
        label_es: "Capacidad instalada de energía renovable",
        label_en: "Installed renewable energy capacity", unit: "MW", good_direction: "up",
        pillars: ["medio-ambiente-clima", "infraestructura"],
        source_key: "IRENA", source_name: "IRENA · Renewable Capacity Statistics",
        citation_prefix: "irena-re-capacity",
        source_url: () => "https://www.irena.org/Data/Downloads/IRENASTAT",
      },
      byCountry,
    }];
  },
};

// ─── V-Dem — Varieties of Democracy (Country-Year Core, streaming zip) ───────
//
// Gap-pillar fill (gobernanza-democratica + justicia-estado-derecho). The CY-Core
// release is a 16MB zip whose inner CSV is ~212MB (one country-year per row,
// ~1900 columns). We read the zip central directory and inflate only the .csv
// entry (raw DEFLATE) via node:zlib — no extra dependency — then extract just
// the columns we need per line (quote-aware, by header NAME so v17 reordering
// won't break it). ISO3 in country_text_id. 24/25 (V-Dem does not cover Belize).
// Quote-aware extraction of only the wanted field indices from one CSV line.
function extractCsvFields(line: string, wanted: Set<number>, maxIdx: number): Record<number, string> {
  const out: Record<number, string> = {};
  let field = "", inQ = false, idx = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') { if (line[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") {
      if (wanted.has(idx)) out[idx] = field;
      field = ""; idx++;
      if (idx > maxIdx) return out;
    } else field += c;
  }
  if (wanted.has(idx)) out[idx] = field;
  return out;
}
const VDEM_INDICATORS: Array<{ col: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  {
    col: "v2x_polyarchy",
    spec: {
      id: "vdem_electoral_democracy",
      label_es: "Democracia electoral (índice de poliarquía, V-Dem)",
      label_en: "Electoral democracy (polyarchy index, V-Dem)", unit: "0–1",
      good_direction: "up", pillars: ["gobernanza-democratica"],
      source_key: "VDEM", source_name: "V-Dem · Varieties of Democracy",
      citation_prefix: "vdem-electoral-democracy",
    },
  },
  {
    col: "v2x_libdem",
    spec: {
      id: "vdem_liberal_democracy",
      label_es: "Democracia liberal (índice, V-Dem)",
      label_en: "Liberal democracy index (V-Dem)", unit: "0–1",
      good_direction: "up", pillars: ["gobernanza-democratica"],
      source_key: "VDEM", source_name: "V-Dem · Varieties of Democracy",
      citation_prefix: "vdem-liberal-democracy",
    },
  },
  {
    col: "v2x_rule",
    spec: {
      id: "vdem_rule_of_law",
      label_es: "Estado de derecho (índice, V-Dem)",
      label_en: "Rule of law index (V-Dem)", unit: "0–1",
      good_direction: "up", pillars: ["justicia-estado-derecho"],
      source_key: "VDEM", source_name: "V-Dem · Varieties of Democracy",
      citation_prefix: "vdem-rule-of-law",
    },
  },
];
const adapterVDEM: Adapter = {
  name: "V-Dem CY-Core",
  run: async () => {
    const raw = await fetchBuffer(
      "https://www.v-dem.net/media/datasets/V-Dem-CY-Core-v16_csv.zip",
      { timeoutMs: 180_000 },
    );
    if (!raw) return [];
    let csv: Buffer | null;
    try {
      csv = unzipFindCsv(Buffer.from(raw));
    } catch (e) {
      console.warn(`  [VDEM] unzip failed: ${(e as Error).message}`);
      return [];
    }
    if (!csv) return [];
    const text = csv.toString("utf8");
    csv = null; // release the 212MB buffer before parsing
    const nl = text.indexOf("\n");
    if (nl < 0) return [];
    const header = extractCsvFields(text.slice(0, nl), new Set(Array.from({ length: 4000 }, (_, i) => i)), 4000);
    const headerArr: string[] = [];
    for (const k of Object.keys(header)) headerArr[Number(k)] = header[Number(k)];
    const idxIso = headerArr.indexOf("country_text_id");
    const idxYear = headerArr.indexOf("year");
    const colIdx = VDEM_INDICATORS.map((ind) => ({ ind, i: headerArr.indexOf(ind.col) }));
    if (idxIso < 0 || idxYear < 0 || colIdx.some((c) => c.i < 0)) return [];
    const wanted = new Set<number>([idxIso, idxYear, ...colIdx.map((c) => c.i)]);
    const maxIdx = Math.max(...wanted);
    const acc = new Map<string, Map<string, Array<{ year: number; value: number | null }>>>();
    for (const ind of VDEM_INDICATORS) acc.set(ind.spec.id, new Map());
    let pos = nl + 1;
    while (pos < text.length) {
      let end = text.indexOf("\n", pos);
      if (end < 0) end = text.length;
      const line = text.slice(pos, end);
      pos = end + 1;
      if (!line) continue;
      const f = extractCsvFields(line, wanted, maxIdx);
      const iso = (f[idxIso] ?? "").trim().toUpperCase();
      if (!isOurs(iso)) continue;
      const year = parseInt(f[idxYear] ?? "", 10);
      if (!Number.isFinite(year)) continue;
      for (const { ind, i } of colIdx) {
        const cell = f[i];
        if (cell == null || cell === "") continue;
        const v = Number(cell);
        if (!Number.isFinite(v)) continue;
        const target = acc.get(ind.spec.id)!;
        const a = target.get(iso) ?? [];
        a.push({ year, value: v });
        target.set(iso, a);
      }
    }
    const out: IndicatorData[] = [];
    for (const ind of VDEM_INDICATORS) {
      const target = acc.get(ind.spec.id)!;
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of target) {
        const s = toSeries(pts);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      if (byCountry.size >= 8) {
        out.push({
          spec: { ...ind.spec, source_url: () => "https://www.v-dem.net/data/the-v-dem-dataset/" },
          byCountry,
        });
      }
    }
    return out;
  },
};

// ─── World Bank Human Capital+ — single-vintage fill (HLOS + LAYS) ────────────
//
// Main HCI+ panel (≥2 vintages) ships via Data360 WB_HCIP in
// `adapterWBEducationSocial`. The Data360 engine drops one-point series, so
// BLZ (LAYS/HLOS 2010 only) would stay missing. This companion fetches the same
// WB_HCIP CSV and emits only the single-vintage geos with minPoints: 1.
const adapterWBHumanCapital: Adapter = {
  name: "World Bank Human Capital (learning)",
  run: async () => {
    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const picks: Array<{ code: string; id: string; label_es: string; label_en: string; unit: string; prefix: string }> = [
      {
        code: "HD_HCIP_LAYS", id: "hd_hci_lays",
        label_es: "Años de escolaridad ajustados por aprendizaje",
        label_en: "Learning-Adjusted Years of School",
        unit: "años", prefix: "wb-hd-hci-lays",
      },
      {
        code: "HD_HCIP_HLOS", id: "hd_hci_hlos",
        label_es: "Resultados de aprendizaje armonizados (HLOS)",
        label_en: "Harmonized Learning Outcomes",
        unit: "puntaje 300–625", prefix: "wb-hd-hci-hlos",
      },
    ];
    const out: IndicatorData[] = [];
    for (const pick of picks) {
      const url =
        `https://data360api.worldbank.org/data360/data?DATABASE_ID=WB_HCIP` +
        `&INDICATOR=${pick.code}&format=csv`;
      const csv = await fetchText(url, { timeoutMs: 90_000 });
      if (!csv) continue;
      const rows = parseCsv(csv);
      const raw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of rows) {
        const iso = String(r.REF_AREA ?? "");
        if (!ours.has(iso)) continue;
        if (String(r.SEX ?? "_T") !== "_T") continue;
        const year = parseInt(String(r.TIME_PERIOD ?? ""), 10);
        const value = r.OBS_VALUE === "" || r.OBS_VALUE == null ? null : Number(r.OBS_VALUE);
        if (!Number.isFinite(year)) continue;
        const arr = raw.get(iso) ?? [];
        arr.push({ year, value: value != null && Number.isFinite(value) ? value : null });
        raw.set(iso, arr);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of raw) {
        const s = toSeries(pts);
        // Only the single-vintage geos — multi-vintage countries come from Data360.
        if (s.length === 1) byCountry.set(iso, s);
      }
      if (!byCountry.size) continue;
      out.push({
        spec: {
          id: pick.id,
          label_es: pick.label_es,
          label_en: pick.label_en,
          unit: pick.unit,
          good_direction: "up",
          pillars: ["educacion"],
          source_key: "WB",
          source_name: "Banco Mundial · Human Capital Index+ (Data360 WB_HCIP)",
          citation_prefix: pick.prefix,
          minPoints: 1,
          source_url: (iso3: string) =>
            `https://data360api.worldbank.org/data360/data?DATABASE_ID=WB_HCIP` +
            `&INDICATOR=${pick.code}&REF_AREA=${iso3}&format=csv`,
        },
        byCountry,
      });
    }
    return out;
  },
};

// ─── UNESCO UIS school life expectancy (SLE.1T8) ─────────────────────────────
//
// Replaces the Data360 WB_EDSTATS_SE_SCH_LIFE mirror, which lagged UIS by 1–3
// years for most LAC geos (and had no NIC cell). Same indicator id so cells
// update in place; citation prefix moves to uis-sle (UIS via inferSourceKey).
const adapterUisSchoolLifeExpectancy: Adapter = {
  name: "UNESCO UIS school life expectancy (SLE.1T8)",
  run: async () => {
    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const geo = (ISO3_COUNTRIES as readonly string[]).join("+");
    const code = "SLE.1T8";
    const url =
      `https://api.uis.unesco.org/api/public/data/indicators?indicator=${code}` +
      `&geography=${geo}&start=2000&end=${THIS_YEAR}&format=json`;
    const json = await fetchJson<{ records?: Array<{ geoUnit?: string; year?: number; value?: number }> }>(
      url,
      { timeoutMs: 60_000 },
    );
    const raw = new Map<string, Array<{ year: number; value: number | null }>>();
    for (const r of json?.records ?? []) {
      const iso = String(r.geoUnit ?? "");
      if (!ours.has(iso)) continue;
      const year = Number(r.year);
      const value = r.value == null ? null : Number(r.value);
      if (!Number.isFinite(year)) continue;
      const arr = raw.get(iso) ?? [];
      arr.push({ year, value: value != null && Number.isFinite(value) ? value : null });
      raw.set(iso, arr);
    }
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, arr] of raw) {
      const s = toSeries(arr);
      if (s.length >= 2) byCountry.set(iso, s);
    }
    if (byCountry.size < 8) {
      console.warn(`  [uis-sle] only ${byCountry.size} countries - skipped`);
      return [];
    }
    const recordUrl = (iso3: string) =>
      `https://api.uis.unesco.org/api/public/data/indicators?indicator=${code}` +
      `&geoUnit=${iso3}&start=2000&end=${THIS_YEAR}&format=json`;
    return [
      {
        spec: {
          id: "edstats_school_life_expectancy",
          label_es: "Esperanza de vida escolar",
          label_en: "School life expectancy",
          unit: "años",
          good_direction: "up" as const,
          pillars: ["educacion"],
          source_key: "UIS",
          source_name: "UNESCO · Institute for Statistics",
          citation_prefix: "uis-sle",
          source_url: recordUrl,
        },
        byCountry,
      },
    ];
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// WorldMonitor-inspired situational-awareness layer (2026-07-01)
// Conflict (UCDP) · disasters (GDACS) · food security (FAOSTAT) · energy (EIA).
// Each is a keyless, redistributable, natively country-coded source proven out
// by worldmonitor.app, re-ingested independently into our cited country-year
// model. Endpoints/shapes probe-verified live 2026-07-01.
// ═══════════════════════════════════════════════════════════════════════════

// Quote/newline-aware single-pass extractor of a few columns from a very large
// CSV. Calls `onRow` per record with only the requested column indices; handles
// quoted fields containing commas AND embedded newlines, and never materializes
// all rows (UCDP GED is ~274 MB uncompressed).
function streamCsvColumns(
  text: string, wanted: number[], onRow: (cols: Record<number, string>) => void,
): void {
  const want = new Set(wanted);
  let field = "", inQ = false, idx = 0, rowNum = 0;
  let cols: Record<number, string> = {};
  const endField = () => { if (want.has(idx)) cols[idx] = field; field = ""; idx++; };
  const endRow = () => {
    endField();
    if (rowNum > 0) onRow(cols); // row 0 is the header
    cols = {}; idx = 0; rowNum++;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") endField();
    else if (c === "\n") endRow();
    else if (c === "\r") { /* skip */ }
    else field += c;
  }
  if (field.length || idx > 0) endRow();
}

// ─── UCDP GED — organized-violence deaths & events (bulk zip, keyless, CC-BY) ──
//
// The UCDP web API is token-gated now; the bulk GED zip is keyless + CC BY 4.0.
// GEDEvent_v26_1.csv (~274 MB) is streamed in one quote/newline-aware pass over
// three columns (year, country_id, best), aggregated to country-year without
// materializing rows. `country_id` is the Gleditsch-Ward code (stable across
// name variants) → ISO3. "Battle-related deaths" (state-based) is ~0 across most
// of LATAM — the region's organized violence is criminal/non-state — so the
// headline metric is total organized-violence deaths (Σ best over all violence
// types); events = row count. A country-year with no UCDP event is a real zero,
// so both series are 0-filled 2000..lastYear across all 25 geos.
const UCDP_GED_ZIP = "https://ucdp.uu.se/downloads/ged/ged261-csv.zip";
const UCDP_GW_TO_ISO3: Record<number, string> = {
  100: "COL", 101: "VEN", 140: "BRA", 70: "MEX", 135: "PER", 90: "GTM",
  91: "HND", 41: "HTI", 130: "ECU", 92: "SLV", 160: "ARG", 145: "BOL",
  51: "JAM", 150: "PRY", 94: "CRI", 93: "NIC", 95: "PAN", 110: "GUY",
  52: "TTO", 155: "CHL", 40: "CUB", 42: "DOM", 80: "BLZ", 115: "SUR", 165: "URY",
};
const UCDP_ISO3_TO_GW: Record<string, number> = Object.fromEntries(
  Object.entries(UCDP_GW_TO_ISO3).map(([gw, iso]) => [iso, Number(gw)]),
);
const UCDP_START_YEAR = 2000;
const adapterUCDP: Adapter = {
  name: "UCDP GED",
  run: async () => {
    const raw = await fetchBuffer(UCDP_GED_ZIP, { timeoutMs: 180_000 });
    if (!raw) return [];
    let csv: Buffer | null = null;
    try { csv = unzipFindCsv(Buffer.from(raw)); } catch { return []; }
    if (!csv) return [];
    const text = csv.toString("utf8");
    const nl = text.indexOf("\n");
    if (nl < 0) return [];
    const header = text.slice(0, nl).replace(/\r$/, "").split(",");
    const iYear = header.indexOf("year");
    const iCid = header.indexOf("country_id");
    const iBest = header.indexOf("best");
    if (iYear < 0 || iCid < 0 || iBest < 0) return [];
    const lastYear = THIS_YEAR - 1; // exclude partial current year
    const agg = new Map<string, Map<number, { deaths: number; events: number }>>();
    streamCsvColumns(text, [iYear, iCid, iBest], (c) => {
      const iso = UCDP_GW_TO_ISO3[parseInt(c[iCid], 10)];
      if (!iso) return;
      const year = parseInt(c[iYear], 10);
      if (!Number.isFinite(year) || year < UCDP_START_YEAR || year > lastYear) return;
      const best = Number(c[iBest]);
      const m = agg.get(iso) ?? new Map<number, { deaths: number; events: number }>();
      const e = m.get(year) ?? { deaths: 0, events: 0 };
      e.events += 1;
      if (Number.isFinite(best)) e.deaths += best;
      m.set(year, e); agg.set(iso, m);
    });
    const deaths = new Map<string, SeriesPoint[]>();
    const events = new Map<string, SeriesPoint[]>();
    for (const iso of Object.values(UCDP_GW_TO_ISO3)) {
      const m = agg.get(iso);
      const d: SeriesPoint[] = [], ev: SeriesPoint[] = [];
      for (let y = UCDP_START_YEAR; y <= lastYear; y++) {
        const e = m?.get(y);
        d.push({ year: y, value: e ? e.deaths : 0 });
        ev.push({ year: y, value: e ? e.events : 0 });
      }
      deaths.set(iso, d); events.set(iso, ev);
    }
    const deepLink = (iso3: string) =>
      UCDP_ISO3_TO_GW[iso3] != null
        ? `https://ucdp.uu.se/country/${UCDP_ISO3_TO_GW[iso3]}`
        : "https://ucdp.uu.se/downloads/";
    return [
      {
        spec: {
          id: "ucdp_organized_violence_deaths",
          label_es: "Muertes por violencia organizada (UCDP)",
          label_en: "Organized-violence deaths (UCDP)", unit: "muertes/año",
          good_direction: "down", pillars: ["seguridad"],
          source_key: "UCDP", source_name: "UCDP · Georeferenced Event Dataset",
          citation_prefix: "ucdp-ov-deaths", source_url: deepLink,
        },
        byCountry: deaths,
      },
      {
        spec: {
          id: "ucdp_organized_violence_events",
          label_es: "Eventos de violencia organizada (UCDP)",
          label_en: "Organized-violence events (UCDP)", unit: "eventos/año",
          good_direction: "down", pillars: ["seguridad"],
          source_key: "UCDP", source_name: "UCDP · Georeferenced Event Dataset",
          citation_prefix: "ucdp-ov-events", source_url: deepLink,
        },
        byCountry: events,
      },
    ];
  },
};

// ─── GDACS — significant disaster events per country-year (keyless GeoJSON) ────
//
// GDACS (UN-OCHA + EC-JRC) flags significant natural-hazard events (EQ/TC/FL/
// DR/VO/WF). SEARCH caps at 100 results, so we page one call per year. Events
// carry native ISO3 (top-level + affectedcountries[]); a hurricane track or
// drought hits several geos, so we count each affected country once per event.
// Cross-hazard coverage is complete from ~2010, so the series starts 2010. This
// is a significant-event alert monitor, not a full disaster census — absence of
// a country-year = zero GDACS-flagged significant events (0-filled).
const GDACS_START_YEAR = 2010;
const GDACS_TYPES = "EQ;TC;FL;DR;VO;WF";
const GDACS_ISO3_NAME: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belize", BOL: "Bolivia", BRA: "Brazil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "Dominican Republic",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haiti",
  JAM: "Jamaica", MEX: "Mexico", NIC: "Nicaragua", PAN: "Panama", PER: "Peru",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Suriname", TTO: "Trinidad and Tobago",
  URY: "Uruguay", VEN: "Venezuela",
};
const adapterGDACS: Adapter = {
  name: "GDACS Disasters",
  run: async () => {
    const lastYear = THIS_YEAR - 1;
    const years: number[] = [];
    for (let y = GDACS_START_YEAR; y <= lastYear; y++) years.push(y);
    // iso3 → year → { total, severe }
    const agg = new Map<string, Map<number, { total: number; severe: number }>>();
    for (const iso of Object.keys(GDACS_ISO3_NAME)) agg.set(iso, new Map());
    await mapLimit(years, 3, async (year) => {
      const url =
        "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH" +
        `?fromDate=${year}-01-01&toDate=${year}-12-31&eventlist=${GDACS_TYPES}`;
      const json = await fetchJson<{ features?: any[] }>(url, { timeoutMs: 45_000 });
      const feats = json?.features;
      if (!Array.isArray(feats)) return;
      for (const f of feats) {
        const p = f?.properties ?? {};
        const level = String(p.alertlevel || "");
        const severe = level === "Orange" || level === "Red" || Number(p.alertscore) >= 2;
        const acs: any[] = Array.isArray(p.affectedcountries) ? p.affectedcountries : [];
        const isos = new Set<string>();
        for (const ac of acs) { const i = String(ac?.iso3 || ""); if (agg.has(i)) isos.add(i); }
        if (!isos.size && agg.has(String(p.iso3 || ""))) isos.add(String(p.iso3));
        for (const iso of isos) {
          const m = agg.get(iso)!;
          const e = m.get(year) ?? { total: 0, severe: 0 };
          e.total += 1; if (severe) e.severe += 1;
          m.set(year, e);
        }
      }
    });
    const total = new Map<string, SeriesPoint[]>();
    const severe = new Map<string, SeriesPoint[]>();
    for (const iso of Object.keys(GDACS_ISO3_NAME)) {
      const m = agg.get(iso)!;
      const t: SeriesPoint[] = [], s: SeriesPoint[] = [];
      for (const y of years) {
        const e = m.get(y);
        t.push({ year: y, value: e ? e.total : 0 });
        s.push({ year: y, value: e ? e.severe : 0 });
      }
      total.set(iso, t); severe.set(iso, s);
    }
    const deepLink = (iso3: string) => {
      const name = GDACS_ISO3_NAME[iso3];
      return name
        ? "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH" +
            `?country=${encodeURIComponent(name)}&eventlist=${GDACS_TYPES}`
        : "https://www.gdacs.org/";
    };
    return [
      {
        spec: {
          id: "gdacs_disaster_events",
          label_es: "Eventos de desastre significativos (GDACS)",
          label_en: "Significant disaster events (GDACS)", unit: "eventos/año",
          good_direction: "down", pillars: ["medio-ambiente-clima"],
          source_key: "GDACS", source_name: "GDACS · Global Disaster Alert & Coordination System",
          citation_prefix: "gdacs-disaster-events", source_url: deepLink,
        },
        byCountry: total,
      },
      {
        spec: {
          id: "gdacs_severe_disaster_events",
          label_es: "Desastres de alerta alta (naranja/roja, GDACS)",
          label_en: "High-alert disasters (orange/red, GDACS)", unit: "eventos/año",
          good_direction: "down", pillars: ["medio-ambiente-clima"],
          source_key: "GDACS", source_name: "GDACS · Global Disaster Alert & Coordination System",
          citation_prefix: "gdacs-severe-disasters", source_url: deepLink,
        },
        byCountry: severe,
      },
    ];
  },
};

// ─── FAOSTAT — food security (bulk zips, keyless, CC BY-NC-SA) ─────────────────
//
// FAOSTAT bulk zips are open (the /api/v1 REST layer is 401-gated). Each zip
// bundles the data CSV with lookup CSVs → pick the "(Normalized)" member. Area
// is joined on the M49 code (apostrophe-prefixed, e.g. "'076"). Two indicators:
// prevalence of undernourishment (FS domain, item 210041, published as a 3-year
// moving average → attributed to the window's end-year; the "<2.5" below-floor
// marker becomes 2.5) and the food production index (QI domain, item 2054
// "Food", element 432, 2014-2016=100). CC BY-NC-SA 4.0 — redistributable with
// attribution for this non-commercial initiative.
function faoIso3(m49raw: string): string | undefined {
  const n = (m49raw || "").replace(/[^0-9]/g, "");
  if (!n) return undefined;
  return M49_TO_ISO3[String(parseInt(n, 10))];
}
const FAO_PICK_NORMALIZED = (n: string) =>
  n.toLowerCase().endsWith(".csv") && n.includes("(Normalized)");
const adapterFAOSTAT: Adapter = {
  name: "FAOSTAT Food Security",
  run: async () => {
    const out: IndicatorData[] = [];
    // 1) Prevalence of undernourishment (FS, item 210041, 3-yr average).
    const fsBuf = await fetchBuffer(
      "https://bulks-faostat.fao.org/production/Food_Security_Data_E_All_Data_(Normalized).zip",
      { timeoutMs: 120_000 },
    );
    if (fsBuf) {
      let csv: Buffer | null = null;
      try { csv = unzipFindCsv(Buffer.from(fsBuf), FAO_PICK_NORMALIZED); } catch { csv = null; }
      if (csv) {
        const by = new Map<string, Array<{ year: number; value: number | null }>>();
        for (const r of parseCsv(csv.toString("utf8"))) {
          if ((r["Item Code"] || "").trim() !== "210041") continue;
          const iso = faoIso3(r["Area Code (M49)"] || "");
          if (!iso || !isOurs(iso)) continue;
          const yr = (r["Year"] || "").trim();
          const endYear = parseInt(yr.slice(-4), 10);
          if (!Number.isFinite(endYear)) continue;
          const rawV = (r["Value"] || "").trim();
          if (!rawV) continue;
          const v = rawV.startsWith("<") ? Number(rawV.replace(/[^0-9.]/g, "")) : Number(rawV);
          if (!Number.isFinite(v)) continue;
          const a = by.get(iso) ?? []; a.push({ year: endYear, value: v }); by.set(iso, a);
        }
        const byCountry = new Map<string, SeriesPoint[]>();
        for (const [iso, pts] of by) { const s = toSeries(pts); if (s.length >= 2) byCountry.set(iso, s); }
        if (byCountry.size >= 8) out.push({
          spec: {
            id: "faostat_undernourishment",
            label_es: "Prevalencia de subalimentación (promedio trienal)",
            label_en: "Prevalence of undernourishment (3-yr avg)", unit: "%",
            good_direction: "down", pillars: ["salud", "cohesion-social-inclusion"],
            source_key: "FAO", source_name: "FAO · FAOSTAT (Seguridad Alimentaria)",
            citation_prefix: "faostat-undernourishment",
            source_url: () => "https://www.fao.org/faostat/en/#data/FS",
          },
          byCountry,
        });
      }
    }
    // 2) Food production index (QI, item 2054 "Food", element 432, 2014-2016=100).
    const qiBuf = await fetchBuffer(
      "https://bulks-faostat.fao.org/production/Production_Indices_E_All_Data_(Normalized).zip",
      { timeoutMs: 120_000 },
    );
    if (qiBuf) {
      let csv: Buffer | null = null;
      try { csv = unzipFindCsv(Buffer.from(qiBuf), FAO_PICK_NORMALIZED); } catch { csv = null; }
      if (csv) {
        const by = new Map<string, Array<{ year: number; value: number | null }>>();
        for (const r of parseCsv(csv.toString("utf8"))) {
          if ((r["Item Code"] || "").trim() !== "2054") continue;
          if ((r["Element Code"] || "").trim() !== "432") continue;
          const iso = faoIso3(r["Area Code (M49)"] || "");
          if (!iso || !isOurs(iso)) continue;
          const year = parseInt((r["Year"] || "").trim(), 10);
          const v = Number((r["Value"] || "").trim());
          if (!Number.isFinite(year) || !Number.isFinite(v)) continue;
          const a = by.get(iso) ?? []; a.push({ year, value: v }); by.set(iso, a);
        }
        const byCountry = new Map<string, SeriesPoint[]>();
        for (const [iso, pts] of by) { const s = toSeries(pts); if (s.length >= 2) byCountry.set(iso, s); }
        if (byCountry.size >= 8) out.push({
          spec: {
            id: "faostat_food_production_index",
            label_es: "Índice de producción de alimentos (2014-2016=100)",
            label_en: "Food production index (2014-2016=100)", unit: "índice",
            good_direction: "up", pillars: ["trabajo-economia"],
            source_key: "FAO", source_name: "FAO · FAOSTAT (Índices de Producción)",
            citation_prefix: "faostat-food-production",
            source_url: () => "https://www.fao.org/faostat/en/#data/QI",
          },
          byCountry,
        });
      }
    }
    return out;
  },
};

// ─── EIA — electricity & energy (keyless public-domain bulk NDJSON) ────────────
//
// The v2 API is key-gated, but the bulk manifest bulks INTL.zip (→ INTL.txt,
// one JSON object per line) is keyless US-gov public domain. series_id encodes
// INTL.{productId}-{activityId}-{geography}-{unit}.{freq}; geography IS ISO3.
// We read electricity net generation (2-12, BKWH) and renewable electricity net
// generation (29-12, BKWH), then compute renewable share = renewable/total.
//
// Total generation (eia_electricity_net_generation) is Ember-only: yearly
// "Electricity generation / Total / Total Generation / TWh". EIA's INTL.2-12
// mapping is correct (verified COL/PRY series_id + name), but EIA's 2024 tip
// for COL (115.25 TWh) and PRY (53.24) diverge >25% from Ember / OWID with no
// matching jump in Ember's independent series; Ember also carries 2025 for
// most LATAM geos. Countries without Ember rows are omitted from this
// indicator (logged). Renewable *share* stays pure EIA (same-source ratio).
const EIA_INTL_ZIP = "https://www.eia.gov/opendata/bulk/INTL.zip";
const EMBER_YEARLY_CSV =
  "https://storage.googleapis.com/emb-prod-bkt-publicdata/public-downloads/yearly_full_release_long_format.csv";
const adapterEIA: Adapter = {
  name: "EIA International Energy",
  run: async () => {
    const raw = await fetchBuffer(EIA_INTL_ZIP, { timeoutMs: 180_000 });
    if (!raw) return [];
    let txt: Buffer | null = null;
    try { txt = unzipFindCsv(Buffer.from(raw), (n) => n.toLowerCase().endsWith(".txt")); }
    catch { return []; }
    if (!txt) return [];
    // series_id → iso3 → year → value
    const totalGen = new Map<string, Map<number, number>>();
    const renewGen = new Map<string, Map<number, number>>();
    for (const line of txt.toString("utf8").split("\n")) {
      if (!line) continue;
      // cheap pre-filter before JSON.parse (NDJSON has non-series metadata lines)
      if (!line.includes('"series_id":"INTL.2-12-') && !line.includes('"series_id":"INTL.29-12-')) continue;
      let obj: any;
      try { obj = JSON.parse(line); } catch { continue; }
      const sid: string = obj?.series_id || "";
      const iso: string = obj?.geography || "";
      if (!isOurs(iso) || !Array.isArray(obj?.data)) continue;
      let target: Map<string, Map<number, number>> | null = null;
      if (sid === `INTL.2-12-${iso}-BKWH.A`) target = totalGen;
      else if (sid === `INTL.29-12-${iso}-BKWH.A`) target = renewGen;
      if (!target) continue;
      const m = target.get(iso) ?? new Map<number, number>();
      for (const pt of obj.data) {
        const year = parseInt(String(pt?.[0]), 10);
        const v = Number(pt?.[1]);
        if (Number.isFinite(year) && Number.isFinite(v)) m.set(year, v);
      }
      target.set(iso, m);
    }

    // Ember-only panel for published total generation (same unit: TWh = BKWH).
    const emberGen = new Map<string, Map<number, number>>();
    const emberBuf = await fetchBuffer(EMBER_YEARLY_CSV, { timeoutMs: 180_000 });
    if (emberBuf) {
      for (const r of parseCsv(Buffer.from(emberBuf).toString("utf8"))) {
        if ((r["Area type"] || "").trim() !== "Country or economy") continue;
        if ((r.Category || "").trim() !== "Electricity generation") continue;
        if ((r.Subcategory || "").trim() !== "Total") continue;
        if ((r.Variable || "").trim() !== "Total Generation") continue;
        if ((r.Unit || "").trim() !== "TWh") continue;
        const iso = (r["ISO 3 code"] || "").trim();
        if (!isOurs(iso)) continue;
        const year = parseInt(r.Year, 10);
        const v = Number(r.Value);
        if (!Number.isFinite(year) || !Number.isFinite(v)) continue;
        const m = emberGen.get(iso) ?? new Map<number, number>();
        m.set(year, v);
        emberGen.set(iso, m);
      }
    } else {
      console.warn("  [EIA] Ember yearly CSV unavailable · omitting eia_electricity_net_generation");
    }

    const genBy = new Map<string, SeriesPoint[]>();
    for (const iso of totalGen.keys()) {
      if (!emberGen.has(iso)) {
        console.warn(`  [EIA] ${iso}: no Ember Total Generation rows · omitting from eia_electricity_net_generation`);
      }
    }
    for (const [iso, ember] of emberGen) {
      const eia = totalGen.get(iso);
      if (eia && eia.size) {
        const eiaTipY = Math.max(0, ...eia.keys());
        const emberAtEiaTip = ember.get(eiaTipY);
        const eiaTipV = eia.get(eiaTipY);
        if (
          emberAtEiaTip != null && eiaTipV != null && emberAtEiaTip > 0 &&
          Math.abs(eiaTipV - emberAtEiaTip) / emberAtEiaTip > 0.10
        ) {
          console.warn(
            `  [EIA] ${iso}: EIA ${eiaTipY}=${eiaTipV} diverges from Ember ${emberAtEiaTip} · using Ember only`,
          );
        }
      }
      const s = toSeries([...ember.entries()].map(([year, value]) => ({ year, value })));
      if (s.length >= 2) genBy.set(iso, s);
    }
    const shareBy = new Map<string, SeriesPoint[]>();
    for (const [iso, rm] of renewGen) {
      const tm = totalGen.get(iso); // share stays same-source EIA
      if (!tm) continue;
      const pts: Array<{ year: number; value: number | null }> = [];
      for (const [year, rv] of rm) {
        const tv = tm.get(year);
        if (tv && tv > 0) pts.push({ year, value: (rv / tv) * 100 });
      }
      const s = toSeries(pts);
      if (s.length >= 2) shareBy.set(iso, s);
    }
    const out: IndicatorData[] = [];
    if (genBy.size >= 8) out.push({
      spec: {
        id: "eia_electricity_net_generation",
        label_es: "Generación neta de electricidad", label_en: "Electricity net generation",
        unit: "TWh", good_direction: "neutral", pillars: ["infraestructura"],
        // Ember-only Total Generation (see header comment).
        source_key: "EMBER", source_name: "Ember · Yearly Electricity Data",
        citation_prefix: "ember-total-generation",
        source_url: (iso3) => emberCountryUrl(iso3, "generation"),
      },
      byCountry: genBy,
    });
    if (shareBy.size >= 8) out.push({
      spec: {
        id: "eia_renewable_electricity_share",
        label_es: "Participación renovable en la generación eléctrica",
        label_en: "Renewable share of electricity generation", unit: "%",
        good_direction: "up", pillars: ["innovacion-soberania-tecnologica", "medio-ambiente-clima"],
        source_key: "EIA", source_name: "EIA · U.S. Energy Information Administration",
        citation_prefix: "eia-renewable-share",
        source_url: (iso3) =>
          "https://www.eia.gov/opendata/browser/international" +
          `?frequency=annual&data=value&facets=activityId%3A12%3BproductId%3A29%3BcountryRegionId%3A${iso3}%3BunitId%3ABKWH`,
      },
      byCountry: shareBy,
    });
    return out;
  },
};

// ─── keyed helpers: auth fetch + rate throttle (WorldMonitor keyed layer) ─────
async function fetchJsonHeaders<T = any>(
  url: string, headers: Record<string, string>, timeoutMs = 30_000, retries = 2,
): Promise<T | null> {
  for (let a = 0; a <= retries; a++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { headers: { Accept: "application/json", ...headers }, signal: ctrl.signal });
      clearTimeout(timer);
      if (res.status === 429) { await sleep(2000 * (a + 1)); continue; } // respect rate limit
      if (!res.ok) { if (a === retries) return null; await sleep(500 * (a + 1)); continue; }
      return (await res.json()) as T;
    } catch { clearTimeout(timer); if (a === retries) return null; await sleep(500 * (a + 1)); }
  }
  return null;
}
// Start-gate limiter: spaces request starts ≥ minMs apart (stay under a per-min cap).
function makeThrottle(minMs: number): () => Promise<void> {
  let next = 0;
  return async () => {
    const now = Date.now();
    const wait = Math.max(0, next - now);
    next = Math.max(now, next) + minMs;
    if (wait) await sleep(wait);
  };
}

// ─── OpenAQ v3 — annual mean PM2.5 (keyed; dormant until OPENAQ_API_KEY) ───────
//
// No country aggregate endpoint → composed client-side: reference-grade pm25
// locations per country (monitor=true) → each sensor's precomputed yearly means
// (/v3/sensors/{id}/years) → coverage-filter (≥50%) → mean of sensor annual
// means per country-year. Free tier caps at 60 req/min → throttled to ~54/min.
// CC BY 4.0. Coverage is dense for MEX/BRA/CHL/COL/PER, thinner elsewhere.
const OPENAQ_KEY = process.env.OPENAQ_API_KEY || "";
const OPENAQ_PM25 = 2;
const OPENAQ_START = 2015;
const adapterOpenAQ: Adapter = {
  name: "OpenAQ PM2.5",
  run: async () => {
    if (!OPENAQ_KEY) { console.warn("  [OpenAQ] OPENAQ_API_KEY unset · skipped"); return []; }
    const H = { "X-API-Key": OPENAQ_KEY };
    const throttle = makeThrottle(1100);
    const acc = new Map<string, Map<number, number[]>>(); // iso3 → year → sensor means
    for (const iso3 of ISO3_COUNTRIES as readonly string[]) {
      const a2 = ISO3_TO_ISO2[iso3];
      if (!a2) continue;
      const sensorIds: number[] = [];
      for (let page = 1; page <= 3; page++) {
        await throttle();
        const loc = await fetchJsonHeaders<any>(
          `https://api.openaq.org/v3/locations?iso=${a2}&parameters_id=${OPENAQ_PM25}&monitor=true&limit=1000&page=${page}`, H, 45_000);
        const results = loc?.results;
        if (!Array.isArray(results) || !results.length) break;
        for (const l of results) for (const s of (l.sensors || []))
          if ((s.parameter || {}).id === OPENAQ_PM25 && typeof s.id === "number") sensorIds.push(s.id);
        if (results.length < 1000) break;
      }
      await mapLimit(sensorIds, 6, async (sid) => {
        await throttle();
        const yrs = await fetchJsonHeaders<any>(`https://api.openaq.org/v3/sensors/${sid}/years?limit=100`, H, 45_000);
        const results = yrs?.results;
        if (!Array.isArray(results)) return;
        for (const r of results) {
          if ((r.parameter || {}).id !== OPENAQ_PM25) continue;
          const cov = (r.coverage || {}).percentComplete;
          if (typeof cov === "number" && cov < 50) continue;
          const v = Number(r.value);
          if (!Number.isFinite(v) || v <= 0) continue;
          const y = parseInt(String((r.period || {}).datetimeFrom?.local || "").slice(0, 4), 10);
          if (!Number.isFinite(y) || y < OPENAQ_START || y > THIS_YEAR) continue;
          const m = acc.get(iso3) ?? new Map<number, number[]>();
          const arr = m.get(y) ?? []; arr.push(v); m.set(y, arr); acc.set(iso3, m);
        }
      });
    }
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, m] of acc) {
      const pts: Array<{ year: number; value: number | null }> = [];
      for (const [y, arr] of m) if (arr.length) pts.push({ year: y, value: arr.reduce((s, x) => s + x, 0) / arr.length });
      const s = toSeries(pts);
      if (s.length >= 2) byCountry.set(iso, s);
    }
    // Reference-grade PM2.5 monitors (monitor=true) with ≥2 years exist only in
    // the larger economies (~MEX/BRA/CHL/COL/PER/ARG/ECU). Gate at 6 to admit
    // that major-economy subset rather than dilute with low-cost sensors; the
    // methodology note states the coverage limit honestly.
    if (byCountry.size < 6) { console.warn(`  [OpenAQ] only ${byCountry.size} countries · skipped`); return []; }
    console.warn(`  [OpenAQ] ${byCountry.size} countries with reference-grade PM2.5 series`);
    return [{
      spec: {
        id: "openaq_pm25_annual_mean",
        label_es: "Concentración media anual de PM2.5", label_en: "Annual mean PM2.5 concentration",
        unit: "µg/m³", good_direction: "down", pillars: ["medio-ambiente-clima", "salud"],
        source_key: "OPENAQ", source_name: "OpenAQ · monitores de referencia",
        citation_prefix: "openaq-pm25",
        source_url: (iso3) => `https://explore.openaq.org/?parameter=${OPENAQ_PM25}&countries=${ISO3_TO_ISO2[iso3] || ""}`,
      },
      byCountry,
    }];
  },
};

// ─── Cloudflare Radar IQI — internet bandwidth & latency (keyed; dormant) ──────
//
// Cloudflare's Internet Quality Index per country-year via the summary endpoint
// (median p50), one call per country-year (history starts 2021-12-27 → series
// from 2022). Bandwidth (Mbps, higher better) and latency (ms, lower better) are
// a comparable digital-infrastructure signal. CC BY-NC 4.0 (non-commercial).
// Dormant until CLOUDFLARE_RADAR_TOKEN is set.
const CF_TOKEN = process.env.CLOUDFLARE_RADAR_TOKEN || "";
const CF_START = 2022;
const adapterCloudflareRadar: Adapter = {
  name: "Cloudflare Radar IQI",
  run: async () => {
    if (!CF_TOKEN) { console.warn("  [Cloudflare] CLOUDFLARE_RADAR_TOKEN unset · skipped"); return []; }
    const H = { Authorization: `Bearer ${CF_TOKEN}` };
    const lastYear = THIS_YEAR - 1;
    const metrics = [
      { metric: "bandwidth", id: "cloudflare_internet_bandwidth", prefix: "cloudflare-bandwidth",
        es: "Ancho de banda de internet (mediana, IQI)", en: "Internet bandwidth (median, IQI)", unit: "Mbps", dir: "up" as const },
      { metric: "latency", id: "cloudflare_internet_latency", prefix: "cloudflare-latency",
        es: "Latencia de internet (mediana, IQI)", en: "Internet latency (median, IQI)", unit: "ms", dir: "down" as const },
    ];
    const out: IndicatorData[] = [];
    for (const m of metrics) {
      const byCountry = new Map<string, SeriesPoint[]>();
      await mapLimit([...ISO3_COUNTRIES], 4, async (iso3) => {
        const a2 = ISO3_TO_ISO2[iso3];
        if (!a2) return;
        const pts: Array<{ year: number; value: number | null }> = [];
        for (let y = CF_START; y <= lastYear; y++) {
          const url =
            `https://api.cloudflare.com/client/v4/radar/quality/iqi/summary?metric=${m.metric}` +
            `&location=${a2}&dateStart=${y}-01-01T00:00:00Z&dateEnd=${y}-12-30T00:00:00Z&format=json`;
          const j = await fetchJsonHeaders<any>(url, H, 30_000);
          if (!j?.success) continue;
          const raw = j?.result?.summary_0?.p50;
          const p50 = raw == null ? NaN : Number(raw); // API returns null for years with no IQI data (e.g. 2022) — never coerce to 0
          if (Number.isFinite(p50) && p50 > 0) pts.push({ year: y, value: p50 });
        }
        const s = toSeries(pts);
        if (s.length >= 2) byCountry.set(iso3, s);
      });
      if (byCountry.size >= 8) out.push({
        spec: {
          id: m.id, label_es: m.es, label_en: m.en, unit: m.unit, good_direction: m.dir,
          pillars: ["innovacion-soberania-tecnologica", "infraestructura"],
          source_key: "CLOUDFLARE", source_name: "Cloudflare Radar · Internet Quality Index",
          citation_prefix: m.prefix,
          source_url: (i) => `https://radar.cloudflare.com/${(ISO3_TO_ISO2[i] || "").toLowerCase()}`,
        },
        byCountry,
      });
    }
    return out;
  },
};

// ─── IMF PortWatch — seaborne trade + Panama Canal transits (keyless ArcGIS) ──
//
// Direct source behind WorldMonitor's chokepoint tool. IMF PortWatch publishes
// daily AIS-derived port activity (Daily_Trade_Data_REG, native ISO3) and
// chokepoint transits (Daily_Chokepoints_Data). We aggregate daily→annual
// server-side via ArcGIS outStatistics (one call per country), summing
// import+export (metric tons) and port calls. Panama Canal (chokepoint2) is a
// single-asset PAN metric — its 2023-24 drought collapse is a marquee LATAM
// datapoint — so it bypasses the ≥8-country gate (inherently one country).
// 2019–present; 23/25 geos (BOL & PRY are landlocked → absent). IMF terms.
const PW_BASE = "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services";
const PW_START = 2019;
async function pwYearly(
  service: string, where: string, fields: string[], groupBy: string,
): Promise<Map<number, Record<string, number>>> {
  const outStatistics = JSON.stringify(
    fields.map((f) => ({ statisticType: "sum", onStatisticField: f, outStatisticFieldName: f })),
  );
  const url =
    `${PW_BASE}/${service}/FeatureServer/0/query` +
    `?where=${encodeURIComponent(where)}` +
    `&outStatistics=${encodeURIComponent(outStatistics)}` +
    `&groupByFieldsForStatistics=${encodeURIComponent(groupBy)}` +
    `&f=json`;
  const j = await fetchJson<any>(url, { timeoutMs: 45_000 });
  const out = new Map<number, Record<string, number>>();
  if (!Array.isArray(j?.features)) return out;
  for (const f of j.features) {
    const a = f.attributes || {};
    const yr = Number(a.EXPR_1 ?? a.year); // EXTRACT(YEAR …) aliases to EXPR_1; chokepoints have native `year`
    if (!Number.isFinite(yr)) continue;
    const rec: Record<string, number> = {};
    for (const fld of fields) rec[fld] = Number(a[fld]);
    out.set(yr, rec);
  }
  return out;
}
const adapterPortWatch: Adapter = {
  name: "IMF PortWatch",
  run: async () => {
    const lastYear = THIS_YEAR - 1; // exclude partial current year
    const out: IndicatorData[] = [];
    const tradeBy = new Map<string, SeriesPoint[]>();
    const callsBy = new Map<string, SeriesPoint[]>();
    await mapLimit([...ISO3_COUNTRIES], 5, async (iso3) => {
      const years = await pwYearly("Daily_Trade_Data_REG", `ISO3='${iso3}'`,
        ["import", "export", "portcalls"], "EXTRACT(YEAR FROM date)");
      if (!years.size) return;
      const trade: Array<{ year: number; value: number | null }> = [];
      const calls: Array<{ year: number; value: number | null }> = [];
      for (const [yr, rec] of years) {
        if (yr < PW_START || yr > lastYear) continue;
        const t = (rec.import || 0) + (rec.export || 0);
        if (t > 0) trade.push({ year: yr, value: t });
        if (rec.portcalls > 0) calls.push({ year: yr, value: rec.portcalls });
      }
      const ts = toSeries(trade); if (ts.length >= 2) tradeBy.set(iso3, ts);
      const cs = toSeries(calls); if (cs.length >= 2) callsBy.set(iso3, cs);
    });
    if (tradeBy.size >= 8) out.push({
      spec: {
        id: "portwatch_seaborne_trade",
        label_es: "Comercio marítimo (importación + exportación)",
        label_en: "Seaborne trade (imports + exports)", unit: "toneladas/año",
        good_direction: "neutral", pillars: ["trabajo-economia", "infraestructura"],
        source_key: "PORTWATCH", source_name: "IMF PortWatch",
        citation_prefix: "portwatch-seaborne-trade",
        source_url: () => "https://portwatch.imf.org/pages/port-monitor",
      },
      byCountry: tradeBy,
    });
    if (callsBy.size >= 8) out.push({
      spec: {
        id: "portwatch_port_calls",
        label_es: "Escalas portuarias de buques", label_en: "Vessel port calls",
        unit: "escalas/año", good_direction: "neutral", pillars: ["infraestructura"],
        source_key: "PORTWATCH", source_name: "IMF PortWatch",
        citation_prefix: "portwatch-port-calls",
        source_url: () => "https://portwatch.imf.org/pages/port-monitor",
      },
      byCountry: callsBy,
    });
    // Panama Canal transits (chokepoint2) — single-asset PAN metric, no ≥8 gate.
    const pan = await pwYearly("Daily_Chokepoints_Data", "portid='chokepoint2'", ["n_total"], "year");
    const panPts: Array<{ year: number; value: number | null }> = [];
    for (const [yr, rec] of pan) {
      if (yr < PW_START || yr > lastYear) continue;
      if (rec.n_total > 0) panPts.push({ year: yr, value: rec.n_total });
    }
    const panSeries = toSeries(panPts);
    if (panSeries.length >= 2) out.push({
      spec: {
        id: "portwatch_panama_canal_transits",
        label_es: "Tránsitos por el Canal de Panamá", label_en: "Panama Canal transits",
        unit: "tránsitos/año", good_direction: "neutral",
        pillars: ["infraestructura", "trabajo-economia"],
        source_key: "PORTWATCH", source_name: "IMF PortWatch",
        citation_prefix: "portwatch-panama-transits",
        source_url: () => "https://portwatch.imf.org/pages/chokepoints-monitor",
      },
      byCountry: new Map([["PAN", panSeries]]),
    });
    return out;
  },
};

// ─── World Bank expansion — WM-aligned codes not in the core 39 (keyless) ─────
// Military expenditure (SIPRI), researchers in R&D (UNESCO), trade openness —
// three high-value WorldMonitor-surfaced WDI codes absent from the base bake.
// Reuse the `wb-` citation prefix → deep-links via the existing WB url_template.
const WB_EXPANSION: Array<{ code: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  {
    code: "MS.MIL.XPND.GD.ZS",
    spec: {
      id: "wb_military_expenditure", label_es: "Gasto militar (% del PIB)",
      label_en: "Military expenditure (% GDP)", unit: "% PIB", good_direction: "neutral",
      pillars: ["seguridad"], source_key: "WB", source_name: "World Bank Open Data (SIPRI)",
      citation_prefix: "wb-military-expenditure",
    },
  },
  {
    code: "SP.POP.SCIE.RD.P6",
    spec: {
      id: "wb_researchers_per_million", label_es: "Investigadores en I+D (por millón de hab.)",
      label_en: "Researchers in R&D (per million people)", unit: "por millón", good_direction: "up",
      pillars: ["innovacion-soberania-tecnologica"], source_key: "WB",
      source_name: "World Bank Open Data (UNESCO UIS)", citation_prefix: "wb-researchers-per-million",
    },
  },
  {
    code: "NE.TRD.GNFS.ZS",
    spec: {
      id: "wb_trade_openness", label_es: "Apertura comercial (comercio, % del PIB)",
      label_en: "Trade openness (trade, % GDP)", unit: "% PIB", good_direction: "neutral",
      pillars: ["trabajo-economia"], source_key: "WB", source_name: "World Bank Open Data",
      citation_prefix: "wb-trade-openness",
    },
  },
  {
    // UNCTAD maritime data republished by the World Bank — fresh to 2024 (the
    // DBnomics UNCTAD/CPTA mirror was frozen at 2019). Keeps the original id +
    // citation prefix so existing references resolve; attributed to UNCTAD.
    code: "IS.SHP.GOOD.TU",
    spec: {
      id: "unctad_container_port_teu", label_es: "Tráfico de puertos de contenedores (TEU)",
      label_en: "Container port throughput (TEU)", unit: "TEU/año", good_direction: "up",
      pillars: ["infraestructura", "trabajo-economia"], source_key: "WB",
      source_name: "World Bank Open Data (UNCTAD)", citation_prefix: "unctad-cpta-teu",
    },
  },
];
const adapterWBExpansion: Adapter = {
  name: "World Bank (expansion)",
  run: async () => {
    const isoList = (ISO3_COUNTRIES as readonly string[]).join(";");
    const out: IndicatorData[] = [];
    for (const ind of WB_EXPANSION) {
      let rows: any[] = [];
      try {
        const json = await fetchJson<any[]>(
          `https://api.worldbank.org/v2/country/${isoList}/indicator/${ind.code}?format=json&per_page=20000`,
          { timeoutMs: 60_000 });
        rows = Array.isArray(json) && Array.isArray(json[1]) ? json[1] : [];
      } catch { continue; }
      const raw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of rows) {
        const iso = r?.countryiso3code;
        if (!iso || !isOurs(iso)) continue;
        const v = r?.value; const year = parseInt(r?.date, 10);
        if (v == null || !Number.isFinite(Number(v)) || !Number.isFinite(year)) continue;
        const a = raw.get(iso) ?? []; a.push({ year, value: Number(v) }); raw.set(iso, a);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of raw) { const s = toSeries(pts); if (s.length >= 2) byCountry.set(iso, s); }
      if (byCountry.size >= 8) out.push({
        spec: {
          ...ind.spec,
          source_url: (iso3: string) =>
            // liveWbIndicatorCode: archived WGI codes deep-link to GOV_WGI_*.
            `https://data.worldbank.org/indicator/${liveWbIndicatorCode(ind.code)}?locations=${ISO3_TO_ISO2[iso3] ?? ""}`,
        },
        byCountry,
      });
    }
    return out;
  },
};

// ─── USGS earthquakes — significant seismic events per country-year (keyless) ──
//
// USGS FDSN event API (public domain). Events carry lon/lat + a `place` string
// ("56 km ESE of Molina, Chile"); we attribute each to a country by matching a
// LATAM name in the place text (offshore "off the coast of Chile" still matches;
// mid-ocean-ridge events match nothing and are dropped — honest). Per-year
// queries over the LATAM bounding box, M≥4.5. Yields count of significant quakes
// + max magnitude per country-year for the seismic arc (~15 countries).
const USGS_EQ_START = 2000;
const USGS_EQ_NAMES: Array<[string, string]> = [
  ["dominican republic", "DOM"], ["costa rica", "CRI"], ["el salvador", "SLV"],
  ["trinidad", "TTO"], ["chile", "CHL"], ["peru", "PER"], ["ecuador", "ECU"],
  ["colombia", "COL"], ["mexico", "MEX"], ["guatemala", "GTM"], ["nicaragua", "NIC"],
  ["panama", "PAN"], ["argentina", "ARG"], ["bolivia", "BOL"], ["haiti", "HTI"],
  ["honduras", "HND"], ["venezuela", "VEN"], ["brazil", "BRA"], ["cuba", "CUB"],
  ["jamaica", "JAM"], ["belize", "BLZ"], ["paraguay", "PRY"], ["uruguay", "URY"],
  ["guyana", "GUY"], ["suriname", "SUR"],
];
function usgsCountry(place: string): string | undefined {
  const p = (place || "").toLowerCase();
  const tail = p.split(",").pop()?.trim() ?? "";
  const hit = (hay: string): string | undefined => {
    for (const [nm, iso] of USGS_EQ_NAMES) {
      // "New Mexico" contains "mexico". A US state is not MEX.
      if (nm === "mexico" && /(?:^|[^a-z])new mexico(?:[^a-z]|$)/.test(hay)) continue;
      if (hay.includes(nm)) return iso;
    }
    return undefined;
  };
  return hit(tail) ?? hit(p);
}
const adapterUSGS: Adapter = {
  name: "USGS Earthquakes",
  run: async () => {
    const lastYear = THIS_YEAR - 1;
    const years: number[] = [];
    for (let y = USGS_EQ_START; y <= lastYear; y++) years.push(y);
    const counts = new Map<string, Map<number, number>>();
    const maxMag = new Map<string, Map<number, number>>();
    await mapLimit(years, 4, async (year) => {
      const url =
        "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson" +
        `&starttime=${year}-01-01&endtime=${year}-12-31&minmagnitude=4.5` +
        "&minlatitude=-56&maxlatitude=33&minlongitude=-118&maxlongitude=-34";
      const j = await fetchJson<{ features?: any[] }>(url, { timeoutMs: 60_000 });
      if (!Array.isArray(j?.features)) return;
      for (const f of j.features) {
        const iso = usgsCountry(f?.properties?.place || "");
        if (!iso) continue;
        const mag = Number(f?.properties?.mag);
        const cm = counts.get(iso) ?? new Map(); cm.set(year, (cm.get(year) ?? 0) + 1); counts.set(iso, cm);
        if (Number.isFinite(mag)) {
          const mm = maxMag.get(iso) ?? new Map();
          if (mag > (mm.get(year) ?? 0)) mm.set(year, mag);
          maxMag.set(iso, mm);
        }
      }
    });
    const toBy = (m: Map<string, Map<number, number>>) => {
      const by = new Map<string, SeriesPoint[]>();
      for (const [iso, ym] of m) {
        const s = toSeries([...ym.entries()].map(([year, value]) => ({ year, value })));
        if (s.length >= 2) by.set(iso, s);
      }
      return by;
    };
    const out: IndicatorData[] = [];
    const link = () => "https://earthquake.usgs.gov/earthquakes/search/";
    const cBy = toBy(counts);
    if (cBy.size >= 8) out.push({
      spec: {
        id: "usgs_significant_earthquakes", label_es: "Sismos significativos (M≥4,5)",
        label_en: "Significant earthquakes (M≥4.5)", unit: "sismos/año", good_direction: "neutral",
        pillars: ["medio-ambiente-clima"], source_key: "USGS_EQ",
        source_name: "USGS · Earthquake Hazards Program", citation_prefix: "usgseq-count", source_url: link,
      },
      byCountry: cBy,
    });
    const mBy = toBy(maxMag);
    if (mBy.size >= 8) out.push({
      spec: {
        id: "usgs_max_earthquake_magnitude", label_es: "Magnitud sísmica máxima anual",
        label_en: "Maximum annual earthquake magnitude", unit: "M", good_direction: "neutral",
        pillars: ["medio-ambiente-clima"], source_key: "USGS_EQ",
        source_name: "USGS · Earthquake Hazards Program", citation_prefix: "usgseq-maxmag", source_url: link,
      },
      byCountry: mBy,
    });
    return out;
  },
};

// ─── APNIC Labs IPv6 capability — digital-sovereignty adoption (keyless) ──────
//
// APNIC measures IPv6 deployment per economy from a global ad-based sampling of
// end-user connections. The machine-readable series is one JSON per economy at
// data1.labs.apnic.net (the stats.labs.apnic.net pages are HTML only). Each daily
// record carries 30-day-smoothed windows; we take the annual mean of the 30-day
// `capable_pc` / `preferred_pc`. IPv6 readiness is a concrete network-sovereignty
// signal (modern-infrastructure depth) absent from our other digital indicators.
const adapterAPNIC: Adapter = {
  name: "APNIC IPv6",
  run: async () => {
    const capable = new Map<string, SeriesPoint[]>();
    const preferred = new Map<string, SeriesPoint[]>();
    await mapLimit([...ISO3_COUNTRIES], 5, async (iso3) => {
      const cc = ISO3_TO_ISO2[iso3];
      if (!cc) return;
      let data: any[] = [];
      try {
        const j = await fetchJson<{ data?: any[] }>(
          `https://data1.labs.apnic.net/v6stats/v6economy/${cc}.json`, { timeoutMs: 60_000 });
        data = Array.isArray(j?.data) ? j.data : [];
      } catch { return; }
      const capYr = new Map<number, number[]>();
      const prefYr = new Map<number, number[]>();
      for (const r of data) {
        const year = parseInt(String(r?.date ?? "").slice(0, 4), 10);
        // The current calendar year is a partial mean of the days observed so
        // far. Publishing it as a full year makes a YTD figure the headline.
        // Drop it; the last complete year is the series end.
        if (!Number.isFinite(year) || year >= THIS_YEAR) continue;
        const w = r?.["30"]; // 30-day-smoothed window
        const cap = Number(w?.capable_pc); const pref = Number(w?.preferred_pc);
        if (Number.isFinite(cap)) { (capYr.get(year) ?? capYr.set(year, []).get(year)!).push(cap); }
        if (Number.isFinite(pref)) { (prefYr.get(year) ?? prefYr.set(year, []).get(year)!).push(pref); }
      }
      const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
      const cs = toSeries([...capYr].map(([year, a]) => ({ year, value: Math.round(mean(a) * 100) / 100 })));
      const ps = toSeries([...prefYr].map(([year, a]) => ({ year, value: Math.round(mean(a) * 100) / 100 })));
      if (cs.length >= 2) capable.set(iso3, cs);
      if (ps.length >= 2) preferred.set(iso3, ps);
    });
    const out: IndicatorData[] = [];
    const link = (iso3: string) => `https://stats.labs.apnic.net/ipv6/${ISO3_TO_ISO2[iso3] ?? ""}`;
    if (capable.size >= 8) out.push({
      spec: {
        id: "apnic_ipv6_capable", label_es: "Capacidad IPv6 (usuarios)",
        label_en: "IPv6 capability (end users)", unit: "%", good_direction: "up",
        pillars: ["innovacion-soberania-tecnologica"], source_key: "APNIC",
        source_name: "APNIC Labs · IPv6 Measurement", citation_prefix: "apnic-ipv6-capable", source_url: link,
      },
      byCountry: capable,
    });
    if (preferred.size >= 8) out.push({
      spec: {
        id: "apnic_ipv6_preferred", label_es: "Preferencia IPv6 (usuarios)",
        label_en: "IPv6 preference (end users)", unit: "%", good_direction: "up",
        pillars: ["innovacion-soberania-tecnologica"], source_key: "APNIC",
        source_name: "APNIC Labs · IPv6 Measurement", citation_prefix: "apnic-ipv6-preferred", source_url: link,
      },
      byCountry: preferred,
    });
    return out;
  },
};

// ─── TeleGeography submarine cables — cumulative connectivity depth (keyless) ──
//
// The open Submarine Cable Map API lists every cable; each cable's detail carries
// its ready-for-service year (`rfs_year`) and landing-point countries. We derive a
// per-country cumulative count of in-service cables by year (a factual aggregation,
// not a reproduction of the copyrighted map/dataset). Submarine-cable count is a
// structural measure of a country's international-connectivity depth and resilience
// — a distinct infrastructure signal from bandwidth or penetration. Landlocked
// BOL/PRY correctly return no cables.
const CABLE_COUNTRY: Record<string, string> = {
  chile: "CHL", brazil: "BRA", argentina: "ARG", colombia: "COL", ecuador: "ECU",
  peru: "PER", mexico: "MEX", panama: "PAN", "costa rica": "CRI", guatemala: "GTM",
  honduras: "HND", nicaragua: "NIC", "el salvador": "SLV", venezuela: "VEN", cuba: "CUB",
  "dominican republic": "DOM", haiti: "HTI", jamaica: "JAM", "trinidad and tobago": "TTO",
  guyana: "GUY", suriname: "SUR", belize: "BLZ", uruguay: "URY",
};
// ISO3 → submarinecablemap.com/country/<slug> (verified: name, spaces→hyphens).
const CABLE_SLUG: Record<string, string> = Object.fromEntries(
  Object.entries(CABLE_COUNTRY).map(([name, iso]) => [iso, name.replace(/ /g, "-")]),
);
const adapterCables: Adapter = {
  name: "Submarine Cables",
  run: async () => {
    const CB = "https://www.submarinecablemap.com/api/v3/cable";
    let ids: string[] = [];
    try {
      const list = await fetchJson<{ features?: any[] }>(`${CB}/cable-geo.json`, { timeoutMs: 60_000 });
      ids = [...new Set((list?.features ?? []).map((f) => f?.properties?.id).filter(Boolean))];
    } catch { return []; }
    const cables: Array<{ year: number; countries: Set<string> }> = [];
    await mapLimit(ids, 8, async (id) => {
      let c: any;
      try { c = await fetchJson<any>(`${CB}/${id}.json`, { timeoutMs: 30_000 }); } catch { return; }
      const year = Number(c?.rfs_year);
      if (!Number.isFinite(year) || year > THIS_YEAR || c?.is_planned) return;
      const set = new Set<string>();
      for (const lp of c?.landing_points ?? []) {
        const iso = CABLE_COUNTRY[String(lp?.country ?? "").trim().toLowerCase()];
        if (iso) set.add(iso);
      }
      if (set.size) cables.push({ year, countries: set });
    });
    const START = 2000;
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const iso of ISO3_COUNTRIES) {
      const yrs = cables.filter((c) => c.countries.has(iso)).map((c) => c.year);
      if (!yrs.length) continue;
      const pts: SeriesPoint[] = [];
      for (let y = START; y <= THIS_YEAR; y++) pts.push({ year: y, value: yrs.filter((v) => v <= y).length });
      const s = toSeries(pts);
      if (s.length >= 2) byCountry.set(iso, s);
    }
    if (byCountry.size < 8) return [];
    return [{
      spec: {
        id: "submarine_cables_connected", label_es: "Cables submarinos en servicio (acumulado)",
        label_en: "Submarine cables in service (cumulative)", unit: "cables", good_direction: "up",
        pillars: ["infraestructura"], source_key: "TELEGEO",
        source_name: "TeleGeography · Submarine Cable Map",
        citation_prefix: "telegeo-cables",
        source_url: (iso3) =>
          CABLE_SLUG[iso3]
            ? `https://www.submarinecablemap.com/country/${CABLE_SLUG[iso3]}`
            : "https://www.submarinecablemap.com/",
      },
      byCountry,
    }];
  },
};

// ─── Shared: English country name → ISO3 for our 25 (with common variants) ────
const LATAM_NAME_TO_ISO: Record<string, string> = {
  argentina: "ARG", belize: "BLZ", bolivia: "BOL", "bolivia, plurinational state of": "BOL",
  brazil: "BRA", chile: "CHL", colombia: "COL", "costa rica": "CRI", cuba: "CUB",
  "dominican republic": "DOM", ecuador: "ECU", "el salvador": "SLV", guatemala: "GTM",
  guyana: "GUY", haiti: "HTI", honduras: "HND", jamaica: "JAM", mexico: "MEX",
  nicaragua: "NIC", panama: "PAN", paraguay: "PRY", peru: "PER", suriname: "SUR",
  "trinidad and tobago": "TTO", uruguay: "URY", venezuela: "VEN",
  "venezuela, bolivarian republic of": "VEN",
};
function nameToIso(name: string): string | undefined {
  const n = (name || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (LATAM_NAME_TO_ISO[n]) return LATAM_NAME_TO_ISO[n];
  for (const [k, v] of Object.entries(LATAM_NAME_TO_ISO)) if (n.startsWith(k)) return v;
  return undefined;
}

// ─── INFORM Risk Index (EC-JRC) via HDX — composite humanitarian risk (keyless) ─
// The drmkc.jrc API is Incapsula JS-gated; HDX republishes the SAME data as a
// plain CSV (CC-BY). Long format: one row per (Iso3, GNAYear, IndicatorId).
const INFORM_TRENDS_CSV =
  "https://data.humdata.org/dataset/f5ec2ee7-8a1b-49b4-864b-70bdb582a022/resource/b1d4a203-ef6e-44f7-9895-17c127aeaaee/download/inform_risk_index_trends.csv";
const INFORM_INDS: Array<{ iid: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  { iid: "INFORM", spec: { id: "inform_risk_index", label_es: "Índice de Riesgo INFORM", label_en: "INFORM Risk Index", unit: "índice 0–10", good_direction: "down", pillars: ["seguridad"], source_key: "INFORM", source_name: "INFORM (CE-JRC) vía HDX", citation_prefix: "inform-risk" } },
  { iid: "HA", spec: { id: "inform_hazard_exposure", label_es: "Exposición a amenazas (INFORM)", label_en: "INFORM Hazard & Exposure", unit: "índice 0–10", good_direction: "down", pillars: ["medio-ambiente-clima"], source_key: "INFORM", source_name: "INFORM (CE-JRC) vía HDX", citation_prefix: "inform-hazard" } },
  { iid: "VU", spec: { id: "inform_vulnerability", label_es: "Vulnerabilidad (INFORM)", label_en: "INFORM Vulnerability", unit: "índice 0–10", good_direction: "down", pillars: ["cohesion-social-inclusion"], source_key: "INFORM", source_name: "INFORM (CE-JRC) vía HDX", citation_prefix: "inform-vulnerability" } },
  { iid: "CC", spec: { id: "inform_lack_of_coping", label_es: "Falta de capacidad de respuesta (INFORM)", label_en: "INFORM Lack of Coping Capacity", unit: "índice 0–10", good_direction: "down", pillars: ["gobernanza-democratica"], source_key: "INFORM", source_name: "INFORM (CE-JRC) vía HDX", citation_prefix: "inform-coping" } },
];
const adapterINFORM: Adapter = {
  name: "INFORM Risk",
  run: async () => {
    const csv = await fetchText(INFORM_TRENDS_CSV, { timeoutMs: 90_000 });
    if (!csv) return [];
    const rows = parseCsv(csv);
    const out: IndicatorData[] = [];
    for (const ind of INFORM_INDS) {
      const raw = new Map<string, Array<{ year: number; value: number }>>();
      for (const r of rows) {
        if ((r.IndicatorId || "").trim() !== ind.iid) continue;
        const iso = (r.Iso3 || "").trim().toUpperCase();
        if (!isOurs(iso)) continue;
        const year = parseInt(r.GNAYear, 10);
        const v = r.IndicatorScore === "" || r.IndicatorScore == null ? null : Number(r.IndicatorScore);
        if (v == null || !Number.isFinite(v) || !Number.isFinite(year)) continue;
        (raw.get(iso) ?? raw.set(iso, []).get(iso)!).push({ year, value: v });
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of raw) { const s = toSeries(pts); if (s.length >= 2) byCountry.set(iso, s); }
      if (byCountry.size >= 8) out.push({
        spec: { ...ind.spec, source_url: () => "https://data.humdata.org/dataset/inform-risk-index" },
        byCountry,
      });
    }
    return out;
  },
};

// ─── OFAC SDN sanctions exposure via Internet Archive (public domain) ──────────
// Snapshot-only live → real multi-year series from Wayback captures of the OFAC
// add.csv (distinct sanctioned entities with an address in each country / year).
const OFAC_SNAPSHOTS: Array<[number, string]> = [
  [2019, "20191030163036"], [2020, "20200911160328"], [2021, "20210318011531"],
  [2022, "20220112074121"], [2023, "20230127195053"], [2024, "20240114121304"],
];
function parseQuotedLine(line: string): string[] {
  const out: string[] = []; let cur = ""; let inq = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inq) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else inq = false; } else cur += ch; }
    else if (ch === ",") { out.push(cur); cur = ""; } else if (ch === '"') inq = true; else cur += ch;
  }
  out.push(cur); return out;
}
const adapterOFAC: Adapter = {
  name: "OFAC SDN",
  run: async () => {
    const counts = new Map<string, Map<number, Set<string>>>();
    await mapLimit(OFAC_SNAPSHOTS, 3, async ([year, ts]) => {
      const url = `http://web.archive.org/web/${ts}id_/https://www.treasury.gov/ofac/downloads/add.csv`;
      let raw: any;
      try { raw = await fetchBuffer(url, { timeoutMs: 120_000 }); } catch { return; }
      let buf = Buffer.from(raw);
      if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) { try { buf = zlib.gunzipSync(buf); } catch { /* keep */ } }
      const text = buf.toString("latin1");
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const cols = parseQuotedLine(line);
        const ent = (cols[0] || "").trim();
        const iso = nameToIso(cols[4] || "");
        if (!ent || !iso) continue;
        const ym = counts.get(iso) ?? counts.set(iso, new Map()).get(iso)!;
        (ym.get(year) ?? ym.set(year, new Set()).get(year)!).add(ent);
      }
    });
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, ym] of counts) {
      const s = toSeries([...ym.entries()].map(([year, set]) => ({ year, value: set.size })));
      if (s.length >= 2) byCountry.set(iso, s);
    }
    if (byCountry.size < 8) return [];
    return [{
      spec: {
        id: "ofac_sdn_entities", label_es: "Entidades sancionadas por OFAC (lista SDN)",
        label_en: "OFAC-sanctioned entities (SDN list)", unit: "entidades", good_direction: "neutral",
        pillars: ["seguridad"], source_key: "OFAC", source_name: "OFAC · Lista SDN (vía Internet Archive)",
        citation_prefix: "ofac-sdn", source_url: () => "https://sanctionssearch.ofac.treas.gov/",
      },
      byCountry,
    }];
  },
};

// ─── Fragile States Index (Fund for Peace) — annual xlsx per year (CC-BY-NC-SA) ─
//
// Two publication channels, because Fund for Peace stopped using one of them.
// The spreadsheet listing at /excel/ tops out at FSI-2023 — the 2024 edition
// ("A World Adrift", published 2025-02) ships only as a PDF report and a
// Tableau Public dashboard, and the obvious /wp-content/uploads/2024/…xlsx URL
// 404s. That left all 130 FSI cells frozen at 2023 while the source ledger
// claimed the 2024 edition was merely "pendiente de ingesta".
// The dashboard exposes the same numbers as CSV, so the adapter reads the
// spreadsheets for the historical series and the dashboard for the editions
// that only exist there. Same publisher, same measures, no third-party mirror.
const FSI_LISTING = "https://fragilestatesindex.org/excel/";
/** Dashboard CSV for an edition, e.g. FSI 2024. One row per country × measure. */
const fsiDashboardCsv = (year: number) =>
  `https://public.tableau.com/views/fsi-${year}-rankings/Rankings.csv?:showVizHome=no`;
/** Editions to probe on the dashboard beyond the newest spreadsheet found. */
const FSI_DASHBOARD_LOOKAHEAD = 3;
const FSI_COLS: Array<{ id: string; header: RegExp; label_es: string; unit: string; pillar: IndicatorSpec["pillars"][number] }> = [
  { id: "fsi_total", header: /^total$/i, label_es: "Índice de Estados Frágiles (total)", unit: "puntos 0–120", pillar: "gobernanza-democratica" },
  { id: "fsi_security_apparatus", header: /security apparatus/i, label_es: "FSI: aparato de seguridad", unit: "puntos 0–10", pillar: "seguridad" },
  { id: "fsi_human_rights", header: /human rights/i, label_es: "FSI: derechos humanos y Estado de derecho", unit: "puntos 0–10", pillar: "justicia-estado-derecho" },
  { id: "fsi_state_legitimacy", header: /state legitimacy/i, label_es: "FSI: legitimidad del Estado", unit: "puntos 0–10", pillar: "gobernanza-democratica" },
  { id: "fsi_economy", header: /^e1|economy(?! decline)/i, label_es: "FSI: economía", unit: "puntos 0–10", pillar: "trabajo-economia" },
];
const adapterFSI: Adapter = {
  name: "Fragile States Index",
  run: async () => {
    const listing = (await fetchText(FSI_LISTING, { timeoutMs: 60_000 }).catch(() => "")) ?? "";
    const urls = [...new Set(
      [...listing.matchAll(/href="([^"]+\.xlsx?)"/gi)].map((m) => m[1])
        .map((u) => (u.startsWith("http") ? u : `https://fragilestatesindex.org${u.startsWith("/") ? "" : "/"}${u}`))
        .filter((u) => /fsi[-_]?\d{4}/i.test(u)),
    )];
    // id → iso → year → value
    const acc: Record<string, Map<string, Array<{ year: number; value: number }>>> = {};
    for (const col of FSI_COLS) acc[col.id] = new Map();
    await mapLimit(urls, 4, async (url) => {
      const ym = url.match(/(\d{4})/); if (!ym) return;
      const year = parseInt(ym[1], 10);
      const file = await downloadTemp(url, "xlsx").catch(() => null); if (!file) return;
      let grid: string[][] = [];
      try { const sn = xlsxSheetNames(file); grid = xlsxSheet(file, sn[0]); } catch { return; }
      if (!grid.length) return;
      const header = grid[0].map((h) => (h || "").toString().trim());
      const countryIdx = header.findIndex((h) => /^country$/i.test(h));
      if (countryIdx < 0) return;
      const colIdx: Record<string, number> = {};
      for (const col of FSI_COLS) colIdx[col.id] = header.findIndex((h) => col.header.test(h));
      for (let r = 1; r < grid.length; r++) {
        const row = grid[r]; if (!row) continue;
        const iso = nameToIso(String(row[countryIdx] ?? "")); if (!iso) continue;
        for (const col of FSI_COLS) {
          const ci = colIdx[col.id]; if (ci < 0) continue;
          const v = Number(String(row[ci] ?? "").replace(/[^0-9.]/g, ""));
          if (!Number.isFinite(v) || v <= 0) continue;
          (acc[col.id].get(iso) ?? acc[col.id].set(iso, []).get(iso)!).push({ year, value: v });
        }
      }
    });

    // Editions published only on the dashboard. Probe forward from the newest
    // spreadsheet year; a missing edition returns HTML or nothing and is
    // skipped, so a year Fund for Peace has not released yet costs one request
    // and changes nothing. The CSV is long-format: one row per country ×
    // measure, with the measure name where the xlsx has a column header — the
    // same FSI_COLS regexes match both.
    const newestSheetYear = Math.max(
      0,
      ...Object.values(acc).flatMap((m) => [...m.values()].flatMap((pts) => pts.map((p) => p.year))),
    );
    const probeYears: number[] = [];
    for (let y = newestSheetYear + 1; y <= newestSheetYear + FSI_DASHBOARD_LOOKAHEAD; y++) probeYears.push(y);
    for (const year of probeYears) {
      const csv = await fetchText(fsiDashboardCsv(year), { timeoutMs: 60_000 }).catch(() => "");
      if (!csv || !/^\s*Country\s*,/i.test(csv)) continue;
      let added = 0;
      for (const row of parseCsv(csv)) {
        const iso = nameToIso(String(row["Country"] ?? ""));
        if (!iso) continue;
        const measure = String(row["Measure Names"] ?? "").trim();
        const value = Number(String(row["Measure Values"] ?? "").replace(/[^0-9.]/g, ""));
        if (!measure || !Number.isFinite(value) || value <= 0) continue;
        for (const col of FSI_COLS) {
          if (!col.header.test(measure)) continue;
          (acc[col.id].get(iso) ?? acc[col.id].set(iso, []).get(iso)!).push({ year, value });
          added++;
        }
      }
      if (added) console.log(`  [FSI] dashboard edition ${year}: ${added} country-measure values`);
    }

    const out: IndicatorData[] = [];
    for (const col of FSI_COLS) {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of acc[col.id]) { const s = toSeries(pts); if (s.length >= 2) byCountry.set(iso, s); }
      if (byCountry.size >= 8) out.push({
        spec: {
          id: col.id, label_es: col.label_es, label_en: col.id.replace(/_/g, " "),
          unit: col.unit, good_direction: "down", pillars: [col.pillar],
          source_key: "FSI", source_name: "Fund for Peace · Fragile States Index",
          citation_prefix: col.id.replace(/_/g, "-"),
          source_url: () => "https://fragilestatesindex.org/data/",
        },
        byCountry,
      });
    }
    return out;
  },
};

/**
 * INEI monetary poverty. The thematic cube cd1_74.xlsx is still titled
 * 2014-2024. The gob.pe informe «Perú: Evolución de la pobreza monetaria
 * 2016-2025» (2026-05-05) covers 2016-2025. Cuadro III.1, fila Nacional,
 * anexo `03_FGT de Pobreza 2016-2025_informe.xlsx`: at two decimals the
 * informe does not revise 2016-2024 versus the cube Total row (20.74, 21.7,
 * 20.49, 20.19, 30.13, 25.87, 27.52, 29.05, 27.58). 2024 annex 27.5796 and
 * the cube's 27.579468 both round to 27.58. 2025 annex estimate 25.66658 is
 * the published 25.7. 2014-2015 are not in the informe; they stay the cube
 * Total values (22.73, 21.77) cited at
 * https://www.inei.gob.pe/estadisticas/indice-tematico/poverty/
 * (cd1_74.xlsx). Same id as the live cube adapter. Ingest merges by year
 * (overlay wins on shared years) instead of replacing the series.
 */
const adapterIneiPerPobrezaOverlay: Adapter = {
  name: "INEI PER pobreza monetaria 2025 overlay",
  run: async () => {
    const informeUrl =
      "https://www.gob.pe/institucion/inei/informes-publicaciones/8088591-peru-evolucion-de-la-pobreza-monetaria-2016-2025";
    // Informe years only. 2014-2015 are not in this publication; the INEI cube
    // adapter (cd1_74.xlsx) supplies them and mergeSeriesByYear keeps them.
    const series = toSeries([
      { year: 2016, value: 20.74 },
      { year: 2017, value: 21.7 },
      { year: 2018, value: 20.49 },
      { year: 2019, value: 20.19 },
      { year: 2020, value: 30.13 },
      { year: 2021, value: 25.87 },
      { year: 2022, value: 27.52 },
      { year: 2023, value: 29.05 },
      { year: 2024, value: 27.58 },
      { year: 2025, value: 25.7 },
    ]);
    return [
      {
        spec: {
          id: "inei_per_pobreza",
          label_es: "Pobreza monetaria nacional (ENAHO)",
          label_en: "National monetary poverty (ENAHO)",
          unit: "%",
          good_direction: "down",
          pillars: ["cohesion-social-inclusion", "trabajo-economia"],
          source_key: "INEI",
          source_name: "INEI · Evolución de la pobreza monetaria (ENAHO)",
          citation_prefix: "inei-per-pobreza",
          source_url: () => informeUrl,
          minPoints: 2,
        },
        byCountry: new Map<string, SeriesPoint[]>([["PER", series]]),
      },
    ];
  },
};

/**
 * IPU Parline — Peru Senate reconstituted 2026-04-12 publishes a single
 * dated interval for women share. The main IPU adapter requires ≥2 points
 * per country and therefore drops PE-UC01; this overlay supplies that cell.
 */
const adapterIpuPerSenateWomen: Adapter = {
  name: "IPU Parline PER Senate women overlay",
  run: async () => {
    const url =
      "https://api.data.ipu.org/v1/chambers?filter=country_code:eq:PE&page[size]=20";
    const payload = await fetchJson<{
      data?: Array<{ id?: string; attributes?: Record<string, unknown> }>;
    }>(url, { timeoutMs: 60_000 });
    const row = (payload?.data ?? []).find((r) => String(r.id ?? "").endsWith("-UC01"));
    const attr = row?.attributes?.current_women_percent;
    if (!Array.isArray(attr) || !attr.length) {
      console.warn("  [ipu-per-senate] PE-UC01 current_women_percent missing");
      return [];
    }
    const pts: Array<{ year: number; value: number }> = [];
    for (const raw of attr as Array<{ value?: unknown; date_from?: string; missing_reason?: string }>) {
      if (!raw || raw.missing_reason) continue;
      const year = Number(String(raw.date_from ?? "").slice(0, 4));
      const value = typeof raw.value === "number" ? raw.value : Number(raw.value);
      if (!Number.isFinite(year) || !Number.isFinite(value)) continue;
      pts.push({ year, value: Math.round(value * 100) / 100 });
    }
    const series = toSeries(pts);
    if (!series.length) return [];
    return [
      {
        spec: {
          id: "ipu_women_share_upper",
          label_es: "Mujeres en la cámara alta o senado",
          label_en: "Women in the upper chamber or senate",
          unit: "% de escaños",
          good_direction: "up",
          pillars: ["gobernanza-democratica", "cohesion-social-inclusion"],
          source_key: "IPU_PARLINE",
          source_name: "UIP · Parline",
          citation_prefix: "ipuparl-womenuc",
          source_url: () => "https://data.ipu.org/parliament/PE/PE-UC01/",
          minPoints: 1,
        },
        byCountry: new Map<string, SeriesPoint[]>([["PER", series]]),
      },
    ];
  },
};

// ─── GCF complete-year cut (same rule as gap/dfi-projects.ts) ────────────────
// ApprovalDate is a board-event stamp, but the running UTC year is still an
// unfinished flow. Emitting it as a series point makes delta_pct read a
// partial year as a collapse. Tip = last complete calendar year.

/** Last complete UTC calendar year. The running year is omitted. */
export function gcfMaxApprovalYear(now = new Date()): number {
  return now.getUTCFullYear() - 1;
}

/** Pure: keep a project approval year iff it is finite and ≤ maxYear. */
export function gcfApprovalYearAllowed(year: number, maxYear: number): boolean {
  return Number.isFinite(year) && year <= maxYear;
}

interface GcfFinancingYtd { GCF?: number | string | null }
interface GcfCountryYtd { ISO3?: string; Financing?: GcfFinancingYtd[] }
interface GcfProjectYtd { ApprovalDate?: string; Countries?: GcfCountryYtd[] }

const adapterGreenClimateFundYtd: Adapter = {
  // Include "gcf" so `ingest-multisource --only=gcf` matches (GAP name did not).
  name: "Green Climate Fund (GCF) approvals",
  run: async () => {
    const projects = await fetchJson<GcfProjectYtd[]>("https://api.gcfund.org/v1/projects", {
      timeoutMs: 90_000,
    });
    if (!Array.isArray(projects) || !projects.length) return [];

    const maxYear = gcfMaxApprovalYear();
    const funding = new Map<string, Map<number, number>>();
    const counts = new Map<string, Map<number, number>>();
    for (const p of projects) {
      if (!p.ApprovalDate) continue;
      const year = new Date(p.ApprovalDate).getUTCFullYear();
      if (!gcfApprovalYearAllowed(year, maxYear)) continue;
      for (const c of p.Countries ?? []) {
        const iso3 = String(c.ISO3 ?? "");
        if (!(ISO3_COUNTRIES as readonly string[]).includes(iso3)) continue;
        const gcf = (c.Financing ?? []).reduce((acc, f) => acc + (Number(f.GCF) || 0), 0);
        const n = counts.get(iso3) ?? new Map<number, number>();
        n.set(year, (n.get(year) ?? 0) + 1);
        counts.set(iso3, n);
        if (gcf > 0) {
          const m = funding.get(iso3) ?? new Map<number, number>();
          m.set(year, (m.get(year) ?? 0) + gcf / 1_000_000);
          funding.set(iso3, m);
        }
      }
    }

    const out: IndicatorData[] = [];
    const build = (
      src: Map<string, Map<number, number>>,
      spec: Omit<IndicatorSpec, "source_url">,
    ) => {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, byYear] of src) {
        const series = toSeries([...byYear].map(([year, value]) => ({ year, value })));
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      if (byCountry.size < 8) {
        console.warn(`  [gcf] ${spec.id}: only ${byCountry.size} countries · skipped`);
        return;
      }
      out.push({
        spec: { ...spec, source_url: () => "https://www.greenclimate.fund/countries" },
        byCountry,
      });
    };

    build(funding, {
      id: "gcf_approved_funding_usd_m",
      label_es: "Financiamiento climático aprobado por el Fondo Verde del Clima",
      label_en: "Green Climate Fund approved financing",
      unit: "US$ millones", good_direction: "up",
      pillars: ["medio-ambiente-clima", "trabajo-economia"],
      source_key: "GCF", source_name: "Fondo Verde del Clima (GCF)",
      citation_prefix: "gcf-funding",
    });
    build(counts, {
      id: "gcf_approved_projects",
      label_es: "Proyectos aprobados por el Fondo Verde del Clima",
      label_en: "Green Climate Fund approved projects",
      unit: "proyectos/año", good_direction: "up",
      pillars: ["medio-ambiente-clima"],
      source_key: "GCF", source_name: "Fondo Verde del Clima (GCF)",
      citation_prefix: "gcf-projects",
    });
    return out;
  },
};

const GAP_ADAPTERS_WITHOUT_GCF = GAP_ADAPTERS.filter(
  (a) => a.name !== "Green Climate Fund approvals",
);

/**
 * Honduras 2025 labour and GDP. The EPHPM xlsx stops at 2024; INE's own
 * "Cifras del mercado laboral" (LXXXIII EPHPM, julio 2025) prints national
 * unemployment 2024 = 5.2 and 2025 = 4.9. BCH's IV-trimestre-2025 GDP report
 * prints annual real growth 2025 = 3.8 (serie original). Same ids as the
 * xlsx adapter and the curated NSO file; ingest merges by year.
 */
const adapterHnd2025Overlay: Adapter = {
  name: "INE/BCH Honduras 2025 overlay",
  run: async () => {
    const ineUrl = "https://ine.gob.hn/wp-content/uploads/2025/12/Cifras-de-mercado-laboral-2025.pdf";
    const bchUrl =
      "https://www.bch.hn/estadisticos/EME/Informe%20del%20Producto%20Interno%20Bruto%20Trimestral/Informe%20Producto%20Interno%20Bruto%20IV%20trimestre%202025.pdf";
    const hnd = (pts: Array<{ year: number; value: number }>) =>
      new Map<string, SeriesPoint[]>([["HND", toSeries(pts)]]);
    return [
      {
        spec: {
          id: "ine_hnd_desempleo",
          label_es: "Tasa de desempleo nacional (EPHPM)",
          label_en: "Unemployment rate (EPHPM, national)",
          unit: "%",
          good_direction: "down",
          pillars: ["trabajo-economia"],
          source_key: "INE",
          source_name: "INE · EPHPM (Honduras)",
          citation_prefix: "ine-hnd-desempleo",
          source_url: () => ineUrl,
        },
        byCountry: hnd([
          { year: 2024, value: 5.2 },
          { year: 2025, value: 4.9 },
        ]),
      },
      {
        spec: {
          id: "bch_hnd_pib",
          label_es: "Crecimiento del PIB real",
          label_en: "Real GDP growth",
          unit: "%",
          good_direction: "up",
          pillars: ["trabajo-economia"],
          source_key: "BCH",
          source_name: "BCH · Banco Central de Honduras",
          citation_prefix: "bch-pib",
          source_url: () => bchUrl,
        },
        byCountry: hnd([
          { year: 2024, value: 3.6 },
          { year: 2025, value: 3.8 },
        ]),
      },
    ];
  },
};

export const ALL_ADAPTERS: Adapter[] = [
  adapterHnd2025Overlay,
  adapterIneiPerPobrezaOverlay,
  adapterIpuPerSenateWomen,
  adapterINFORM,
  adapterOFAC,
  adapterGEM,
  adapterFSI,
  adapterWBExpansion,
  adapterUSGS,
  adapterAPNIC,
  adapterCables,
  adapterPortWatch,
  adapterOpenAQ,
  adapterCloudflareRadar,
  adapterUCDP,
  adapterGDACS,
  adapterFAOSTAT,
  adapterEIA,
  adapterWBHumanCapital,
  adapterUisSchoolLifeExpectancy,
  adapterCEPALSTAT,
  adapterILOSTAT,
  adapterIMFWEO,
  adapterUNICEF,
  adapterOECDRevLAC,
  adapterUNCTAD,
  adapterWTO,
  adapterClimateTrace,
  adapterPTS,
  adapterGSOD,
  adapterEmber,
  adapterWID,
  adapterUNODC,
  adapterWJP,
  adapterBTI,
  adapterIRENA,
  adapterVDEM,
  adapterWHO,
  adapterUNESCO,
  adapterOpenAlex,
  adapterGitHub,
  adapterClimateWatch,
  adapterOWID,
  adapterOWIDGrapher,
  adapterUNHCR,
  adapterUNSD,
  adapterIMF,
  adapterPeeringDB,
  adapterTransparencyCPI,
  ...GAP_ADAPTERS_WITHOUT_GCF,
  adapterGreenClimateFundYtd,
  ...GAP_ADAPTERS,
  ...FRONTIER_ADAPTERS,
];
