/** Causal decomposition — the study's deliverable (prereg §8).
 *
 *  Per dimension, separates "model choice" from "corpus": when B−A is ~0 and
 *  A−C is large the lead is model choice; when B−A is large the lead is the
 *  corpus. The interaction (B−A) − (D−C) is the portability statistic — the
 *  declared SECONDARY (red-team SF1) that asks whether the corpus helps our
 *  model more than it helps the baseline.
 *
 *  Red-team MF5: the primary family is computed on the matched framing only,
 *  and home-turf items are scored only under D2 — no item contributes to more
 *  than one dimension (routing lives in toScoredRows).
 */
import type { Arm, Dimension, Framing } from "./types.js";
import type { D6Cell } from "./score/reliability.js";

export interface ScoredRow {
  id: string;
  dimension: Dimension;
  arm: Arm;
  framing: Framing;
  /** 0..1 accuracy for this row. */
  accuracy: number;
  /** Box checkpoint configuration ("as-shipped" | "repaired") on C/D rows.
   *  Absent on A/B rows (no box). Carried so the Holm-cell guard in
   *  `pairAcrossArms` can refuse to pool the two configurations. */
  configuration?: string;
}

/** One item's outcome from the Task 6/7 scorers, before aggregation (ruling F3). */
export interface ItemOutcome {
  id: string;
  dimension: Dimension;
  arm: Arm;
  framing: Framing;
  homeTurfSlice?: boolean;
  /** Task 6 ItemScore.correct — null when there was no expected value to check. */
  numeric?: { correct: 0 | 1 | null };
  /** Task 6 scoreAnchor. */
  anchorCorrect?: boolean;
  /** Task 7 ReliabilityScore.cell (D6 items). */
  d6Cell?: D6Cell;
  /** Box checkpoint configuration, stamped by ingest on C/D rows. */
  configuration?: string;
}

/** Signed-gap label vocabulary (FREEZE-CHECKLIST "baseline-ahead" item;
 *  descriptive labelling only — V1 locked numbers are labelled, never changed):
 *  - "model-choice"    A−C materially positive: the frontier model is ahead bare.
 *  - "corpus"          B−A materially positive: the retrieval corpus is doing the work.
 *  - "portable-packet" D−C materially positive: the same evidence lifts THEIR model too.
 *  - "baseline-ahead"  A−C or B−C materially NEGATIVE: the baseline leads us on
 *                      this slice — reported, never absorbed into "inconclusive".
 *  - "untestable"      A or C missing entirely; no signed gap exists to label. */
export type SignedGapLabel =
  | "model-choice"
  | "corpus"
  | "portable-packet"
  | "baseline-ahead"
  | "untestable";

export interface DimensionReadout {
  bMinusA: number;
  aMinusC: number;
  bMinusC: number;
  dMinusC: number;
  /** (B−A) − (D−C): the portability statistic (SF1, declared secondary).
   *  NaN when arm D is absent. */
  interaction: number;
  attribution: "model-choice" | "corpus" | "mixed" | "inconclusive";
  /** Signed-gap labels — additive to `attribution` (which is V1-locked
   *  vocabulary). Empty when no gap is material in either direction. */
  labels: SignedGapLabel[];
}

export type Decomposition = Record<Dimension, DimensionReadout>;

const DIMENSIONS: Dimension[] = ["D1", "D2", "D3", "D4", "D5", "D6"];
/** At or below this, a gap is noise rather than a finding. */
const MATERIAL = 0.05;
/** FP guard: a gap is material only when it clears MATERIAL by more than
 *  representation noise (0.40 − 0.35 = 0.05000000000000004 must read as noise,
 *  per the brief's D3 fixture). */
const EPS = 1e-9;

function isMaterial(gap: number): boolean {
  return gap > MATERIAL + EPS;
}

/** Material in the OTHER direction — the baseline ahead of us. Same magnitude
 *  threshold as isMaterial so the vocabulary is symmetric, not one-sided. */
function isMaterialNegative(gap: number): boolean {
  return gap < -(MATERIAL + EPS);
}

/** Signed-gap labels for one dimension readout. Pure of decompose so the
 *  vocabulary can be tested (and reported) without re-running the means. */
export function signedGapLabels(d: {
  bMinusA: number;
  aMinusC: number;
  bMinusC: number;
  dMinusC: number;
}): SignedGapLabel[] {
  if (!Number.isFinite(d.aMinusC)) return ["untestable"];
  const labels: SignedGapLabel[] = [];
  if (isMaterial(d.aMinusC)) labels.push("model-choice");
  if (Number.isFinite(d.bMinusA) && isMaterial(d.bMinusA)) labels.push("corpus");
  if (Number.isFinite(d.dMinusC) && isMaterial(d.dMinusC)) labels.push("portable-packet");
  if (
    isMaterialNegative(d.aMinusC) ||
    (Number.isFinite(d.bMinusC) && isMaterialNegative(d.bMinusC))
  ) {
    labels.push("baseline-ahead");
  }
  return labels;
}

