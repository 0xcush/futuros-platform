/**
 * ingest-services.ts — the infrastructure restoration board's data layer.
 *
 * Restoration status after the sismo is scattered across bulletins, speeches
 * and press: no institution publishes a consolidated, machine-readable board.
 * This script does three things, in order:
 *
 *   1. **Probes the live institutional portals every run** — INVIAS (road
 *      network status), Aerocivil, MinTIC and CRC — caching whatever they
 *      return and recording, per source, whether anything event-relevant came
 *      back. On the first bake INVIAS answered 403 (WAF) while Aerocivil and
 *      MinTIC portals were reachable **and carried real event bulletins**.
 *
 *   2. **Fetches and verifies the event bulletins found by the probe.** The
 *      Aerocivil communiqués 4617/4618/4619 (10–11 Aug) give the airport-by-
 *      airport operational status; MinTIC's noticia 440209 records the
 *      sectoral contingency plan. Their prose is transcribed into rows below,
 *      and each run re-fetches the bulletin and greps for the load-bearing
 *      phrase: if a bulletin stops matching, the run flags it in ingest.note
 *      instead of silently shipping a stale transcription.
 *
 *   3. **Bakes the remaining curated facts that have citations** — the
 *      2026-08-12 presidential address (203 vías, 44 acueductos), the UNGRD
 *      counts of 12 Aug (mobile network 46.1% of base stations down at peak;
 *      Risaralda 77%), MinTIC's emergency measures, the Starlink announcement,
 *      and the verified press compilation in the adle-research dossier.
 *
 * **What is NOT here:** per-department base-station percentages beyond
 * Risaralda, and the Buga–Buenaventura / Cali–Loboguerrero closure statuses,
 * have circulated in crisis-room chatter but have no citable source reachable
 * from this host. Those assets are baked with `status: "sin_datos"` and no
 * figure — an honest hole beats an invented number, and the board displays
 * the share of holes as its headline metric.
 *
 * Run: `bun run scripts/colombia/ingest-services.ts [--refresh] [--restamp]`
 */

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { ServiceStatusEntry } from "../../src/components/colombia/servicios/services";
import {
  CACHE_DIR,
  REFRESH,
  upsertCitations,
  writeBaked,
  type IngestOutcome,
} from "./lib/ingest-lib";

/* ─── Citation ids ───────────────────────────────────────────────────────── */

/** Existing id, owned by ingest-situation-reports — referenced, never upserted here. */
const CITE_ALOCUCION = "col-adle-alocucion-2026-08-12";
const CITE_UNGRD_CONTEO = "col-ungrd-conteo-2026-08-12";
const CITE_PRENSA = "col-prensa-servicios-2026-08";
const CITE_MINTIC = "col-mintic-medidas-2026-08";
const CITE_MINTIC_PLAN = "col-mintic-contingencia-440209";
const CITE_STARLINK = "col-starlink-gratuito-2026-08-11";
const CITE_INVIAS = "col-invias-red-vial";
const CITE_AERO_NOTAM = "col-aerocivil-estado-aeropuertos";
const CITE_AERO_4617 = "col-aerocivil-boletin-4617";
const CITE_AERO_4618 = "col-aerocivil-boletin-4618";
const CITE_AERO_4619 = "col-aerocivil-boletin-4619";

/* ─── Live sources ───────────────────────────────────────────────────────── */

const AERO_4617 =
  "https://www.aerocivil.gov.co/publicaciones/4617/aeronautica-civil-entrega-informacion-preliminar-en-aeropuertos-del-pais-tras-terremoto/";
const AERO_4618 =
  "https://www.aerocivil.gov.co/publicaciones/4618/aeropuerto-internacional-alfonso-bonilla-aragon-opera-con-normalidad-tras-la-recuperacion-del-fluido-electrico/";
const AERO_4619 =
  "https://www.aerocivil.gov.co/publicaciones/4619/aeronautica-civil-informa-reapertura-gradual-y-estado-operacional-de-los-aeropuertos-del-pais-tras-evaluaciones-por-sismo/";
const MINTIC_440209 =
  "https://www.mintic.gov.co/portal/inicio/Sala-de-prensa/Noticias/440209:MinTIC-activa-Plan-de-Contingencia-Sectorial-tras-terremoto-registrado-en-Colombia";

/**
 * Portal probes: reachability + whether the portal surfaces event content.
 * All HTML, none an API — a probe records the gap, it never invents a row.
 */
