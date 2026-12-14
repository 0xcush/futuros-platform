// The two-year platform freshness rule, at dataset-family grain.
//
// These tests pin the three things that make the gate trustworthy rather than
// decorative: (1) a year is dated to the END of that year and a projection is
// not an observation at all; (2) record grain sees a partially-refreshed feed
// that family grain reads as current — the exact defect that motivated the gate;
// (3) an exemption cannot become permanent, because expiry, scope and frontier
// drift each fail the build.
//
// Run with `bun test scripts/lib/freshness.test.ts`.

import { test, expect } from "bun:test";
import {
  FAMILIES,
  MAX_OBSERVATION_AGE_DAYS,
  type DatasetFamily,
  type DatedUnit,
  type FamilyMeasurement,
  type FrontierExemption,
  ageInDays,
  collectObservationValues,
  judge,
  parseObservationDate,
} from "./freshness";
import { STALE_AFTER_YEARS } from "../../src/lib/vintage";

const NOW = new Date("2026-09-09T00:00:00Z");
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

// ── the rule itself ─────────────────────────────────────────────────────────

test("the day threshold is derived from the one platform-wide vintage constant", () => {
  // If someone changes STALE_AFTER_YEARS, both gates must move together; a
  // hardcoded 730 here is how the figure gate and the family gate drift apart.
  expect(MAX_OBSERVATION_AGE_DAYS).toBe(STALE_AFTER_YEARS * 365);
  expect(MAX_OBSERVATION_AGE_DAYS).toBe(730);
});

// ── parseObservationDate ────────────────────────────────────────────────────

test("a year-grain observation is dated to the END of its year, not the start", () => {
  // 2024 dated to 2024-01-01 would read 365 days fresher than it is — always in
  // the flattering direction, which is the error the gate exists to catch.
  expect(parseObservationDate(2024, NOW)).toEqual(d("2024-12-31"));
  expect(parseObservationDate("2024", NOW)).toEqual(d("2024-12-31"));
  expect(ageInDays(parseObservationDate(2024, NOW)!, NOW)).toBe(617);
});

test("the current year is dated to today, so a 2026 observation is age 0", () => {
  // Its year is not over; clamping to `now` keeps the age at 0 rather than
  // letting an end-of-year date go negative.
  expect(parseObservationDate(2026, NOW)).toEqual(NOW);
  expect(ageInDays(parseObservationDate(2026, NOW)!, NOW)).toBe(0);
});

test("a projection is not an observation", () => {
  // parameter-cache carries IMF WEO out to 2031 and CCKP SSP scenarios to 2080.
  // Counting one as the newest observation would pin those families at age 0
  // forever and turn the gate into decoration.
  expect(parseObservationDate(2027, NOW)).toBeNull();
  expect(parseObservationDate(2031, NOW)).toBeNull();
  expect(parseObservationDate(2080, NOW)).toBeNull();
  expect(parseObservationDate("2026-12", NOW)).toBeNull();
  expect(parseObservationDate("2027-Q1", NOW)).toBeNull();
  expect(parseObservationDate("2026-12-31T00:00:00Z", NOW)).toBeNull();
});

test("quarter, month and full-date grains resolve to the end of the period", () => {
  expect(parseObservationDate("2025-Q1", NOW)).toEqual(d("2025-03-31"));
  expect(parseObservationDate("2025 Q4", NOW)).toEqual(d("2025-12-31"));
  expect(parseObservationDate("2025-07", NOW)).toEqual(d("2025-07-31"));
  expect(parseObservationDate("2025-02", NOW)).toEqual(d("2025-02-28"));
  expect(parseObservationDate("2025-07-14T09:00:00Z", NOW)).toEqual(d("2025-07-14"));
});

test("a period in progress is dated to today, not to its end", () => {
  // 2026-09 has begun but has not finished; its observation cannot be newer
  // than today.
  expect(parseObservationDate("2026-09", NOW)).toEqual(NOW);
  expect(parseObservationDate("2026-Q3", NOW)).toEqual(NOW);
});

test("junk, implausible years and non-scalars are not observations", () => {
  for (const v of ["", "  ", "n/a", "1899", 1899, 2024.5, null, undefined, {}, [], true]) {
    expect(parseObservationDate(v, NOW)).toBeNull();
  }
});

// ── collectObservationValues ────────────────────────────────────────────────

