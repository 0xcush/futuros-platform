import { expect, test } from "bun:test";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  BCB_PIX_CITATION_PREFIX,
  BCB_PIX_PARAMETER,
  IBGE_UF,
  aggregateMonth,
  avgTicket,
  bcbPixMonthUrl,
  bcbPixUfYearUrl,
  buildSeries,
  monthRange,
  rollupAnnual,
  txPerPayer,
  ufSlug,
  type PixRow,
  type PixSnapshot,
  type UfMonth,
} from "./bcb-pix";
import { SOURCES, PREFIXES } from "./bcb-pix.meta";
import { ADM1_BY_ISO3 } from "../../../../src/data/adm1-units";

const HERE = import.meta.dir;
const ROOT = resolve(HERE, "../../../..");
const fixture = JSON.parse(readFileSync(resolve(HERE, "fixtures/bcb-pix-202101-sample.json"), "utf8")) as {
  value: PixRow[];
};

test("IBGE UF table covers exactly the 27 BRA ADM1 units, slugs match slugifyState", () => {
  const units = ADM1_BY_ISO3.BRA!;
  expect(Object.keys(IBGE_UF).length).toBe(27);
  const unitNames = new Set(units.map((u) => u.name));
  const unitCodes = new Set(units.map((u) => u.code));
  for (const { sigla, name } of Object.values(IBGE_UF)) {
    expect(unitNames.has(name)).toBe(true);
    expect(unitCodes.has(sigla)).toBe(true);
  }
  expect(ufSlug("São Paulo")).toBe("sao-paulo");
  expect(ufSlug("Espírito Santo")).toBe("espirito-santo");
  // every target slug has a platform point cell (check-adm1-coverage orphan rule)
  for (const { name } of Object.values(IBGE_UF)) {
    const f = resolve(ROOT, `public/data/parameter-cache-adm1/${BCB_PIX_PARAMETER}__BRA__${ufSlug(name)}.json`);
    expect(existsSync(f)).toBe(true);
  }
});

test("aggregateMonth sums municipalities per UF from the verbatim fixture and excludes rows without UF", () => {
  const { byUf, unassigned } = aggregateMonth(fixture.value, 202101);
  expect(Object.keys(byUf).sort()).toEqual(["12", "53"]);
  const ac = byUf["12"]!;
  expect(ac.n_mun).toBe(22);
  expect(ac.qt_pf).toBe(449954);
  expect(ac.pes_pf).toBe(83766);
  expect(ac.vl_pf).toBeCloseTo(181360249.0, 1);
  expect(unassigned.rows).toBe(1);
  // rows from another month are ignored
  expect(Object.keys(aggregateMonth(fixture.value, 202102).byUf).length).toBe(0);
});

test("aggregateMonth skips rows with a null PF field and unknown UF codes (no partial sums)", () => {
  const rows: PixRow[] = [
    { AnoMes: 202101, Estado_Ibge: 12, VL_PagadorPF: 10, QT_PagadorPF: 2, QT_PES_PagadorPF: 1, VL_RecebedorPJ: 5, QT_RecebedorPJ: 1 },
    { AnoMes: 202101, Estado_Ibge: 12, VL_PagadorPF: null, QT_PagadorPF: 99, QT_PES_PagadorPF: 9, VL_RecebedorPJ: 0, QT_RecebedorPJ: 0 },
    { AnoMes: 202101, Estado_Ibge: 99, VL_PagadorPF: 1, QT_PagadorPF: 1, QT_PES_PagadorPF: 1, VL_RecebedorPJ: 0, QT_RecebedorPJ: 0 },
  ];
  const { byUf, unassigned } = aggregateMonth(rows, 202101);
  expect(byUf["12"]).toEqual({ vl_pf: 10, qt_pf: 2, pes_pf: 1, vl_rpj: 5, qt_rpj: 1, n_mun: 1 });
  expect(unassigned.rows).toBe(1);
});

function month(qt: number, pes: number, vl = qt * 100): UfMonth {
  return { vl_pf: vl, qt_pf: qt, pes_pf: pes, vl_rpj: 0, qt_rpj: 0, n_mun: 1 };
}

