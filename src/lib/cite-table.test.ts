import { expect, test } from "bun:test";
import { isSourceColumnHeader, normalizeTableCites } from "./cite-table";

test("detects source column headers in es/en/pt", () => {
  expect(isSourceColumnHeader("Fuente")).toBe(true);
  expect(isSourceColumnHeader("**Source**")).toBe(true);
  expect(isSourceColumnHeader("Fonte")).toBe(true);
  expect(isSourceColumnHeader("Valor")).toBe(false);
});

test("moves cites from a trailing Fuente column onto the value cell", () => {
  const header = ["Indicador", "Valor", "Año", "Fuente"];
  const rows = [
    ["Mortalidad infantil", "10,3 %", "2023", "[[cite:wb-inf-arg-2023]]"],
    ["Esperanza de vida", "77,5 años", "2022", "[[cite:wb-le-arg-2022]]"],
  ];
  const out = normalizeTableCites(header, rows);
  expect(out.header).toEqual(["Indicador", "Valor", "Año"]);
  expect(out.rows[0][1]).toBe("10,3 % [[cite:wb-inf-arg-2023]]");
  expect(out.rows[1][1]).toBe("77,5 años [[cite:wb-le-arg-2022]]");
});

test("leaves tables without a source column unchanged", () => {
  const header = ["País", "Cobertura"];
  const rows = [["Chile", "88,4% [[cite:b]]"]];
  const out = normalizeTableCites(header, rows);
  expect(out.header).toEqual(header);
  expect(out.rows).toEqual(rows);
});

test("does not duplicate cites already on the value cell", () => {
  const header = ["Indicador", "Valor", "Fuente"];
  const rows = [["PIB", "3,2% [[cite:a]]", "[[cite:a]]"]];
  const out = normalizeTableCites(header, rows);
  expect(out.rows[0][0]).toBe("PIB");
  expect(out.rows[0][1]).toBe("3,2% [[cite:a]]");
});

test("moves Fuente cites onto the value column, not the trend delta", () => {
  const header = ["País", "Años", "Tendencia", "Fuente"];
  const rows = [["Chile", "81,4", "+2,0%", "[[cite:wb-le-chl]]"]];
  const out = normalizeTableCites(header, rows);
  expect(out.header).toEqual(["País", "Años", "Tendencia"]);
  expect(out.rows[0][1]).toBe("81,4 [[cite:wb-le-chl]]");
  expect(out.rows[0][2]).toBe("+2,0%");
});

/* ── one citation, every measured number ──────────────────────────────── */

test("a year-series row cites each year's value, not just the first", () => {
  const header = ["Indicador", "2020", "2023", "2025", "Δ", "Fuente"];
  const rows = [["Democracia liberal (V-Dem, 0–1)", "0.634", "0.695", "0.524", "−17.6%", "[[cite:vdem]]"]];
  const out = normalizeTableCites(header, rows);
  expect(out.header).toEqual(["Indicador", "2020", "2023", "2025", "Δ"]);
  // The indicator name keeps its scale bound uncited — "1" is not a measurement.
  expect(out.rows[0][0]).toBe("Democracia liberal (V-Dem, 0–1)");
  expect(out.rows[0][1]).toBe("0.634 [[cite:vdem]]");
  expect(out.rows[0][2]).toBe("0.695 [[cite:vdem]]");
  expect(out.rows[0][3]).toBe("0.524 [[cite:vdem]]");
  // Δ is derived from the cited values, not itself a sourced figure.
  expect(out.rows[0][4]).toBe("−17.6%");
});

test("a Δ column named with its range is still a trend column", () => {
  // Live chat emits "Δ 2020→2025", not a bare "Δ".
  const header = ["Indicador", "2020", "2025", "Δ 2020→2025", "Fuente"];
  const rows = [["V-Dem Democracia Liberal (0–1)", "0,634", "0,524", "−0,110", "[[cite:vdem]]"]];
  const out = normalizeTableCites(header, rows);
  expect(out.rows[0][1]).toBe("0,634 [[cite:vdem]]");
  expect(out.rows[0][2]).toBe("0,524 [[cite:vdem]]");
  expect(out.rows[0][3]).toBe("−0,110");
});

test("lifts a cite stranded in the indicator cell onto the row's values", () => {
  const header = ["Indicador", "2020", "2025"];
  const rows = [["Democracia liberal (V-Dem, 0–1)[[cite:vdem]]", "0.634", "0.524"]];
  const out = normalizeTableCites(header, rows);
  expect(out.rows[0][0]).toBe("Democracia liberal (V-Dem, 0–1)");
  expect(out.rows[0][1]).toBe("0.634 [[cite:vdem]]");
  expect(out.rows[0][2]).toBe("0.524 [[cite:vdem]]");
});

test("a first column with no value-ish header is treated as the row label", () => {
  const header = ["Ley", "Cobertura", "Fuente"];
  const rows = [["Ley 27.401 (2017)", "64%", "[[cite:oecd]]"]];
  const out = normalizeTableCites(header, rows);
  // The statute's year is not the claim — the coverage figure is.
  expect(out.rows[0][0]).toBe("Ley 27.401 (2017)");
  expect(out.rows[0][1]).toBe("64% [[cite:oecd]]");
});

test("a row with nothing measurable keeps its provenance on the last cell", () => {
  const header = ["País", "Estado", "Fuente"];
  const rows = [["Chile", "en trámite", "[[cite:ocde]]"]];
  const out = normalizeTableCites(header, rows);
  expect(out.rows[0][1]).toBe("en trámite [[cite:ocde]]");
});

test("cells the model already cited individually are left alone", () => {
  const header = ["Indicador", "2020", "2025", "Fuente"];
  const rows = [["Homicidios", "5,4 [[cite:a]]", "4,1", "[[cite:b]]"]];
  const out = normalizeTableCites(header, rows);
  expect(out.rows[0][1]).toBe("5,4 [[cite:a]]");
  expect(out.rows[0][2]).toBe("4,1 [[cite:b]]");
});
