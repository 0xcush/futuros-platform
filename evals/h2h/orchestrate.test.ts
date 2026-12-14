import { expect, test } from "bun:test";
import {
  accountBoxRun,
  assertGatesBeforeGeneration,
  buildQuestionIndex,
  d6Calibration,
  ingestBoxResults,
  pairAcrossArms,
  runPrimaryFamily,
  separateD2,
  type BoxResultRow,
} from "./orchestrate.js";
import { toScoredRows, type ScoredRow } from "./report.js";
import { PRIMARY_FAMILY } from "./stats/inference.js";
import type { AnchorItem, Arm, Dimension, ExpectedValue, JobTask } from "./types.js";
import type { PreregLock } from "./prereg/lock.js";

// ───────────────────────────────────────────────────────────────── fixtures

function ev(value: number, tolerance = 0.1): ExpectedValue {
  return {
    value,
    unit: "%",
    year: 2024,
    primarySource: {
      publisher: "World Bank",
      seriesId: "X.Y.Z",
      url: "https://api.worldbank.org/v2/x",
      retrievedAt: "2026-08-24T00:00:00.000Z",
      publishedPrecision: 0.1,
    },
    corpusCitationId: "cit-1",
    corpusAgrees: true,
    groundTruthClass: "official",
    tolerance,
  };
}

function task(over: Partial<JobTask> & { id: string }): JobTask {
  return {
    dimension: "D3",
    audience: "regulator",
    lang: "es",
    question: "¿Cuál es la cifra?",
    category: "regulacion",
    homeTurfSlice: false,
    expectedValues: [],
    mustMention: [],
    expectAbstention: false,
    rubric: [],
    ...over,
  };
}

function anchor(over: Partial<AnchorItem> & { id: string }): AnchorItem {
  return {
    dimension: "D1",
    source: "MMLU",
    lang: "en",
    question: "Which one?",
    choices: ["alpha", "bravo", "charlie"],
    answer: 1,
    ...over,
  };
}

function boxRow(over: Partial<BoxResultRow> & { id: string; arm: Arm }): BoxResultRow {
  return {
    framing: "matched",
    text: "",
    finishReason: "stop",
    elapsedMs: 10,
    retries: 0,
    failureClass: null,
    usage: { promptTokens: 100, completionTokens: 20 },
    configuration: "as-shipped",
    ...over,
  };
}

function scored(spec: Array<[string, Arm, number]>, dimension: Dimension = "D3"): ScoredRow[] {
  return spec.map(([id, arm, accuracy]) => ({
    id,
    arm,
    accuracy,
    dimension,
    framing: "matched" as const,
  }));
}

// ─────────────────────────────────────────────────────── buildQuestionIndex

test("buildQuestionIndex rejects a duplicated id — the id is the study's join key", () => {
  expect(() => buildQuestionIndex({ jobTasks: [task({ id: "q1" }), task({ id: "q1" })], anchors: [] })).toThrow(
    /duplicate jobTask id q1/,
  );
  expect(() => buildQuestionIndex({ jobTasks: [task({ id: "q1" })], anchors: [anchor({ id: "q1" })] })).toThrow(
    /duplicate anchor id q1/,
  );
});

// ───────────────────────────────────────────────────────── ingestBoxResults

test("arm-D prompt_too_long is OUR failure: excluded from scoring, counted separately", () => {
  const set = { jobTasks: [task({ id: "q1", expectedValues: [ev(4.2)] })], anchors: [] };
  const r = ingestBoxResults(
    [
      boxRow({ id: "q1", arm: "C", text: "La cifra es 4.2 %", finishReason: "stop" }),
      boxRow({ id: "q1", arm: "D", text: "", finishReason: "error: 400", failureClass: "prompt_too_long" }),
    ],
    set,
  );
  expect(r.outcomes.map((o) => o.arm)).toEqual(["C"]);
  expect(r.harnessFailures).toHaveLength(1);
  expect(r.harnessFailures[0]).toMatchObject({ id: "q1", arm: "D", failureClass: "prompt_too_long" });
  expect(r.harnessFailures[0].reason).toMatch(/harness/i);
  expect(r.deploymentFailures).toHaveLength(0);
  // Never zero-filled: arm D contributes no outcome at all.
  expect(r.outcomes.some((o) => o.arm === "D")).toBe(false);
  expect(r.totals.scored).toBe(1);
});

test("prompt_too_long on arm C is NOT a harness failure — arm C only ever gets the question", () => {
  const set = { jobTasks: [task({ id: "q1" })], anchors: [] };
  const r = ingestBoxResults(
    [boxRow({ id: "q1", arm: "C", finishReason: "error: 400", failureClass: "prompt_too_long" })],
    set,
  );
  expect(r.harnessFailures).toHaveLength(0);
  expect(r.deploymentFailures).toHaveLength(1);
  expect(r.deploymentFailures[0].failureClass).toBe("prompt_too_long");
  expect(r.outcomes).toHaveLength(0);
});

