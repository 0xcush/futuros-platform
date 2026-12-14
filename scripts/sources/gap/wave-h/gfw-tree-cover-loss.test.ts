import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES, parseCsv } from "../../lib";
import {
  GFW_TCL_PINNED_VERSION, GFW_TCL_SPECS, PRIMARY_FIRST_YEAR,
  adapterGfwTreeCoverLoss, extentFromGfwRows, gfwCountryDashboardUrl,
  gfwDownloadCsvUrl, gfwTclChangeSql, gfwTclExtentSql, lossPctOfExtent,
  pickNewestVersion, seriesFromGfwRows,
} from "./gfw-tree-cover-loss";
import { PREFIXES, SOURCES } from "./gfw-tree-cover-loss.meta";

const fx = (f: string) => parseCsv(readFileSync(path.join(import.meta.dir, "fixtures", f), "utf8"));

test("adapter name is stable", () => {
  expect(adapterGfwTreeCoverLoss.name).toBe("GFW tree cover loss (UMD Hansen)");
});

test("GFW_TCL registry entry: landing root, methodology, licence", () => {
  const m = SOURCES.GFW_TCL;
  expect(m).toBeDefined();
  expect(m.key).toBe("GFW_TCL");
  expect(m.url_root).toBe("https://www.globalforestwatch.org/");
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en.length).toBeGreaterThan(80);
  expect(m.methodology_pt.length).toBeGreaterThan(80);
  expect(m.license).toBe("cc-by");
  for (const s of [m.methodology, m.methodology_en, m.methodology_pt, m.full]) {
    expect(s.includes("—")).toBe(false);
  }
});

test("every citation prefix has a registry rule and none is a bare gfw- namespace", () => {
  const rules = new Map(PREFIXES);
  for (const spec of Object.values(GFW_TCL_SPECS)) {
    expect(rules.get(`${spec.citation_prefix}-`), spec.citation_prefix).toBe("GFW_TCL");
    expect(spec.source_key).toBe("GFW_TCL");
    expect(spec.pillars).toEqual(["medio-ambiente-clima"]);
    expect(spec.good_direction).toBe("down");
    for (const s of [spec.label_es, spec.label_en, spec.source_name]) expect(s.includes("—")).toBe(false);
  }
  expect(rules.has("gfw-")).toBe(false);
  // Must not prune the existing archetype ids gfw-forest-* / gfw-fires-* / gfw-peru-*.
  for (const existing of ["gfw-forest-bra-2024", "gfw-fires-bol-2024", "gfw-peru-alerts-2024"]) {
    for (const spec of Object.values(GFW_TCL_SPECS)) {
      expect(existing.startsWith(`${spec.citation_prefix}-`)).toBe(false);
    }
  }
  // Rules are longest-first safe: gfw-tcl- never shadows gfw-tclpct-/gfw-tclemis-.
  expect("gfw-tclpct-bra-2025".startsWith("gfw-tcl-")).toBe(false);
});

test("country deep link is strictly more specific than url_root for every ISO3", () => {
  for (const iso of ISO3_COUNTRIES) {
    const u = gfwCountryDashboardUrl(iso);
    expect(u).not.toBe(SOURCES.GFW_TCL.url_root);
    expect(u.startsWith(SOURCES.GFW_TCL.url_root)).toBe(true);
    expect(u).toContain(`/dashboards/country/${iso}/`);
  }
});

test("SQL quotes the mixed-case emissions column and pins threshold 30", () => {
  const sql = gfwTclChangeSql(["BRA"]);
  expect(sql).toContain('"gfw_full_extent_gross_emissions__Mg_CO2e"');
  expect(sql).toContain("umd_tree_cover_density_2000__threshold = 30");
  expect(sql).not.toContain("is__umd_regional_primary_forest_2001");
  expect(gfwTclChangeSql(["BRA"], true)).toContain("is__umd_regional_primary_forest_2001 = true");
  expect(gfwTclExtentSql(["BRA"])).toContain("umd_tree_cover_extent_2000__ha");
  const url = gfwDownloadCsvUrl("gadm__tcl__iso_change", GFW_TCL_PINNED_VERSION, sql);
  expect(url).toContain(`/gadm__tcl__iso_change/${GFW_TCL_PINNED_VERSION}/download/csv?sql=`);
  expect(url).not.toContain("/latest/");
});

