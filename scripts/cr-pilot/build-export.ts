#!/usr/bin/env bun
/**
 * build-export.ts — emite los payloads de muestra del contrato Futuros→contraparte.
 *
 * Lee ÚNICAMENTE el corte ya comprometido en public/data/cr-pilot/** y escribe
 * las muestras en server/cr-pilot/samples/. Sin red: el sondeo de fuentes vive
 * en ingest-nosara.ts y ya ocurrió. Esto hace que regenerar las muestras sea
 * determinista salvo por `generated_at`, y que el test pueda comparar el digest.
 *
 *   bun run scripts/cr-pilot/build-export.ts
 *
 * Emite dos sobres, y la diferencia entre ellos ES el punto del contrato:
 *
 *   nosara-public.{json,csv}      audience "public"      — solo extractos de
 *                                 capas públicas costarricenses. Publicable.
 *   coop-template-counterpart.json  audience "counterpart" — la plantilla de
 *                                 cooperativa con su fila de EJEMPLO SINTÉTICO.
 *                                 El validador prohíbe esa fila en un sobre
 *                                 público; aquí viaja marcada como sintética.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  CONTRACT_VERSION,
  sealExport,
  toCsv,
  validateExport,
  type ExportEnvelope,
  type ExportGap,
  type ExportRow,
} from "../../server/cr-pilot/contract";

const ROOT = new URL("../..", import.meta.url).pathname;
const SLICE = join(ROOT, "public", "data", "cr-pilot", "nosara");
const TEMPLATE = join(ROOT, "public", "data", "cr-pilot", "coop-template");
const OUT = join(ROOT, "server", "cr-pilot", "samples");

const readJson = (p: string) => JSON.parse(readFileSync(p, "utf8"));

const cellsDoc = readJson(join(SLICE, "cells.json"));
const layersDoc = readJson(join(SLICE, "layers.json"));
const boundary = readJson(join(SLICE, "boundary.json"));
const example = readJson(join(TEMPLATE, "fixture-example.json"));

const GENERATED_AT = new Date().toISOString();

const provenanceLayers = layersDoc.layers.map((l: any) => ({
  layer_id: l.layer_id,
  publisher: l.publisher,
  endpoint: l.endpoint,
  access: l.access,
}));

const LICENSE_ES =
  "Extractos de geoservicios públicos del Estado costarricense (SNIT/IDECORI) y de NASA POWER. Reutilizables con atribución a la institución productora, que se nombra en cada fila. Futuros no reclama derechos sobre los valores.";

const REFRESH = {
  cadence: "on-request" as const,
  source_of_truth_es:
    "La institución productora manda. Si el AyA, el IGN o el ONT publican un valor distinto al de este export, el valor de la institución es el correcto y este export está desactualizado.",
  note_es:
    "Borrador: la cadencia es a solicitud porque el piloto aún no tiene contraparte confirmada. Al cerrarse el alcance se fija en trimestral para las capas del SNIT (que se actualizan sin calendario público) y anual para la climatología de NASA POWER. Regenerar con `bun run scripts/cr-pilot/ingest-nosara.ts`.",
};

// --------------------------------------------------- sobre 1: capas públicas

const rows: ExportRow[] = cellsDoc.cells
  .filter((c: any) => c.coverage !== "gap")
  .map((c: any) => ({
    id: c.cell_id,
    metric_es: c.metric_es,
    value: c.value,
    unit: c.unit,
    grain: c.grain,
    vintage: c.vintage,
    // `official` y `modeled` son ambos lecturas de una capa publicada; `derived`
    // es cálculo nuestro y se marca como tal para que nadie lo cite como fuente.
    origin: c.coverage === "derived" ? "derived" : "public-layer",
    confidence: c.confidence,
    layer_id: c.layer_id,
    citation_id: c.citation_id,
    source_url: c.source_url,
    source_field: c.source_field,
    notes_es: c.notes_es,
  }));

const layerById = new Map(layersDoc.layers.map((l: any) => [l.layer_id, l]));

const gaps: ExportGap[] = cellsDoc.cells
  .filter((c: any) => c.coverage === "gap")
  .map((c: any) => {
    const l: any = layerById.get(c.layer_id);
    return {
      id: c.cell_id,
      metric_es: c.metric_es,
      layer_id: c.layer_id,
      blocker_es: l?.blocker_es ?? c.notes_es,
      unblock_es: l?.unblock_es ?? "Sin ruta de desbloqueo documentada.",
      source_url: c.source_url,
    };
  });

const publicEnvelope: ExportEnvelope = {
  contract_version: CONTRACT_VERSION,
  pilot_id: cellsDoc.pilot_id,
  dataset_id: "nosara-capas-publicas",
  title_es: "Nosara (Nicoya, Guanacaste) — corte de capas públicas costarricenses",
  audience: "public",
  generated_at: GENERATED_AT,
  publisher: "Futuros",
  license_es: LICENSE_ES,
  refresh: REFRESH,
  provenance: {
    generator: "scripts/cr-pilot/build-export.ts ← scripts/cr-pilot/ingest-nosara.ts",
    probed_at: cellsDoc.generated_at,
    layers: provenanceLayers,
  },
  rows,
  gaps,
  integrity: { row_count: rows.length, gap_count: gaps.length, rows_sha256: "" },
};

// ------------------------------------------- sobre 2: plantilla de cooperativa

/**
 * Aplana la ficha de ejemplo a filas del contrato. Todas llevan
 * `origin: "synthetic-example"`, que es exactamente lo que el validador
 * prohíbe en `audience: "public"` — por eso este sobre es `counterpart`.
 */
