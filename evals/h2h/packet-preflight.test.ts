import { expect, test } from "bun:test";
import { DEFAULT_FIT_THRESHOLD, preflightPasses, runPacketPreflight } from "./packet-preflight.js";
import type { QuestionSet } from "./types.js";

const miniSet: QuestionSet = {
  version: "test",
  seed: 1,
  anchors: [],
  jobTasks: [
    {
      id: "d3-short",
      dimension: "D3",
      audience: "regulator",
      lang: "es",
      question: "¿Cuál es la cifra?",
      category: "test",
      homeTurfSlice: false,
      expectedValues: [],
      mustMention: [],
      expectAbstention: false,
      rubric: [],
      regulatorType: "central-bank",
    },
    {
      id: "d4-long",
      dimension: "D4",
      audience: "allocator",
      lang: "es",
      question: "¿Cuál es la cifra?",
      category: "test",
      homeTurfSlice: false,
      expectedValues: [],
      mustMention: [],
      expectAbstention: false,
      rubric: [],
    },
  ],
};

test("preflight passes when all D3/D4 packets fit", () => {
  const result = runPacketPreflight({
    set: miniSet,
    evidenceById: {
      "d3-short": "PIB 2024: 4.2 %",
      "d4-long": "Deuda/PIB 2023: 52.1 %",
    },
  });
  expect(result.fit.considered).toBe(2);
  expect(result.fit.rate).toBe(1);
  expect(preflightPasses(result)).toBe(true);
});

test("preflight fails below the default 85% threshold", () => {
  const longQ = "z".repeat(8_000);
  const set: QuestionSet = {
    ...miniSet,
    jobTasks: miniSet.jobTasks.map((t) => ({ ...t, question: longQ })),
  };
  const result = runPacketPreflight({
    set,
    evidenceById: {
      "d3-short": "y".repeat(10_000),
      "d4-long": "Deuda/PIB 2023: 52.1 %",
    },
  });
  expect(result.fit.rate).toBeLessThan(DEFAULT_FIT_THRESHOLD);
  expect(preflightPasses(result)).toBe(false);
});

test("stratum filter limits considered ids", () => {
  const result = runPacketPreflight({
    set: miniSet,
    evidenceById: { "d3-short": "PIB 2024: 4.2 %" },
    ids: new Set(["d3-short"]),
  });
  expect(result.consideredIds).toEqual(["d3-short"]);
  expect(result.fit.considered).toBe(1);
});

test("preflight fails when any scored id has empty evidence — empty D is not silent C", () => {
  const result = runPacketPreflight({
    set: miniSet,
    evidenceById: { "d3-short": "PIB 2024: 4.2 %" },
  });
  expect(result.missingEvidence).toEqual(["d4-long"]);
  expect(preflightPasses(result)).toBe(false);
});
