import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import {
  CONAB_CITATION_PREFIX,
  CONAB_EJE,
  CONAB_SHEETS,
  CONAB_UF_XLS_URL,
  buildConabCells,
  buildConabPanel,
  conabCitationId,
  cropYearToEndYear,
  parseConabSheet,
  readConabWorkbook,
  slugifyUf,
  ufUnit,
  type ConabMetric,
} from "./conab-crops";
import * as ConabMeta from "./conab-crops.meta";
import { ADM1_BY_ISO3 } from "../../../../src/data/adm1-units";
import { slugifyState } from "../../../../src/lib/state-adm1";

const FIX = JSON.parse(
  readFileSync(path.join(import.meta.dir, "fixtures", "conab-crops.json"), "utf8"),
) as { sheets: Record<ConabMetric, unknown[][]> };

test("crop year maps to its closing year; forecast labels are rejected", () => {
  expect(cropYearToEndYear("2024/25")).toBe(2025);
  expect(cropYearToEndYear("1977/78 ")).toBe(1978);
  expect(cropYearToEndYear("1999/00")).toBe(2000);
  expect(cropYearToEndYear("2025/26 Previsão (¹)")).toBeNull();
  expect(cropYearToEndYear("2024/27")).toBeNull();
  expect(cropYearToEndYear(2025)).toBeNull();
});

test("every Conab UF code resolves to a canonical BRA unit with the UI slug", () => {
  const units = ADM1_BY_ISO3.BRA!;
  expect(units.length).toBe(27);
  for (const u of units) {
    const r = ufUnit(u.code)!;
    expect(r).not.toBeNull();
    expect(r.slug).toBe(slugifyState(u.name));
  }
  expect(slugifyUf("São Paulo")).toBe("sao-paulo");
  expect(ufUnit("NORTE")).toBeNull();
  expect(ufUnit("XX")).toBeNull();
});

test("parser drops the forecast column, zeros and aggregates; no imputation", () => {
  const p = parseConabSheet(FIX.sheets.production, { decimals: 3 })!;
  expect(p).not.toBeNull();
  expect(p.dropped).toEqual(["2025/26 Previsão (¹)"]);
  expect(p.columns.map((c) => c.year)).toEqual([1977, 1978, 1988, 1989, 2023, 2024, 2025]);
  // Tocantins did not exist before 1988: the sheet's zeros are NOT published.
  const to = p.rows.get("TO")!;
  expect(to[0]).toEqual({ year: 1988, value: 838.7 });
  expect(to.some((pt) => pt.value === 0)).toBe(false);
  // float noise trimmed, value otherwise unmodified
  expect(to.find((pt) => pt.year === 2023)!.value).toBe(7723.1);
  expect(p.rows.get("BRASIL")!.at(-1)).toEqual({ year: 2025, value: 352266 });
  expect(p.rows.get("MT")!.at(-1)).toEqual({ year: 2025, value: 112395.7 });
  // no 2026 anywhere (forecast)
  for (const s of p.rows.values()) expect(s.some((pt) => pt.year === 2026)).toBe(false);
  // Header-less layout -> null, not a guess
  expect(parseConabSheet([["foo"], [1, 2]], { decimals: 1 })).toBeNull();
});

test("panel joins the three sheets and resolves UFs; cells use the same-sheet BRASIL anchor", () => {
  const panel = buildConabPanel(FIX.sheets)!;
  expect(panel.latest_year).toBe(2025);
  expect(panel.latest_crop_year).toBe("2024/25");
  expect(panel.unmatched_rows).toEqual([]);
  expect(panel.states.map((s) => s.code).sort()).toEqual(["CE", "DF", "MT", "PR", "RR", "TO"]);
  expect(panel.national.yield.at(-1)).toEqual({ year: 2025, value: 4310 });

  const { cells, citations } = buildConabCells(panel, { generatedAt: "2026-09-30T00:00:00.000Z" });
  expect(cells.length).toBe(6);
  const pr = cells.find((c) => c.file === `${CONAB_EJE}__BRA__parana.json`)!.cell as any;
  expect(pr.state_last).toBe(4491);
  expect(pr.national_last).toBe(4310);
  expect(pr.last_year).toBe(2025);
  expect(pr.vintage_year).toBe(2025);
  expect(pr.citation_id).toBe("conab-graos-bra-parana-2025");
  expect(pr.source_url).toBe(CONAB_UF_XLS_URL);
  expect(pr.coverage).toBe("official");
  expect(pr.delta_series.at(-1)).toEqual({ year: 2025, value: 4.2 });
  expect(pr.detail.map((d: any) => d.col)).toEqual(["producao", "area"]);
  expect(pr.detail[0].series.at(-1)).toEqual({ year: 2025, value: 44710.3 });
  expect(pr.notes_es).toContain("2024/25 = 2025");
  expect(pr.notes_es).toContain("Previsão");
  const to = cells.find((c) => c.file.endsWith("__tocantins.json"))!.cell as any;
  expect(to.first_year).toBe(1988);

  expect(citations.length).toBe(6);
  for (const c of citations) {
    expect(c.id.startsWith(CONAB_CITATION_PREFIX)).toBe(true);
    expect(c.url).not.toBe(ConabMeta.SOURCES.CONAB!.url_root);
    expect(c.url.startsWith(ConabMeta.SOURCES.CONAB!.url_root)).toBe(true);
  }
  expect(conabCitationId("mato-grosso", 2025)).toBe("conab-graos-bra-mato-grosso-2025");
  // no em-dashes in anything that lands in citations.json / cells
  expect(JSON.stringify({ cells, citations })).not.toContain("—");
});

test("a unit with fewer than 2 points is skipped, never padded", () => {
  const panel = buildConabPanel(FIX.sheets)!;
  const thin = { ...panel, states: panel.states.map((s) => ({ ...s, yield: s.yield.slice(-1) })) };
  expect(buildConabCells(thin, { generatedAt: "x" }).cells.length).toBe(0);
});

test("xls round-trip through SheetJS reads the three named sheets", () => {
  const wb = XLSX.utils.book_new();
  for (const m of Object.keys(CONAB_SHEETS) as ConabMetric[]) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(FIX.sheets[m] as unknown[][]), CONAB_SHEETS[m].sheet);
  }
  const buf = XLSX.write(wb, { type: "buffer", bookType: "biff8" }) as Uint8Array;
  const sheets = readConabWorkbook(buf)!;
  expect(sheets).not.toBeNull();
  const panel = buildConabPanel(sheets)!;
  expect(panel.states.find((s) => s.code === "RR")!.production.at(-1)).toEqual({ year: 2025, value: 692.3 });
  expect(readConabWorkbook(new Uint8Array([1, 2, 3]))).toBeNull();
});

test("CONAB registry metadata and prefixes", () => {
  const m = ConabMeta.SOURCES.CONAB!;
  expect(m.key).toBe("CONAB");
  expect(m.url_root.length).toBeGreaterThan(40);
  for (const t of [m.methodology, m.methodology_en!, m.methodology_pt!]) {
    expect(t.length).toBeGreaterThan(80);
    expect(t).not.toContain("—");
  }
  const pfx = ConabMeta.PREFIXES.map(([p]) => p);
  expect(pfx).toContain(CONAB_CITATION_PREFIX);
  for (const [p, k] of ConabMeta.PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("CONAB");
  }
});
