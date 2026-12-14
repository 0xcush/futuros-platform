import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCsv } from "../../lib";
import {
  aggregateSiapRows,
  buildSiapSnapshot,
  decodeSiapCsv,
  metricsFromTotals,
  nationalTotals,
  siapCsvUrl,
  siapStateUnit,
  SIAP_CLAVE_TO_CODE,
  SIAP_LANDING,
  SIAP_SNAPSHOT_REL,
  type SiapSnapshot,
} from "./siap-mex";
import { bakeCells, siapCitationId } from "../../adm1/bake-siap";
import * as SiapMeta from "./siap-mex.meta";
import { ADM1_BY_ISO3 } from "../../../../src/data/adm1-units";
import { slugifyState } from "../../../../src/lib/state-adm1";

// Verbatim rows from Cierre_agricola_mun_2025.csv (fetched 2026-09-30), re-encoded UTF-8.
const FIXTURE = readFileSync(resolve(import.meta.dir, "fixtures/siap-mex-2025-excerpt.csv"), "utf8");
const ROOT = resolve(import.meta.dir, "../../../..");

test("SIAP metadata module: key, landing, methodology, prefix", () => {
  const m = SiapMeta.SOURCES.SIAP!;
  expect(m.key).toBe("SIAP");
  expect(m.url_root).toBe(SIAP_LANDING);
  expect(m.url_root.length).toBeGreaterThan(40);
  for (const t of [m.methodology, m.methodology_en!, m.methodology_pt!]) {
    expect(t.length).toBeGreaterThan(80);
    expect(t).not.toContain("—");
  }
  expect(m.license).toBe("cc-by");
  expect(SiapMeta.PREFIXES).toEqual([["siap-agricola-", "SIAP"]]);
  expect(siapCitationId("michoacan", 2025).startsWith("siap-agricola-")).toBe(true);
});

test("per-year CSV url is a specific record, never the landing", () => {
  for (let y = 2003; y <= 2025; y++) {
    const u = siapCsvUrl(y);
    expect(u).not.toBe(SIAP_LANDING);
    expect(u.endsWith(`&ANIO=${y}`)).toBe(true);
  }
});

test("all 32 INEGI claves resolve to a canonical ADM1 slug (no 404 cells)", () => {
  const slugs = new Set((ADM1_BY_ISO3.MEX ?? []).map((u) => slugifyState(u.name)));
  expect(Object.keys(SIAP_CLAVE_TO_CODE).length).toBe(32);
  for (const c of Object.keys(SIAP_CLAVE_TO_CODE)) {
    const u = siapStateUnit(Number(c));
    expect(u, `clave ${c}`).not.toBeNull();
    expect(slugs.has(u!.slug)).toBe(true);
  }
  expect(siapStateUnit(5)!.slug).toBe("coahuila");
  expect(siapStateUnit(9)!.slug).toBe("ciudad-de-mexico");
  expect(siapStateUnit(15)!.slug).toBe("mexico");
  expect(siapStateUnit(30)!.slug).toBe("veracruz");
  expect(siapStateUnit(33)).toBeNull();
});

test("decodes windows-1252 bytes (SIAP files are not UTF-8)", () => {
  const bytes = new Uint8Array([0x4d, 0x61, 0xed, 0x7a, 0x20, 0x4f, 0x74, 0x6f, 0xf1, 0x6f]);
  expect(decodeSiapCsv(bytes)).toBe("Maíz Otoño");
});

