import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SOURCES, PREFIXES } from "./pncp-bra.meta";
import { inferSourceKey } from "../../../../src/lib/source-registry";
import { ADM1_BY_ISO3 } from "../../../../src/data/adm1-units";
import { slugifyState } from "../../../../src/lib/state-adm1";
import {
  BRA_UFS,
  buildPncpCells,
  completeYears,
  fetchUfYear,
  isRateLimited,
  monthWindow,
  nationalFromEntities,
  parsePncpTotal,
  pncpCitationId,
  pncpCountUrl,
  pncpUfYearUrl,
  PNCP_INDICATOR,
  sumCompleteYear,
  type PncpSnapshot,
} from "./pncp-bra";

const FIX = resolve(import.meta.dir, "fixtures/pncp-bra-consulta-ac-2025-01.json");
const SNAP = resolve(import.meta.dir, "data/pncp-bra-pregao-uf.json");

test("parsePncpTotal reads totalRegistros from a recorded consulta reply", () => {
  const body = readFileSync(FIX, "utf8");
  const n = parsePncpTotal(200, body);
  expect(n).toBe(85);
});

test("parsePncpTotal: 204 is zero, errors and junk are unknown (never zero)", () => {
  expect(parsePncpTotal(204, "")).toBe(0);
  expect(parsePncpTotal(200, "")).toBeNull();
  expect(parsePncpTotal(504, "{\"totalRegistros\":5}")).toBeNull();
  expect(parsePncpTotal(200, "<html>Limite de requisições excedido</html>")).toBeNull();
  expect(parsePncpTotal(200, "{\"totalRegistros\":-1}")).toBeNull();
  expect(parsePncpTotal(200, "{\"totalRegistros\":\"12\"}")).toBeNull();
  expect(parsePncpTotal(200, "{\"data\":[]}")).toBeNull();
});

test("isRateLimited recognises the PNCP HTML throttle page and 429", () => {
  expect(isRateLimited(200, "<h2>Limite de requisições excedido</h2>")).toBe(true);
  expect(isRateLimited(429, "")).toBe(true);
  expect(isRateLimited(200, "{\"totalRegistros\":1}")).toBe(false);
});

test("sumCompleteYear drops a year with any missing month (no imputation)", () => {
  expect(sumCompleteYear(Array(12).fill(10))).toBe(120);
  const gap = Array(12).fill(10);
  gap[6] = null;
  expect(sumCompleteYear(gap)).toBeNull();
  expect(sumCompleteYear(Array(11).fill(10))).toBeNull();
});

test("monthWindow and URL builders", () => {
  expect(monthWindow(2024, 2)).toEqual({ from: "20240201", to: "20240229" });
  expect(monthWindow(2025, 12)).toEqual({ from: "20251201", to: "20251231" });
  const u = pncpCountUrl({ from: "20250101", to: "20250131", uf: "AC" });
  expect(u).toContain("codigoModalidadeContratacao=6");
  expect(u).toContain("uf=AC");
  expect(pncpCountUrl({ from: "20250101", to: "20250131" })).not.toContain("uf=");
  for (const u of BRA_UFS) {
    const url = pncpUfYearUrl(u.uf, 2025);
    expect(url).not.toBe(SOURCES.PNCP_BRA!.url_root);
    expect(url).toContain(`uf=${u.uf}`);
    expect(url).toContain("dataInicial=20250101");
    expect(url).toContain("dataFinal=20251231");
  }
});

test("completeYears excludes the current (partial) year and starts at 2024", () => {
  expect(completeYears(new Date("2026-09-30T00:00:00Z"))).toEqual([2024, 2025]);
  expect(completeYears(new Date("2024-06-01T00:00:00Z"))).toEqual([]);
});

test("fetchUfYear falls back to months and drops the year on a missing month", async () => {
  const annualFails = async (url: string) => (url.includes("dataFinal=20251231") && url.includes("dataInicial=20250101") ? null : 7);
  expect(await fetchUfYear(annualFails, "AC", 2025)).toEqual({ value: 84, method: "monthly" });
  const allFail = async () => null;
  expect((await fetchUfYear(allFail, "AC", 2025)).value).toBeNull();
  const ok = async () => 42;
  expect(await fetchUfYear(ok, "AC", 2025)).toEqual({ value: 42, method: "annual" });
});

