import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  BCH_REMESAS_URL,
  BCR_SERIES_URL,
  BCRD_REMESAS_URL,
  CA_REMITTANCES_SOURCE,
  REMIT_GEOS,
  REMIT_SKIPPED,
  REMIT_VERSION,
  banguatUrl,
  bcrInitialComponent,
  bcrRange,
  excelSerialToPeriod,
  monthFromEs,
  parseBanguatGrid,
  parseBchGrid,
  parseBcrdGrid,
  parseBcrSeries,
  toObservations,
  unitsPlausible,
} from "./remittances-monthly-ca";

const FIX = path.join(import.meta.dir, "fixtures/remittances-monthly-ca");
const grid = (f: string) => JSON.parse(readFileSync(path.join(FIX, f), "utf8")) as string[][];
const AVAILABLE = "2026-09-30T12:00:00.000Z";

test("remittances: geo set is the four live central banks; NIC skipped with a reason", () => {
  expect([...REMIT_GEOS]).toEqual(["GTM", "SLV", "HND", "DOM"]);
  expect(REMIT_SKIPPED.NIC).toMatch(/stale/);
  expect(String(CA_REMITTANCES_SOURCE)).toBe("CA_REMITTANCES");
  for (const g of REMIT_GEOS) expect(REMIT_VERSION[g].length).toBeGreaterThan(5);
});

test("remittances: endpoints are specific files, Banguat filename rolls with the year", () => {
  expect(banguatUrl(2026)).toBe("https://banguat.gob.gt/sites/default/files/banguat/estaeco/remesas/remfam2002_2026.xlsx");
  expect(banguatUrl(2025)).toContain("remfam2002_2025.xlsx");
  expect(BCH_REMESAS_URL).toMatch(/Remesas%20Familiares%20por%20Pa%C3%ADs\.xlsx$/);
  expect(BCRD_REMESAS_URL).toMatch(/Remesas_6\.xlsx$/);
  expect(BCR_SERIES_URL).toMatch(/ingresos-mensuales-de-remesas-familiares$/);
});

test("monthFromEs handles accents, case and the Setiembre variant; Total is not a month", () => {
  expect(monthFromEs("Enero")).toBe(1);
  expect(monthFromEs(" SEPTIEMBRE ")).toBe(9);
  expect(monthFromEs("Setiembre")).toBe(9);
  expect(monthFromEs("Total")).toBeNull();
});

test("GTM Banguat Cuadro 1: US$ millions, blank Sep-Dec 2026 dropped, Cuadro 2 % table ignored", () => {
  const pts = parseBanguatGrid(grid("banguat-cuadro1.json"));
  const by = new Map(pts.map((p) => [p.period, p.value]));
  expect(by.get("2026-08")).toBeCloseTo(2327.7358, 3);
  expect(by.get("2026-07")).toBeCloseTo(2468.5905, 3);
  expect(by.get("2025-08")).toBeCloseTo(2368.0146, 3);
  expect(by.has("2026-09")).toBe(false); // blank upstream cell, not a zero
  expect(pts.length).toBe(12 + 12 + 8);
  expect(pts[pts.length - 1].period).toBe("2026-08");
  // Cuadro 2 holds % variations (e.g. 7.54); none may leak in as levels
  expect(pts.every((p) => p.value > 1000)).toBe(true);
});

test("DOM BCRD Remesas_6: raw US$ scaled to millions despite the MILLONES banner; 2024+ preliminary", () => {
  const pts = parseBcrdGrid(grid("bcrd-remesas6.json"));
  const aug26 = pts.find((p) => p.period === "2026-08")!;
  expect(aug26.value).toBeCloseTo(1116.27, 2);
  expect(aug26.preliminary).toBe(true);
  expect(pts.find((p) => p.period === "2025-08")!.value).toBeCloseTo(1046.53, 2);
  expect(pts.some((p) => p.period === "2026-09")).toBe(false);
  expect(pts.every((p) => p.preliminary === true)).toBe(true); // fixture only holds 2024*-2026
  expect(pts.some((p) => p.period.startsWith("2024"))).toBe(true);
  // TOTAL row (annual sum) must never become a month
  expect(pts.every((p) => p.value < 2000)).toBe(true);
});

