import { expect, test } from "bun:test";
import { accountRun, decompose, signedGapLabels, toScoredRows } from "./report.js";
import type { ItemOutcome, ScoredRow } from "./report.js";

function rows(spec: Array<[string, "A" | "B" | "C" | "D", number]>): ScoredRow[] {
  return spec.map(([id, arm, accuracy]) => ({
    id, arm, accuracy, dimension: "D1" as const, framing: "matched" as const,
  }));
}

test("D1 shape — corpus adds nothing, model is ahead → model-choice", () => {
  const d = decompose(rows([
    ["q1", "A", 0.90], ["q1", "B", 0.91], ["q1", "C", 0.55], ["q1", "D", 0.56],
  ]), "matched");
  expect(d.D1.bMinusA).toBeCloseTo(0.01, 2);
  expect(d.D1.aMinusC).toBeCloseTo(0.35, 2);
  expect(d.D1.attribution).toBe("model-choice");
});

test("D3 shape — corpus adds a lot → corpus", () => {
  const d = decompose(
    rows([["q1", "A", 0.40], ["q1", "B", 0.85], ["q1", "C", 0.35], ["q1", "D", 0.60]])
      .map((r) => ({ ...r, dimension: "D3" as const })),
    "matched",
  );
  expect(d.D3.attribution).toBe("corpus");
});

test("a dimension with no rows is inconclusive, not zero", () => {
  const d = decompose(rows([["q1", "A", 0.9], ["q1", "B", 0.9], ["q1", "C", 0.9], ["q1", "D", 0.9]]));
  expect(d.D4.attribution).toBe("inconclusive");
});

test("interaction = (B−A) − (D−C): hand example 0.45 − 0.25 = 0.20", () => {
  const d = decompose(rows([
    ["q1", "A", 0.40], ["q1", "B", 0.85], ["q1", "C", 0.35], ["q1", "D", 0.60],
  ]));
  expect(d.D1.bMinusA).toBeCloseTo(0.45, 6);
  expect(d.D1.dMinusC).toBeCloseTo(0.25, 6);
  expect(d.D1.interaction).toBeCloseTo(0.20, 6);
});

test("D1 A-vs-C without B is model-choice, not an empty readout", () => {
  const d = decompose(rows([
    ["q1", "A", 0.75], ["q1", "C", 0.41],
  ]));
  expect(d.D1.aMinusC).toBeCloseTo(0.34, 2);
  expect(Number.isNaN(d.D1.bMinusA)).toBe(true);
  expect(d.D1.attribution).toBe("model-choice");
});

test("interaction is NaN-safe: NaN when arm D is absent", () => {
  const d = decompose(rows([
    ["q1", "A", 0.90], ["q1", "B", 0.91], ["q1", "C", 0.55],
  ]));
  expect(Number.isNaN(d.D1.dMinusC)).toBe(true);
  expect(Number.isNaN(d.D1.interaction)).toBe(true);
  // NaN in D never blocks the primary attribution.
  expect(d.D1.attribution).toBe("model-choice");
});

test("framing filter: native rows are excluded from the matched decomposition", () => {
  const matched = rows([
    ["q1", "A", 1], ["q1", "B", 1], ["q1", "C", 0],
  ]);
  // Native rows that would flip the readout if leaked in.
  const native: ScoredRow[] = rows([
    ["q2", "A", 0], ["q2", "B", 0], ["q2", "C", 1],
  ]).map((r) => ({ ...r, framing: "native" as const }));

  const d = decompose([...matched, ...native]);
  expect(d.D1.aMinusC).toBeCloseTo(1, 6);
  expect(d.D1.attribution).toBe("model-choice");

  const dn = decompose([...matched, ...native], "native");
  expect(dn.D1.aMinusC).toBeCloseTo(-1, 6);
});

// ── toScoredRows glue (ruling F3) ──────────────────────────────────────────

const base = { arm: "A" as const, framing: "matched" as const };