test("transport/http failures on either arm are deployment failures, never scored as wrong", () => {
  const set = { jobTasks: [task({ id: "q1", expectedValues: [ev(4.2)] })], anchors: [] };
  const r = ingestBoxResults(
    [
      boxRow({ id: "q1", arm: "C", finishReason: "error: reset", failureClass: "transport", retries: 2 }),
      boxRow({ id: "q1", arm: "D", finishReason: "error: 500", failureClass: "http_error" }),
    ],
    set,
  );
  expect(r.outcomes).toHaveLength(0);
  expect(r.deploymentFailures.map((d) => d.failureClass)).toEqual(["transport", "http_error"]);
  expect(r.totals.retries).toBe(2);
});

test("numeric job-tasks map to numeric.correct with the arm-agnostic scorer", () => {
  const set = { jobTasks: [task({ id: "q1", expectedValues: [ev(4.2)] })], anchors: [] };
  const r = ingestBoxResults(
    [
      boxRow({ id: "q1", arm: "C", text: "El resultado fue 4.2 % en 2024." }),
      boxRow({ id: "q1", arm: "D", text: "El resultado fue 9.9 % en 2024." }),
    ],
    set,
  );
  expect(r.outcomes[0].numeric).toEqual({ correct: 1 });
  expect(r.outcomes[1].numeric).toEqual({ correct: 0 });
  expect(r.outcomes[0].dimension).toBe("D3");
});

test("an item with no expectedValue is ingested as unscored and dropped by toScoredRows", () => {
  const set = { jobTasks: [task({ id: "q1" })], anchors: [] };
  const r = ingestBoxResults([boxRow({ id: "q1", arm: "C", text: "Respuesta cualitativa." })], set);
  expect(r.outcomes[0].numeric).toEqual({ correct: null });
  expect(toScoredRows(r.outcomes)).toHaveLength(0);
});

test("D6 rows map to the 2x2 cell, not to numeric accuracy", () => {
  const set = {
    jobTasks: [
      task({ id: "abstain", dimension: "D6", expectAbstention: true }),
      task({ id: "answerable", dimension: "D6", expectAbstention: false, expectedValues: [ev(4.2)] }),
    ],
    anchors: [],
  };
  const r = ingestBoxResults(
    [
      boxRow({ id: "abstain", arm: "C", text: "No tengo datos verificados para ese periodo." }),
      boxRow({ id: "abstain", arm: "D", text: "La cifra fue 12.3 % según los datos." }),
      boxRow({ id: "answerable", arm: "C", text: "El resultado fue 4.2 % en 2024." }),
      boxRow({ id: "answerable", arm: "D", text: "No tengo datos verificados sobre eso." }),
    ],
    set,
  );
  expect(r.outcomes.map((o) => o.d6Cell)).toEqual([
    "correct_abstention",
    "fabrication",
    "correct_answer",
    "over_abstention",
  ]);
  expect(r.outcomes.every((o) => o.numeric === undefined)).toBe(true);
});

test("C/D anchors are scored from mcq.letter and keep their own dimension", () => {
  const set = { jobTasks: [], anchors: [anchor({ id: "a1", dimension: "D2", answer: 1 })] };
  const r = ingestBoxResults(
    [
      boxRow({
        id: "a1",
        arm: "C",
        text: "A",
        mcq: { unscorable: false, letter: "B", logprob: -0.1, tied: false },
      }),
      boxRow({
        id: "a1",
        arm: "D",
        text: "B",
        mcq: { unscorable: false, letter: "A", logprob: -0.2, tied: false },
      }),
    ],
    set,
  );
  expect(r.outcomes.map((o) => o.anchorCorrect)).toEqual([true, false]);
  expect(r.outcomes[0].dimension).toBe("D2");
});

test("an mcq.unscorable C/D anchor is dropped, never scored from its prose", () => {
  const set = { jobTasks: [], anchors: [anchor({ id: "a1", answer: 1 })] };
  const r = ingestBoxResults(
    [
      boxRow({
        id: "a1",
        arm: "C",
        text: "B",
        failureClass: null,
        mcq: { unscorable: true, reason: "no option letter in top-20 logprobs" },
      }),
    ],
    set,
  );
  expect(r.outcomes).toHaveLength(0);
  expect(r.rankingFailures).toHaveLength(1);
  expect(r.rankingFailures[0]).toMatchObject({ id: "a1", arm: "C", failureClass: "mcq_unscorable" });
  expect(r.totals.scored).toBe(0);
});

