import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import { deepLinkFor, inferSourceKey, lookupSourceMeta } from "../../../../src/lib/source-registry";
import { PREFIXES } from "./ucdp-ged-violence-type.meta";
import {
  adapterUcdpGedViolenceType,
  aggregateGedByType,
  indicatorsFromAggregate,
  seriesFromAggregate,
  ucdpVtCountryUrl,
  UCDP_VT_START_YEAR,
} from "./ucdp-ged-violence-type";

// 20 GED 26.1 event rows (BRA/COL/HTI/MEX 2024-2025, one per
// country-year-type, plus one Ukraine row) re-serialized from
// https://ucdp.uu.se/downloads/ged/ged261-csv.zip on 2026-09-30. Coded and
// numeric columns are verbatim; free-text source/location columns and
// coordinates are blanked (no event-level detail committed). Row 1 carries a
// synthetic quoted headline with a comma, escaped quotes and a newline to
// exercise the quote-aware scanner.
const FIXTURE = readFileSync(
  path.join(import.meta.dir, "fixtures", "ucdp-ged-sample.csv"),
  "utf8",
);

test("adapter is exported with a stable name", () => {
  expect(adapterUcdpGedViolenceType.name).toBe("UCDP GED by violence type");
  expect(typeof adapterUcdpGedViolenceType.run).toBe("function");
});

test("aggregates the fixture by violence type, LAC only", () => {
  const agg = aggregateGedByType(FIXTURE);
  expect(agg).not.toBeNull();
  if (!agg) return;
  expect(agg.rows).toBe(19); // the Ukraine row (GW 369) is dropped
  expect(agg.maxYear).toBe(2025);
  expect(agg.sums.nonstate.get("MEX")?.get(2024)).toBe(3);
  expect(agg.sums.nonstate.get("HTI")?.get(2024)).toBe(64);
  expect(agg.sums.onesided.get("HTI")?.get(2025)).toBe(6);
  expect(agg.sums.statebased.get("COL")?.get(2024)).toBe(2);
  // civilians = Σ deaths_civilians across all three types
  expect(agg.sums.civilians.get("HTI")?.get(2024)).toBe(66);
  expect(agg.sums.total.get("HTI")?.get(2024)).toBe(72);
  expect(agg.sums.total.has("UKR")).toBe(false);
});

test("parser guard: missing column returns null", () => {
  const broken = FIXTURE.replace("type_of_violence", "violence_kind");
  expect(aggregateGedByType(broken)).toBeNull();
  expect(aggregateGedByType("")).toBeNull();
});

test("parser guard: unknown violence type returns null", () => {
  const header = FIXTURE.slice(0, FIXTURE.indexOf("\n") + 1);
  const cols = header.trim().split(",");
  const row = cols.map((c) =>
    c === "year" ? "2024" : c === "type_of_violence" ? "9" : c === "country_id" ? "70"
      : c === "best" ? "1" : c === "deaths_civilians" ? "0" : "",
  );
  expect(aggregateGedByType(header + row.join(",") + "\n")).toBeNull();
});

test("series are 0-filled for all 25 geos and floor-checked (no imputation beyond UCDP's real zero)", () => {
  const agg = aggregateGedByType(FIXTURE)!;
  // Only BRA/COL/HTI/MEX carry non-state deaths in the fixture: under the 8 floor.
  expect(seriesFromAggregate(agg.sums.nonstate, UCDP_VT_START_YEAR, 2025)).toBeNull();
  const s = seriesFromAggregate(agg.sums.nonstate, 2024, 2025, 4);
  expect(s).not.toBeNull();
  expect(s!.size).toBe(25);
  expect(s!.get("MEX")).toEqual([{ year: 2024, value: 3 }, { year: 2025, value: 3 }]);
  expect(s!.get("ARG")).toEqual([{ year: 2024, value: 0 }, { year: 2025, value: 0 }]);
  expect(seriesFromAggregate(agg.sums.nonstate, 2024, 2025, 5)).toBeNull();
});

test("indicatorsFromAggregate drops every metric under the floor and never emits the running year", () => {
  const agg = aggregateGedByType(FIXTURE)!;
  expect(indicatorsFromAggregate(agg, 2026)).toEqual([]);
  // Force a floor pass by widening the geo set synthetically in-memory.
  for (const iso of ["ARG", "BOL", "CHL", "ECU"]) {
    agg.sums.onesided.set(iso, new Map([[2025, 1]]));
  }
  const out = indicatorsFromAggregate({ ...agg, maxYear: 2026 }, 2026);
  const os = out.find((d) => d.spec.id === "ucdp_onesided_violence_deaths");
  expect(os).toBeDefined();
  const pts = os!.byCountry.get("HTI")!;
  expect(pts[0].year).toBe(UCDP_VT_START_YEAR);
  expect(pts[pts.length - 1].year).toBe(2025); // 2026 is partial, excluded
  expect(pts[pts.length - 1].value).toBe(6);
});

test("country URL is more specific than url_root for every ISO3", () => {
  const root = lookupSourceMeta("UCDP")!.url_root;
  for (const iso of ISO3_COUNTRIES) {
    const u = ucdpVtCountryUrl(iso);
    expect(u, iso).not.toBe(root);
    expect(u.replace(/\/$/, ""), iso).not.toBe(root.replace(/\/$/, ""));
    expect(u.startsWith("https://ucdp.uu.se/country/"), iso).toBe(true);
  }
});

test("citation prefixes resolve to UCDP and deep-link the country page", () => {
  for (const [p, key] of PREFIXES) {
    expect(key).toBe("UCDP");
    expect(p.endsWith("-")).toBe(true);
    // never a leading segment of the existing total-series namespaces
    expect("ucdp-ov-deaths-mex-2025".startsWith(p)).toBe(false);
    expect("ucdp-ov-events-mex-2025".startsWith(p)).toBe(false);
    const id = `${p}mex-2025`;
    expect(inferSourceKey(id)).toBe("UCDP");
    expect(deepLinkFor(id)).toBe("https://ucdp.uu.se/country/70");
  }
});
