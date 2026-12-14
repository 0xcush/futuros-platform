/**
 * ingest-demographics.ts — the denominator layer for the five affected departments.
 *
 * Every per-capita statement the crisis surfaces make ("X% of the municipality
 * displaced", "one health site per Y people") divides by something. This script
 * bakes that something, keyed by DIVIPOLA code so it joins to zones, facilities,
 * schools and procurement without a name-matching step.
 *
 * ## The population caveat, stated once and carried in the field name
 *
 * DANE's total municipal population projections are published as spreadsheet
 * downloads on dane.gov.co, not as an open API. The largest real
 * per-municipality population figure reachable programmatically is
 * MinEducación's **school-age (5–16) cohort**, itself derived from the DANE
 * projections. So that is what gets baked, under the name
 * `school_age_population_5_16` — not silently grossed up into a "total
 * population" that no source ever published. A surface needing true totals
 * should render the gap; `REAL_DATA_GAPS` in `src/lib/colombia-real-data.ts`
 * names it.
 *
 * Two sources, joined on DIVIPOLA:
 *   - `gdxc-w37w` — DANE DIVIPOLA municipal codes, names, and seat coordinates.
 *     The authoritative administrative base.
 *   - `nudc-7mev` — MinEducación municipal education statistics, for the
 *     population cohort and net enrolment.
 *
 * Run: `bun run scripts/colombia/ingest-demographics.ts [--refresh] [--restamp]`
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import type { MunicipalityDemographics } from "../../src/lib/colombia-real-data";
import {
  AFFECTED_DEPTS,
  AFFECTED_DEPT_CODES,
  REAL_DIR,
  haversineKm,
  num,
  soqlIn,
  socrata,
  titleCase,
  upsertCitations,
  writeBaked,
  type IngestOutcome,
} from "./lib/ingest-lib";

const DIVIPOLA_DATASET = "gdxc-w37w";
const MEN_MUNICIPAL_DATASET = "nudc-7mev";

interface DivipolaRow {
  cod_dpto: string;
  dpto: string;
  cod_mpio: string;
  nom_mpio: string;
  tipo_municipio?: string;
  latitud?: string;
  longitud?: string;
}

interface MenRow {
  a_o: string;
  c_digo_municipio: string;
  municipio: string;
  c_digo_departamento: string;
  poblaci_n_5_16?: string;
  cobertura_neta?: string;
}

/**
 * DIVIPOLA publishes coordinates in Colombian locale — `"-75,581775"`.
 * Parsed here rather than trusting `Number()`, which yields NaN on the comma.
 */
