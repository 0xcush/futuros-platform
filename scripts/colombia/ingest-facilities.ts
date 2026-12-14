/**
 * ingest-facilities.ts — the health and education networks that took the damage.
 *
 * The address reported "179 health centers" and "1,819 schools" affected. Those
 * numbers mean nothing without a denominator, and they cannot be located without
 * a registry. This script bakes both registries for the five departments:
 *
 *   - **health-facilities.json** ← MinSalud REPS (`c36g-9fc2`), the register of
 *     habilitated health-service providers and sites.
 *   - **schools.json** ← MinEducación's national school-site directory
 *     (`x5ay-984n`).
 *
 * ## Two decisions worth knowing about
 *
 * **Sites, not institutions.** Both registries count *sedes*: one provider or
 * one school establishment can hold many physical sites, and damage happens to
 * sites. Counting institutions instead would understate both networks by a wide
 * margin, and would not be comparable to the official damage figures.
 *
 * **REPS is filtered to institutions.** Of 12,726 REPS sites in the five
 * departments, 9,199 are independent practitioners — a dentist's consulting
 * room is a habilitated "site" but is not what anyone means by a health centre.
 * Only `Instituciones Prestadoras de Servicios de Salud - IPS` is baked; the
 * excluded classes and their counts go into the ingest note so the filter is
 * visible and reversible rather than a silent narrowing.
 *
 * Run: `bun run scripts/colombia/ingest-facilities.ts [--refresh] [--restamp]`
 */

import type { HealthFacility, School } from "../../src/lib/colombia-real-data";
import {
  AFFECTED_DEPTS,
  AFFECTED_DEPT_CODES,
  num,
  socrataPaged,
  titleCase,
  upsertCitations,
  writeBaked,
  type IngestOutcome,
} from "./lib/ingest-lib";

const REPS_DATASET = "c36g-9fc2";
const SEDES_DATASET = "x5ay-984n";

/** The REPS provider class that corresponds to an actual health facility. */
const IPS_CLASS = "Instituciones Prestadoras de Servicios de Salud - IPS";

/**
 * Filter on the DIVIPOLA code prefix, never on the department name.
 *
 * REPS spells department names inconsistently ("Valle del cauca" alongside
 * "Valle del Cauca" elsewhere in the portal), so a name filter silently drops
 * rows. The 5-digit municipality code is canonical.
 */
function deptPrefixFilter(column: string): string {
  return AFFECTED_DEPT_CODES.map((code) => `starts_with(${column}, '${code}')`).join(" OR ");
}

interface RepsRow {
  codigoprestador: string;
  nombreprestador: string;
  codigohabilitacionsede: string;
  nombresede: string;
  naturalezajuridica?: string;
  ese?: string;
  municipiosede: string;
  departamentodededesc?: string;
  municipiosededesc?: string;
  direcci_nsede?: string;
  claseprestador?: string;
  fecha_corte_reps?: string;
}

interface SedeRow {
  a_o: string;
  departamento: string;
  cod_dane_municipio: string;
  municipio: string;
  codigo_dane: string;
  nombre_establecimiento: string;
  sede_id?: string;
  codigo_dane_sede: string;
  nombre_sede: string;
  zona?: string;
  principal?: string;
  total_matricula?: string;
  coordenada_x_sede?: string;
  coordenada_y_sede?: string;
}

/**
 * Parse a registry coordinate, rejecting the zeros and out-of-range values both
 * directories carry for sites that were never geolocated.
 */
function geo(value: string | undefined, kind: "lat" | "lng"): number | null {
  const n = num(value);
  if (n === null || n === 0) return null;
  const limit = kind === "lat" ? 15 : 90;
  return Math.abs(n) <= limit ? n : null;
}

