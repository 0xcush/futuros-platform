/**
 * Futuros → contraparte: contrato de exportación del piloto de Costa Rica.
 *
 * Este módulo define la forma de todo lo que sale de Futuros hacia la
 * contraparte del piloto (municipalidad, cooperativa, o quien opere la mesa).
 * Es deliberadamente aburrido: un sobre con procedencia obligatoria, filas
 * tipadas, y una lista explícita de huecos.
 *
 * Las tres reglas que el contrato hace cumplir en código, no en prosa:
 *
 *  1. **Ninguna fila sin procedencia.** Cada `ExportRow` lleva `citation_id`
 *     y `source_url`. `validateExport()` rechaza el sobre si falta una.
 *  2. **Lo sintético se declara y no viaja como real.** `origin` distingue
 *     `public-layer` (extracto de capa pública) de `synthetic-example`
 *     (ejemplo de plantilla). Un sobre `audience: "public"` que contenga una
 *     sola fila `synthetic-example` es inválido. Nunca se emite dato privado
 *     de cooperativa disfrazado de dato en vivo.
 *  3. **Los huecos son parte del payload.** `gaps[]` viaja junto a `rows[]`.
 *     Un consumidor que solo lea `rows` ve datos; uno que lea el sobre entero
 *     ve también lo que el Estado costarricense no publica y por qué.
 *
 * Formatos: JSON es el canónico (este tipo). CSV y GeoJSON son proyecciones
 * derivadas del mismo sobre — ver `toCsv()` y el envoltorio GeoJSON de
 * `scripts/cr-pilot/build-export.ts`. Si divergen, el JSON manda.
 */

export const CONTRACT_VERSION = "1.0.0";

/** Cadencia de refresco. `on-request` es honesto para un piloto en borrador. */
export type RefreshCadence = "on-request" | "monthly" | "quarterly" | "annual";

/** De dónde salió una fila. Determina si puede ir en un sobre público. */
export type RowOrigin =
  /** Extracto de una capa pública costarricense, con cita resoluble. */
  | "public-layer"
  /** Cálculo de Futuros sobre una capa pública (el método va en `notes_es`). */
  | "derived"
  /** Ejemplo de plantilla. Sintético. Nunca en un sobre público. */
  | "synthetic-example";

/** Quién puede recibir el sobre. Gobierna qué orígenes se admiten. */
export type Audience = "public" | "counterpart";

export interface ExportRow {
  /** Identificador estable de la celda dentro del piloto. */
  id: string;
  /** Qué mide, en español, legible por una persona de la municipalidad. */
  metric_es: string;
  value: number | string | null;
  /** null cuando la fuente no declara unidad — no se inventa. */
  unit: string | null;
  grain: string;
  vintage: string;
  origin: RowOrigin;
  confidence: "high" | "medium" | "low" | "none";
  /** Capa del registro (`layers.json`) de la que proviene. */
  layer_id: string;
  citation_id: string;
  /** Enlace que un lector puede abrir para verificar la fila. */
  source_url: string;
  /** Atributo exacto de la fuente. Permite re-consultar y obtener lo mismo. */
  source_field: string | null;
  notes_es: string;
}

export interface ExportGap {
  id: string;
  metric_es: string;
  layer_id: string;
  /** Qué impide leer el dato hoy. */
  blocker_es: string;
  /** Qué lo desbloquearía — redactado para poder accionarse. */
  unblock_es: string;
  source_url: string;
}

export interface ExportProvenance {
  generator: string;
  /** ISO-8601. Momento en que se sondearon las fuentes. */
  probed_at: string;
  /** Capas usadas, con su editor institucional. */
  layers: Array<{ layer_id: string; publisher: string; endpoint: string | null; access: string }>;
}

export interface ExportEnvelope {
  contract_version: string;
  pilot_id: string;
  dataset_id: string;
  title_es: string;
  audience: Audience;
  generated_at: string;
  publisher: string;
  license_es: string;
  refresh: {
    cadence: RefreshCadence;
    /** Qué manda si el consumidor y Futuros discrepan. */
    source_of_truth_es: string;
    note_es: string;
  };
  provenance: ExportProvenance;
  rows: ExportRow[];
  gaps: ExportGap[];
  integrity: {
    row_count: number;
    gap_count: number;
    /** SHA-256 de `rows` canonicalizado. Vacío hasta que se sella. */
    rows_sha256: string;
  };
}

// ------------------------------------------------------------------ validación

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const SHA256 = /^[0-9a-f]{64}$/;

/**
 * Rechaza cualquier sobre que rompa las tres reglas del encabezado.
 * Devuelve todos los errores, no el primero: quien corrige un export quiere
 * la lista completa en una pasada.
 */