function coord(value: string | undefined): number | null {
  if (!value) return null;
  const n = Number(value.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/**
 * Epicenter of the 2026-08-10 mainshock, read back from the seismic file the
 * previous script baked.
 *
 * Deliberately not a constant: distance-to-epicenter is a derived measurement
 * and must move if USGS revises the hypocentre, which it did as recently as two
 * days after the event. Falls back to no distances rather than to a guess.
 */
async function readEpicenter(): Promise<{ lat: number; lng: number } | null> {
  try {
    const raw = await readFile(path.join(REAL_DIR, "seismic-events.json"), "utf8");
    const parsed = JSON.parse(raw) as { events: Array<{ is_mainshock: boolean; lat: number; lng: number }> };
    const main = parsed.events.find((e) => e.is_mainshock);
    return main ? { lat: main.lat, lng: main.lng } : null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  console.log("[demographics] DANE DIVIPOLA + MinEducación, 5 departamentos");
  const endpoints: string[] = [];

  const divipola = await socrata<DivipolaRow>(
    DIVIPOLA_DATASET,
    { $where: `cod_dpto in ${soqlIn(AFFECTED_DEPT_CODES)}`, $limit: "2000", $order: "cod_mpio" },
    "divipola:municipios",
  );
  endpoints.push(divipola.url);

  if (!divipola.ok) {
    await writeBaked("demographics.json", "municipalities", [], {
      source_note: "Base administrativa DIVIPOLA del DANE. La consulta falló en la última corrida.",
      citations: ["col-dane-divipola-socrata"],
      ingest: {
        status: "unavailable",
        endpoints,
        retrieved_at: new Date().toISOString(),
        note: `datos.gov.co no respondió para ${DIVIPOLA_DATASET}: ${divipola.reason}`,
      },
    });
    return;
  }

  const men = await socrata<MenRow>(
    MEN_MUNICIPAL_DATASET,
    {
      $where: `c_digo_departamento in ${soqlIn(AFFECTED_DEPT_CODES)}`,
      $limit: "5000",
      $order: "a_o DESC",
    },
    "men:estadisticas-municipio",
  );
  endpoints.push(men.url);

  // Keep only the most recent year present per municipality: the dataset holds
  // a decade of rows and an older one would quietly become the denominator.
  const latestByMun = new Map<string, MenRow>();
  let latestYear: string | null = null;
  if (men.ok) {
    for (const row of men.data) {
      if (!latestYear || row.a_o > latestYear) latestYear = row.a_o;
    }
    for (const row of men.data) {
      if (row.a_o === latestYear) latestByMun.set(row.c_digo_municipio, row);
    }
  }

  const epicenter = await readEpicenter();

  const municipalities: MunicipalityDemographics[] = divipola.data
    .map((row): MunicipalityDemographics => {
      const lat = coord(row.latitud);
      const lng = coord(row.longitud);
      const edu = latestByMun.get(row.cod_mpio);
      return {
        divipola: row.cod_mpio,
        municipality: titleCase(row.nom_mpio),
        dept_code: row.cod_dpto,
        dept_name: AFFECTED_DEPTS[row.cod_dpto] ?? titleCase(row.dpto),
        lat,
        lng,
        entity_type: row.tipo_municipio,
        school_age_population_5_16: edu ? num(edu.poblaci_n_5_16) : null,
        education_stats_year: edu?.a_o ?? null,
        net_enrolment_pct: edu ? num(edu.cobertura_neta) : null,
        epicenter_distance_km:
          epicenter && lat !== null && lng !== null ? haversineKm(epicenter, { lat, lng }) : null,
      };
    })
    .sort((a, b) => a.divipola.localeCompare(b.divipola));

  const matched = municipalities.filter((m) => m.school_age_population_5_16 !== null).length;
  const cohortTotal = municipalities.reduce((sum, m) => sum + (m.school_age_population_5_16 ?? 0), 0);

  const outcome: IngestOutcome = {
    status: "live",
    endpoints,
    retrieved_at: new Date().toISOString(),
    note:
      `${municipalities.length} municipios DIVIPOLA en los 5 departamentos; ` +
      `${matched} con cohorte escolar 5–16 de MinEducación (año ${latestYear ?? "n/d"}), ` +
      `${cohortTotal.toLocaleString("es-CO")} personas en total. ` +
      (men.ok
        ? "No es población total: el DANE solo publica las proyecciones municipales completas en descarga, no por API."
        : `MinEducación no respondió (${men.ok ? "" : men.reason}); solo se horneó la base administrativa.`),
  };

  await writeBaked("demographics.json", "municipalities", municipalities, {
    source_note:
      "Base administrativa DIVIPOLA (DANE) unida a las estadísticas municipales de MinEducación. El campo de población es la cohorte 5–16 años, NO la población total: esa proyección del DANE no está expuesta por API. Usar el nombre del campo tal cual en pantalla.",
    citations: ["col-dane-divipola-socrata", "col-men-estadisticas-municipio"],
    ingest: outcome,
  });

  await upsertCitations([
    {
      id: "col-dane-divipola-socrata",
      source: "DANE · Departamento Administrativo Nacional de Estadística",
      title: "DIVIPOLA — Códigos de municipios (datos.gov.co)",
      url: `https://www.datos.gov.co/d/${DIVIPOLA_DATASET}`,
      year: 2026,
      retrieved_at: new Date().toISOString().slice(0, 10),
      license: "Datos Abiertos Colombia · Ley 1712 de 2014 (uso libre con atribución)",
      covers: ["real/demographics.json"],
      note: "División político-administrativa vigente: código y nombre de municipio más coordenadas de la cabecera. Es la clave de unión de todas las capas territoriales de esta suite.",
    },
    {
      id: "col-men-estadisticas-municipio",
      source: "MinEducación · Ministerio de Educación Nacional",
      title: "Estadísticas en educación preescolar, básica y media por municipio (datos.gov.co)",
      url: `https://www.datos.gov.co/d/${MEN_MUNICIPAL_DATASET}`,
      year: 2026,
      retrieved_at: new Date().toISOString().slice(0, 10),
      license: "Datos Abiertos Colombia · Ley 1712 de 2014 (uso libre con atribución)",
      covers: ["real/demographics.json"],
      note: `Cohorte de población 5–16 años derivada de las proyecciones del DANE, año ${latestYear ?? "más reciente disponible"}. Se usa como denominador porque la población total municipal no está publicada por API.`,
    },
  ]);

  console.log(`[demographics] ${municipalities.length} municipios, ${matched} con cohorte escolar`);
}

await main();