async function ingestHealth(): Promise<void> {
  const reps = await socrataPaged<RepsRow>(
    REPS_DATASET,
    { $where: `(${deptPrefixFilter("municipiosede")})`, $order: "codigohabilitacionsede" },
    { label: "reps", pageSize: 20_000, max: 60_000 },
  );

  if (!reps.ok) {
    await writeBaked("health-facilities.json", "facilities", [], {
      source_note: "Registro Especial de Prestadores de Servicios de Salud (REPS), MinSalud. Consulta fallida.",
      citations: ["col-minsalud-reps"],
      ingest: {
        status: "unavailable",
        endpoints: [reps.url],
        retrieved_at: new Date().toISOString(),
        note: `datos.gov.co no respondió para ${REPS_DATASET}: ${reps.reason}`,
      },
    });
    return;
  }

  const byClass = new Map<string, number>();
  for (const row of reps.data) {
    const cls = row.claseprestador ?? "sin clase";
    byClass.set(cls, (byClass.get(cls) ?? 0) + 1);
  }

  const facilities: HealthFacility[] = reps.data
    .filter((row) => row.claseprestador === IPS_CLASS)
    .map((row): HealthFacility => {
      const deptCode = row.municipiosede.slice(0, 2);
      return {
        sede_code: row.codigohabilitacionsede,
        provider_code: row.codigoprestador,
        provider_name: titleCase(row.nombreprestador),
        sede_name: titleCase(row.nombresede),
        dept_code: deptCode,
        dept_name: AFFECTED_DEPTS[deptCode] ?? (row.departamentodededesc ?? ""),
        municipality_code: row.municipiosede,
        municipality: titleCase(row.municipiosededesc ?? ""),
        legal_nature: row.naturalezajuridica,
        is_public_ese: (row.ese ?? "").toUpperCase() === "SI",
        provider_class: row.claseprestador,
        address: row.direcci_nsede,
        // "Fecha corte REPS: Mar 12 2026  3:11PM" → keep just the date part.
        registry_cutoff: row.fecha_corte_reps?.replace(/^Fecha corte REPS:\s*/i, "").trim(),
      };
    })
    .sort((a, b) => a.sede_code.localeCompare(b.sede_code));

  const excluded = [...byClass.entries()]
    .filter(([cls]) => cls !== IPS_CLASS)
    .sort((a, b) => b[1] - a[1])
    .map(([cls, n]) => `${cls} (${n})`)
    .join("; ");

  const publicCount = facilities.filter((f) => f.is_public_ese).length;
  const municipalities = new Set(facilities.map((f) => f.municipality_code)).size;

  const outcome: IngestOutcome = {
    status: "live",
    endpoints: [reps.url],
    retrieved_at: new Date().toISOString(),
    note:
      `${facilities.length} sedes IPS habilitadas en ${municipalities} municipios de los 5 departamentos ` +
      `(${publicCount} son ESE públicas), de ${reps.data.length} sedes REPS totales. ` +
      `Excluidas por no ser centros de salud: ${excluded}. ` +
      `Corte del registro: ${facilities[0]?.registry_cutoff ?? "n/d"}. ` +
      "Es el universo contra el que se reconcilian los 179 centros de salud afectados; el REPS no marca daños.",
  };

  await writeBaked("health-facilities.json", "facilities", facilities, {
    source_note:
      "Registro Especial de Prestadores de Servicios de Salud (REPS) de MinSalud, filtrado a los 5 departamentos por código DIVIPOLA de la sede y a la clase «Instituciones Prestadoras — IPS». Cuenta sedes, no instituciones: el daño ocurre en sedes. El registro no contiene información de afectación.",
    citations: ["col-minsalud-reps"],
    ingest: outcome,
  });

  await upsertCitations([
    {
      id: "col-minsalud-reps",
      source: "MinSalud · Ministerio de Salud y Protección Social",
      title: "Registro Especial de Prestadores y Sedes de Servicios de Salud — REPS (datos.gov.co)",
      url: `https://www.datos.gov.co/d/${REPS_DATASET}`,
      year: 2026,
      retrieved_at: new Date().toISOString().slice(0, 10),
      license: "Datos Abiertos Colombia · Ley 1712 de 2014 (uso libre con atribución)",
      covers: ["real/health-facilities.json"],
      note: `Universo de sedes habilitadas, corte ${facilities[0]?.registry_cutoff ?? "según publicación"}. Es un registro de habilitación, no de afectación: sirve de denominador, nunca de conteo de daños.`,
    },
  ]);

  console.log(`[facilities] salud: ${facilities.length} sedes IPS`);
}

