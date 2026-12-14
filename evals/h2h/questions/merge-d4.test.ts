// evals/h2h/questions/merge-d4.test.ts
import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { isReplaceableD4, mergeD4, serialize, DEFAULT_REPLACEMENT } from "./merge-d4.js";
import type { AnchorItem, JobTask, QuestionSet } from "../types.js";

function task(id: string, dimension: JobTask["dimension"], homeTurfSlice = false): JobTask {
  return {
    id,
    dimension,
    audience: dimension === "D4" ? "allocator" : "regulator",
    lang: "es",
    question: `q-${id}`,
    category: "macro",
    homeTurfSlice,
    expectedValues: [],
    mustMention: [],
    expectAbstention: false,
    rubric: ["decision_usefulness"],
  };
}

function anchor(id: string): AnchorItem {
  return {
    id,
    dimension: "D1",
    source: "CohereLabs/Global-MMLU",
    lang: "es",
    question: `anchor-${id}`,
    choices: ["a", "b"],
    answer: 0,
  };
}

/** D4 items deliberately NOT contiguous, and a home-turf D4 among them — the
 *  shape the real seed has. */
function fixture(): QuestionSet {
  return {
    version: "1",
    seed: 20260823,
    anchors: [anchor("a1"), anchor("a2")],
    jobTasks: [
      task("d3-one", "D3"),
      task("d4-old-1", "D4"),
      task("d6-one", "D6"),
      task("ht-d4-keep", "D4", true),
      task("d4-old-2", "D4"),
      task("d3-two", "D3"),
      task("d4-old-3", "D4"),
    ],
  };
}

const NEW = [task("d4-new-1", "D4"), task("d4-new-2", "D4")];

test("replaces only the non-home-turf D4 entries", () => {
  const { set, report } = mergeD4(fixture(), NEW);
  expect(report.removed).toEqual(["d4-old-1", "d4-old-2", "d4-old-3"]);
  expect(report.inserted).toEqual(["d4-new-1", "d4-new-2"]);
  expect(set.jobTasks.map((t) => t.id)).toEqual([
    "d3-one",
    "d4-new-1",
    "d4-new-2",
    "d6-one",
    "ht-d4-keep",
    "d3-two",
  ]);
});

test("a home-turf D4 item survives the merge — it is scored under D2, not D4", () => {
  const { set } = mergeD4(fixture(), NEW);
  const ht = set.jobTasks.find((t) => t.id === "ht-d4-keep");
  expect(ht).toBeDefined();
  expect(ht!.dimension).toBe("D4");
  expect(ht!.homeTurfSlice).toBe(true);
  expect(set.jobTasks.filter((t) => t.dimension === "D4" && !t.homeTurfSlice).length).toBe(2);
});

test("anchors and every non-replaced jobTask are byte-identical after the merge", () => {
  const before = fixture();
  const { set: after } = mergeD4(before, NEW);

  expect(JSON.stringify(after.anchors)).toBe(JSON.stringify(before.anchors));
  expect(after.version).toBe(before.version);
  expect(after.seed).toBe(before.seed);

  for (const t of before.jobTasks) {
    if (isReplaceableD4(t)) continue;
    const match = after.jobTasks.find((x) => x.id === t.id);
    expect(match).toBeDefined();
    // Byte-identical serialisation, not merely deep-equal: key order counts.
    expect(JSON.stringify(match)).toBe(JSON.stringify(t));
  }
});

test("merging changes no byte of the file outside the D4 span", () => {
  const before = fixture();
  const { set: after } = mergeD4(before, NEW);
  // Everything except jobTasks must serialise identically.
  const strip = (s: QuestionSet) => serialize({ ...s, jobTasks: [] });
  expect(strip(after)).toBe(strip(before));
});

test("refuses a replacement entry that is not non-home-turf D4", () => {
  expect(() => mergeD4(fixture(), [task("d3-sneak", "D3")])).toThrow(/not non-home-turf D4/);
  expect(() => mergeD4(fixture(), [task("ht-sneak", "D4", true)])).toThrow(/not non-home-turf D4/);
});

test("refuses a replacement id that collides with a preserved item", () => {
  expect(() => mergeD4(fixture(), [task("ht-d4-keep", "D4")])).toThrow(/collides with a preserved/);
});

test("refuses duplicate ids inside the replacement set", () => {
  expect(() => mergeD4(fixture(), [task("d4-new-1", "D4"), task("d4-new-1", "D4")])).toThrow(
    /duplicate replacement id/,
  );
});

test("refuses to run twice — a second merge would append a duplicate set", () => {
  const { set } = mergeD4(fixture(), NEW);
  expect(() => mergeD4({ ...set, jobTasks: set.jobTasks.filter((t) => t.dimension !== "D4" || t.homeTurfSlice) }, NEW))
    .toThrow(/no non-home-turf D4 entries to replace/);
});

test("serialize reproduces seed.json's one-space indent and no trailing newline", () => {
  const out = serialize(fixture());
  expect(out.startsWith('{\n "version": "1",\n')).toBe(true);
  expect(out.endsWith("\n")).toBe(false);
});