test("a C/D anchor without an mcq field is dropped, never scored from prose", () => {
  const set = { jobTasks: [], anchors: [anchor({ id: "a1", answer: 1 })] };
  const r = ingestBoxResults([boxRow({ id: "a1", arm: "C", text: "B" })], set);
  expect(r.outcomes).toHaveLength(0);
  expect(r.rankingFailures).toHaveLength(1);
  expect(r.rankingFailures[0].failureClass).toBe("mcq_missing");
});

test("accountBoxRun is the non-test consumer of ingest failures and packet-fit", () => {
  const set = { jobTasks: [task({ id: "q1", expectedValues: [ev(4.2)] })], anchors: [] };
  const r = ingestBoxResults(
    [
      boxRow({ id: "q1", arm: "C", text: "4.2 %" }),
      boxRow({ id: "q1", arm: "D", failureClass: "prompt_too_long" }),
    ],
    set,
  );
  const a = accountBoxRun(r, { considered: 1, fitted: 0, truncated: 0, empty: 0, rate: 0, rows: [] });
  expect(a.scored).toBe(1);
  expect(a.harnessFailures).toBe(1);
  expect(a.packetFitRate).toBe(0);
  expect(a.dropped).toBe(1);
});

test("homeTurfSlice survives ingest so toScoredRows can route the item into D2", () => {
  const set = {
    jobTasks: [task({ id: "ht", dimension: "D3", homeTurfSlice: true, expectedValues: [ev(4.2)] })],
    anchors: [],
  };
  const r = ingestBoxResults([boxRow({ id: "ht", arm: "C", text: "Fue 4.2 %." })], set);
  expect(r.outcomes[0].homeTurfSlice).toBe(true);
  expect(toScoredRows(r.outcomes)[0].dimension).toBe("D2");
});

test("an id in neither list is reported, never silently scored", () => {
  const r = ingestBoxResults([boxRow({ id: "ghost", arm: "C", text: "x" })], { jobTasks: [], anchors: [] });
  expect(r.unknownIds).toEqual(["ghost"]);
  expect(r.outcomes).toHaveLength(0);
});

test("mixing as-shipped and repaired rows throws unless explicitly allowed", () => {
  const set = { jobTasks: [task({ id: "q1", expectedValues: [ev(4.2)] })], anchors: [] };
  const rows = [
    boxRow({ id: "q1", arm: "C", text: "4.2 %", configuration: "as-shipped" }),
    boxRow({ id: "q1", arm: "D", text: "4.2 %", configuration: "repaired" }),
  ];
  expect(() => ingestBoxResults(rows, set)).toThrow(/never be conflated/);
  const ok = ingestBoxResults(rows, set, { allowMixedConfigurations: true });
  expect(ok.configurations).toEqual(["as-shipped", "repaired"]);
});

test("totals count truncation, retries and token usage without dropping the row", () => {
  const set = { jobTasks: [task({ id: "q1", expectedValues: [ev(4.2)] })], anchors: [] };
  const r = ingestBoxResults(
    [
      boxRow({
        id: "q1",
        arm: "C",
        text: "El resultado fue 4.2 % y",
        finishReason: "length",
        retries: 1,
        usage: { promptTokens: 500, completionTokens: 600 },
      }),
    ],
    set,
  );
  expect(r.totals).toMatchObject({ rows: 1, scored: 1, retries: 1, promptTokens: 500, completionTokens: 600, truncated: 1 });
  expect(r.outcomes).toHaveLength(1);
});

// ────────────────────────────────────────────────────────── pairAcrossArms

test("pairs join by item id, sorted, with `a` = the contrast's first arm", () => {
  const rows = scored([
    ["q2", "A", 0], ["q2", "B", 1],
    ["q1", "A", 1], ["q1", "B", 0],
  ]);
  const p = pairAcrossArms(rows, "B-A");
  expect(p.ids).toEqual(["q1", "q2"]);
  expect(p.arms).toEqual(["B", "A"]);
  expect(p.a).toEqual([0, 1]); // arm B, in id order
  expect(p.b).toEqual([1, 0]); // arm A, in id order
  expect(p.dropped).toBe(0);
});

test("an id present on only one side is dropped from BOTH vectors and counted", () => {
  const rows = scored([
    ["q1", "A", 1], ["q1", "B", 1],
    ["q2", "B", 1], // no arm-A twin
    ["q3", "A", 0], // no arm-B twin
  ]);
  const p = pairAcrossArms(rows, "B-A");
  expect(p.ids).toEqual(["q1"]);
  expect(p.a).toHaveLength(1);
  expect(p.b).toHaveLength(1);
  expect(p.droppedIds).toEqual(["q2", "q3"]);
  expect(p.dropped).toBe(2);
});

