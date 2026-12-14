import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import {
  BANXICO_SERIES,
  BANXICO_SIE_SOURCE,
  adapterBanxicoSie,
  banxicoCuadroUrl,
  banxicoSeriesUrl,
  dailyCutoff,
  parseBanxicoSeries,
  versionFor,
} from "./banxico-sie";
import { observationKey, pruneDailyOlderThan, upsertObservations } from "./types";

// Verbatim SIE responses fetched 30 Sep 2026, `valores` trimmed to first 2 + last 6 rows.
const FX = path.join(import.meta.dir, "fixtures");
const remesas = JSON.parse(fs.readFileSync(path.join(FX, "banxico-sie-SE27803.json"), "utf8"));
const spei = JSON.parse(fs.readFileSync(path.join(FX, "banxico-sie-SF336085.json"), "utf8"));
const specOf = (serie: string) => BANXICO_SERIES.find((s) => s.serie === serie)!;
const TS = "2026-09-30T00:00:00.000Z";

test("banxico-sie: adapter identity + source key", () => {
  expect(adapterBanxicoSie.source).toBe(BANXICO_SIE_SOURCE);
  expect(String(BANXICO_SIE_SOURCE)).toBe("BANXICO_SIE");
  expect(adapterBanxicoSie.name).toContain("Banxico");
});

test("banxico-sie: series specs are unique and cite a specific GET", () => {
  const ids = BANXICO_SERIES.map((s) => s.serie);
  expect(new Set(ids).size).toBe(ids.length);
  const metrics = BANXICO_SERIES.map((s) => s.metric);
  expect(new Set(metrics).size).toBe(metrics.length);
  for (const s of BANXICO_SERIES) {
    const u = banxicoSeriesUrl(s);
    expect(u).toContain(`s=${s.serie},${s.cuadro},${s.nodo}`);
    expect(u.startsWith("https://www.banxico.org.mx/SieInternet/")).toBe(true);
    expect(banxicoCuadroUrl(s)).toContain(`idCuadro=${s.cuadro}`);
    for (const str of [s.label_es, s.unit]) expect(str.includes("—")).toBe(false);
  }
});

test("banxico-sie: monthly remittances parse to YYYY-MM with real values", () => {
  const obs = parseBanxicoSeries(remesas, specOf("SE27803"), TS);
  expect(obs.length).toBe(8);
  const jul = obs.find((o) => o.period === "2026-07")!;
  expect(jul.remesas_musd).toBeCloseTo(5570.582347, 5);
  expect(jul.iso3).toBe("MEX");
  expect(jul.version).toBe(versionFor(specOf("SE27803")));
  expect(jul.source_url).toBe(banxicoSeriesUrl(specOf("SE27803")));
  expect(jul.observation_ts).toBe("2026-07-01T00:00:00.000Z");
});

test("banxico-sie: `from` window drops older months, never pads", () => {
  const obs = parseBanxicoSeries(remesas, specOf("SE27803"), TS, "2000-01");
  expect(obs.map((o) => o.period)).toEqual([
    "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07",
  ]);
});

test("banxico-sie: daily SPEI drops the -989898 N/E sentinel", () => {
  const obs = parseBanxicoSeries(spei, specOf("SF336085"), TS);
  expect(obs.length).toBe(7);
  expect(obs.some((o) => o.period === "2009-01-01")).toBe(false);
  const last = obs[obs.length - 1]!;
  expect(last.period).toBe("2026-09-21");
  expect(last.spei_ops_total).toBe(26318002);
  const windowed = parseBanxicoSeries(spei, specOf("SF336085"), TS, dailyCutoff(new Date(TS)));
  expect(windowed.map((o) => o.period)[0]).toBe("2026-09-16");
  expect(windowed.length).toBe(6);
});

test("banxico-sie: mismatched serie, junk rows and dead bodies yield nothing", () => {
  expect(parseBanxicoSeries(remesas, specOf("SE27808"), TS)).toEqual([]);
  expect(parseBanxicoSeries(null, specOf("SE27803"), TS)).toEqual([]);
  expect(parseBanxicoSeries("", specOf("SE27803"), TS)).toEqual([]);
  expect(parseBanxicoSeries({ serie: "SE27803" }, specOf("SE27803"), TS)).toEqual([]);
  const junk = {
    serie: "SE27803",
    valores: [["2026-07-01", null], ["bad", 1], ["2026-06-01", "NaN"], ["2026-05-01", 12.5], [], "x"],
  };
  const obs = parseBanxicoSeries(junk, specOf("SE27803"), TS);
  expect(obs.map((o) => [o.period, o.remesas_musd])).toEqual([["2026-05", 12.5]]);
});

test("banxico-sie: one metric per (period, version); store keys never collide", () => {
  const a = parseBanxicoSeries(remesas, specOf("SE27803"), TS);
  const b = parseBanxicoSeries({ ...remesas, serie: "SE27808" }, specOf("SE27808"), TS);
  const merged = upsertObservations(a, b);
  expect(merged.length).toBe(a.length + b.length);
  expect(new Set(merged.map(observationKey)).size).toBe(merged.length);
  // Monthly rows survive the 90-day daily prune; daily SPEI rows are pruned by age.
  const d = parseBanxicoSeries(spei, specOf("SF336085"), TS);
  const kept = pruneDailyOlderThan([...a, ...d], 90, new Date(TS));
  expect(kept.filter((o) => o.period.length === 7).length).toBe(a.length);
  expect(kept.some((o) => o.period === "2009-01-02")).toBe(false);
});