const coopRows: ExportRow[] = [
  {
    id: "coop.ejemplo.socios_total",
    metric_es: "Socios de la cooperativa (total)",
    value: example.members.total,
    unit: "personas",
    grain: "coop",
    vintage: example.members.as_of,
    origin: "synthetic-example",
    confidence: "none",
    layer_id: "coop-template",
    citation_id: "coop-template-fixture",
    source_url: "https://futuros.xyz/data/cr-pilot/coop-template/schema.json",
    source_field: "members.total",
    notes_es:
      "EJEMPLO SINTÉTICO. No corresponde a ninguna cooperativa real. Se incluye para mostrar la forma del payload cuando llegue el acceso.",
  },
  {
    id: "coop.ejemplo.hectareas_total",
    metric_es: "Superficie total de las fincas de la cooperativa",
    value: example.parcels.reduce((a: number, p: any) => a + (p.hectares ?? 0), 0),
    unit: "ha",
    grain: "coop",
    vintage: example.provenance.collected_at,
    origin: "synthetic-example",
    confidence: "none",
    layer_id: "coop-template",
    citation_id: "coop-template-fixture",
    source_url: "https://futuros.xyz/data/cr-pilot/coop-template/schema.json",
    source_field: "Σ parcels[].hectares",
    notes_es: "EJEMPLO SINTÉTICO. Suma de las fincas inventadas del fixture.",
  },
  {
    id: "coop.ejemplo.fincas",
    metric_es: "Número de fincas registradas por la cooperativa",
    value: example.parcels.length,
    unit: "fincas",
    grain: "coop",
    vintage: example.provenance.collected_at,
    origin: "synthetic-example",
    confidence: "none",
    layer_id: "coop-template",
    citation_id: "coop-template-fixture",
    source_url: "https://futuros.xyz/data/cr-pilot/coop-template/schema.json",
    source_field: "parcels[]",
    notes_es: "EJEMPLO SINTÉTICO.",
  },
];

const coopEnvelope: ExportEnvelope = {
  contract_version: CONTRACT_VERSION,
  pilot_id: cellsDoc.pilot_id,
  dataset_id: "coop-plantilla-ejemplo",
  title_es: "Plantilla de cooperativa agrícola — payload de ejemplo (SINTÉTICO)",
  audience: "counterpart",
  generated_at: GENERATED_AT,
  publisher: "Futuros",
  license_es:
    "Ejemplo sintético de esquema. No contiene datos de ninguna organización real y no debe publicarse como si los tuviera.",
  refresh: {
    cadence: "on-request",
    source_of_truth_es: "La cooperativa manda sobre sus propios datos, siempre.",
    note_es:
      "No hay cadencia real porque no hay acceso a cooperativa. Se fija al firmar el consentimiento (ver provenance.consent en el esquema).",
  },
  provenance: {
    generator: "scripts/cr-pilot/build-export.ts",
    probed_at: cellsDoc.generated_at,
    layers: [
      {
        layer_id: "coop-template",
        publisher: "Futuros (plantilla, sin fuente externa)",
        endpoint: null,
        access: "not-published",
      },
    ],
  },
  rows: coopRows,
  gaps: [
    {
      id: "coop.acceso",
      metric_es: "Datos reales de una cooperativa agrícola de Nosara",
      layer_id: "coop-template",
      blocker_es:
        "No hay cooperativa identificada ni acceso concedido. La plantilla existe; los datos no.",
      unblock_es:
        "Confirmar con la contraparte del piloto qué cooperativa participa y firmar el consentimiento del Fideicomiso de Datos (provenance.consent en el esquema).",
      source_url: "https://futuros.xyz/data/cr-pilot/coop-template/schema.json",
    },
  ],
  integrity: { row_count: coopRows.length, gap_count: 1, rows_sha256: "" },
};

// -------------------------------------------------------------------- escritura

const sealedPublic = await sealExport(publicEnvelope);
const sealedCoop = await sealExport(coopEnvelope);

for (const [name, env] of [
  ["nosara-public.json", sealedPublic],
  ["coop-template-counterpart.json", sealedCoop],
] as const) {
  const v = validateExport(env);
  if (!v.ok) {
    console.error(`✗ ${name} inválido:\n  ${v.errors.join("\n  ")}`);
    process.exit(1);
  }
}

mkdirSync(OUT, { recursive: true });
const write = (name: string, body: string) => {
  writeFileSync(join(OUT, name), body);
  console.log(`  → server/cr-pilot/samples/${name}`);
};

write("nosara-public.json", `${JSON.stringify(sealedPublic, null, 2)}\n`);
write("nosara-public.csv", toCsv(sealedPublic));
write("coop-template-counterpart.json", `${JSON.stringify(sealedCoop, null, 2)}\n`);

// La proyección GeoJSON reusa el sobre: mismas cabeceras de procedencia, con la
// geometría oficial del distrito como única feature.
write(
  "nosara-boundary.geojson",
  `${JSON.stringify(
    {
      type: "FeatureCollection",
      futuros_export: {
        contract_version: CONTRACT_VERSION,
        pilot_id: sealedPublic.pilot_id,
        dataset_id: "nosara-limite-distrital",
        audience: "public",
        generated_at: GENERATED_AT,
        license_es: LICENSE_ES,
        refresh: REFRESH,
        provenance: boundary.provenance,
      },
      features: boundary.features,
    },
    null,
    2,
  )}\n`,
);

console.log(
  `\n✓ contrato v${CONTRACT_VERSION} — público: ${sealedPublic.rows.length} filas / ${sealedPublic.gaps.length} huecos · contraparte: ${sealedCoop.rows.length} filas sintéticas`,
);
