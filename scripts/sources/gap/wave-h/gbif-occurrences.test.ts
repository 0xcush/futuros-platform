import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import {
  GBIF_SPECS,
  SHARE_MIN_RECORDS,
  adapterGbifOccurrences,
  domesticShareSeries,
  gbifApiUrl,
  gbifLastCompleteYear,
  gbifOccurrenceUrl,
  yearSeriesFromFacet,
} from "./gbif-occurrences";
import { PREFIXES, SOURCES } from "./gbif-occurrences.meta";

const fx = (f: string) =>
  JSON.parse(readFileSync(path.join(import.meta.dir, "fixtures", f), "utf8"));

test("adapter exports a named Adapter", () => {
  expect(adapterGbifOccurrences.name).toBe("GBIF occurrences");
  expect(typeof adapterGbifOccurrences.run).toBe("function");
});

test("GBIF registry entry is complete and prefixes cover every spec", () => {
  const m = SOURCES.GBIF;
  expect(m).toBeDefined();
  expect(m.url_root).toBe("https://www.gbif.org");
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en!.length).toBeGreaterThan(80);
  expect(m.methodology_pt!.length).toBeGreaterThan(80);
  const pfx = new Set(PREFIXES.map(([p]) => p));
  for (const spec of Object.values(GBIF_SPECS)) {
    expect(pfx.has(`${spec.citation_prefix}-`), spec.citation_prefix).toBe(true);
    expect(spec.source_key).toBe("GBIF");
  }
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("GBIF");
  }
  // No em-dashes in any user-facing string.
  const strings = [
    JSON.stringify(m),
    ...Object.values(GBIF_SPECS).map((s) => `${s.label_es}${s.label_en}${s.source_name}`),
  ];
  for (const s of strings) expect(s.includes("—")).toBe(false);
});

test("pillars are valid parameter slugs", () => {
  const valid = new Set([
    "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
    "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
    "cohesion-social-inclusion", "gobernanza-democratica",
  ]);
  for (const spec of Object.values(GBIF_SPECS)) {
    for (const p of spec.pillars) expect(valid.has(p), p).toBe(true);
  }
});

test("per-country deep links are more specific than url_root, for every ISO3", () => {
  for (const iso of ISO3_COUNTRIES) {
    for (const spec of Object.values(GBIF_SPECS)) {
      const u = spec.source_url(iso);
      expect(u).not.toBe("https://www.gbif.org");
      expect(u).not.toBe("https://www.gbif.org/");
      expect(u.startsWith("https://www.gbif.org/occurrence/search?country=")).toBe(true);
    }
  }
  expect(gbifOccurrenceUrl("CRI", true, 2024)).toBe(
    "https://www.gbif.org/occurrence/search?country=CR&publishing_country=CR&year=2000,2024",
  );
});

test("API URL builder: one country per call, publishingCountry only when domestic", () => {
  expect(gbifApiUrl("MEX", 2024)).toBe(
    "https://api.gbif.org/v1/occurrence/search?limit=0&country=MX&year=2000,2024&facet=year&facetLimit=100",
  );
  expect(gbifApiUrl("MEX", 2024, true)).toContain("&publishingCountry=MX&");
  expect(gbifApiUrl("USA", 2024)).toBeNull();
});

test("publishing lag: last complete year is current year minus 2", () => {
  expect(gbifLastCompleteYear(new Date("2026-09-30T00:00:00Z"))).toBe(2024);
  expect(gbifLastCompleteYear(new Date("2027-01-01T00:00:00Z"))).toBe(2025);
});

test("facet parser reads the recorded CR fixture, ascending, bounded", () => {
  const s = yearSeriesFromFacet(fx("gbif-cr-total.json"), 2024);
  expect(s.length).toBe(25);
  expect(s[0].year).toBe(2000);
  expect(s[s.length - 1].year).toBe(2024);
  for (let i = 1; i < s.length; i++) expect(s[i].year).toBeGreaterThan(s[i - 1].year);
  for (const p of s) expect(p.value).toBeGreaterThan(0);
});

test("facet parser drops out-of-window years, junk and missing counts (no imputation)", () => {
  const body = {
    facets: [{
      field: "YEAR",
      counts: [
        { name: "2025", count: 400 },  // still loading: dropped
        { name: "1999", count: 5 },    // before window: dropped
        { name: "2021", count: 10 },
        { name: "abc", count: 3 },     // junk year
        { name: "2023", count: -1 },   // invalid count
        { name: "2022" },              // missing count
        { name: "2024", count: 0 },    // a real zero bucket is kept
      ],
    }],
  };
  expect(yearSeriesFromFacet(body, 2024)).toEqual([
    { year: 2021, value: 10 },
    { year: 2024, value: 0 },
  ]);
  expect(yearSeriesFromFacet(null, 2024)).toEqual([]);
  expect(yearSeriesFromFacet({ facets: [] }, 2024)).toEqual([]);
});

test("domestic share uses both recorded fixtures and respects the record floor", () => {
  const t = yearSeriesFromFacet(fx("gbif-cr-total.json"), 2024);
  const d = yearSeriesFromFacet(fx("gbif-cr-domestic.json"), 2024);
  const s = domesticShareSeries(t, d);
  expect(s.length).toBeGreaterThan(0);
  for (const p of s) {
    expect(p.value).toBeGreaterThanOrEqual(0);
    expect(p.value).toBeLessThanOrEqual(100);
  }

  const share = domesticShareSeries(
    [
      { year: 2020, value: 1000 },
      { year: 2021, value: SHARE_MIN_RECORDS - 1 }, // under floor: dropped
      { year: 2022, value: 500 },                   // no domestic bucket: dropped, not zero
      { year: 2023, value: 200 },
    ],
    [
      { year: 2020, value: 250 },
      { year: 2021, value: 50 },
      { year: 2023, value: 300 },                   // domestic > total: inconsistent, dropped
    ],
  );
  expect(share).toEqual([{ year: 2020, value: 25 }]);
});