test("BRA_UFS are the 27 canonical ADM1 slugs", () => {
  expect(BRA_UFS.length).toBe(27);
  const canon = new Set((ADM1_BY_ISO3.BRA ?? []).map((u) => slugifyState(u.name)));
  for (const u of BRA_UFS) {
    expect(canon.has(u.slug), u.slug).toBe(true);
    expect(slugifyState(u.name)).toBe(u.slug);
  }
  expect(new Set(BRA_UFS.map((u) => u.uf)).size).toBe(27);
});

test("registry: PNCP_BRA metadata and prefixes resolve", () => {
  const m = SOURCES.PNCP_BRA!;
  expect(m.url_root.length).toBeGreaterThan(10);
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en.length).toBeGreaterThan(80);
  expect(m.methodology_pt.length).toBeGreaterThan(80);
  expect(m.license).toBe("open");
  expect(PREFIXES.some(([p]) => p === "pncp-bra-pregao-")).toBe(true);
  for (const [p] of PREFIXES) expect(p).toMatch(/^[a-z0-9-]+-$/);
  // Prefix must not be claimed by a built-in rule already.
  expect(inferSourceKey("pncp-bra-pregao-acre-2025")).toBe("PNCP_BRA");
});

const mkSnap = (entities: PncpSnapshot["entities"], years = [2024, 2025]): PncpSnapshot => ({
  indicator_id: PNCP_INDICATOR.id,
  modalidade: 6,
  label_es: PNCP_INDICATOR.label_es,
  unit: PNCP_INDICATOR.unit,
  source_name: PNCP_INDICATOR.source_name,
  retrieved_at: "2026-09-30",
  years,
  national_series: nationalFromEntities(entities, years, entities.length),
  national_unfiltered: [],
  entities,
});

test("buildPncpCells: >=2 points, national = sum of UFs, share delta, deep-link citation", () => {
  const snap = mkSnap([
    { uf: "AC", slug: "acre", name: "Acre", series: [{ year: 2024, value: 100 }, { year: 2025, value: 150 }] },
    { uf: "SP", slug: "sao-paulo", name: "São Paulo", series: [{ year: 2024, value: 900 }, { year: 2025, value: 850 }] },
    { uf: "RR", slug: "roraima", name: "Roraima", series: [{ year: 2025, value: 40 }] },
  ]);
  // RR incomplete -> national only for 2025? No: 2024 missing for RR, so only 2025 has all 3.
  expect(snap.national_series).toEqual([{ year: 2025, value: 1040 }]);
  const { cells, citations } = buildPncpCells(snap);
  expect(cells.map((c) => c.state_slug)).toEqual(["acre", "sao-paulo"]); // RR has 1 point -> skipped
  const ac = cells[0]!;
  expect(ac.parameter).toBe("gobernanza-democratica");
  expect(ac.state_series).toEqual([{ year: 2024, value: 100 }, { year: 2025, value: 150 }]);
  expect(ac.national_series).toEqual([{ year: 2025, value: 1040 }]); // no invented 2024 anchor
  expect(ac.delta_series).toEqual([{ year: 2025, value: 14.4 }]);
  expect(ac.state_cagr_pct).toBe(50);
  expect(ac.vintage_year).toBe(2025);
  expect(ac.citation_id).toBe(pncpCitationId("acre", 2025));
  expect(ac.citation_id).toBe("pncp-bra-pregao-acre-2025");
  expect(ac.source_url).toBe(pncpUfYearUrl("AC", 2025));
  expect(citations.length).toBe(2);
  for (const c of citations) {
    expect(c.id.startsWith("pncp-bra-pregao-")).toBe(true);
    expect(c.url).not.toBe(SOURCES.PNCP_BRA!.url_root);
    expect(`${c.title}${c.note}${c.source}`).not.toContain("—");
  }
  for (const c of cells) expect(c.notes_es).not.toContain("—");
});

test("committed snapshot is well-formed, 2024+, no gaps filled", () => {
  const snap = JSON.parse(readFileSync(SNAP, "utf8")) as PncpSnapshot;
  expect(snap.indicator_id).toBe(PNCP_INDICATOR.id);
  expect(snap.entities.length).toBe(27);
  for (const e of snap.entities) {
    for (const p of e.series) {
      expect(p.year).toBeGreaterThanOrEqual(2024);
      expect(snap.years).toContain(p.year);
      expect(Number.isInteger(p.value)).toBe(true);
      expect(p.value).toBeGreaterThanOrEqual(0);
    }
  }
  expect(snap.national_series).toEqual(nationalFromEntities(snap.entities, snap.years, 27));
  const { cells } = buildPncpCells(snap);
  expect(cells.length).toBeGreaterThanOrEqual(20);
});
