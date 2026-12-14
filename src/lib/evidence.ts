/**
 * Evidence scoring — A/B/C/D grade for a single data cell.
 *
 * Three signals: (1) count of primary-source citations backing the value,
 * (2) recency in months, (3) source agreement (1.0 = single source or all
 * sources agree within 5%, scales down with relative disagreement).
 *
 * The score is the geometric mean of three [0,1] sub-scores; the letter
 * grade is a band over the final score.
 */

export type EvidenceGrade = "A" | "B" | "C" | "D";

export interface EvidenceInput {
  /** distinct primary-source citations supporting this value */
  primary_sources: number;
  /** age of the most-recent observation, in months */
  recency_months: number;
  /**
   * agreement across the primary sources, in [0,1]:
   *   1.0 → single source, or all values within ±5% of mean
   *   0.5 → multiple sources, max relative spread ~25%
   *   0.0 → contradictory sources (>50% relative spread)
   */
  agreement: number;
  /** if true, the cell has no traceable primary citation → forced D */
  simulated?: boolean;
}

export interface EvidenceScore {
  grade: EvidenceGrade;
  score: number;
  primary_sources: number;
  recency_months: number;
  agreement: number;
  simulated: boolean;
}

export function scoreEvidence(input: EvidenceInput): EvidenceScore {
  const simulated = !!input.simulated;
  if (simulated) {
    return {
      grade: "D",
      score: 0,
      primary_sources: input.primary_sources,
      recency_months: input.recency_months,
      agreement: input.agreement,
      simulated: true,
    };
  }

  const sourceScore = subScoreSources(input.primary_sources);
  const recencyScore = subScoreRecency(input.recency_months);
  const agreementScore = clamp01(input.agreement);

  // geometric mean — any weak axis pulls the grade down sharply
  const score = Math.cbrt(
    Math.max(sourceScore, 1e-6) *
      Math.max(recencyScore, 1e-6) *
      Math.max(agreementScore, 1e-6),
  );

  return {
    grade: scoreToGrade(score),
    score: round3(score),
    primary_sources: input.primary_sources,
    recency_months: Math.round(input.recency_months),
    agreement: round3(agreementScore),
    simulated: false,
  };
}

function subScoreSources(n: number): number {
  if (n <= 0) return 0;
  if (n >= 3) return 1;
  if (n === 2) return 0.75;
  return 0.55; // single primary source
}

function subScoreRecency(months: number): number {
  if (!Number.isFinite(months) || months < 0) return 0;
  if (months <= 24) return 1; // ≤24 months → full credit
  if (months <= 48) return 0.7;
  if (months <= 72) return 0.4;
  return 0.15;
}

function scoreToGrade(score: number): EvidenceGrade {
  if (score >= 0.85) return "A";
  if (score >= 0.65) return "B";
  if (score >= 0.4) return "C";
  return "D";
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/**
 * Helper: pull the latest year from a series array and compute months since.
 * Series entries are { year, value }; only entries with non-null value count.
 */
export function monthsSinceLatestObservation(
  series: Array<{ year: number; value: number | null }>,
  asOf: Date = new Date(),
): number {
  const latest = series
    .filter((s) => s.value != null && Number.isFinite(s.value))
    .map((s) => s.year)
    .sort((a, b) => b - a)[0];
  if (!latest) return Number.POSITIVE_INFINITY;
  // assume mid-year for annual observations
  const latestDate = new Date(latest, 5, 30);
  const diffMs = asOf.getTime() - latestDate.getTime();
  return diffMs / (1000 * 60 * 60 * 24 * 30.44);
}
