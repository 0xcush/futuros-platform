/**
 * secop-col.test.ts · zero-network tests for the SECOP II department layer.
 * Fixture: fixtures/secop-col-grouped.json is a verbatim recording of the
 * grouped SoQL response (2022-2025, Chocó, Vaupés, San Andrés, No Definido),
 * retrieved 2026-09-30.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  aggregateSecopRows,
  buildSecopSeriesCells,
  directShare,
  isDirectAward,
  pointCellFromSeries,
  secopCitationId,
  secopDeptQueryUrl,
  secopDeptRecordUrl,
  SECOP_CITATION_PREFIX,
  SECOP_DEPT_TO_UNIT,
  SECOP_URL_ROOT,
  type SecopRawRow,
  type SecopSnapshot,
} from "./secop-col";
import * as Meta from "./secop-col.meta";
import { ADM1_BY_ISO3 } from "../../../../src/data/adm1-units";
import { slugifyState } from "../../../../src/lib/state-adm1";

const FIXTURE = JSON.parse(
  readFileSync(resolve(import.meta.dir, "fixtures/secop-col-grouped.json"), "utf8"),
) as SecopRawRow[];

function snapFrom(rows: SecopRawRow[]): SecopSnapshot {
  return {
    dataset: "jbjy-vk9h",
    source_name: "test",
    query_url: secopDeptQueryUrl(),
    retrieved_at: "2026-09-30",
    ...aggregateSecopRows(rows),
  };
}

describe("secop-col · unit mapping", () => {
  test("every COL ADM1 unit is mapped exactly once with its canonical slug", () => {
    const units = ADM1_BY_ISO3.COL!;
    const mapped = Object.values(SECOP_DEPT_TO_UNIT);
    expect(mapped.length).toBe(units.length);
    for (const u of units) {
      const hit = mapped.find((m) => m.slug === slugifyState(u.name));
      expect(hit?.name).toBe(u.name);
    }
  });
});

describe("secop-col · parser", () => {
  const agg = aggregateSecopRows(FIXTURE);

  test("drops the No Definido bucket from departments but keeps it nationally", () => {
    expect(agg.departments.map((d) => d.slug)).toEqual(["choco", "san-andres-y-providencia", "vaupes"]);
    const nat2025 = agg.national.find((a) => a.year === 2025)!;
    const deptSum = agg.departments.reduce(
      (s, d) => s + (d.years.find((y) => y.year === 2025)?.contracts ?? 0),
      0,
    );
    expect(nat2025.contracts).toBeGreaterThan(deptSum);
  });

  test("Chocó 2025 matches the live probe (3,613 contracts, 37.5% direct)", () => {
    const choco = agg.departments.find((d) => d.slug === "choco")!;
    const y = choco.years.find((a) => a.year === 2025)!;
    expect(y.contracts).toBe(3613);
    expect(Math.round(y.value_cop / 1e9)).toBe(1037);
    expect(directShare(y)).toBe(37.5);
  });

  test("direct award is the plain modality only", () => {
    expect(isDirectAward("Contratación directa")).toBe(true);
    expect(isDirectAward("Contratación Directa (con ofertas)")).toBe(false);
    expect(isDirectAward("Contratación régimen especial")).toBe(false);
    expect(isDirectAward(undefined)).toBe(false);
  });

  test("out-of-window years, junk numbers and unknown departments are dropped, never guessed", () => {
    const a = aggregateSecopRows([
      { departamento: "Chocó", y: "2019", m: "Contratación directa", n: "5", v: "10" },
      { departamento: "Chocó", y: "2026", m: "Contratación directa", n: "5", v: "10" },
      { departamento: "Chocó", y: "2024", m: "Contratación directa", n: "x", v: "10" },
      { departamento: "Atlantis", y: "2024", m: "Contratación directa", n: "5", v: "10" },
    ]);
    expect(a.departments.length).toBe(0);
    expect(a.unmapped_departments).toEqual(["Atlantis"]);
  });

  test("a department with one year is skipped (no imputation, minPoints 2)", () => {
    const { cells } = buildSecopSeriesCells(
      snapFrom([{ departamento: "Chocó", y: "2025", m: "Contratación directa", n: "5", v: "100" }]),
    );
    expect(cells.length).toBe(0);
  });
});

describe("secop-col · cells + citations", () => {
  const { cells, citations } = buildSecopSeriesCells(snapFrom(FIXTURE));

  test("one cell and one uniquely-prefixed citation per department", () => {
    expect(cells.length).toBe(3);
    expect(citations.length).toBe(3);
    for (const c of citations) expect(c.id.startsWith(SECOP_CITATION_PREFIX)).toBe(true);
    expect(cells[0]!.citation_id).toBe(secopCitationId("choco", 2025));
    expect(citations.every((c) => !c.source.includes("—") && !c.title.includes("—"))).toBe(true);
  });

  test("cell shape matches the adm1-series contract", () => {
    const c = cells.find((x) => x.state_slug === "choco")!;
    expect(c.parameter).toBe("gobernanza-democratica");
    expect(c.first_year).toBe(2022);
    expect(c.last_year).toBe(2025);
    expect(c.state_series.length).toBeGreaterThanOrEqual(2);
    expect(c.national_series.length).toBe(c.state_series.length);
    expect(c.detail.map((d) => d.col)).toEqual([
      "secop_col_contracts_count_dept",
      "secop_col_contract_value_dept",
      "secop_col_direct_award_value_dept",
    ]);
    expect(c.notes_es).toContain("sede de la entidad contratante");
  });

  test("deep links are strictly more specific than url_root and per-department", () => {
    const urls = new Set(cells.map((c) => c.source_url));
    expect(urls.size).toBe(cells.length);
    for (const u of urls) {
      expect(u).not.toBe(SECOP_URL_ROOT);
      expect(u.startsWith("https://www.datos.gov.co/resource/jbjy-vk9h.json?")).toBe(true);
    }
    expect(secopDeptRecordUrl("San Andrés, Providencia y Santa Catalina")).toContain(
      encodeURIComponent("departamento = 'San Andrés, Providencia y Santa Catalina'"),
    );
  });

  test("point cell anchors on the same computation for the same year", () => {
    const c = cells.find((x) => x.state_slug === "choco")!;
    const p = pointCellFromSeries(c, "state:x", "2026-09-30T00:00:00.000Z")!;
    expect(p.vintage_year).toBe(2025);
    expect(p.state_value).toBe(c.state_last);
    expect(p.national_value).toBe(c.national_last!);
    expect(p.coverage).toBe("official");
  });
});

describe("secop-col · registry metadata", () => {
  test("SECOP_COL meta is complete and share-alike", () => {
    const m = Meta.SOURCES.SECOP_COL!;
    expect(m.url_root).toBe(SECOP_URL_ROOT);
    expect(m.methodology.length).toBeGreaterThan(80);
    expect(m.methodology_en!.length).toBeGreaterThan(80);
    expect(m.methodology_pt!.length).toBeGreaterThan(80);
    expect(m.license).toBe("share-alike");
  });

  test("the citation prefix resolves to SECOP_COL and does not shadow ocds-*", () => {
    expect(Meta.PREFIXES).toEqual([["secop-dept-", "SECOP_COL"]]);
    expect("ocds-col-2025".startsWith("secop-dept-")).toBe(false);
  });
});
