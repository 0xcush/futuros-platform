/**
 * openalex-expand · pure parsers, URL builders and registry metadata.
 * Zero network: rows come from a verbatim fixture recorded 2026-09-30.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import {
  OA_MIN_TOTAL,
  OA_SPEC,
  SDG_PICKS,
  adapterOpenAlexExpand,
  countSeries,
  freshEnough,
  laggingTailYears,
  ytdCount,
  oaShareSeries,
  openAlexApiUrl,
  openAlexFacetUrl,
  yearCounts,
  type GroupRow,
} from "./openalex-expand";
import {
  PREFIXES,
  SOURCES,
  openAlexFacetLink,
} from "./openalex-expand.meta";

const fx = JSON.parse(
  readFileSync(join(import.meta.dir, "fixtures/openalex-expand-cri.json"), "utf8"),
) as { oa: GroupRow[]; all: GroupRow[]; sdg3: GroupRow[] };

describe("openalex-expand parsers", () => {
  test("drops current and future years, keeps ascending order", () => {
    const s = countSeries(fx.sdg3, 2026);
    expect(s.map((p) => p.year)).toEqual([2019, 2020, 2021, 2022, 2023, 2024, 2025]);
    expect(s.find((p) => p.year === 2024)?.value).toBe(305);
    expect(yearCounts([{ key: "2027", count: 7 }], 2026).size).toBe(0);
  });

  test("drops null, negative and non-numeric rows (no imputation)", () => {
    const m = yearCounts(
      [
        { key: "2022", count: null },
        { key: "2023", count: -1 },
        { key: "unknown", count: 5 },
        { key: "1999", count: 5 },
        { key: 2024, count: 10 },
      ],
      2026,
    );
    expect([...m]).toEqual([[2024, 10]]);
  });

  test("OA share from the recorded CRI rows", () => {
    const s = oaShareSeries(fx.oa, fx.all, 2026);
    expect(s.at(-1)).toEqual({ year: 2025, value: 85.9 });
    expect(s.find((p) => p.year === 2024)?.value).toBe(84.9);
    expect(s.some((p) => p.year === 2026)).toBe(false);
  });

  test("OA share needs both counts, a minimum total and oa <= total", () => {
    const s = oaShareSeries(
      [
        { key: "2021", count: 4 },
        { key: "2022", count: 50 },
        { key: "2023", count: 120 },
      ],
      [
        { key: "2021", count: OA_MIN_TOTAL - 1 },
        { key: "2022", count: 100 },
        { key: "2023", count: 100 },
        { key: "2024", count: 100 },
      ],
      2026,
    );
    expect(s).toEqual([{ year: 2022, value: 50 }]);
  });

  test("classifier-lag guard drops an under-tagged trailing year only", () => {
    const m = (o: Record<number, number>) =>
      new Map(Object.entries(o).map(([k, v]) => [Number(k), v]));
    // BRA-like: 2025 tagged at ~4% vs ~12% in 2024 while totals grow.
    const sdg = new Map([
      ["BRA", m({ 2022: 34483, 2023: 37123, 2024: 31421, 2025: 10941 })],
      ["CRI", m({ 2022: 436, 2023: 373, 2024: 305, 2025: 145 })],
    ]);
    const all = new Map([
      ["BRA", m({ 2022: 250000, 2023: 255000, 2024: 254000, 2025: 270000 })],
      ["CRI", m({ 2022: 3725, 2023: 3810, 2024: 3898, 2025: 4669 })],
    ]);
    expect([...laggingTailYears(sdg, all)]).toEqual([2025]);
    // A normal year-to-year decline is not treated as lag.
    sdg.get("BRA")!.set(2025, 29000);
    sdg.get("CRI")!.set(2025, 290);
    expect(laggingTailYears(sdg, all).size).toBe(0);
  });

  test("partial current year exceeding the newest full year drops it", () => {
    const m = (o: Record<number, number>) =>
      new Map(Object.entries(o).map(([k, v]) => [Number(k), v]));
    // SDG13 BRA/COL live shape: tag rate falls only ~35%, but 2026 YTD > 2025.
    const sdg = new Map([
      ["BRA", m({ 2023: 2681, 2024: 3783, 2025: 3400 })],
      ["COL", m({ 2023: 462, 2024: 601, 2025: 560 })],
    ]);
    const all = new Map([
      ["BRA", m({ 2023: 255000, 2024: 254000, 2025: 270000 })],
      ["COL", m({ 2023: 33000, 2024: 33900, 2025: 36000 })],
    ]);
    expect(laggingTailYears(sdg, all).size).toBe(0);
    const ytd = new Map([["BRA", 3335], ["COL", 578]]);
    expect([...laggingTailYears(sdg, all, 0.8, ytd)]).toEqual([]);
    const ytdHigh = new Map([["BRA", 3500], ["COL", 578]]);
    expect([...laggingTailYears(sdg, all, 0.8, ytdHigh)]).toEqual([2025]);
  });

  test("vintage floor drops series ending more than 2 years back", () => {
    expect(freshEnough([{ year: 2023, value: 1 }, { year: 2024, value: 2 }], 2026)).toBe(true);
    expect(freshEnough([{ year: 2022, value: 1 }, { year: 2023, value: 2 }], 2026)).toBe(false);
    expect(freshEnough([], 2026)).toBe(false);
  });

  test("ytdCount reads only the current year", () => {
    expect(ytdCount(fx.sdg3, 2026)).toBe(270);
    expect(ytdCount(fx.sdg3, 2030)).toBeNull();
  });
});

describe("openalex-expand URLs + registry", () => {
  test("adapter name + specs use valid pillar slugs and unique prefixes", () => {
    expect(adapterOpenAlexExpand.name).toContain("openalex-expand");
    const valid = new Set([
      "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
      "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
      "cohesion-social-inclusion", "gobernanza-democratica",
    ]);
    const specs = [OA_SPEC, ...SDG_PICKS.map((p) => p.spec)];
    for (const s of specs) {
      for (const p of s.pillars) expect(valid.has(p)).toBe(true);
      expect(s.source_key).toBe("OPENALEX_FACETS");
      // Must never be a bare "openalex" prefix (would prune openalex-ai-works etc.).
      expect(s.citation_prefix).not.toBe("openalex");
      expect(PREFIXES.some(([p]) => p === `${s.citation_prefix}-`)).toBe(true);
      expect(`${s.label_es}${s.label_en}${s.source_name}`).not.toContain("—");
    }
    expect(new Set(specs.map((s) => s.id)).size).toBe(specs.length);
  });

  test("prefixes do not shadow the existing OpenAlex namespaces", () => {
    for (const [p] of PREFIXES) {
      expect("openalex-ai-works-bra-2025".startsWith(p)).toBe(false);
      expect("openalex-total-works-bra-2025".startsWith(p)).toBe(false);
      expect(p.endsWith("-")).toBe(true);
      expect(p).toBe(p.toLowerCase());
    }
  });

  test("registry metadata is complete and license is open", () => {
    const m = SOURCES.OPENALEX_FACETS;
    expect(m).toBeDefined();
    expect(m.url_root.length).toBeGreaterThan(10);
    expect(m.methodology.length).toBeGreaterThan(80);
    expect(m.methodology_en!.length).toBeGreaterThan(80);
    expect(m.methodology_pt!.length).toBeGreaterThan(80);
    expect(m.license).toBe("open");
  });

  test("per-country deep links are strictly more specific than url_root", () => {
    const root = SOURCES.OPENALEX_FACETS.url_root;
    for (const iso3 of ISO3_COUNTRIES) {
      expect(openAlexFacetUrl(iso3, "oa")).not.toBe(root);
      expect(openAlexFacetUrl(iso3, 13)).toContain("sustainable_development_goals.id:sdgs/13");
      expect(openAlexApiUrl(iso3, 3)).toContain("group_by=publication_year");
      const link = openAlexFacetLink(`openalex-sdg3-${iso3.toLowerCase()}-2024`);
      expect(link).not.toBe(root);
      expect(link).toContain("country_code:");
    }
    expect(openAlexFacetLink("openalex-oa-share-bra-2025")).toBe(
      "https://openalex.org/works?filter=authorships.institutions.country_code:br,open_access.is_oa:true",
    );
    const latam = openAlexFacetLink("openalex-sdg16-latam-2024");
    expect(latam.split("|").length).toBe(25);
    expect(latam).not.toContain("us|");
  });
});
