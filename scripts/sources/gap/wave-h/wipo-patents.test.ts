import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import {
  adapterWipoPatents,
  LATEST_YEAR_FLOOR,
  parseWipoCsv,
  PICKS,
  seriesFromWipoRows,
  wipoCountryUrl,
  wipoCsvUrl,
} from "./wipo-patents";
import { PREFIXES, SOURCES } from "./wipo-patents.meta";
import { GAP_SOURCE_REGISTRY, GAP_PREFIX_RULES } from "../../../../src/lib/gap-sources";

const fx = (f: string) => readFileSync(path.join(import.meta.dir, "fixtures", f), "utf8");
const PAT = fx("wipo-patents-by-origin.csv");
const PAT_PC = fx("wipo-patents-resident-per-million.csv");
const TM = fx("wipo-trademarks-by-origin.csv");

test("adapter exposes a stable name and six picks", () => {
  expect(adapterWipoPatents.name).toBe("WIPO IP statistics (patents + trademarks by origin)");
  expect(PICKS.length).toBe(6);
  const ids = PICKS.map((p) => p.spec.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test("WIPO_IPSTATS metadata is complete and does not collide with existing keys", () => {
  const m = SOURCES.WIPO_IPSTATS;
  expect(m).toBeDefined();
  expect(m.url_root.length).toBeGreaterThan(20);
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en.length).toBeGreaterThan(80);
  expect(m.methodology_pt.length).toBeGreaterThan(80);
  expect(m.license).toBe("cc-by");
  // Unless this module is already registered, the key must be new.
  const registered = GAP_PREFIX_RULES.some(([p]) => p === "wipo-pat-tot-");
  if (!registered) expect(GAP_SOURCE_REGISTRY.WIPO_IPSTATS).toBeUndefined();
});

test("every citation prefix has a rule and prefixes do not shadow each other", () => {
  const rules = new Set(PREFIXES.map(([p]) => p));
  const cps = PICKS.map((p) => p.spec.citation_prefix);
  for (const cp of cps) {
    expect(rules.has(`${cp}-`), cp).toBe(true);
    expect(cp).toMatch(/^wipo-(pat|tm)-/);
    // ingest prunes ids starting with `${prefix}-`: no prefix may be a
    // leading segment of another.
    for (const other of cps) if (other !== cp) expect(other.startsWith(`${cp}-`)).toBe(false);
  }
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("WIPO_IPSTATS");
    expect(p.startsWith("wb-")).toBe(false);
  }
});

test("per-country deep links are more specific than url_root", () => {
  const root = SOURCES.WIPO_IPSTATS.url_root;
  for (const iso of ISO3_COUNTRIES) {
    for (const pick of PICKS) {
      const u = wipoCountryUrl(pick.query.tab, pick.query.indicator, iso, pick.typeCode);
      expect(u).not.toBe(root);
      expect(u).not.toBe(root.replace(/\/$/, ""));
      expect(u.startsWith("https://www3.wipo.int/ipstats/ips-search/search-result?")).toBe(true);
    }
  }
  expect(wipoCountryUrl("patent", 10, "ARG", "910")).toContain("ipsOriSelValues=AR");
  expect(wipoCountryUrl("patent", 10, "ARG", "910")).toContain("ipsTechSelValues=910");
});

test("API URL carries all 25 origins and the type codes", () => {
  const u = wipoCsvUrl(PICKS[0].query);
  expect(u).toContain("selectedTab=patent&indicator=10&reportType=13");
  expect((u.match(/ipsOriSelValues=/g) ?? []).length).toBe(25);
  expect(u).toContain("ipsTechSelValues=911");
});

test("parser reads real fixture values (patents by origin, typed)", () => {
  const rows = parseWipoCsv(PAT);
  const tot = seriesFromWipoRows(rows, "Total");
  const res = seriesFromWipoRows(rows, "Resident");
  const abr = seriesFromWipoRows(rows, "Abroad");
  expect(tot.get("ARG")!.at(-1)).toEqual({ year: 2024, value: 719 });
  expect(res.get("ARG")!.at(-1)).toEqual({ year: 2024, value: 445 });
  expect(abr.get("ARG")!.at(-1)).toEqual({ year: 2024, value: 274 });
  expect(tot.get("BRA")!.at(-1)).toEqual({ year: 2024, value: 7998 });
  expect(tot.get("MEX")!.at(-1)).toEqual({ year: 2024, value: 1913 });
  // Belize resident row is almost all blank: one point, below minPoints.
  expect(res.has("BLZ")).toBe(false);
  // Bolivia's newest value predates the 2024 floor: dropped, never carried forward.
  expect(tot.has("BOL")).toBe(false);
  for (const s of tot.values()) {
    expect(s.at(-1)!.year).toBeGreaterThanOrEqual(LATEST_YEAR_FLOOR);
    for (let i = 1; i < s.length; i++) expect(s[i].year).toBeGreaterThan(s[i - 1].year);
    for (const p of s) expect(Number.isFinite(p.value)).toBe(true);
  }
  expect(tot.size).toBeGreaterThanOrEqual(8);
});

test("parser handles Type-less per-capita CSVs and blank cells", () => {
  const rows = parseWipoCsv(PAT_PC);
  expect(rows.every((r) => r.type === null)).toBe(true);
  const pc = seriesFromWipoRows(rows, null);
  expect(pc.get("ARG")!.at(-1)).toEqual({ year: 2024, value: 9.7 });
  expect(pc.get("BRA")!.at(-1)).toEqual({ year: 2024, value: 27.1 });
  // Venezuela has gaps 2018-2021: those years are absent, not zero.
  const ven = pc.get("VEN")!;
  expect(ven.some((p) => p.year === 2019)).toBe(false);
  // Haiti's last value is 2014 → below the floor.
  expect(pc.has("HTI")).toBe(false);
  expect(pc.size).toBeGreaterThanOrEqual(8);
});

test("trademark CSV parses application counts", () => {
  const tm = seriesFromWipoRows(parseWipoCsv(TM), "Total");
  expect(tm.get("BRA")!.at(-1)).toEqual({ year: 2024, value: 433689 });
  expect(tm.get("MEX")!.at(-1)).toEqual({ year: 2024, value: 167860 });
  expect(tm.get("ARG")!.at(-1)).toEqual({ year: 2024, value: 88263 });
  expect(tm.size).toBeGreaterThanOrEqual(8);
});

test("parser drops non-LAC origins, aggregates and malformed bodies", () => {
  const body = [
    "Intellectual property right :Patent",
    "",
    "Source: WIPO statistics database. Last updated: May 2026",
    "",
    "Origin,Origin (Code),Office,Type,2023,2024",
    '"United States of America","US","Total","Total","1","2",',
    '"World","WD","Total","Total","3","4",',
    '"Chile","CL","Total","Total","","856",',
    '"Peru","PE","Total","Total","n/a","270",',
    '"Uruguay","UY","Total","Total","1,200","119",',
  ].join("\r\n");
  const rows = parseWipoCsv(body);
  expect(rows.map((r) => r.iso3).sort()).toEqual(["CHL", "PER", "URY"]);
  const s = seriesFromWipoRows(rows, "Total", { minPoints: 1 });
  expect(s.get("CHL")).toEqual([{ year: 2024, value: 856 }]);
  expect(s.get("PER")).toEqual([{ year: 2024, value: 270 }]);
  expect(s.get("URY")).toEqual([
    { year: 2023, value: 1200 },
    { year: 2024, value: 119 },
  ]);
  // default minPoints = 2: single-point series are not emitted
  expect(seriesFromWipoRows(rows, "Total").has("CHL")).toBe(false);
  expect(parseWipoCsv("<html>error</html>")).toEqual([]);
});
