/**
 * bake-colombia-health.ts — the freshness thermometer of the Colombia real lane.
 *
 * Every baked file under `public/data/colombia/real/` carries the timestamp of
 * the retrieval that produced it (`ingest.retrieved_at`) and, in the MANIFEST,
 * a declared cadence — how often its upstream actually moves. This script joins
 * the two: for each MANIFEST-listed file it reads the stamps off disk, applies
 * that file's declared cadence thresholds, and classifies it
 * `fresh | aging | stale`. The result is baked as
 * `public/data/colombia/real/data-health-colombia.json`, so any surface (or the
 * briefing) can render "how current is what you are looking at" without
 * re-deriving it client-side.
 *
 * Three things to know about this file:
 *
 *   - **It is derived, not ingested.** No API is called; the inputs are the
 *     baked files themselves. That is why it declares `citations: []` — there
 *     is no upstream source to cite, and inventing one would be worse than
 *     none. (Its registration in `check-real-data.ts` is pending for exactly
 *     this reason: the generic "rows require a citation" rule needs a
 *     derived-file exemption. See the MANIFEST caveat.)
 *   - **Thresholds are per source, not global.** The 14-day warning in
 *     `check-real-data.ts` is a backstop; a TRM from three days ago is stale
 *     (it certifies daily) while a World Bank series from three months ago is
 *     fresh (it moves yearly). The cadence table below encodes the MANIFEST's
 *     `Cadencia` column as numbers.
 *   - **Idempotent.** Same day, same inputs → byte-identical output
 *     (`writeBaked` compares content with volatile stamps stripped). The
 *     per-file stamp is recorded as `source_retrieved_at` — a non-volatile
 *     name — so an upstream re-ingest or `--restamp` propagates here instead
 *     of being silently absorbed.
 *
 * Run: `bun run scripts/colombia/bake-colombia-health.ts`
 */

import fs from "node:fs/promises";
import path from "node:path";
import { REAL_DIR, writeBaked } from "./lib/ingest-lib";

/* ─── Declared cadences ──────────────────────────────────────────────────── */

interface CadenceSpec {
  /** Machine class of the declared cadence. */
  cadence: "continua" | "diaria" | "transaccional" | "por_versiones" | "periodica" | "anual" | "manual";
  /** The MANIFEST's `Cadencia` column, compressed. */
  cadence_es: string;
  /** Age in whole days up to which the bake counts as fresh. */
  fresh_days: number;
  /** Age in whole days up to which it counts as aging; beyond is stale. */
  aging_days: number;
}

/**
 * One entry per MANIFEST-listed real file. Thresholds follow the source's own
 * rhythm, not a single global window; the rationale is in the MANIFEST row of
 * each file.
 */