async function ingestSchools(): Promise<void> {
  const sedes = await socrataPaged<SedeRow>(
    SEDES_DATASET,
    { $where: `(${deptPrefixFilter("cod_dane_municipio")})`, $order: "codigo_dane_sede" },
    { label: "men-sedes", pageSize: 20_000, max: 60_000 },
  );

  if (!sedes.ok) {
    await writeBaked("schools.json", "schools", [], {
      source_note: "Directorio nacional de sedes educativas, MinEducación. Consulta fallida.",
      citations: ["col-men-sedes-educativas"],
      ingest: {
        status: "unavailable",
        endpoints: [sedes.url],
        retrieved_at: new Date().toISOString(),
        note: `datos.gov.co no respondió para ${SEDES_DATASET}: ${sedes.reason}`,
      },
    });
    return;
  }

  const schools: School[] = sedes.data
    .map((row): School => {
      const deptCode = row.cod_dane_municipio.slice(0, 2);
      return {
        sede_code: row.codigo_dane_sede,
        sede_name: titleCase(row.nombre_sede ?? ""),
        est_code: row.codigo_dane,
        est_name: titleCase(row.nombre_establecimiento ?? ""),
        dept_code: deptCode,
        dept_name: AFFECTED_DEPTS[deptCode] ?? titleCase(row.departamento ?? ""),
        municipality_code: row.cod_dane_municipio,
        municipality: titleCase(row.municipio ?? ""),
        zone: row.zona?.toUpperCase(),
        is_main_site: (row.principal ?? "").toUpperCase().startsWith("S"),
        enrolment: num(row.total_matricula),
        year: row.a_o ?? null,
        lat: geo(row.coordenada_y_sede, "lat"),
        lng: geo(row.coordenada_x_sede, "lng"),
      };
    })
    .sort((a, b) => a.sede_code.localeCompare(b.sede_code));

  const rural = schools.filter((s) => s.zone === "RURAL").length;
  const urban = schools.filter((s) => s.zone === "URBANA").length;
  const enrolment = schools.reduce((sum, s) => sum + (s.enrolment ?? 0), 0);
  const year = schools[0]?.year ?? "n/d";
  const geolocated = schools.filter((s) => s.lat !== null && s.lng !== null).length;

  const outcome: IngestOutcome = {
    status: "live",
    endpoints: [sedes.url],
    retrieved_at: new Date().toISOString(),
    note:
      `${schools.length} sedes educativas en los 5 departamentos, año de referencia ${year}: ` +
      `${urban} urbanas, ${rural} rurales, ${enrolment.toLocaleString("es-CO")} matriculados, ${geolocated} geolocalizadas. ` +
      `El directorio nacional publicado solo llega a ${year}, así que las 1.819 sedes afectadas se reconcilian contra un universo desactualizado: ` +
      "sirve para ubicar y dimensionar, no para afirmar que una sede concreta seguía abierta en 2026.",
  };

  await writeBaked("schools.json", "schools", schools, {
    source_note:
      "Directorio nacional de sedes educativas de preescolar, básica y media (MinEducación), filtrado a los 5 departamentos por código DIVIPOLA. Cuenta sedes, no establecimientos. El campo `zone` es la única señal urbano/rural real disponible a nivel de sede.",
    citations: ["col-men-sedes-educativas"],
    ingest: outcome,
  });

  await upsertCitations([
    {
      id: "col-men-sedes-educativas",
      source: "MinEducación · Ministerio de Educación Nacional",
      title: "Sedes educativas de preescolar, básica y media (datos.gov.co)",
      url: `https://www.datos.gov.co/d/${SEDES_DATASET}`,
      year: 2026,
      retrieved_at: new Date().toISOString().slice(0, 10),
      license: "Datos Abiertos Colombia · Ley 1712 de 2014 (uso libre con atribución)",
      covers: ["real/schools.json"],
      note: `Año de referencia de los registros: ${year}. El portal republica el conjunto sin actualizar la vigencia, de modo que el universo de sedes está desfasado respecto de 2026 — caveat obligatorio en cualquier reconciliación.`,
    },
  ]);

  console.log(`[facilities] educación: ${schools.length} sedes (${year})`);
}

console.log("[facilities] MinSalud REPS + MinEducación, 5 departamentos");
await ingestHealth();
await ingestSchools();
