// R1 pilot — tests.
//
// Three things here are load-bearing beyond ordinary correctness:
//   1. the draw is reproducible from the seed ALONE (a draw nobody can redo is
//      not a pre-registered draw);
//   2. an unscorable item is dropped from the DENOMINATOR, never zero-filled —
//      asserted on the arithmetic, not on a flag;
//   3. the ≥0.40 floor is exact at the boundary, and BOTH dimensions must clear
//      it before R1 passes.

import { expect, test } from "bun:test";
import {
  R1_CLEAR,
  R1_DEFAULT_SEED,
  R1_FLOOR,
  R1_RETRY_CAP,
  R1_SCHEMA,
  R1WindowClosed,
  assertFreeTextRows,
  assertR1PreLockWindow,
  bandFor,
  classifyFailure,
  mcqMarkersOn,
  buildArtifact,
  computeVerdict,
  countryOf,
  dimensionSeed,
  estimateCost,
  mulberry32,
  parseArgs,
  requireProvider,
  rescoreArtifact,
  resolveProvider,
  runPilot,
  sampleR1Items,
  seededShuffle,
  verdictForDimension,
  type R1ItemRecord,
  type R1Sample,
} from "./r1-pilot.js";
import type { ArmResult, RunArmOpts } from "./arms/ab.js";
import type { ExpectedValue, JobTask, Lang } from "./types.js";

// ───────────────────────────────────────────────────────────────── fixtures

const SOURCE: ExpectedValue["primarySource"] = {
  publisher: "World Bank",
  seriesId: "SP.DYN.LE00.IN",
  url: "https://api.worldbank.org/x",
  retrievedAt: "2026-08-01T00:00:00.000Z",
  publishedPrecision: 0.1,
};

function expectedValue(value: number): ExpectedValue {
  return {
    value,
    unit: "percent",
    year: 2024,
    primarySource: SOURCE,
    corpusCitationId: "cit-1",
    corpusAgrees: true,
    groundTruthClass: "official",
    tolerance: 0.1,
  };
}

/** Build a job-task field by field. Deliberately NOT a spread of a base object:
 *  a fixture built by spreading can make a test pass on the base's own values
 *  rather than on the ones the test cares about. */
function task(
  id: string,
  dimension: "D3" | "D4",
  lang: Lang,
  opts: { value?: number } = {},
): JobTask {
  return {
    id,
    dimension,
    audience: dimension === "D3" ? "regulator" : "allocator",
    lang,
    question: `question for ${id}`,
    category: "regulation",
    homeTurfSlice: false,
    expectedValues: opts.value === undefined ? [] : [expectedValue(opts.value)],
    mustMention: [],
    expectAbstention: false,
    rubric: [],
  };
}

const COUNTRIES = [
  "arg", "bol", "bra", "chl", "col", "cri", "dom", "ecu", "gtm", "hnd",
  "jam", "mex", "nic", "pan", "per", "pry", "slv", "tto", "ury", "ven",
];
const LANGS: Lang[] = ["es", "es", "es", "pt", "en"];

/** 20 D3 + 20 D4 items, every one scorable, spread over 20 countries and three
 *  languages — a pool big enough that two seeds can genuinely disagree. */
function pool(): JobTask[] {
  const out: JobTask[] = [];
  COUNTRIES.forEach((c, i) => {
    out.push(task(`d3-reg-${c}-${String(i + 1).padStart(3, "0")}`, "D3", LANGS[i % LANGS.length], { value: 10 + i }));
    out.push(task(`d4-alloc-${c}-${String(i + 101)}`, "D4", LANGS[(i + 2) % LANGS.length], { value: 50 + i }));
  });
  return out;
}

function record(
  id: string,
  dimension: "D3" | "D4",
  correct: 0 | 1 | null,
  dropReason: R1ItemRecord["dropReason"] = null,
): R1ItemRecord {
  return { id, dimension, lang: "es", country: countryOf(id), correct, dropReason };
}

// ───────────────────────────────────────────────────────────────── the PRNG

test("mulberry32 is deterministic, and different seeds diverge immediately", () => {
  const a = mulberry32(20260823);
  const b = mulberry32(20260823);
  const c = mulberry32(20260824);
  const seqA = [a(), a(), a(), a(), a()];
  const seqB = [b(), b(), b(), b(), b()];
  const seqC = [c(), c(), c(), c(), c()];
  expect(seqA).toEqual(seqB);
  expect(seqA).not.toEqual(seqC);
  for (const v of seqA) {
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(1);
  }
});

test("seededShuffle permutes without losing, duplicating or mutating", () => {
  const input = Object.freeze(["a", "b", "c", "d", "e", "f", "g", "h"]);
  const out = seededShuffle(input, 7);
  expect([...out].sort()).toEqual([...input].sort());
  expect(input).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
  expect(out).toEqual(seededShuffle(input, 7));
  expect(out).not.toEqual(seededShuffle(input, 8));
});

test("dimensionSeed makes D3 and D4 independent draws from one run seed", () => {
  expect(dimensionSeed(20260823, "D3")).toBe(dimensionSeed(20260823, "D3"));
  expect(dimensionSeed(20260823, "D3")).not.toBe(dimensionSeed(20260823, "D4"));
  expect(dimensionSeed(20260823, "D3")).not.toBe(dimensionSeed(20260824, "D3"));
});

test("countryOf reads the ISO3 before the ordinal, on both id conventions", () => {
  expect(countryOf("d3-reg-bra-001")).toBe("bra");
  expect(countryOf("ht-d4-bra-019")).toBe("bra");
  expect(countryOf("d4-alloc-dom-009")).toBe("dom");
  // No ISO3 segment → the id is its own country, so spread logic never merges
  // two unrelated items under a wrong slug.
  expect(countryOf("weird")).toBe("weird");
});

// ───────────────────────────────────────────────────────────────── sampling