const CADENCES: Record<string, CadenceSpec> = {
  "seismic-events.json": { cadence: "continua", cadence_es: "Continua; el catálogo se revisa días después del evento", fresh_days: 2, aging_days: 7 },
  "seismic-catalog.json": { cadence: "continua", cadence_es: "Continua; réplicas nuevas entran con horas–días de rezago", fresh_days: 2, aging_days: 7 },
  "shakemap-intensity.json": { cadence: "por_versiones", cadence_es: "Por versiones; cada actualización del ShakeMap reemplaza los contornos", fresh_days: 3, aging_days: 14 },
  "shakemap-departments.json": { cadence: "por_versiones", cadence_es: "Sigue la versión del ShakeMap", fresh_days: 3, aging_days: 14 },
  "pager-estimates.json": { cadence: "por_versiones", cadence_es: "Por versiones; PAGER re-emite al refinar la sacudida", fresh_days: 3, aging_days: 14 },
  "dyfi.json": { cadence: "continua", cadence_es: "Continua mientras lleguen reportes ciudadanos", fresh_days: 3, aging_days: 14 },
  "demographics.json": { cadence: "anual", cadence_es: "DIVIPOLA anual; estadísticas educativas anuales", fresh_days: 90, aging_days: 365 },
  "health-facilities.json": { cadence: "periodica", cadence_es: "Corte periódico del registro REPS", fresh_days: 30, aging_days: 90 },
  "schools.json": { cadence: "anual", cadence_es: "Anual; el conjunto publicado va rezagado", fresh_days: 90, aging_days: 365 },
  "procurement.json": { cadence: "transaccional", cadence_es: "Transaccional; horas de rezago — la ventana de urgencia manifiesta se vigila semana a semana", fresh_days: 1, aging_days: 3 },
  "sitreps.json": { cadence: "continua", cadence_es: "Continua durante la operación", fresh_days: 2, aging_days: 7 },
  "fiscal.json": { cadence: "anual", cadence_es: "Anual, con ~18 meses de rezago", fresh_days: 90, aging_days: 365 },
  "situation-reports.json": { cadence: "manual", cadence_es: "Puntual — reemplazar por el boletín UNGRD cuando exista", fresh_days: 2, aging_days: 7 },
  "feeds.json": { cadence: "continua", cadence_es: "Continua durante la operación", fresh_days: 2, aging_days: 7 },
  "ifrc-appeal.json": { cadence: "continua", cadence_es: "El monto financiado se mueve con la operación", fresh_days: 2, aging_days: 7 },
  "gdacs.json": { cadence: "continua", cadence_es: "El episodio se revisa mientras el evento esté activo", fresh_days: 2, aging_days: 7 },
  "external-trackers.json": { cadence: "diaria", cadence_es: "El sitio declara su propia hora de actualización", fresh_days: 1, aging_days: 3 },
  "services-status.json": { cadence: "manual", cadence_es: "Manual; INVIAS/Aerocivil/MinTIC se sondean en cada corrida", fresh_days: 2, aging_days: 7 },
  "pledges.json": { cadence: "manual", cadence_es: "Manual, contra el dossier; reemplazar por comunicados primarios", fresh_days: 3, aging_days: 14 },
  "cat-ddo-terms.json": { cadence: "manual", cadence_es: "Manual; reemplazar por el documento de préstamo del Banco Mundial", fresh_days: 7, aging_days: 30 },
  "trm.json": { cadence: "diaria", cadence_es: "Diaria (vigencia certificada)", fresh_days: 1, aging_days: 4 },
  "donation-channels.json": { cadence: "manual", cadence_es: "Puntual — actualizar si Presidencia publica nuevos canales", fresh_days: 7, aging_days: 30 },
  "promesas-tecnologicas.json": { cadence: "manual", cadence_es: "Puntual — actualizar en cada hito del reloj (día 30: 2026-09-06)", fresh_days: 7, aging_days: 30 },
  "satellite-damage.json": { cadence: "por_versiones", cadence_es: "Por producto; la activación sigue abierta y hay entregas pendientes", fresh_days: 2, aging_days: 7 },
};

/* ─── Health rows ────────────────────────────────────────────────────────── */

type Staleness = "fresh" | "aging" | "stale";

interface HealthRow {
  file: string;
  /** `ingest.status` of the source file at bake time. */
  ingest_status: string;
  /** Row count the source file declares. */
  rows: number;
  /**
   * The source file's `ingest.retrieved_at`, under a non-volatile name so a
   * re-ingest upstream forces a rewrite here.
   */
  source_retrieved_at: string | null;
  /** Whole days between the retrieval stamp and this bake. */
  age_days: number | null;
  cadence: CadenceSpec["cadence"];
  cadence_es: string;
  fresh_days: number;
  aging_days: number;
  staleness: Staleness;
  /** Earliest/latest per-row `as_of` found in the file, when rows carry one. */
  as_of_earliest: string | null;
  as_of_latest: string | null;
}

/** Collect every parseable value under a key named `as_of`, at any depth. */
function collectAsOf(value: unknown, out: string[]): void {
  if (Array.isArray(value)) {
    for (const v of value) collectAsOf(v, out);
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "as_of" && typeof v === "string" && !Number.isNaN(Date.parse(v))) out.push(v);
      else collectAsOf(v, out);
    }
  }
}

