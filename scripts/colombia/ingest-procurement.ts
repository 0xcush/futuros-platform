/**
 * ingest-procurement.ts — live public contracting in the emergency window.
 *
 * The Fondo Milagro's promise is that "cada peso girado quedará expuesto". The
 * only way that promise is checkable from outside government is SECOP II, where
 * every process a public entity opens is published. This script bakes every
 * process the five affected departments published from the day of the
 * earthquake onward.
 *
 * ## What to watch in this file
 *
 * `is_urgencia_manifiesta` marks the emergency-contracting exception — the
 * mechanism that lets an entity skip competitive tendering when a disaster
 * makes it impossible to wait. It is legitimate and it is also where
 * disaster money goes missing, so counting it from day one is the oversight
 * baseline: a low number now, checked weekly, is what makes a later spike
 * legible rather than invisible.
 *
 * ## The fallback rule
 *
 * If the emergency window returns nothing usable, the script re-runs the same
 * query over a comparable pre-event window, bakes that, and marks the file
 * `fallback_window`. The rows are then real but not about this emergency, and
 * `isEventTruth()` returns false for them — the pipeline is proven without a
 * single fabricated row. The MANIFEST names the substitution.
 *
 * Run: `bun run scripts/colombia/ingest-procurement.ts [--refresh] [--restamp]`
 */

import type { ProcurementProcess } from "../../src/lib/colombia-real-data";
import {
  AFFECTED_DEPTS,
  EVENT_DATE,
  num,
  soqlIn,
  socrataPaged,
  upsertCitations,
  writeBaked,
  type IngestOutcome,
} from "./lib/ingest-lib";

const SECOP_DATASET = "p6dx-8zbt";

/**
 * SECOP records the entity's department as a name, not a DIVIPOLA code, so
 * this list has to match its spelling exactly — verified against the portal's
 * own `$group=departamento_entidad` output rather than assumed.
 */
const SECOP_DEPT_NAMES = Object.values(AFFECTED_DEPTS);

/** The emergency window: from the moment of the earthquake, open-ended. */
const EVENT_FROM = `${EVENT_DATE}T00:00:00`;

/**
 * Comparable pre-event window, used only if the emergency window is empty.
 *
 * Same length and same season as the elapsed emergency window, one month
 * earlier — close enough that process volumes are comparable, far enough that
 * nothing in it can be mistaken for a response to the earthquake.
 */
const FALLBACK_FROM = "2026-07-10T00:00:00";
const FALLBACK_TO = EVENT_FROM;

interface SecopRow {
  id_del_proceso: string;
  referencia_del_proceso?: string;
  entidad: string;
  nit_entidad?: string;
  departamento_entidad: string;
  ciudad_entidad?: string;
  ordenentidad?: string;
  nombre_del_procedimiento?: string;
  descripci_n_del_procedimiento?: string;
  fase?: string;
  fecha_de_publicacion_del: string;
  precio_base?: string;
  modalidad_de_contratacion?: string;
  justificaci_n_modalidad_de?: string;
  estado_del_procedimiento?: string;
  adjudicado?: string;
  valor_total_adjudicacion?: string;
  nombre_del_proveedor?: string;
  nit_del_proveedor_adjudicado?: string;
  tipo_de_contrato?: string;
  /** Socrata's URL column type: either a bare string or `{ url, description }`. */
  urlproceso?: string | { url?: string };
}