test("the same seed always yields exactly the same 20 ids: 10 D3 + 10 D4", () => {
  const first = sampleR1Items({ jobTasks: pool() }, 20260823);
  const second = sampleR1Items({ jobTasks: pool() }, 20260823);

  expect(first.items).toHaveLength(20);
  expect(first.byDimension.D3).toHaveLength(10);
  expect(first.byDimension.D4).toHaveLength(10);
  expect(first.byDimension.D3.every((t) => t.dimension === "D3")).toBe(true);
  expect(first.byDimension.D4.every((t) => t.dimension === "D4")).toBe(true);
  expect(new Set(first.items.map((t) => t.id)).size).toBe(20);
  expect(second.items.map((t) => t.id)).toEqual(first.items.map((t) => t.id));
});

test("a different seed yields a different sample", () => {
  const a = sampleR1Items({ jobTasks: pool() }, 20260823).items.map((t) => t.id);
  const b = sampleR1Items({ jobTasks: pool() }, 20260824).items.map((t) => t.id);
  expect(b).toHaveLength(20);
  expect(b).not.toEqual(a);
});

test("the draw depends on ids and seed only — not on row order in the file", () => {
  const forward = sampleR1Items({ jobTasks: pool() }, 20260823).items.map((t) => t.id);
  const reversed = sampleR1Items({ jobTasks: pool().reverse() }, 20260823).items.map((t) => t.id);
  expect(reversed).toEqual(forward);
});

test("the draw spreads across countries and covers every language in the pool", () => {
  const s = sampleR1Items({ jobTasks: pool() }, 20260823);
  for (const dim of ["D3", "D4"] as const) {
    const picked = s.byDimension[dim];
    // 20-country pool, 10 picks → the country-preference pass must find 10
    // distinct jurisdictions, never cluster.
    expect(new Set(picked.map((t) => countryOf(t.id))).size).toBe(10);
    // Round-robin over language groups: all three languages present in the
    // pool must appear before any of them is exhausted.
    expect(new Set(picked.map((t) => t.lang))).toEqual(new Set(["es", "pt", "en"]));
  }
});

test('poolRule "scorable" draws only expectedValue-bearing items; "all" does not', () => {
  const mixed: JobTask[] = [];
  COUNTRIES.forEach((c, i) => {
    // 10 scorable + 10 unscorable per dimension.
    const scorable = i < 10;
    mixed.push(task(`d3-reg-${c}-${String(i + 1).padStart(3, "0")}`, "D3", LANGS[i % LANGS.length], scorable ? { value: i } : {}));
    mixed.push(task(`d4-alloc-${c}-${String(i + 101)}`, "D4", LANGS[i % LANGS.length], scorable ? { value: i } : {}));
  });

  const scorableDraw = sampleR1Items({ jobTasks: mixed }, 20260823, { poolRule: "scorable" });
  expect(scorableDraw.poolSizes.D3).toBe(10);
  expect(scorableDraw.items.every((t) => t.expectedValues.length === 1)).toBe(true);

  const allDraw = sampleR1Items({ jobTasks: mixed }, 20260823, { poolRule: "all" });
  expect(allDraw.poolSizes.D3).toBe(20);
  expect(allDraw.items.some((t) => t.expectedValues.length === 0)).toBe(true);
});

test("a pool too small to fill the quota is refused, never silently shortened", () => {
  const thin = [
    ...COUNTRIES.slice(0, 4).map((c, i) => task(`d3-reg-${c}-00${i}`, "D3", "es", { value: i })),
    ...COUNTRIES.map((c, i) => task(`d4-alloc-${c}-1${i}`, "D4", "es", { value: i })),
  ];
  expect(() => sampleR1Items({ jobTasks: thin }, R1_DEFAULT_SEED)).toThrow(/D3 pool holds 4/);
});

test("a non-integer seed is refused — an unrecordable seed is an unreproducible draw", () => {
  expect(() => sampleR1Items({ jobTasks: pool() }, 1.5)).toThrow(/seed must be an integer/);
});

// ───────────────────────────────── the MCQ contract (box/runner.mjs 5fce2acd5)

/** Attach the box payload's row fields to a JobTask, which types.ts does not
 *  declare — exactly what a future seed.json edit would do. */
function withRowFields(t: JobTask, fields: Record<string, unknown>): JobTask {
  return Object.assign(t, fields) as JobTask;
}

test("an ABSENT `type` is free-text — R1 does not require the box payload's field", () => {
  const t = task("d3-reg-arg-001", "D3", "es", { value: 1 });
  expect((t as JobTask & { type?: unknown }).type).toBeUndefined();
  expect(mcqMarkersOn(t)).toEqual([]);
  // And the shipped set, which carries no `type` on any of its 160 rows, still
  // samples — the contract governs the box payload, not this QuestionSet.
  expect(() => sampleR1Items({ jobTasks: pool() }, R1_DEFAULT_SEED)).not.toThrow();
});

test('an explicit `type: "open"` is free-text', () => {
  const t = withRowFields(task("d3-reg-arg-001", "D3", "es", { value: 1 }), { type: "open" });
  expect(mcqMarkersOn(t)).toEqual([]);
});

test("an MCQ row in D3/D4 is REFUSED, never silently drawn and scored as free text", () => {
  const rows = pool();
  const victim = rows.find((t) => t.dimension === "D3")!;
  withRowFields(victim, { type: "mcq", choices: 4 });

  expect(mcqMarkersOn(victim)).toEqual(['type="mcq"', "carries `choices`"]);
  const attempt = () => sampleR1Items({ jobTasks: rows }, R1_DEFAULT_SEED);
  expect(attempt).toThrow(/multiple-choice, not free-text/);
  expect(attempt).toThrow(victim.id);
  expect(attempt).toThrow(/§P.5.1/);
});

