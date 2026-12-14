// Pure-function tests for the shared A-D metric trust grade (metricTrust),
// extracted from /diccionario so the /mercados screener headers and the
// /explorar metric picker carry the identical badge semantics.
// Run with `bun test src/lib/metrics.test.ts`.

import { test, expect } from "bun:test";
import { metricTrust, trustGradeKey } from "./metrics";

const REF = 2026;
const g = (coverage: number, vintage_latest: number | null) =>
  metricTrust({ coverage, vintage_latest }, REF).grade;

// ---------------------------------------------------------------------------
// Grade thresholds (coverage x recency), boundary-exact
// ---------------------------------------------------------------------------

test("A requires wide coverage AND fresh data", () => {
  expect(g(20, 2024)).toBe("A"); // exact boundary: cov 20, age 2
  expect(g(25, 2026)).toBe("A");
  expect(g(19, 2026)).toBe("B"); // coverage one short of A
  expect(g(25, 2023)).toBe("B"); // age 3: too old for A
});

test("B boundaries: cov >= 12 and age <= 4", () => {
  expect(g(12, 2022)).toBe("B"); // exact boundary
  expect(g(11, 2022)).toBe("C"); // coverage one short of B
  expect(g(12, 2021)).toBe("C"); // age 5 falls through to C
});

test("C is an OR: enough countries or recent enough", () => {
  expect(g(6, 1990)).toBe("C"); // coverage alone rescues ancient data
  expect(g(1, 2020)).toBe("C"); // recency alone (age exactly 6)
  expect(g(5, 2019)).toBe("D"); // neither: cov 5, age 7
});

test("missing vintage counts as stale; coverage can still rescue to C", () => {
  expect(g(25, null)).toBe("C");
  expect(g(5, null)).toBe("D");
});

test("missing coverage counts as 0 (the diccionario cov ?? 0 fallback)", () => {
  const grade = metricTrust(
    { coverage: undefined as unknown as number, vintage_latest: 2026 },
    REF,
  ).grade;
  expect(grade).toBe("C"); // cov 0, but age 0 <= 6
});

// ---------------------------------------------------------------------------
// Fills follow the grade tiers (accent / ink / bad), never anything else
// ---------------------------------------------------------------------------

test("A and B share the accent fill; C is ink; D is bad", () => {
  expect(metricTrust({ coverage: 25, vintage_latest: 2026 }, REF).fill).toContain("--color-accent");
  expect(metricTrust({ coverage: 12, vintage_latest: 2022 }, REF).fill).toContain("--color-accent");
  expect(metricTrust({ coverage: 6, vintage_latest: 1990 }, REF).fill).toContain("--color-ink-2");
  expect(metricTrust({ coverage: 0, vintage_latest: null }, REF).fill).toContain("--color-bad");
});

// ---------------------------------------------------------------------------
// i18n key routing: every surface resolves the same routes-diccionario strings
// ---------------------------------------------------------------------------

test("trustGradeKey maps grades to the canonical routes-diccionario keys", () => {
  expect(trustGradeKey("A")).toBe("routes-diccionario.grade_a");
  expect(trustGradeKey("B")).toBe("routes-diccionario.grade_b");
  expect(trustGradeKey("C")).toBe("routes-diccionario.grade_c");
  expect(trustGradeKey("D")).toBe("routes-diccionario.grade_d");
});
