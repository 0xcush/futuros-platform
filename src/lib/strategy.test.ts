// Pure-function tests for the Ruta País strategy synthesis core.
// Run with `bun test src/lib/strategy.test.ts`.
//
// Loads the REAL baked data from public/data via Bun's file APIs, hydrates the
// full pilot records (so economics/risks/bankability paths are exercised), and
// asserts the spec invariants for several diverse countries.

import { test, expect } from "bun:test";
import { join } from "node:path";
import {
  buildCountryStrategy,
  instrumentEligibleFor,
  type StrategyPilot,
  type StrategyInstrument,
} from "./strategy";
import { latestScore } from "./parameter-scores";
import { PARAMETERS } from "../data/parameters";

const ROOT = join(import.meta.dir, "..", "..");
const PILOT_DIR = join(ROOT, "public", "data", "pilots");
const INSTR_INDEX = join(ROOT, "public", "data", "financing-instruments", "_index.json");

interface PilotIndexEntry {
  slug: string;
  country_primary_iso3?: string;
  country_alternates_iso3?: string[];
}

// --- Load real data ---------------------------------------------------------

const pilotIndex: PilotIndexEntry[] = await Bun.file(
  join(PILOT_DIR, "_index.json"),
).json();

const instruments: StrategyInstrument[] = await Bun.file(INSTR_INDEX).json();

/**
 * Hydrate the full per-pilot record for every pilot that belongs to a country
 * (primary or alternate). Full records carry economics/risks/bankability that
 * the lightweight index lacks. Falls back to the index entry if a full record
 * is somehow missing.
 */
async function loadPilotsForCountry(iso3: string): Promise<StrategyPilot[]> {
  const belong = pilotIndex.filter(
    (p) =>
      p.country_primary_iso3 === iso3 ||
      (p.country_alternates_iso3 ?? []).includes(iso3),
  );
  const out: StrategyPilot[] = [];
  for (const entry of belong) {
    const f = Bun.file(join(PILOT_DIR, `${entry.slug}.json`));
    if (await f.exists()) out.push((await f.json()) as StrategyPilot);
    else out.push(entry as StrategyPilot);
  }
  return out;
}

// Four diverse countries: andina (BOL), brasil (BRA), caribe small (JAM),
// cono-sur small (URY).
const COUNTRIES_UNDER_TEST = ["BOL", "BRA", "JAM", "URY"] as const;

// --- Tests ------------------------------------------------------------------

test("returns exactly 3 horizons (H1/H2/H3) for every country", async () => {
  for (const iso of COUNTRIES_UNDER_TEST) {
    const pilots = await loadPilotsForCountry(iso);
    const s = buildCountryStrategy(iso, pilots, instruments);
    expect(s.horizons.length).toBe(3);
    expect(s.horizons.map((h) => h.id)).toEqual(["H1", "H2", "H3"]);
    expect(s.horizons.map((h) => h.label)).toEqual([
      "2026–2027",
      "2028–2030",
      "2031–2035",
    ]);
  }
});

test("matched pilots actually belong to the country", async () => {
  for (const iso of COUNTRIES_UNDER_TEST) {
    const pilots = await loadPilotsForCountry(iso);
    const s = buildCountryStrategy(iso, pilots, instruments);
    expect(s.matchedPilots.length).toBeGreaterThan(0);
    for (const m of s.matchedPilots) {
      const full = pilots.find((p) => p.slug === m.slug)!;
      const belongs =
        full.country_primary_iso3 === iso ||
        (full.country_alternates_iso3 ?? []).includes(iso);
      expect(belongs).toBe(true);
    }
  }
});

test("priorityGaps are the lowest-scoring parameters (3–4 of them)", async () => {
  for (const iso of COUNTRIES_UNDER_TEST) {
    const pilots = await loadPilotsForCountry(iso);
    const s = buildCountryStrategy(iso, pilots, instruments);

    // 3–4 gaps.
    expect(s.priorityGaps.length).toBeGreaterThanOrEqual(3);
    expect(s.priorityGaps.length).toBeLessThanOrEqual(4);

    // The selected gaps are exactly the N lowest-scoring parameters.
    const ranked = PARAMETERS.map((p) => ({
      slug: p.slug,
      score: latestScore(iso, p.slug),
    })).sort((a, b) => a.score - b.score || (a.slug < b.slug ? -1 : 1));
    const expectedSlugs = ranked.slice(0, s.priorityGaps.length).map((r) => r.slug);
    expect(s.priorityGaps.map((g) => g.slug)).toEqual(expectedSlugs);

    // Each gap's score must be ≤ every non-gap parameter's score.
    const gapSlugs = new Set(s.priorityGaps.map((g) => g.slug));
    const maxGapScore = Math.max(...s.priorityGaps.map((g) => g.score));
    for (const p of PARAMETERS) {
      if (!gapSlugs.has(p.slug)) {
        expect(latestScore(iso, p.slug)).toBeGreaterThanOrEqual(maxGapScore);
      }
    }

    // Gap fields trace correctly: score is the country's own latest score, and
    // gapVsLatam = score − latamMean (sign convention).
    for (const g of s.priorityGaps) {
      expect(g.score).toBe(latestScore(iso, g.slug));
      expect(Math.round((g.score - g.latamMean) * 10) / 10).toBe(g.gapVsLatam);
    }
  }
});