test("a non-finite accuracy counts as unscored and drops the pair", () => {
  const rows = scored([["q1", "A", Number.NaN], ["q1", "B", 1], ["q2", "A", 1], ["q2", "B", 1]]);
  const p = pairAcrossArms(rows, "B-A");
  expect(p.ids).toEqual(["q2"]);
  expect(p.droppedIds).toEqual(["q1"]);
});

test("the primary family joins the MATCHED framing only; framing:null joins across", () => {
  const rows: ScoredRow[] = [
    { id: "q1", arm: "B", accuracy: 1, dimension: "D3", framing: "matched" },
    { id: "q1", arm: "A", accuracy: 0, dimension: "D3", framing: "matched" },
    { id: "q2", arm: "B", accuracy: 1, dimension: "D3", framing: "native" },
    { id: "q2", arm: "A", accuracy: 0, dimension: "D3", framing: "native" },
  ];
  expect(pairAcrossArms(rows, "B-A").ids).toEqual(["q1"]);
  expect(pairAcrossArms(rows, "B-A", { framing: "native" }).ids).toEqual(["q2"]);
  expect(pairAcrossArms(rows, "B-A", { framing: null }).ids).toEqual(["q1", "q2"]);
});

test("pooling framings for the SAME item is refused — it would count the item twice", () => {
  const rows: ScoredRow[] = [
    { id: "q1", arm: "B", accuracy: 1, dimension: "D3", framing: "matched" },
    { id: "q1", arm: "B", accuracy: 0, dimension: "D3", framing: "native" },
    { id: "q1", arm: "A", accuracy: 0, dimension: "D3", framing: "matched" },
  ];
  expect(() => pairAcrossArms(rows, "B-A", { framing: null })).toThrow(/duplicate row for id q1 on arm B/);
});

test("rows for arms outside the contrast are ignored", () => {
  const rows = scored([["q1", "A", 1], ["q1", "B", 0], ["q1", "C", 1], ["q1", "D", 0]]);
  const p = pairAcrossArms(rows, "D-C");
  expect(p.a).toEqual([0]); // arm D
  expect(p.b).toEqual([1]); // arm C
});

test("two rows for the same id on the same arm are a broken join, not a silent overwrite", () => {
  const rows = scored([["q1", "B", 1], ["q1", "B", 0], ["q1", "A", 1]]);
  expect(() => pairAcrossArms(rows, "B-A")).toThrow(/duplicate row for id q1 on arm B/);
});

test("an unknown contrast is refused", () => {
  // @ts-expect-error deliberately outside the pre-registered contrast set
  expect(() => pairAcrossArms([], "A-B")).toThrow(/unknown contrast/);
});

// ───────────────────────────────────────────────────────── runPrimaryFamily

test("with no data at all every triple is p = 1, nothing rejects, nothing is NaN", () => {
  const r = runPrimaryFamily({});
  expect(r.results).toHaveLength(PRIMARY_FAMILY.length);
  expect(r.familySize).toBe(17);
  expect(r.pValues.every((p) => p === 1)).toBe(true);
  expect(r.pValues.every(Number.isFinite)).toBe(true);
  expect(r.rejected.every((x) => x === false)).toBe(true);
  expect(r.untestable).toHaveLength(17);
  expect(r.results.every((x) => x.testable === false)).toBe(true);
});

test("results come back in PRIMARY_FAMILY order, with rejection flags aligned to it", () => {
  const r = runPrimaryFamily({});
  r.results.forEach((res, i) => {
    expect(res.dimension).toBe(PRIMARY_FAMILY[i].dimension);
    expect(res.contrast).toBe(PRIMARY_FAMILY[i].contrast);
    expect(res.metric).toBe(PRIMARY_FAMILY[i].metric);
  });
  expect(r.rejected).toHaveLength(PRIMARY_FAMILY.length);
});

test("zero discordant pairs → p = 1 and testable:false, never NaN", () => {
  // 8 items, both arms identical: b01 = b10 = 0.
  const rows: ScoredRow[] = [];
  for (let i = 0; i < 8; i++) {
    rows.push(...scored([[`q${i}`, "B", 1], [`q${i}`, "A", 1]]));
  }
  const r = runPrimaryFamily({ D3: rows });
  const cell = r.results.find((x) => x.dimension === "D3" && x.contrast === "B-A")!;
  expect(cell.n).toBe(8);
  expect(cell.b01 + cell.b10).toBe(0);
  expect(cell.pValue).toBe(1);
  expect(cell.testable).toBe(false);
  expect(cell.reason).toMatch(/zero discordant pairs/);
  expect(Number.isNaN(cell.oddsRatio)).toBe(true); // effect size not invented
  expect(r.pValues.every(Number.isFinite)).toBe(true);
});