const PORTAL_PROBES: Array<{ id: string; label: string; url: string }> = [
  {
    id: "invias-estado-red",
    label: "INVIAS · estado de la red vial",
    url: "https://www.invias.gov.co/index.php/seguimiento-inversion/estado-de-la-red-vial",
  },
  { id: "invias-home", label: "INVIAS · portal", url: "https://www.invias.gov.co/" },
  { id: "aerocivil-home", label: "Aerocivil · portal", url: "https://www.aerocivil.gov.co/" },
  {
    id: "mintic-prensa",
    label: "MinTIC · sala de prensa",
    url: "https://www.mintic.gov.co/portal/inicio/Sala-de-prensa/Noticias/",
  },
  { id: "crc-home", label: "CRC · portal", url: "https://www.crcom.gov.co/es" },
];

/**
 * Event bulletins transcribed into rows below. Each carries the load-bearing
 * phrase a re-fetch must still contain for the transcription to stand.
 */
const BULLETIN_CHECKS: Array<{ id: string; label: string; url: string; mustContain: RegExp }> = [
  {
    id: "aero-4617",
    label: "Aerocivil boletín 4617 (10 ago)",
    url: AERO_4617,
    mustContain: /suspendidas las operaciones a[ée]reas comerciales en los aeropuertos de Pereira, Manizales, Armenia, Cartago y Buenaventura/i,
  },
  {
    id: "aero-4618",
    label: "Aerocivil boletín 4618 (10 ago)",
    url: AERO_4618,
    mustContain: /Alfonso Bonilla Arag[óo]n opera con normalidad tras la recuperaci[óo]n total del fluido el[ée]ctrico/i,
  },
  {
    id: "aero-4619",
    label: "Aerocivil boletín 4619 (11 ago)",
    url: AERO_4619,
    mustContain: /reapertura gradual/i,
  },
  {
    id: "mintic-440209",
    label: "MinTIC noticia 440209 (10 ago)",
    url: MINTIC_440209,
    mustContain: /Plan de Contingencia Sectorial/i,
  },
];

/** Keywords that mark a fetched portal page as event-relevant. */
const EVENT_RE = /sismo|terremoto/i;

/**
 * Decode the HTML entities the gov portals use for accents, so a phrase check
 * can be written in plain Spanish instead of entity soup.
 */
function decodeEntities(html: string): string {
  const map: Record<string, string> = {
    "&aacute;": "á", "&eacute;": "é", "&iacute;": "í", "&oacute;": "ó", "&uacute;": "ú",
    "&Aacute;": "Á", "&Eacute;": "É", "&Iacute;": "Í", "&Oacute;": "Ó", "&Uacute;": "Ú",
    "&ntilde;": "ñ", "&Ntilde;": "Ñ", "&uuml;": "ü", "&nbsp;": " ", "&amp;": "&",
    "&quot;": '"', "&laquo;": "«", "&raquo;": "»",
  };
  return html.replace(/&[a-zA-Z]+;/g, (e) => map[e] ?? e);
}

type ProbeOutcome =
  | { id: string; label: string; ok: true; eventRelevant: boolean }
  | { id: string; label: string; ok: false; reason: string };

/**
 * GET an HTML page through the same disk cache the JSON fetches use.
 * Kept local to this script: ingest-lib's fetchJson is JSON-only and shared.
 */
async function fetchText(url: string, label: string): Promise<{ ok: true; body: string } | { ok: false; reason: string }> {
  const cacheFile = path.join(CACHE_DIR, `${createHash("sha1").update(url).digest("hex").slice(0, 20)}.html`);
  if (!REFRESH) {
    try {
      const body = await fs.readFile(cacheFile, "utf8");
      console.log(`  [cache] ${label}`);
      return { ok: true, body };
    } catch {
      /* miss — network */
    }
  }
  let lastReason = "unknown";
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { accept: "text/html", "user-agent": "futuros-odisea/1.5 (colombia crisis suite)" },
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) {
        lastReason = `HTTP ${res.status} ${res.statusText}`;
        if (res.status >= 400 && res.status < 500 && res.status !== 429) break;
      } else {
        const body = await res.text();
        await fs.mkdir(CACHE_DIR, { recursive: true });
        await fs.writeFile(cacheFile, body, "utf8");
        console.log(`  [live]  ${label}`);
        return { ok: true, body };
      }
    } catch (err) {
      lastReason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    }
    if (attempt === 1) await new Promise((r) => setTimeout(r, 1500));
  }
  console.warn(`  [DOWN]  ${label} → ${lastReason}`);
  return { ok: false, reason: lastReason };
}