test("capitalRequired equals the summed capex/opex of matched pilots", async () => {
  for (const iso of COUNTRIES_UNDER_TEST) {
    const pilots = await loadPilotsForCountry(iso);
    const s = buildCountryStrategy(iso, pilots, instruments);

    const expectedCapex = s.matchedPilots.reduce((a, m) => a + m.capexUsd, 0);
    const expectedOpex = s.matchedPilots.reduce((a, m) => a + m.opexUsdYr, 0);
    const expectedBenefit = s.matchedPilots.reduce((a, m) => a + m.benefitUsdYr, 0);

    expect(s.capitalRequired.totalCapexUsd).toBe(expectedCapex);
    expect(s.capitalRequired.totalOpexUsdYr).toBe(expectedOpex);
    expect(s.capitalRequired.totalBenefitUsdYr).toBe(expectedBenefit);
    expect(s.capitalRequired.pilotCount).toBe(s.matchedPilots.length);
    expect(s.capitalRequired.sourcePilotSlugs.sort()).toEqual(
      s.matchedPilots.map((m) => m.slug).sort(),
    );

    // financingNeed mirrors capitalRequired (same cited totals).
    expect(s.financingNeed.totalCapexUsd).toBe(s.capitalRequired.totalCapexUsd);
  }
});

test("each capex figure is read from the pilot's own economics (cited, not invented)", async () => {
  const pilots = await loadPilotsForCountry("BOL");
  const s = buildCountryStrategy("BOL", pilots, instruments);
  for (const m of s.matchedPilots) {
    const full = pilots.find((p) => p.slug === m.slug)! as StrategyPilot & {
      economics?: { capex_base_usd?: number };
    };
    const sourceCapex = full.economics?.capex_base_usd ?? full.capex_base_usd ?? 0;
    expect(m.capexUsd).toBe(sourceCapex);
    expect(m.sourceId).toBe(m.slug); // every figure attributable to a slug
  }
});

test("horizons never invent a pilot not in the matched set", async () => {
  for (const iso of COUNTRIES_UNDER_TEST) {
    const pilots = await loadPilotsForCountry(iso);
    const s = buildCountryStrategy(iso, pilots, instruments);

    const matchedSlugs = new Set(s.matchedPilots.map((m) => m.slug));
    const inputSlugs = new Set(pilots.map((p) => p.slug));

    const seen = new Set<string>();
    for (const h of s.horizons) {
      for (const p of h.pilots) {
        // In the matched set …
        expect(matchedSlugs.has(p.slug)).toBe(true);
        // … and therefore in the input set.
        expect(inputSlugs.has(p.slug)).toBe(true);
        // … and assigned to exactly one horizon (no duplication across buckets).
        expect(seen.has(p.slug)).toBe(false);
        seen.add(p.slug);
      }
    }
    // Every matched pilot is bucketed into exactly one horizon (partition).
    expect(seen.size).toBe(s.matchedPilots.length);

    // Horizon aggregates equal the sum of their own pilots' figures.
    for (const h of s.horizons) {
      const cap = h.pilots.reduce((a, p) => a + p.capexUsd, 0);
      const op = h.pilots.reduce((a, p) => a + p.opexUsdYr, 0);
      expect(h.capexUsd).toBe(cap);
      expect(h.opexUsdYr).toBe(op);
      expect(h.sourcePilotSlugs).toEqual(h.pilots.map((p) => p.slug));
    }
  }
});

test("pilots within each horizon are ranked by relevance (desc)", async () => {
  const pilots = await loadPilotsForCountry("BRA");
  const s = buildCountryStrategy("BRA", pilots, instruments);
  for (const h of s.horizons) {
    for (let i = 1; i < h.pilots.length; i++) {
      expect(h.pilots[i - 1].relevance).toBeGreaterThanOrEqual(h.pilots[i].relevance);
    }
  }
});

