/**
 * observatory.ts — the "state of the nation" source layer.
 *
 * Futuros' multi-source layer already carries the multilateral backbones (World
 * Bank, CEPALSTAT, ILOSTAT, UIS, WHO, UN-SDG, OWID …) and the NSO/CKAN tier.
 * What it lacked is the *national development observatory* class — the
 * independent/academic "state of the nation" synthesis institutions that each
 * country produces. The archetype is Costa Rica's **Programa Estado de la
 * Nación (PEN)** (CONARE), running since 1994; this module wires it as a
 * first-class, deeply-cited source and registers its regional peers.
 *
 * Two surfaces are wired here, both deep-linkable (the whole point of the
 * citation moat):
 *   1. PEN indicator API  (estadisticas.estadonacion.or.cr/api) — 745 indicators
 *      as time-series JSON; every value resolves to its exact record via the
 *      `pen-<id>` citation prefix + the registry url_template.
 *   2. PEN DSpace repository (repositorio.conare.ac.cr) — every report down to
 *      the chapter, addressed by a persistent Handle, surfaced as cited document
 *      cards on the matching parameter page.
 * Plus a second numeric peer, IBGE's Síntese de Indicadores Sociais (Brazil),
 * via the SIDRA API — proving the layer generalizes beyond Costa Rica.
 *
 * Honesty contract (shared with the rest of scripts/sources): every value
 * carries a real deep-link; a country/indicator with no data is dropped, never
 * faked; a dead endpoint yields [] for that slot, never a throw.
 *
 * Politeness: the PEN compendium is an undocumented, unauthenticated public API
 * behind its own SPA. We treat it gently — a single batched request for every
 * indicator at once (not one per indicator), a browser User-Agent, and bounded
 * retries — both to be good citizens and to avoid its rate-limiter.
 */

import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  type Provider, type DocumentItem, type DocumentQuery,
  fetchJson, fetchText, BROWSER_UA, toSeries, cleanSnippet, normalizeUrl, sha1, ISO3_COUNTRIES, parseCsv,
} from "./lib";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { downloadTemp, unzipMemberToTemp, zipList, xlsxSheet, xlsxSheetNames, discoverHref, findRowByLabel, yearHeaderAbove, pairYears } from "./xlsx";