test("declared fields are collected at any depth, other keys ignored", () => {
  const cell = {
    generated_at: "2026-09-09T00:00:00Z", // when WE ran — must never count
    payload: {
      indicators: [
        { id: "a", vintage_year: 2024, series: [{ year: 2023 }, { year: 2024 }] },
        { id: "b", vintage_year: 2019 },
      ],
    },
  };
  const got = collectObservationValues(cell, new Set(["vintage_year", "year"]));
  expect(got.sort()).toEqual([2019, 2023, 2024, 2024]);
  expect(got).not.toContain("2026-09-09T00:00:00Z");
});

test("the walk is depth-bounded so a pathological nest cannot hang the build", () => {
  let deep: Record<string, unknown> = { year: 2024 };
  for (let i = 0; i < 40; i++) deep = { nest: deep };
  expect(collectObservationValues(deep, new Set(["year"]))).toEqual([]);
});

// ── judge: grain ────────────────────────────────────────────────────────────

const family = (over: Partial<DatasetFamily> = {}): DatasetFamily => ({
  id: "test",
  path: "test",
  label: "test",
  observation_fields: ["year"],
  grain: "family",
  ...over,
});

/** A measurement built from per-file frontier years, as the CLI half produces. */
function measure(fam: DatasetFamily, years: Record<string, number>): FamilyMeasurement {
  const units: DatedUnit[] = Object.entries(years).map(([file, y]) => {
    const newest = parseObservationDate(y, NOW)!;
    return { file: `public/data/${fam.path}/${file}`, newest, ageDays: ageInDays(newest, NOW) };
  });
  const stale = units.filter((u) => u.ageDays > MAX_OBSERVATION_AGE_DAYS).sort((a, b) => a.ageDays - b.ageDays);
  const newest = units.reduce<Date | null>((acc, u) => (!acc || u.newest > acc ? u.newest : acc), null);
  return {
    family: fam,
    files: units.length,
    datedFiles: units.length,
    newest,
    ageDays: newest ? ageInDays(newest, NOW) : null,
    staleRecords: stale,
  };
}

// This is the audited defect, reproduced: the 2026-07-23 Comtrade bake died six
// countries in, leaving 19 of 25 at trade-year 2023 while the six it had reached
// showed 2025.
const PARTIAL_REFRESH: Record<string, number> = {
  ...Object.fromEntries(["ARG", "BOL", "BRA", "CHL", "COL", "CRI"].map((c) => [`${c}.json`, 2025])),
  ...Object.fromEntries(
    ["MEX", "PER", "URY", "PRY", "SLV", "GTM", "HND", "NIC", "PAN", "DOM", "ECU", "JAM", "TTO", "SUR", "GUY", "BLZ", "CUB"].map(
      (c) => [`${c}.json`, 2023],
    ),
  ),
};

test("family grain reads a partially-refreshed feed as current — record grain does not", () => {
  expect(judge(measure(family({ grain: "family" }), PARTIAL_REFRESH), NOW).verdict).toBe("fresh");

  const byRecord = judge(measure(family({ grain: "record" }), PARTIAL_REFRESH), NOW);
  expect(byRecord.verdict).toBe("stale");
  expect(byRecord.failing).toBe(true);
  expect(byRecord.unexplained).toHaveLength(17);
  expect(byRecord.note).toContain("17 of 23 dated record(s)");
});

test("record grain passes once every record has actually been refreshed", () => {
  const refreshed = Object.fromEntries(Object.keys(PARTIAL_REFRESH).map((f) => [f, 2025]));
  expect(judge(measure(family({ grain: "record" }), refreshed), NOW).verdict).toBe("fresh");
});

test("a dataset with no dated record at all is undated, and undated fails", () => {
  const m = measure(family(), {});
  const result = judge(m, NOW);
  expect(result.verdict).toBe("undated");
  expect(result.failing).toBe(true);
  expect(result.note).toContain("undated dataset is not a fresh one");
});

test("617 days is inside the rule and 983 days is not", () => {
  expect(judge(measure(family(), { "a.json": 2024 }), NOW).verdict).toBe("fresh");
  expect(judge(measure(family(), { "a.json": 2023 }), NOW).verdict).toBe("stale");
});

// ── judge: exemptions cannot become permanent ───────────────────────────────

const exemption = (over: Partial<FrontierExemption> = {}): FrontierExemption => ({
  publisher: "Test Publisher",
  release: "v1.0",
  frontier_year: 2023,
  evidence: "https://example.org/releases",
  verified_on: "2026-09-09",
  review_by: "2027-03-31",
  why: "publisher has nothing newer",
  ...over,
});