test("an MCQ smuggled in WITHOUT the type tag is still caught by its options", () => {
  const bare = withRowFields(task("d4-alloc-arg-001", "D4", "es", { value: 1 }), { optionLetters: ["A", "B"] });
  expect(mcqMarkersOn(bare)).toEqual(["carries `optionLetters`"]);
  expect(() => assertFreeTextRows([bare], "D4")).toThrow(/carries `optionLetters`/);
});

test("the check covers the whole dimension, not only the drawable pool", () => {
  const rows = pool();
  // Make it ineligible under the default "scorable" pool rule, so it could
  // never be drawn — it must STILL be refused.
  const victim = rows.find((t) => t.dimension === "D4")!;
  victim.expectedValues = [];
  withRowFields(victim, { type: "mcq", choices: 3 });
  expect(() => sampleR1Items({ jobTasks: rows }, R1_DEFAULT_SEED)).toThrow(victim.id);
});

test("the shipped seed.json carries no MCQ row in D3 or D4", async () => {
  const set = await Bun.file(new URL("./questions/seed.json", import.meta.url)).json();
  const jobTasks = set.jobTasks as JobTask[];
  const d34 = jobTasks.filter((t) => t.dimension === "D3" || t.dimension === "D4");
  expect(d34.length).toBeGreaterThan(100);
  expect(d34.flatMap((t) => mcqMarkersOn(t))).toEqual([]);
  // Anchors are the MCQ carrier. They live under D1/D2 only, and the R1
  // sampler — which draws from `jobTasks` alone — can never reach them, so a
  // populated anchor set cannot put an MCQ into the D3/D4 difficulty pilot.
  const anchors = set.anchors as { id: string; dimension: string }[];
  expect(anchors.every((a) => a.dimension === "D1" || a.dimension === "D2")).toBe(true);
  const anchorIds = new Set(anchors.map((a) => a.id));
  const drawn = sampleR1Items({ jobTasks }, R1_DEFAULT_SEED);
  expect(drawn.items.some((t) => anchorIds.has(t.id))).toBe(false);
});

// ──────────────────────────────────── the drop rule: null ≠ 0 in the denominator

test("null scores are dropped from the denominator, not counted as wrong", () => {
  // 10 sampled: 3 correct, 3 wrong, 4 unscorable.
  const rows: R1ItemRecord[] = [
    record("d3-reg-arg-001", "D3", 1),
    record("d3-reg-bol-002", "D3", 1),
    record("d3-reg-bra-003", "D3", 1),
    record("d3-reg-chl-004", "D3", 0),
    record("d3-reg-col-005", "D3", 0),
    record("d3-reg-cri-006", "D3", 0),
    record("d3-reg-dom-007", "D3", null, "no-expected-value"),
    record("d3-reg-ecu-008", "D3", null, "no-expected-value"),
    record("d3-reg-gtm-009", "D3", null, "generation-error"),
    record("d3-reg-hnd-010", "D3", null, "generation-error"),
  ];
  const v = verdictForDimension(rows, "D3");

  expect(v.sampled).toBe(10);
  expect(v.scorable).toBe(6);
  expect(v.correct).toBe(3);
  expect(v.dropped).toBe(4);
  expect(v.dropsByReason).toEqual({ "no-expected-value": 2, "generation-error": 2 });
  // The arithmetic, stated directly: 3/6, NOT 3/10.
  expect(v.rate).toBe(0.5);
  expect(v.rate).not.toBe(0.3);
  // And the drop rule is what moves the band: zero-filling would give
  // 0.30 < 0.40 and FAIL a dimension that actually sits in the middle band.
  expect(v.band).toBe("INCONCLUSIVE");
  expect(bandFor(0.3)).toBe("FAIL");
});

test("a dimension with nothing scorable reports rate null and is INCONCLUSIVE, not FAIL", () => {
  const rows = [
    record("d4-alloc-arg-001", "D4", null, "generation-error"),
    record("d4-alloc-bol-002", "D4", null, "generation-error"),
  ];
  const v = verdictForDimension(rows, "D4");
  expect(v.scorable).toBe(0);
  // Not 0 — an unmeasured rate is undefined, and printing 0 would read as a
  // measured failure.
  expect(v.rate).toBeNull();
  // FAIL's consequence is "re-author the items", but a dimension where every
  // call errored says nothing about item difficulty. Not cleared either way.
  expect(v.band).toBe("INCONCLUSIVE");
  expect(v.reason).toMatch(/nothing about item difficulty was measured/);
  expect(computeVerdict(rows).band).not.toBe("CLEAR");
});

// ────────────────────────────────────────────────────── the ≥0.40 floor boundary

function dimensionRows(dimension: "D3" | "D4", correct: number, wrong: number): R1ItemRecord[] {
  const rows: R1ItemRecord[] = [];
  for (let i = 0; i < correct; i++) rows.push(record(`${dimension.toLowerCase()}-x-arg-c${i}`, dimension, 1));
  for (let i = 0; i < wrong; i++) rows.push(record(`${dimension.toLowerCase()}-x-bra-w${i}`, dimension, 0));
  return rows;
}

test("EXACTLY 0.40 is INCONCLUSIVE — the lower band edge is inclusive", () => {
  const v = verdictForDimension(dimensionRows("D3", 4, 6), "D3");
  expect(R1_FLOOR).toBe(0.4);
  expect(v.rate).toBe(0.4);
  expect(v.band).toBe("INCONCLUSIVE");
  // This is exactly the case the boolean got wrong: 4/10 used to report PASS.
  expect(bandFor(0.4)).toBe("INCONCLUSIVE");
});

test("EXACTLY 0.50 is INCONCLUSIVE — the upper band edge is inclusive too", () => {
  const v = verdictForDimension(dimensionRows("D3", 5, 5), "D3");
  expect(R1_CLEAR).toBe(0.5);
  expect(v.rate).toBe(0.5);
  expect(v.band).toBe("INCONCLUSIVE");
  expect(bandFor(0.5)).toBe("INCONCLUSIVE");
});

