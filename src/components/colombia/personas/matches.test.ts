import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { MissingPersonCase, Shelter } from "@/types/colombia";
import {
  MATCH_RULES,
  MATCH_THRESHOLD,
  STRONG_MATCH_THRESHOLD,
  buildMatches,
  buildRoster,
  crossMatch,
} from "./matches";

/**
 * The cross-match board is the only surface in this suite where a human takes
 * an irreversible-feeling action on a person's case, so its inputs have to be
 * reproducible: same fixture in, same ranked queue out, every time. These tests
 * pin that, plus the two properties a reviewer relies on — that a score is
 * exactly the sum of the rules shown next to it, and that nothing below the
 * published threshold ever reaches the queue.
 */

const ROOT = join(import.meta.dir, "../../../..");
const read = <T,>(file: string, key: string): T[] =>
  JSON.parse(readFileSync(join(ROOT, "public/data/colombia/fixtures", file), "utf8"))[key];

const cases = read<MissingPersonCase>("missing-persons.json", "cases");
const shelters = read<Shelter>("shelters.json", "shelters");

describe("roster derivation", () => {
  test("derives 22 records, split evenly between shelter rosters and hospital logs", () => {
    const roster = buildRoster(cases, shelters);
    expect(roster).toHaveLength(22);
    expect(roster.filter((r) => r.source === "albergue")).toHaveLength(11);
    expect(roster.filter((r) => r.source === "hospital")).toHaveLength(11);
  });

  test("every record is flagged synthetic and carries no name field", () => {
    for (const r of buildRoster(cases, shelters)) {
      expect(r.synthetic).toBe(true);
      expect(Object.keys(r)).not.toContain("name");
      expect(r.initials.length).toBeLessThanOrEqual(5);
    }
  });

  test("is deterministic — two derivations are byte-identical", () => {
    expect(JSON.stringify(buildRoster(cases, shelters))).toBe(
      JSON.stringify(buildRoster(cases, shelters)),
    );
  });
});

describe("scoring", () => {
  const { roster, matches } = crossMatch(cases, shelters);

  test("surfaces exactly the 10 seeded strong leads, all at a perfect score", () => {
    const strong = matches.filter((m) => m.score >= STRONG_MATCH_THRESHOLD);
    expect(strong).toHaveLength(10);
    expect(strong.every((m) => m.score === 100)).toBe(true);
    expect(strong.map((m) => m.case_id)).toEqual([
      "DES-2026-0001",
      "DES-2026-0013",
      "DES-2026-0025",
      "DES-2026-0039",
      "DES-2026-0052",
      "DES-2026-0064",
      "DES-2026-0075",
      "DES-2026-0087",
      "DES-2026-0100",
      "DES-2026-0112",
    ]);
  });

  test("keeps the near-misses in the queue so the reviewer has something to reject", () => {
    expect(matches).toHaveLength(48);
    expect(matches.filter((m) => m.score < STRONG_MATCH_THRESHOLD)).toHaveLength(38);
  });

  test("a score is exactly the sum of the evidence shown beside it", () => {
    for (const m of matches) {
      expect(m.evidence.reduce((sum, e) => sum + e.points, 0)).toBe(m.score);
      for (const e of m.evidence) {
        expect(MATCH_RULES.find((r) => r.code === e.code)?.points).toBe(e.points);
      }
    }
  });

  test("nothing below the published threshold reaches the queue", () => {
    expect(Math.min(...matches.map((m) => m.score))).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
  });

  test("only open cases are matched — a resolved case never returns to triage", () => {
    const openIds = new Set(cases.filter((c) => c.status === "desaparecido").map((c) => c.case_id));
    expect(matches.every((m) => openIds.has(m.case_id))).toBe(true);
  });

  test("ordering is stable across runs, including ties", () => {
    const again = buildMatches(cases, roster);
    expect(again.map((m) => m.match_id)).toEqual(matches.map((m) => m.match_id));
  });
});
