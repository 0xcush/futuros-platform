import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import {
  BANXICO_SIE_CSV_SOURCE,
  SIE_CSV_ENDPOINT,
  SIE_CSV_SERIES,
  SieCsvShapeError,
  adapterBanxicoSieCsv,
  parseSieCsv,
  sieCsvUrl,
  toObservations,
  versionFor,
  windowStart,
} from "./banxico-sie-csv";

// Verbatim ISO-8859-1 export recorded 30 Sep 2026 (4 series, 2026-01-01..2026-09-30). Zero network.
const FIXTURE = new TextDecoder("latin1").decode(
  fs.readFileSync(path.join(import.meta.dir, "fixtures", "banxico-sie-csv-2026.csv")),
);
const IDS = SIE_CSV_SERIES.map((s) => s.serie);
const TS = "2026-09-30T17:00:00.000Z";
const spec = (id: string) => SIE_CSV_SERIES.find((s) => s.serie === id)!;

test("fixture parses all four series with real recorded values", () => {
  const m = parseSieCsv(FIXTURE, IDS);
  const last = (id: string) => m.get(id)!.at(-1)!;
  expect(last("SF43718")).toEqual({ date: "2026-09-29", value: 18.071 });
  expect(last("SF61745")).toEqual({ date: "2026-09-30", value: 6.5 });
  expect(last("SF60648")).toEqual({ date: "2026-09-30", value: 6.8162 });
  expect(last("SF43707")).toEqual({ date: "2026-09-25", value: 256542.8 });
  expect(m.get("SF43718")!.find((r) => r.date === "2026-01-02")!.value).toBe(17.8803);
});

test("N/E cells are dropped, never filled", () => {
  const m = parseSieCsv(FIXTURE, IDS);
  // 01/01/2026 is N/E for FIX; reserves print weekly so most days are N/E.
  expect(m.get("SF43718")!.some((r) => r.date === "2026-01-01")).toBe(false);
  expect(m.get("SF43718")!.some((r) => r.date === "2026-09-30")).toBe(false);
  const res = m.get("SF43707")!;
  expect(res.length).toBeLessThan(60);
  expect(res.every((r) => Number.isFinite(r.value))).toBe(true);
  // Target rate has a value on every one of the 272 data rows in the recording.
  expect(m.get("SF61745")!.length).toBe(272);
});

test("observations are MEX, cite the exact per-series GET, and respect the window", () => {
  const rows = parseSieCsv(FIXTURE, IDS).get("SF43718")!;
  const url = sieCsvUrl("SF43718", 2026, 2026);
  const obs = toObservations(rows, spec("SF43718"), url, TS, windowStart(new Date(TS)));
  expect(obs.length).toBeGreaterThan(40);
  expect(obs.every((o) => o.iso3 === "MEX" && o.period >= "2026-07-02")).toBe(true);
  const o = obs.at(-1)!;
  expect(o.period).toBe("2026-09-29");
  expect(o.fx_fix_mxn_usd).toBe(18.071);
  expect(o.source).toBe(BANXICO_SIE_CSV_SOURCE);
  expect(o.version).toBe(versionFor(spec("SF43718")));
  expect(o.observation_ts).toBe("2026-09-29T00:00:00.000Z");
  expect(o.source_url).toBe(url);
});

test("source_url deep-links the specific series record, not the SIE landing", () => {
  for (const s of SIE_CSV_SERIES) {
    const u = sieCsvUrl(s.serie, 2025, 2026);
    expect(u.startsWith(SIE_CSV_ENDPOINT + "?")).toBe(true);
    const q = new URL(u).searchParams;
    expect(q.get("series")).toBe(s.serie);
    expect(q.get("accion")).toBe("consultarSeries");
    expect(q.get("anoInicial")).toBe("2025");
    expect(q.get("formatoCSV.x")).toBe("10");
  }
});

test("wave-H series (remittances, SPEI) are not duplicated here", () => {
  for (const id of ["SE27803", "SE27806", "SE27808", "SE28647", "SF336085", "SF355689", "SF336081", "SF273317", "SF273318"]) {
    expect(IDS).not.toContain(id);
  }
});

test("parser guard fails loudly on shape drift", () => {
  const bad = (body: string, ids: string[] = IDS) => () => parseSieCsv(body, ids);
  expect(bad("")).toThrow(SieCsvShapeError);
  expect(bad("<!DOCTYPE html><html><body>Mantenimiento</body></html>")).toThrow(/HTML body/);
  expect(bad('"Banco de México"\n"Reduzca el rango de fechas"')).toThrow(/Reduzca/);
  expect(bad('"Banco de México"\n"Titulo","x"\n')).toThrow(/Fecha header/);
  expect(bad(FIXTURE, ["SF99999"])).toThrow(/SF99999 not in header/);
  expect(bad('"Banco de México"\n"Fecha","SF43718"\n2026-09-29,18.07\n', ["SF43718"])).toThrow(/dd\/mm\/yyyy/);
  expect(bad('"Banco de México"\n"Fecha","SF43718"\n29/09/2026,abc\n', ["SF43718"])).toThrow(/not numeric/);
  expect(bad('"Banco de México"\n"Fecha","SF43718"\n29/09/2026,1,2\n', ["SF43718"])).toThrow(/cells/);
  // A unit/column swap (reserves value under the FX id) trips the plausibility band.
  expect(() =>
    toObservations([{ date: "2026-09-29", value: 256542.8 }], spec("SF43718"), "u", TS),
  ).toThrow(/outside plausible band/);
});

test("adapter metadata", () => {
  expect(adapterBanxicoSieCsv.source).toBe(BANXICO_SIE_CSV_SOURCE);
  expect(adapterBanxicoSieCsv.name).toMatch(/Banxico SIE CSV/);
  expect(adapterBanxicoSieCsv.name).not.toContain("—");
});