// Load .env.local (gitignored) once on import, so adapters can read keys such as
// INEGI_TOKEN whether invoked via ingest-observatory, ingest-multisource, or a
// probe. Never throws; a missing file/key → the adapter that needs it self-skips.
(() => {
  try {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
    for (const line of readFileSync(path.join(root, ".env.local"), "utf8").split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch { /* no .env.local — INEGI etc. self-skip */ }
})();

// ─────────────────────────────────────────────────────────────────────────────
// 1. PEN — Programa Estado de la Nación (Costa Rica) · indicator API
// ─────────────────────────────────────────────────────────────────────────────
//
// Array params are JSON-encoded then URL-encoded: indicators=%5B<id>,<id>%5D.
// A row carries {id, year, value (string), region}; we keep the national series
// (region === "Costa Rica"). One request returns every requested indicator.

const PEN_API = "https://estadisticas.estadonacion.or.cr/api";

/** GET JSON from a PEN host with a browser UA + retries (its API is bot-sensitive). */
async function penGetJson<T = any>(url: string): Promise<T | null> {
  const txt = await fetchText(url, { ua: BROWSER_UA, retries: 4, timeoutMs: 30_000 });
  if (!txt) return null;
  try { return JSON.parse(txt) as T; } catch { return null; }
}

/** The canonical, reproducible per-indicator record (mirrors the registry url_template). */
export function penDeepLink(id: number): string {
  return `${PEN_API}/datos_indicadores?indicators=%5B${id}%5D&regions=%5B%5D&years=%5B%5D`;
}

/**
 * Curated slice of PEN indicators that (a) carry genuine Costa-Rican national
 * provenance (INEC, MEP, Poder Judicial, Organismo Judicial …) rather than
 * re-publishing a multilateral the platform already ingests, and (b) span the
 * ten parameters. `up` is the producing body (verified via detalles_indicador);
 * it is shown on the citation so the chain stays honest: PEN compiles, the
 * national body produces. Left blank when not independently verified.
 */
interface PenDef { id: number; es: string; en: string; unit: string; dir: "up" | "down" | "neutral"; pillars: string[]; up?: string }

const PEN_INDICATORS: PenDef[] = [
  // salud
  { id: 10010, es: "Esperanza de vida al nacer", en: "Life expectancy at birth", unit: "años", dir: "up", pillars: ["salud"], up: "INEC" },
  { id: 10009, es: "Tasa de mortalidad infantil", en: "Infant mortality rate", unit: "por 1.000 nacidos vivos", dir: "down", pillars: ["salud"], up: "INEC" },
  { id: 10046, es: "Tasa de mortalidad por suicidio", en: "Suicide mortality rate", unit: "por 100.000 hab.", dir: "down", pillars: ["salud", "cohesion-social-inclusion"], up: "INEC" },
  // educacion
  { id: 200134, es: "Tasa de deserción en educación primaria", en: "Primary-school dropout rate", unit: "%", dir: "down", pillars: ["educacion"], up: "Ministerio de Educación Pública" },
  { id: 200135, es: "Tasa de deserción en educación secundaria", en: "Secondary-school dropout rate", unit: "%", dir: "down", pillars: ["educacion"], up: "Ministerio de Educación Pública" },
  // trabajo-economia
  { id: 10017, es: "Tasa de desempleo abierto", en: "Open unemployment rate", unit: "%", dir: "down", pillars: ["trabajo-economia"], up: "INEC" },
  { id: 10112, es: "Incidencia de la pobreza total", en: "Total poverty incidence", unit: "% de hogares", dir: "down", pillars: ["trabajo-economia", "cohesion-social-inclusion"], up: "INEC" },
  { id: 10136, es: "Relación del ingreso mensual mujeres/hombres", en: "Female-to-male monthly income ratio", unit: "%", dir: "up", pillars: ["trabajo-economia", "cohesion-social-inclusion"], up: "INEC" },
  // seguridad
  { id: 30057, es: "Tasa de homicidios dolosos", en: "Intentional homicide rate", unit: "por 100.000 hab.", dir: "down", pillars: ["seguridad"], up: "Poder Judicial" },
  // justicia-estado-derecho
  { id: 200110, es: "Población penitenciaria", en: "Prison population", unit: "personas", dir: "neutral", pillars: ["justicia-estado-derecho"] },
  { id: 900042, es: "Casos entrados netos por juez de primera y única instancia", en: "Net incoming cases per first-instance judge", unit: "casos", dir: "neutral", pillars: ["justicia-estado-derecho"], up: "Poder Judicial" },
  { id: 30030, es: "Casos entrados por violencia doméstica", en: "Domestic-violence cases filed", unit: "casos", dir: "down", pillars: ["justicia-estado-derecho", "cohesion-social-inclusion"], up: "Poder Judicial" },
  // medio-ambiente-clima
  { id: 200003, es: "Cobertura forestal", en: "Forest cover", unit: "% del territorio", dir: "up", pillars: ["medio-ambiente-clima"] },
  { id: 200004, es: "Áreas terrestres protegidas", en: "Protected terrestrial areas", unit: "%", dir: "up", pillars: ["medio-ambiente-clima"] },
  // infraestructura
  { id: 200066, es: "Longitud de la red vial total", en: "Total road-network length", unit: "km", dir: "neutral", pillars: ["infraestructura"] },
  { id: 200176, es: "Fallecidos en accidentes de tránsito", en: "Road-traffic fatalities", unit: "personas", dir: "down", pillars: ["infraestructura", "seguridad"] },
  { id: 20091, es: "Suscripciones a servicio de Internet", en: "Internet subscriptions", unit: "suscripciones", dir: "up", pillars: ["infraestructura", "innovacion-soberania-tecnologica"] },
  // innovacion-soberania-tecnologica
  { id: 900142, es: "Usuarios de Internet (ODS 9.c.1)", en: "Internet users (SDG 9.c.1)", unit: "%", dir: "up", pillars: ["innovacion-soberania-tecnologica"] },
  // cohesion-social-inclusion
  { id: 10133, es: "Coeficiente de Gini", en: "Gini coefficient", unit: "índice", dir: "down", pillars: ["cohesion-social-inclusion"], up: "INEC · ENAHO" },
  { id: 200150, es: "Brecha entre el décimo y primer decil de ingresos", en: "Income gap between top and bottom decile", unit: "veces", dir: "down", pillars: ["cohesion-social-inclusion"], up: "INEC" },
  { id: 900153, es: "Tasa de femicidios", en: "Femicide rate", unit: "por 100.000 mujeres", dir: "down", pillars: ["cohesion-social-inclusion", "seguridad"], up: "Organismo Judicial" },
  // gobernanza-democratica
  { id: 900159, es: "Participación del gasto público en educación", en: "Public education spending", unit: "% del PIB", dir: "up", pillars: ["gobernanza-democratica", "educacion"] },
  { id: 200160, es: "Participación del gasto público en salud", en: "Public health spending", unit: "% del PIB", dir: "up", pillars: ["gobernanza-democratica", "salud"] },
  { id: 30040, es: "Sindicatos", en: "Trade unions", unit: "número", dir: "neutral", pillars: ["gobernanza-democratica"] },
  { id: 30044, es: "Cámaras empresariales afiliadas a Uccaep", en: "Business chambers affiliated to UCCAEP", unit: "número", dir: "neutral", pillars: ["gobernanza-democratica", "trabajo-economia"] },
  // — deepened slice (2nd pass) —
  { id: 200164, es: "Tasa de mortalidad materna (ODS 3.1.1)", en: "Maternal mortality rate (SDG 3.1.1)", unit: "por 100.000 nacidos vivos", dir: "down", pillars: ["salud"] },
  { id: 10041, es: "Mortalidad por enfermedades del aparato circulatorio", en: "Mortality from circulatory diseases", unit: "por 10.000 hab.", dir: "down", pillars: ["salud"] },
  { id: 10042, es: "Mortalidad por tumores", en: "Mortality from tumours", unit: "por 10.000 hab.", dir: "down", pillars: ["salud"] },
  { id: 200128, es: "Tasa de fertilidad en adolescentes (ODS 3.7.2)", en: "Adolescent fertility rate (SDG 3.7.2)", unit: "por 1.000 mujeres 15–19", dir: "down", pillars: ["salud", "cohesion-social-inclusion"] },
  { id: 200157, es: "Inversión en salud por persona", en: "Health investment per capita", unit: "$", dir: "up", pillars: ["salud"] },
  { id: 10098, es: "Diplomas otorgados por la educación superior", en: "Higher-education diplomas awarded", unit: "diplomas", dir: "up", pillars: ["educacion"] },
  { id: 20006, es: "Crecimiento del PIB real", en: "Real GDP growth", unit: "%", dir: "up", pillars: ["trabajo-economia"] },
  { id: 900127, es: "Inversión Extranjera Directa neta (IED)", en: "Net foreign direct investment", unit: "millones de $", dir: "up", pillars: ["trabajo-economia"] },
  { id: 10037, es: "Gasto en protección social", en: "Social protection spending", unit: "% del PIB", dir: "up", pillars: ["cohesion-social-inclusion", "gobernanza-democratica"] },
  { id: 40049, es: "Electricidad generada por fuentes renovables", en: "Electricity generated from renewables", unit: "%", dir: "up", pillars: ["medio-ambiente-clima", "infraestructura"] },
  { id: 200009, es: "Emisiones totales de CO₂", en: "Total CO₂ emissions", unit: "miles de toneladas", dir: "down", pillars: ["medio-ambiente-clima"] },
];

interface PenDatos {
  result: boolean;
  data?: { indicators?: Array<{ id: number; name: string; unit: string }>; rows?: Array<{ id: number; year: number; value: string; region?: string }> };
}

/** One batched request → national series for every requested indicator id. */
async function penBatchSeries(ids: number[]): Promise<Map<number, { series: SeriesPoint[]; unit?: string }>> {
  const url = `${PEN_API}/datos_indicadores?indicators=%5B${ids.join(",")}%5D&regions=%5B%5D&years=%5B%5D`;
  const j = await penGetJson<PenDatos>(url);
  const out = new Map<number, { series: SeriesPoint[]; unit?: string }>();
  if (!j?.data?.rows) return out;
  const units = new Map<number, string>();
  for (const m of j.data.indicators ?? []) units.set(m.id, m.unit);
  const pointsById = new Map<number, Array<{ year: number; value: number }>>();
  for (const r of j.data.rows) {
    if ((r.region ?? "Costa Rica") !== "Costa Rica") continue; // national series only
    const arr = pointsById.get(r.id) ?? [];
    arr.push({ year: Number(r.year), value: Number(r.value) });
    pointsById.set(r.id, arr);
  }
  for (const [id, pts] of pointsById) {
    out.set(id, { series: toSeries(pts).slice(-18), unit: units.get(id) });
  }
  return out;
}

const adapterPEN: Adapter = {
  name: "PEN · Estado de la Nación (CRI)",
  run: async () => {
    const seriesById = await penBatchSeries(PEN_INDICATORS.map((d) => d.id));
    const out: IndicatorData[] = [];
    for (const def of PEN_INDICATORS) {
      const got = seriesById.get(def.id);
      if (!got || got.series.length < 2) continue; // self-validating: drop empty/stale
      const spec: IndicatorSpec = {
        id: `pen_${def.id}`,
        label_es: def.es,
        label_en: def.en,
        unit: got.unit || def.unit,
        good_direction: def.dir,
        pillars: def.pillars,
        source_key: "PEN",
        source_name: def.up ? `Estado de la Nación · ${def.up}` : "Programa Estado de la Nación (Costa Rica)",
        citation_prefix: `pen-${def.id}`,
        source_url: () => penDeepLink(def.id),
      };
      out.push({ spec, byCountry: new Map<string, SeriesPoint[]>([["CRI", got.series]]) });
    }
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2. IBGE — Síntese de Indicadores Sociais (Brazil) · SIDRA agregados v3
// ─────────────────────────────────────────────────────────────────────────────
//
// The SIS is Brazil's official annual social-indicators synthesis (the closest
// NSO-produced PEN analog). Its series are addressable through SIDRA's clean
// REST API. We wire the flagship inequality measure (national); subnational SIS
// depth is the existing IBGE-ADM1 adapter's job, so there is no overlap.

interface SidraResult {
  variavel?: string; unidade?: string;
  resultados?: Array<{ series?: Array<{ serie?: Record<string, string> }> }>;
}

async function sidraNational(table: number, variable: number): Promise<SeriesPoint[]> {
  const url = `https://servicodados.ibge.gov.br/api/v3/agregados/${table}/periodos/all/variaveis/${variable}?localidades=N1%5Ball%5D`;
  const j = await fetchJson<SidraResult[]>(url);
  const serie = j?.[0]?.resultados?.[0]?.series?.[0]?.serie ?? {};
  const pts = Object.entries(serie).map(([y, v]) => ({ year: Number(y), value: Number(v) }));
  return toSeries(pts).slice(-18);
}

const adapterIbgeSis: Adapter = {
  name: "IBGE Síntese de Indicadores Sociais (BRA)",
  run: async () => {
    const out: IndicatorData[] = [];
    // Table 7435 / var 10681 — Índice de Gini do rendimento domiciliar per capita.
    const gini = await sidraNational(7435, 10681);
    if (gini.length >= 2) {
      out.push({
        spec: {
          id: "ibge_sis_gini",
          label_es: "Coeficiente de Gini del ingreso domiciliar per cápita",
          label_en: "Gini index of per-capita household income",
          unit: "índice",
          good_direction: "down",
          pillars: ["cohesion-social-inclusion"],
          source_key: "IBGE",
          source_name: "IBGE · Síntese de Indicadores Sociais (PNAD Contínua)",
          citation_prefix: "ibge-sis-gini",
          source_url: () => "https://sidra.ibge.gov.br/tabela/7435",
        },
        byCountry: new Map<string, SeriesPoint[]>([["BRA", gini]]),
      });
    }
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2b. CEPALSTAT (UN ECLAC) · regional backbone — all 25 countries, one API
// ─────────────────────────────────────────────────────────────────────────────
//
// CEPALSTAT is ECLAC's harmonized regional database: ES-native, every LAC
// country, with `iso3` on every record. The existing demographic CEPAL adapter
// (scripts/sources/adapters.ts) covers population/fertility/etc.; this adds a
// cross-pillar social/economic/environmental slice NOT already wired. The data
// endpoint returns body.data[] with dynamically-named dim_<id> axes; year is a
// member id decoded from body.dimensions, and multi-member axes (sex, geography,
// report-type, poverty-line) are collapsed to their aggregate member by name.
// Verified live 2026-06-13 (see CEPALSTAT research map).

const CEPAL_API = "https://api-cepalstat.cepal.org/cepalstat/api/v1";

/** CEPALSTAT internal area_id per ISO3 (used to build the per-country deep-link). */
const CEPAL_AREA_ID: Record<string, number> = {
  ARG: 216, BLZ: 220, BOL: 221, BRA: 222, CHL: 224, COL: 225, CRI: 226,
  CUB: 249, DOM: 264, ECU: 229, GTM: 235, GUY: 237, HND: 239, HTI: 238,
  JAM: 246, MEX: 233, NIC: 240, PAN: 241, PER: 244, PRY: 242, SLV: 230,
  SUR: 263, TTO: 256, URY: 258, VEN: 259,
};

interface CepalDef {
  id: number; prefix: string; es: string; en: string; unit: string;
  dir: "up" | "down" | "neutral"; pillars: string[];
  /**
   * Force specific sub-dimension members by dimension id, overriding the
   * heuristic collapse in `cepalAllowedMembers`. Use when an indicator is
   * disaggregated along an axis whose aggregate the heuristic can't name —
   * education level, debt classification/coverage, SDG report-type, trade
   * series, water-use sector. `{ [dimensionId]: memberId }`. Explicit overrides
   * are never relaxed: a no-row override surfaces as a real coverage gap.
   */
  members?: Record<number, number>;
}

const CEPAL_INDICATORS: CepalDef[] = [
  { id: 3328, prefix: "cepal-pobreza", es: "Población en situación de pobreza", en: "Population in poverty", unit: "%", dir: "down", pillars: ["cohesion-social-inclusion", "trabajo-economia"] },
  { id: 3289, prefix: "cepal-gini", es: "Índice de Gini (concentración del ingreso)", en: "Gini index of income concentration", unit: "índice", dir: "down", pillars: ["cohesion-social-inclusion"] },
  { id: 2206, prefix: "cepal-pib-pc", es: "PIB por habitante (precios constantes)", en: "GDP per capita (constant prices)", unit: "USD por habitante", dir: "up", pillars: ["trabajo-economia"] },
  { id: 127, prefix: "cepal-desempleo", es: "Tasa de desocupación", en: "Unemployment rate", unit: "%", dir: "down", pillars: ["trabajo-economia"] },
  { id: 4020, prefix: "cepal-internet-users", es: "Personas que utilizan Internet", en: "Individuals using the Internet", unit: "%", dir: "up", pillars: ["innovacion-soberania-tecnologica", "infraestructura"] },
  { id: 1877, prefix: "cepal-hogares-internet", es: "Hogares con acceso a Internet", en: "Households with Internet access", unit: "%", dir: "up", pillars: ["infraestructura"] },
  { id: 3883, prefix: "cepal-energia-renovable", es: "Energía renovable en el consumo final", en: "Renewable share of final energy consumption", unit: "%", dir: "up", pillars: ["medio-ambiente-clima"] },
  { id: 3750, prefix: "cepal-mortalidad-materna", es: "Razón de mortalidad materna", en: "Maternal mortality ratio", unit: "por 100.000 nacidos vivos", dir: "down", pillars: ["salud"] },
  { id: 3986, prefix: "cepal-homicidios", es: "Tasa de homicidios intencionales", en: "Intentional homicide rate", unit: "por 100.000 hab.", dir: "down", pillars: ["seguridad"] },
  { id: 3835, prefix: "cepal-mujeres-parlamento", es: "Escaños ocupados por mujeres en parlamentos nacionales", en: "Seats held by women in national parliaments", unit: "%", dir: "up", pillars: ["gobernanza-democratica", "cohesion-social-inclusion"] },
  { id: 5649, prefix: "cepal-co2-pc", es: "Emisiones de CO₂ por habitante", en: "CO₂ emissions per capita", unit: "toneladas per cápita", dir: "down", pillars: ["medio-ambiente-clima"] },
  // `members: { 74476: 74478 }` pins dim 74476 "Ubicación" to member 74478
  // "Todas las áreas". Without it the adapter finds no aggregate member, logs
  // "has no aggregate member · skipping it", and last-row-wins silently
  // publishes an urban-only / rural / city figure as the NATIONAL one.
  { id: 3845, prefix: "cepal-agua-potable", es: "Población con agua potable gestionada de forma segura", en: "Population using safely-managed drinking water", unit: "%", dir: "up", pillars: ["salud", "infraestructura"], members: { 74476: 74478 } },
  { id: 3848, prefix: "cepal-saneamiento", es: "Población con saneamiento gestionado de forma segura", en: "Population using safely-managed sanitation", unit: "%", dir: "up", pillars: ["salud", "infraestructura"], members: { 74476: 74478 } },
  { id: 3881, prefix: "cepal-electricidad", es: "Población con acceso a la electricidad", en: "Population with access to electricity", unit: "%", dir: "up", pillars: ["infraestructura"], members: { 74476: 74478 } },

  // ── Ciencia, tecnología e innovación (pilar insignia — antes solo acceso a TIC) ──
  { id: 3915, prefix: "cepal-id-pib", es: "Gasto en investigación y desarrollo (I+D) (ODS 9.5.1)", en: "Research & development expenditure (SDG 9.5.1)", unit: "% del PIB", dir: "up", pillars: ["innovacion-soberania-tecnologica"], members: { 74389: 74391 } },
  { id: 3916, prefix: "cepal-investigadores", es: "Investigadores en I+D, equivalente a tiempo completo (ODS 9.5.2)", en: "Researchers in R&D, full-time equivalent (SDG 9.5.2)", unit: "por millón de hab.", dir: "up", pillars: ["innovacion-soberania-tecnologica"], members: { 74389: 74391 } },
  { id: 99, prefix: "cepal-matricula-terciaria", es: "Tasa bruta de matrícula en educación terciaria", en: "Gross tertiary-education enrolment rate", unit: "%", dir: "up", pillars: ["educacion", "innovacion-soberania-tecnologica"], members: { 1401: 1404 } },

  // ── Salud (profundización) ──
  { id: 2157, prefix: "cepal-desnutricion", es: "Prevalencia de desnutrición en menores de 5 años", en: "Prevalence of undernutrition in children under 5", unit: "%", dir: "down", pillars: ["salud", "cohesion-social-inclusion"] },
  { id: 1379, prefix: "cepal-vih", es: "Prevalencia del VIH (15 a 49 años)", en: "HIV prevalence (ages 15–49)", unit: "%", dir: "down", pillars: ["salud"] },

  // ── Espacio fiscal y posición externa (financiamiento de la soberanía) ──
  { id: 1240, prefix: "cepal-deuda-publica", es: "Deuda pública del gobierno central", en: "Central-government public debt", unit: "% del PIB", dir: "down", pillars: ["gobernanza-democratica", "trabajo-economia"], members: { 10590: 10609, 10690: 10692 } },
  { id: 746, prefix: "cepal-deuda-externa", es: "Deuda externa total", en: "Total external debt", unit: "% del PIB", dir: "down", pillars: ["trabajo-economia"] },
  { id: 883, prefix: "cepal-terminos-intercambio", es: "Relación de precios del intercambio (bienes y servicios)", en: "Terms of trade (goods and services)", unit: "índice 2018=100", dir: "up", pillars: ["trabajo-economia"], members: { 4348: 4360 } },
];

interface CepalDim { id: number; name: string; members: Array<{ id: number; name: string }> }
interface CepalResp { body?: { data?: Array<Record<string, any>>; dimensions?: CepalDim[] } }

/** Pick allowed member ids for a non-year/non-country sub-dimension (collapse to its aggregate). */
function cepalAllowedMembers(dim: CepalDim): Set<number> | null {
  const name = dim.name.toLowerCase();
  const pick = (re: RegExp, not?: RegExp) =>
    dim.members.filter((m) => re.test(m.name) && (!not || !not.test(m.name))).map((m) => m.id);
  let ids: number[] = [];
  if (/sexo/.test(name)) ids = pick(/ambos/i);
  else if (/área|area|zona|geográf|geografic/.test(name)) ids = pick(/nacional|^total$/i);
  else if (/tipo.*informe/.test(name)) ids = pick(/nacional/i);
  else if (/pobreza|línea|linea/.test(name)) ids = pick(/pobreza/i, /extrema|indigencia/i);
  else ids = pick(/^total$|^ambos|nacional/i);
  if (!ids.length && dim.members.length === 1) ids = [dim.members[0].id];
  return ids.length ? new Set(ids) : null;
}

async function cepalSeries(def: CepalDef): Promise<Map<string, SeriesPoint[]>> {
  const areaIds = Object.values(CEPAL_AREA_ID).join(",");
  const url = `${CEPAL_API}/indicator/${def.id}/data?lang=es&format=json&members=${areaIds}`;
  const j = await penGetJson<CepalResp>(url); // browser-UA JSON fetcher (shared with PEN)
  const byCountry = new Map<string, SeriesPoint[]>();
  const data = j?.body?.data;
  const dims = j?.body?.dimensions;
  if (!data?.length || !dims?.length) return byCountry;

  let yearDimId: number | undefined;
  const yearMap = new Map<number, number>();
  const subAllowed: Array<{ key: string; set: Set<number>; explicit: boolean }> = [];
  for (const d of dims) {
    const nm = d.name.toLowerCase();
    if (/^a[ñn]os|^year|período|periodo/.test(nm) && d.members.some((m) => /^\d{4}$/.test(String(m.name).trim()))) {
      yearDimId = d.id;
      for (const m of d.members) { const y = parseInt(m.name, 10); if (y >= 1900 && y <= 2100) yearMap.set(m.id, y); }
      continue;
    }
    if (d.id === 208 || /^pa[íi]s/.test(nm)) continue; // country axis — read iso3 directly
    const forced = def.members?.[d.id];
    if (forced != null) {
      subAllowed.push({ key: `dim_${d.id}`, set: new Set([forced]), explicit: true });
      continue;
    }
    const allowed = cepalAllowedMembers(d);
    if (allowed) subAllowed.push({ key: `dim_${d.id}`, set: allowed, explicit: false });
    else console.warn(`  [cepal] ${def.id}: dim "${d.name}" has no aggregate member · skipping it (may double-count)`);
  }
  if (yearDimId == null) { console.warn(`  [cepal] ${def.id}: no year dimension`); return byCountry; }

  // Drop any *heuristic* aggregate constraint that matches no actual data — e.g. an
  // indicator whose country series is published only under "Global" SDG monitoring,
  // with a "Nacional" member that exists in the tree but carries zero rows. Regional
  // aggregates are already excluded by the iso3 check, so relaxing is safe. Explicit
  // `members` overrides are NEVER relaxed: they encode a deliberate member choice,
  // so a no-row override surfaces as a real coverage gap rather than silently
  // widening to other members (which would mix incomparable series).
  const active = subAllowed.filter((s) => {
    const present = data.some((r) => s.set.has(r[s.key]));
    if (!present) {
      console.warn(
        `  [cepal] ${def.id}: ${s.explicit ? `explicit member for dim ${s.key} has no rows (coverage gap)` : `relaxing dim ${s.key} (no rows at its aggregate member)`}`,
      );
    }
    return present || s.explicit;
  });

  const ptsByIso = new Map<string, Array<{ year: number; value: number }>>();
  for (const rec of data) {
    const iso3 = rec.iso3;
    if (!iso3 || !(iso3 in CEPAL_AREA_ID)) continue;
    const year = yearMap.get(rec[`dim_${yearDimId}`]);
    if (!year) continue;
    let ok = true;
    for (const s of active) { if (!s.set.has(rec[s.key])) { ok = false; break; } }
    if (!ok) continue;
    const value = parseFloat(rec.value);
    if (!Number.isFinite(value)) continue;
    const arr = ptsByIso.get(iso3) ?? [];
    arr.push({ year, value });
    ptsByIso.set(iso3, arr);
  }
  for (const [iso, pts] of ptsByIso) {
    const s = toSeries(pts).slice(-18);
    if (s.length >= 2) byCountry.set(iso, s);
  }
  return byCountry;
}

const adapterCEPAL: Adapter = {
  name: "CEPALSTAT · ECLAC regional (25 países)",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const def of CEPAL_INDICATORS) {
      const byCountry = await cepalSeries(def);
      if (byCountry.size < 8) { console.warn(`  [cepal] ${def.prefix}: only ${byCountry.size} countries · skipped`); continue; }
      out.push({
        spec: {
          id: def.prefix.replace(/-/g, "_"),
          label_es: def.es, label_en: def.en, unit: def.unit,
          good_direction: def.dir, pillars: def.pillars,
          source_key: "ECLAC",
          source_name: "CEPALSTAT · CEPAL/ECLAC",
          citation_prefix: def.prefix,
          source_url: (iso3) => `${CEPAL_API}/indicator/${def.id}/data?lang=es&format=json&members=${CEPAL_AREA_ID[iso3] ?? ""}`,
        },
        byCountry,
      });
    }
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2c. World Bank PIP · poverty at international lines (all countries + Caribbean)
// ─────────────────────────────────────────────────────────────────────────────
//
// The Poverty & Inequality Platform publishes survey-based poverty headcounts at
// international lines, with fill-gaps national series for nearly every country —
// including the Caribbean that CEPALSTAT's survey set misses. Routed to the World
// Bank source identity (wb-pip-* citation prefix → inferSourceKey → WB) so it
// deep-links to the PIP country profile without a registry change.

interface PipRow { country_code: string; reporting_year: number; reporting_level: string; headcount: number | null; poverty_line: number }

/**
 * The World Bank's CURRENT international poverty lines, in 2021 PPP.
 *
 * We previously wired $2.15 and $6.85 and labelled them "PPA 2017" while sending
 * no ppp_version at all. PIP's default has since flipped to 2021 PPP, so the
 * shipped figures were 2021-PPP values under a 2017-PPP label (BRA 1.30, where
 * the honest 2017-PPP value is 1.82). Worse, $2.15 in 2021 PPP is not a World
 * Bank line at all: PIP's own poverty_lines table marks exactly three lines
 * is_visible — 3.00 (is_default), 4.20 and 8.30 — and 2.15/6.85 are the
 * superseded 2017-PPP pair. Relabelling alone would have left us publishing a
 * number that matches no published benchmark, so the lines move too.
 * ppp_version is now pinned explicitly rather than inherited from an API default
 * that has already changed once. Coverage is unaffected: 24/25 countries at both
 * lines, through 2026 (verified 2026-07-30).
 */
const PIP_PPP_VERSION = 2021;
const PIP_LINES = [
  { povline: 3.0, prefix: "wb-pip-pov300", es: "Pobreza extrema (USD 3,00/día, PPA 2021)", en: "Extreme poverty ($3.00/day, 2021 PPP)" },
  { povline: 8.3, prefix: "wb-pip-pov830", es: "Pobreza (USD 8,30/día, PPA 2021)", en: "Poverty ($8.30/day, 2021 PPP)" },
];

async function pipSeries(povline: number): Promise<Map<string, SeriesPoint[]>> {
  const url = `https://api.worldbank.org/pip/v1/pip?country=all&povline=${povline}&ppp_version=${PIP_PPP_VERSION}&fill_gaps=true&format=json`;
  const rows = await penGetJson<PipRow[]>(url); // browser-UA JSON fetcher
  const byCountry = new Map<string, SeriesPoint[]>();
  if (!Array.isArray(rows)) return byCountry;
  const ptsByIso = new Map<string, Array<{ year: number; value: number }>>();
  for (const r of rows) {
    if (r.reporting_level !== "national") continue;
    const iso3 = r.country_code;
    if (!(ISO3_COUNTRIES as readonly string[]).includes(iso3)) continue;
    if (r.headcount == null || !Number.isFinite(r.headcount)) continue;
    const arr = ptsByIso.get(iso3) ?? [];
    arr.push({ year: r.reporting_year, value: r.headcount * 100 });
    ptsByIso.set(iso3, arr);
  }
  for (const [iso, pts] of ptsByIso) {
    const s = toSeries(pts).slice(-18);
    if (s.length >= 2) byCountry.set(iso, s);
  }
  return byCountry;
}

const adapterPIP: Adapter = {
  name: "World Bank PIP · pobreza (líneas internacionales)",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const line of PIP_LINES) {
      const byCountry = await pipSeries(line.povline);
      if (byCountry.size < 8) { console.warn(`  [pip] ${line.prefix}: only ${byCountry.size} countries · skipped`); continue; }
      out.push({
        spec: {
          id: line.prefix.replace(/-/g, "_"),
          label_es: line.es, label_en: line.en, unit: "% de la población",
          good_direction: "down", pillars: ["cohesion-social-inclusion", "trabajo-economia"],
          source_key: "WB",
          source_name: "Banco Mundial · PIP (Poverty and Inequality Platform)",
          citation_prefix: line.prefix,
          source_url: (iso3) => `https://pip.worldbank.org/country-profiles/${iso3}`,
        },
        byCountry,
      });
    }
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2d. INDEC (Argentina) · Series de Tiempo API — a 3rd national source
// ─────────────────────────────────────────────────────────────────────────────
//
// apis.datos.gob.ar exposes Argentina's official statistics as addressable time
// series: `series/?ids=<id>` → { data: [["YYYY-MM-DD", value], …] }. Percentages
// are stored as fractions (×100). Sub-annual series are collapsed to an annual
// average. Routed to the INDEC source identity (indec-* prefix → inferSourceKey)
// and deep-linked to the stable per-series record. License CC-BY 4.0.

interface ArgDef { id: string; prefix: string; es: string; en: string; unit: string; dir: "up" | "down" | "neutral"; pillars: string[]; collapse?: boolean; pct?: boolean }

const INDEC_INDICATORS: ArgDef[] = [
  { id: "6.1_PIBPM_2004_A_38", prefix: "indec-pib-real", es: "PIB real (precios constantes de 2004)", en: "Real GDP (2004 constant prices)", unit: "millones de $ de 2004", dir: "up", pillars: ["trabajo-economia"] },
  { id: "143.1_NO_PR_2004_A_21", prefix: "indec-emae", es: "EMAE · actividad económica (índice 2004=100)", en: "Economic activity index (EMAE, 2004=100)", unit: "índice 2004=100", dir: "up", pillars: ["trabajo-economia"] },
  { id: "45.1_ECTDT_0_A_33", prefix: "indec-desempleo", es: "Tasa de desempleo (EPH)", en: "Unemployment rate (EPH)", unit: "%", dir: "down", pillars: ["trabajo-economia"], pct: true },
  { id: "64.2_POBLACION_NUA_0_0_34_74", prefix: "indec-pobreza", es: "Población bajo la línea de pobreza", en: "Population below the poverty line", unit: "%", dir: "down", pillars: ["cohesion-social-inclusion", "trabajo-economia"], collapse: true, pct: true },
  { id: "65.1_CGI_0_0_21", prefix: "indec-gini", es: "Coeficiente de Gini (ingreso per cápita familiar)", en: "Gini coefficient (per-capita family income)", unit: "índice", dir: "down", pillars: ["cohesion-social-inclusion"], collapse: true },
  { id: "166.1_F_BRUTAIJO_0_0_19", prefix: "indec-inversion", es: "Formación bruta de capital fijo", en: "Gross fixed capital formation", unit: "millones de $", dir: "up", pillars: ["trabajo-economia", "infraestructura"] },
];

async function argSeries(def: ArgDef): Promise<SeriesPoint[]> {
  let url = `https://apis.datos.gob.ar/series/api/series/?ids=${def.id}&format=json&limit=5000`;
  if (def.collapse) url += "&collapse=year&collapse_aggregation=avg";
  const j = await penGetJson<{ data?: Array<[string, number | null]> }>(url);
  const rows = j?.data ?? [];
  const pts: Array<{ year: number; value: number }> = [];
  for (const [date, val] of rows) {
    if (val == null || !Number.isFinite(val)) continue;
    const year = parseInt(String(date).slice(0, 4), 10);
    if (!Number.isFinite(year)) continue;
    pts.push({ year, value: def.pct ? val * 100 : val });
  }
  return toSeries(pts).slice(-18);
}

const adapterINDEC: Adapter = {
  name: "INDEC · Series de Tiempo (ARG)",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const def of INDEC_INDICATORS) {
      const series = await argSeries(def);
      if (series.length < 2) continue;
      out.push({
        spec: {
          id: def.prefix.replace(/-/g, "_"),
          label_es: def.es, label_en: def.en, unit: def.unit,
          good_direction: def.dir, pillars: def.pillars,
          source_key: "INDEC",
          source_name: "INDEC · Series de Tiempo (Argentina)",
          citation_prefix: def.prefix,
          source_url: () => `https://apis.datos.gob.ar/series/api/series/?ids=${def.id}`,
        },
        byCountry: new Map<string, SeriesPoint[]>([["ARG", series]]),
      });
    }
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2e. Uruguay · INE (ine.gub.uy first-party files) + catalogodatos.gub.uy CKAN
// ─────────────────────────────────────────────────────────────────────────────
//
// WHY THIS CHANGED (2026-07-23). Every Uruguayan series here used to come from
// the MIDES Observatorio Social mirror on catalogodatos.gub.uy (CKAN datastore).
// Those datasets are abandoned upstream: unemployment and inflation stop at
// 2017, life expectancy at 2017, Gini at 2013 — while INE has kept publishing
// all four. Refreshing the parameter-cache alone would have re-frozen on the
// next ingest, so the fetch path is replaced with INE's own published files:
//
//   · Tasa de desempleo   → ECH0013.xlsx "Tasa de desempleo, por área geográfica",
//                           sheet "TASA DESEMPLEO", rows "Total <año>", col
//                           "Total Pais". Annual 2006 →. Cross-check: the 2017
//                           row reads 7.886, i.e. the 7.9 the CKAN mirror froze.
//   · Inflación anual     → "IPC gral y variaciones" xlsx, column "Acum.12 meses"
//                           at each December (INE's own definition of the annual
//                           rate). Cross-check: December 2017 = 6.552, exactly
//                           the CKAN mirror's frozen 6.55.
//   · Esperanza de vida   → "A.2.3 Indicadores de mortalidad.xlsx", sheet "e0",
//                           block "Ambos sexos", column "Uruguay". This is INE's
//                           Estimaciones y proyecciones **Revisión 2025** (post
//                           2023 Census), so the level is revised upward against
//                           the older revision the CKAN mirror carried.
//   · Índice de Gini      → INE's annual bulletin "Indicadores de la distribución
//                           del ingreso" (HTML, Cuadro 1, two years per edition,
//                           "Coeficiente de Gini (personas)"). Only the
//                           metodología-2017 editions are read (2024 onward):
//                           the 2023 edition reports 2023 = 0,394 on the old
//                           methodology and the 2024 edition restates the same
//                           year as 0,417, so splicing them would invent a jump
//                           INE never measured.
//   · PIB per cápita      → still the CKAN/MIDES mirror (BCU-produced, ends 2018).
//                           Left in place: the platform already carries current
//                           BCU/WB/IMF GDP series, so this is a historical extra.
//
// Every file URL is DISCOVERED from its INE landing page rather than hardcoded,
// so an INE re-publication (new IPC base year, new projection revision) is
// followed instead of breaking.
//
// VINTAGE FLOORS. Discovery is not enough on its own: a landing page that stops
// being updated still yields a parseable file, and the ingest would keep
// stamping a fresh `retrieved_at` on a frozen series — which is precisely how
// these four sat at 2013/2017 for years. So each series declares the latest
// observation year it MUST reach, and a series below its floor is dropped with
// a loud warning instead of being republished. Each floor is set one edition
// behind what INE has actually published, so an ordinary publication lag does
// not trip it. Raise them when INE releases the next annual edition.

interface UryDef { rid: string; pkg: string; prefix: string; es: string; en: string; unit: string; dir: "up" | "down" | "neutral"; pillars: string[] }

/** Series still sourced from the MIDES/CKAN mirror (see block comment). */
const URY_INDICATORS: UryDef[] = [
  { rid: "dd55b958-76e0-4138-a76c-2417242aa6b7", pkg: "mides-indicador-11125", prefix: "ine-ury-pib-pc", es: "PIB per cápita (pesos corrientes)", en: "GDP per capita (current pesos)", unit: "pesos corrientes", dir: "up", pillars: ["trabajo-economia"] },
];

// catalogodatos.gub.uy and www5.ine.gub.uy both serve an incomplete TLS chain
// that bun's fetch rejects (browsers/curl complete it via the system store).
// Relax verification for these public, read-only gov hosts only.
async function uryFetchJson<T = any>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA }, tls: { rejectUnauthorized: false } } as any);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch { return null; }
}

/** Download an INE (www5) file to a temp path despite its incomplete TLS chain. */
async function uryDownloadTemp(url: string, ext = "xlsx"): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": BROWSER_UA }, redirect: "follow",
      tls: { rejectUnauthorized: false },
    } as any);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 1000) return null;
    const p = path.join(tmpdir(), `futuros-${sha1(url)}.${ext}`);
    writeFileSync(p, buf);
    return p;
  } catch { return null; }
}