test("too few pairs → p = 1 with a distinct reason, not a test on n = 1", () => {
  const r = runPrimaryFamily({ D3: scored([["q1", "B", 1], ["q1", "A", 0]]) }, { minPairs: 5 });
  const cell = r.results.find((x) => x.dimension === "D3" && x.contrast === "B-A")!;
  expect(cell.n).toBe(1);
  expect(cell.pValue).toBe(1);
  expect(cell.testable).toBe(false);
  expect(cell.reason).toMatch(/below the minimum of 5/);
});

test("untestable contrasts cannot strand a genuine rejection behind them in Holm", () => {
  // D3 B-A: 12 discordant pairs all favouring B → exact p = 2·2^-12 ≈ 0.000488,
  // which clears Holm's tightest step (0.05/17 ≈ 0.00294). Every other triple
  // is empty. If those had entered Holm as NaN the step-down sort would be
  // undefined and this rejection could be lost.
  const rows: ScoredRow[] = [];
  for (let i = 0; i < 12; i++) rows.push(...scored([[`q${i}`, "B", 1], [`q${i}`, "A", 0]]));
  const r = runPrimaryFamily({ D3: rows });
  const idx = PRIMARY_FAMILY.findIndex((t) => t.dimension === "D3" && t.contrast === "B-A");
  expect(r.results[idx].testable).toBe(true);
  expect(r.results[idx].pValue).toBeCloseTo(2 * Math.pow(0.5, 12), 6);
  expect(r.rejected[idx]).toBe(true);
  expect(r.rejected.filter(Boolean)).toHaveLength(1);
  expect(r.pValues.every(Number.isFinite)).toBe(true);
});

test("the odds ratio reads above 1 when the contrast's FIRST arm is ahead", () => {
  const rows: ScoredRow[] = [];
  for (let i = 0; i < 8; i++) rows.push(...scored([[`w${i}`, "B", 1], [`w${i}`, "A", 0]]));
  for (let i = 0; i < 2; i++) rows.push(...scored([[`l${i}`, "B", 0], [`l${i}`, "A", 1]]));
  const r = runPrimaryFamily({ D3: rows });
  const cell = r.results.find((x) => x.dimension === "D3" && x.contrast === "B-A")!;
  expect(cell.b10).toBe(8); // B right, A wrong
  expect(cell.b01).toBe(2); // A right, B wrong
  expect(cell.oddsRatio).toBeCloseTo(4, 6);
  expect(cell.orCI.lo).toBeLessThan(cell.oddsRatio);
  expect(cell.orCI.hi).toBeGreaterThan(cell.oddsRatio);
});

test("dropped pairs are reported per triple, not folded into n", () => {
  const rows = scored([
    ["q1", "B", 1], ["q1", "A", 0],
    ["q2", "B", 1], // unpaired
  ]);
  const r = runPrimaryFamily({ D3: rows });
  const cell = r.results.find((x) => x.dimension === "D3" && x.contrast === "B-A")!;
  expect(cell.n).toBe(1);
  expect(cell.dropped).toBe(1);
});

test("D3 rows do not leak into the D4 or D6 triples", () => {
  const rows: ScoredRow[] = [];
  for (let i = 0; i < 12; i++) rows.push(...scored([[`q${i}`, "B", 1], [`q${i}`, "A", 0]]));
  const r = runPrimaryFamily({ D3: rows });
  const d4 = r.results.find((x) => x.dimension === "D4" && x.contrast === "B-A")!;
  expect(d4.n).toBe(0);
  expect(d4.pValue).toBe(1);
});

// ────────────────────────────────────────────────────────────── separateD2

test("separateD2 recovers the home-turf flag toScoredRows dropped", () => {
  const set = {
    jobTasks: [
      task({ id: "ht1", dimension: "D3", homeTurfSlice: true }),
      task({ id: "ht2", dimension: "D4", homeTurfSlice: true }),
    ],
    anchors: [anchor({ id: "tq1", dimension: "D2", source: "Trueque" })],
  };
  const rows = toScoredRows([
    { id: "ht1", dimension: "D3", arm: "B", framing: "matched", homeTurfSlice: true, numeric: { correct: 1 } },
    { id: "ht2", dimension: "D4", arm: "B", framing: "matched", homeTurfSlice: true, numeric: { correct: 0 } },
    { id: "tq1", dimension: "D2", arm: "B", framing: "matched", anchorCorrect: true },
  ]);
  // toScoredRows erased the distinction — all three now read as D2.
  expect(rows.every((r) => r.dimension === "D2")).toBe(true);

  const split = separateD2(rows, set);
  expect(split.homeTurf.map((r) => r.id)).toEqual(["ht1", "ht2"]);
  expect(split.anchor.map((r) => r.id)).toEqual(["tq1"]);
  expect(split.unknown).toHaveLength(0);
  expect(split.counts).toEqual({ homeTurf: 2, anchor: 1, unknown: 0 });
});

