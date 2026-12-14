// Grounding tests for the Colombia crisis corpus. Run with `bun test`.
//
// These are the API-key-free half of the assistant's Colombia evals: they drive
// the real DatasetSpecs against the real files on disk, so they catch the
// failures that actually matter here without a model in the loop.
//
//   1. a synthetic record can never arrive carrying a citation (the one failure
//      that would turn a pitch demo into published fake casualty data);
//   2. an official figure always arrives WITH its citation and matches the
//      transcript exactly;
//   3. the citation records duplicated into colombia-corpus.ts still agree with
//      citations-colombia.json on disk;
//   4. the filters the catalog line promises (state, slug, sector, status…)
//      actually filter, so "¿cuántos albergues hay en Risaralda?" is answerable.
//
// The six model-in-the-loop cases live in scripts/chat-eval.ts and need a key.

import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COLOMBIA_CITATIONS, COLOMBIA_DATASETS, DEMO_STAMP, fold } from "./colombia-corpus.js";
import { DATASETS, getDatasetSpec, type DatasetSpec } from "./datasets.js";
import type { ChatLang } from "./types.js";

const DATA = join(import.meta.dir, "..", "..", "public", "data");
const ES: ChatLang = "es";

function load(rel: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(DATA, rel), "utf8")) as Record<string, unknown>;
}

/** Every entry a spec's index file holds, unfiltered. */
function entries(spec: DatasetSpec): Record<string, unknown>[] {
  if (spec.addressing.mode !== "index") throw new Error(`${spec.id} is not an index dataset`);
  const file = load(spec.addressing.indexPath);
  const key = spec.addressing.arrayKey;
  return (key ? file[key] : file) as Record<string, unknown>[];
}

/** Entries surviving `args`, projected. */
function query(id: string, args: Record<string, unknown> = {}) {
  const spec = getDatasetSpec(id);
  if (!spec) throw new Error(`dataset ${id} is not registered`);
  const matched = spec.match ? entries(spec).filter((e) => spec.match!(e, args)) : entries(spec);
  return matched.map((e) => spec.project(e, ES, {}));
}

const COLOMBIA_IDS = COLOMBIA_DATASETS.map((d) => d.id);

/* ── registration ─────────────────────────────────────────────────────── */

test("every Colombia dataset is registered in the global registry exactly once", () => {
  for (const id of COLOMBIA_IDS) {
    expect(DATASETS.filter((d) => d.id === id)).toHaveLength(1);
  }
  expect(new Set(COLOMBIA_IDS).size).toBe(COLOMBIA_IDS.length);
});

test("every Colombia dataset points at a file that exists and is populated", () => {
  for (const spec of COLOMBIA_DATASETS) {
    expect(entries(spec).length).toBeGreaterThan(0);
  }
});

/* ── the provenance rule ──────────────────────────────────────────────── */

test("synthetic records carry the demo stamp and NEVER a citation", () => {
  const syntheticDatasets = ["colombia-albergues", "colombia-fondo", "colombia-obras", "colombia-zonas"];
  for (const id of syntheticDatasets) {
    const rows = query(id);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.citations ?? []).toHaveLength(0);
      expect(r.citationIds ?? []).toHaveLength(0);
      expect((r.data as Record<string, unknown>).origen).toBe(DEMO_STAMP);
      expect((r.data as Record<string, unknown>).citation_id).toBeUndefined();
    }
  }
});

test("the two reconstructed balance snapshots are stamped demo, the official one is cited", () => {
  const rows = query("colombia-balance");
  expect(rows).toHaveLength(3);
  const official = rows.filter((r) => (r.citations ?? []).length > 0);
  expect(official).toHaveLength(1);
  expect((official[0].data as Record<string, unknown>).procedencia).toBe("oficial_transcrito");
  const demo = rows.filter((r) => (r.citations ?? []).length === 0);
  expect(demo).toHaveLength(2);
  for (const r of demo) expect((r.data as Record<string, unknown>).origen).toBe(DEMO_STAMP);
});

test("official records always arrive with a resolvable citation record", () => {
  for (const id of ["colombia-alocucion", "colombia-contexto", "colombia-promesas", "colombia-alivios"]) {
    const rows = query(id);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      const cites = r.citations ?? [];
      expect(cites.length).toBeGreaterThan(0);
      for (const c of cites) {
        expect(c.id).toBeTruthy();
        expect(c.url).toBeTruthy();
        expect(COLOMBIA_CITATIONS[c.id]).toBeDefined();
      }
    }
  }
});

test("the inline citation records match citations-colombia.json on disk", () => {
  const onDisk = load("colombia/fixtures/citations-colombia.json").citations as Record<string, unknown>[];
  expect(onDisk.length).toBe(Object.keys(COLOMBIA_CITATIONS).length);
  for (const c of onDisk) {
    const mine = COLOMBIA_CITATIONS[String(c.id)];
    expect(mine).toBeDefined();
    expect(mine.source).toBe(String(c.source));
    expect(mine.title).toBe(String(c.title));
    expect(mine.url).toBe(String(c.url));
    expect(mine.year).toBe(Number(c.year));
  }
});

/* ── the figures the President actually read ──────────────────────────── */

test("the official balance reproduces the 2026-08-12 figures exactly", () => {
  const official = query("colombia-balance", { status: "oficial_transcrito" });
  expect(official).toHaveLength(1);
  const figures = (official[0].data as Record<string, unknown>).cifras as Record<string, number>;
  expect(figures).toEqual({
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
  });
});

