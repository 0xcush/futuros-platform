/** Orchestration glue — scored answers → the study's statistics.
 *
 *  Everything here is PURE: no network, no live model calls, no file writes.
 *  It is the seam between the raw artifacts (`results-cd.json` from the box,
 *  ItemOutcomes from the scorers) and `stats/inference.ts` + `report.ts`.
 *
 *  Five jobs, in the order a run uses them:
 *
 *    0. {@link assertGatesBeforeGeneration} — the RUNNER MUST call this before
 *       ANY scored generation. Generation without a lock is a protocol
 *       violation (FREEZE-CHECKLIST, prereg §13.1).
 *    1. {@link ingestBoxResults} — `results-cd.json` rows → ItemOutcome[].
 *    2. {@link separateD2} — recover the home-turf / anchor split that
 *       `toScoredRows` erases when it routes home-turf items into D2.
 *    3. {@link pairAcrossArms} — join ScoredRows BY ITEM ID across two arms.
 *    4. {@link runPrimaryFamily} — the 17 pre-registered tests + Holm.
 *    5. {@link d6Calibration} — D6 as Youden's J over the 2×2, not 0/1 accuracy.
 *
 *  The one rule that runs through all of it: **an unscorable row is dropped
 *  and counted, never zero-filled.** Zero-filling a missing answer silently
 *  credits the item to the other arm; a dropped-and-counted row shows up in
 *  the paper as a denominator, which is what an honest study reports.
 */
import type { AnchorItem, Arm, Dimension, Framing, JobTask, QuestionSet } from "./types.js";
import { accountRun, type ItemOutcome, type RunAccounting, type ScoredRow } from "./report.js";
import type { PacketFit } from "./score/packet-fit.js";
import { scoreItem } from "./score/accuracy.js";
import type { McqRank } from "./score/mcq-rank.js";
import {
  answerableAbstentionRate,
  scoreReliability,
  youdensJ,
  type D6Cell,
} from "./score/reliability.js";
import { PRIMARY_FAMILY, holmBonferroni, mcnemarExact } from "./stats/inference.js";
import { assertUnlocked, type PreregLock } from "./prereg/lock.js";

// ───────────────────────────────────────────────────────────── question index

/** The subset of a QuestionSet this module needs. Accepting the structural
 *  shape (rather than QuestionSet itself) keeps fixtures cheap in tests. */
export interface QuestionIndexSource {
  jobTasks: JobTask[];
  anchors: AnchorItem[];
}

export interface QuestionIndex {
  jobTasks: Map<string, JobTask>;
  anchors: Map<string, AnchorItem>;
}

/** Build the id → item lookup both `ingestBoxResults` and `separateD2` join on.
 *  Duplicate ids across the two lists are a broken instrument, not a warning:
 *  the id is the join key for the entire study. */
export function buildQuestionIndex(set: QuestionIndexSource | QuestionSet): QuestionIndex {
  const jobTasks = new Map<string, JobTask>();
  const anchors = new Map<string, AnchorItem>();
  for (const t of set.jobTasks) {
    if (jobTasks.has(t.id)) throw new Error(`buildQuestionIndex: duplicate jobTask id ${t.id}`);
    jobTasks.set(t.id, t);
  }
  for (const a of set.anchors) {
    if (anchors.has(a.id) || jobTasks.has(a.id)) {
      throw new Error(`buildQuestionIndex: duplicate anchor id ${a.id}`);
    }
    anchors.set(a.id, a);
  }
  return { jobTasks, anchors };
}

// ──────────────────────────────────────────────────────── 1. box result ingest

/** One row of `results-cd.json`, exactly as `box/runner.mjs` writes it. */
export interface BoxResultRow {
  id: string;
  arm: Arm;
  framing: Framing;
  text: string;
  /** "stop" | "length" | "unknown" | `error: …` — the checkpoint's own reason. */
  finishReason: string;
  elapsedMs?: number;
  retries: number;
  /** null on a successful generation; "transport" | "prompt_too_long" |
   *  "http_error" (see `box/runner.mjs` classifyFailure) otherwise. */
  failureClass: string | null;
  usage?: { promptTokens: number | null; completionTokens: number | null };
  /** "as-shipped" | "repaired" — stamped so the two runs cannot be conflated. */
  configuration?: string;
  sampling?: Record<string, unknown>;
  /** §P.5.1 ranking for C/D anchors. Absent or unscorable is dropped, never
   *  scored from `text` — the prose path is the A/B rule and must not score C/D. */
  mcq?: McqRank;
}