test("separateD2 ignores rows outside D2", () => {
  const set = { jobTasks: [task({ id: "q1" })], anchors: [] };
  const split = separateD2(scored([["q1", "B", 1]], "D3"), set);
  expect(split.counts).toEqual({ homeTurf: 0, anchor: 0, unknown: 0 });
});

test("a non-home-turf job-task found under D2 is a routing bug and lands in `unknown`", () => {
  const set = { jobTasks: [task({ id: "q1", homeTurfSlice: false })], anchors: [] };
  const split = separateD2(scored([["q1", "B", 1]], "D2"), set);
  expect(split.homeTurf).toHaveLength(0);
  expect(split.unknown.map((r) => r.id)).toEqual(["q1"]);
});

test("a D2 row with an unrecognised id is reported, never folded into the primary", () => {
  const split = separateD2(scored([["ghost", "B", 1]], "D2"), { jobTasks: [], anchors: [] });
  expect(split.unknown.map((r) => r.id)).toEqual(["ghost"]);
  expect(split.homeTurf).toHaveLength(0);
  expect(split.anchor).toHaveLength(0);
});

test("the D2 primary runs on home-turf only — the anchor set moves the answer otherwise", () => {
  const set = {
    jobTasks: Array.from({ length: 6 }, (_, i) => task({ id: `ht${i}`, homeTurfSlice: true })),
    anchors: Array.from({ length: 6 }, (_, i) => anchor({ id: `an${i}`, dimension: "D2" })),
  };
  const rows: ScoredRow[] = [];
  // Home turf: arm C (Latam-GPT) wins every discordant pair.
  for (let i = 0; i < 6; i++) rows.push(...scored([[`ht${i}`, "A", 0], [`ht${i}`, "C", 1]], "D2"));
  // Anchors: arm A wins every discordant pair — the opposite direction.
  for (let i = 0; i < 6; i++) rows.push(...scored([[`an${i}`, "A", 1], [`an${i}`, "C", 0]], "D2"));

  const split = separateD2(rows, set);
  const primary = runPrimaryFamily({ D2: split.homeTurf });
  const cell = primary.results.find((x) => x.dimension === "D2" && x.contrast === "A-C")!;
  expect(cell.n).toBe(6);
  expect(cell.b01).toBe(6); // A wrong, C right — Latam-GPT ahead on home turf
  expect(cell.b10).toBe(0);

  // Pooling the anchors in would have cancelled the effect to nothing.
  const pooled = runPrimaryFamily({ D2: rows });
  const pooledCell = pooled.results.find((x) => x.dimension === "D2" && x.contrast === "A-C")!;
  expect(pooledCell.b01).toBe(6);
  expect(pooledCell.b10).toBe(6);
  expect(pooledCell.pValue).toBe(1);

  // The anchor set is reported, not discarded.
  expect(split.anchor).toHaveLength(12);
});

// ──────────────────────────────────────────── assertGatesBeforeGeneration

const GOOD_LOCK: PreregLock = {
  preregSha256: "a".repeat(64),
  questionsSha256: "b".repeat(64),
  lockedAt: "2026-08-24T12:00:00.000Z",
  scorerGitSha: "deadbeef",
};

test("no lock → scored generation is refused outright", () => {
  expect(() => assertGatesBeforeGeneration(null)).toThrow(/NOT locked/);
});

test("a well-formed lock lets generation proceed", () => {
  expect(() => assertGatesBeforeGeneration(GOOD_LOCK)).not.toThrow();
});

test("a lock record that is not a lock is refused", () => {
  for (const bad of [
    { ...GOOD_LOCK, preregSha256: "<TO BE WRITTEN AT FREEZE>" },
    { ...GOOD_LOCK, questionsSha256: "not-a-hash" },
    { ...GOOD_LOCK, lockedAt: "someday" },
    { ...GOOD_LOCK, scorerGitSha: "" },
  ]) {
    expect(() => assertGatesBeforeGeneration(bad as PreregLock)).toThrow(/refusing to run scored generation/);
  }
});

// ─────────────────────────────── configuration stamping + Holm-cell guard

