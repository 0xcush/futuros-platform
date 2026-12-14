import { expect, test } from "bun:test";
import fixture from "./fixtures/cepal-time-use.json";
import {
  TIME_USE_PICKS,
  adapterCepalTimeUse,
  applyFloors,
  buildTimeUseSeries,
  cepalTimeUseUrl,
  gapSeries,
  seriesFromCepalRows,
  type CepalDimension,
  type CepalRow,
} from "./cepal-time-use";
import { PREFIXES, SOURCES } from "./cepal-time-use.meta";
import { SOURCE_REGISTRY, inferSourceKey } from "../../../../src/lib/source-registry";
import { ISO3_COUNTRIES } from "../../lib";

// Verbatim subset of the live responses recorded 2026-09-30 (notes_ids dropped).
const FX = (fixture as { indicators: Record<string, { dimensions: CepalDimension[]; data: CepalRow[] }> })
  .indicators;
const pick = (id: number) => TIME_USE_PICKS.find((p) => p.cepalId === id)!;

test("adapter shape and specs", () => {
  expect(adapterCepalTimeUse.name).toBe("CEPALSTAT time use and unpaid care (OIG)");
  const ids = TIME_USE_PICKS.map((p) => p.spec.id);
  expect(new Set(ids).size).toBe(ids.length);
  const slugs = new Set([
    "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
    "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
    "cohesion-social-inclusion", "gobernanza-democratica",
  ]);
  for (const p of TIME_USE_PICKS) {
    expect(p.spec.source_key).toBe("ECLAC");
    expect(p.spec.good_direction).toBe("down");
    for (const s of p.spec.pillars) expect(slugs.has(s), s).toBe(true);
    for (const f of [p.spec.label_es, p.spec.label_en, p.spec.source_name, p.spec.unit]) {
      expect(f.includes("—")).toBe(false);
    }
  }
});

test("prefix rules resolve to the registered ECLAC key and do not shadow other stems", () => {
  expect(SOURCES).toEqual({});
  expect(SOURCE_REGISTRY.ECLAC).toBeDefined();
  const prefixes = PREFIXES.map(([p]) => p);
  for (const p of TIME_USE_PICKS) {
    expect(prefixes).toContain(`${p.spec.citation_prefix}-`);
    expect(inferSourceKey(`${p.spec.citation_prefix}-mex-2024`)).toBe("ECLAC");
  }
  for (const [p, key] of PREFIXES) {
    expect(key).toBe("ECLAC");
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    // Existing cepal-* stems this namespace must never prune.
    for (const other of ["cepal-mujeres-", "cepal-lfpr-", "cepal-mat-adol-", "cepal-femicidio-", "cepal-pop-total-"]) {
      expect(other.startsWith(p)).toBe(false);
      expect(p.startsWith(other)).toBe(false);
    }
  }
});

test("source url is the per-indicator dashboard, never the ECLAC landing", () => {
  const root = SOURCE_REGISTRY.ECLAC.url_root;
  for (const p of TIME_USE_PICKS) {
    const u = cepalTimeUseUrl(p.cepalId);
    expect(u).not.toBe(root);
    expect(u).not.toBe(`${root}/`);
    expect(u).toContain(`indicator_id=${p.cepalId}`);
  }
});

test("5531 slice keeps women + national only, drops aggregates (null iso3) and out-of-LAC", () => {
  const { dimensions, data } = FX["5531"];
  const s = seriesFromCepalRows(dimensions, data, { sexo: "Mujeres", "área geográfica": "Nacional" }, { maxYear: 2026 });
  expect(s.has("MEX")).toBe(true);
  for (const k of s.keys()) expect(ISO3_COUNTRIES as readonly string[]).toContain(k);
  expect(s.get("MEX")!.at(-1)).toEqual({ year: 2024, value: 71.8 });
  expect(s.get("URY")!.at(-1)).toEqual({ year: 2024, value: 40.1 });
  // ascending and unique years
  for (const series of s.values()) {
    for (let i = 1; i < series.length; i++) expect(series[i].year).toBeGreaterThan(series[i - 1].year);
  }
  // Men slice differs from women (filter is honoured, not collapsed)
  const men = seriesFromCepalRows(dimensions, data, { sexo: "Hombres", "área geográfica": "Nacional" }, { maxYear: 2026 });
  expect(men.get("MEX")!.at(-1)!.value).not.toBe(71.8);
});