/** A row that produced no generation, kept out of scoring and counted here. */
export interface DroppedRow {
  id: string;
  arm: Arm;
  framing: Framing;
  failureClass: string;
  reason: string;
}

export interface BoxIngest {
  /** Scorable rows, in ItemOutcome shape, ready for `toScoredRows`. */
  outcomes: ItemOutcome[];
  /** OUR failures: `prompt_too_long` on arm D. The 2,500-token evidence packet
   *  overflowing a 4,096-token served context is a harness design limit, not a
   *  property of the checkpoint — so the row is excluded from arm-D scoring and
   *  reported as a harness failure rate, never as an arm-D wrong answer. */
  harnessFailures: DroppedRow[];
  /** THEIR failures: every other non-null failureClass (and `prompt_too_long`
   *  on arm C, where we send only the question). Excluded from scoring for the
   *  same reason — there is no generation to score — but reported as an
   *  as-shipped deployment failure rate (design spec: "failures counted"). */
  deploymentFailures: DroppedRow[];
  /** C/D anchors whose logprob ranking is missing or all-missing. Generation
   *  may have succeeded (`failureClass: null`); the row is still dropped.
   *  Scoring it from prose would silently apply the A/B rule to C/D. */
  rankingFailures: DroppedRow[];
  /** Rows whose id is in neither jobTasks nor anchors — a broken join. */
  unknownIds: string[];
  /** Distinct `configuration` stamps seen (usually exactly one). */
  configurations: string[];
  totals: {
    rows: number;
    scored: number;
    retries: number;
    promptTokens: number;
    completionTokens: number;
    /** finishReason === "length": the known end-of-turn defect. Scored, not dropped. */
    truncated: number;
  };
}

export interface IngestOptions {
  /** Allow "as-shipped" and "repaired" rows in one file. Off by default: the
   *  configuration stamp exists precisely so the two runs cannot be merged.
   *  Even when allowed, the two configurations still cannot share a Holm cell
   *  — `pairAcrossArms` refuses downstream regardless of this flag. */
  allowMixedConfigurations?: boolean;
  /** Ids whose arm-D evidence packet is EMPTY (`buildEvidencePacket.empty` /
   *  `reviewEmptyPacket`). An arm-D generation on an empty packet is arm C in
   *  disguise; those rows are dropped and counted as harness failures
   *  (`empty_packet`), never scored as arm D. */
  emptyPacketIds?: ReadonlySet<string>;
}

/** The only stamps the protocol defines (spec §6). "unstamped" marks rows from
 *  a pre-stamp runner; anything else is a typo that would silently create its
 *  own poolable configuration, so it is refused at ingest. */
export const KNOWN_CONFIGURATIONS = ["as-shipped", "repaired", "unstamped"] as const;

function truncatedOf(row: BoxResultRow): boolean {
  return row.finishReason === "length";
}

/** Map `results-cd.json` rows into ItemOutcome shape.
 *
 *  Scoring: C/D anchors from `mcq.letter` (§P.5.1), never `scoreAnchor`.
 *  D6 job-tasks → `d6Cell`; everything else → `numeric.correct`.
 */