test("financing stack: instruments are eligible AND intersect a priority-gap sector", async () => {
  for (const iso of COUNTRIES_UNDER_TEST) {
    const pilots = await loadPilotsForCountry(iso);
    const s = buildCountryStrategy(iso, pilots, instruments);
    const gapSlugs = new Set(s.priorityGaps.map((g) => g.slug));

    for (const f of s.financingStack) {
      const inst = instruments.find((i) => i.slug === f.slug)!;
      expect(instrumentEligibleFor(inst, iso)).toBe(true);
      // Every matchedGapSlug is a real priority gap AND a sector of the instrument.
      expect(f.matchedGapSlugs.length).toBeGreaterThan(0);
      for (const sl of f.matchedGapSlugs) {
        expect(gapSlugs.has(sl)).toBe(true);
        expect((inst.sectors ?? []).includes(sl)).toBe(true);
      }
    }
  }
});

test("risk register dedupes by (type,label) and ranks by severity desc; mitigations traced to pilots", async () => {
  const pilots = await loadPilotsForCountry("BOL");
  const s = buildCountryStrategy("BOL", pilots, instruments);

  expect(s.riskRegister.length).toBeGreaterThan(0);
  // Severity is non-increasing.
  for (let i = 1; i < s.riskRegister.length; i++) {
    expect(s.riskRegister[i - 1].severity).toBeGreaterThanOrEqual(
      s.riskRegister[i].severity,
    );
  }
  // (type,label) keys are unique after dedup.
  const keys = s.riskRegister.map((r) => `${r.type}|${r.label.toLowerCase()}`);
  expect(new Set(keys).size).toBe(keys.length);
  // Every risk traces to at least one matched pilot.
  const matchedSlugs = new Set(s.matchedPilots.map((m) => m.slug));
  for (const r of s.riskRegister) {
    expect(r.sourcePilotSlugs.length).toBeGreaterThan(0);
    for (const slug of r.sourcePilotSlugs) expect(matchedSlugs.has(slug)).toBe(true);
  }
});

test("position: regional percentile and rank are coherent", async () => {
  for (const iso of COUNTRIES_UNDER_TEST) {
    const pilots = await loadPilotsForCountry(iso);
    const s = buildCountryStrategy(iso, pilots, instruments);
    const pos = s.position;
    expect(pos.iso3).toBe(iso);
    expect(pos.regionRank).toBeGreaterThanOrEqual(1);
    expect(pos.regionRank).toBeLessThanOrEqual(pos.regionCount);
    expect(pos.regionPercentile).toBeGreaterThanOrEqual(0);
    expect(pos.regionPercentile).toBeLessThanOrEqual(100);
    expect(pos.breakdown.length).toBe(PARAMETERS.length);
  }
});

test("determinism: identical inputs produce identical output", async () => {
  const pilots = await loadPilotsForCountry("JAM");
  const a = buildCountryStrategy("JAM", pilots, instruments);
  const b = buildCountryStrategy("JAM", pilots, instruments);
  expect(JSON.stringify(a)).toBe(JSON.stringify(b));
});

test("loose eligibility: regional/global instruments are eligible; unknown strings are not", () => {
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "all-LAC" }, "BOL")).toBe(true);
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "LATAM" }, "URY")).toBe(true);
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "Global" }, "JAM")).toBe(true);
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "Brasil" }, "BRA")).toBe(true);
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "Brasil" }, "BOL")).toBe(false);
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "" }, "BOL")).toBe(false);
  // Sub-regional grouping by ISO token.
  expect(
    instrumentEligibleFor({ slug: "x", countries_eligible: "Cuenca del Plata (AR/BO/BR/PY/UY)" }, "PRY"),
  ).toBe(true);
  // Membership-scoped catalog strings (verbatim): WBG client = every corpus
  // country except Cuba (never an IBRD/IFC/MIGA member); "Mesoamérica +
  // Belize" = the Salud Mesoamérica footprint, not Proyecto Mesoamérica's
  // wider roster. Mirrors server/chat/instrument-eligibility.test.ts.
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "Países cliente MIGA" }, "MEX")).toBe(true);
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "Países cliente IFC" }, "PER")).toBe(true);
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "Países cliente BM" }, "COL")).toBe(true);
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "Países cliente BM" }, "CUB")).toBe(false);
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "Banco Mundial" }, "URY")).toBe(true);
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "Amigable sin scope" }, "MEX")).toBe(false);
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "Mesoamérica + Belize" }, "GTM")).toBe(true);
  expect(instrumentEligibleFor({ slug: "x", countries_eligible: "Mesoamérica + Belize" }, "COL")).toBe(false);
});