test("an unpinned non-country/year dimension makes the slice empty, not mixed", () => {
  const { dimensions, data } = FX["5531"];
  expect(seriesFromCepalRows(dimensions, data, { sexo: "Mujeres" }).size).toBe(0);
  expect(seriesFromCepalRows(dimensions, data, { sexo: "NoSuchMember", "área geográfica": "Nacional" }).size).toBe(0);
});

test("3201 women share of the day parses from the recorded fixture", () => {
  const { dimensions, data } = FX["3201"];
  const s = seriesFromCepalRows(dimensions, data, { sexo: "Mujer" }, { maxYear: 2026 });
  expect(s.get("MEX")!.at(-1)).toEqual({ year: 2024, value: 20.9 });
  expect(s.get("CHL")!.at(-1)!.year).toBe(2023);
});

test("gap pairs only same-year women and men; unmatched years dropped", () => {
  const w = new Map([["MEX", [{ year: 2014, value: 40 }, { year: 2019, value: 42.84 }]]]);
  const m = new Map([["MEX", [{ year: 2019, value: 17.21 }]]]);
  expect(gapSeries(w, m).get("MEX")).toEqual([{ year: 2019, value: 25.63 }]);
  expect(gapSeries(w, new Map()).size).toBe(0);
  const { dimensions, data } = FX["2640"];
  const g = buildTimeUseSeries(pick(2640), dimensions, data, { currentYear: 2026, allowStale: true });
  expect(g.get("PER")!.at(-1)).toEqual({ year: 2024, value: 21.4 });
});

test("floors: minPoints and the vintage rule drop countries, never fill them", () => {
  const s = new Map([
    ["MEX", [{ year: 2019, value: 1 }, { year: 2024, value: 2 }]],
    ["CHL", [{ year: 2019, value: 1 }, { year: 2023, value: 2 }]],
    ["PER", [{ year: 2024, value: 2 }]],
  ]);
  const kept = applyFloors(s, { currentYear: 2026 });
  expect([...kept.keys()]).toEqual(["MEX"]);
  expect(kept.get("MEX")).toEqual(s.get("MEX"));
  const stale = applyFloors(s, { currentYear: 2026, allowStale: true });
  expect([...stale.keys()].sort()).toEqual(["CHL", "MEX"]);
  // In the fixture, the stale time-use geos fall away under the default rule.
  const { dimensions, data } = FX["3201"];
  const fresh = buildTimeUseSeries(pick(3201), dimensions, data, { currentYear: 2026 });
  for (const series of fresh.values()) expect(series.at(-1)!.year).toBeGreaterThanOrEqual(2024);
  expect(fresh.has("CHL")).toBe(false);
});

test("cepal-time-use is wired into WAVE_G_ADAPTERS and resolves via ECLAC", async () => {
  const { WAVE_G_ADAPTERS } = await import("./index");
  const { inferSourceKey } = await import("../../../../src/lib/source-registry");
  expect(WAVE_G_ADAPTERS.map((a) => a.name)).toContain("CEPALSTAT time use and unpaid care (OIG)");
  // Prefixes reuse the built-in ECLAC key (cepal-* → ECLAC); no new SourceKey.
  for (const [p] of PREFIXES) {
    expect(inferSourceKey(`${p}bra-2024`)).toBe("ECLAC");
  }
  expect(inferSourceKey("cepal-inactcuidado-bra-2024")).toBe("ECLAC");
  expect(inferSourceKey("cepal-tnrprop-mex-2024")).toBe("ECLAC");
  expect(inferSourceKey("cepal-tnrbrecha-col-2024")).toBe("ECLAC");
});
