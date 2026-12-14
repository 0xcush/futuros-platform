/**
 * Tests del corte de datos de Nosara y de la plantilla de cooperativa.
 *
 * Todo se lee de disco — sin red. El sondeo de fuentes vive en
 * `ingest-nosara.ts` y se corre a mano; estos tests defienden las invariantes
 * del resultado comprometido:
 *
 *   • ninguna celda con valor sin cita, URL y campo de origen
 *   • ningún hueco disfrazado de cero
 *   • ninguna capa no-leíble sin explicar el bloqueo y la salida
 *   • ningún dato de contacto personal en el padrón de ASADAS
 *   • el pack de preguntas coherente con las celdas que existen de verdad
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateAgainstSchema } from "./validate-schema";

const ROOT = join(import.meta.dir, "..", "..");
const SLICE = join(ROOT, "public", "data", "cr-pilot", "nosara");
const TEMPLATE = join(ROOT, "public", "data", "cr-pilot", "coop-template");
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));

const cellsDoc = read(join(SLICE, "cells.json"));
const layersDoc = read(join(SLICE, "layers.json"));
const asadasDoc = read(join(SLICE, "asadas.json"));
const agriDoc = read(join(SLICE, "agri-zones.json"));
const boundary = read(join(SLICE, "boundary.json"));
const pack = read(join(SLICE, "question-pack.json"));
const schema = read(join(TEMPLATE, "schema.json"));

const COVERAGES = ["official", "modeled", "derived", "gap"];

describe("cells.json — procedencia por celda", () => {
  test("hay celdas y los conteos cuadran", () => {
    expect(cellsDoc.cells.length).toBeGreaterThan(0);
    expect(cellsDoc.counts.total).toBe(cellsDoc.cells.length);
    for (const c of COVERAGES) {
      expect(cellsDoc.cells.filter((x: any) => x.coverage === c)).toHaveLength(
        cellsDoc.counts[c === "gap" ? "gap" : c],
      );
    }
  });

  test("toda celda con valor lleva cita, URL resoluble y campo de origen", () => {
    const valued = cellsDoc.cells.filter((c: any) => c.coverage !== "gap");
    expect(valued.length).toBeGreaterThan(0);
    for (const c of valued) {
      expect(c.citation_id, `${c.cell_id} sin citation_id`).toBeTruthy();
      expect(c.source_url, `${c.cell_id} sin source_url`).toMatch(/^https?:\/\//);
      expect(c.source_field, `${c.cell_id} sin source_field`).toBeTruthy();
      expect(c.value, `${c.cell_id} con valor null pero coverage ${c.coverage}`).not.toBeNull();
      expect(c.notes_es.length, `${c.cell_id} sin nota`).toBeGreaterThan(10);
    }
  });

  // La invariante central: un hueco es una ausencia declarada, nunca un cero.
  test("todo hueco tiene valor null y explica por qué", () => {
    const gaps = cellsDoc.cells.filter((c: any) => c.coverage === "gap");
    expect(gaps.length).toBeGreaterThan(0);
    for (const g of gaps) {
      expect(g.value, `${g.cell_id} es gap pero trae valor`).toBeNull();
      expect(g.confidence).toBe("none");
      expect(g.notes_es.length).toBeGreaterThan(30);
    }
  });

  test("cada celda apunta a una capa del registro", () => {
    const known = new Set(layersDoc.layers.map((l: any) => l.layer_id));
    for (const c of cellsDoc.cells) {
      expect(known.has(c.layer_id), `${c.cell_id} → capa desconocida ${c.layer_id}`).toBe(true);
    }
  });

  test("coverage siempre es uno de los cuatro valores admitidos", () => {
    for (const c of cellsDoc.cells) expect(COVERAGES).toContain(c.coverage);
  });

  test("los cell_id son únicos", () => {
    const ids = cellsDoc.cells.map((c: any) => c.cell_id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  // NASA POWER es reanálisis: llamarlo "official" sería exactamente el tipo de
  // sobre-afirmación que el corte existe para evitar.
  test("la climatología va marcada como modelada, no como oficial", () => {
    const climate = cellsDoc.cells.filter((c: any) => c.layer_id === "nasa-power-climatology");
    expect(climate.length).toBeGreaterThan(0);
    for (const c of climate) expect(["modeled", "derived"]).toContain(c.coverage);
  });

  test("un valor derivado nunca se presenta como oficial", () => {
    const derived = cellsDoc.cells.find((c: any) => c.cell_id === "nosara.area_calculada_km2");
    expect(derived.coverage).toBe("derived");
    expect(derived.notes_es).toMatch(/calculad/i);
  });

  test("las celdas sin unidad declarada lo dicen en vez de inventarla", () => {
    const caudal = cellsDoc.cells.find((c: any) => c.cell_id === "nosara.caudal_total_asadas");
    expect(caudal.unit).toMatch(/n\/d/);
    expect(caudal.notes_es).toMatch(/ADVERTENCIA DE UNIDAD/);
    expect(caudal.confidence).toBe("low");
  });
});

describe("layers.json — registro de capas", () => {
  test("los conteos cuadran con las capas", () => {
    expect(layersDoc.counts.total).toBe(layersDoc.layers.length);
    expect(layersDoc.counts.ingested + layersDoc.counts.catalogued).toBe(layersDoc.layers.length);
  });

  // Si no se pudo leer, hay que decir qué lo impide y qué lo destrabaría.
  test("toda capa no leíble explica su bloqueo y su vía de desbloqueo", () => {
    const blocked = layersDoc.layers.filter((l: any) => l.access !== "wfs");
    expect(blocked.length).toBeGreaterThan(0);
    for (const l of blocked) {
      expect(l.blocker_es, `${l.layer_id} sin blocker_es`).toBeTruthy();
      expect(l.blocker_es.length).toBeGreaterThan(40);
      expect(l.unblock_es, `${l.layer_id} sin unblock_es`).toBeTruthy();
      expect(l.status).toBe("catalogued");
    }
  });

  test("toda capa leída tiene endpoint, type_name y quedó como ingested", () => {
    const live = layersDoc.layers.filter((l: any) => l.access === "wfs");
    expect(live.length).toBeGreaterThan(0);
    for (const l of live) {
      expect(l.endpoint).toMatch(/^https?:\/\//);
      expect(l.type_name).toBeTruthy();
      expect(l.status).toBe("ingested");
      expect(l.blocker_es).toBeNull();
    }
  });

  test("toda capa nombra editor, URL de fuente y postura de licencia", () => {
    for (const l of layersDoc.layers) {
      expect(l.publisher).toBeTruthy();
      expect(l.source_url).toMatch(/^https?:\/\//);
      expect(["open-gov-cr", "unstated"]).toContain(l.license.kind);
      expect(l.relevance_es.length).toBeGreaterThan(40);
    }
  });

  test("una capa cite-only no puede haber producido celdas", () => {
    const citeOnly = layersDoc.layers.filter((l: any) => !l.license.redistribute);
    const producing = new Set(
      cellsDoc.cells.filter((c: any) => c.coverage !== "gap").map((c: any) => c.layer_id),
    );
    for (const l of citeOnly) {
      expect(producing.has(l.layer_id), `${l.layer_id} es cite-only y aportó valores`).toBe(false);
    }
  });

  test("el hueco municipal de Nicoya queda registrado", () => {
    const muni = layersDoc.layers.find((l: any) => l.layer_id === "muni-nicoya-node");
    expect(muni.access).toBe("not-published");
    expect(muni.endpoint).toBeNull();
    expect(muni.blocker_es).toMatch(/Nicoya/);
  });
});

describe("asadas.json — padrón de operadores", () => {
  test("solo trae operadores del distrito de Nosara", () => {
    expect(asadasDoc.operators.length).toBeGreaterThan(0);
    for (const o of asadasDoc.operators) {
      expect(o.district.toUpperCase()).toBe("NOSARA");
      expect(o.canton.toUpperCase()).toBe("NICOYA");
    }
  });

  // Minimización: el piloto necesita el registro operativo, no un directorio.
  // Se inspeccionan los REGISTROS, no el documento entero — las notas del
  // propio corte mencionan esos campos justamente para decir que se omiten.
  test("no publica teléfono, correo, fax ni dirección de oficina", () => {
    const blob = JSON.stringify(asadasDoc.operators);
    expect(blob).not.toMatch(/Tel[ée]fono/i);
    expect(blob).not.toMatch(/Correo/i);
    expect(blob).not.toMatch(/"Fax"/i);
    expect(blob).not.toMatch(/Direcci[óo]n_Oficina/i);
    expect(blob).not.toMatch(/@[a-z0-9.-]+\.(com|cr|org|net)/i);
    // Deliberadamente NO se busca "8 dígitos seguidos" como proxy de teléfono:
    // las coordenadas decimales lo disparan constantemente. El filtro real es
    // por nombre de campo en el ingest, y eso es lo que se verifica arriba.
  });

  // Un defecto del padrón de origen se marca, no se borra: esconderlo haría
  // que el corte pareciera más limpio de lo que la fuente realmente está.
  test("las filas defectuosas del padrón se conservan marcadas", () => {
    const flagged = asadasDoc.operators.flatMap((o: any) =>
      o.communities.filter((c: any) => c.flags.length > 0),
    );
    expect(asadasDoc.upstream_flagged).toBe(flagged.length);
    expect(asadasDoc.upstream_quality_es).toBeTruthy();
    for (const c of flagged) {
      for (const f of c.flags) {
        expect([
          "nombre-ausente-en-origen",
          "sin-geometria",
          "coordenada-fuera-del-distrito",
        ]).toContain(f);
      }
    }
  });

  test("toda comunidad sin marcas cae dentro del entorno del distrito", () => {
    const [w, s, e, n] = boundary.features[0].geometry.coordinates
      .flat(2)
      .reduce(
        (acc: number[], [x, y]: number[]) => [
          Math.min(acc[0], x),
          Math.min(acc[1], y),
          Math.max(acc[2], x),
          Math.max(acc[3], y),
        ],
        [180, 90, -180, -90],
      );
    for (const o of asadasDoc.operators) {
      for (const c of o.communities.filter((x: any) => x.flags.length === 0)) {
        expect(c.lon).toBeGreaterThan(w - 0.05);
        expect(c.lon).toBeLessThan(e + 0.05);
        expect(c.lat).toBeGreaterThan(s - 0.05);
        expect(c.lat).toBeLessThan(n + 0.05);
      }
    }
  });

  test("cada operador trae código, coordenadas y métricas", () => {
    for (const o of asadasDoc.operators) {
      expect(o.operator_id).toMatch(/^\d{5}-\d{4}$/);
      expect(typeof o.lat).toBe("number");
      expect(typeof o.lon).toBe("number");
      expect(o.metrics).toBeTruthy();
    }
  });

  test("la suma de población abastecida coincide con la celda derivada", () => {
    const sum = asadasDoc.operators.reduce(
      (a: number, o: any) => a + (o.metrics.poblacion_abastecida ?? 0),
      0,
    );
    const cell = cellsDoc.cells.find((c: any) => c.cell_id === "nosara.poblacion_abastecida_asadas");
    expect(cell.value).toBe(sum);
    // Población servida ≠ población censal: la nota tiene que decirlo.
    expect(cell.notes_es).toMatch(/NO.*censal|no debe leerse/i);
  });

  test("declara la advertencia de unidad de los campos de caudal", () => {
    expect(asadasDoc.unit_warnings_es.join(" ")).toMatch(/unidad/i);
  });
});

describe("agri-zones.json y límite oficial", () => {
  test("las zonas son del cantón de Nicoya y dos están en el área piloto", () => {
    expect(agriDoc.zones.length).toBeGreaterThan(0);
    for (const z of agriDoc.zones) expect(z.canton_code).toBe("502");
    expect(agriDoc.zones.filter((z: any) => z.in_pilot_area)).toHaveLength(2);
  });

  test("el límite es la geometría oficial del distrito, con procedencia", () => {
    expect(boundary.features).toHaveLength(1);
    const f = boundary.features[0];
    expect(f.properties.DISTRITO).toBe("Nosara");
    expect(f.properties["CÓDIGO_DTA"]).toBe(50206);
    expect(f.geometry.type).toBe("MultiPolygon");
    expect(boundary.provenance.endpoint).toMatch(/^https:\/\//);
    expect(boundary.provenance.layer_id).toBe("ign-dta-distrito");
  });

  test("el área oficial y la recalculada difieren menos de 1 %", () => {
    const official = cellsDoc.cells.find((c: any) => c.cell_id === "nosara.area_oficial_km2").value;
    const computed = cellsDoc.cells.find((c: any) => c.cell_id === "nosara.area_calculada_km2").value;
    expect(Math.abs(computed - official) / official).toBeLessThan(0.01);
  });
});

describe("plantilla de cooperativa", () => {
  test("el fixture vacío valida contra el esquema", () => {
    const errors = validateAgainstSchema(read(join(TEMPLATE, "fixture-empty.json")), schema);
    expect(errors).toEqual([]);
  });

  test("el fixture de ejemplo valida contra el esquema", () => {
    const errors = validateAgainstSchema(read(join(TEMPLATE, "fixture-example.json")), schema);
    expect(errors).toEqual([]);
  });

  test("ambos fixtures se declaran sintéticos y sin consentimiento", () => {
    for (const f of ["fixture-empty.json", "fixture-example.json"]) {
      const doc = read(join(TEMPLATE, f));
      expect(doc.provenance.source).toBe("fixture");
      expect(doc.provenance.consent.granted).toBe(false);
      expect(doc.provenance.consent.scope).toBe("none");
    }
  });

  test("el ejemplo se identifica como no-real en su nombre y en su id", () => {
    const ex = read(join(TEMPLATE, "fixture-example.json"));
    expect(ex.coop_id).toMatch(/^ejemplo-/);
    expect(ex.name).toMatch(/ejemplo|sint[ée]tico/i);
  });

  test("el fixture vacío no contiene ningún valor inventado", () => {
    const empty = read(join(TEMPLATE, "fixture-empty.json"));
    expect(empty.parcels).toEqual([]);
    expect(empty.production).toEqual([]);
    for (const v of Object.values(empty.members)) expect(v).toBeNull();
  });

  test("el esquema exige procedencia y consentimiento", () => {
    expect(schema.required).toContain("provenance");
    expect(schema.properties.provenance.required).toContain("consent");
    expect(schema.properties.provenance.properties.consent.required).toContain("scope");
  });

  test("el validador rechaza una propiedad no permitida", () => {
    const bad = { ...read(join(TEMPLATE, "fixture-empty.json")), campo_inventado: 1 };
    expect(validateAgainstSchema(bad, schema).length).toBeGreaterThan(0);
  });

  test("el validador rechaza un tipo equivocado", () => {
    const bad = read(join(TEMPLATE, "fixture-example.json"));
    bad.members.total = "cuarenta y dos";
    expect(validateAgainstSchema(bad, schema).some((e) => e.message.includes("tipo"))).toBe(true);
  });

  test("el validador rechaza un enum fuera de rango", () => {
    const bad = read(join(TEMPLATE, "fixture-example.json"));
    bad.parcels[0].water_source = "acueducto marciano";
    expect(validateAgainstSchema(bad, schema).some((e) => e.message.includes("enum"))).toBe(true);
  });

  test("los campos conciliables apuntan a capas reales del registro", () => {
    const known = new Set(layersDoc.layers.map((l: any) => l.layer_id));
    const refs: string[] = [];
    const walk = (node: any) => {
      if (!node || typeof node !== "object") return;
      if (typeof node["x-reconciles-with"] === "string") refs.push(node["x-reconciles-with"]);
      for (const v of Object.values(node)) walk(v);
    };
    walk(schema);
    expect(refs.length).toBeGreaterThan(0);
    // Algunos apuntan a registros externos (INFOCOOP) que no son capas del corte.
    const layerRefs = refs.filter((r) => /^[a-z0-9-]+$/.test(r));
    for (const r of layerRefs) expect(known.has(r), `x-reconciles-with desconocido: ${r}`).toBe(true);
  });
});

describe("question-pack.json — coherencia con el corte", () => {
  test("tiene entre 10 y 20 preguntas y los conteos cuadran", () => {
    expect(pack.questions.length).toBeGreaterThanOrEqual(10);
    expect(pack.questions.length).toBeLessThanOrEqual(20);
    expect(pack.counts.total).toBe(pack.questions.length);
    expect(pack.counts.live + pack.counts.partial + pack.counts.cant_answer).toBe(
      pack.questions.length,
    );
  });

  test("hay preguntas en vivo y preguntas que no se pueden responder", () => {
    expect(pack.counts.live).toBeGreaterThan(0);
    expect(pack.counts.cant_answer).toBeGreaterThan(0);
  });

  // El corazón del pack: el estado no puede contradecir a las celdas.
  test("el estado de cada pregunta se sostiene en las celdas reales", () => {
    for (const q of pack.questions) {
      const cells = q.requires.map((id: string) =>
        cellsDoc.cells.find((c: any) => c.cell_id === id),
      );
      const hasGap = cells.some((c: any) => !c || c.coverage === "gap" || c.value === null);
      if (q.status === "cant-answer") {
        expect(hasGap, `${q.id} marcada cant-answer sin hueco real`).toBe(true);
        expect(q.blocked_by.length).toBeGreaterThan(0);
      } else {
        expect(hasGap, `${q.id} marcada ${q.status} pero le falta una celda`).toBe(false);
        expect(q.blocked_by).toEqual([]);
      }
    }
  });

  test("las preguntas live no dependen de ninguna celda con salvedad", () => {
    for (const q of pack.questions.filter((x: any) => x.status === "live")) {
      for (const id of q.requires) {
        const c = cellsDoc.cells.find((x: any) => x.cell_id === id);
        expect(c.confidence, `${q.id} → ${id} con confianza baja pero marcada live`).not.toBe("low");
      }
    }
  });

  test("cada pregunta responde a un público y explica por qué importa", () => {
    const audiences = ["municipalidad", "asada", "cooperativa", "regulador"];
    for (const q of pack.questions) {
      expect(q.audience.length).toBeGreaterThan(0);
      for (const a of q.audience) expect(audiences).toContain(a);
      expect(q.why_es.length).toBeGreaterThan(40);
      expect(q.answer_shape_es.length).toBeGreaterThan(40);
    }
  });

  test("toda celda referida por una pregunta en vivo trae su cita", () => {
    for (const q of pack.questions.filter((x: any) => x.status !== "cant-answer")) {
      for (const c of q.cells) {
        expect(c.present).toBe(true);
        expect(c.citation_id).toBeTruthy();
        expect(c.source_url).toMatch(/^https?:\/\//);
      }
    }
  });

  test("los ids de pregunta son únicos", () => {
    const ids = pack.questions.map((q: any) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
