/**
 * ingest-situation-reports.ts — the official damage balance, transcribed and cited.
 *
 * This is the one file in the real lane with no API behind it, and the reason is
 * worth stating plainly: the UNGRD's damage bulletin for 12 August 2026 was not
 * published in machine-readable form at retrieval time. The sixteen counters
 * exist as figures the President read aloud in the address that declared the
 * economic emergency. So they are transcribed here, marked `manual_cited`, and
 * carry the address as their source.
 *
 * ## Why this file exists at all, rather than pointing at the fixture
 *
 * The fixture `situation-reports.json` holds three reports: the official
 * Aug-12 balance plus two earlier snapshots invented so the UI could draw a
 * trend line. Those two are marked `reconstruido_demo` and they are perfectly
 * legitimate in a fixture. They must not survive the switch to the real lane.
 * This file therefore carries **only** the official balance — a single row. A
 * trend surface reading from here will find one point and must say so, which is
 * the correct behaviour: there is only one official balance on the record.
 *
 * ## The nearest machine-reachable bulletin
 *
 * IFRC GO republishes UNGRD's "Reporte Situacional #10" (11 August) as an
 * attachment. It is a real UNGRD document but an *earlier* cut than the figures
 * below, so it is registered as a corroborating source rather than as the
 * source of these numbers. When UNGRD publishes the Aug-12 bulletin, replace
 * the citation here first.
 *
 * Run: `bun run scripts/colombia/ingest-situation-reports.ts [--restamp]`
 */

import type { SituationReport } from "../../src/types/colombia";
import { upsertCitations, writeBaked } from "./lib/ingest-lib";

/**
 * The balance as read in the address of 12 August 2026, in the order it was
 * read. Every value is verbatim from the transcript
 * (`col/transcript-adle-2026-08-13.md`); none is derived, rounded or inferred.
 */
const OFFICIAL_BALANCE: SituationReport = {
  report_id: "ungrd-2026-08-12-alocucion",
  published_at: "2026-08-12T22:00:00Z",
  source: "UNGRD · Unidad Nacional para la Gestión del Riesgo de Desastres",
  figures: {
    dead: 265,
    injured: 3494,
    missing: 496,
    families_affected: 25872,
    people_affected: 53816,
    homes_destroyed: 11347,
    homes_damaged: 53526,
    buildings_collapsed: 140,
    schools_damaged: 1819,
    community_centers: 631,
    health_centers: 179,
    ped_bridges: 1,
    road_bridges: 20,
    roads_affected: 203,
    aqueducts: 44,
    airports: 5,
  },
  note_md:
    "Cifras leídas por el Presidente en la alocución del 2026-08-12, atribuidas al último reporte de la UNGRD. " +
    "**No provienen de una API ni de un boletín publicado**: la UNGRD no había publicado el boletín correspondiente " +
    "en formato consultable al momento de la ingesta. El documento oficial más cercano que sí es alcanzable es el " +
    "«Reporte Situacional #10» de la UNGRD (11 de agosto), republicado por IFRC GO, que corresponde a un corte anterior " +
    "y por tanto a cifras menores. Reemplazar esta fuente en cuanto exista el boletín del 12 de agosto.",
  provenance: "oficial_transcrito",
  citation_id: "col-adle-alocucion-2026-08-12",
};

async function main(): Promise<void> {
  console.log("[situation-reports] balance oficial 2026-08-12 (transcrito y citado)");

  await writeBaked("situation-reports.json", "reports", [OFFICIAL_BALANCE], {
    source_note:
      "Un único balance: el oficial del 2026-08-12, transcrito de la alocución presidencial. A diferencia de la fixture homónima, este archivo NO incluye los cortes reconstruidos del 10 y 11 de agosto — esos son datos de demostración y no pertenecen al carril real. Una superficie de tendencia que lea de aquí encontrará un solo punto, y eso es lo correcto: solo hay un balance oficial en el registro.",
    citations: ["col-adle-alocucion-2026-08-12", "col-ungrd-reporte-situacional-10"],
    ingest: {
      status: "manual_cited",
      endpoints: [],
      retrieved_at: new Date().toISOString(),
      note:
        "Sin API. Los 16 contadores se transcribieron literalmente de la alocución del 2026-08-12 " +
        "(ver col/transcript-adle-2026-08-13.md) y se verificaron uno a uno contra el texto. " +
        "El boletín UNGRD correspondiente no estaba publicado en formato consultable; " +
        "el «Reporte Situacional #10» del 11 de agosto queda registrado como fuente corroborante de corte anterior.",
    },
  });

  await upsertCitations([
    {
      id: "col-adle-alocucion-2026-08-12",
      source: "Presidencia de la República de Colombia",
      title:
        "Alocución presidencial · declaratoria de emergencia económica (art. 215) tras el sismo de magnitud 7,4",
      url: "https://x.com/ABDELAESPRIELLA/status/2087701834622198222",
      year: 2026,
      retrieved_at: new Date().toISOString().slice(0, 10),
      license: "Comunicación oficial · uso citado con atribución",
      covers: ["real/situation-reports.json"],
      note:
        "Fuente de las 16 cifras del balance del 2026-08-12. Es una fuente hablada: el Presidente las atribuye al " +
        "último reporte de la UNGRD, de modo que la cadena documental termina en la alocución y no en un boletín. " +
        "La única transcripción disponible son subtítulos traducidos automáticamente al inglés.",
    },
    {
      id: "col-ungrd-reporte-situacional-10",
      source: "UNGRD · Unidad Nacional para la Gestión del Riesgo de Desastres",
      title: "Reporte Situacional #10 · sismo M7,4 Chocó (11 de agosto de 2026)",
      url: "https://go.ifrc.org/emergencies/8055",
      year: 2026,
      retrieved_at: new Date().toISOString().slice(0, 10),
      license: "Documento público · republicado por IFRC GO",
      covers: ["real/situation-reports.json"],
      note:
        "Boletín oficial de la UNGRD alcanzable por API, adjunto a la emergencia 8055 de IFRC GO. " +
        "Corresponde al corte del 11 de agosto, anterior al balance transcrito en situation-reports.json: " +
        "corrobora la cadena institucional, no respalda las cifras del 12 de agosto.",
    },
  ]);
}

await main();