test("a valid exemption excuses a stale family and says whose frontier it is", () => {
  const result = judge(measure(family({ exemptions: [exemption()] }), { "a.json": 2023 }), NOW);
  expect(result.verdict).toBe("exempt");
  expect(result.failing).toBe(false);
  expect(result.note).toContain("Test Publisher");
  expect(result.note).toContain("review by 2027-03-31");
});

test("an exemption past review_by fails: nobody has re-checked the publisher", () => {
  const stale = judge(
    measure(family({ exemptions: [exemption({ review_by: "2026-09-08" })] }), { "a.json": 2023 }),
    NOW,
  );
  expect(stale.verdict).toBe("exemption-expired");
  expect(stale.failing).toBe(true);
  expect(stale.note).toContain("https://example.org/releases");
});

test("an exemption whose declared frontier no longer matches the files fails", () => {
  // The publisher shipped 2022→2021, or we regressed: either way the sentence on
  // file is no longer a true description of what ships.
  const result = judge(
    measure(family({ exemptions: [exemption({ frontier_year: 2022 })] }), { "a.json": 2023 }),
    NOW,
  );
  expect(result.verdict).toBe("exemption-stale-claim");
  expect(result.failing).toBe(true);
});

test("an exemption covering data that is fresh again fails until it is deleted", () => {
  // Without this, today's honest exemption is tomorrow's permanent allowlist.
  const result = judge(measure(family({ exemptions: [exemption()] }), { "a.json": 2025 }), NOW);
  expect(result.verdict).toBe("exemption-obsolete");
  expect(result.failing).toBe(true);
  expect(result.note).toContain("delete it");
});

test("a record-scoped exemption excuses only the record it names", () => {
  const fam = family({ grain: "record", exemptions: [exemption({ frontier_year: 2022, records: ["CUB.json"] })] });

  // Cuba alone stale: covered.
  const cubaOnly = judge(measure(fam, { "CUB.json": 2022, "MEX.json": 2025 }), NOW);
  expect(cubaOnly.verdict).toBe("exempt");
  expect(cubaOnly.note).toContain("1 of 2 record(s)");

  // Cuba plus a country nothing explains: the gate still fails, and names it.
  const alsoMexico = judge(measure(fam, { "CUB.json": 2022, "MEX.json": 2023 }), NOW);
  expect(alsoMexico.verdict).toBe("stale");
  expect(alsoMexico.unexplained.map((u) => u.file)).toEqual(["public/data/test/MEX.json"]);
});

test("the worst problem wins the verdict, and every problem is reported", () => {
  const fam = family({
    grain: "record",
    exemptions: [exemption({ review_by: "2020-01-01", records: ["CUB.json"] })],
  });
  const result = judge(measure(fam, { "CUB.json": 2023, "MEX.json": 2023 }), NOW);
  expect(result.verdict).toBe("stale"); // stale outranks exemption-expired
  expect(result.note).toContain("stale:");
  expect(result.note).toContain("exemption-expired:");
});

// ── the shipped registry ────────────────────────────────────────────────────

test("every declared family is well-formed and uniquely identified", () => {
  const ids = new Set<string>();
  for (const f of FAMILIES) {
    expect(ids.has(f.id)).toBe(false);
    ids.add(f.id);
    expect(f.observation_fields.length).toBeGreaterThan(0);
    expect(["family", "record"]).toContain(f.grain);
  }
});

test("no family dates itself by a pipeline timestamp", () => {
  // `generated_at` / `last_refreshed` / `retrieved_at` record when WE ran. A
  // family that dated itself by one of those would report a dead feed as fresh
  // every time the bake re-ran over unchanged upstream data.
  const banned = ["generated_at", "last_refreshed", "retrieved_at", "checked_at", "source_checked_at"];
  for (const f of FAMILIES) {
    for (const field of f.observation_fields) expect(banned).not.toContain(field);
  }
});

test("every shipped exemption carries the evidence a reviewer needs", () => {
  for (const f of FAMILIES) {
    for (const ex of f.exemptions ?? []) {
      expect(ex.evidence).toMatch(/^https?:\/\//);
      expect(ex.verified_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(ex.review_by).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${ex.review_by}T00:00:00Z`).getTime()).toBeGreaterThan(
        new Date(`${ex.verified_on}T00:00:00Z`).getTime(),
      );
      expect(ex.why.length).toBeGreaterThan(40);
      expect(ex.frontier_year).toBeGreaterThan(2000);
    }
  }
});