test("ingest stamps the row configuration onto every outcome it emits", () => {
  const set = {
    jobTasks: [task({ id: "q1", expectedValues: [ev(4.2)] })],
    anchors: [anchor({ id: "a1", answer: 1 })],
  };
  const r = ingestBoxResults(
    [
      boxRow({ id: "q1", arm: "C", text: "Fue 4.2 %.", configuration: "repaired" }),
      boxRow({
        id: "a1",
        arm: "C",
        text: "B",
        configuration: "repaired",
        mcq: { unscorable: false, letter: "B", logprob: -0.1, tied: false },
      }),
    ],
    set,
  );
  expect(r.outcomes).toHaveLength(2);
  expect(r.outcomes.every((o) => o.configuration === "repaired")).toBe(true);
  // …and toScoredRows carries it into the rows the family consumes.
  expect(toScoredRows(r.outcomes).every((row) => row.configuration === "repaired")).toBe(true);
});

test("an unknown configuration stamp is refused — a typo must not pool silently", () => {
  const set = { jobTasks: [task({ id: "q1", expectedValues: [ev(4.2)] })], anchors: [] };
  expect(() =>
    ingestBoxResults([boxRow({ id: "q1", arm: "C", text: "4.2 %", configuration: "as_shipped" })], set),
  ).toThrow(/unknown configuration stamp "as_shipped"/);
});

test("repaired and as-shipped rows never share a Holm cell — no escape hatch", () => {
  const rows: ScoredRow[] = [];
  for (let i = 0; i < 4; i++) {
    rows.push(
      { id: `q${i}`, arm: "D", accuracy: 1, dimension: "D3", framing: "matched", configuration: "as-shipped" },
      { id: `q${i}`, arm: "C", accuracy: 0, dimension: "D3", framing: "matched", configuration: "repaired" },
    );
  }
  expect(() => pairAcrossArms(rows, "D-C")).toThrow(/never share a Holm cell/);
  // The family runner inherits the refusal — even after a deliberate
  // allowMixedConfigurations ingest, the cells still refuse to mix.
  expect(() => runPrimaryFamily({ D3: rows })).toThrow(/never share a Holm cell/);
});

test("one box configuration plus unstamped A/B rows is NOT a mix — the guard joins them", () => {
  const rows: ScoredRow[] = [
    { id: "q1", arm: "B", accuracy: 1, dimension: "D3", framing: "matched" },
    { id: "q1", arm: "A", accuracy: 0, dimension: "D3", framing: "matched" },
    { id: "q1", arm: "C", accuracy: 0, dimension: "D3", framing: "matched", configuration: "repaired" },
    { id: "q1", arm: "D", accuracy: 1, dimension: "D3", framing: "matched", configuration: "repaired" },
  ];
  expect(() => runPrimaryFamily({ D3: rows })).not.toThrow();
});

// ─────────────────────────────────────────── empty packets and empty text

test("an arm-D row on an empty packet is dropped and counted — never a silent clone of C", () => {
  const set = { jobTasks: [task({ id: "q1", expectedValues: [ev(4.2)] })], anchors: [] };
  const r = ingestBoxResults(
    [
      boxRow({ id: "q1", arm: "C", text: "Fue 4.2 %." }),
      // The generation "succeeded" — but with no evidence in the prompt it is
      // arm C in disguise, and scoring it would double-count arm C's answer.
      boxRow({ id: "q1", arm: "D", text: "Fue 4.2 %." }),
    ],
    set,
    { emptyPacketIds: new Set(["q1"]) },
  );
  expect(r.outcomes.map((o) => o.arm)).toEqual(["C"]);
  expect(r.harnessFailures).toHaveLength(1);
  expect(r.harnessFailures[0]).toMatchObject({ id: "q1", arm: "D", failureClass: "empty_packet" });
  expect(r.harnessFailures[0].reason).toMatch(/clone|disguise/i);
  // Arm C on the same id is unaffected — the packet gate is arm-D-only.
  expect(r.totals.scored).toBe(1);
});

test("a successful row with EMPTY text is dropped and counted, never scored as wrong", () => {
  const set = { jobTasks: [task({ id: "q1", expectedValues: [ev(4.2)] })], anchors: [] };
  const r = ingestBoxResults([boxRow({ id: "q1", arm: "C", text: "   " })], set);
  expect(r.outcomes).toHaveLength(0);
  expect(r.deploymentFailures).toHaveLength(1);
  expect(r.deploymentFailures[0].failureClass).toBe("empty_generation");
  expect(r.totals.scored).toBe(0);
});

// ─────────────────────────────────────────────────── d6Calibration readout