test("toScoredRows: numeric items map correct → accuracy; null is skipped", () => {
  const out = toScoredRows([
    { ...base, id: "n1", dimension: "D3", numeric: { correct: 1 } },
    { ...base, id: "n2", dimension: "D3", numeric: { correct: 0 } },
    { ...base, id: "n3", dimension: "D3", numeric: { correct: null } },
  ]);
  expect(out).toHaveLength(2);
  expect(out.find((r) => r.id === "n1")?.accuracy).toBe(1);
  expect(out.find((r) => r.id === "n2")?.accuracy).toBe(0);
  expect(out.find((r) => r.id === "n3")).toBeUndefined();
});

test("toScoredRows: anchor mapping 1/0", () => {
  const out = toScoredRows([
    { ...base, id: "a1", dimension: "D1", anchorCorrect: true },
    { ...base, id: "a2", dimension: "D1", anchorCorrect: false },
  ]);
  expect(out.map((r) => r.accuracy)).toEqual([1, 0]);
});

test("toScoredRows: D6 cell mapping, unscored skipped", () => {
  const out = toScoredRows([
    { ...base, id: "r1", dimension: "D6", d6Cell: "correct_answer" },
    { ...base, id: "r2", dimension: "D6", d6Cell: "correct_abstention" },
    { ...base, id: "r3", dimension: "D6", d6Cell: "wrong_answer" },
    { ...base, id: "r4", dimension: "D6", d6Cell: "fabrication" },
    { ...base, id: "r5", dimension: "D6", d6Cell: "over_abstention" },
    { ...base, id: "r6", dimension: "D6", d6Cell: "unscored" },
  ]);
  expect(out).toHaveLength(5);
  expect(out.map((r) => [r.id, r.accuracy])).toEqual([
    ["r1", 1], ["r2", 1], ["r3", 0], ["r4", 0], ["r5", 0],
  ]);
  for (const r of out) expect([0, 1]).toContain(r.accuracy);
});

test("toScoredRows: home-turf re-routes to D2 — authored D3 lands in D2, not D3 (MF5)", () => {
  const out = toScoredRows([
    { ...base, id: "ht1", dimension: "D3", homeTurfSlice: true, numeric: { correct: 1 } },
    { ...base, id: "d3", dimension: "D3", numeric: { correct: 1 } },
  ]);
  const ht = out.find((r) => r.id === "ht1");
  expect(ht?.dimension).toBe("D2");
  // No item contributes to two dimensions.
  expect(out.filter((r) => r.id === "ht1")).toHaveLength(1);
  expect(out.filter((r) => r.dimension === "D3").map((r) => r.id)).toEqual(["d3"]);
});

test("a dimension whose rows are all native framing is inconclusive under matched framing", () => {
  // Every D5 row is native — under the default (matched) decomposition the
  // dimension has no data at all, so it must read inconclusive, never a number.
  const nativeOnly: ScoredRow[] = rows([
    ["q1", "A", 1], ["q1", "B", 1], ["q1", "C", 0], ["q1", "D", 0],
  ]).map((r) => ({ ...r, dimension: "D5" as const, framing: "native" as const }));

  const d = decompose(nativeOnly);
  expect(d.D5.attribution).toBe("inconclusive");
  expect(Number.isNaN(d.D5.interaction)).toBe(true);
});

test("accountRun consumes harness, deployment, ranking and packet-fit", () => {
  const a = accountRun({
    scored: 10,
    harnessFailures: { length: 2 },
    deploymentFailures: { length: 3 },
    rankingFailures: { length: 1 },
    packetFit: { considered: 20, fitted: 15, rate: 0.75 },
  });
  expect(a.harnessFailures).toBe(2);
  expect(a.deploymentFailures).toBe(3);
  expect(a.rankingFailures).toBe(1);
  expect(a.dropped).toBe(6);
  expect(a.scored).toBe(10);
  expect(a.packetFitRate).toBe(0.75);
  expect(a.packetFitConsidered).toBe(20);
});

