// Pure-function tests for the Ruta Regional roll-up synthesis core.
// Run with `bun test src/lib/strategy-regional.test.ts`.
//
// Loads the REAL baked FLAT pilots index + financing-instruments index from
// public/data via Bun's file APIs (NO per-pilot hydration — the regional
// roll-up reads only the flat index), and asserts the spec invariants: totals
// equal sums over the index, byCountry covers all 25 countries, the
// cross-country archetypes truly span ≥2 countries, the horizon buckets
// partition every pilot, and the output is deterministic.

import { test, expect } from "bun:test";
import { join } from "node:path";
import {
  buildRegionalStrategy,
  type RegionalPilot,
  type StrategyInstrument,
} from "./strategy-regional";
import { compositeScore } from "./composite-score";
import { latestScore } from "./parameter-scores";
import { PARAMETERS } from "../data/parameters";
import { COUNTRIES } from "../data/geographies";

const ROOT = join(import.meta.dir, "..", "..");
const PILOT_INDEX = join(ROOT, "public", "data", "pilots", "_index.json");
const INSTR_INDEX = join(ROOT, "public", "data", "financing-instruments", "_index.json");

// --- Load real data ---------------------------------------------------------

const pilots: RegionalPilot[] = await Bun.file(PILOT_INDEX).json();
const instruments: StrategyInstrument[] = await Bun.file(INSTR_INDEX).json();

const ALL_ISO = COUNTRIES.map((c) => c.iso3);