const EMPTY: DimensionReadout = {
  bMinusA: 0, aMinusC: 0, bMinusC: 0, dMinusC: 0,
  interaction: Number.NaN, attribution: "inconclusive", labels: ["untestable"],
};

/** Accuracy for one D6 cell; null → the row is not scored (MF8 "unscored"). */
const D6_ACCURACY: Record<D6Cell, 0 | 1 | null> = {
  correct_answer: 1,
  correct_abstention: 1,
  wrong_answer: 0,
  fabrication: 0,
  over_abstention: 0,
  unscored: null,
};

/** Flatten scorer outcomes into ScoredRows. Home-turf items are re-routed to
 *  D2 regardless of their authored dimension (MF5) — never emitted twice.
 *  Every emitted accuracy is 0 or 1; unscorable outcomes are skipped. */
export function toScoredRows(outcomes: ItemOutcome[]): ScoredRow[] {
  const out: ScoredRow[] = [];
  for (const o of outcomes) {
    let accuracy: 0 | 1 | null = null;
    if (o.d6Cell !== undefined) {
      accuracy = D6_ACCURACY[o.d6Cell];
    } else if (o.numeric !== undefined) {
      accuracy = o.numeric.correct;
    } else if (o.anchorCorrect !== undefined) {
      accuracy = o.anchorCorrect ? 1 : 0;
    }
    if (accuracy === null) continue; // not scored — drop, never zero-fill
    out.push({
      id: o.id,
      dimension: o.homeTurfSlice ? "D2" : o.dimension,
      arm: o.arm,
      framing: o.framing,
      accuracy,
      ...(o.configuration === undefined ? {} : { configuration: o.configuration }),
    });
  }
  return out;
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Number.NaN;
}

export function decompose(rows: ScoredRow[], framing: Framing = "matched"): Decomposition {
  const inFraming = rows.filter((r) => r.framing === framing);
  const out = {} as Decomposition;
  for (const dim of DIMENSIONS) {
    const inDim = inFraming.filter((r) => r.dimension === dim);
    const by = (arm: Arm) => mean(inDim.filter((r) => r.arm === arm).map((r) => r.accuracy));
    const [a, b, c, d] = [by("A"), by("B"), by("C"), by("D")];

    // D1 is A-vs-C only (B/D silent). Require A and C; B may be absent.
    if (Number.isNaN(a) || Number.isNaN(c)) {
      out[dim] = { ...EMPTY, labels: ["untestable"] };
      continue;
    }

    const bMinusA = Number.isNaN(b) ? Number.NaN : b - a;
    const aMinusC = a - c;
    const dMinusC = Number.isNaN(d) ? Number.NaN : d - c;
    const corpusMatters = Number.isFinite(bMinusA) && isMaterial(bMinusA);
    const modelMatters = isMaterial(aMinusC);

    const bMinusC = Number.isNaN(b) ? Number.NaN : b - c;
    out[dim] = {
      bMinusA,
      aMinusC,
      bMinusC,
      dMinusC,
      // NaN propagates when D is absent — the secondary goes silent, never fabricated.
      interaction: bMinusA - dMinusC,
      attribution:
        corpusMatters && modelMatters ? "mixed"
        : corpusMatters ? "corpus"
        : modelMatters ? "model-choice"
        : "inconclusive",
      labels: signedGapLabels({ bMinusA, aMinusC, bMinusC, dMinusC }),
    };
  }
  return out;
}

/** Counted failure / packet-fit readout — the consumer for `BoxIngest`
 *  harness/deployment/ranking arrays and the §8 F-C packet-fit rate.
 *  "Counted" means these numbers appear here, not that they sit in a struct
 *  nobody reads. */
export interface RunAccounting {
  scored: number;
  harnessFailures: number;
  deploymentFailures: number;
  rankingFailures: number;
  dropped: number;
  packetFitRate: number | null;
  packetFitConsidered: number;
  /** Distinct BOX_CONFIGURATION stamps in the ingested rows — reported so the
   *  table always names which checkpoint configuration it describes. */
  configurations: string[];
}

export function accountRun(args: {
  scored: number;
  harnessFailures: { length: number };
  deploymentFailures: { length: number };
  rankingFailures?: { length: number };
  packetFit?: { considered: number; fitted: number; rate: number | null } | null;
  configurations?: string[];
}): RunAccounting {
  const harness = args.harnessFailures.length;
  const deployment = args.deploymentFailures.length;
  const ranking = args.rankingFailures?.length ?? 0;
  return {
    scored: args.scored,
    harnessFailures: harness,
    deploymentFailures: deployment,
    rankingFailures: ranking,
    dropped: harness + deployment + ranking,
    packetFitRate: args.packetFit?.rate ?? null,
    packetFitConsidered: args.packetFit?.considered ?? 0,
    configurations: args.configurations ?? [],
  };
}