test("aggregates municipio rows to entidad without cross-unit volume sums", () => {
  const agg = aggregateSiapRows(parseCsv(FIXTURE), 2025);
  expect(agg.skipped).toBe(0);
  expect([...agg.byClave.keys()].sort((a, b) => a - b)).toEqual([1, 5, 11, 16]);
  const ags = agg.byClave.get(1)!;
  expect(ags.sembrada_ha).toBe(1950);
  expect(ags.valor_mxn).toBeCloseTo(33392773.2, 1);
  expect(ags.maiz_grano_t).toBeCloseTo(3277.62, 2);
  // Guanajuato: "Semilla de maíz grano" and maguey (miles de lts.) never enter maize tonnes
  const gto = agg.byClave.get(11)!;
  expect(gto.maiz_grano_t).toBe(0);
  expect(gto.sembrada_ha).toBe(550);
  // Coahuila row has a quoted crop name containing a comma: columns must not shift
  expect(agg.byClave.get(5)!.valor_mxn).toBeCloseTo(14571002.16, 2);
  const mic = metricsFromTotals(agg.byClave.get(16)!);
  expect(mic.sembrada_ha).toBe(127);
  expect(mic.siniestrada_pct).toBe(0.79);
  expect(mic.maiz_grano_t).toBe(424);
});

test("rows from another year or outside claves 1..32 are skipped, not patched", () => {
  const rows = parseCsv(FIXTURE);
  expect(aggregateSiapRows(rows, 2024).byClave.size).toBe(0);
  const bad = [{ ...rows[0]!, Idestado: "99" }, { ...rows[0]!, Sembrada: "" }];
  const agg = aggregateSiapRows(bad, 2025);
  expect(agg.byClave.size).toBe(0);
  expect(agg.skipped).toBe(2);
});

test("zero planted area yields null loss rate, not 0 or NaN", () => {
  expect(metricsFromTotals({ sembrada_ha: 0, siniestrada_ha: 0, valor_mxn: 0, maiz_grano_t: 0 }).siniestrada_pct).toBeNull();
});

test("years with <32 entidades are dropped whole; national = sum of states", () => {
  const partial = aggregateSiapRows(parseCsv(FIXTURE), 2025);
  const snap = buildSiapSnapshot([partial], "2026-09-30");
  expect(snap.years).toEqual([]);
  expect(snap.dropped_years).toEqual([2025]);
  const n = nationalTotals(partial);
  expect(n.sembrada_ha).toBeCloseTo(1950 + 1.5 + 550 + 127, 5);
});

test("committed snapshot: 32 entidades x contiguous years, national = sum, 2024+ vintage", () => {
  const snap = JSON.parse(readFileSync(resolve(ROOT, SIAP_SNAPSHOT_REL), "utf8")) as SiapSnapshot;
  expect(snap.entities.length).toBe(32);
  const last = snap.years[snap.years.length - 1]!;
  expect(last).toBeGreaterThanOrEqual(2024);
  for (const e of snap.entities) expect(e.series.map((p) => p.year)).toEqual(snap.years);
  for (const [i, y] of snap.years.entries()) {
    const sum = snap.entities.reduce((s, e) => s + e.series[i]!.sembrada_ha, 0);
    const nat = snap.national_series.find((p) => p.year === y)!;
    expect(Math.abs(sum - nat.sembrada_ha)).toBeLessThanOrEqual(32); // per-state integer rounding only
  }
});

test("bake: one medio-ambiente-clima series per entidad, cited per record, no em-dash", () => {
  const snap = JSON.parse(readFileSync(resolve(ROOT, SIAP_SNAPSHOT_REL), "utf8")) as SiapSnapshot;
  const { cells, citations } = bakeCells(snap, "2026-09-30T00:00:00.000Z");
  expect(cells.length).toBe(32);
  expect(citations.length).toBe(32);
  const last = snap.years[snap.years.length - 1]!;
  for (const { file, cell } of cells) {
    expect(file).toMatch(/^medio-ambiente-clima__MEX__[a-z0-9-]+\.json$/);
    expect((cell.state_series as unknown[]).length).toBeGreaterThanOrEqual(2);
    expect(cell.source_url).toBe(siapCsvUrl(last));
    expect(cell.vintage_year).toBe(last);
  }
  for (const c of citations) {
    expect(String(c.id)).toMatch(/^siap-agricola-mex-[a-z0-9-]+-\d{4}$/);
    expect(c.url).not.toBe(SIAP_LANDING);
    expect(JSON.stringify(c)).not.toContain("—");
  }
});