/** Read an INE (www5) HTML page despite its incomplete TLS chain. */
async function uryFetchText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": BROWSER_UA }, redirect: "follow",
      tls: { rejectUnauthorized: false },
    } as any);
    if (!res.ok) return null;
    return await res.text();
  } catch { return null; }
}

/** First href on an INE landing page matching `pat` (absolute, percent-encoded). */
async function uryDiscoverFile(landing: string, pat: RegExp): Promise<string | null> {
  const html = await fetchText(landing, { ua: BROWSER_UA, timeoutMs: 60_000 });
  if (!html) return null;
  for (const m of html.matchAll(/href="([^"]+\.xlsx)"/gi)) {
    const href = m[1];
    if (!pat.test(decodeURIComponent(href))) continue;
    // INE embeds raw accents in these hrefs; encode the path so fetch accepts it.
    try { return new URL(href, landing).toString(); } catch { return href; }
  }
  return null;
}

async function uryDatastore(rid: string): Promise<SeriesPoint[]> {
  const url = `https://catalogodatos.gub.uy/api/3/action/datastore_search?resource_id=${rid}&limit=1000`;
  const j = await uryFetchJson<{ result?: { records?: Array<Record<string, any>> } }>(url);
  const recs = j?.result?.records ?? [];
  const pts: Array<{ year: number; value: number }> = [];
  for (const r of recs) {
    const yRaw = r["año"] ?? r["anio"] ?? r["Año"] ?? r["AÑO"];
    const vRaw = r["valor"] ?? r["Valor"] ?? r["VALOR"];
    const year = parseInt(String(yRaw), 10);
    const value = parseFloat(String(vRaw).replace(",", "."));
    if (Number.isFinite(year) && year > 1950 && year < 2100 && Number.isFinite(value)) pts.push({ year, value });
  }
  return toSeries(pts).slice(-25);
}