export function validateExport(env: ExportEnvelope): ValidationResult {
  const errors: string[] = [];
  const fail = (m: string) => errors.push(m);

  if (env.contract_version !== CONTRACT_VERSION) {
    fail(`contract_version ${env.contract_version} ≠ ${CONTRACT_VERSION}`);
  }
  if (!env.pilot_id) fail("pilot_id vacío");
  if (!env.dataset_id) fail("dataset_id vacío");
  if (!ISO_DATE.test(env.generated_at)) fail(`generated_at no es ISO-8601 UTC: ${env.generated_at}`);
  if (!ISO_DATE.test(env.provenance.probed_at)) {
    fail(`provenance.probed_at no es ISO-8601 UTC: ${env.provenance.probed_at}`);
  }
  if (!env.provenance.generator) fail("provenance.generator vacío");
  if (env.provenance.layers.length === 0) fail("provenance.layers vacío");

  const knownLayers = new Set(env.provenance.layers.map((l) => l.layer_id));

  env.rows.forEach((r, i) => {
    const at = `rows[${i}] (${r.id || "sin id"})`;
    if (!r.id) fail(`${at}: id vacío`);
    // Regla 1 — procedencia obligatoria.
    if (!r.citation_id) fail(`${at}: falta citation_id`);
    if (!r.source_url) fail(`${at}: falta source_url`);
    if (!/^https?:\/\//.test(r.source_url)) fail(`${at}: source_url no es URL: ${r.source_url}`);
    if (!r.layer_id) fail(`${at}: falta layer_id`);
    else if (!knownLayers.has(r.layer_id)) {
      fail(`${at}: layer_id "${r.layer_id}" no está en provenance.layers`);
    }
    // Regla 2 — lo sintético no viaja en un sobre público.
    if (env.audience === "public" && r.origin === "synthetic-example") {
      fail(`${at}: fila synthetic-example en un sobre audience="public"`);
    }
    // Un valor nulo es un hueco: pertenece a gaps[], no a rows[].
    if (r.value === null) fail(`${at}: value null — debe declararse en gaps[], no en rows[]`);
    if (!r.notes_es) fail(`${at}: notes_es vacío`);
  });

  env.gaps.forEach((g, i) => {
    const at = `gaps[${i}] (${g.id || "sin id"})`;
    if (!g.id) fail(`${at}: id vacío`);
    // Regla 3 — un hueco sin causa ni salida es ruido, no honestidad.
    if (!g.blocker_es) fail(`${at}: falta blocker_es`);
    if (!g.unblock_es) fail(`${at}: falta unblock_es`);
    if (!g.source_url) fail(`${at}: falta source_url`);
  });

  if (env.integrity.row_count !== env.rows.length) {
    fail(`integrity.row_count ${env.integrity.row_count} ≠ ${env.rows.length} filas`);
  }
  if (env.integrity.gap_count !== env.gaps.length) {
    fail(`integrity.gap_count ${env.integrity.gap_count} ≠ ${env.gaps.length} huecos`);
  }
  if (env.integrity.rows_sha256 && !SHA256.test(env.integrity.rows_sha256)) {
    fail("integrity.rows_sha256 no es un digest sha256 de 64 hex");
  }

  return { ok: errors.length === 0, errors };
}

// -------------------------------------------------------------------- sellado

/**
 * Serialización canónica de `rows` para el digest: claves ordenadas, sin
 * espacios. Dos exports con las mismas filas producen el mismo hash aunque el
 * generador haya cambiado el orden de las propiedades.
 */
export function canonicalRows(rows: ExportRow[]): string {
  const ordered = rows.map((r) =>
    Object.fromEntries(Object.entries(r).sort(([a], [b]) => a.localeCompare(b))),
  );
  return JSON.stringify(ordered);
}

/** Calcula y fija `integrity.rows_sha256`. Web Crypto: Bun y Edge lo tienen. */
export async function sealExport(env: ExportEnvelope): Promise<ExportEnvelope> {
  const bytes = new TextEncoder().encode(canonicalRows(env.rows));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return {
    ...env,
    integrity: { ...env.integrity, row_count: env.rows.length, gap_count: env.gaps.length, rows_sha256: hex },
  };
}

// ----------------------------------------------------------------------- CSV

const CSV_COLUMNS = [
  "id",
  "metric_es",
  "value",
  "unit",
  "grain",
  "vintage",
  "origin",
  "confidence",
  "layer_id",
  "citation_id",
  "source_url",
  "source_field",
] as const;

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Proyección CSV del sobre. Incluye las columnas de procedencia en cada fila
 * a propósito: un CSV se abre en Excel y se separa de su envoltorio, así que
 * la cita tiene que viajar dentro de la fila o se pierde.
 */
export function toCsv(env: ExportEnvelope): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const r of env.rows) {
    lines.push(CSV_COLUMNS.map((c) => csvCell(r[c])).join(","));
  }
  return `${lines.join("\n")}\n`;
}