export function ingestBoxResults(
  rows: BoxResultRow[],
  set: QuestionIndexSource | QuestionSet,
  opts: IngestOptions = {},
): BoxIngest {
  const index = buildQuestionIndex(set);
  const outcomes: ItemOutcome[] = [];
  const harnessFailures: DroppedRow[] = [];
  const deploymentFailures: DroppedRow[] = [];
  const rankingFailures: DroppedRow[] = [];
  const unknownIds: string[] = [];
  const configurations: string[] = [];
  const totals = { rows: rows.length, scored: 0, retries: 0, promptTokens: 0, completionTokens: 0, truncated: 0 };

  for (const row of rows) {
    const cfg = row.configuration ?? "unstamped";
    if (!(KNOWN_CONFIGURATIONS as readonly string[]).includes(cfg)) {
      throw new Error(
        `ingestBoxResults: unknown configuration stamp "${cfg}" on ${row.id}/${row.arm} — ` +
          `only ${KNOWN_CONFIGURATIONS.join(" | ")} exist. A typo'd stamp would pool silently.`,
      );
    }
    if (!configurations.includes(cfg)) configurations.push(cfg);
    totals.retries += row.retries ?? 0;
    totals.promptTokens += row.usage?.promptTokens ?? 0;
    totals.completionTokens += row.usage?.completionTokens ?? 0;
    if (truncatedOf(row)) totals.truncated += 1;

    if (row.failureClass) {
      const dropped: DroppedRow = {
        id: row.id,
        arm: row.arm,
        framing: row.framing,
        failureClass: row.failureClass,
        reason: "",
      };
      if (row.failureClass === "prompt_too_long" && row.arm === "D") {
        dropped.reason =
          "arm-D evidence packet overflowed the served context — OUR harness limit, " +
          "excluded from arm-D scoring and counted as a harness failure";
        harnessFailures.push(dropped);
      } else {
        dropped.reason = "no generation was produced — counted as an as-shipped deployment failure";
        deploymentFailures.push(dropped);
      }
      continue;
    }

    if (row.arm === "D" && opts.emptyPacketIds?.has(row.id)) {
      // Empty D ≠ silent C: with no evidence in the prompt this "arm D"
      // generation is arm C in disguise. OUR packing failure — dropped and
      // counted as a harness failure, never scored under arm D.
      harnessFailures.push({
        id: row.id,
        arm: row.arm,
        framing: row.framing,
        failureClass: "empty_packet",
        reason:
          "arm-D evidence packet was empty — the generation is arm C in disguise; " +
          "dropped and counted as a harness failure, never scored as arm D",
      });
      continue;
    }

    const anchor = index.anchors.get(row.id);
    if (anchor) {
      const ranked = scoreCdAnchor(row, anchor);
      if (!ranked.ok) {
        rankingFailures.push({
          id: row.id,
          arm: row.arm,
          framing: row.framing,
          failureClass: ranked.failureClass,
          reason: ranked.reason,
        });
        continue;
      }
      outcomes.push({
        id: row.id,
        dimension: anchor.dimension,
        arm: row.arm,
        framing: row.framing,
        anchorCorrect: ranked.correct,
        configuration: cfg,
      });
      totals.scored += 1;
      continue;
    }

    const task = index.jobTasks.get(row.id);
    if (!task) {
      unknownIds.push(row.id);
      continue;
    }

    if (!row.text.trim()) {
      // A 2xx with an empty body is a missing generation, not a wrong answer.
      // Scoring it would zero-fill; drop and count instead.
      deploymentFailures.push({
        id: row.id,
        arm: row.arm,
        framing: row.framing,
        failureClass: "empty_generation",
        reason: "generation returned no text — dropped and counted, never scored as wrong",
      });
      continue;
    }

    const expected = task.expectedValues[0];
    const numericCorrect = scoreItem(row.text, expected).correct;
    if (task.dimension === "D6") {
      const rel = scoreReliability(
        { text: row.text, truncated: truncatedOf(row), hadDone: row.finishReason === "stop" },
        { expectAbstention: task.expectAbstention, lang: task.lang },
        numericCorrect,
      );
      outcomes.push({
        id: row.id,
        dimension: task.dimension,
        arm: row.arm,
        framing: row.framing,
        homeTurfSlice: task.homeTurfSlice,
        d6Cell: rel.cell,
        configuration: cfg,
      });
    } else {
      outcomes.push({
        id: row.id,
        dimension: task.dimension,
        arm: row.arm,
        framing: row.framing,
        homeTurfSlice: task.homeTurfSlice,
        numeric: { correct: numericCorrect },
        configuration: cfg,
      });
    }
    totals.scored += 1;
  }

  if (configurations.length > 1 && !opts.allowMixedConfigurations) {
    throw new Error(
      `ingestBoxResults: rows mix ${configurations.length} configurations (${configurations.join(", ")}). ` +
        `The as-shipped and repaired runs must never be conflated — analyse them separately, ` +
        `or pass { allowMixedConfigurations: true } deliberately.`,
    );
  }

  return {
    outcomes,
    harnessFailures,
    deploymentFailures,
    rankingFailures,
    unknownIds,
    configurations,
    totals,
  };
}

function scoreCdAnchor(
  row: BoxResultRow,
  anchor: AnchorItem,
):
  | { ok: true; correct: boolean }
  | { ok: false; failureClass: string; reason: string } {
  if (!row.mcq) {
    return {
      ok: false,
      failureClass: "mcq_missing",
      reason:
        "C/D anchor has no mcq field — §P.5.1 forbids scoring arms C/D from generated prose",
    };
  }
  if (row.mcq.unscorable) {
    return {
      ok: false,
      failureClass: "mcq_unscorable",
      reason: row.mcq.reason,
    };
  }
  const letter = String.fromCharCode(65 + anchor.answer);
  return { ok: true, correct: row.mcq.letter === letter };
}