function capexOf(p: RegionalPilot): number {
  const v = p.capex_base_usd;
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

// --- Tests ------------------------------------------------------------------

// The index used to hold 337 records, of which 300 were per-country clones of
// nine templates and 10 were ×2.5 multiples of a hand-authored twin. Collapsing those families left one record per concept. A later
// expansion then raised the catalog 137 → 274 with distinct country-mapped
// records (not clones). Ceiling ~350 guards against a clone-generator regress
// without blocking the intentional expansion.
test("loads the flat index (one record per concept, no clone families)", () => {
  expect(pilots.length).toBeGreaterThanOrEqual(200);
  expect(pilots.length).toBeLessThanOrEqual(350);
  expect(instruments.length).toBeGreaterThan(0);

  // Every record is its own concept: no two share a description.
  const pitches = pilots.map((p) => String((p as { pitch_es?: string }).pitch_es ?? "").trim());
  expect(new Set(pitches.filter(Boolean)).size).toBe(pitches.filter(Boolean).length);
});

test("every pilot declares the countries it covers", () => {
  for (const p of pilots) {
    const scope = (p as { scope?: { countries_iso3?: string[] } }).scope;
    expect(Array.isArray(scope?.countries_iso3)).toBe(true);
    expect(scope!.countries_iso3!.length).toBeGreaterThan(0);
    // The primary country is always inside its own scope, so the map highlight
    // and the "país" filter can never disagree.
    expect(scope!.countries_iso3!).toContain(p.country_primary_iso3!);
    for (const iso of scope!.countries_iso3!) expect(ALL_ISO).toContain(iso);
  }
});

test("totalCapitalUsd equals the sum of every pilot's capex_base_usd", () => {
  const s = buildRegionalStrategy(pilots, instruments);
  const expected = pilots.reduce((a, p) => a + capexOf(p), 0);
  expect(s.totalCapitalUsd).toBe(expected);
  expect(s.pilotCount).toBe(pilots.length);
});

test("headline counts trace to distinct index values", () => {
  const s = buildRegionalStrategy(pilots, instruments);
  const distinctPrimary = new Set(
    pilots.map((p) => p.country_primary_iso3).filter(Boolean),
  );
  const distinctArch = new Set(pilots.map((p) => p.archetype).filter(Boolean));
  expect(s.countryCount).toBe(distinctPrimary.size);
  expect(s.archetypeCount).toBe(distinctArch.size);
});

test("byCountry covers all 25 roster countries, ranked by composite desc", () => {
  const s = buildRegionalStrategy(pilots, instruments);
  expect(s.byCountry.length).toBe(COUNTRIES.length);
  expect(COUNTRIES.length).toBe(25);

  // Every roster ISO3 appears exactly once.
  const isos = s.byCountry.map((c) => c.iso3).sort();
  expect(isos).toEqual([...ALL_ISO].sort());

  // Ranked by composite desc, then iso asc.
  for (let i = 1; i < s.byCountry.length; i++) {
    const prev = s.byCountry[i - 1];
    const cur = s.byCountry[i];
    expect(
      prev.composite > cur.composite ||
        (prev.composite === cur.composite && prev.iso3 <= cur.iso3),
    ).toBe(true);
  }

  // composite is the same figure /atlas renders (compositeScore).
  for (const c of s.byCountry) {
    expect(c.composite).toBe(compositeScore(c.iso3));
  }
});

test("byCountry pilot counts + capex equal per-PRIMARY sums (no alternate double-count)", () => {
  const s = buildRegionalStrategy(pilots, instruments);
  // Sum of per-country primary pilot counts == total pilots (each pilot has
  // exactly one primary, all of which are in-roster).
  const summedPilots = s.byCountry.reduce((a, c) => a + c.pilotCount, 0);
  expect(summedPilots).toBe(pilots.length);

  // Sum of per-country primary capex == total capital (primary partitions all).
  const summedCapex = s.byCountry.reduce((a, c) => a + c.capexUsd, 0);
  expect(summedCapex).toBe(s.totalCapitalUsd);

  // Spot-check one country against a hand-rolled tally.
  const iso = "BOL";
  const expCount = pilots.filter((p) => p.country_primary_iso3 === iso).length;
  const expCapex = pilots
    .filter((p) => p.country_primary_iso3 === iso)
    .reduce((a, p) => a + capexOf(p), 0);
  const row = s.byCountry.find((c) => c.iso3 === iso)!;
  expect(row.pilotCount).toBe(expCount);
  expect(row.capexUsd).toBe(expCapex);
});

test("byParameter: all 10 parameters, weakest mean score first, coverage traced", () => {
  const s = buildRegionalStrategy(pilots, instruments);
  expect(s.byParameter.length).toBe(PARAMETERS.length);
  expect(PARAMETERS.length).toBe(10);

  // Weakest mean score first (ascending).
  for (let i = 1; i < s.byParameter.length; i++) {
    expect(s.byParameter[i - 1].meanScore).toBeLessThanOrEqual(
      s.byParameter[i].meanScore,
    );
  }

  // meanScore equals the rounded mean of latestScore across the 25 countries.
  for (const row of s.byParameter) {
    const raw = ALL_ISO.reduce((a, iso) => a + latestScore(iso, row.slug), 0) / ALL_ISO.length;
    expect(row.meanScore).toBe(Math.round(raw * 10) / 10);

    // pilotCount = pilots whose primary OR tags include the slug.
    const expCount = pilots.filter((p) =>
      [p.parameter_primary, ...(p.parameter_tags ?? [])].includes(row.slug),
    ).length;
    expect(row.pilotCount).toBe(expCount);
  }

  // Σ of per-parameter capex ≥ totalCapital (pilots address multiple params, so
  // capex is intentionally counted under each addressed parameter).
  const summed = s.byParameter.reduce((a, p) => a + p.capexUsd, 0);
  expect(summed).toBeGreaterThanOrEqual(s.totalCapitalUsd);
});

test("crossCountryArchetypes truly span ≥2 distinct primary countries", () => {
  const s = buildRegionalStrategy(pilots, instruments);
  expect(s.crossCountryArchetypes.length).toBeGreaterThan(0);

  for (const a of s.crossCountryArchetypes) {
    expect(a.countryCount).toBeGreaterThanOrEqual(2);
    expect(a.countries.length).toBe(a.countryCount);
    // countries are distinct + sorted.
    expect(new Set(a.countries).size).toBe(a.countries.length);
    expect([...a.countries].sort()).toEqual(a.countries);

    // Re-derive the country span + capex from the index for this archetype.
    const members = pilots.filter((p) => p.archetype === a.archetype);
    const expCountries = new Set(
      members.map((p) => p.country_primary_iso3).filter(Boolean),
    );
    expect(a.countryCount).toBe(expCountries.size);
    expect(a.pilotCount).toBe(members.length);
    expect(a.capexUsd).toBe(members.reduce((acc, p) => acc + capexOf(p), 0));
  }

  // Ranked: countryCount desc (then pilotCount desc).
  for (let i = 1; i < s.crossCountryArchetypes.length; i++) {
    const prev = s.crossCountryArchetypes[i - 1];
    const cur = s.crossCountryArchetypes[i];
    expect(
      prev.countryCount > cur.countryCount ||
        (prev.countryCount === cur.countryCount && prev.pilotCount >= cur.pilotCount),
    ).toBe(true);
  }
});

test("horizonDistribution partitions ALL pilots into exactly 3 buckets", () => {
  const s = buildRegionalStrategy(pilots, instruments);
  expect(s.horizonDistribution.length).toBe(3);
  expect(s.horizonDistribution.map((h) => h.id)).toEqual(["H1", "H2", "H3"]);
  expect(s.horizonDistribution.map((h) => h.label)).toEqual([
    "2026–2027",
    "2028–2030",
    "2031–2035",
  ]);

  // Counts partition every pilot; capex partitions all capital.
  const totalCount = s.horizonDistribution.reduce((a, h) => a + h.pilotCount, 0);
  const totalCapex = s.horizonDistribution.reduce((a, h) => a + h.capexUsd, 0);
  expect(totalCount).toBe(pilots.length);
  expect(totalCapex).toBe(s.totalCapitalUsd);
});

test("topInstruments: each covers ≥1 regional gap-sector AND ≥1 eligible country", () => {
  const s = buildRegionalStrategy(pilots, instruments);
  const gapSlugs = new Set(s.byParameter.slice(0, 4).map((p) => p.slug));

  expect(s.topInstruments.length).toBeGreaterThan(0);
  expect(s.topInstruments.length).toBeLessThanOrEqual(8);

  for (const inst of s.topInstruments) {
    expect(inst.matchedGapSlugs.length).toBeGreaterThan(0);
    expect(inst.eligibleCountryCount).toBeGreaterThanOrEqual(1);
    expect(inst.eligibleCountryCount).toBeLessThanOrEqual(25);
    // Every matched gap slug is one of the regional gap parameters AND a sector
    // of the source instrument.
    const src = instruments.find((i) => i.slug === inst.slug)!;
    for (const slug of inst.matchedGapSlugs) {
      expect(gapSlugs.has(slug)).toBe(true);
      expect((src.sectors ?? []).includes(slug)).toBe(true);
    }
  }

  // Ranked by gap-sector coverage desc.
  for (let i = 1; i < s.topInstruments.length; i++) {
    expect(s.topInstruments[i - 1].matchedGapSlugs.length).toBeGreaterThanOrEqual(
      s.topInstruments[i].matchedGapSlugs.length,
    );
  }
});

test("determinism: identical inputs produce identical output", () => {
  const a = buildRegionalStrategy(pilots, instruments, "es");
  const b = buildRegionalStrategy(pilots, instruments, "es");
  expect(JSON.stringify(a)).toBe(JSON.stringify(b));
});

test("lang is carried through, not baked into figures", () => {
  const es = buildRegionalStrategy(pilots, instruments, "es");
  const en = buildRegionalStrategy(pilots, instruments, "en");
  expect(es.lang).toBe("es");
  expect(en.lang).toBe("en");
  // Numbers are language-independent (only the lang tag differs).
  expect(es.totalCapitalUsd).toBe(en.totalCapitalUsd);
  expect(JSON.stringify(es.byCountry)).toBe(JSON.stringify(en.byCountry));
});