test("just above 0.50 is CLEAR", () => {
  // 6/11 ≈ 0.5455 — the smallest denominator that lands just over the edge.
  const v = verdictForDimension(dimensionRows("D3", 6, 5), "D3");
  expect(v.rate! > R1_CLEAR).toBe(true);
  expect(v.rate! - R1_CLEAR).toBeLessThan(0.05);
  expect(v.band).toBe("CLEAR");
  expect(bandFor(0.500001)).toBe("CLEAR");
});

test("just below 0.40 is FAIL", () => {
  // 3/8 = 0.375 — the closest sub-floor rate a small denominator allows.
  const v = verdictForDimension(dimensionRows("D3", 3, 5), "D3");
  expect(v.rate).toBe(0.375);
  expect(v.band).toBe("FAIL");
  expect(bandFor(0.399999)).toBe("FAIL");
});

test("the band edges hold on rates that are not exactly representable in binary", () => {
  // 2/5 = 0.4 exactly in binary; 4/10 is not. Both must be INCONCLUSIVE.
  expect(verdictForDimension(dimensionRows("D3", 2, 3), "D3").band).toBe("INCONCLUSIVE");
  expect(verdictForDimension(dimensionRows("D3", 4, 6), "D3").band).toBe("INCONCLUSIVE");
  // 1/2 vs 5/10 for the upper edge.
  expect(verdictForDimension(dimensionRows("D3", 1, 1), "D3").band).toBe("INCONCLUSIVE");
  expect(verdictForDimension(dimensionRows("D3", 5, 5), "D3").band).toBe("INCONCLUSIVE");
});

// ────────────────────────────────────────────────────────────── the R1 verdict

test("R1 is CLEAR only when BOTH dimensions exceed 0.50", () => {
  const both = computeVerdict([...dimensionRows("D3", 6, 4), ...dimensionRows("D4", 7, 3)]);
  expect(both.dimensions.map((d) => d.band)).toEqual(["CLEAR", "CLEAR"]);
  expect(both.band).toBe("CLEAR");
  expect(both.action).toMatch(/cleared for the lock/);
});

test("one CLEAR dimension plus one INCONCLUSIVE dimension is NOT clear overall", () => {
  const v = computeVerdict([...dimensionRows("D3", 4, 6), ...dimensionRows("D4", 8, 2)]);
  expect(v.dimensions.find((d) => d.dimension === "D3")!.band).toBe("INCONCLUSIVE");
  expect(v.dimensions.find((d) => d.dimension === "D4")!.band).toBe("CLEAR");
  expect(v.band).toBe("INCONCLUSIVE");
  expect(v.band).not.toBe("CLEAR");
  expect(v.action).toMatch(/D3/);
  expect(v.action).toMatch(/matched\s+framing/);
  // A CLEAR dimension is never named as needing work.
  expect(v.action).not.toMatch(/D4/);
});

test("the overall band is the WORST dimension: FAIL beats INCONCLUSIVE", () => {
  const v = computeVerdict([...dimensionRows("D3", 4, 6), ...dimensionRows("D4", 2, 8)]);
  expect(v.dimensions.map((d) => d.band)).toEqual(["INCONCLUSIVE", "FAIL"]);
  expect(v.band).toBe("FAIL");
  expect(v.action).toMatch(/RE-AUTHORED/);
  // Both are reported: D4 must be re-authored, D3 is merely not cleared.
  expect(v.action).toMatch(/D4 is below/);
  expect(v.action).toMatch(/D3 lands/);
});

test("R1 FAILS when only D3 clears — the symmetric case", () => {
  const v = computeVerdict([...dimensionRows("D3", 9, 1), ...dimensionRows("D4", 3, 7)]);
  expect(v.band).toBe("FAIL");
  expect(v.action).toMatch(/D4/);
  expect(v.action).not.toMatch(/D3/);
});

test("the verdict carries the band edges so a reader needs no other file", () => {
  const v = computeVerdict(dimensionRows("D3", 4, 6));
  expect(v.bands).toEqual({ failBelow: 0.4, clearAbove: 0.5 });
});

// ──────────────────────────────────────────────── the pre-lock window boundary

const FROZEN_LINE = "`questions.json` SHA-256 = `" + "a".repeat(64) + "`";
const PLACEHOLDER_LINE = "`questions.json` SHA-256 = `<TO BE WRITTEN AT FREEZE>`";

test("R1 is permitted while §5 still holds the freeze placeholder", () => {
  expect(() => assertR1PreLockWindow(`## 5\n${PLACEHOLDER_LINE}\n`)).not.toThrow();
});

test("R1 is REFUSED once §5 embeds a frozen questions.json hash", () => {
  expect(() => assertR1PreLockWindow(`## 5\n${FROZEN_LINE}\n`)).toThrow(R1WindowClosed);
  expect(() => assertR1PreLockWindow(`## 5\n${FROZEN_LINE}\n`)).toThrow(
    /pre-lock window has closed/,
  );
});

