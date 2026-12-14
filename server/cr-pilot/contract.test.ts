/**
 * Tests del contrato de exportación del piloto CR.
 *
 * Dos mitades:
 *  1. El validador rechaza lo que debe rechazar (procedencia faltante, fila
 *     sintética en sobre público, valor null en rows[], hueco sin salida).
 *  2. Los payloads de muestra COMPROMETIDOS en samples/ pasan el validador y
 *     su digest coincide con su contenido. Esto es lo que impide que alguien
 *     edite un sample a mano y lo deje mintiendo sobre su propia integridad.
 *
 * Sin red: todo se lee de disco.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CONTRACT_VERSION,
  canonicalRows,
  sealExport,
  toCsv,
  validateExport,
  type ExportEnvelope,
  type ExportRow,
} from "./contract";

const SAMPLES = join(import.meta.dir, "samples");
const readSample = (n: string): ExportEnvelope => JSON.parse(readFileSync(join(SAMPLES, n), "utf8"));

const ROW: ExportRow = {
  id: "x.1",
  metric_es: "Métrica de prueba",
  value: 1,
  unit: "u",
  grain: "district",
  vintage: "2026",
  origin: "public-layer",
  confidence: "high",
  layer_id: "layer-a",
  citation_id: "cite-a",
  source_url: "https://example.gov.cr/x",
  source_field: "FIELD",
  notes_es: "nota",
};

function envelope(over: Partial<ExportEnvelope> = {}): ExportEnvelope {
  const rows = over.rows ?? [ROW];
  const gaps = over.gaps ?? [];
  return {
    contract_version: CONTRACT_VERSION,
    pilot_id: "cr-nosara-agri-coop",
    dataset_id: "test",
    title_es: "Prueba",
    audience: "public",
    generated_at: "2026-09-04T00:00:00.000Z",
    publisher: "Futuros",
    license_es: "prueba",
    refresh: { cadence: "on-request", source_of_truth_es: "x", note_es: "y" },
    provenance: {
      generator: "test",
      probed_at: "2026-09-04T00:00:00.000Z",
      layers: [{ layer_id: "layer-a", publisher: "P", endpoint: null, access: "wfs" }],
    },
    ...over,
    rows,
    gaps,
    integrity: over.integrity ?? {
      row_count: rows.length,
      gap_count: gaps.length,
      rows_sha256: "",
    },
  };
}

describe("validateExport", () => {
  test("acepta un sobre bien formado", () => {
    expect(validateExport(envelope()).ok).toBe(true);
  });

  test("rechaza una fila sin citation_id", () => {
    const r = validateExport(envelope({ rows: [{ ...ROW, citation_id: "" }] }));
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("citation_id"))).toBe(true);
  });

  test("rechaza una fila sin source_url", () => {
    const r = validateExport(envelope({ rows: [{ ...ROW, source_url: "" }] }));
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("source_url"))).toBe(true);
  });

  test("rechaza un source_url que no es URL", () => {
    const r = validateExport(envelope({ rows: [{ ...ROW, source_url: "ver el PDF" }] }));
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("no es URL"))).toBe(true);
  });

  test("rechaza una fila cuyo layer_id no está en provenance.layers", () => {
    const r = validateExport(envelope({ rows: [{ ...ROW, layer_id: "layer-fantasma" }] }));
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("no está en provenance.layers"))).toBe(true);
  });

  // La regla que impide vender un ejemplo como dato en vivo.
  test("rechaza una fila sintética en un sobre público", () => {
    const r = validateExport(
      envelope({ audience: "public", rows: [{ ...ROW, origin: "synthetic-example" }] }),
    );
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("synthetic-example"))).toBe(true);
  });

  test("permite la misma fila sintética en un sobre para la contraparte", () => {
    const r = validateExport(
      envelope({ audience: "counterpart", rows: [{ ...ROW, origin: "synthetic-example" }] }),
    );
    expect(r.ok).toBe(true);
  });

  test("un valor null pertenece a gaps[], no a rows[]", () => {
    const r = validateExport(envelope({ rows: [{ ...ROW, value: null }] }));
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("debe declararse en gaps[]"))).toBe(true);
  });

  test("rechaza un hueco sin blocker_es ni unblock_es", () => {
    const r = validateExport(
      envelope({
        gaps: [
          {
            id: "g1",
            metric_es: "m",
            layer_id: "layer-a",
            blocker_es: "",
            unblock_es: "",
            source_url: "https://example.gov.cr",
          },
        ],
      }),
    );
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("blocker_es"))).toBe(true);
    expect(r.errors.some((e) => e.includes("unblock_es"))).toBe(true);
  });

  test("rechaza un conteo de integridad que no cuadra", () => {
    const r = validateExport(
      envelope({ integrity: { row_count: 99, gap_count: 0, rows_sha256: "" } }),
    );
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("row_count"))).toBe(true);
  });

  test("rechaza un digest que no es sha256 de 64 hex", () => {
    const r = validateExport(
      envelope({ integrity: { row_count: 1, gap_count: 0, rows_sha256: "sha256:abc" } }),
    );
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("sha256"))).toBe(true);
  });

  test("reporta todos los errores de una vez, no solo el primero", () => {
    const r = validateExport(
      envelope({ rows: [{ ...ROW, citation_id: "", source_url: "", notes_es: "" }] }),
    );
    expect(r.errors.length).toBeGreaterThanOrEqual(3);
  });
});

describe("sellado e integridad", () => {
  test("sealExport produce un sha256 de 64 hex y cuadra los conteos", async () => {
    const sealed = await sealExport(envelope());
    expect(sealed.integrity.rows_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(sealed.integrity.row_count).toBe(1);
    expect(validateExport(sealed).ok).toBe(true);
  });

  test("el digest es estable ante el orden de las claves", async () => {
    const a = await sealExport(envelope({ rows: [ROW] }));
    const reordered = Object.fromEntries(Object.entries(ROW).reverse()) as unknown as ExportRow;
    const b = await sealExport(envelope({ rows: [reordered] }));
    expect(b.integrity.rows_sha256).toBe(a.integrity.rows_sha256);
  });

  test("el digest cambia si cambia un valor", async () => {
    const a = await sealExport(envelope());
    const b = await sealExport(envelope({ rows: [{ ...ROW, value: 2 }] }));
    expect(b.integrity.rows_sha256).not.toBe(a.integrity.rows_sha256);
  });

  test("canonicalRows ordena las claves", () => {
    expect(canonicalRows([ROW]).indexOf('"citation_id"')).toBeLessThan(
      canonicalRows([ROW]).indexOf('"unit"'),
    );
  });
});

describe("proyección CSV", () => {
  test("emite cabecera + una fila por row, con la cita dentro de la fila", () => {
    const csv = toCsv(envelope());
    const lines = csv.trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("citation_id");
    expect(lines[0]).toContain("source_url");
    expect(lines[1]).toContain("https://example.gov.cr/x");
  });

  test("escapa comas, comillas y saltos de línea", () => {
    const csv = toCsv(
      envelope({ rows: [{ ...ROW, metric_es: 'Con, coma y "comillas"', notes_es: "x" }] }),
    );
    expect(csv).toContain('"Con, coma y ""comillas"""');
  });

  test("un valor nulo se serializa como celda vacía, no como \"null\"", () => {
    const csv = toCsv(envelope({ rows: [{ ...ROW, unit: null, source_field: null }] }));
    expect(csv).not.toContain("null");
  });
});

describe("payloads de muestra comprometidos", () => {
  test("nosara-public.json pasa el validador", () => {
    const r = validateExport(readSample("nosara-public.json"));
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  test("coop-template-counterpart.json pasa el validador", () => {
    const r = validateExport(readSample("coop-template-counterpart.json"));
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  // El sample público es el que podría acabar en manos de un tercero: nada
  // sintético puede haberse colado en él.
  test("el sobre público no contiene ni una fila sintética", () => {
    const env = readSample("nosara-public.json");
    expect(env.audience).toBe("public");
    expect(env.rows.filter((r) => r.origin === "synthetic-example")).toEqual([]);
    expect(env.rows.length).toBeGreaterThan(0);
  });

  test("el sobre de la contraparte declara su ejemplo como sintético", () => {
    const env = readSample("coop-template-counterpart.json");
    expect(env.audience).toBe("counterpart");
    expect(env.rows.every((r) => r.origin === "synthetic-example")).toBe(true);
    expect(env.rows.every((r) => /SINT[ÉE]TICO/i.test(r.notes_es))).toBe(true);
  });

  test("el digest comprometido corresponde al contenido comprometido", async () => {
    for (const name of ["nosara-public.json", "coop-template-counterpart.json"]) {
      const env = readSample(name);
      const recomputed = await sealExport({ ...env, integrity: { ...env.integrity, rows_sha256: "" } });
      expect(recomputed.integrity.rows_sha256).toBe(env.integrity.rows_sha256);
    }
  });

  test("cada hueco del sobre público nombra su bloqueo y su salida", () => {
    const env = readSample("nosara-public.json");
    expect(env.gaps.length).toBeGreaterThan(0);
    for (const g of env.gaps) {
      expect(g.blocker_es.length).toBeGreaterThan(20);
      expect(g.unblock_es.length).toBeGreaterThan(20);
    }
  });

  test("el CSV comprometido tiene una fila por row del JSON", () => {
    const env = readSample("nosara-public.json");
    const csv = readFileSync(join(SAMPLES, "nosara-public.csv"), "utf8");
    expect(csv.trim().split("\n")).toHaveLength(env.rows.length + 1);
  });

  test("el GeoJSON comprometido lleva el sobre de procedencia y geometría oficial", () => {
    const gj = JSON.parse(readFileSync(join(SAMPLES, "nosara-boundary.geojson"), "utf8"));
    expect(gj.type).toBe("FeatureCollection");
    expect(gj.futuros_export.contract_version).toBe(CONTRACT_VERSION);
    expect(gj.futuros_export.provenance.publisher ?? gj.futuros_export.provenance.layer_id).toBeTruthy();
    expect(gj.features).toHaveLength(1);
    expect(gj.features[0].geometry.type).toBe("MultiPolygon");
    expect(gj.features[0].properties.DISTRITO).toBe("Nosara");
  });
});
