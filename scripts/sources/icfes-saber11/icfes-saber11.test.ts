/**
 * icfes-saber11 · zero-network tests. Fixtures are verbatim datos.gov.co
 * responses (__fixtures__/dept-20204.json, recorded 2026-09-30) and the
 * committed derived snapshot (data/icfes-saber11-depto.json).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DANE_TO_ISO_CODE,
  ICFES_CITATION_PREFIX,
  ICFES_PERIODS,
  ICFES_URL_ROOT,
  buildSnapshot,
  icfesCitationId,
  icfesDeptQueryUrl,
  icfesDeptRecordUrl,
  normDane,
  parseDeptRows,
  parseNationalRow,
  slugifyStateName,
  unitForDane,
  type IcfesSnapshot,
} from "./index";
import { cellsFromSnapshot } from "../adm1/bake-icfes";
import { ADM1_BY_ISO3 } from "../../../src/data/adm1-units";
import { slugifyState } from "../../../src/lib/state-adm1";
import { SOURCES, PREFIXES } from "./icfes-saber11.meta";
import { inferSourceKey, lookupSourceMeta } from "../../../src/lib/source-registry";

const here = import.meta.dir;
const P2020 = ICFES_PERIODS.find((p) => p.periodo === "20204")!;
const raw2020 = JSON.parse(readFileSync(resolve(here, "__fixtures__/dept-20204.json"), "utf8"));
const snapshot = JSON.parse(readFileSync(resolve(here, "data/icfes-saber11-depto.json"), "utf8")) as IcfesSnapshot;

describe("department identity", () => {
  test("DANE map covers all 33 geoBoundaries COL units exactly once", () => {
    const codes = Object.values(DANE_TO_ISO_CODE);
    expect(new Set(codes).size).toBe(33);
    const units = ADM1_BY_ISO3.COL!.map((u) => u.code).sort();
    expect([...codes].sort()).toEqual(units);
  });
  test("slug algorithm matches src slugifyState for every COL unit", () => {
    for (const u of ADM1_BY_ISO3.COL!) expect(slugifyStateName(u.name)).toBe(slugifyState(u.name));
  });
  test("normDane accepts 1-2 digit and float-ish codes, rejects junk", () => {
    expect(normDane("5")).toBe("05");
    expect(normDane("05")).toBe("05");
    expect(normDane("5.0")).toBe("05");
    expect(normDane(null)).toBeNull();
    expect(normDane("")).toBeNull();
    expect(normDane("BOGOTA")).toBeNull();
    expect(unitForDane("11")?.slug).toBe("bogota-d-c");
    expect(unitForDane("88")?.slug).toBe(slugifyState("San Andrés y Providencia"));
    expect(unitForDane("76")?.slug).toBe("valle-del-cauca");
    expect(unitForDane("42")).toBeNull();
  });
});

describe("parseDeptRows (verbatim 2020-2 fixture)", () => {
  const pts = parseDeptRows(raw2020, P2020);
  test("33 departments, real values, no imputation", () => {
    expect(pts.length).toBe(33);
    const bog = pts.find((p) => p.slug === "bogota-d-c")!;
    expect(bog.value).toBe(267.02);
    expect(bog.year).toBe(2020);
    for (const p of pts) {
      expect(p.value).toBeGreaterThan(150);
      expect(p.value).toBeLessThan(350);
    }
  });
  test("drops the null-department bucket, unknown codes and non-numeric means", () => {
    const rows = [
      ...raw2020,
      { cod: null, depto: null, mean: "192.1", n_rows: "10", n_students: "10" },
      { cod: "42", depto: "NOWHERE", mean: "250", n_rows: "10", n_students: "10" },
      { cod: "27", depto: "CHOCO", mean: "not-a-number", n_rows: "10", n_students: "10" },
    ];
    const out = parseDeptRows(rows, P2020);
    expect(out.length).toBe(33);
    expect(out.find((p) => p.slug === "choco")!.value).toBe(pts.find((p) => p.slug === "choco")!.value);
  });
  test("merges two raw spellings of one code by row-weighted mean", () => {
    const out = parseDeptRows(
      [
        { cod: "11", depto: "BOGOTA", mean: "200", n_rows: "1", n_students: "1" },
        { cod: "11", depto: "BOGOTÁ", mean: "300", n_rows: "3", n_students: "3" },
      ],
      P2020,
    );
    expect(out).toEqual([{ dane: "11", slug: "bogota-d-c", name: "Bogotá D.C.", year: 2020, value: 275, n_students: 4 }]);
  });
  test("non-array body → []", () => {
    expect(parseDeptRows(null, P2020)).toEqual([]);
    expect(parseDeptRows({ message: "error" }, P2020)).toEqual([]);
  });
  test("national row parse", () => {
    expect(parseNationalRow([{ mean: "248.3512", n_rows: "504872", n_students: "504872" }], P2020)).toEqual({
      year: 2020,
      value: 248.35,
      n_students: 504872,
    });
    expect(parseNationalRow([], P2020)).toBeNull();
  });
});

describe("snapshot + cells", () => {
  test("committed snapshot: 33 departments, >= 2 points each, only listed years", () => {
    const years = new Set(ICFES_PERIODS.map((p) => p.year));
    expect(snapshot.entities.length).toBe(33);
    for (const e of snapshot.entities) {
      expect(e.series.length).toBeGreaterThanOrEqual(2);
      for (const p of e.series) expect(years.has(p.year)).toBe(true);
    }
    expect(snapshot.national_series.map((p) => p.year)).toEqual([...years].sort());
    // Gap years are never present.
    for (const e of snapshot.entities) for (const y of [2018, 2021, 2023]) expect(e.series.some((p) => p.year === y)).toBe(false);
  });
  test("snapshot 2020 rows equal the verbatim fixture (no drift in derivation)", () => {
    for (const p of parseDeptRows(raw2020, P2020)) {
      const e = snapshot.entities.find((x) => x.dane === p.dane)!;
      expect(e.series.find((s) => s.year === 2020)?.value).toBe(p.value);
    }
  });
  test("duplicated-row sittings report distinct students, not doubled rows", () => {
    const nat2022 = snapshot.national_series.find((p) => p.year === 2022)!;
    expect(nat2022.n_students).toBeLessThan(600_000);
  });
  test("buildSnapshot drops single-point entities", () => {
    const s = buildSnapshot(
      [{ period: P2020, depts: parseDeptRows(raw2020, P2020), national: { year: 2020, value: 250, n_students: 1 } }],
      "2026-09-30",
    );
    expect(s.entities.length).toBe(0);
  });
  test("cells: shape, deep links, citation ids", () => {
    const { cells, citations } = cellsFromSnapshot(snapshot);
    expect(cells.length).toBe(33);
    expect(citations.length).toBe(34);
    for (const c of cells) {
      expect(c.citation_id.startsWith(ICFES_CITATION_PREFIX)).toBe(true);
      expect(c.citation_id).toBe(icfesCitationId(c.state_slug, c.last_year));
      expect(c.source_url).not.toBe(ICFES_URL_ROOT);
      expect(c.source_url).toContain("cole_cod_depto_ubicacion");
      expect(c.national_series.length).toBe(c.state_series.length);
      expect(c.vintage_year).toBe(c.last_year);
      expect(JSON.stringify(c)).not.toContain("—");
    }
    for (const r of citations) expect(JSON.stringify(r)).not.toContain("—");
  });
});

describe("registry wiring (per-source module)", () => {
  test("SourceMeta is complete and license is share-alike", () => {
    const m = SOURCES.ICFES!;
    expect(m.url_root).toBe(ICFES_URL_ROOT);
    expect(m.methodology.length).toBeGreaterThan(80);
    expect(m.methodology_en!.length).toBeGreaterThan(80);
    expect(m.methodology_pt!.length).toBeGreaterThan(80);
    expect(m.license).toBe("share-alike");
    expect(PREFIXES).toEqual([["icfes-saber11-", "ICFES"]]);
  });
  test("deep links are strictly more specific than url_root", () => {
    for (const p of ICFES_PERIODS) {
      expect(icfesDeptQueryUrl(p)).not.toBe(ICFES_URL_ROOT);
      for (const d of Object.keys(DANE_TO_ISO_CODE)) expect(icfesDeptRecordUrl(p, d)).not.toBe(ICFES_URL_ROOT);
    }
  });
  test("source-registry resolves icfes-saber11- prefix to ICFES", () => {
    expect(inferSourceKey("icfes-saber11-bogota-2022")).toBe("ICFES");
    expect(lookupSourceMeta("ICFES" as never)?.acronym).toBe("ICFES");
  });
});