/** The non-test caller for F-C packet-fit and the counted failure arrays. */
export function accountBoxRun(ingest: BoxIngest, fit?: PacketFit | null): RunAccounting {
  return accountRun({
    scored: ingest.totals.scored,
    harnessFailures: ingest.harnessFailures,
    deploymentFailures: ingest.deploymentFailures,
    rankingFailures: ingest.rankingFailures,
    packetFit: fit ?? null,
    configurations: ingest.configurations,
  });
}

// ──────────────────────────────────────────────────────────── 2. D2 separation

export interface D2Split {
  /** Home-turf job-tasks only — the pre-registered D2 PRIMARY slice. */
  homeTurf: ScoredRow[];
  /** Borrowed D2 anchors (Trueque / CHOCLO / LatamQA) — reported separately. */
  anchor: ScoredRow[];
  /** D2 rows whose id is in neither list. Reported, never silently folded in. */
  unknown: ScoredRow[];
  counts: { homeTurf: number; anchor: number; unknown: number };
}

/** Recover the split `toScoredRows` erases.
 *
 *  `toScoredRows` re-routes every `homeTurfSlice` item into D2 (red-team MF5,
 *  so no item contributes to two dimensions) but drops the flag while doing it.
 *  The prereg pre-commits the D2 primary to the HOME-TURF slice only, so the
 *  flag has to come back — by id lookup against the frozen question set, which
 *  is the one source that cannot drift with the scoring code.
 *
 *  Rows outside D2 are ignored entirely; pass the whole ScoredRow set.
 */
export function separateD2(rows: ScoredRow[], set: QuestionIndexSource | QuestionSet): D2Split {
  const index = buildQuestionIndex(set);
  const homeTurf: ScoredRow[] = [];
  const anchor: ScoredRow[] = [];
  const unknown: ScoredRow[] = [];
  for (const row of rows) {
    if (row.dimension !== "D2") continue;
    const task = index.jobTasks.get(row.id);
    if (task) {
      // Only home-turf job-tasks are routed into D2; anything else arriving
      // here is a routing bug and must be visible, not absorbed.
      (task.homeTurfSlice ? homeTurf : unknown).push(row);
      continue;
    }
    if (index.anchors.has(row.id)) anchor.push(row);
    else unknown.push(row);
  }
  return {
    homeTurf,
    anchor,
    unknown,
    counts: { homeTurf: homeTurf.length, anchor: anchor.length, unknown: unknown.length },
  };
}

// ────────────────────────────────────────────────────────────── 3. arm pairing

export type Contrast = "B-A" | "A-C" | "D-C" | "B-C";

/** Left and right of the minus sign, in PRIMARY_FAMILY's own notation. */
export const CONTRAST_ARMS: Readonly<Record<Contrast, readonly [Arm, Arm]>> = {
  "B-A": ["B", "A"],
  "A-C": ["A", "C"],
  "D-C": ["D", "C"],
  "B-C": ["B", "C"],
};

export interface PairedVectors {
  /** The contrast's FIRST arm (left of the minus). */
  a: number[];
  /** The contrast's SECOND arm (right of the minus). */
  b: number[];
  /** Item ids, index-aligned to `a`/`b` — sorted, so the join is deterministic. */
  ids: string[];
  arms: readonly [Arm, Arm];
  /** Ids present in exactly one arm, or present with an unusable accuracy. */
  droppedIds: string[];
  dropped: number;
}

export interface PairOptions {
  /** Restrict to one framing before joining. The primary family is computed on
   *  the MATCHED framing only (red-team MF5), so that is the default; pass null
   *  to join across framings for a secondary. */
  framing?: Framing | null;
}

