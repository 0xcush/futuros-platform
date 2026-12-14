import { expect, test } from "bun:test";
import path from "node:path";
import { ISO3_COUNTRIES, parseCsv } from "../../lib";
import { PREFIXES, SOURCES } from "./github-ig-expand.meta";
import { inferSourceKey, lookupSourceMeta } from "../../../../src/lib/source-registry";
import {
  adapterGitHubIgExpand,
  collabShares,
  countSeries,
  IG_SITE,
  IG_SPECS,
  igEconomyUrl,
  MIN_COLLAB_PAIRS,
  pusherCount,
  quarterValues,
} from "./github-ig-expand";

// Fixtures are verbatim row subsets of github/innovationgraph data/*.csv
// (CC0-1.0), fetched 2026-09-30. No network in this file.
const FX = path.join(import.meta.dir, "fixtures");
async function rows(name: string): Promise<Record<string, string>[]> {
  return parseCsv(await Bun.file(path.join(FX, name)).text()) as Record<string, string>[];
}

test("adapter is named and exposes six specs with stable ids", () => {
  expect(adapterGitHubIgExpand.name).toBe("GitHub Innovation Graph (expanded datasets)");
  const ids = Object.values(IG_SPECS).map((s) => s.id);
  expect(ids).toEqual([
    "github_organizations",
    "github_repositories",
    "github_collab_intra_latam_share",
    "github_collab_us_share",
    "github_python_pushers",
    "github_mit_license_pushers",
  ]);
  for (const s of Object.values(IG_SPECS)) {
    expect(s.pillars).toEqual(["innovacion-soberania-tecnologica"]);
    expect(s.source_key).toBe("GITHUB");
    for (const f of [s.label_es, s.label_en, s.source_name]) expect(f.includes("—")).toBe(false);
  }
  // Dependency lenses are neutral, never scored as good/bad.
  expect(IG_SPECS.collabUs.good_direction).toBe("neutral");
  expect(IG_SPECS.collabLatam.good_direction).toBe("neutral");
});

test("citation prefixes are registered, resolve to GITHUB, and cannot prune the core ids", () => {
  expect(SOURCES).toEqual({});
  const registered = new Set(PREFIXES.map(([p]) => p));
  for (const s of Object.values(IG_SPECS)) {
    expect(registered.has(`${s.citation_prefix}-`), s.citation_prefix).toBe(true);
    expect(inferSourceKey(`${s.citation_prefix}-bra-2026`)).toBe("GITHUB");
    // Ingest prunes ids starting with `<prefix>-`; none of the core adapter's
    // ids may start with ours, and ours may not start with theirs.
    for (const core of ["github-developers", "github-git-pushes"]) {
      expect(`${core}-bra-2026`.startsWith(`${s.citation_prefix}-`)).toBe(false);
      expect(`${s.citation_prefix}-bra-2026`.startsWith(`${core}-`)).toBe(false);
    }
  }
  for (const [p, key] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(key).toBe("GITHUB");
  }
  expect(lookupSourceMeta("GITHUB").url_root).toBe(IG_SITE);
});

test("per-economy URL is more specific than the GITHUB url_root for every ISO3", () => {
  const root = lookupSourceMeta("GITHUB").url_root;
  for (const iso of ISO3_COUNTRIES) {
    const u = igEconomyUrl(iso);
    expect(u, iso).not.toBe(root);
    expect(u, iso).not.toBe(`${root}/`);
  }
  expect(igEconomyUrl("BRA")).toBe("https://innovationgraph.github.com/economies/BR");
});

test("count series keeps the latest quarter per year and drops non-LAC geos", async () => {
  const s = countSeries(await rows("github-ig-organizations.csv"), "organizations");
  expect([...s.keys()].sort()).toEqual(["ARG", "BRA", "MEX", "URY"]); // US dropped
  expect(s.get("BRA")).toEqual([
    { year: 2025, value: 334552 }, // Q4 2025
    { year: 2026, value: 356493 }, // Q1 2026 (latest published)
  ]);
  expect(s.get("URY")).toEqual([
    { year: 2025, value: 7491 },
    { year: 2026, value: 8099 },
  ]);
});

