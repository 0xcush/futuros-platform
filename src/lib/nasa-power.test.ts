import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EmptyHfStoreError,
  climateForIso,
  parseNasaPowerStore,
} from "./nasa-power";

const ROOT = join(import.meta.dir, "..", "..");

function fixture(over: Record<string, unknown> = {}) {
  return {
    source: "NASA_POWER",
    version: "v2.9.7",
    updated_at: "2026-08-28T18:45:36.538Z",
    geo_method: "capital_point",
    observations: [
      {
        iso3: "CRI",
        period: "2026-08-24",
        observation_ts: "2026-08-24T00:00:00.000Z",
        available_ts: "2026-08-28T18:45:34.007Z",
        source: "NASA_POWER",
        version: "v2.9.7",
        source_url: "https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M",
        geo_method: "capital_point",
        t2m_c: 24.31,
        prectotcorr_mm: 8.87,
      },
      {
        iso3: "CRI",
        period: "2026-08-25",
        observation_ts: "2026-08-25T00:00:00.000Z",
        available_ts: "2026-08-28T18:45:34.007Z",
        source: "NASA_POWER",
        version: "v2.9.7",
        source_url: "https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M",
        geo_method: "capital_point",
        t2m_c: 24.09,
        prectotcorr_mm: 14.57,
      },
    ],
    ...over,
  };
}

test("parseNasaPowerStore rejects empty observation arrays", () => {
  expect(() => parseNasaPowerStore({ source: "NASA_POWER", observations: [] })).toThrow(
    EmptyHfStoreError,
  );
  expect(() => parseNasaPowerStore({ source: "CHIRPS", observations: [] })).toThrow();
});

test("climateForIso returns latest CRI t2m + precip and the series", () => {
  const store = parseNasaPowerStore(fixture());
  const cri = climateForIso(store, "CRI");
  expect(cri).not.toBeNull();
  expect(cri!.latest.t2m_c).toBe(24.09);
  expect(cri!.latest.prectotcorr_mm).toBe(14.57);
  expect(cri!.latest.geo_method).toBe("capital_point");
  expect(cri!.latest.source_url).toContain("power.larc.nasa.gov");
  expect(cri!.series).toHaveLength(2);
  expect(climateForIso(store, "ZZZ")).toBeNull();
});

test("committed nasa-power.json is a live POWER store with CRI", () => {
  const raw = JSON.parse(
    readFileSync(join(ROOT, "public/data/hf-observations/nasa-power.json"), "utf8"),
  );
  const store = parseNasaPowerStore(raw);
  expect(store.observations.length).toBeGreaterThan(0);
  const cri = climateForIso(store, "CRI");
  expect(cri).not.toBeNull();
  expect(typeof cri!.latest.t2m_c).toBe("number");
  expect(cri!.latest.source).toBe("NASA_POWER");
  expect(cri!.latest.source_url).toContain("power.larc.nasa.gov");
});
