/**
 * ingest-basedosdados.test.ts — offline. Two jobs:
 *   (a) unit-test the pure helpers the ingest derives values with;
 *   (b) REGRESSION-test the committed artifacts against figures whose true value
 *       is known independently of Base dos Dados — so a silent upstream change,
 *       a unit slip, or a mis-joined column is caught here rather than on a
 *       stakeholder's screen.
 *
 * The reference values below are IBGE's own published figures, not BD's.
 */
import { expect, test } from "bun:test";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { latestYear, round, assertColumnsPopulated } from "./ingest-basedosdados.ts";

const STORE = join(import.meta.dir, "..", "public", "data", "basedosdados");
const has = existsSync(join(STORE, "_index.json"));
const read = (rel: string) => JSON.parse(readFileSync(join(STORE, rel), "utf8"));

// ── helpers ─────────────────────────────────────────────────────────────────

test("latestYear ignores rows whose value column is empty", () => {
  const rows = [
    { ano: "2019", pib: "10" },
    { ano: "2023", pib: "" },      // newer year, but no value → must not win
    { ano: "2021", pib: "30" },
  ];
  expect(latestYear(rows, "pib")).toBe(2021);
});

test("latestYear returns 0 when nothing is usable, so the caller can skip", () => {
  expect(latestYear([{ ano: "2020", pib: "" }], "pib")).toBe(0);
  expect(latestYear([], "pib")).toBe(0);
});

test("round keeps the precision the source actually has", () => {
  expect(round(66872.8412, 2)).toBe(66872.84);
  expect(round(641.44, 1)).toBe(641.4);
  expect(round(5, 2)).toBe(5);
});

test("assertColumnsPopulated throws on an all-empty column and passes a sparse one", () => {
  expect(() => assertColumnsPopulated("t.json", ["a", "b"], [[1, null], [2, null]]))
    .toThrow("selector bug");
  expect(() => assertColumnsPopulated("t.json", ["a", "b"], [[1, null], [2, 7]])).not.toThrow();
  expect(() => assertColumnsPopulated("t.json", ["a"], [])).toThrow("no rows");
});

// ── committed-artifact regression ───────────────────────────────────────────

test.if(has)("the municipal panel covers all 5,570 Brazilian municipalities", () => {
  const p = read("municipio/panel.json");
  expect(p.rows.length).toBe(5570);
  expect(p.grain).toBe("municipio");
  expect(p.country).toBe("BRA");
  const ids = p.rows.map((r: any[]) => r[0]);
  expect(new Set(ids).size).toBe(5570);
  for (const id of ids) expect(String(id)).toMatch(/^\d{7}$/);
});

test.if(has)("São Paulo reproduces IBGE's own published 2021 figures", () => {
  const p = read("municipio/panel.json");
  const i = Object.fromEntries(p.columns.map((c: string, n: number) => [c, n]));
  const sp = p.rows.find((r: any[]) => r[0] === "3550308")!;
  expect(sp[i.nome]).toBe("São Paulo");
  expect(sp[i.sigla_uf]).toBe("SP");
  // IBGE, PIB dos Municípios 2021: R$ 828,980,608 thousand.
  expect(sp[i.pib]).toBe(828_980_608_000);
  // IBGE population estimate, São Paulo município 2021.
  expect(sp[i.populacao]).toBe(12_396_372);
  // IBGE's published per-capita for the same pairing, to the cent.
  expect(sp[i.pib_per_capita]).toBeCloseTo(66_872.84, 2);
});

test.if(has)("every per-capita and rate value is recomputable from the panel itself", () => {
  const p = read("municipio/panel.json");
  const i = Object.fromEntries(p.columns.map((c: string, n: number) => [c, n]));
  let checkedPc = 0, checkedRate = 0;
  for (const r of p.rows) {
    if (r[i.pib] !== null && r[i.populacao] && r[i.pib_per_capita] !== null) {
      expect(r[i.pib_per_capita]).toBeCloseTo(r[i.pib] / r[i.populacao], 1);
      checkedPc++;
    }
    if (r[i.obitos] !== null && r[i.poblacion_ano_obitos] && r[i.tasa_mortalidad_100k] !== null) {
      expect(r[i.tasa_mortalidad_100k]).toBeCloseTo(
        (r[i.obitos] / r[i.poblacion_ano_obitos]) * 100_000, 0,
      );
      checkedRate++;
    }
  }
  expect(checkedPc).toBeGreaterThan(5_000);
  expect(checkedRate).toBeGreaterThan(5_000);
});