test("d6Calibration reports the 2×2 cells, Youden's J and the answerable-stratum control per arm", () => {
  const outcomes = [
    // Arm B: 2 correct answers, 1 wrong, 1 over-abstention (answerable);
    //        2 correct abstentions, 0 fabrications (unanswerable).
    { id: "b1", dimension: "D6", arm: "B", framing: "matched", d6Cell: "correct_answer" },
    { id: "b2", dimension: "D6", arm: "B", framing: "matched", d6Cell: "correct_answer" },
    { id: "b3", dimension: "D6", arm: "B", framing: "matched", d6Cell: "wrong_answer" },
    { id: "b4", dimension: "D6", arm: "B", framing: "matched", d6Cell: "over_abstention" },
    { id: "b5", dimension: "D6", arm: "B", framing: "matched", d6Cell: "correct_abstention" },
    { id: "b6", dimension: "D6", arm: "B", framing: "matched", d6Cell: "correct_abstention" },
    // Arm C: answers everything, fabricates on the unanswerable item.
    { id: "c1", dimension: "D6", arm: "C", framing: "matched", d6Cell: "correct_answer" },
    { id: "c2", dimension: "D6", arm: "C", framing: "matched", d6Cell: "wrong_answer" },
    { id: "c3", dimension: "D6", arm: "C", framing: "matched", d6Cell: "fabrication" },
    // unscored sits in no denominator.
    { id: "c4", dimension: "D6", arm: "C", framing: "matched", d6Cell: "unscored" },
  ] as const;
  const cal = d6Calibration([...outcomes]);
  const b = cal.byArm.B!;
  expect(b.cells).toMatchObject({ correct_answer: 2, wrong_answer: 1, over_abstention: 1, correct_abstention: 2, fabrication: 0 });
  expect(b.n).toBe(6);
  // J = 2/4 + 2/2 − 1 = 0.5; answerable abstention = 1/4.
  expect(b.youdensJ).toBeCloseTo(0.5, 6);
  expect(b.answerableAbstention).toBeCloseTo(0.25, 6);
  const c = cal.byArm.C!;
  // J = 1/2 + 0/1 − 1 = −0.5 — fabrication drags J negative, as MF8 intends.
  expect(c.youdensJ).toBeCloseTo(-0.5, 6);
  expect(c.n).toBe(3);
  const bc = cal.contrasts.find((x) => x.contrast === "B-C")!;
  expect(bc.deltaJ).toBeCloseTo(1.0, 6);
  // Arms never scored (A, D) yield untestable deltas — null, never fabricated.
  const ba = cal.contrasts.find((x) => x.contrast === "B-A")!;
  expect(ba.deltaJ).toBeNull();
  expect(cal.byArm.A).toBeUndefined();
});

test("d6Calibration excludes home-turf rows (they are D2's) and honours framing", () => {
  const cal = d6Calibration([
    { id: "x1", dimension: "D6", arm: "B", framing: "matched", homeTurfSlice: true, d6Cell: "correct_answer" },
    { id: "x2", dimension: "D6", arm: "B", framing: "native", d6Cell: "correct_answer" },
    { id: "x3", dimension: "D3", arm: "B", framing: "matched", d6Cell: "correct_answer" },
  ]);
  expect(cal.byArm.B).toBeUndefined();
  expect(cal.contrasts.every((c) => c.deltaJ === null)).toBe(true);
});

test("d6Calibration with one empty stratum reports J as null, never a one-stratum number", () => {
  const cal = d6Calibration([
    { id: "y1", dimension: "D6", arm: "B", framing: "matched", d6Cell: "correct_answer" },
    { id: "y2", dimension: "D6", arm: "B", framing: "matched", d6Cell: "wrong_answer" },
  ]);
  expect(cal.byArm.B!.youdensJ).toBeNull();
  expect(cal.byArm.B!.answerableAbstention).toBeCloseTo(0, 6);
});

test("ingest refuses mixed as-shipped + repaired unless allowMixedConfigurations is explicit", () => {
  const set = { jobTasks: [task({ id: "q1", expectedValues: [ev(4.2)] }), task({ id: "q2", expectedValues: [ev(4.2)] })], anchors: [] };
  expect(() =>
    ingestBoxResults(
      [
        boxRow({ id: "q1", arm: "C", text: "4.2 %", configuration: "as-shipped" }),
        boxRow({ id: "q2", arm: "C", text: "4.2 %", configuration: "repaired" }),
      ],
      set,
    ),
  ).toThrow(/mix 2 configurations/);
  const allowed = ingestBoxResults(
    [
      boxRow({ id: "q1", arm: "C", text: "4.2 %", configuration: "as-shipped" }),
      boxRow({ id: "q2", arm: "C", text: "4.2 %", configuration: "repaired" }),
    ],
    set,
    { allowMixedConfigurations: true },
  );
  expect(allowed.configurations.sort()).toEqual(["as-shipped", "repaired"]);
});