/** Stable one-liner per outcome, for ingest.note. Volatile detail stays in the cache. */
function probeLine(p: ProbeOutcome): string {
  if (!p.ok) return `${p.label}: no alcanzable (${p.reason.split(" — ")[0]})`;
  return p.eventRelevant
    ? `${p.label}: alcanzable, con contenido del evento`
    : `${p.label}: alcanzable, sin boletín del evento`;
}

/* ─── Curated board ──────────────────────────────────────────────────────── */

/**
 * Cited rows trace to: the Aerocivil bulletins 4617/4618/4619 and MinTIC
 * noticia 440209 (fetched live, cached, re-verified each run), the 2026-08-12
 * presidential address already baked in situation-reports.json, the UNGRD
 * official counts of 12 Aug, and the verified press compilation of the
 * adle-research dossier (col/research-adle-gobierno.md — sections 2.1,
 * "Damage by locality", "The four simultaneous official counts",
 * "Operational response", "Chocó package"). `sin_datos` rows are exactly
 * that: no figure, no citation, a note saying why.
 */
const BOARD: ServiceStatusEntry[] = [
  /* ── Energía ── */
  {
    id: "energia-pereira",
    sector: "energia",
    name: "Pereira · red eléctrica",
    scope: "municipio",
    status: "parcial",
    pct: 70,
    pct_kind: "restaurado",
    note_es: "Restauración reportada por prensa al 13 de agosto, en paralelo con el toque de queda y la restricción vehicular.",
    as_of: "2026-08-13",
    citations: [CITE_PRENSA],
  },
  {
    id: "energia-choco",
    sector: "energia",
    name: "Chocó · Quibdó y zona del epicentro",
    scope: "departamento",
    status: "critico",
    note_es: "El paquete Chocó del 13 de agosto incluye combustible para los generadores del hospital y reparación de líneas eléctricas: el suministro depende de generación de respaldo.",
    as_of: "2026-08-13",
    citations: [CITE_PRENSA],
  },
  {
    id: "energia-skcl-terminal",
    sector: "energia",
    name: "Cali · suministro del aeropuerto Bonilla Aragón",
    scope: "municipio",
    status: "restaurado",
    note_es: "Recuperación total del fluido eléctrico de la terminal el mismo 10 de agosto, tras intermitencias y daños en el sistema principal de suministro.",
    as_of: "2026-08-10",
    citations: [CITE_AERO_4618],
  },
  {
    id: "energia-resto",
    sector: "energia",
    name: "Resto de la zona afectada",
    scope: "nacional",
    status: "sin_datos",
    note_es: "Sin cifra citable de restauración eléctrica fuera de Pereira, Chocó y el caso puntual del aeropuerto de Cali. Ni XM ni las electrificadoras publicaron un corte consultable.",
    as_of: null,
    citations: [],
  },

  /* ── Telecom ── */
  {
    id: "telecom-nacional",
    sector: "telecom",
    name: "Red móvil · zona afectada",
    scope: "nacional",
    status: "parcial",
    pct: 46.1,
    pct_kind: "afectado_pico",
    note_es: "46,1 % de las estaciones base fuera de servicio en el pico, según el conteo oficial del 12 de agosto. Es la afectación máxima, no el estado actual: el avance de restauración no tiene fuente citable.",
    as_of: "2026-08-12",
    citations: [CITE_UNGRD_CONTEO],
  },
  {
    id: "telecom-risaralda",
    sector: "telecom",
    name: "Risaralda",
    scope: "departamento",
    status: "critico",
    pct: 77,
    pct_kind: "afectado_pico",
    note_es: "El departamento con mayor caída de estaciones base en el pico. Único desglose departamental presente en el conteo del 12 de agosto.",
    as_of: "2026-08-12",
    citations: [CITE_UNGRD_CONTEO],
  },
  {
    id: "telecom-valle",
    sector: "telecom",
    name: "Valle del Cauca",
    scope: "departamento",
    status: "sin_datos",
    note_es: "El conteo oficial del 12 de agosto solo desglosó Risaralda; sin cifra departamental citable en el corpus verificado ni en los boletines de MinTIC alcanzados.",
    as_of: null,
    citations: [],
  },
  {
    id: "telecom-quindio",
    sector: "telecom",
    name: "Quindío",
    scope: "departamento",
    status: "sin_datos",
    note_es: "Sin cifra departamental citable; ver telecom-valle.",
    as_of: null,
    citations: [],
  },
  {
    id: "telecom-cauca",
    sector: "telecom",
    name: "Cauca",
    scope: "departamento",
    status: "sin_datos",
    note_es: "Sin cifra departamental citable; ver telecom-valle.",
    as_of: null,
    citations: [],
  },
  {
    id: "telecom-caldas",
    sector: "telecom",
    name: "Caldas",
    scope: "departamento",
    status: "sin_datos",
    note_es: "Sin cifra departamental citable; ver telecom-valle.",
    as_of: null,
    citations: [],
  },
  {
    id: "telecom-choco",
    sector: "telecom",
    name: "Chocó",
    scope: "departamento",
    status: "sin_datos",
    note_es: "Sin cifra departamental citable. La prensa reporta al corregimiento La Italia (~3.000 habitantes) incomunicado por días, sin porcentaje de red.",
    as_of: null,
    citations: [],
  },

  /* ── Vías ── */
  {
    id: "vias-nacional",
    sector: "vias",
    name: "Red vial · balance oficial",
    scope: "nacional",
    status: "parcial",
    stat_value: 203,
    stat_label_es: "vías afectadas",
    note_es: "Balance de la alocución del 12 de agosto: 203 vías afectadas, 20 puentes vehiculares y 1 peatonal. INVIAS respondió 403 desde este host y no publicó un estado de red consultable del evento.",
    as_of: "2026-08-12",
    citations: [CITE_ALOCUCION],
  },
  {
    id: "vias-sjpalmar",
    sector: "vias",
    name: "Acceso a San José del Palmar (epicentro)",
    scope: "corredor",
    status: "critico",
    note_es: "Vía cortada por más de 24 derrumbes; el helicóptero es el único acceso viable al epicentro según la respuesta operacional.",
    as_of: "2026-08-13",
    citations: [CITE_PRENSA],
  },
  {
    id: "vias-puerto-buenaventura",
    sector: "vias",
    name: "Puerto de Buenaventura",
    scope: "puerto",
    status: "critico",
    note_es: "Operaciones portuarias suspendidas según la prensa compilada. Nodo de salida del comercio exterior del suroccidente.",
    as_of: "2026-08-13",
    citations: [CITE_PRENSA],
  },
  {
    id: "vias-buga-buenaventura",
    sector: "vias",
    name: "Corredor Buga – Buenaventura",
    scope: "corredor",
    status: "sin_datos",
    note_es: "Cierre total reportado en la sala de crisis, sin fuente citable alcanzable desde este host. INVIAS consultado (HTTP 403) sin boletín del evento.",
    as_of: null,
    citations: [],
  },
  {
    id: "vias-cali-loboguerrero",
    sector: "vias",
    name: "Corredor Cali – Loboguerrero",
    scope: "corredor",
    status: "sin_datos",
    note_es: "Cierre total reportado en la sala de crisis, sin fuente citable alcanzable desde este host. INVIAS consultado (HTTP 403) sin boletín del evento.",
    as_of: null,
    citations: [],
  },

  /* ── Aeropuertos ── */
  {
    id: "aero-nacional",
    sector: "aeropuertos",
    name: "Aeropuertos · balance",
    scope: "nacional",
    status: "parcial",
    stat_value: 5,
    stat_label_es: "aeropuertos afectados (alocución)",
    note_es: "La alocución del 12 de agosto contó 5 aeropuertos afectados; la prensa compilada llega a entre 7 y 10; el boletín 4617 de Aerocivil suspendió inicialmente las operaciones comerciales en 5 terminales. Cada conteo se conserva tal como lo publica su fuente.",
    as_of: "2026-08-12",
    citations: [CITE_ALOCUCION, CITE_PRENSA, CITE_AERO_4617],
  },
  {
    id: "aero-skcl",
    sector: "aeropuertos",
    name: "Cali · Alfonso Bonilla Aragón",
    scope: "aeropuerto",
    icao: "SKCL",
    status: "restaurado",
    note_es: "Reanudó operaciones comerciales el mismo 10 de agosto tras la recuperación total del fluido eléctrico; el balance del 11 de agosto lo confirma «con total normalidad, sin novedades ni afectaciones». Además opera como centro del puente aéreo humanitario según la alocución del 12 de agosto.",
    as_of: "2026-08-11",
    citations: [CITE_AERO_4618, CITE_AERO_4619, CITE_ALOCUCION],
  },
  {
    id: "aero-skpe",
    sector: "aeropuertos",
    name: "Pereira · Matecaña",
    scope: "aeropuerto",
    icao: "SKPE",
    status: "critico",
    note_es: "Operación comercial suspendida: solo vuelos de Estado, atención médica, SAR y ayuda humanitaria, por fisuras en la pista, desconexión de los sistemas de comunicaciones ATS y evaluación estructural de la torre (NOTAM ampliado). La prensa reporta además 3 personas muertas por el colapso de un cielorraso en el terminal.",
    as_of: "2026-08-11",
    citations: [CITE_AERO_4619, CITE_PRENSA],
  },
  {
    id: "aero-skar",
    sector: "aeropuertos",
    name: "Armenia · El Edén",
    scope: "aeropuerto",
    icao: "SKAR",
    status: "parcial",
    note_es: "Reanudó el servicio comercial como aeropuerto controlado; temporalmente no disponible como aeropuerto alterno por las condiciones físicas de la terminal. La prensa compilada reporta daños en pista y torre.",
    as_of: "2026-08-11",
    citations: [CITE_AERO_4619, CITE_PRENSA],
  },
  {
    id: "aero-skmz",
    sector: "aeropuertos",
    name: "Manizales · La Nubia",
    scope: "aeropuerto",
    icao: "SKMZ",
    status: "parcial",
    note_es: "Habilitado para operaciones comerciales como aeropuerto no controlado mientras se repara la torre de control (fisuras y ruptura de vidrios); área de movimiento y pista en perfectas condiciones según la inspección.",
    as_of: "2026-08-11",
    citations: [CITE_AERO_4619],
  },
  {
    id: "aero-skui",
    sector: "aeropuertos",
    name: "Quibdó · El Caraño",
    scope: "aeropuerto",
    icao: "SKUI",
    status: "restaurado",
    note_es: "Retomó completamente sus operaciones comerciales como aeropuerto controlado, tras verificar el estado de sus instalaciones. Contrasta con la afectación reportada en la sala de crisis: prevalece el boletín oficial.",
    as_of: "2026-08-11",
    citations: [CITE_AERO_4619],
  },
  {
    id: "aero-skbu",
    sector: "aeropuertos",
    name: "Buenaventura · Gerardo Tovar López",
    scope: "aeropuerto",
    icao: "SKBU",
    status: "parcial",
    note_es: "Habilitado para operaciones comerciales como aeropuerto no controlado, tras la suspensión inicial del 10 de agosto.",
    as_of: "2026-08-11",
    citations: [CITE_AERO_4619, CITE_AERO_4617],
  },
  {
    id: "aero-cartago",
    sector: "aeropuertos",
    name: "Cartago · Santa Ana",
    scope: "aeropuerto",
    icao: "SKGO",
    status: "critico",
    note_es: "Opera como no controlado con uso exclusivo para aeronaves de Estado y servicios de emergencia o humanitarios; sin operación comercial.",
    as_of: "2026-08-11",
    citations: [CITE_AERO_4619],
  },
  {
    id: "aero-skpp",
    sector: "aeropuertos",
    name: "Popayán · Guillermo León Valencia",
    scope: "aeropuerto",
    icao: "SKPP",
    status: "critico",
    note_es: "Cierre temporal por ceniza del volcán Puracé — causa volcánica, no sísmica; se lista porque restringe la conectividad aérea de la zona afectada durante la emergencia.",
    as_of: "2026-08-11",
    citations: [CITE_AERO_4619],
  },
  {
    id: "aero-espacio-aereo",
    sector: "aeropuertos",
    name: "Espacio aéreo nacional · servicios ATS",
    scope: "servicio",
    status: "restaurado",
    note_es: "La Secretaría de Servicios a la Navegación Aérea confirma la operatividad plena del espacio aéreo nacional y la continuidad de los sistemas de comunicaciones, vigilancia, navegación y meteorología.",
    as_of: "2026-08-11",
    citations: [CITE_AERO_4619],
  },

  /* ── Acueductos ── */
  {
    id: "acueductos-nacional",
    sector: "acueductos",
    name: "Acueductos · balance oficial",
    scope: "nacional",
    status: "parcial",
    stat_value: 44,
    stat_label_es: "acueductos comprometidos",
    note_es: "44 acueductos comprometidos según la alocución del 12 de agosto. La Primera Dama reporta 120.000+ litros de agua distribuidos en botellas y carrotanques como suministro puente.",
    as_of: "2026-08-12",
    citations: [CITE_ALOCUCION],
  },
  {
    id: "acueductos-desglose",
    sector: "acueductos",
    name: "Desglose municipal",
    scope: "nacional",
    status: "sin_datos",
    note_es: "Ningún listado municipal de los 44 acueductos comprometidos es consultable: ni la UNGRD ni las empresas de servicios publicaron el detalle.",
    as_of: null,
    citations: [],
  },

  /* ── Conectividad de emergencia ── */
  {
    id: "conectividad-plan-mintic",
    sector: "conectividad_emergencia",
    name: "Plan de Contingencia Sectorial de MinTIC",
    scope: "servicio",
    status: "restaurado",
    note_es: "Activado el mismo 10 de agosto: el Centro de Monitoreo e Inspección hace seguimiento permanente al comportamiento de las redes y servicios de telecomunicaciones.",
    as_of: "2026-08-10",
    citations: [CITE_MINTIC_PLAN],
  },
  {
    id: "conectividad-starlink",
    sector: "conectividad_emergencia",
    name: "Starlink gratuito (5 departamentos)",
    scope: "servicio",
    status: "restaurado",
    note_es: "Servicio gratuito en Chocó, Caldas, Valle, Risaralda y Quindío hasta el 12 de septiembre de 2026. Anunciado por Elon Musk el 11 de agosto; no es un convenio estatal.",
    as_of: "2026-08-11",
    citations: [CITE_STARLINK],
  },
  {
    id: "conectividad-123",
    sector: "conectividad_emergencia",
    name: "Línea 123 sin saldo",
    scope: "servicio",
    status: "restaurado",
    note_es: "Marcación gratuita a la línea 123 sin necesidad de saldo, dentro de las medidas de emergencia de MinTIC.",
    as_of: "2026-08-13",
    citations: [CITE_MINTIC],
  },
  {
    id: "conectividad-mintic",
    sector: "conectividad_emergencia",
    name: "Llamadas gratuitas · priorización SMS · antenas Starlink",
    scope: "servicio",
    status: "restaurado",
    note_es: "Paquete de medidas de MinTIC: llamadas gratuitas, priorización de SMS y despliegue de antenas Starlink hacia Manizales y otras zonas.",
    as_of: "2026-08-13",
    citations: [CITE_MINTIC],
  },
  {
    id: "conectividad-radio",
    sector: "conectividad_emergencia",
    name: "Radio Nacional · relevo de mensajes familiares",
    scope: "servicio",
    status: "restaurado",
    note_es: "Relevo de mensajes familiares por WhatsApp a través de 74 frecuencias de radio: el canal apropiado donde la conectividad falló, en particular en Chocó.",
    as_of: "2026-08-13",
    citations: [CITE_PRENSA],
  },
];