test("the real PREREGISTRATION.md has closed R1's window (questions hash frozen)", async () => {
  const text = await Bun.file(new URL("./prereg/PREREGISTRATION.md", import.meta.url)).text();
  expect(text).toMatch(/questions\.json`?\s+SHA-256\s*=\s*`[0-9a-f]{64}`/);
  expect(() => assertR1PreLockWindow(text)).toThrow(R1WindowClosed);
});

// ───────────────────────────────────────────────────────── provider resolution

const KEYS = [
  "SOVEREIGN_INFERENCE_URL",
  "SOVEREIGN_INFERENCE_KEY",
  "OPENROUTER_API_KEY",
  "ANTHROPIC_API_KEY",
  "CHAT_MODEL",
] as const;

function withEnv(vars: Partial<Record<(typeof KEYS)[number], string>>, fn: () => void): void {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  try {
    for (const k of KEYS) delete process.env[k];
    for (const [k, v] of Object.entries(vars)) process.env[k] = v;
    fn();
  } finally {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k]!;
    }
  }
}

test("with no key configured the provider is null — never guessed as Anthropic", () => {
  withEnv({}, () => {
    expect(resolveProvider()).toBeNull();
    expect(() => requireProvider()).toThrow(/cannot be determined/);
  });
});

test("an OpenRouter key resolves to the OpenRouter provider and its namespaced model", () => {
  withEnv({ OPENROUTER_API_KEY: "sk-or-test" }, () => {
    const p = requireProvider();
    expect(p.id).toBe("openrouter");
    expect(p.model).toBe("anthropic/claude-sonnet-4.6");
    expect(p.sovereign).toBe(false);
  });
});

test("an Anthropic key alone resolves to the direct provider and its bare model id", () => {
  withEnv({ ANTHROPIC_API_KEY: "sk-ant-test" }, () => {
    const p = requireProvider();
    expect(p.id).toBe("anthropic");
    expect(p.model).toBe("claude-sonnet-4-6");
  });
});

test("OpenRouter takes precedence over a direct key, matching production routing", () => {
  withEnv({ OPENROUTER_API_KEY: "sk-or-test", ANTHROPIC_API_KEY: "sk-ant-test" }, () => {
    expect(requireProvider().id).toBe("openrouter");
  });
});

// ──────────────────────────────────────────────────────────────── the live pass

function armResult(text: string): ArmResult {
  return {
    text,
    returnedIds: new Set<string>(),
    sourceValues: new Map<string, number[]>(),
    evidence: "",
    tools: [],
    truncated: false,
    hadDone: true,
  };
}

function fixedSample(items: JobTask[]): R1Sample {
  return {
    seed: 1,
    poolRule: "scorable",
    perDimension: items.filter((t) => t.dimension === "D3").length,
    items,
    byDimension: {
      D3: items.filter((t) => t.dimension === "D3"),
      D4: items.filter((t) => t.dimension === "D4"),
    },
    poolSizes: { D3: 1, D4: 1 },
  };
}

test("runPilot routes every item through ARM A and scores against the expected value", async () => {
  const items = [task("d3-reg-arg-001", "D3", "es", { value: 42 }), task("d4-alloc-bra-002", "D4", "pt", { value: 7 })];
  const seen: RunArmOpts[] = [];
  const records = await runPilot(fixedSample(items), {
    apiKey: "k",
    runArmFn: async (opts) => {
      seen.push(opts);
      // Written as percentages on purpose: `materialFigures` only recognises a
      // percentage, a decimal or a 4+-digit number as a material figure, so a
      // bare "42" would score 0 for a reason that has nothing to do with R1.
      return armResult(opts.question.includes("arg") ? "La cifra es 42,0 %." : "O valor é 99,0 %.");
    },
  });

  expect(seen.map((o) => o.arm)).toEqual(["A", "A"]);
  expect(seen.map((o) => o.question)).toEqual(["question for d3-reg-arg-001", "question for d4-alloc-bra-002"]);
  expect(seen.map((o) => o.lang)).toEqual(["es", "pt"]);
  expect(records.map((r) => r.correct)).toEqual([1, 0]);
  expect(records.map((r) => r.dropReason)).toEqual([null, null]);
  expect(records.map((r) => r.country)).toEqual(["arg", "bra"]);
});

test("a generation error becomes a counted DROP, never a wrong answer", async () => {
  const items = [task("d3-reg-arg-001", "D3", "es", { value: 42 })];
  const records = await runPilot(fixedSample(items), {
    apiKey: "k",
    runArmFn: async () => {
      throw new Error("upstream 529 overloaded");
    },
  });
  expect(records[0].correct).toBeNull();
  expect(records[0].dropReason).toBe("generation-error");
  expect(records[0].error).toContain("529");
  // And it stays out of the denominator.
  expect(verdictForDimension(records, "D3").scorable).toBe(0);
});

test("an item carrying no expectedValue scores null, not 0, even with figures in the answer", async () => {
  const items = [task("d3-reg-arg-001", "D3", "es")];
  const records = await runPilot(fixedSample(items), {
    apiKey: "k",
    runArmFn: async () => armResult("Cubre al 17,5 % de los organismos."),
  });
  expect(records[0].correct).toBeNull();
  expect(records[0].dropReason).toBe("no-expected-value");
  expect(records[0].materialFigures).toBeGreaterThan(0);
});

// ───────────────────────────────────────────── retry policy (prereg §P.4.3.c)

/** Throw the given failures in order, then succeed. */
function flakyArm(failures: unknown[], text = "La cifra es 42,0 %."): {
  fn: RunArmFn;
  calls: () => number;
} {
  let n = 0;
  return {
    calls: () => n,
    fn: async () => {
      const f = failures[n++];
      if (f !== undefined) throw f;
      return armResult(text);
    },
  };
}

function apiError(status: number, message = "boom"): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

test("classifyFailure retries transport failures only", () => {
  // The exact 2026-08-24 drop: a bare timeout with no status.
  expect(classifyFailure(new Error("The operation timed out.")).retryable).toBe(true);
  expect(classifyFailure(apiError(429, "rate limited")).retryable).toBe(true);
  expect(classifyFailure(apiError(500)).retryable).toBe(true);
  expect(classifyFailure(apiError(503)).retryable).toBe(true);
  expect(classifyFailure(Object.assign(new Error("x"), { name: "APIConnectionError" })).retryable).toBe(true);
  expect(classifyFailure(new Error("fetch failed")).retryable).toBe(true);
  expect(classifyFailure(new Error("socket hang up")).retryable).toBe(true);
});

test("classifyFailure never retries prompt_too_long or a non-429 4xx", () => {
  const tooLong = classifyFailure(apiError(400, "prompt is too long: 5000 tokens"));
  expect(tooLong.retryable).toBe(false);
  expect(tooLong.reason).toMatch(/prompt_too_long/);
  // Even without a status, the message alone is enough.
  expect(classifyFailure(new Error("prompt is too long")).retryable).toBe(false);

  for (const status of [400, 401, 403, 404, 422]) {
    const d = classifyFailure(apiError(status));
    expect(d.retryable).toBe(false);
    expect(d.reason).toMatch(/never retried/);
  }
});

test("an unrecognised failure is NOT retried", () => {
  const d = classifyFailure(new Error("TypeError: x is not a function"));
  expect(d.retryable).toBe(false);
  expect(d.reason).toMatch(/unrecognised/);
});

test("a transport failure is retried and the recovered item scores normally", async () => {
  const items = [task("d3-reg-arg-001", "D3", "es", { value: 42 })];
  const slept: number[] = [];
  const arm = flakyArm([new Error("The operation timed out.")]);
  const records = await runPilot(fixedSample(items), {
    apiKey: "k",
    runArmFn: arm.fn,
    sleep: async (ms) => void slept.push(ms),
  });

  expect(arm.calls()).toBe(2);
  expect(slept).toEqual([1000]);
  expect(records[0].correct).toBe(1);
  expect(records[0].dropReason).toBeNull();
  expect(records[0].retries).toEqual({ driver: 1, sdk: null });
});

test("backoff is 1s then 4s and the cap is 2 — three attempts, then dropped", async () => {
  const items = [task("d3-reg-arg-001", "D3", "es", { value: 42 })];
  const slept: number[] = [];
  const arm = flakyArm([
    new Error("The operation timed out."),
    apiError(503),
    new Error("ECONNRESET"),
  ]);
  const records = await runPilot(fixedSample(items), {
    apiKey: "k",
    runArmFn: arm.fn,
    sleep: async (ms) => void slept.push(ms),
  });

  expect(R1_RETRY_CAP).toBe(2);
  expect(slept).toEqual([1000, 4000]);
  // 1 initial attempt + 2 retries = 3. Never a fourth.
  expect(arm.calls()).toBe(3);
  // The drop rule is UNCHANGED: still dropped and counted, never zero-filled.
  expect(records[0].correct).toBeNull();
  expect(records[0].dropReason).toBe("generation-error");
  expect(records[0].retries).toEqual({ driver: 2, sdk: null });
  expect(records[0].error).toMatch(/still failing after 2 retries/);
  expect(verdictForDimension(records, "D3").scorable).toBe(0);
});

test("a non-retryable failure is dropped on the FIRST attempt, with no sleep", async () => {
  const items = [task("d3-reg-arg-001", "D3", "es", { value: 42 })];
  const slept: number[] = [];
  const arm = flakyArm([apiError(400, "prompt is too long")]);
  const records = await runPilot(fixedSample(items), {
    apiKey: "k",
    runArmFn: arm.fn,
    sleep: async (ms) => void slept.push(ms),
  });

  expect(arm.calls()).toBe(1);
  expect(slept).toEqual([]);
  expect(records[0].retries).toEqual({ driver: 0, sdk: null });
  expect(records[0].error).toMatch(/not retried: prompt_too_long/);
});

test("a COMPLETED generation is never retried, however wrong the answer", async () => {
  const items = [task("d3-reg-arg-001", "D3", "es", { value: 42 })];
  const arm = flakyArm([], "El valor es 99,0 %.");
  const records = await runPilot(fixedSample(items), { apiKey: "k", runArmFn: arm.fn });

  expect(arm.calls()).toBe(1);
  expect(records[0].correct).toBe(0);
  expect(records[0].retries).toEqual({ driver: 0, sdk: null });
});

test("retries are reported per LAYER and never summed into one number", async () => {
  const items = [task("d3-reg-arg-001", "D3", "es", { value: 42 })];
  const records = await runPilot(fixedSample(items), {
    apiKey: "k",
    runArmFn: flakyArm([new Error("timed out")]).fn,
    sleep: async () => {},
  });
  // The SDK layer exists (ab.ts sets maxRetries: 2) but exposes no count, so it
  // is null — a single conflated number would misstate both layers.
  expect(records[0].retries!.sdk).toBeNull();
  expect(records[0].retries!.driver).toBe(1);
  expect(typeof records[0].retries!.driver).toBe("number");
});

test("onRetry narrates each retry with its attempt number and delay", async () => {
  const seen: Array<{ attempt: number; delayMs: number }> = [];
  await runPilot(fixedSample([task("d3-reg-arg-001", "D3", "es", { value: 42 })]), {
    apiKey: "k",
    runArmFn: flakyArm([new Error("timed out"), apiError(500)]).fn,
    sleep: async () => {},
    onRetry: ({ attempt, delayMs }) => void seen.push({ attempt, delayMs }),
  });
  expect(seen).toEqual([
    { attempt: 1, delayMs: 1000 },
    { attempt: 2, delayMs: 4000 },
  ]);
});

// ──────────────────────────────────────────────────────────────── CLI + artifact

test("the driver defaults to a dry run at the recorded seed and scorable pool", () => {
  const a = parseArgs([]);
  expect(a.live).toBe(false);
  expect(a.seed).toBe(R1_DEFAULT_SEED);
  expect(a.poolRule).toBe("scorable");
});

test("--live is the only thing that turns on spending", () => {
  expect(parseArgs(["--live"]).live).toBe(true);
  expect(parseArgs(["--seed=1", "--pool=all"]).live).toBe(false);
  expect(parseArgs(["--seed=99"]).seed).toBe(99);
  expect(parseArgs(["--pool=all"]).poolRule).toBe("all");
});

test("bad arguments are refused rather than silently defaulted", () => {
  expect(() => parseArgs(["--pool=maybe"])).toThrow(/--pool must be/);
  expect(() => parseArgs(["--seed=abc"])).toThrow(/--seed must be an integer/);
  expect(() => parseArgs(["--dry-run"])).toThrow(/unknown argument/);
});

test("--rescore is off by default and can never be combined with --live", () => {
  expect(parseArgs([]).rescore).toBe(false);
  expect(parseArgs(["--rescore"]).rescore).toBe(true);
  expect(parseArgs(["--rescore"]).live).toBe(false);
  expect(() => parseArgs(["--live", "--rescore"])).toThrow(/mutually exclusive/);
});

// ────────────────────────────────────────────────────────────────── re-scoring

/** A stored /1 artifact, written by hand rather than by buildArtifact — the
 *  point of the re-score path is reading a record the CURRENT code did not
 *  produce, so generating the fixture from current code would test nothing. */
function storedV1(items: R1ItemRecord[]): Record<string, unknown> {
  return {
    schema: "futuros-h2h-r1-pilot/1",
    preLockExemption: "…",
    seed: 20260823,
    poolRule: "scorable",
    poolSizes: { D3: 28, D4: 17 },
    floor: 0.4,
    arm: "A",
    itemIds: items.map((i) => i.id),
    items,
    verdict: { floor: 0.4, dimensions: [], pass: true, action: "stale" },
    model: "anthropic/claude-sonnet-4.6",
    provider: { id: "openrouter", label: "OpenRouter", sovereign: false },
    generation: { maxTokens: 8192, promptTemplate: "none (verbatim question)" },
    generatedAt: "2026-08-24T15:18:00.422Z",
  };
}

test("re-scoring re-derives the band from stored items and rewrites nothing else", () => {
  const items = [...dimensionRows("D3", 4, 6), ...dimensionRows("D4", 8, 2)];
  const out = rescoreArtifact(storedV1(items), new Date("2026-08-24T18:00:00.000Z"));

  expect(out.schema).toBe("futuros-h2h-r1-pilot/3");
  expect(out.rescoredFrom).toBe("futuros-h2h-r1-pilot/1");
  expect(out.rescoredAt).toBe("2026-08-24T18:00:00.000Z");
  // Generation provenance is never rewritten by a re-score.
  expect(out.generatedAt).toBe("2026-08-24T15:18:00.422Z");
  expect(out.model).toBe("anthropic/claude-sonnet-4.6");
  expect(out.provider.id).toBe("openrouter");
  // The raw per-item scores pass through untouched…
  expect(out.items).toEqual(items);
  expect(out.itemIds).toEqual(items.map((i) => i.id));
  // …and only the verdict changes: the stale `pass: true` is gone.
  expect(out.verdict.dimensions.find((d) => d.dimension === "D3")!.band).toBe("INCONCLUSIVE");
  expect(out.verdict.dimensions.find((d) => d.dimension === "D4")!.band).toBe("CLEAR");
  expect(out.verdict.band).toBe("INCONCLUSIVE");
  expect(out.verdict).not.toHaveProperty("pass");
});

test("re-scoring refuses records it cannot honestly interpret", () => {
  const items = dimensionRows("D3", 4, 6);
  expect(() => rescoreArtifact({ ...storedV1(items), schema: "some-other-thing/9" })).toThrow(
    /unrecognised schema/,
  );
  expect(() => rescoreArtifact({ ...storedV1(items), items: [] })).toThrow(/no per-item results/);
  expect(() => rescoreArtifact({ ...storedV1(items), provider: undefined })).toThrow(
    /unknown provenance/,
  );
  expect(() => rescoreArtifact({ ...storedV1(items), model: undefined })).toThrow(
    /unknown provenance/,
  );
  // A `correct` outside {0,1,null} would silently skew the denominator.
  const bogus = [{ ...items[0], correct: 2 as unknown as 0 }, ...items.slice(1)];
  expect(() => rescoreArtifact({ ...storedV1(items), items: bogus })).toThrow(/only 0, 1 and null/);
});

test("a PRE-POLICY artifact stays readable and is not back-filled with fake retries", () => {
  // /1 and /2 predate §P.4.3.c; their items carry no `retries`.
  const items = [...dimensionRows("D3", 4, 6), ...dimensionRows("D4", 8, 2)];
  expect(items.every((i) => i.retries === undefined)).toBe(true);

  for (const schema of ["futuros-h2h-r1-pilot/1", "futuros-h2h-r1-pilot/2"]) {
    const out = rescoreArtifact({ ...storedV1(items), schema });
    expect(out.schema).toBe("futuros-h2h-r1-pilot/3");
    expect(out.rescoredFrom).toBe(schema);
    // Back-filling `retries: {driver: 0}` would claim the policy ran and found
    // nothing to retry, when it did not exist yet.
    expect(out.items.every((i) => i.retries === undefined)).toBe(true);
    expect(out.retryPolicy.appliedToThisRun).toBe(false);
    // The policy text still ships, so a reader knows what governs future runs.
    expect(out.retryPolicy.cap).toBe(2);
    expect(out.retryPolicy.backoffMs).toEqual([1000, 4000]);
    expect(out.retryPolicy.sdkRetriesObservable).toBe(false);
    expect(out.retryPolicy.sdkNote).toMatch(/NOT OBSERVABLE/);
  }
});

test("a POST-policy artifact reports the policy as applied", () => {
  const items = dimensionRows("D3", 4, 6).map((r, i) =>
    i === 0 ? { ...r, retries: { driver: 2, sdk: null as null } } : { ...r, retries: { driver: 0, sdk: null as null } },
  );
  const out = rescoreArtifact({ ...storedV1(items), schema: R1_SCHEMA });
  expect(out.retryPolicy.appliedToThisRun).toBe(true);
  expect(out.items[0].retries).toEqual({ driver: 2, sdk: null });
});

test("the LIVE artifact on disk re-scores to the banded verdict, with no network", async () => {
  const stored = await Bun.file(new URL("./manifest/r1-pilot-result.json", import.meta.url)).json();
  const out = rescoreArtifact(stored, new Date("2026-08-24T18:00:00.000Z"));

  const d3 = out.verdict.dimensions.find((d) => d.dimension === "D3")!;
  const d4 = out.verdict.dimensions.find((d) => d.dimension === "D4")!;

  // D3: 4 of 10 scorable = exactly 0.40 — the boundary the boolean got wrong.
  expect(d3.scorable).toBe(10);
  expect(d3.correct).toBe(4);
  expect(d3.rate).toBe(0.4);
  expect(d3.band).toBe("INCONCLUSIVE");

  // D4: 2 of 9 — the timed-out call is dropped, not zero-filled. 2/9, not 2/10.
  expect(d4.sampled).toBe(10);
  expect(d4.scorable).toBe(9);
  expect(d4.correct).toBe(2);
  expect(d4.dropped).toBe(1);
  expect(d4.dropsByReason["generation-error"]).toBe(1);
  expect(d4.rate).toBeCloseTo(2 / 9, 12);
  expect(d4.rate).not.toBe(0.2);
  expect(d4.band).toBe("FAIL");

  expect(out.verdict.band).toBe("FAIL");
  expect(out.items).toHaveLength(20);
});

test("the artifact is self-contained: ids, drops, provider, model and the exemption", () => {
  const items = [task("d3-reg-arg-001", "D3", "es", { value: 1 }), task("d4-alloc-bra-002", "D4", "pt", { value: 2 })];
  const sample = fixedSample(items);
  const records = [
    record("d3-reg-arg-001", "D3", 1),
    record("d4-alloc-bra-002", "D4", null, "generation-error"),
  ];
  const verdict = computeVerdict(records);
  const artifact = buildArtifact({
    sample,
    records,
    verdict,
    provider: { id: "openrouter", label: "OpenRouter", model: "anthropic/claude-sonnet-4.6", sovereign: false },
    maxTokens: 8192,
    now: new Date("2026-08-24T12:00:00.000Z"),
  });

  expect(artifact.schema).toBe("futuros-h2h-r1-pilot/3");
  expect(R1_SCHEMA).toBe("futuros-h2h-r1-pilot/3");
  expect(artifact.arm).toBe("A");
  expect(artifact.verdict.band).toBe("INCONCLUSIVE");
  expect(artifact.verdict.bands).toEqual({ failBelow: 0.4, clearAbove: 0.5 });
  expect(artifact.itemIds).toEqual(["d3-reg-arg-001", "d4-alloc-bra-002"]);
  expect(artifact.model).toBe("anthropic/claude-sonnet-4.6");
  expect(artifact.provider.id).toBe("openrouter");
  expect(artifact.generatedAt).toBe("2026-08-24T12:00:00.000Z");
  expect(artifact.preLockExemption).toMatch(/BEFORE the pre-registration lock/);
  // The artifact must be honest about drops without the reader recomputing them.
  expect(artifact.verdict.dimensions.find((d) => d.dimension === "D4")!.dropped).toBe(1);
  expect(artifact.verdict.dimensions.find((d) => d.dimension === "D4")!.scorable).toBe(0);
  // Round-trips through JSON — it is written to disk and read by third parties.
  expect(JSON.parse(JSON.stringify(artifact)).itemIds).toEqual(artifact.itemIds);
});

test("cost is estimated per item and reported as zero on a sovereign endpoint", () => {
  const items = [task("d3-reg-arg-001", "D3", "es", { value: 1 }), task("d4-alloc-bra-002", "D4", "pt", { value: 2 })];
  const billed = estimateCost(items, { id: "anthropic", label: "Anthropic", model: "claude-sonnet-4-6", sovereign: false });
  expect(billed.items).toBe(2);
  expect(billed.outputTokens).toBe(1800);
  expect(billed.usd).toBeGreaterThan(0);

  const free = estimateCost(items, { id: "sovereign", label: "Soberano", model: "local-model", sovereign: true });
  expect(free.usd).toBe(0);
  expect(free.basis).toMatch(/sovereign/);
});

// ────────────────────────────────────────────────── the real set, at the real seed

test("the shipped seed.json yields a full, reproducible, well-spread 20-item pilot", async () => {
  const set = await Bun.file(new URL("./questions/seed.json", import.meta.url)).json();
  const s = sampleR1Items(set, R1_DEFAULT_SEED);

  expect(s.items).toHaveLength(20);
  expect(s.byDimension.D3).toHaveLength(10);
  expect(s.byDimension.D4).toHaveLength(10);
  // Every drawn item must be scorable under the default pool rule, or the R1
  // denominator collapses before a single call is made.
  expect(s.items.every((t) => t.expectedValues.length > 0)).toBe(true);
  expect(sampleR1Items(set, R1_DEFAULT_SEED).items.map((t) => t.id)).toEqual(s.items.map((t) => t.id));
  for (const dim of ["D3", "D4"] as const) {
    // Not 10-of-10: language coverage outranks country spread, and the scorable
    // D3 pt sub-pool is two Brazil items, so covering pt costs one country.
    // ≥8 still pins "spread, not clustered" without pinning the exact set,
    // which moves whenever an item is re-authored.
    expect(new Set(s.byDimension[dim].map((t) => countryOf(t.id))).size).toBeGreaterThanOrEqual(8);
    expect(new Set(s.byDimension[dim].map((t) => t.lang)).size).toBeGreaterThan(1);
  }
  // Every language present in the eligible pool must appear in the draw.
  const d3Langs = new Set(s.byDimension.D3.map((t) => t.lang));
  expect(d3Langs).toEqual(new Set(["es", "pt", "en"]));
});