test("rollupAnnual keeps only complete 12-month years (no annualising)", () => {
  const months: PixSnapshot["months"] = {};
  for (const ym of monthRange(202011, 202203)) months[String(ym)] = { "12": month(10, 5) };
  delete months["202106"]; // a failed month drops 2021 entirely
  const a = rollupAnnual(months);
  expect(Object.keys(a["12"] ?? {})).toEqual([]); // 2020 partial, 2021 hole, 2022 partial
  months["202106"] = { "12": month(10, 5) };
  const b = rollupAnnual(months);
  expect(Object.keys(b["12"]!)).toEqual(["2021"]);
  expect(b["12"]![2021]!.qt_pf).toBe(120);
  expect(b["12"]![2021]!.pes_pf_months).toBe(60);
  expect(txPerPayer(b["12"]![2021]!)).toBe(2);
  expect(avgTicket(b["12"]![2021]!)).toBe(100);
});

test("buildSeries: national anchor is the same ratio over the sum of all 27 UFs, only when all are complete", () => {
  const months: PixSnapshot["months"] = {};
  for (const ym of monthRange(202101, 202212)) {
    const byUf: Record<string, UfMonth> = {};
    for (const code of Object.keys(IBGE_UF)) byUf[code] = code === "35" ? month(30, 10) : month(10, 5);
    months[String(ym)] = byUf;
  }
  delete months["202205"]!["12"]; // Acre missing a 2022 month
  const { byUf, national } = buildSeries({ months });
  expect(byUf.get(35)).toEqual([{ year: 2021, value: 3 }, { year: 2022, value: 3 }]);
  expect(byUf.get(12)).toEqual([{ year: 2021, value: 2 }]); // 2022 dropped, never filled
  // 2021: (26*120 + 360) / (26*60 + 120) = 3480/1680 = 2.07 → 2.1 ; 2022 not anchored (Acre incomplete)
  expect(national).toEqual([{ year: 2021, value: 2.1 }]);
});

test("URLs: month GET and per-UF-year citation deep links are specific and distinct", () => {
  const src = SOURCES.BCB_PIX!;
  expect(bcbPixMonthUrl(202101)).toContain("@DataBase='202101'");
  expect(bcbPixMonthUrl(202101)).toContain(encodeURIComponent("AnoMes eq 202101"));
  const seen = new Set<string>();
  for (const code of Object.keys(IBGE_UF)) {
    const u = bcbPixUfYearUrl(Number(code), 2025);
    expect(u).not.toBe(src.url_root);
    expect(u.startsWith("https://olinda.bcb.gov.br/")).toBe(true);
    expect(u).toContain(encodeURIComponent(`Estado_Ibge eq ${code} `));
    seen.add(u);
  }
  expect(seen.size).toBe(27);
  expect(monthRange(202011, 202102)).toEqual([202011, 202012, 202101, 202102]);
});

test("BCB_PIX metadata module: key, license posture, methodology, prefix shadows built-in bcb-", () => {
  const src = SOURCES.BCB_PIX!;
  expect(src.key).toBe("BCB_PIX");
  expect(src.url_root.length).toBeGreaterThan(20);
  expect(src.methodology.length).toBeGreaterThan(80);
  expect(src.methodology_en.length).toBeGreaterThan(80);
  expect(src.methodology_pt.length).toBeGreaterThan(80);
  expect(src.license).toBe("share-alike");
  expect(PREFIXES).toContainEqual(["bcb-pix-", "BCB_PIX"]);
  expect(`${BCB_PIX_CITATION_PREFIX}-bra-acre-2025`.startsWith("bcb-pix-")).toBe(true);
  for (const s of [src.full, src.methodology, src.methodology_en, src.methodology_pt, src.cadence]) {
    expect(s.includes("—")).toBe(false);
  }
});

test("committed UF aggregate (if present) is aggregates-only and complete-year series pass the 2-point floor", () => {
  const p = resolve(HERE, "data/bcb-pix-uf-monthly.json");
  if (!existsSync(p)) return;
  const snap = JSON.parse(readFileSync(p, "utf8")) as PixSnapshot;
  for (const byUf of Object.values(snap.months)) {
    for (const [uf, a] of Object.entries(byUf)) {
      expect(IBGE_UF[Number(uf)]).toBeDefined();
      expect(Object.keys(a).sort()).toEqual(["n_mun", "pes_pf", "qt_pf", "qt_rpj", "vl_pf", "vl_rpj"]);
    }
  }
  const { byUf, national } = buildSeries(snap);
  expect(byUf.size).toBe(27);
  for (const pts of byUf.values()) expect(pts.length).toBeGreaterThanOrEqual(2);
  expect(national.length).toBeGreaterThanOrEqual(2);
  expect(national.at(-1)!.year).toBeGreaterThanOrEqual(2024);
});