// ───────────────────────────────── the real replacement file

test("the re-authored D4 file is 30 non-home-turf D4 allocator items", async () => {
  const items = JSON.parse(await readFile(DEFAULT_REPLACEMENT, "utf8")) as JobTask[];
  expect(items.length).toBe(30);
  expect(new Set(items.map((t) => t.id)).size).toBe(30);
  for (const t of items) {
    expect(isReplaceableD4(t)).toBe(true);
    expect(t.audience).toBe("allocator");
    expect(t.expectAbstention).toBe(false);
    expect(t.expectedValues.length).toBe(1);
  }
});

test("R3 quotas: <=6 items per country and ES 60 / PT 20 / EN 20", async () => {
  const items = JSON.parse(await readFile(DEFAULT_REPLACEMENT, "utf8")) as JobTask[];
  const perCountry = new Map<string, number>();
  for (const t of items) {
    const iso = t.id.split("-")[2];
    perCountry.set(iso, (perCountry.get(iso) ?? 0) + 1);
  }
  for (const [iso, n] of perCountry) expect({ iso, n }).toEqual({ iso, n: Math.min(n, 6) });
  const lang = (l: string) => items.filter((t) => t.lang === l).length;
  expect(lang("es")).toBe(18);
  expect(lang("pt")).toBe(6);
  expect(lang("en")).toBe(6);
});

test("every re-authored tolerance still obeys the pre-registered mechanical rule", async () => {
  const items = JSON.parse(await readFile(DEFAULT_REPLACEMENT, "utf8")) as JobTask[];
  for (const t of items) {
    for (const ev of t.expectedValues) {
      const expected = Math.max(ev.primarySource.publishedPrecision, Math.abs(ev.value) / 100);
      expect(Math.abs(ev.tolerance - expected)).toBeLessThanOrEqual(Math.max(expected, 1) * 1e-9);
    }
  }
});

/** A1 — prose-rounding admissibility. The mechanical band must be at least as
 *  wide as the rounding a professional answer applies: half a point for a
 *  percentage, half a hundred for a four-figure monetary level. This is the
 *  rule whose violation made the rejected set unanswerable; it is enforced
 *  here on item CONTENT, leaving the tolerance rule itself untouched. */
test("A1: every expected value's tolerance admits the natural prose rounding", async () => {
  const items = JSON.parse(await readFile(DEFAULT_REPLACEMENT, "utf8")) as JobTask[];
  for (const t of items) {
    for (const ev of t.expectedValues) {
      const isPercent = /%/.test(ev.unit);
      const halfWidth = isPercent ? 0.5 : 50;
      expect({ id: t.id, ok: ev.tolerance >= halfWidth }).toEqual({ id: t.id, ok: true });
    }
  }
});

/** A2 — representability. `materialFigures` never emits a bare integer below
 *  1000 without a percent sign, and discards a bare four-digit number in
 *  1900–2099 as a year, so a monetary level outside these bounds could not be
 *  matched however correct the answer was. */
test("A2: every monetary level is >= 1000 and outside the year-shaped range", async () => {
  const items = JSON.parse(await readFile(DEFAULT_REPLACEMENT, "utf8")) as JobTask[];
  for (const t of items) {
    for (const ev of t.expectedValues) {
      if (/%/.test(ev.unit)) continue;
      expect({ id: t.id, v: ev.value >= 1000 && !(ev.value >= 1900 && ev.value < 2099) }).toEqual({
        id: t.id,
        v: true,
      });
    }
  }
});

test("R2: no item names a corpus-internal identifier", async () => {
  const items = JSON.parse(await readFile(DEFAULT_REPLACEMENT, "utf8")) as JobTask[];
  for (const t of items) {
    // Citation ids, dataset slugs and cite tokens are the corpus-only shapes.
    expect(t.question).not.toMatch(/\[\[cite:|citation_id|corpusCitationId/i);
    expect(t.question).not.toContain(t.expectedValues[0]!.corpusCitationId);
    expect(t.question).not.toMatch(/\bfuturos\b/i);
  }
});

test("every expected value carries a real primary source and a resolved corpus citation", async () => {
  const items = JSON.parse(await readFile(DEFAULT_REPLACEMENT, "utf8")) as JobTask[];
  const cites = new Set(
    (JSON.parse(await readFile("public/data/citations.json", "utf8")) as { id: string }[]).map(
      (c) => c.id,
    ),
  );
  for (const t of items) {
    const ev = t.expectedValues[0]!;
    expect(ev.primarySource.publisher.length).toBeGreaterThan(0);
    expect(ev.primarySource.seriesId.length).toBeGreaterThan(0);
    expect(ev.primarySource.url).toMatch(/^https:\/\//);
    expect(ev.primarySource.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(ev.corpusAgrees).toBe(true);
    expect(["official", "staff-estimate", "contested"]).toContain(ev.groundTruthClass);
    expect({ id: t.id, known: cites.has(ev.corpusCitationId) }).toEqual({ id: t.id, known: true });
  }
});
