// evals/h2h/groundtruth.test.ts
import { expect, test } from "bun:test";
import { resolveExpected } from "./groundtruth.js";
import type { ExpectedValue, JobTask } from "./types.js";

const base: Omit<JobTask, "expectedValues"> = {
  id: "t1", dimension: "D3", audience: "regulator", lang: "es",
  question: "q", category: "numeracy", homeTurfSlice: false,
  mustMention: [], expectAbstention: false, rubric: ["usefulness"],
};

function ev(corpusCitationId: string, value: number, tolerance: number): ExpectedValue {
  return {
    value, unit: "years", year: 2024,
    primarySource: {
      publisher: "World Bank", seriesId: "SP.DYN.LE00.IN",
      url: "https://api.worldbank.org/v2/country/CO/indicator/SP.DYN.LE00.IN?format=json",
      retrievedAt: "2026-08-24", publishedPrecision: 0.1,
    },
    corpusCitationId, corpusAgrees: true, groundTruthClass: "official", tolerance,
  };
}

test("passes when every corpus citation id resolves", () => {
  const tasks: JobTask[] = [{ ...base, expectedValues: [ev("wb-le-col-2024", 77.8, 0.778)] }];
  expect(resolveExpected(tasks, [{ id: "wb-le-col-2024" }])).toEqual({ ok: true });
});

test("reports every unknown corpus citation id", () => {
  const tasks: JobTask[] = [{ ...base, expectedValues: [
    ev("does-not-exist", 1, 0.1),
    ev("also-missing", 2, 0.1),
  ] }];
  const r = resolveExpected(tasks, [{ id: "wb-le-col-2024" }]);
  expect(r).toEqual({ ok: false, missing: ["t1:does-not-exist", "t1:also-missing"] });
});

/** DELIBERATE tolerance, not an oversight: `confirmValues` probes the corpus
 *  with the raw id and then with a lowercased one, so a gate that demanded an
 *  exact-case match would reject items the scorer can in fact resolve — the
 *  freeze would drop good items. This test exists so a future "cleanup" cannot
 *  quietly make the gate stricter than the scorer. */
test("a mixed-case corpus citation id resolves against a lowercase corpus id", () => {
  const tasks: JobTask[] = [{ ...base, expectedValues: [ev("icr-BRA", 1, 0.1)] }];
  expect(resolveExpected(tasks, [{ id: "icr-bra" }])).toEqual({ ok: true });
});

test("case tolerance does not resolve an id that is genuinely absent", () => {
  const tasks: JobTask[] = [{ ...base, expectedValues: [ev("icr-ARG", 1, 0.1)] }];
  expect(resolveExpected(tasks, [{ id: "icr-bra" }])).toEqual({
    ok: false,
    missing: ["t1:icr-ARG"],
  });
});