function classify(ageDays: number | null, spec: CadenceSpec): Staleness {
  if (ageDays === null) return "stale";
  if (ageDays <= spec.fresh_days) return "fresh";
  if (ageDays <= spec.aging_days) return "aging";
  return "stale";
}

/* ─── Runner ─────────────────────────────────────────────────────────────── */

async function main(): Promise<void> {
  console.log("[bake-colombia-health] leyendo public/data/colombia/real/\n");
  const now = Date.now();
  const rows: HealthRow[] = [];

  for (const [file, spec] of Object.entries(CADENCES)) {
    const target = path.join(REAL_DIR, file);
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(await fs.readFile(target, "utf8")) as Record<string, unknown>;
    } catch {
      // A missing file is itself the finding; check-real-data.ts fails the
      // build on it, this bake just records it as stale with no stamp.
      rows.push({
        file,
        ingest_status: "missing",
        rows: 0,
        source_retrieved_at: null,
        age_days: null,
        cadence: spec.cadence,
        cadence_es: spec.cadence_es,
        fresh_days: spec.fresh_days,
        aging_days: spec.aging_days,
        staleness: "stale",
        as_of_earliest: null,
        as_of_latest: null,
      });
      console.log(`  ${file.padEnd(28)} FALTA — se registra stale`);
      continue;
    }

    const ingest = (data.ingest ?? {}) as Record<string, unknown>;
    const stampRaw = typeof ingest.retrieved_at === "string" ? ingest.retrieved_at : null;
    const stampMs = stampRaw !== null ? Date.parse(stampRaw) : Number.NaN;
    const hasStamp = !Number.isNaN(stampMs);
    const ageDays = hasStamp ? Math.max(0, Math.floor((now - stampMs) / 86_400_000)) : null;

    const asOf: string[] = [];
    for (const [k, v] of Object.entries(data)) {
      if (k !== "citations" && Array.isArray(v)) collectAsOf(v, asOf);
    }
    asOf.sort();

    const row: HealthRow = {
      file,
      ingest_status: typeof ingest.status === "string" ? ingest.status : "unknown",
      rows: typeof data.count === "number" ? data.count : 0,
      source_retrieved_at: hasStamp ? stampRaw : null,
      age_days: ageDays,
      cadence: spec.cadence,
      cadence_es: spec.cadence_es,
      fresh_days: spec.fresh_days,
      aging_days: spec.aging_days,
      staleness: classify(ageDays, spec),
      as_of_earliest: asOf[0] ?? null,
      as_of_latest: asOf[asOf.length - 1] ?? null,
    };
    rows.push(row);
    console.log(
      `  ${file.padEnd(28)} ${row.staleness.padEnd(5)} · ${String(ageDays ?? "?").padStart(3)} día(s) · ${row.ingest_status}`,
    );
  }

  const tally = { fresh: 0, aging: 0, stale: 0 } as Record<Staleness, number>;
  for (const r of rows) tally[r.staleness]++;

  await writeBaked("data-health-colombia.json", "files", rows, {
    source_note:
      "Salud de frescura del carril real: para cada archivo de este directorio, su marca de ingesta, su cadencia declarada (columna Cadencia del MANIFEST, codificada en umbrales por fuente) y su clasificación fresh|aging|stale. Derivado localmente por scripts/colombia/bake-colombia-health.ts a partir de los archivos horneados — no consulta ninguna API, y por eso declara citations: []: no hay fuente upstream que citar.",
    citations: [],
    ingest: {
      status: "live",
      endpoints: [],
      retrieved_at: new Date().toISOString(),
      note: `Derivado de ${rows.length} archivos del carril real: ${tally.fresh} fresh · ${tally.aging} aging · ${tally.stale} stale. Umbrales por archivo en cada fila (fresh_days/aging_days). Corrida local, sin llamadas externas; la edad se mide contra ingest.retrieved_at de cada fuente.`,
    },
  });

  console.log(`\n[bake-colombia-health] ${rows.length} archivos · ${tally.fresh} fresh · ${tally.aging} aging · ${tally.stale} stale`);
}

await main();