test("the address section carrying the balance repeats the same 16 figures", () => {
  const rows = query("colombia-alocucion", { id: "balance-ungrd" });
  expect(rows).toHaveLength(1);
  const cifras = (rows[0].data as Record<string, unknown>).cifras as { label: string; value: number }[];
  expect(cifras).toHaveLength(16);
  const byLabel = new Map(cifras.map((f) => [f.label, f.value]));
  expect(byLabel.get("Muertos")).toBe(265);
  expect(byLabel.get("Desaparecidos")).toBe(496);
  expect(byLabel.get("Familias afectadas")).toBe(25872);
});

test("every address section keeps the auto-translation it was reconstructed from", () => {
  for (const r of query("colombia-alocucion")) {
    const d = r.data as Record<string, unknown>;
    expect(d.procedencia_de_la_cita).toBe("reconstruida_de_traduccion");
    expect(String(d.texto_en_traduccion_automatica ?? "").length).toBeGreaterThan(40);
  }
});

/* ── the guards the model reads before answering ──────────────────────── */

test("the provenance rule note is reachable and names both dataset classes", () => {
  const rows = query("colombia-contexto", { id: "data-real-vs-demostracion" });
  expect(rows).toHaveLength(1);
  const nota = String((rows[0].data as Record<string, unknown>).nota);
  expect(nota).toContain("colombia-balance");
  expect(nota).toContain("DEMOSTRACIÓN");
});

test("the fund note states the fund does not legally exist yet", () => {
  const rows = query("colombia-contexto", { id: "estado-del-fondo-milagro" });
  expect(rows).toHaveLength(1);
  const nota = String((rows[0].data as Record<string, unknown>).nota);
  expect(nota).toContain("no existe jurídicamente");
  expect(nota).toContain("cada peso girado quedará expuesto");
});

test("every synthetic dataset warns about demo records in its catalog summary", () => {
  for (const id of ["colombia-albergues", "colombia-fondo", "colombia-obras"]) {
    const spec = getDatasetSpec(id)!;
    expect(spec.summary).toContain("DEMOSTRACION");
  }
});

/* ── the filters the catalog lines promise ────────────────────────────── */

test("albergues filter by department, by name or by DIVIPOLA code", () => {
  const byName = query("colombia-albergues", { state: "Risaralda" });
  const byCode = query("colombia-albergues", { state: "66" });
  const folded = query("colombia-albergues", { state: "risaralda" });
  expect(byName.length).toBeGreaterThan(0);
  expect(byCode.length).toBe(byName.length);
  expect(folded.length).toBe(byName.length);
  expect(byName.length).toBeLessThan(query("colombia-albergues").length);
  for (const r of byName) {
    expect((r.data as Record<string, unknown>).departamento).toBe("Risaralda");
  }
});

test("albergues filter by municipality", () => {
  const rows = query("colombia-albergues", { slug: "Quibdó" });
  expect(rows.length).toBeGreaterThan(0);
  for (const r of rows) expect((r.data as Record<string, unknown>).municipio).toBe("Quibdó");
});

test("zonas separate departments from municipalities", () => {
  const depts = query("colombia-zonas", { level: "departamento" });
  const munis = query("colombia-zonas", { level: "municipio" });
  expect(depts).toHaveLength(14);
  expect(munis.length).toBeGreaterThan(20);
  expect(depts.length + munis.length).toBe(query("colombia-zonas").length);
});

test("obras filter by sector and by status", () => {
  const educacion = query("colombia-obras", { sector: "educacion" });
  expect(educacion.length).toBeGreaterThan(0);
  for (const r of educacion) expect((r.data as Record<string, unknown>).sector).toBe("educacion");
  const entregadas = query("colombia-obras", { status: "entregado" });
  expect(entregadas.length).toBeGreaterThan(0);
  expect(entregadas.length).toBeLessThan(educacion.length + query("colombia-obras").length);
});

test("fondo entries filter by direction and by counterparty type", () => {
  const aportes = query("colombia-fondo", { status: "in" });
  const giros = query("colombia-fondo", { status: "out" });
  expect(aportes.length).toBeGreaterThan(0);
  expect(giros.length).toBeGreaterThan(0);
  expect(aportes.length + giros.length).toBe(query("colombia-fondo").length);
  const nacion = query("colombia-fondo", { type: "nacion" });
  expect(nacion.length).toBeGreaterThan(0);
  for (const r of nacion) expect((r.data as Record<string, unknown>).tipo_contraparte).toBe("nacion");
});

test("the five relief measures are all still 'anunciado'", () => {
  const rows = query("colombia-alivios");
  expect(rows).toHaveLength(5);
  for (const r of rows) expect((r.data as Record<string, unknown>).estado).toBe("anunciado");
});

test("a non-Colombian country filter excludes every Colombia dataset", () => {
  for (const id of COLOMBIA_IDS) {
    expect(query(id, { country: "BRA" })).toHaveLength(0);
    expect(query(id, { country: "COL" }).length).toBeGreaterThan(0);
  }
});

test("fold normalizes accents and case so Chocó and choco are one token", () => {
  expect(fold("Chocó")).toBe("choco");
  expect(fold("QUINDÍO")).toBe("quindio");
  expect(fold(undefined)).toBe("");
});