/** Flatten SECOP's process link out of whichever of the two shapes it arrives in. */
function processUrl(value: SecopRow["urlproceso"]): string | undefined {
  const raw = typeof value === "string" ? value : value?.url;
  return raw?.match(/https?:\/\/\S+?(?=["'\s}]|$)/)?.[0];
}

/** Detects the emergency-contracting exception across SECOP's spelling drift. */
function isUrgencia(row: SecopRow): boolean {
  const haystack = `${row.justificaci_n_modalidad_de ?? ""} ${row.modalidad_de_contratacion ?? ""}`;
  return /urgencia\s+manifiesta/i.test(haystack);
}

function toProcess(row: SecopRow): ProcurementProcess {
  return {
    process_id: row.id_del_proceso,
    reference: row.referencia_del_proceso ?? "",
    entity: row.entidad,
    entity_nit: row.nit_entidad,
    dept_entity: row.departamento_entidad,
    city_entity: row.ciudad_entidad,
    entity_order: row.ordenentidad,
    procedure_name: row.nombre_del_procedimiento ?? "",
    description: row.descripci_n_del_procedimiento,
    phase: row.fase,
    published_at: row.fecha_de_publicacion_del,
    base_price_cop: num(row.precio_base),
    modality: row.modalidad_de_contratacion,
    justification: row.justificaci_n_modalidad_de,
    is_urgencia_manifiesta: isUrgencia(row),
    status: row.estado_del_procedimiento,
    awarded: (row.adjudicado ?? "").toUpperCase().startsWith("S"),
    award_value_cop: num(row.valor_total_adjudicacion),
    supplier: row.nombre_del_proveedor,
    supplier_nit: row.nit_del_proveedor_adjudicado,
    contract_type: row.tipo_de_contrato,
    url: processUrl(row.urlproceso),
  };
}

async function query(from: string, to?: string) {
  const where =
    `departamento_entidad in ${soqlIn(SECOP_DEPT_NAMES)}` +
    ` AND fecha_de_publicacion_del >= '${from}'` +
    (to ? ` AND fecha_de_publicacion_del < '${to}'` : "");
  return socrataPaged<SecopRow>(
    SECOP_DATASET,
    { $where: where, $order: "fecha_de_publicacion_del DESC" },
    { label: "secop2", pageSize: 20_000, max: 60_000 },
  );
}

async function main(): Promise<void> {
  console.log("[procurement] SECOP II, 5 departamentos, desde el sismo");
  const endpoints: string[] = [];

  const live = await query(EVENT_FROM);
  endpoints.push(live.url);

  if (!live.ok) {
    await writeBaked("procurement.json", "processes", [], {
      source_note: "SECOP II — Procesos de Contratación (Colombia Compra Eficiente). Consulta fallida.",
      citations: ["col-secop-ii-procesos"],
      ingest: {
        status: "unavailable",
        endpoints,
        retrieved_at: new Date().toISOString(),
        note: `datos.gov.co no respondió para ${SECOP_DATASET}: ${live.reason}`,
      },
    });
    return;
  }

  let rows = live.data;
  let status: IngestOutcome["status"] = rows.length > 0 ? "live" : "live_empty";
  let windowNote =
    `Ventana de emergencia: procesos publicados desde ${EVENT_DATE} por entidades de ` +
    `${SECOP_DEPT_NAMES.join(", ")}.`;

  if (rows.length === 0) {
    // Nothing yet in the emergency window. Prove the pipeline on a comparable
    // pre-event window and say so loudly enough that no surface can mistake it.
    const fallback = await query(FALLBACK_FROM, FALLBACK_TO);
    endpoints.push(fallback.url);
    if (fallback.ok && fallback.data.length > 0) {
      rows = fallback.data;
      status = "fallback_window";
      windowNote =
        `SUSTITUCIÓN DE VENTANA: la consulta de emergencia (desde ${EVENT_DATE}) devolvió cero procesos, ` +
        `así que se horneó la misma consulta sobre ${FALLBACK_FROM.slice(0, 10)}–${FALLBACK_TO.slice(0, 10)}, ` +
        "anterior al sismo. Estas filas son reales pero NO son contratación de emergencia: no contarlas como respuesta al desastre.";
    }
  }

  const processes = rows.map(toProcess).sort((a, b) => b.published_at.localeCompare(a.published_at));

  const urgencia = processes.filter((p) => p.is_urgencia_manifiesta);
  const awarded = processes.filter((p) => p.awarded);
  const baseTotal = processes.reduce((sum, p) => sum + (p.base_price_cop ?? 0), 0);
  const awardTotal = processes.reduce((sum, p) => sum + (p.award_value_cop ?? 0), 0);
  const byDept = SECOP_DEPT_NAMES.map(
    (d) => `${d}: ${processes.filter((p) => p.dept_entity === d).length}`,
  ).join("; ");

  const outcome: IngestOutcome = {
    status,
    endpoints,
    retrieved_at: new Date().toISOString(),
    note:
      `${processes.length} procesos (${byDept}). ` +
      `${urgencia.length} por urgencia manifiesta — la excepción de contratación de emergencia, ` +
      "que es la cifra a vigilar semana a semana. " +
      `${awarded.length} adjudicados. Presupuesto base agregado ${Math.round(baseTotal).toLocaleString("es-CO")} COP; ` +
      `adjudicado ${Math.round(awardTotal).toLocaleString("es-CO")} COP. ` +
      windowNote,
  };

  await writeBaked("procurement.json", "processes", processes, {
    source_note:
      "SECOP II — Procesos de Contratación, publicado por Colombia Compra Eficiente en datos.gov.co. Filtro por departamento de la entidad contratante (SECOP no expone el DIVIPOLA del proceso) y por fecha de publicación. `is_urgencia_manifiesta` marca la excepción de contratación de emergencia.",
    citations: ["col-secop-ii-procesos"],
    ingest: outcome,
  });

  await upsertCitations([
    {
      id: "col-secop-ii-procesos",
      source: "Colombia Compra Eficiente · Agencia Nacional de Contratación Pública",
      title: "SECOP II — Procesos de Contratación (datos.gov.co)",
      url: `https://www.datos.gov.co/d/${SECOP_DATASET}`,
      year: 2026,
      retrieved_at: new Date().toISOString().slice(0, 10),
      license: "Datos Abiertos Colombia · Ley 1712 de 2014 (uso libre con atribución)",
      covers: ["real/procurement.json"],
      note:
        `Consulta SoQL por departamento de la entidad y fecha de publicación ≥ ${EVENT_DATE}. ` +
        "El conjunto se alimenta de la plataforma transaccional, de modo que un proceso aparece con horas de rezago y su estado cambia después de publicado: una corrida es una foto, no un cierre.",
    },
  ]);

  console.log(
    `[procurement] ${processes.length} procesos, ${urgencia.length} urgencia manifiesta, status=${status}`,
  );
}

await main();
