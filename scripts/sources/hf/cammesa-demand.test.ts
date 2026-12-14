import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CAMMESA_CSV_URL,
  CAMMESA_DEMAND_SOURCE,
  CAMMESA_METRICS,
  CAMMESA_SERIES,
  adapterCammesaDemand,
  cammesaMetricUrl,
  cammesaSeriesUrl,
  parseCammesaCsv,
  parseCammesaSeriesJson,
} from "./cammesa-demand";

const FX = join(import.meta.dir, "fixtures");
const TS = "2026-09-30T00:00:00.000Z";
const head = JSON.parse(readFileSync(join(FX, "cammesa-demand-series-head.json"), "utf8"));
const tail = JSON.parse(readFileSync(join(FX, "cammesa-demand-series-tail.json"), "utf8"));
const csv = readFileSync(join(FX, "cammesa-demand-monthly.csv"), "utf8");

describe("cammesa-demand: series API parser (recorded 2026-09-30)", () => {
  test("latest months carry every metric with real values", () => {
    const obs = parseCammesaSeriesJson(tail, cammesaSeriesUrl(), TS);
    expect(obs.map((o) => o.period)).toEqual(["2026-05", "2026-06", "2026-07", "2026-08"]);
    const aug = obs.find((o) => o.period === "2026-08")!;
    expect(aug.iso3).toBe("ARG");
    expect(aug.source).toBe(CAMMESA_DEMAND_SOURCE);
    expect(aug.demand_gwh).toBeCloseTo(12432.028, 3);
    expect(aug.demand_residential_gwh).toBeCloseTo(6093.065, 3);
    expect(aug.demand_commerce_industry_gwh).toBeCloseTo(4100.505, 3);
    expect(aug.demand_large_users_gwh).toBeCloseTo(2238.458, 3);
    expect(aug.peak_mw).toBe(24956);
    expect(aug.observation_ts).toBe("2026-08-01T00:00:00.000Z");
    expect(aug.source_url).toBe(cammesaSeriesUrl());
  });

  test("null sectoral values in 2001 are omitted, never filled", () => {
    const obs = parseCammesaSeriesJson(head, cammesaSeriesUrl(), TS);
    expect(obs[0].period).toBe("2001-01");
    expect(obs[0].demand_gwh).toBe(6866.26);
    expect(obs[0].peak_mw).toBe(13501);
    expect("demand_residential_gwh" in obs[0]).toBe(false);
    expect("demand_large_users_gwh" in obs[0]).toBe(false);
  });

  test("columns are mapped by echoed id, not position", () => {
    const swapped = {
      data: [["2026-08-01", 24956, 12432.03]],
      meta: [
        { frequency: "month" },
        { field: { id: CAMMESA_SERIES.peak_mw.id } },
        { field: { id: CAMMESA_SERIES.demand_gwh.id } },
      ],
    };
    const [o] = parseCammesaSeriesJson(swapped, "u", TS);
    expect(o.peak_mw).toBe(24956);
    expect(o.demand_gwh).toBe(12432.03);
  });

  test("dead / error / foreign bodies yield no rows", () => {
    expect(parseCammesaSeriesJson(null, "u", TS)).toEqual([]);
    expect(parseCammesaSeriesJson({ errors: [{ error: "Serie inexistente" }] }, "u", TS)).toEqual([]);
    expect(
      parseCammesaSeriesJson({ data: [["2026-08-01", 1]], meta: [{}, { field: { id: "999.9_OTHER" } }] }, "u", TS),
    ).toEqual([]);
    // an all-null month is dropped entirely
    expect(
      parseCammesaSeriesJson(
        { data: [["2026-09-01", null]], meta: [{}, { field: { id: CAMMESA_SERIES.demand_gwh.id } }] },
        "u",
        TS,
      ),
    ).toEqual([]);
  });
});

describe("cammesa-demand: CSV fallback parser", () => {
  test("parses the distribution CSV to the same values as the API", () => {
    const obs = parseCammesaCsv(csv, CAMMESA_CSV_URL, TS);
    expect(obs.map((o) => o.period)).toEqual(["2001-01", "2001-02", "2026-06", "2026-07", "2026-08"]);
    const api = parseCammesaSeriesJson(tail, "u", TS);
    for (const p of ["2026-06", "2026-07", "2026-08"]) {
      const a = api.find((o) => o.period === p)!;
      const c = obs.find((o) => o.period === p)!;
      for (const m of CAMMESA_METRICS) expect(c[m]).toBe(a[m]);
    }
    expect("demand_commerce_industry_gwh" in obs[0]).toBe(false);
    expect(obs[0].source_url).toBe(CAMMESA_CSV_URL);
  });

  test("empty text yields no rows", () => {
    expect(parseCammesaCsv("", CAMMESA_CSV_URL, TS)).toEqual([]);
  });
});

describe("cammesa-demand: URLs + adapter shape", () => {
  test("series URL names every series id; metric URLs are specific", () => {
    const u = cammesaSeriesUrl();
    for (const m of CAMMESA_METRICS) {
      expect(u).toContain(CAMMESA_SERIES[m].id);
      expect(cammesaMetricUrl(m)).toContain(`ids=${CAMMESA_SERIES[m].id}`);
    }
    expect(u.startsWith("https://apis.datos.gob.ar/series/api/series/")).toBe(true);
  });

  test("adapter exposes the HF adapter contract", () => {
    expect(adapterCammesaDemand.source).toBe("CAMMESA_DEMAND");
    expect(typeof adapterCammesaDemand.run).toBe("function");
    expect(adapterCammesaDemand.name).not.toContain("—");
  });
});
