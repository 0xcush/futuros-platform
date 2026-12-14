import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { ISO3_COUNTRIES } from "../../lib";
import { SOURCES, PREFIXES } from "./overture-places.meta";
import { inferSourceKey, lookupSourceMeta } from "../../../../src/lib/source-registry";
import {
  OVERTURE_CITATION_PREFIXES,
  OVERTURE_INDICATOR_IDS,
  OVERTURE_SNAPSHOT_PATH,
  OVERTURE_URL_ROOT,
  indicatorsFromDoc,
  metricValue,
  overtureCountryUrl,
  seriesFromSnapshots,
  type OvertureDoc,
  type OvertureSnapshot,
} from "./overture-places";

// Zero network: every value below is an inline fixture or the committed aggregate.

function snap(release: string, counts: OvertureSnapshot["counts"], pop: OvertureSnapshot["population"]): OvertureSnapshot {
  return { release, year: Number(release.slice(0, 4)), population: pop, counts };
}

const TEN = ISO3_COUNTRIES.slice(0, 10);
const tenCounts = Object.fromEntries(
  TEN.map((iso, i) => [
    iso,
    { total: 10_000 * (i + 1), with_website: 1_000 * (i + 1), health_care: 500, education: 400, community_and_government: 100 },
  ]),
);
const tenPop = Object.fromEntries(TEN.map((iso) => [iso, { value: 1_000_000, year: 2025 }]));

test("OVERTURE metadata: url_root, methodology, license, prefixes", () => {
  const m = SOURCES.OVERTURE;
  expect(m).toBeDefined();
  expect(m.key).toBe("OVERTURE");
  expect(m.url_root).toBe(OVERTURE_URL_ROOT);
  expect(m.url_root.length).toBeGreaterThan(20);
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en!.length).toBeGreaterThan(80);
  expect(m.methodology_pt!.length).toBeGreaterThan(80);
  expect(m.license).toBe("open");
  const keys = new Set(PREFIXES.map(([p]) => p));
  for (const p of OVERTURE_CITATION_PREFIXES) expect(keys.has(`${p}-`)).toBe(true);
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("OVERTURE");
  }
});

test("OVERTURE key and prefixes resolve via source-registry", () => {
  const existing = lookupSourceMeta("OVERTURE");
  expect(existing).toBeDefined();
  expect(existing!.agency).toBe(SOURCES.OVERTURE.agency);
  expect(inferSourceKey("overture-places-total-ury-2026")).toBe("OVERTURE");
  expect(inferSourceKey("overture-places-health-bra-2026")).toBe("OVERTURE");
});

test("per-country deep link is strictly more specific than url_root", () => {
  for (const iso of ISO3_COUNTRIES) {
    const u = overtureCountryUrl(iso);
    expect(u).not.toBe(OVERTURE_URL_ROOT);
    expect(u).toMatch(/^https:\/\/explore\.overturemaps\.org\/#\d+\/-?\d/);
  }
});

test("metricValue: per-capita and share math, gaps stay null", () => {
  const s = snap("2026-09-23.1", {
    URY: { total: 65_210, with_website: 6_521, health_care: 2_623, education: 0, community_and_government: 2_238 },
    PRY: { total: 0 },
  }, { URY: { value: 3_400_000, year: 2025 } });
  expect(metricValue(s, "URY", { kind: "per_capita", field: "total", per: 1_000 })).toBeCloseTo(19.18, 2);
  expect(metricValue(s, "URY", { kind: "per_capita", field: "health_care", per: 100_000 })).toBeCloseTo(77.15, 2);
  expect(metricValue(s, "URY", { kind: "share", field: "with_website" })).toBe(10);
  // zero mapped places is a coverage gap, not a measured zero
  expect(metricValue(s, "URY", { kind: "per_capita", field: "education", per: 100_000 })).toBeNull();
  // no population row, zero total, absent country
  expect(metricValue(s, "PRY", { kind: "share", field: "with_website" })).toBeNull();
  expect(metricValue(s, "ARG", { kind: "per_capita", field: "total", per: 1_000 })).toBeNull();
});

test("seriesFromSnapshots: latest release per year, non-LAC codes dropped, no imputation", () => {
  const doc: OvertureDoc = {
    snapshots: [
      snap("2026-09-23.1", { URY: { total: 2_000 }, USA: { total: 9_999 } }, { URY: { value: 1_000_000, year: 2025 }, USA: { value: 1, year: 2025 } }),
      snap("2026-08-19.0", { URY: { total: 1_000 }, PRY: { total: 500 } }, { URY: { value: 1_000_000, year: 2025 }, PRY: { value: 1_000_000, year: 2025 } }),
      snap("2027-01-10.0", { URY: { total: 3_000 } }, { URY: { value: 1_000_000, year: 2025 } }),
    ],
  };
  const m = { kind: "per_capita" as const, field: "total", per: 1_000 };
  const s1 = seriesFromSnapshots(doc, m, 1);
  expect(s1.get("URY")).toEqual([
    { year: 2026, value: 2 },
    { year: 2027, value: 3 },
  ]);
  // PRY only appears in the superseded 2026-08 release: gone, not back-filled.
  expect(s1.has("PRY")).toBe(false);
  expect(s1.has("USA")).toBe(false);
  // minPoints enforced
  const s2 = seriesFromSnapshots(doc, m, 3);
  expect(s2.size).toBe(0);
});

test("indicatorsFromDoc: 8-country floor and neutral, source-labelled specs", () => {
  const ok = indicatorsFromDoc({ snapshots: [snap("2026-09-23.1", tenCounts, tenPop)] });
  expect(ok.map((d) => d.spec.id).sort()).toEqual([...OVERTURE_INDICATOR_IDS].sort());
  for (const d of ok) {
    expect(d.byCountry.size).toBe(10);
    expect(d.spec.good_direction).toBe("neutral");
    expect(d.spec.minPoints).toBe(1);
    expect(d.spec.source_key).toBe("OVERTURE");
    expect(d.spec.label_es).toContain("Overture");
    expect(d.spec.label_es.includes("—")).toBe(false);
    expect(d.spec.label_en.includes("—")).toBe(false);
    for (const p of d.spec.pillars) {
      expect([
        "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
        "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
        "cohesion-social-inclusion", "gobernanza-democratica",
      ]).toContain(p);
    }
  }
  const sevenCounts = Object.fromEntries(Object.entries(tenCounts).slice(0, 7));
  expect(indicatorsFromDoc({ snapshots: [snap("2026-09-23.1", sevenCounts, tenPop)] })).toEqual([]);
});

test("committed aggregate (if baked) parses and clears the floor", () => {
  if (!existsSync(OVERTURE_SNAPSHOT_PATH)) return;
  const doc = JSON.parse(readFileSync(OVERTURE_SNAPSHOT_PATH, "utf8")) as OvertureDoc;
  expect(doc.snapshots.length).toBeGreaterThan(0);
  for (const s of doc.snapshots) {
    expect(s.release).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    for (const iso of Object.keys(s.counts)) expect(ISO3_COUNTRIES as readonly string[]).toContain(iso);
  }
  const out = indicatorsFromDoc(doc);
  expect(out.length).toBeGreaterThan(0);
  for (const d of out) expect(d.byCountry.size).toBeGreaterThanOrEqual(8);
});