/* ─── Main ───────────────────────────────────────────────────────────────── */

async function main(): Promise<void> {
  console.log("[services] tablero de restauración de servicios · sismo 2026");

  /* Portal probes. */
  const probes: ProbeOutcome[] = [];
  for (const s of PORTAL_PROBES) {
    const r = await fetchText(s.url, s.label);
    probes.push(
      r.ok
        ? { id: s.id, label: s.label, ok: true, eventRelevant: EVENT_RE.test(r.body) }
        : { id: s.id, label: s.label, ok: false, reason: r.reason },
    );
  }

  /* Bulletin re-verification. A transcription whose bulletin no longer matches
     its load-bearing phrase is flagged, never silently kept. */
  const verifications: string[] = [];
  for (const b of BULLETIN_CHECKS) {
    const r = await fetchText(b.url, b.label);
    if (!r.ok) {
      verifications.push(`${b.label}: no alcanzable en esta corrida (${r.reason.split(" — ")[0]}); transcripción previa en pie`);
    } else if (b.mustContain.test(decodeEntities(r.body))) {
      verifications.push(`${b.label}: verificado`);
    } else {
      verifications.push(`${b.label}: ⚠ EL TEXTO DEL BOLETÍN CAMBIÓ — revisar la transcripción contra la caché`);
    }
  }

  const status: IngestOutcome["status"] = "manual_cited";
  const sinDatos = BOARD.filter((e) => e.status === "sin_datos").length;

  await writeBaked("services-status.json", "services", BOARD, {
    source_note:
      "Tablero consolidado de restauración de servicios (energía, telecom, vías, aeropuertos, acueductos, conectividad de emergencia). No existe una fuente institucional consolidada: las filas citadas se transcriben de los boletines de Aerocivil 4617/4618/4619 y la noticia 440209 de MinTIC (alcanzados en vivo, cacheados y reverificados en cada corrida), de la alocución del 2026-08-12, del conteo oficial de la UNGRD del 12 de agosto y de la compilación de prensa verificada del dossier adle-research (2026-08-13). Las filas sin_datos son activos señalados en la operación sin fuente citable alcanzable: el hueco se publica como hueco, nunca como cifra.",
    citations: [
      CITE_ALOCUCION,
      CITE_UNGRD_CONTEO,
      CITE_PRENSA,
      CITE_MINTIC,
      CITE_MINTIC_PLAN,
      CITE_STARLINK,
      CITE_INVIAS,
      CITE_AERO_NOTAM,
      CITE_AERO_4617,
      CITE_AERO_4618,
      CITE_AERO_4619,
    ],
    ingest: {
      status,
      endpoints: [...PORTAL_PROBES.map((s) => s.url), ...BULLETIN_CHECKS.map((b) => b.url)],
      retrieved_at: new Date().toISOString(),
      note:
        `${BOARD.length} activos (${sinDatos} sin_datos). Curaduría citada sobre boletines oficiales y prensa verificada; ninguna fuente publica un estado consolidado consultable. ` +
        `Sondeo de portales — ${probes.map(probeLine).join(" · ")}. ` +
        `Verificación de boletines — ${verifications.join(" · ")}.`,
    },
  });

  const today = new Date().toISOString().slice(0, 10);
  const inviasProbe = probes.filter((p) => p.id.startsWith("invias")).map(probeLine).join(" · ");

  await upsertCitations([
    {
      id: CITE_UNGRD_CONTEO,
      source: "UNGRD · Unidad Nacional para la Gestión del Riesgo de Desastres",
      title: "Conteo oficial del 12 de agosto — afectación de la red móvil (46,1 % de estaciones base; Risaralda 77 %)",
      url: "https://www.gestiondelriesgo.gov.co/",
      year: 2026,
      retrieved_at: today,
      license: "Comunicación oficial · uso citado con atribución",
      covers: ["real/services-status.json"],
      note: "El portal de la UNGRD no publicó el conteo en formato consultable (llevaba una sola noticia al 13 de agosto). Cifras transcritas de la compilación verificada de los conteos oficiales del 12 de agosto en el dossier adle-research (col/research-adle-gobierno.md, «The four simultaneous official counts»).",
    },
    {
      id: CITE_PRENSA,
      source: "Prensa nacional (El Tiempo, Semana, El País, Infobae) · compilación verificada del dossier adle-research",
      title: "Cobertura de prensa del estado de servicios e infraestructura tras el sismo (10–13 ago 2026)",
      url: "https://www.eltiempo.com/noticias/terremoto",
      year: 2026,
      retrieved_at: today,
      license: "Prensa · uso citado con atribución",
      covers: ["real/services-status.json"],
      note: "Respaldo de: electricidad de Pereira ~70 % restaurada al 13 de agosto; daños de Matecaña y El Edén; vía a San José del Palmar cortada por 24+ derrumbes; puerto de Buenaventura suspendido; paquete Chocó (generadores y líneas); relevo de Radio Nacional. Compilado y verificado en col/research-adle-gobierno.md, secciones «Damage by locality», «Operational response» y «Chocó package». El enlace ancla al tema de la cobertura, no a un artículo único.",
    },
    {
      id: CITE_MINTIC,
      source: "MinTIC · Ministerio de Tecnologías de la Información y las Comunicaciones",
      title: "Medidas de emergencia de conectividad — línea 123 sin saldo, llamadas gratuitas, priorización de SMS, antenas Starlink",
      url: "https://www.mintic.gov.co/portal/inicio/Sala-de-prensa/Noticias/",
      year: 2026,
      retrieved_at: today,
      license: "Comunicación oficial · uso citado con atribución",
      covers: ["real/services-status.json"],
      note: "Medidas registradas en el dossier adle-research (sección 2.1). La sala de prensa se sondea en cada corrida; el detalle de las medidas no está en la noticia 440209 y su boletín específico no fue alcanzado.",
    },
    {
      id: CITE_MINTIC_PLAN,
      source: "MinTIC · Ministerio de Tecnologías de la Información y las Comunicaciones",
      title: "MinTIC activa Plan de Contingencia Sectorial tras terremoto registrado en Colombia (noticia 440209, 10 ago 2026)",
      url: MINTIC_440209,
      year: 2026,
      retrieved_at: today,
      license: "Comunicación oficial · uso citado con atribución",
      covers: ["real/services-status.json"],
      note: "Boletín oficial alcanzado en vivo y reverificado en cada corrida. Confirma la activación del plan y el monitoreo permanente de redes; no trae cifras de estaciones base.",
    },
    {
      id: CITE_STARLINK,
      source: "SpaceX · Starlink (anuncio de Elon Musk, 11 de agosto de 2026)",
      title: "Starlink gratuito en Chocó, Caldas, Valle, Risaralda y Quindío hasta el 2026-09-12",
      url: "https://www.starlink.com/",
      year: 2026,
      retrieved_at: today,
      license: "Anuncio corporativo · uso citado",
      covers: ["real/services-status.json"],
      note: "Anunciado por Elon Musk el 11 de agosto; no es un convenio estatal y no hay comunicado oficial enlazable. Registrado en el dossier adle-research (sección 2.1).",
    },
    {
      id: CITE_INVIAS,
      source: "INVIAS · Instituto Nacional de Vías",
      title: "Estado de la red vial nacional (páginas públicas y línea 767)",
      url: "https://www.invias.gov.co/index.php/seguimiento-inversion/estado-de-la-red-vial",
      year: 2026,
      retrieved_at: today,
      license: "Información pública · Ley 1712 de 2014",
      covers: ["real/services-status.json"],
      note: `No aporta filas todavía: sin boletín del evento legible por máquina. Se sondea en cada corrida para que la brecha quede medida. Última corrida — ${inviasProbe || "sin corrida registrada"}.`,
    },
    {
      id: CITE_AERO_NOTAM,
      source: "Aerocivil · Unidad Administrativa Especial de Aeronáutica Civil",
      title: "Estado de aeropuertos y NOTAMs (SKCL, SKPE, SKMZ, SKAR, SKUI)",
      url: "https://www.aerocivil.gov.co/",
      year: 2026,
      retrieved_at: today,
      license: "Información pública · Ley 1712 de 2014",
      covers: ["real/services-status.json"],
      note: "Brecha medida: no hay superficie pública de NOTAMs consultable desde este host — el estado aeroportuario sale de los boletines 4617/4618/4619, no de NOTAMs. El portal se sondea en cada corrida; el boletín 4619 confirma que el NOTAM de Matecaña fue ampliado, sin que el texto del NOTAM sea alcanzable.",
    },
    {
      id: CITE_AERO_4617,
      source: "Aerocivil · Unidad Administrativa Especial de Aeronáutica Civil",
      title: "Información preliminar en aeropuertos del país tras terremoto (boletín 4617, 10 ago 2026)",
      url: AERO_4617,
      year: 2026,
      retrieved_at: today,
      license: "Comunicación oficial · uso citado con atribución",
      covers: ["real/services-status.json"],
      note: "Boletín oficial alcanzado en vivo. Suspensión inicial de operaciones comerciales en Pereira, Manizales, Armenia, Cartago y Buenaventura; solo vuelos médicos y de Estado.",
    },
    {
      id: CITE_AERO_4618,
      source: "Aerocivil · Unidad Administrativa Especial de Aeronáutica Civil",
      title: "Alfonso Bonilla Aragón opera con normalidad tras la recuperación del fluido eléctrico (boletín 4618, 10 ago 2026)",
      url: AERO_4618,
      year: 2026,
      retrieved_at: today,
      license: "Comunicación oficial · uso citado con atribución",
      covers: ["real/services-status.json"],
      note: "Boletín oficial alcanzado en vivo. Reactivación de itinerarios en Cali el mismo día del sismo, tras superar intermitencias y daños en el sistema principal de energía de la terminal.",
    },
    {
      id: CITE_AERO_4619,
      source: "Aerocivil · Unidad Administrativa Especial de Aeronáutica Civil",
      title: "Reapertura gradual y estado operacional de los aeropuertos del país tras evaluaciones por sismo (boletín 4619, 11 ago 2026)",
      url: AERO_4619,
      year: 2026,
      retrieved_at: today,
      license: "Comunicación oficial · uso citado con atribución",
      covers: ["real/services-status.json"],
      note: "El estado aeropuerto por aeropuerto: Cali y Quibdó reanudan; Armenia controlado sin función de alterno; Manizales y Buenaventura como no controlados; Pereira suspendido (solo Estado/médico/SAR/humanitario); Cartago solo Estado/emergencia; Popayán cerrado por ceniza del Puracé. Reverificado contra el texto en cada corrida.",
    },
  ]);

  console.log(`[services] ${BOARD.length} activos, ${sinDatos} sin_datos, status=${status}`);
}

await main();