test("DOM scale detection: a sheet already in millions is not divided again", () => {
  const g = [["PERIODOS", "2025", "2026"], ["Enero", "935.6", "982.8"], ["TOTAL", "11866.3", "8432.7"]];
  const pts = parseBcrdGrid(g);
  expect(pts.map((p) => p.value)).toEqual([935.6, 982.8]);
});

test("HND BCH por País: Excel serial dates, Total column in thousands → millions", () => {
  expect(excelSerialToPeriod("46235")).toBe("2026-08");
  expect(excelSerialToPeriod("43101")).toBe("2018-01");
  expect(excelSerialToPeriod("2026-08-01")).toBe("2026-08");
  expect(excelSerialToPeriod("")).toBeNull();
  expect(excelSerialToPeriod("Total")).toBeNull();
  const pts = parseBchGrid(grid("bch-remesas-por-pais.json"));
  const by = new Map(pts.map((p) => [p.period, p.value]));
  expect(by.get("2026-08")).toBeCloseTo(1228.044, 2);
  expect(by.get("2026-07")).toBeCloseTo(1183.270, 2);
  // it is the Total column, not the United States column
  expect(by.get("2026-08")).not.toBeCloseTo(1210.17, 1);
  expect(pts[0].period).toBe("2024-07");
  expect(pts.length).toBe(26); // trailing null row dropped
});

test("SLV BCR: inline component parsed, fechas aligned to data, (p) kept as preliminary", () => {
  const html = readFileSync(path.join(FIX, "bcr-serie64.html"), "utf8");
  const comp = bcrInitialComponent(html)!;
  expect(comp).not.toBeNull();
  const pts = parseBcrSeries(comp.serverMemo.data);
  expect(pts.length).toBe(13);
  expect(pts[0]).toEqual({ period: "2025-08", value: 824.96, preliminary: true });
  expect(pts[12]).toEqual({ period: "2026-08", value: 863.43, preliminary: true });
  expect(bcrRange(comp.serverMemo.data, pts)).toEqual({ y0: "1991", y1: "2026", n1: "08" });
});

test("SLV BCR: misaligned dates or a non-millions unit reject the whole payload", () => {
  expect(parseBcrSeries({ graficaPredefinida: [{ data: [1, 2] }], fechas_unicas: ["2026-1", "2026-3"] })).toEqual([]);
  expect(parseBcrSeries({ graficaPredefinida: [{ data: [1, 2] }], fechas_unicas: ["2026-1"] })).toEqual([]);
  expect(parseBcrSeries({ graficaPredefinida: [{ data: [100] }], fechas_unicas: ["2026-1"], unidadesCuadro: "Miles de US$" })).toEqual([]);
  expect(parseBcrSeries(null)).toEqual([]);
  // null value = gap, not zero
  const pts = parseBcrSeries({ graficaPredefinida: [{ data: [100, null, 120] }], fechas_unicas: ["2025-12", "2026-1", "2026-2"] });
  expect(pts.map((p) => p.period)).toEqual(["2025-12", "2026-02"]);
});

test("toObservations: YoY only where the prior-year month is published; unit guard", () => {
  const pts = [
    { period: "2025-08", value: 824.96 },
    { period: "2026-07", value: 864.25 },
    { period: "2026-08", value: 863.43, preliminary: true },
  ];
  const obs = toObservations("SLV", pts, BCR_SERIES_URL, AVAILABLE);
  expect(obs).toHaveLength(3);
  const aug = obs.find((o) => o.period === "2026-08")!;
  expect(aug.remittances_usd_m).toBe(863.43);
  expect(aug.remittances_yoy_pct).toBe(4.66);
  expect(aug.preliminary).toBe(true);
  expect(aug.source_url).toBe(BCR_SERIES_URL);
  expect(aug.version).toBe(REMIT_VERSION.SLV);
  expect(aug.observation_ts).toBe("2026-08-01T00:00:00.000Z");
  expect(obs.find((o) => o.period === "2026-07")!.remittances_yoy_pct).toBeUndefined(); // 2025-07 absent
  expect(unitsPlausible(pts)).toBe(true);
  expect(unitsPlausible([{ period: "2026-08", value: 1_116_267_570 }])).toBe(false);
  expect(unitsPlausible([])).toBe(false);
});