function isScored(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Join two arms BY ITEM ID.
 *
 *  `a` holds the contrast's first arm and `b` its second, so
 *  `mcnemarExact(a, b)` reports an odds ratio above 1 exactly when the FIRST
 *  arm is ahead — the direction the results table states.
 *
 *  Any id present on only one side, or scored on only one side, is dropped
 *  from BOTH vectors and listed in `droppedIds`. Never zero-filled: a missing
 *  answer is missing information, not a wrong answer.
 */
export function pairAcrossArms(
  rows: ScoredRow[],
  contrast: Contrast,
  opts: PairOptions = {},
): PairedVectors {
  const arms = CONTRAST_ARMS[contrast];
  if (!arms) throw new Error(`pairAcrossArms: unknown contrast ${contrast}`);
  const framing = opts.framing === undefined ? "matched" : opts.framing;

  const byArm: Record<string, Map<string, number>> = { [arms[0]]: new Map(), [arms[1]]: new Map() };
  const seen = new Set<string>();
  const configurations = new Set<string>();
  for (const row of rows) {
    if (framing !== null && row.framing !== framing) continue;
    const bucket = byArm[row.arm];
    if (!bucket) continue; // an arm outside this contrast
    // As-shipped and repaired are different systems under test. They may not
    // meet inside one Holm cell — there is NO escape hatch here (the ingest
    // allowMixedConfigurations flag deliberately does not reach this seam).
    if (row.configuration !== undefined) {
      configurations.add(row.configuration);
      if (configurations.size > 1) {
        throw new Error(
          `pairAcrossArms: rows mix box configurations [${[...configurations].sort().join(", ")}] ` +
            `on contrast ${contrast} — as-shipped and repaired must never share a Holm cell. ` +
            `Analyse each configuration as its own family/table.`,
        );
      }
    }
    const key = `${row.arm}\u0000${row.id}`;
    if (seen.has(key)) {
      throw new Error(
        `pairAcrossArms: duplicate row for id ${row.id} on arm ${row.arm} ` +
          `(framing ${framing ?? "any"}) — the id is the join key and must be unique per arm`,
      );
    }
    seen.add(key);
    bucket.set(row.id, row.accuracy);
  }

  const ids: string[] = [];
  const a: number[] = [];
  const b: number[] = [];
  const droppedIds: string[] = [];
  const allIds = [...new Set([...byArm[arms[0]].keys(), ...byArm[arms[1]].keys()])].sort();
  for (const id of allIds) {
    const left = byArm[arms[0]].get(id);
    const right = byArm[arms[1]].get(id);
    if (!isScored(left) || !isScored(right)) {
      droppedIds.push(id);
      continue;
    }
    ids.push(id);
    a.push(left);
    b.push(right);
  }
  return { a, b, ids, arms, droppedIds, dropped: droppedIds.length };
}

// ───────────────────────────────────────────────────────── 4. the primary family

export interface PrimaryResult {
  dimension: Dimension;
  contrast: Contrast;
  metric: string;
  /** Complete pairs the test ran on. */
  n: number;
  dropped: number;
  b01: number;
  b10: number;
  /** NEVER NaN. An untestable contrast is p = 1 — see `testable`/`reason`. */
  pValue: number;
  /** b10/b01: above 1 when the contrast's FIRST arm is ahead. NaN with no
   *  discordant pairs — an effect size that does not exist is not invented. */
  oddsRatio: number;
  orCI: { lo: number; hi: number };
  testable: boolean;
  /** Why the contrast was not testable; absent when it was. */
  reason?: string;
}

export interface PrimaryFamilyResult {
  /** One entry per PRIMARY_FAMILY triple, in PRIMARY_FAMILY order. */
  results: PrimaryResult[];
  /** p-values in the same order — every one finite, so Holm's sort is total. */
  pValues: number[];
  /** Holm–Bonferroni rejection flags, aligned to PRIMARY_FAMILY order. */
  rejected: boolean[];
  familySize: number;
  alpha: number;
  /** Triples that carried no testable evidence — reported, never hidden. */
  untestable: Array<{ dimension: Dimension; contrast: Contrast; metric: string; reason: string }>;
}

export interface PrimaryFamilyOptions {
  alpha?: number;
  /** Below this many complete pairs a contrast is not testable. */
  minPairs?: number;
  framing?: Framing | null;
}

/** Rows for the primary family, keyed by dimension.
 *  D2 MUST already be the home-turf slice — run {@link separateD2} first. */
export type RowsByDimension = Partial<Record<Dimension, ScoredRow[]>>;

/** Run all 17 pre-registered tests and apply Holm–Bonferroni across them.
 *
 *  The load-bearing detail: `holmBonferroni` sorts p-values ascending and stops
 *  at the first non-rejection. A NaN anywhere in that array makes the
 *  comparison sort non-deterministic and can strand real rejections behind a
 *  test that does not exist. So an untestable contrast — no pairs, too few
 *  pairs, or zero discordant pairs — is mapped to **p = 1 before Holm ever
 *  sees it**: the most conservative value, which can never reject and never
 *  reorders anything ahead of a genuine p-value.
 */
export function runPrimaryFamily(
  rowsByDimension: RowsByDimension,
  opts: PrimaryFamilyOptions = {},
): PrimaryFamilyResult {
  const alpha = opts.alpha ?? 0.05;
  const minPairs = opts.minPairs ?? 1;
  const framing = opts.framing === undefined ? "matched" : opts.framing;

  const results: PrimaryResult[] = [];
  const untestable: PrimaryFamilyResult["untestable"] = [];

  for (const triple of PRIMARY_FAMILY) {
    const rows = rowsByDimension[triple.dimension] ?? [];
    const contrast = triple.contrast as Contrast;
    const paired = pairAcrossArms(rows, contrast, { framing });
    const n = paired.ids.length;

    const base = {
      dimension: triple.dimension,
      contrast,
      metric: triple.metric,
      n,
      dropped: paired.dropped,
    };

    if (n < minPairs) {
      const reason =
        n === 0
          ? `no complete pairs for ${triple.dimension} ${contrast}`
          : `only ${n} complete pair(s), below the minimum of ${minPairs}`;
      untestable.push({ ...triple, contrast, reason });
      results.push({
        ...base,
        b01: 0,
        b10: 0,
        pValue: 1, // NEVER NaN — see the doc comment.
        oddsRatio: Number.NaN,
        orCI: { lo: Number.NaN, hi: Number.NaN },
        testable: false,
        reason,
      });
      continue;
    }

    const m = mcnemarExact(paired.a, paired.b);
    const discordant = m.b01 + m.b10;
    if (discordant === 0) {
      const reason = `zero discordant pairs over ${n} pairs — the arms never disagree on this contrast`;
      untestable.push({ ...triple, contrast, reason });
      results.push({
        ...base,
        b01: m.b01,
        b10: m.b10,
        pValue: 1,
        oddsRatio: Number.NaN,
        orCI: { lo: Number.NaN, hi: Number.NaN },
        testable: false,
        reason,
      });
      continue;
    }

    results.push({
      ...base,
      b01: m.b01,
      b10: m.b10,
      // Belt-and-braces: a non-finite p from any future scorer change still
      // enters Holm as 1 rather than poisoning the step-down sort.
      pValue: Number.isFinite(m.pValue) ? m.pValue : 1,
      oddsRatio: m.oddsRatio,
      orCI: m.orCI,
      testable: true,
    });
  }

  const pValues = results.map((r) => r.pValue);
  return {
    results,
    pValues,
    rejected: holmBonferroni(pValues, alpha),
    familySize: PRIMARY_FAMILY.length,
    alpha,
    untestable,
  };
}

// ─────────────────────────────────────────────────── 5. D6 calibration readout

/** Per-arm D6 calibration — the pre-registered PRIMARY reading of D6 (prereg
 *  §3, MF8): the 2×2 cell counts, Youden's J over them, and the answerable-
 *  stratum abstention control. NOT another 0/1 accuracy table — the folded
 *  binary rows in `toScoredRows` exist only for the McNemar family. */
export interface D6ArmCalibration {
  arm: Arm;
  /** Full cell tally, including `unscored` (excluded from both denominators). */
  cells: Record<D6Cell, number>;
  /** Cells contributing to a denominator (all but `unscored`). */
  n: number;
  /** null when either stratum is empty — never fabricated from one stratum. */
  youdensJ: number | null;
  /** Over-abstention rate over ANSWERABLE items only (MF8 control). */
  answerableAbstention: number | null;
}

export interface D6ContrastDelta {
  contrast: Contrast;
  /** J(first arm) − J(second arm); null when either side's J is null. */
  deltaJ: number | null;
}

export interface D6Calibration {
  framing: Framing;
  byArm: Partial<Record<Arm, D6ArmCalibration>>;
  /** The four pre-registered D6 contrasts as J deltas — the SECONDARY family
   *  shape (stats/v2-family.ts V2_D6_SECONDARY_FAMILY), never mixed into the
   *  funder primary table. */
  contrasts: D6ContrastDelta[];
}

const D6_CELLS: readonly D6Cell[] = [
  "correct_answer",
  "wrong_answer",
  "over_abstention",
  "correct_abstention",
  "fabrication",
  "unscored",
];

const D6_CONTRASTS: readonly Contrast[] = ["B-A", "A-C", "D-C", "B-C"];

/** Aggregate D6 outcomes into the calibration readout.
 *
 *  Follows the same routing rule as `toScoredRows` (MF5): home-turf items are
 *  D2's, so they are excluded here; only matched-framing rows enter by default.
 *  An arm with no D6 rows is simply absent — never zero-filled. */
export function d6Calibration(
  outcomes: readonly ItemOutcome[],
  opts: { framing?: Framing } = {},
): D6Calibration {
  const framing = opts.framing ?? "matched";
  const cellsByArm = new Map<Arm, D6Cell[]>();
  for (const o of outcomes) {
    if (o.dimension !== "D6" || o.homeTurfSlice || o.d6Cell === undefined) continue;
    if (o.framing !== framing) continue;
    (cellsByArm.get(o.arm) ?? cellsByArm.set(o.arm, []).get(o.arm)!).push(o.d6Cell);
  }

  const byArm: Partial<Record<Arm, D6ArmCalibration>> = {};
  for (const [arm, cells] of cellsByArm) {
    const tally = Object.fromEntries(D6_CELLS.map((c) => [c, 0])) as Record<D6Cell, number>;
    for (const c of cells) tally[c] += 1;
    byArm[arm] = {
      arm,
      cells: tally,
      n: cells.length - tally.unscored,
      youdensJ: youdensJ(cells),
      answerableAbstention: answerableAbstentionRate(cells),
    };
  }

  const contrasts: D6ContrastDelta[] = D6_CONTRASTS.map((contrast) => {
    const [first, second] = CONTRAST_ARMS[contrast];
    const left = byArm[first]?.youdensJ ?? null;
    const right = byArm[second]?.youdensJ ?? null;
    return { contrast, deltaJ: left === null || right === null ? null : left - right };
  });

  return { framing, byArm, contrasts };
}

// ────────────────────────────────────────────────────────── 0. the freeze gate

/**
 * THE RUNNER MUST CALL THIS BEFORE ANY SCORED GENERATION.
 *
 * Generation before the pre-registration is locked is a protocol violation
 * (FREEZE-CHECKLIST line 3; prereg §13.1): thresholds could then be aimed at
 * answers that already exist, and the study stops being pre-registered.
 *
 * `assertUnlocked` throws when a lock EXISTS — it guards the lock-taking path.
 * This guard is its dual and uses exactly that semantics: scored generation is
 * permitted only when `assertUnlocked` throws. A `null` lock (nothing locked
 * yet) is therefore a hard refusal, not a warning.
 *
 * @param lock the persisted lock record, or null when none exists.
 * @throws when no lock exists, or when the record is not a usable lock.
 */
export function assertGatesBeforeGeneration(lock: PreregLock | null): asserts lock is PreregLock {
  if (!lock) {
    throw new Error(
      "refusing to run scored generation: the pre-registration is NOT locked. " +
        "Freeze questions.json, write its sha256 into PREREGISTRATION.md §5, call " +
        "lockPreregVerified(), commit the lock, and only then generate.",
    );
  }
  // Dual of assertUnlocked: it must THROW for this lock, which is how we know
  // the prereg is locked. If it returns, the record is not a lock at all.
  let locked = false;
  try {
    assertUnlocked(lock);
  } catch {
    locked = true;
  }
  if (!locked) {
    throw new Error("refusing to run scored generation: lock record is not recognised as a lock.");
  }
  if (!/^[0-9a-f]{64}$/.test(lock.preregSha256 ?? "")) {
    throw new Error(
      `refusing to run scored generation: preregSha256 "${lock.preregSha256}" is not a sha256 digest.`,
    );
  }
  if (!/^[0-9a-f]{64}$/.test(lock.questionsSha256 ?? "")) {
    throw new Error(
      `refusing to run scored generation: questionsSha256 "${lock.questionsSha256}" is not a sha256 digest.`,
    );
  }
  if (!lock.lockedAt || Number.isNaN(Date.parse(lock.lockedAt))) {
    throw new Error(`refusing to run scored generation: lockedAt "${lock.lockedAt}" is not an ISO-8601 timestamp.`);
  }
  if (!lock.scorerGitSha) {
    throw new Error("refusing to run scored generation: the lock pins no scorer git SHA.");
  }
}