test("count series drops nulls, bad rows and single-point countries (no imputation)", () => {
  const s = countSeries(
    [
      { organizations: "10", iso2_code: "CL", year: "2024", quarter: "4" },
      { organizations: "", iso2_code: "CL", year: "2025", quarter: "4" }, // null, not zero
      { organizations: "12", iso2_code: "CL", year: "2026", quarter: "1" },
      { organizations: "5", iso2_code: "PE", year: "2026", quarter: "1" }, // one point only
      { organizations: "9", iso2_code: "EU", year: "2025", quarter: "4" }, // aggregate
      { organizations: "9", iso2_code: "BS", year: "2025", quarter: "4" }, // not a Futuros geo
      { organizations: "9", iso2_code: "BS", year: "2026", quarter: "1" },
      { organizations: "x", iso2_code: "CO", year: "2025", quarter: "4" },
    ],
    "organizations",
  );
  expect([...s.keys()]).toEqual(["CHL"]);
  expect(s.get("CHL")).toEqual([
    { year: 2024, value: 10 },
    { year: 2026, value: 12 },
  ]);
});

test("collab shares match upstream arithmetic, exclude EU and self pairs, gap thin quarters", async () => {
  const r = await rows("github-ig-economy-collaborators.csv");
  const { intraLatam, us } = collabShares(r);
  // Recompute BRA 2026-Q1 by hand from the same rows.
  const q = r.filter((x) => x.source === "BR" && x.year === "2026" && x.quarter === "1");
  const kept = q.filter((x) => x.destination !== "EU" && x.destination !== "BR");
  const total = kept.reduce((a, x) => a + Number(x.weight), 0);
  const usW = kept.filter((x) => x.destination === "US").reduce((a, x) => a + Number(x.weight), 0);
  expect(kept.length).toBeGreaterThanOrEqual(MIN_COLLAB_PAIRS);
  const bra = us.get("BRA")!;
  expect(bra[bra.length - 1]).toEqual({ year: 2026, value: Math.round((usW / total) * 10000) / 100 });
  expect(bra[bra.length - 1].value).toBe(60.81);
  expect(intraLatam.get("BRA")!.at(-1)).toEqual({ year: 2026, value: 3.96 });
  // Suriname reports a single pair (SR→US) in 2026-Q1: a gap, never "100% US".
  expect(us.has("SUR")).toBe(false);
  expect(intraLatam.has("SUR")).toBe(false);
});

test("collab: a thin latest quarter is a gap, not a fallback to an earlier quarter", () => {
  const mk = (year: string, quarter: string, n: number, dst = "US") =>
    Array.from({ length: n }, (_, i) => ({
      weight: "10",
      source: "CO",
      destination: i === 0 ? dst : ["MX", "AR", "DE", "FR", "IN", "ES", "GB", "CA", "JP", "NG"][i - 1],
      year,
      quarter,
    }));
  const r = [
    ...mk("2024", "4", 9),
    ...mk("2025", "3", 9),
    ...mk("2025", "4", 2), // thin latest quarter of 2025
    ...mk("2026", "1", 9),
    { weight: "999", source: "CO", destination: "EU", year: "2026", quarter: "1" },
    { weight: "999", source: "CO", destination: "CO", year: "2026", quarter: "1" },
  ];
  const { us, intraLatam } = collabShares(r);
  const co = us.get("COL")!;
  expect(co.map((p) => p.year)).toEqual([2024, 2026]);
  // 1 of 9 equal-weight pairs to US; EU and self rows ignored.
  expect(co[1].value).toBe(Math.round((1 / 9) * 10000) / 100);
  // MX and AR are LAC partners → 2 of 9.
  expect(intraLatam.get("COL")![1].value).toBe(Math.round((2 / 9) * 10000) / 100);
});

test("pusher counts filter by category and never mix categories", async () => {
  const py = pusherCount(await rows("github-ig-languages.csv"), (r) => r.language === "Python");
  expect(py.get("BRA")!.at(-1)).toEqual({ year: 2026, value: 132453 });
  expect(py.has("USA")).toBe(false);
  const mit = pusherCount(await rows("github-ig-licenses.csv"), (r) => r.spdx_license === "MIT");
  expect(mit.get("BRA")!.at(-1)).toEqual({ year: 2026, value: 67996 });
  expect(mit.get("MEX")!.at(-1)).toEqual({ year: 2026, value: 12144 });
  // Apache-2.0 rows for the same quarter must not leak into the MIT count.
  const apache = quarterValues(
    (await rows("github-ig-licenses.csv")).filter((r) => r.spdx_license === "Apache-2.0"),
    "num_pushers",
  );
  expect(apache.get("BRA")!.get(2026)!.v).not.toBe(67996);
});