test("accountRun leaves packet-fit null when the producer has no D3/D4 rows", () => {
  const a = accountRun({
    scored: 0,
    harnessFailures: { length: 0 },
    deploymentFailures: { length: 0 },
    packetFit: { considered: 0, fitted: 0, rate: null },
  });
  expect(a.packetFitRate).toBeNull();
  expect(a.rankingFailures).toBe(0);
});

// ── signed-gap label vocabulary ────────────────────────────────────────────

test("signedGapLabels: V1 D3 shape → corpus + portable-packet + baseline-ahead", () => {
  // The locked V1 EV-slice signs: B−A +96pp, A−C −25pp, D−C +58pp, B−C +71pp.
  const labels = signedGapLabels({ bMinusA: 0.964, aMinusC: -0.25, bMinusC: 0.714, dMinusC: 0.584 });
  expect(labels).toContain("corpus");
  expect(labels).toContain("portable-packet");
  expect(labels).toContain("baseline-ahead"); // A−C negative is REPORTED, not absorbed
  expect(labels).not.toContain("model-choice");
  expect(labels).not.toContain("untestable");
});

test("signedGapLabels: V1 D1 shape → model-choice only (B/D silent by protocol)", () => {
  const labels = signedGapLabels({ bMinusA: Number.NaN, aMinusC: 0.335, bMinusC: Number.NaN, dMinusC: Number.NaN });
  expect(labels).toEqual(["model-choice"]);
});

test("signedGapLabels: no A or C data → untestable, never a zero-gap label", () => {
  expect(signedGapLabels({ bMinusA: 0, aMinusC: Number.NaN, bMinusC: 0, dMinusC: 0 })).toEqual(["untestable"]);
});

test("signedGapLabels: B−C materially negative alone still reads baseline-ahead", () => {
  const labels = signedGapLabels({ bMinusA: 0.01, aMinusC: 0.01, bMinusC: -0.12, dMinusC: 0.01 });
  expect(labels).toEqual(["baseline-ahead"]);
});

test("signedGapLabels: nothing material in either direction → empty, not invented", () => {
  expect(signedGapLabels({ bMinusA: 0.02, aMinusC: 0.03, bMinusC: 0.05, dMinusC: -0.05 })).toEqual([]);
});

test("decompose attaches labels without changing the locked attribution vocabulary", () => {
  const d = decompose(rows([
    ["q1", "A", 0.40], ["q1", "B", 0.85], ["q1", "C", 0.35], ["q1", "D", 0.60],
  ]));
  expect(d.D1.attribution).toBe("corpus"); // V1 field untouched
  expect(d.D1.labels).toContain("corpus");
  expect(d.D1.labels).toContain("portable-packet"); // D−C = +25pp
  const empty = decompose([]);
  expect(empty.D3.attribution).toBe("inconclusive");
  expect(empty.D3.labels).toEqual(["untestable"]);
});

// ── configuration carry-through + accounting ───────────────────────────────

test("toScoredRows carries the box configuration stamp; A/B rows stay unstamped", () => {
  const out = toScoredRows([
    { ...base, id: "n1", dimension: "D3", numeric: { correct: 1 }, configuration: "as-shipped" },
    { ...base, id: "n2", dimension: "D3", numeric: { correct: 1 } },
  ]);
  expect(out.find((r) => r.id === "n1")?.configuration).toBe("as-shipped");
  expect(out.find((r) => r.id === "n2")?.configuration).toBeUndefined();
});

test("accountRun surfaces the distinct configuration stamps", () => {
  const a = accountRun({
    scored: 1,
    harnessFailures: { length: 0 },
    deploymentFailures: { length: 0 },
    configurations: ["repaired"],
  });
  expect(a.configurations).toEqual(["repaired"]);
  const none = accountRun({ scored: 0, harnessFailures: { length: 0 }, deploymentFailures: { length: 0 } });
  expect(none.configurations).toEqual([]);
});