const num = (s: unknown): number => parseFloat(String(s ?? "").replace(/\s/g, "").replace(",", "."));

/**
 * What a loader returns: the series plus the URL of the exact file/bulletin it
 * was read from, so the citation deep-links to the published record rather than
 * to the INE section that lists it.
 */
interface UryLoad { series: SeriesPoint[]; url: string | null }
const EMPTY_LOAD: UryLoad = { series: [], url: null };

/** INE ECH0013 — annual national unemployment rate ("Total <año>" rows, col B). */
async function uryUnemployment(): Promise<UryLoad> {
  const url = await uryDiscoverFile(
    "https://www.gub.uy/instituto-nacional-estadistica/datos-y-estadisticas/estadisticas/series-historicas-actividad-empleo-desempleo",
    /ECH0013\.xlsx$/i,
  );
  if (!url) return EMPTY_LOAD;
  const file = await uryDownloadTemp(url);
  if (!file) return EMPTY_LOAD;
  const grid = xlsxSheet(file, "TASA DESEMPLEO");
  const pts: Array<{ year: number; value: number }> = [];
  for (const row of grid) {
    const label = String(row?.[0] ?? "").trim();
    const m = label.match(/^Total\s+((?:19|20)\d{2})\b/i);
    if (!m) continue;
    const v = num(row[1]);
    if (Number.isFinite(v) && v > 0 && v < 100) pts.push({ year: parseInt(m[1], 10), value: v });
  }
  return { series: toSeries(pts).slice(-25), url };
}

/** Excel serial day (1900 system, Lotus bug) → {year, month}. */
function excelSerialYm(serial: number): { year: number; month: number } {
  const ms = Date.UTC(1899, 11, 30) + serial * 86_400_000;
  const d = new Date(ms);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

/**
 * INE IPC — annual inflation = the "Acum.12 meses" variation at each December.
 * The file lives under a base-year page ("series-historicas-ipc-base-<base>"),
 * so we walk the IPC hub, take the newest base page, and discover the workbook.
 */
async function uryInflation(): Promise<UryLoad> {
  const hub = await fetchText("https://www.gub.uy/instituto-nacional-estadistica/indice-precios-consumo", { ua: BROWSER_UA, timeoutMs: 60_000 });
  if (!hub) return EMPTY_LOAD;
  const bases = [...hub.matchAll(/href="([^"]*series-historicas-ipc-base-[^"]*)"/gi)]
    .map((m) => new URL(m[1], "https://www.gub.uy/").toString())
    // newest base year first (…-base-octubre-2022100 beats …-base-diciembre-2010100)
    .sort((a, b) => (b.match(/(19|20)\d{2}/g)?.pop() ?? "").localeCompare(a.match(/(19|20)\d{2}/g)?.pop() ?? ""));
  for (const base of bases) {
    const url = await uryDiscoverFile(base, /gral y variaciones/i);
    if (!url) continue;
    const file = await uryDownloadTemp(url);
    if (!file) continue;
    const sheet = xlsxSheetNames(file)[0];
    if (!sheet) continue;
    const grid = xlsxSheet(file, sheet);
    const pts: Array<{ year: number; value: number }> = [];
    for (const row of grid) {
      const serial = Number(row?.[0]);
      if (!Number.isFinite(serial) || serial < 10_000) continue;
      const { year, month } = excelSerialYm(serial);
      if (month !== 12) continue;
      const v = num(row[4]); // column E — "Acum.12 meses"
      if (Number.isFinite(v)) pts.push({ year, value: Number(v.toFixed(2)) });
    }
    if (pts.length >= 2) return { series: toSeries(pts).slice(-25), url };
  }
  return EMPTY_LOAD;
}

/**
 * INE — "Indicadores de la distribución del ingreso", Cuadro 1, row
 * "Coeficiente de Gini (personas)". Each annual bulletin carries the reference
 * year and the one before it, so walking the last few editions rebuilds a short
 * series. Editions are addressed by the stable gub.uy publication slug
 * (…/indicadores-distribucion-del-ingreso-ano-<year>), which resolves to the
 * www5 HTML report; a year INE has not published yet simply 404s and is skipped.
 */
const URY_GINI_METHODOLOGY_FROM = 2024; // first metodología-2017 edition

async function uryGini(): Promise<UryLoad> {
  const pts: Array<{ year: number; value: number }> = [];
  let newest: string | null = null;
  const thisYear = new Date().getFullYear();
  // Oldest edition first: INE restates the prior year in each bulletin, so the
  // newest edition must be the one that wins on an overlapping year.
  for (let edition = URY_GINI_METHODOLOGY_FROM; edition <= thisYear; edition++) {
    const page = await fetchText(
      "https://www.gub.uy/instituto-nacional-estadistica/comunicacion/publicaciones/" +
      `indicadores-distribucion-del-ingreso-ano-${edition}`,
      { ua: BROWSER_UA, timeoutMs: 60_000 },
    );
    if (!page) continue;
    const link = [...page.matchAll(/href="(https?:\/\/www5\.ine\.gub\.uy\/[^"]+\.html)"/gi)]
      .map((m) => m[1])
      .find((u) => /distribuci|desigualdad/i.test(decodeURIComponent(u)));
    if (!link) continue;
    const html = await uryFetchText(link);
    if (!html) continue;
    // The bulletin is one self-contained R Markdown page; take the table whose
    // caption is the inequality summary, then read years off <thead>.
    const table = [...html.matchAll(/<table\b[\s\S]*?<\/table>/gi)]
      .map((m) => m[0])
      .find((t) => /Indicadores de desigualdad/i.test(t) && /Coeficiente de Gini/i.test(t));
    if (!table) continue;
    const head = table.match(/<thead>([\s\S]*?)<\/thead>/i)?.[1] ?? "";
    const years = [...head.matchAll(/<th[^>]*>\s*((?:19|20)\d{2})\s*<\/th>/gi)].map((m) => parseInt(m[1], 10));
    const row = [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/gi)]
      .map((m) => m[1])
      .find((r) => /Coeficiente de Gini/i.test(r));
    if (!years.length || !row) continue;
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1].replace(/<[^>]*>/g, "").trim());
    // cells[0] is the row label; the rest line up with the <thead> years.
    for (let i = 0; i < years.length; i++) {
      const v = num(cells[i + 1]);
      if (Number.isFinite(v) && v > 0 && v < 1) pts.push({ year: years[i], value: v });
    }
    // INE embeds raw accents in these hrefs; normalise so the citation URL is
    // percent-encoded and clickable. Ascending loop → ends on the newest edition.
    try { newest = new URL(link).toString(); } catch { newest = link; }
  }
  return { series: toSeries(pts).slice(-25), url: newest };
}

/** INE Estimaciones y proyecciones (Revisión 2025) — e0, "Ambos sexos", Uruguay. */
async function uryLifeExpectancy(): Promise<UryLoad> {
  const url = await uryDiscoverFile(
    "https://www.gub.uy/instituto-nacional-estadistica/indicadoresmortalidad",
    /Indicadores de mortalidad\.xlsx$/i,
  );
  if (!url) return EMPTY_LOAD;
  const file = await uryDownloadTemp(url);
  if (!file) return EMPTY_LOAD;
  const grid = xlsxSheet(file, "e0");
  const pts: Array<{ year: number; value: number }> = [];
  let inBlock = false;
  for (const row of grid) {
    const label = String(row?.[0] ?? "").trim();
    if (/^(Ambos sexos|Hombres|Mujeres)$/i.test(label)) { inBlock = /^ambos sexos$/i.test(label); continue; }
    if (!inBlock || !/^(?:19|20)\d{2}$/.test(label)) continue;
    const v = num(row[1]); // column B — Uruguay (total país)
    if (Number.isFinite(v) && v > 40 && v < 100) pts.push({ year: parseInt(label, 10), value: v });
  }
  return { series: toSeries(pts).slice(-25), url };
}