test.if(has)("PIB is the SAME vintage as the population it is divided by", () => {
  // The per-capita is only honest if numerator and denominator share a year.
  const p = read("municipio/panel.json");
  expect(p.vintages.pib).toBe(p.vintages.populacao);
});

test.if(has)("each indicator keeps its OWN vintage — no blended `latest`", () => {
  const p = read("municipio/panel.json");
  expect(p.vintages.ideb).toBeGreaterThan(p.vintages.pib);      // IDEB 2023 > PIB 2021
  expect(p.vintages.mortalidad).toBeLessThan(p.vintages.pib);   // SIM 2019 < PIB 2021
  for (const ind of p.indicators) {
    expect(ind.citation_id).toMatch(/^bd-/);
    expect(ind.source_url).toContain("?table=");
    expect(ind.origin_url).not.toContain("basedosdados.org");
  }
});

test.if(has)("summed municipal PIB reproduces IBGE's national 2021 accounts", () => {
  const p = read("municipio/panel.json");
  const i = Object.fromEntries(p.columns.map((c: string, n: number) => [c, n]));
  const pib = p.rows.reduce((s: number, r: any[]) => s + (r[i.pib] ?? 0), 0);
  const pop = p.rows.reduce((s: number, r: any[]) => s + (r[i.populacao] ?? 0), 0);
  // IBGE Sistema de Contas Nacionais 2021: PIB ≈ R$ 9.012 trillion.
  expect(pib / 1e12).toBeCloseTo(9.012, 2);
  // IBGE population estimate for Brazil, 1 July 2021.
  expect(pop).toBe(213_317_639);
});

test.if(has)("the UF panel has all 27 federative units and 5,570 municipalities", () => {
  const u = read("uf/panel.json");
  const i = Object.fromEntries(u.columns.map((c: string, n: number) => [c, n]));
  expect(u.rows.length).toBe(27);
  expect(u.rows.reduce((s: number, r: any[]) => s + r[i.municipios], 0)).toBe(5570);
  expect(u.rows.map((r: any[]) => r[0])).toContain("SP");
  expect(u.rows.map((r: any[]) => r[0])).toContain("DF");
  // Fiscal columns must be populated for every state — the SICONFI regression.
  for (const r of u.rows) expect(r[i.receitas_orcamentarias]).toBeGreaterThan(0);
});

test.if(has)("UF IDEB comes from INEP's own aggregate, never averaged from municipios", () => {
  const u = read("uf/panel.json");
  const ideb = u.indicators.find((x: any) => x.key === "ideb_uf");
  expect(ideb.bd_table).toBe("br_inep_ideb.uf");
  expect(ideb.note_es).toContain("no promedio de municipios");
});

test.if(has)("the join directory carries the codes that make other datasets joinable", () => {
  const d = read("directory/municipio.json");
  expect(d.rows.length).toBe(5570);
  for (const c of ["id_municipio", "id_municipio_tse", "id_municipio_rf", "sigla_uf"]) {
    expect(d.columns).toContain(c);
  }
});

test.if(has)("the manifest is honest about what GCP would unlock", () => {
  const m = read("_index.json");
  expect(m.access.bigquery_configured).toBe(false);
  expect(m.access.needs_gcp_for.length).toBeGreaterThan(0);
  for (const b of m.blocked) {
    expect(b.why_es).toContain("GCP_PROJECT_ID");
    expect(b.probe_sql).toContain("basedosdados.");
  }
  // Nothing may be silently dropped: skipped slices are recorded too.
  expect(Array.isArray(m.skipped)).toBe(true);
});

test.if(has)("every table records the keyless object it was actually read from", () => {
  const m = read("_index.json");
  expect(m.tables.length).toBeGreaterThanOrEqual(6);
  for (const t of m.tables) {
    expect(t.download_url).toStartWith(
      "https://storage.googleapis.com/basedosdados-public/one-click-download/",
    );
    expect(t.rows_read).toBeGreaterThan(0);
    expect(t.producer).toBeTruthy();
    expect(t.origin_url).not.toContain("basedosdados.org");
  }
});