test("pickNewestVersion reads versions[] and ignores junk", () => {
  expect(pickNewestVersion({ data: { versions: ["v20250515", "v20260424", "v20251209"] } })).toBe("v20260424");
  expect(pickNewestVersion({ data: { versions: [] } })).toBeNull();
  expect(pickNewestVersion(null)).toBeNull();
  expect(pickNewestVersion({ data: { versions: ["latest", 3] } })).toBeNull();
});

test("loss/emissions parser: real fixture, drops non-Atlas BHS, no imputation", () => {
  const rows = fx("gfw-tcl-iso-change.csv");
  const loss = seriesFromGfwRows(rows, "ha", { digits: 1 });
  expect([...loss.keys()].sort()).toEqual(["BRA", "JAM", "URY"]);
  expect(loss.has("BHS")).toBe(false);
  expect(loss.get("BRA")).toEqual([
    { year: 2023, value: 2805355 },
    { year: 2024, value: 4391693.7 },
    { year: 2025, value: 2868122.4 },
  ]);
  expect(loss.get("JAM")!.at(-1)).toEqual({ year: 2025, value: 21169.8 });
  const emis = seriesFromGfwRows(rows, "co2", { scale: 1e6, digits: 3 });
  expect(emis.get("BRA")!.at(-1)).toEqual({ year: 2025, value: 1483.756 });
});

test("parser drops blanks/non-finite and enforces minPoints", () => {
  const rows = [
    { iso: "ARG", y: "2024", ha: "100" },
    { iso: "ARG", y: "2025", ha: "" },
    { iso: "COL", y: "2024", ha: "5" },
    { iso: "COL", y: "2025", ha: "NaN" },
    { iso: "PER", y: "2024", ha: "7" },
    { iso: "PER", y: "2025", ha: "9" },
    { iso: "USA", y: "2025", ha: "9" },
  ];
  const s = seriesFromGfwRows(rows, "ha");
  expect([...s.keys()]).toEqual(["PER"]);
  expect(seriesFromGfwRows(rows, "ha", { minPoints: 1 }).get("ARG")).toEqual([{ year: 2024, value: 100 }]);
});

test("primary forest parser starts at 2002 and omits countries with no primary forest", () => {
  const rows = fx("gfw-tcl-iso-change-primary.csv");
  const prim = seriesFromGfwRows(rows, "ha", { digits: 1, firstYear: PRIMARY_FIRST_YEAR, minPoints: 1 });
  expect(prim.get("BRA")).toEqual([{ year: 2002, value: 1621738.2 }]);
  expect(prim.has("URY")).toBe(false);
  expect(prim.has("BHS")).toBe(false);
});

test("loss as % of 2000 extent uses the real extent and drops missing denominators", () => {
  const extent = extentFromGfwRows(fx("gfw-tcl-iso-summary-extent.csv"));
  expect(extent.has("BHS")).toBe(false);
  expect(Math.round(extent.get("BRA")!)).toBe(519056656);
  const loss = seriesFromGfwRows(fx("gfw-tcl-iso-change.csv"), "ha", { digits: 1 });
  loss.set("PER", [{ year: 2025, value: 1 }, { year: 2024, value: 2 }]);
  const pct = lossPctOfExtent(loss, extent);
  expect(pct.has("PER")).toBe(false);
  expect(pct.get("BRA")!.at(-1)).toEqual({ year: 2025, value: 0.5526 });
  expect(pct.get("JAM")!.at(-1)).toEqual({ year: 2025, value: 2.7549 });
});