const adapterURY: Adapter = {
  name: "INE · Uruguay (series publicadas + MIDES/CKAN)",
  run: async () => {
    const out: IndicatorData[] = [];

    const ineFirstParty: Array<{
      prefix: string; es: string; en: string; unit: string;
      dir: "up" | "down" | "neutral"; pillars: string[]; landing: string;
      /** Latest observation year this series must reach; below it we drop, not publish. */
      minLatestYear: number;
      load: () => Promise<UryLoad>;
    }> = [
      {
        prefix: "ine-ury-desempleo", es: "Tasa de desempleo (total país)",
        en: "Unemployment rate (national)", unit: "%", dir: "down",
        pillars: ["trabajo-economia"],
        landing: "https://www.gub.uy/instituto-nacional-estadistica/datos-y-estadisticas/estadisticas/series-historicas-actividad-empleo-desempleo",
        minLatestYear: 2024, // ECH annual closes in February; 2025 is published
        load: uryUnemployment,
      },
      {
        prefix: "ine-ury-inflacion", es: "Inflación anual (IPC, diciembre/diciembre)",
        en: "Annual inflation (CPI, December on December)", unit: "%", dir: "neutral",
        pillars: ["trabajo-economia"],
        landing: "https://www.gub.uy/instituto-nacional-estadistica/indice-precios-consumo",
        minLatestYear: 2024, // IPC is monthly; December 2025 is published
        load: uryInflation,
      },
      {
        prefix: "ine-ury-gini", es: "Índice de Gini (ingreso per cápita, personas)",
        en: "Gini index (per-capita income, persons)", unit: "índice", dir: "down",
        pillars: ["cohesion-social-inclusion"],
        landing: "https://www.gub.uy/instituto-nacional-estadistica/tematica/desigualdad-distribucion-del-ingreso",
        minLatestYear: 2024, // the 2025 bulletin is published
        load: uryGini,
      },
      {
        prefix: "ine-ury-esperanza-vida", es: "Esperanza de vida al nacer (total país)",
        en: "Life expectancy at birth (national)", unit: "años", dir: "up",
        pillars: ["salud"],
        landing: "https://www.gub.uy/instituto-nacional-estadistica/indicadoresmortalidad",
        // Mortality tables lag the vital-statistics close: Revisión 2025 ends 2023.
        minLatestYear: 2022,
        load: uryLifeExpectancy,
      },
    ];

    for (const def of ineFirstParty) {
      const { series, url } = await def.load();
      if (series.length < 2) {
        console.warn(`  [ine-ury] ${def.prefix}: ${series.length} pt(s) · skipped (INE file unreadable)`);
        continue;
      }
      const latest = series[series.length - 1].year;
      if (latest < def.minLatestYear) {
        console.warn(
          `  [ine-ury] ${def.prefix}: newest observation ${latest} < required ${def.minLatestYear} · ` +
          `dropped. The INE surface has stopped moving; do not republish it under a fresh timestamp.`,
        );
        continue;
      }
      out.push({
        spec: {
          id: def.prefix.replace(/-/g, "_"),
          label_es: def.es, label_en: def.en, unit: def.unit,
          good_direction: def.dir, pillars: def.pillars,
          source_key: "INE",
          source_name: "INE · Instituto Nacional de Estadística (Uruguay)",
          citation_prefix: def.prefix,
          // Deep-link to the exact workbook/bulletin the value was read from;
          // the INE section that lists it is only the fallback.
          source_url: () => url ?? def.landing,
        },
        byCountry: new Map<string, SeriesPoint[]>([["URY", series]]),
      });
    }

    for (const def of URY_INDICATORS) {
      const series = await uryDatastore(def.rid);
      if (series.length < 2) continue;
      out.push({
        spec: {
          id: def.prefix.replace(/-/g, "_"),
          label_es: def.es, label_en: def.en, unit: def.unit,
          good_direction: def.dir, pillars: def.pillars,
          source_key: "INE",
          source_name: "INE/MIDES · Observatorio Social (Uruguay)",
          citation_prefix: def.prefix,
          source_url: () => `https://catalogodatos.gub.uy/dataset/${def.pkg}/resource/${def.rid}`,
        },
        byCountry: new Map<string, SeriesPoint[]>([["URY", series]]),
      });
    }
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2f. Chile · INE.Stat (SDMX-ML v2.0 Generic) — restsdmx/sdmx.ashx
// ─────────────────────────────────────────────────────────────────────────────
//
// GetData/{flow}/all/all → SDMX-XML. Each <Series> carries ALL dimensions
// (including time, DTI_CL_TRIMESTRE_MOVIL like "2010-V02") in its SeriesKey, plus
// one <Obs><ObsValue/>. We keep national-total series (REGION=_T, SEXO=_T, other
// geo/age dims _Z/_T) and aggregate moving-quarters to an annual mean.

interface ChlDef { flow: string; prefix: string; es: string; en: string; unit: string; dir: "up" | "down" | "neutral"; pillars: string[] }

const CHL_FLOWS: ChlDef[] = [
  { flow: "ENE_TD", prefix: "ine-chl-desempleo", es: "Tasa de desocupación", en: "Unemployment rate", unit: "%", dir: "down", pillars: ["trabajo-economia"] },
  { flow: "INF_OI", prefix: "ine-chl-informalidad", es: "Ocupados informales", en: "Informal employment", unit: "miles de personas", dir: "down", pillars: ["trabajo-economia"] },
];

/** A SeriesKey dimension is "national-total" if it's at its total/zero member. */
function chlIsNational(dims: Record<string, string>): boolean {
  if (dims["DTI_CL_REGION"] && dims["DTI_CL_REGION"] !== "_T") return false;
  if (dims["DTI_CL_SEXO"] && !["_T", "_Z"].includes(dims["DTI_CL_SEXO"])) return false;
  for (const k of ["DTI_CL_TRAMO_ETARIO", "DTI_CL_PROVINCIA", "DTI_CL_CIUDAD", "DTI_CL_ZONA", "DTI_CL_GRUPO_EDAD"]) {
    if (dims[k] && !["_Z", "_T"].includes(dims[k])) return false;
  }
  return true;
}

async function chlSdmx(flow: string): Promise<SeriesPoint[]> {
  const url = `https://stat.ine.cl/restsdmx/sdmx.ashx/GetData/${flow}/all/all`;
  const xml = await fetchText(url, { ua: BROWSER_UA, timeoutMs: 120_000 });
  if (!xml) return [];
  const byYear = new Map<number, number[]>();
  for (const block of xml.split(/<\/(?:\w+:)?Series>/)) {
    if (block.indexOf("ObsValue") === -1) continue;
    const dims: Record<string, string> = {};
    for (const v of block.matchAll(/concept="([^"]+)"\s+value="([^"]+)"/g)) dims[v[1]] = v[2];
    if (!chlIsNational(dims)) continue;
    const period = dims["DTI_CL_TRIMESTRE_MOVIL"] || dims["DTI_CL_ANO"] || dims["TIME_PERIOD"];
    if (!period) continue;
    const year = parseInt(String(period).slice(0, 4), 10);
    if (!Number.isFinite(year)) continue;
    const obs = block.match(/<(?:\w+:)?ObsValue\s+value="([^"]+)"/);
    if (!obs) continue;
    const val = parseFloat(obs[1]);
    if (!Number.isFinite(val)) continue;
    (byYear.get(year) ?? byYear.set(year, []).get(year)!).push(val);
  }
  const pts = [...byYear.entries()].map(([year, vals]) => ({ year, value: vals.reduce((a, b) => a + b, 0) / vals.length }));
  return toSeries(pts).slice(-18);
}

const adapterCHL: Adapter = {
  name: "INE.Stat · Chile (SDMX)",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const def of CHL_FLOWS) {
      const series = await chlSdmx(def.flow);
      if (series.length < 2) { console.warn(`  [chl] ${def.flow}: ${series.length} points · skipped`); continue; }
      out.push({
        spec: {
          id: def.prefix.replace(/-/g, "_"),
          label_es: def.es, label_en: def.en, unit: def.unit,
          good_direction: def.dir, pillars: def.pillars,
          source_key: "INE",
          source_name: "INE Chile · INE.Stat",
          citation_prefix: def.prefix,
          source_url: () => `https://stat.ine.cl/Index.aspx?DataSetCode=${def.flow}`,
        },
        byCountry: new Map<string, SeriesPoint[]>([["CHL", series]]),
      });
    }
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2g. Colombia · DANE national anexos (Excel) — friction-free via the dane- key
// ─────────────────────────────────────────────────────────────────────────────
//
// DANE's headline national series are NOT on datos.gov.co; they live as Excel
// anexos on dane.gov.co (curl/browser-UA reaches them; WebFetch can't render
// xlsx). We discover the current file from each theme's landing page — so a month
// rollover doesn't break us — download it, and read the exact sheet/row the office
// publishes. Annual unemployment = the 12-month mean of the GEIH "Total nacional"
// desocupación row; poverty/Gini/IPM are already annual ("Nacional" row); IPC
// inflation = the December "En año corrido" (year-accumulated) figure.

const DANE_BASE = "https://www.dane.gov.co";
const danePage = (slug: string) => `${DANE_BASE}/index.php/estadisticas-por-tema/${slug}`;

/** GEIH "Total nacional": the desocupación row is monthly; year markers sit in the
 *  "Concepto" row and carry forward across each 12-month block → annual mean. */
function daneAnnualUnemployment(grid: string[][]): SeriesPoint[] {
  // Anchor to the start of the cell — an upstream prose title also contains
  // "…desocupación…"; only the data row *starts* with "Tasa de Desocupación".
  const tdRow = grid.findIndex((r) => /^tasa de desocupaci/i.test(String(r?.[0] ?? "").trim()));
  const conceptRow = grid.findIndex((r) => (r?.[0] ?? "").trim() === "Concepto");
  if (tdRow < 0 || conceptRow < 0) return [];
  const markers = grid[conceptRow], td = grid[tdRow];
  const byYear = new Map<number, number[]>();
  let cur = NaN;
  for (let c = 1; c < td.length; c++) {
    const ym = String(markers[c] ?? "").match(/(?:19|20)\d{2}/);
    if (ym) cur = parseInt(ym[0], 10);
    if (!Number.isFinite(cur)) continue;
    const v = parseFloat(String(td[c] ?? "").replace(",", "."));
    if (Number.isFinite(v) && v > 0) (byYear.get(cur) ?? byYear.set(cur, []).get(cur)!).push(v);
  }
  const pts = [...byYear.entries()]
    .filter(([, arr]) => arr.length >= 12) // complete years only — drops the in-progress year
    .map(([year, arr]) => ({ year, value: +(arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2) }));
  return toSeries(pts).slice(-18);
}

/** "Nacional" annual row against the nearest year-header above it (poverty/Gini/IPM). */
function daneNacionalSeries(grid: string[][]): SeriesPoint[] {
  const nac = findRowByLabel(grid, "Nacional");
  if (nac < 0) return [];
  const yr = yearHeaderAbove(grid, nac);
  if (yr < 0) return [];
  return toSeries(pairYears(grid[yr], grid[nac])).slice(-20);
}

/** IPC "VarNal": annual inflation = "En año corrido"; keep a year only if its
 *  Diciembre cell is populated (so the in-progress year is dropped). */
function daneIpcAnnual(grid: string[][]): SeriesPoint[] {
  const mes = findRowByLabel(grid, "Mes");
  const dec = findRowByLabel(grid, "Diciembre");
  const corr = findRowByLabel(grid, "En año corrido");
  if (mes < 0 || dec < 0 || corr < 0) return [];
  const years = grid[mes], decv = grid[dec], cv = grid[corr];
  const pts: Array<{ year: number; value: number }> = [];
  for (let c = 1; c < years.length; c++) {
    const ym = String(years[c] ?? "").match(/(?:19|20)\d{2}/);
    if (!ym) continue;
    const d = parseFloat(String(decv[c] ?? "").replace(",", "."));
    const v = parseFloat(String(cv[c] ?? "").replace(",", "."));
    if (!Number.isFinite(d) || !Number.isFinite(v)) continue;
    pts.push({ year: parseInt(ym[0], 10), value: v });
  }
  return toSeries(pts).slice(-20);
}

const adapterDANE: Adapter = {
  name: "DANE · anexos nacionales (COL)",
  run: async () => {
    const out: IndicatorData[] = [];
    const add = (
      prefix: string, es: string, en: string, unit: string,
      dir: "up" | "down" | "neutral", pillars: string[], landing: string, series: SeriesPoint[],
    ) => {
      if (series.length < 2) { console.warn(`  [dane] ${prefix}: ${series.length} pts · skipped`); return; }
      out.push({
        spec: {
          id: prefix.replace(/-/g, "_"), label_es: es, label_en: en, unit, good_direction: dir, pillars,
          source_key: "DANE", source_name: "DANE · Anexos estadísticos (Colombia)",
          citation_prefix: prefix, source_url: () => landing,
        },
        byCountry: new Map<string, SeriesPoint[]>([["COL", series]]),
      });
    };

    // 1) Unemployment — GEIH "Total nacional" (monthly → annual mean)
    const empLanding = danePage("mercado-laboral/empleo-y-desempleo");
    const geih = await discoverHref(empLanding, /anex-GEIH-(?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\d{4}\.xlsx/i, DANE_BASE);
    if (geih) { const f = await downloadTemp(geih, "xlsx"); if (f) add("dane-desempleo", "Tasa de desempleo nacional (GEIH)", "Unemployment rate (GEIH, national)", "%", "down", ["trabajo-economia"], empLanding, daneAnnualUnemployment(xlsxSheet(f, "Total nacional"))); }

    // 2+3) Monetary poverty + Gini — one file, two sheets
    const povLanding = danePage("pobreza-y-condiciones-de-vida/pobreza-monetaria");
    const pm = await discoverHref(povLanding, /anex-PM-TotalNacional-\d{4}\.xlsx/i, DANE_BASE);
    if (pm) { const f = await downloadTemp(pm, "xlsx"); if (f) {
      add("dane-pobreza-monetaria", "Pobreza monetaria nacional", "Monetary poverty (national)", "%", "down", ["cohesion-social-inclusion", "trabajo-economia"], povLanding, daneNacionalSeries(xlsxSheet(f, "Pobreza Monetaria Act.Met.")));
      add("dane-gini", "Coeficiente de Gini", "Gini coefficient", "índice (0–1)", "down", ["cohesion-social-inclusion"], povLanding, daneNacionalSeries(xlsxSheet(f, "Gini")));
    } }

    // 4) Multidimensional poverty (IPM)
    const ipmLanding = danePage("pobreza-y-condiciones-de-vida/pobreza-multidimensional");
    const ipm = await discoverHref(ipmLanding, /anex-PMultidimensional-\d{4}\.xlsx/i, DANE_BASE);
    if (ipm) { const f = await downloadTemp(ipm, "xlsx"); if (f) add("dane-ipm", "Pobreza multidimensional (IPM)", "Multidimensional poverty (IPM)", "%", "down", ["cohesion-social-inclusion"], ipmLanding, daneNacionalSeries(xlsxSheet(f, "IPM_Dominios"))); }

    // 5) IPC inflation (end-of-period, "En año corrido")
    const ipcLanding = danePage("precios-y-costos/indice-de-precios-al-consumidor-ipc");
    const ipc = await discoverHref(ipcLanding, /anex-IPC-Variacion-(?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\d{4}\.xlsx/i, DANE_BASE);
    if (ipc) { const f = await downloadTemp(ipc, "xlsx"); if (f) add("dane-ipc", "Inflación anual (IPC, fin de período)", "Annual inflation (CPI, end of period)", "%", "neutral", ["trabajo-economia"], ipcLanding, daneIpcAnnual(xlsxSheet(f, "VarNal"))); }

    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2h. Mexico · SESNSP Incidencia Delictiva (homicidios) — friction-free via sesnsp-
// ─────────────────────────────────────────────────────────────────────────────
//
// INEGI's economic API is keyless-but-dead for BIE series after the 2025-11
// migration (new undocumented IDs; metadata 403s without a real token). The clean,
// keyless, redistributable national series Mexico does expose is SESNSP's victim
// count: a monthly CSV (fuero común, nueva metodología) we sum to annual national
// intentional homicides. CKAN is the durable pointer; the file host rotates the
// filename monthly; encoding is Latin-1. Cross-checked vs official SESNSP totals
// (2020: 34,572 → 2025: 23,374).

const SESNSP_CKAN = "https://www.datos.gob.mx/api/3/action/package_show?id=incidencia_delictiva";
const SESNSP_HOST = "https://repodatos.atdt.gob.mx/api_update/sesnsp/incidencia_delictiva";
const SESNSP_MON = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

async function head200(url: string): Promise<boolean> {
  try { const r = await fetch(url, { method: "HEAD", headers: { "User-Agent": BROWSER_UA } } as any); return r.ok; } catch { return false; }
}

/** Resolve the current víctimas CSV (IDVFC_NM): CKAN resource first, else month-template + HEAD. */
async function sesnspCsvUrl(): Promise<string | null> {
  // datos.gob.mx serves an incomplete TLS chain (browsers/curl complete it); relax
  // verification for this public, read-only gov host, then fall back to templating.
  let pkg: any = null;
  try {
    const r = await fetch(SESNSP_CKAN, { headers: { "User-Agent": BROWSER_UA }, tls: { rejectUnauthorized: false } } as any);
    if (r.ok) pkg = await r.json();
  } catch { /* CKAN unreachable — month-template fallback below */ }
  const res = (pkg?.result?.resources ?? []) as Array<{ id?: string; url?: string }>;
  const hit = res.find((x) => /IDVFC_NM/i.test(String(x?.url ?? "")) || x?.id === "386f17d2-a488-4da2-9c85-99765b5a9cdc");
  if (hit?.url && (await head200(hit.url))) return hit.url;
  const now = new Date();
  for (let back = 1; back < 10; back++) {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const url = `${SESNSP_HOST}/IDVFC_NM_${SESNSP_MON[d.getMonth()]}${String(d.getFullYear()).slice(2)}.csv`;
    if (await head200(url)) return url;
  }
  return null;
}

const adapterSESNSP: Adapter = {
  name: "SESNSP · Incidencia Delictiva (MEX)",
  run: async () => {
    const url = await sesnspCsvUrl();
    if (!url) { console.warn("  [sesnsp] no reachable CSV · skipped"); return []; }
    const f = await downloadTemp(url, "csv");
    if (!f) return [];
    const rows = parseCsv(readFileSync(f, "latin1"));
    if (!rows.length) return [];
    const yearKey = Object.keys(rows[0])[0]; // "Año" — first column (ñ-safe)
    const months = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    // A non-December file has a partial latest year — drop it.
    const mtok = url.match(/IDVFC_NM_([a-z]{3})(\d{2})/i);
    const partialYear = mtok && mtok[1].toLowerCase() !== "dic" ? 2000 + parseInt(mtok[2], 10) : null;
    const byYear = new Map<number, number>();
    for (const r of rows) {
      if (r["Tipo de delito"] !== "Homicidio" || r["Subtipo de delito"] !== "Homicidio doloso") continue;
      const year = parseInt(String(r[yearKey]), 10);
      if (!Number.isFinite(year) || year === partialYear) continue;
      let sum = 0;
      for (const m of months) { const v = parseInt(String(r[m] ?? "0").replace(/[^\d]/g, ""), 10); if (Number.isFinite(v)) sum += v; }
      byYear.set(year, (byYear.get(year) ?? 0) + sum);
    }
    const series = toSeries([...byYear.entries()].map(([year, value]) => ({ year, value }))).slice(-12);
    if (series.length < 2) return [];
    return [{
      spec: {
        id: "sesnsp_homicidios",
        label_es: "Homicidios dolosos (víctimas, total nacional)",
        label_en: "Intentional homicides (victims, national total)",
        unit: "víctimas", good_direction: "down", pillars: ["seguridad"],
        source_key: "SESNSP", source_name: "SESNSP · Incidencia Delictiva (México)",
        citation_prefix: "sesnsp-homicidios",
        source_url: () => "https://www.datos.gob.mx/dataset/incidencia_delictiva",
      },
      byCountry: new Map<string, SeriesPoint[]>([["MEX", series]]),
    }];
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2i. Ecuador · INEC "Ecuador en Cifras" (ENEMDU mercado laboral) — via ine- key
// ─────────────────────────────────────────────────────────────────────────────
//
// Ecuador's portal exposes only month-stamped Excel tabulados (the landing links
// microdata zips; the headline EXCEL tabulado is templated by month) — and its IPC
// ships as a 4-level nested zip, deferred here as not worth the fragility (inflation
// is covered regionally). We take ENEMDU national unemployment: sheet "2. Tasas",
// rows where Indicadores == "Desempleo (%)"; the December print is the year's
// national figure. Routed to the generic INE identity (ine-ecu-* prefix).

const ECU_MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const ECU_EMP_LANDING = "https://www.ecuadorencifras.gob.ec/estadisticas-laborales-enemdu/";

async function ecuEmploymentUrl(): Promise<string | null> {
  const now = new Date();
  for (let back = 0; back < 9; back++) {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const y = d.getFullYear(), m = d.getMonth();
    const url = `https://www.ecuadorencifras.gob.ec/documentos/web-inec/EMPLEO/${y}/${ECU_MESES[m]}_${y}/${y}${String(m + 1).padStart(2, "0")}_Tabulados_Mercado_Laboral_EXCEL.XLSX`;
    if (await head200(url)) return url;
  }
  return null;
}

/** ENEMDU "2. Tasas": Indicadores=="Desempleo (%)"; keep the December print per year. */
function ecuUnemployment(grid: string[][]): SeriesPoint[] {
  const pts: Array<{ year: number; value: number }> = [];
  for (const r of grid) {
    if (!r || (r[2] ?? "").trim() !== "Desempleo (%)") continue;
    const m = (r[1] ?? "").trim().match(/^(\w{3})-(\d{2})$/);
    if (!m || m[1].toLowerCase() !== "dic") continue;
    const v = parseFloat(String(r[3] ?? "").replace(",", "."));
    if (Number.isFinite(v)) pts.push({ year: 2000 + parseInt(m[2], 10), value: +v.toFixed(2) });
  }
  return toSeries(pts).slice(-18);
}

const adapterINEC_ECU: Adapter = {
  name: "INEC · Ecuador en Cifras (ECU)",
  run: async () => {
    const url = await ecuEmploymentUrl();
    if (!url) { console.warn("  [ecu] no reachable ENEMDU tabulado · skipped"); return []; }
    const f = await downloadTemp(url, "xlsx");
    if (!f) return [];
    const series = ecuUnemployment(xlsxSheet(f, "2. Tasas"));
    if (series.length < 2) return [];
    return [{
      spec: {
        id: "ine_ecu_desempleo",
        label_es: "Tasa de desempleo nacional (ENEMDU, diciembre)",
        label_en: "Unemployment rate (ENEMDU, national, December)",
        unit: "%", good_direction: "down", pillars: ["trabajo-economia"],
        source_key: "INE", source_name: "INEC · Ecuador en Cifras (Ecuador)",
        citation_prefix: "ine-ecu-desempleo",
        source_url: () => ECU_EMP_LANDING,
      },
      byCountry: new Map<string, SeriesPoint[]>([["ECU", series]]),
    }];
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2j. Peru · INEI cubos temáticos (ENAHO/EPEN) — friction-free via inei- key
// ─────────────────────────────────────────────────────────────────────────────
//
// INEI publishes headline national series as single-sheet "cubo temático" xlsx
// (reachable from this egress, HTTP 200). Each cube's "Total" row is the national
// figure; the year header sits a few rows above. (BCRP's clean JSON API for
// inflation/GDP needs a bcrp- registry key — deferred to the post-merge registry
// pass; this wires the registry-free INEI cubes now.)

const INEI_TEMATICOS = "https://www.inei.gob.pe/media/MenuRecursivo/indices_tematicos";

/** A cube's national series = its "Total" row against the nearest year-header above. */
function ineiCubeTotal(file: string): SeriesPoint[] {
  const grid = xlsxSheet(file, xlsxSheetNames(file)[0] ?? "");
  const row = findRowByLabel(grid, "Total");
  if (row < 0) return [];
  const yr = yearHeaderAbove(grid, row);
  if (yr < 0) return [];
  return toSeries(pairYears(grid[yr], grid[row]).map((p) => ({ year: p.year, value: +p.value.toFixed(2) }))).slice(-15);
}

const adapterINEI_PER: Adapter = {
  name: "INEI · cubos temáticos (PER)",
  run: async () => {
    const out: IndicatorData[] = [];
    const cube = async (
      file: string, prefix: string, es: string, en: string, unit: string,
      dir: "up" | "down" | "neutral", pillars: string[], landing: string,
    ) => {
      const f = await downloadTemp(`${INEI_TEMATICOS}/${file}`, "xlsx");
      if (!f) { console.warn(`  [inei] ${file}: unreachable · skipped`); return; }
      const series = ineiCubeTotal(f);
      if (series.length < 2) { console.warn(`  [inei] ${prefix}: ${series.length} pts · skipped`); return; }
      out.push({
        spec: {
          id: prefix.replace(/-/g, "_"), label_es: es, label_en: en, unit, good_direction: dir, pillars,
          source_key: "INEI", source_name: "INEI · Encuestas de hogares (Perú)",
          citation_prefix: prefix, source_url: () => landing,
        },
        byCountry: new Map<string, SeriesPoint[]>([["PER", series]]),
      });
    };
    await cube("cd1_74.xlsx", "inei-per-pobreza", "Pobreza monetaria nacional (ENAHO)", "Monetary poverty (ENAHO, national)", "%", "down", ["cohesion-social-inclusion", "trabajo-economia"], "https://www.inei.gob.pe/estadisticas/indice-tematico/poverty/");
    await cube("desem-cuad-1_5.xlsx", "inei-per-desempleo", "Tasa de desempleo nacional (EPEN)", "Unemployment rate (EPEN, national)", "%", "down", ["trabajo-economia"], "https://www.inei.gob.pe/estadisticas/indice-tematico/ocupacion-y-vivienda/");
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2k. Paraguay · INE EPHC (mercado laboral) — friction-free via ine- key
// ─────────────────────────────────────────────────────────────────────────────
//
// INE Paraguay publishes the EPHC quarterly tasas as one xlsx; "Total país" block,
// row "Tasa de Desocupados" (label in col B). Columns are 38 consecutive quarters
// from 2017-Q1 (col C); we keep the 4th-quarter print — INE's traditional annual
// reference — rather than averaging quarters (a non-published derived number).
// (Gini & informality ship as legacy .xls/BIFF8 — unreadable here, deferred; IPC/
// PIB are BCP, Cloudflare-gated — covered regionally.)

const adapterINE_PRY: Adapter = {
  name: "INE · EPHC mercado laboral (PRY)",
  run: async () => {
    const f = await downloadTemp("https://www.ine.gov.py/assets/documento/2/001.%20Tasas.xlsx", "xlsx");
    if (!f) return [];
    const grid = xlsxSheet(f, xlsxSheetNames(f)[0] ?? "");
    // First "Tasa de Desocupados" row = the "Total país" block (label sits in col B).
    const row = grid.findIndex((r) => r && [0, 1, 2].some((c) => /^tasa de desocupad/i.test(String(r[c] ?? "").trim())));
    if (row < 0) return [];
    const r = grid[row];
    const pts: Array<{ year: number; value: number }> = [];
    for (let c = 2; c < r.length; c++) {
      const off = c - 2;            // col C (idx 2) = 2017-Q1
      if (off % 4 !== 3) continue;  // keep the 4th-trimester column only
      const v = parseFloat(String(r[c] ?? "").replace(",", "."));
      if (Number.isFinite(v)) pts.push({ year: 2017 + Math.floor(off / 4), value: +v.toFixed(2) });
    }
    const series = toSeries(pts).slice(-18);
    if (series.length < 2) return [];
    return [{
      spec: {
        id: "ine_pry_desempleo",
        label_es: "Tasa de desempleo nacional (EPHC, 4° trimestre)",
        label_en: "Unemployment rate (EPHC, national, Q4)",
        unit: "%", good_direction: "down", pillars: ["trabajo-economia"],
        source_key: "INE", source_name: "INE · EPHC (Paraguay)",
        citation_prefix: "ine-pry-desempleo",
        source_url: () => "https://www.ine.gov.py/publicacion/3/empleo",
      },
      byCountry: new Map<string, SeriesPoint[]>([["PRY", series]]),
    }];
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2l. Bolivia · INE (empleo, PIB) + BCB (inflación) — friction-free via ine-/bcb-
// ─────────────────────────────────────────────────────────────────────────────
//
// Three first-party series: BCB's boletín-semanal CSV (December "variación a doce
// meses" = annual inflation), INE's urban-employment chart xlsx (Q4 "Tasa de
// Desocupación" by quarter-label), and INE's constant-1990-price PIB levels
// (Cuadro 6.01.03) → YoY real growth. (UDAPE poverty/Gini are .ods behind a udape-
// key — deferred to the post-merge registry pass.)

/** BCB boletín CSV: keep the December "variación a doce meses" row per year. */
function bolInflation(csv: string): SeriesPoint[] {
  const rows = parseCsv(csv.replace(/^﻿/, ""));
  const pts: Array<{ year: number; value: number }> = [];
  for (const r of rows) {
    if (r["variable"] !== "Inflación - variación a doce meses") continue;
    const f = String(r["fecha"] ?? "");
    if (!/-12-31$/.test(f)) continue; // December = the annual print
    const y = parseInt(f.slice(0, 4), 10);
    const v = parseFloat(String(r["valor"] ?? ""));
    if (Number.isFinite(y) && Number.isFinite(v)) pts.push({ year: y, value: +v.toFixed(2) });
  }
  return toSeries(pts).slice(-15);
}

/** INE urban-employment xlsx: row-1 quarter labels, "Tasa de Desocupación" row; keep 4T. */
function bolUrbanUnemployment(grid: string[][]): SeriesPoint[] {
  const labels = grid[0] ?? [];
  const row = grid.findIndex((r) => /tasa de desocupaci/i.test(String(r?.[0] ?? "")));
  if (row < 0) return [];
  const vals = grid[row];
  const pts: Array<{ year: number; value: number }> = [];
  for (let c = 1; c < labels.length; c++) {
    const m = String(labels[c] ?? "").match(/^4T-?\s?(\d{4})/i); // 4th trimester only
    if (!m) continue;
    const v = parseFloat(String(vals[c] ?? "").replace(",", "."));
    if (Number.isFinite(v)) pts.push({ year: parseInt(m[1], 10), value: +v.toFixed(2) });
  }
  return toSeries(pts).slice(-15);
}

/** INE constant-1990-price PIB levels (year row "COMPONENTE", level row "PRODUCTO INTERNO BRUTO") → YoY %. */
function bolGdpGrowth(grid: string[][]): SeriesPoint[] {
  const yrRow = grid.findIndex((r) => String(r?.[1] ?? "").trim().toUpperCase().startsWith("COMPONENTE"));
  const pibRow = grid.findIndex((r) => /^producto interno bruto/i.test(String(r?.[1] ?? "").trim()));
  if (yrRow < 0 || pibRow < 0) return [];
  const years = grid[yrRow], levels = grid[pibRow];
  const pairs: Array<{ year: number; level: number }> = [];
  for (let c = 2; c < years.length; c++) {
    const y = parseInt(String(years[c] ?? ""), 10);
    const lv = parseFloat(String(levels[c] ?? "").replace(/\s/g, "").replace(",", "."));
    if (Number.isFinite(y) && y > 1900 && y < 2100 && Number.isFinite(lv) && lv > 0) pairs.push({ year: y, level: lv });
  }
  pairs.sort((a, b) => a.year - b.year);
  const pts: Array<{ year: number; value: number }> = [];
  for (let i = 1; i < pairs.length; i++) {
    if (pairs[i].year === pairs[i - 1].year + 1) pts.push({ year: pairs[i].year, value: +((pairs[i].level / pairs[i - 1].level - 1) * 100).toFixed(2) });
  }
  return toSeries(pts).slice(-15);
}

const adapterBolivia: Adapter = {
  name: "INE/BCB · Bolivia",
  run: async () => {
    const out: IndicatorData[] = [];
    const push = (
      prefix: string, key: any, srcname: string, es: string, en: string, unit: string,
      dir: "up" | "down" | "neutral", landing: string, series: SeriesPoint[],
    ) => {
      if (series.length < 2) { console.warn(`  [bol] ${prefix}: ${series.length} pts · skipped`); return; }
      out.push({
        spec: {
          id: prefix.replace(/-/g, "_"), label_es: es, label_en: en, unit, good_direction: dir,
          pillars: ["trabajo-economia"], source_key: key, source_name: srcname,
          citation_prefix: prefix, source_url: () => landing,
        },
        byCountry: new Map<string, SeriesPoint[]>([["BOL", series]]),
      });
    };
    const csv = await fetchText("https://www.bcb.gob.bo/webdocs/bcb_semanal/data/datos.csv", { ua: BROWSER_UA, timeoutMs: 60_000 });
    if (csv) push("bcbol-inflacion", "BCB_BO", "BCB · Boletín semanal (Bolivia)", "Inflación anual (IPC, dic/dic)", "Annual inflation (CPI, Dec/Dec)", "%", "neutral", "https://www.bcb.gob.bo/?q=indicadores_inflacion", bolInflation(csv));
    const empF = await downloadTemp("https://www.ine.gob.bo/wp-integrate/graficos/3.05.01.11g.xlsx", "xlsx");
    if (empF) push("ine-bol-desempleo", "INE", "INE · Encuesta Continua de Empleo (Bolivia)", "Tasa de desempleo urbano (4° trimestre)", "Urban unemployment rate (Q4)", "%", "down", "https://www.ine.gob.bo/index.php/bolivia-area-urbana-principales-indicadores-de-empleo-por-trimestre-segun-sexo/", bolUrbanUnemployment(xlsxSheet(empF, xlsxSheetNames(empF)[0] ?? "")));
    const gdpF = await downloadTemp("https://nube.ine.gob.bo/index.php/s/dksqGfnoVsCeeq6/download", "xlsx");
    if (gdpF) push("ine-bol-pib", "INE", "INE · Cuentas nacionales (Bolivia)", "Crecimiento del PIB real (precios de 1990)", "Real GDP growth (1990 prices)", "%", "up", "https://www.ine.gob.bo/index.php/estadisticas-economicas/pib-y-cuentas-nacionales/producto-interno-bruto-anual/serie-historica-del-producto-interno-bruto/", bolGdpGrowth(xlsxSheet(gdpF, xlsxSheetNames(gdpF)[0] ?? "")));
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2m. Honduras · INE EPHPM (mercado laboral) — friction-free via ine- key
// ─────────────────────────────────────────────────────────────────────────────
//
// INE Honduras publishes the EPHPM indicator series as one xlsx (2001–2024): year
// header in row 4, "Tasa de Desocupación (TD)" in row 37. We detect the year row
// by exact 4-digit-year cells (so count/level rows aren't mistaken for headers).
// (2025 = 4.9% exists only in a bulletin PDF — left to a PDF pass; poverty/Gini
// are bulletin-only too.)

const adapterINE_HND: Adapter = {
  name: "INE · EPHPM mercado laboral (HND)",
  run: async () => {
    const f = await downloadTemp("https://temp.ine.gob.hn/wp-content/uploads/2025/04/Serie-Indicadores-EPHPM-2001-2024.xlsx", "xlsx");
    if (!f) return [];
    const grid = xlsxSheet(f, xlsxSheetNames(f)[0] ?? "");
    const tdRow = grid.findIndex((r) => /^tasa de desocupaci/i.test(String(r?.[0] ?? "").trim()));
    if (tdRow < 0) return [];
    let yr = -1, best = 0;
    for (let r = 0; r < tdRow; r++) {
      const n = (grid[r] ?? []).filter((c) => /^(?:19|20)\d{2}$/.test(String(c).trim())).length;
      if (n > best) { best = n; yr = r; }
    }
    if (yr < 0 || best < 3) return [];
    const series = toSeries(pairYears(grid[yr], grid[tdRow]).map((p) => ({ year: p.year, value: +p.value.toFixed(2) }))).slice(-25);
    if (series.length < 2) return [];
    return [{
      spec: {
        id: "ine_hnd_desempleo",
        label_es: "Tasa de desempleo nacional (EPHPM)",
        label_en: "Unemployment rate (EPHPM, national)",
        unit: "%", good_direction: "down", pillars: ["trabajo-economia"],
        source_key: "INE", source_name: "INE · EPHPM (Honduras)",
        citation_prefix: "ine-hnd-desempleo",
        source_url: () => "https://ine.gob.hn/encuesta-de-hogares/",
      },
      byCountry: new Map<string, SeriesPoint[]>([["HND", series]]),
    }];
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2n. Peru · BCRP series API (inflación, PBI) — via the new bcrp- registry key
// ─────────────────────────────────────────────────────────────────────────────
//
// The BCRP exposes a clean public JSON API: /series/api/<CODE>/json/<start>/<end>
// → { periods: [{ name, values:[..] }] }. Inflation (PN01273PM, IPC Lima) is
// monthly — the December YoY print is the annual figure; PBI / PBI per cápita
// (PM04863AA / PM04865AA) are annual real growth.

const BCRP_API = "https://estadisticas.bcrp.gob.pe/estadisticas/series/api";
async function bcrpPeriods(code: string, range: string): Promise<Array<{ name: string; values?: string[] }>> {
  const j = await penGetJson<{ periods?: Array<{ name: string; values?: string[] }> }>(`${BCRP_API}/${code}/json/${range}`);
  return j?.periods ?? [];
}

const adapterBCRP: Adapter = {
  name: "BCRP · series estadísticas (PER)",
  run: async () => {
    const out: IndicatorData[] = [];
    const add = (prefix: string, es: string, en: string, dir: "up" | "down" | "neutral", pillars: string[], code: string, series: SeriesPoint[]) => {
      if (series.length < 2) { console.warn(`  [bcrp] ${prefix}: ${series.length} pts · skipped`); return; }
      out.push({
        spec: {
          id: prefix.replace(/-/g, "_"), label_es: es, label_en: en, unit: "%", good_direction: dir, pillars,
          source_key: "BCRP", source_name: "BCRP · Banco Central de Reserva del Perú", citation_prefix: prefix,
          source_url: () => `https://estadisticas.bcrp.gob.pe/estadisticas/series/${code.startsWith("PN") ? "mensuales" : "anuales"}/resultados/${code}/html`,
        },
        byCountry: new Map<string, SeriesPoint[]>([["PER", series]]),
      });
    };

    // Inflation — monthly IPC Lima; keep the December YoY (= the annual print)
    const infPts: Array<{ year: number; value: number }> = [];
    for (const p of await bcrpPeriods("PN01273PM", "2005-1/2026-12")) {
      const m = String(p.name).match(/^Dic\.?(\d{4})/i);
      if (!m) continue;
      const v = parseFloat(String(p.values?.[0] ?? "").replace(",", "."));
      if (Number.isFinite(v)) infPts.push({ year: parseInt(m[1], 10), value: +v.toFixed(2) });
    }
    add("bcrp-inflacion", "Inflación anual (IPC Lima, dic/dic)", "Annual inflation (Lima CPI, Dec/Dec)", "neutral", ["trabajo-economia"], "PN01273PM", toSeries(infPts).slice(-15));

    // PBI + PBI per cápita — annual real growth
    for (const [code, prefix, es, en, pillar] of [
      ["PM04863AA", "bcrp-pib", "Crecimiento del PIB real", "Real GDP growth", "trabajo-economia"],
      ["PM04865AA", "bcrp-pib-pc", "Crecimiento del PIB per cápita", "GDP per capita growth", "cohesion-social-inclusion"],
    ] as const) {
      const pts: Array<{ year: number; value: number }> = [];
      for (const p of await bcrpPeriods(code, "2005/2026")) {
        const y = parseInt(String(p.name).match(/(\d{4})/)?.[1] ?? "", 10);
        const v = parseFloat(String(p.values?.[0] ?? "").replace(",", "."));
        if (Number.isFinite(y) && Number.isFinite(v)) pts.push({ year: y, value: +v.toFixed(2) });
      }
      add(prefix, es, en, "up", [pillar], code, toSeries(pts).slice(-15));
    }
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2z. Curated national NSO / central-bank series — one JSON file per country
// ─────────────────────────────────────────────────────────────────────────────
//
// The national own-source layer where the only machine-readable surface is a PDF,
// a legacy .xls (OLE2), or a press release — which the in-process xlsx/csv/json
// reader can't parse — is captured as curated cited series: one file per country
// in scripts/sources/nso/<ISO3>.json, each value deep-linked to its SPECIFIC
// official record (xlsx/CKAN dataset/PDF/press URL) and provenance-noted. Values
// were read from real official files during retrieval (recipes in state/recipes/),
// never synthesized; this adapter materializes them under the same citation
// contract as the live adapters (provenance: "cited" downstream). Sources with a
// clean reachable machine-readable endpoint are upgraded to live adapters above;
// this is the honest fallback for the rest. Ingestion-time only (reads the local
// directory inside run()), so it never runs in the Vercel build.

interface CuratedIndicator {
  id: string;
  prefix: string;
  source_key: string;
  source_name: string;
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  source_url: string;
  /** Chapter/table locator. Never overwrite this with a link-health sentence. */
  note?: string;
  /**
   * Link health kept off `note`. `unrepairable` means the cited URL has no
   * usable capture; a pinned snapshot clears it instead of setting this.
   */
  link_status?: string;
  series: Array<{ year: number; value: number }>;
}
interface CuratedCountry {
  iso3: string;
  indicators: CuratedIndicator[];
}

/** Citation spec plus the curated link-health field ingest does not copy. */
export type CuratedIndicatorSpec = IndicatorSpec & { link_status?: string };

const DEAD_LINK_NOTE =
  "Enlace muerto hoy (HTTP 500 en onei.gob.cu) y sin captura en Wayback con estado 200. Se conserva la URL y la cifra.";

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Original URL wrapped by a pinned Wayback snapshot, if `url` is one. */
export function bareUrlBehindWayback(url: string): string | null {
  const m = /^https:\/\/web\.archive\.org\/web\/\d{14}\/(https?:\/\/.+)$/.exec(url);
  return m ? m[1] : null;
}

/**
 * Replace a bare source URL with its pinned snapshot. A URL that is already
 * the tail of a `/web/<timestamp>/` capture is left alone, so a second pass
 * cannot nest snapshots.
 */
export function replaceBareSourceUrl(raw: string, bare: string, pinned: string): string {
  if (!bare || bare === pinned || !raw.includes(bare)) return raw;
  const parts = raw.split(bare);
  let out = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const alreadyPinned = /\/web\/\d{14}\/$/.test(out);
    out += (alreadyPinned ? bare : pinned) + parts[i];
  }
  return out;
}

/**
 * Re-apply curated link health onto baked citation text without reserializing
 * the file. `link_status` lives on the citation row; the locator stays in the
 * curated `note`. The generic dead-link sentence is removed either way.
 */
export function applyCuratedLinkPolicy(
  raw: string,
  indicators: CuratedIndicator[],
  iso3: string,
): string {
  let s = raw;
  for (const ind of indicators) {
    const bare = bareUrlBehindWayback(ind.source_url);
    if (bare) s = replaceBareSourceUrl(s, bare, ind.source_url);
  }
  const noteLiteral = escapeRegExp(JSON.stringify(DEAD_LINK_NOTE));
  s = s.replace(new RegExp(`,\\s*"note":\\s*${noteLiteral}`, "g"), "");

  const byPrefix = new Map<string, CuratedIndicator[]>();
  for (const ind of indicators) {
    const arr = byPrefix.get(ind.prefix) ?? [];
    arr.push(ind);
    byPrefix.set(ind.prefix, arr);
  }
  const iso = iso3.toLowerCase();
  for (const [prefix, inds] of byPrefix) {
    const years = inds.flatMap((ind) => ind.series.map((p) => p.year)).filter((y) => Number.isFinite(y));
    if (!years.length) continue;
    const id = `${prefix}-${iso}-${Math.max(...years)}`;
    const status = inds.find((ind) => ind.link_status)?.link_status;
    if (!status) {
      s = s.replace(
        new RegExp(`(${escapeRegExp(id)}[^}]*),\\s*"link_status":\\s*"unrepairable"`, "g"),
        "$1",
      );
    }
  }
  return s;
}

let curatedLinkSyncScheduled = false;

/**
 * Scoped ingest (`OBSERVATORY_ONLY=curated OBSERVATORY_ISO=CUB`) rewrites
 * citation rows from `source_url` and pretty-prints one-line parameter-cache
 * cells. It does not emit `link_status`. This schedules a pass that runs after
 * that write and puts the curated link policy back onto the pre-ingest bytes,
 * so only the URL and link_status change.
 */
function scheduleCuratedLinkSync(iso3: string): void {
  if (curatedLinkSyncScheduled) return;
  curatedLinkSyncScheduled = true;
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const rels = [
    "public/data/citations.json",
    `public/data/citations/${iso3}.json`,
    "state/OBSERVATORY_INGEST.md",
  ];
  const cacheDir = path.join(root, "public", "data", "parameter-cache");
  try {
    for (const name of readdirSync(cacheDir)) {
      if (name.endsWith(`__${iso3}.json`)) rels.push(`public/data/parameter-cache/${name}`);
    }
  } catch {
    /* cache dir missing in a unit-test fixture */
  }
  const snaps = new Map<string, string>();
  for (const rel of rels) {
    const abs = path.join(root, rel);
    try {
      snaps.set(abs, readFileSync(abs, "utf8"));
    } catch {
      /* optional shard or report */
    }
  }
  const curatedPath = path.join(root, "scripts", "sources", "nso", `${iso3}.json`);
  process.once("beforeExit", () => {
    let doc: CuratedCountry;
    try {
      doc = JSON.parse(readFileSync(curatedPath, "utf8")) as CuratedCountry;
    } catch (e) {
      console.warn(`[curated-nso] link sync skipped: ${(e as Error).message}`);
      return;
    }
    const report = path.join(root, "state", "OBSERVATORY_INGEST.md");
    for (const [abs, raw] of snaps) {
      try {
        const next = abs === report ? raw : applyCuratedLinkPolicy(raw, doc.indicators, iso3);
        if (readFileSync(abs, "utf8") !== next) writeFileSync(abs, next);
      } catch (e) {
        console.warn(`[curated-nso] link sync ${abs}: ${(e as Error).message}`);
      }
    }
  });
}

export function materializeCuratedCountry(doc: CuratedCountry): IndicatorData[] {
  const iso = String(doc.iso3 ?? "").toUpperCase();
  const out: IndicatorData[] = [];
  if (!/^[A-Z]{3}$/.test(iso)) return out;
  for (const ind of doc.indicators ?? []) {
    const pts = (ind.series ?? [])
      .filter((p) => Number.isFinite(p?.year) && Number.isFinite(p?.value))
      .map((p) => ({ year: p.year, value: p.value }));
    const series = toSeries(pts).slice(-25);
    if (series.length < 2) {
      console.warn(`  [curated-nso] ${iso}/${ind.id}: ${series.length} usable pt(s) · skipped (needs ≥2)`);
      continue;
    }
    const url = ind.source_url;
    const spec: CuratedIndicatorSpec = {
      id: ind.id,
      label_es: ind.label_es,
      label_en: ind.label_en,
      unit: ind.unit,
      good_direction: ind.good_direction,
      pillars: ind.pillars,
      source_key: ind.source_key,
      source_name: ind.source_name,
      citation_prefix: ind.prefix,
      source_url: () => url,
    };
    if (ind.link_status) spec.link_status = ind.link_status;
    out.push({ spec, byCountry: new Map<string, SeriesPoint[]>([[iso, series]]) });
  }
  return out;
}

const adapterCuratedNSO: Adapter = {
  name: "Curated national NSO/central-bank series (per-country JSON)",
  run: async () => {
    const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "nso");
    const onlyIso = process.env.OBSERVATORY_ISO?.trim().toUpperCase();
    const scoped = Boolean(onlyIso) && /curated/i.test(process.env.OBSERVATORY_ONLY ?? "");
    if (scoped && onlyIso) scheduleCuratedLinkSync(onlyIso);
    let files: string[] = [];
    try {
      files = readdirSync(dir).filter((f) => f.endsWith(".json"));
    } catch {
      return [];
    }
    const out: IndicatorData[] = [];
    for (const f of files.sort()) {
      if (scoped && onlyIso && path.basename(f, ".json").toUpperCase() !== onlyIso) continue;
      let doc: CuratedCountry;
      try {
        doc = JSON.parse(readFileSync(path.join(dir, f), "utf8")) as CuratedCountry;
      } catch {
        console.warn(`  [curated-nso] ${f}: parse error · skipped`);
        continue;
      }
      const iso = String(doc.iso3 ?? "").toUpperCase();
      if (!/^[A-Z]{3}$/.test(iso)) {
        console.warn(`  [curated-nso] ${f}: bad iso3 "${doc.iso3}" · skipped`);
        continue;
      }
      out.push(...materializeCuratedCountry(doc));
    }
    console.log(`  [curated-nso] ${out.length} curated indicator(s) from ${files.length} file(s)`);
    return out;
  },
};

export const OBSERVATORY_ADAPTERS: Adapter[] = [adapterPEN, adapterIbgeSis, adapterCEPAL, adapterPIP, adapterINDEC, adapterURY, adapterCHL, adapterDANE, adapterSESNSP, adapterINEC_ECU, adapterINEI_PER, adapterINE_PRY, adapterBolivia, adapterINE_HND, adapterBCRP, adapterCuratedNSO];

// ─────────────────────────────────────────────────────────────────────────────
// 3. PEN DSpace repository · document provider (chapter-level Handle deep-links)
// ─────────────────────────────────────────────────────────────────────────────
//
// DSpace 7.x ships a public REST discover API. We map each parameter to a query
// anchored on the matching PEN report family, surface the top items as document
// cards (snippet + persistent Handle, never the PDF body), and only ever fetch
// for Costa Rica — every other (parameter × country) query returns [] with no
// network call. Output is merged into public/data/documents/<param>__CRI.json.

const PEN_DSPACE = "https://repositorio.conare.ac.cr/server/api";

/** Per-parameter DSpace query, anchored on a PEN report family for precision. */
const PEN_PARAM_QUERY: Record<string, string> = {
  salud: "estado de la nación salud seguridad social",
  educacion: "estado de la educación",
  "trabajo-economia": "estado de la nación empleo economía",
  seguridad: "estado de la nación seguridad ciudadana",
  "justicia-estado-derecho": "estado de la justicia",
  "medio-ambiente-clima": "estado de la nación armonía con la naturaleza",
  infraestructura: "estado de la nación infraestructura transporte",
  "innovacion-soberania-tecnologica": "estado de las capacidades ciencia tecnología innovación",
  "cohesion-social-inclusion": "estado de la nación equidad e integración social",
  "gobernanza-democratica": "estado de la nación fortalecimiento de la democracia",
};

interface DSpaceSearch {
  _embedded?: { searchResult?: { _embedded?: { objects?: Array<{ _embedded?: { indexableObject?: any } }> } } };
}

const providerPEN: Provider = {
  key: "pen",
  tierFor: () => "primary",
  enabled: () => true,
  fetch: async (q: DocumentQuery): Promise<DocumentItem[]> => {
    if (q.geography_id !== "CRI") return [];
    const term = PEN_PARAM_QUERY[q.parameter];
    if (!term) return [];
    const url = `${PEN_DSPACE}/discover/search/objects?query=${encodeURIComponent(term)}&dsoType=item&size=6`;
    const j = await penGetJson<DSpaceSearch>(url);
    const objs = j?._embedded?.searchResult?._embedded?.objects ?? [];
    const items: DocumentItem[] = [];
    for (const o of objs) {
      const io = o?._embedded?.indexableObject;
      const m = io?.metadata ?? {};
      const title: string | undefined = m["dc.title"]?.[0]?.value;
      const handle: string | undefined = io?.handle;
      if (!title || !handle) continue;
      const abstract: string =
        m["dc.description.abstract"]?.[0]?.value ?? m["dc.description"]?.[0]?.value ?? "";
      const issued: string = m["dc.date.issued"]?.[0]?.value ?? "";
      const href = `https://hdl.handle.net/${handle}`;
      items.push({
        id: `pen-${sha1(normalizeUrl(href)).slice(0, 12)}`,
        title,
        source: "Estado de la Nación (CONARE)",
        source_tier: "primary",
        provider: "pen",
        date: /^\d{4}/.test(issued) ? issued.slice(0, 10) : "",
        snippet: cleanSnippet(abstract || title),
        url: href,
        parameter: q.parameter,
        geography_id: "CRI",
        lang: "es",
      });
    }
    return items;
  },
};

export const OBSERVATORY_PROVIDERS: Provider[] = [providerPEN];

// ─────────────────────────────────────────────────────────────────────────────
// 4. Observatory source catalog (registry-as-data for the "state of the nation"
//    class). PEN + IBGE-SIS are wired above; the peers are registered here with
//    their access tier + deep-link pattern, seeding the next wiring increments.
//    A *true* PEN analog (independent, academic, annual, multi-sector, own
//    indicator system) is rare in the region — most peers are bulk/scrape/
//    document sources, marked honestly rather than faked as live APIs.
// ─────────────────────────────────────────────────────────────────────────────

export type ObservatoryAccess = "api" | "bulk" | "scrape" | "document" | "none";
export type ObservatoryStatus = "wired" | "registered" | "planned";

export interface ObservatorySource {
  iso3: string;
  institution: string;
  acronym: string;
  /** observatory = independent/academic synthesis; nso = official stats office. */
  kind: "observatory" | "observatory-gov" | "nso-synthesis";
  url: string;
  /** How the underlying indicator data can be obtained programmatically. */
  indicator_access: ObservatoryAccess;
  /** How a citation deep-links to a specific record (or why it can't yet). */
  deep_link: string;
  license: string;
  status: ObservatoryStatus;
  notes: string;
}

export const OBSERVATORY_SOURCES: ObservatorySource[] = [
  {
    iso3: "CRI", institution: "Programa Estado de la Nación (CONARE)", acronym: "PEN",
    kind: "observatory", url: "https://estadonacion.or.cr",
    indicator_access: "api", status: "wired",
    deep_link: "indicator API record (pen-<id>) + DSpace Handle per report/chapter",
    license: "openly served; license unstated (treated as primary factual data, cited + deep-linked)",
    notes: "Flagship. Indicator compendium (745 ind., estadisticas.estadonacion.or.cr/api) + DSpace 7.6.2 repository (repositorio.conare.ac.cr; OAI-PMH; Handle 20.500.12337/*). Reports: Estado de la Nación, Educación, Justicia, Región (Centroamérica), Capacidades en CTI.",
  },
  {
    iso3: "BRA", institution: "IBGE · Síntese de Indicadores Sociais", acronym: "IBGE-SIS",
    kind: "nso-synthesis", url: "https://www.ibge.gov.br/estatisticas/sociais/populacao/9221-sintese-de-indicadores-sociais.html",
    indicator_access: "api", status: "wired",
    deep_link: "SIDRA table page (sidra.ibge.gov.br/tabela/<t>) + agregados v3 record",
    license: "open (IBGE)",
    notes: "Official annual social-indicators synthesis; data via SIDRA REST. National series wired here; subnational depth via the existing IBGE ADM1 adapter.",
  },
  {
    iso3: "MEX", institution: "CONEVAL · Medición de la pobreza (now INEGI)", acronym: "CONEVAL",
    kind: "observatory-gov", url: "https://www.coneval.org.mx",
    indicator_access: "bulk", status: "registered",
    deep_link: "per-indicator Excel/ZIP + municipal ArcGIS hub; entity pages are addressable",
    license: "open (gov, attribution)",
    notes: "Best official multidimensional-poverty analog. CONEVAL extinguished 2025-07; poverty mandate absorbed by INEGI (first release 2025-08). No REST API · bulk download. Wiring: XLSX adapter.",
  },
  {
    iso3: "VEN", institution: "ENCOVI · Encuesta de Condiciones de Vida (UCAB-IIES)", acronym: "ENCOVI",
    kind: "observatory", url: "https://www.proyectoencovi.com",
    indicator_access: "document", status: "registered",
    deep_link: "INSO-ENCOVI dashboard (insoencovi.ucab.edu.ve) + annual report PDF",
    license: "cite-only (no public microdata)",
    notes: "De-facto national statistics where official stats collapsed. Independent academic survey; figures via dashboard + PDF, no bulk API. Wiring: curated cited signals from the dashboard.",
  },
  {
    iso3: "BOL", institution: "UDAPE · Dossier de Estadísticas", acronym: "UDAPE",
    kind: "observatory-gov", url: "https://www.udape.gob.bo",
    indicator_access: "scrape", status: "registered",
    deep_link: "per-sub-table HTML page (…/dossierwebYYYY/htms/doss07NN.html) · deep-linkable",
    license: "open (gov)",
    notes: "Canonical multi-sector government synthesis since 1990 (annual Dossier, ~Vol. 32). HTML tables incl. department/municipal. Wiring: HTML-table scrape adapter.",
  },
  {
    iso3: "JAM", institution: "PIOJ · Economic & Social Survey Jamaica", acronym: "PIOJ-ESSJ",
    kind: "observatory-gov", url: "https://www.pioj.gov.jm",
    indicator_access: "document", status: "registered",
    deep_link: "annual ESSJ publication (document-level)",
    license: "cite-only (published/sold yearly)",
    notes: "The closest annual national synthesis in the Caribbean set. Document-only. Wiring: document provider once a stable download/landing per edition is confirmed.",
  },
  {
    iso3: "COL", institution: "Red de Ciudades Cómo Vamos", acronym: "RCCCV",
    kind: "observatory", url: "https://redcomovamos.org",
    indicator_access: "scrape", status: "registered",
    deep_link: "ciudatos.com open-data + per-city Encuesta de Percepción Ciudadana",
    license: "cite-only / open (per dataset)",
    notes: "The major regional 'how-is-the-city-doing' network (20 programs / 41 municipalities). City-scoped, not national. Wiring: ciudatos open-data adapter (subnational).",
  },
  {
    iso3: "URY", institution: "INEEd · Informe sobre el Estado de la Educación", acronym: "INEEd",
    kind: "observatory", url: "https://www.ineed.edu.uy",
    indicator_access: "document", status: "registered",
    deep_link: "Mirador Educativo dashboard + biennial report PDF",
    license: "cite-only",
    notes: "Genuine PEN-style synthesis, education-only (biennial). Mirador dashboard + PDF. Wiring: Mirador indicator adapter + document provider.",
  },
];
