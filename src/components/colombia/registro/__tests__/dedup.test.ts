// The duplicate-detection pass of /colombia/registro, pinned against the real
// fixture. Run with `bun test src/components/colombia/registro/__tests__/dedup.test.ts`.
//
// households.json seeds five near-duplicate pairs on purpose (HOG-2026-00201…205,
// each a re-registration of an earlier household in the same municipality). The
// pass has to find those five and only those five at high confidence — a demo
// that surfaces a different set than the one that was planted is a demo whose
// scoring nobody can trust.

import { test, expect } from "bun:test";
import { join } from "node:path";
import type { DamnificadoHousehold } from "../../../../types/colombia";
import {
  aliasSimilarity,
  DEDUP_HIGH_SCORE,
  DEDUP_WEIGHTS,
  findDuplicates,
  pendingCandidates,
  scorePair,
  type DedupDecisionRecord,
} from "../dedup";

const ROOT = join(import.meta.dir, "..", "..", "..", "..", "..");
const HOUSEHOLDS = join(ROOT, "public", "data", "colombia", "fixtures", "households.json");

const file = await Bun.file(HOUSEHOLDS).json();
const households: DamnificadoHousehold[] = file.households;

const SEEDED = [
  "HOG-2026-00001|HOG-2026-00201",
  "HOG-2026-00018|HOG-2026-00202",
  "HOG-2026-00035|HOG-2026-00203",
  "HOG-2026-00052|HOG-2026-00204",
  "HOG-2026-00069|HOG-2026-00205",
];

test("the weights are a partition of 1 — the score is a real 0-1 number", () => {
  const sum = Object.values(DEDUP_WEIGHTS).reduce((a, b) => a + b, 0);
  expect(sum).toBeCloseTo(1, 10);
});

test("alias similarity is positional agreement", () => {
  expect(aliasSimilarity("4ED1", "4EDD")).toBeCloseTo(0.75, 10);
  expect(aliasSimilarity("3BD6", "3BD6")).toBe(1);
  expect(aliasSimilarity("ABCD", "WXYZ")).toBe(0);
  expect(aliasSimilarity("", "ABCD")).toBe(0);
});

test("households in different municipalities are never paired", () => {
  const a = households.find((h) => h.municipality === "Tadó")!;
  const b = households.find((h) => h.municipality === "Quibdó")!;
  expect(scorePair(a, b)).toBeNull();
});

test("the pass finds exactly the five seeded near-duplicates at high confidence", () => {
  const high = findDuplicates(households).filter((c) => c.score >= DEDUP_HIGH_SCORE);
  expect(high.map((c) => c.pair_id).sort()).toEqual([...SEEDED].sort());
  expect(high.every((c) => c.confidence === "alta")).toBe(true);
  // Every high-confidence pair shares its municipality — the blocking key held.
  expect(high.every((c) => c.a.municipality === c.b.municipality)).toBe(true);
});

test("candidates are ordered highest-score first and the order is stable", () => {
  const first = findDuplicates(households);
  const second = findDuplicates(households);
  expect(first.map((c) => c.pair_id)).toEqual(second.map((c) => c.pair_id));
  for (let i = 1; i < first.length; i++) {
    expect(first[i - 1].score).toBeGreaterThanOrEqual(first[i].score);
  }
});

test("each candidate carries the four signals that produced its score", () => {
  const [top] = findDuplicates(households);
  expect(top.signals.map((s) => s.code).sort()).toEqual([
    "alias",
    "dwelling",
    "members",
    "proximity",
  ]);
  const recomputed = top.signals.reduce((s, x) => s + x.weighted, 0);
  expect(recomputed).toBeCloseTo(top.score, 10);
});

test("a pair id is order-independent, so a decision survives a re-run", () => {
  const a = households.find((h) => h.household_id === "HOG-2026-00001")!;
  const b = households.find((h) => h.household_id === "HOG-2026-00201")!;
  expect(scorePair(a, b)!.pair_id).toBe(scorePair(b, a)!.pair_id);
  expect(scorePair(a, b)!.pair_id).toBe("HOG-2026-00001|HOG-2026-00201");
});

test("reviewed pairs leave the queue", () => {
  const candidates = findDuplicates(households);
  const decisions: Record<string, DedupDecisionRecord> = {
    [SEEDED[0]]: { pair_id: SEEDED[0], decision: "fusionado", ts: "2026-08-13T12:00:00Z" },
    [SEEDED[1]]: { pair_id: SEEDED[1], decision: "descartado", ts: "2026-08-13T12:01:00Z" },
  };
  const pending = pendingCandidates(candidates, decisions);
  expect(pending.length).toBe(candidates.length - 2);
  expect(pending.some((c) => c.pair_id === SEEDED[0])).toBe(false);
  expect(pending.some((c) => c.pair_id === SEEDED[1])).toBe(false);
});
