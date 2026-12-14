import type { DamnificadoHousehold } from "@/types/colombia";

/**
 * Deduplication pass over the registry.
 *
 * Duplicated census records are the historical failure mode of Colombian
 * disaster response (Mocoa 2017, Providencia 2020): a household registered twice
 * by two brigades either delays every subsidy while a human reconciles it, or
 * collects it twice. The fix is not a smarter model, it is showing the operator
 * the candidate pairs with the reason attached, and recording the decision.
 *
 * Deliberately plain arithmetic, no dependency, no learned weights: an operator
 * has to be able to argue with the score, and a comptroller has to be able to
 * recompute it. Every input is already synthetic and carries no name — the
 * comparison runs on `head_alias`, an opaque token.
 */

/** Weights sum to 1. Exposed so the UI can print the formula it just applied. */
export const DEDUP_WEIGHTS = {
  alias: 0.45,
  members: 0.2,
  dwelling: 0.15,
  proximity: 0.2,
} as const;

/** Pairs below this never reach the operator. */
export const DEDUP_MIN_SCORE = 0.5;
/** At or above this the pair is presented as a probable duplicate. */
export const DEDUP_HIGH_SCORE = 0.75;
/** Registrations further apart than this contribute nothing on the time axis. */
export const DEDUP_WINDOW_HOURS = 48;

export type DedupConfidence = "alta" | "media" | "baja";

/** One scored component of a pair's score, shown as the evidence line. */
export interface DedupSignal {
  code: "alias" | "members" | "dwelling" | "proximity";
  /** 0-1 before weighting. */
  value: number;
  weighted: number;
}

/** A candidate duplicate pair, with everything needed to explain the score. */
export interface DuplicateCandidate {
  /** `${a}|${b}` with ids sorted — stable across runs, usable as a decision key. */
  pair_id: string;
  a: DamnificadoHousehold;
  b: DamnificadoHousehold;
  score: number;
  confidence: DedupConfidence;
  signals: DedupSignal[];
  hours_apart: number;
}

/** Strip the shared prefix so only the discriminating part is compared. */
function aliasToken(h: DamnificadoHousehold): string {
  return (h.head_alias ?? "").replace(/^TITULAR-/, "").toUpperCase();
}

/**
 * Positional agreement over two alias tokens, 0-1.
 *
 * The tokens are fixed-width opaque hex, so position-wise comparison is the
 * honest measure: an edit distance would imply a transposition model these
 * tokens do not have.
 */
export function aliasSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const len = Math.max(a.length, b.length);
  let same = 0;
  for (let i = 0; i < len; i++) if (a[i] !== undefined && a[i] === b[i]) same++;
  return same / len;
}

function hoursBetween(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return Number.POSITIVE_INFINITY;
  return Math.abs(ta - tb) / 3_600_000;
}

function confidenceOf(score: number): DedupConfidence {
  if (score >= DEDUP_HIGH_SCORE) return "alta";
  if (score >= 0.6) return "media";
  return "baja";
}

/** Score one pair. Exported so a test can pin a single comparison. */
export function scorePair(
  a: DamnificadoHousehold,
  b: DamnificadoHousehold,
): DuplicateCandidate | null {
  // Two records in different municipalities are two households, however alike.
  // Keeping the block strict is also what keeps the pass O(n·k) instead of O(n²).
  if (a.municipality !== b.municipality) return null;

  const alias = aliasSimilarity(aliasToken(a), aliasToken(b));
  const members = a.members === b.members ? 1 : 0;
  const dwelling = a.dwelling_status === b.dwelling_status ? 1 : 0;
  const hours = hoursBetween(a.registered_at, b.registered_at);
  const proximity = Number.isFinite(hours)
    ? Math.max(0, 1 - hours / DEDUP_WINDOW_HOURS)
    : 0;

  const signals: DedupSignal[] = [
    { code: "alias", value: alias, weighted: alias * DEDUP_WEIGHTS.alias },
    { code: "members", value: members, weighted: members * DEDUP_WEIGHTS.members },
    { code: "dwelling", value: dwelling, weighted: dwelling * DEDUP_WEIGHTS.dwelling },
    { code: "proximity", value: proximity, weighted: proximity * DEDUP_WEIGHTS.proximity },
  ];
  const score = signals.reduce((s, x) => s + x.weighted, 0);
  const [first, second] =
    a.household_id < b.household_id ? [a, b] : [b, a];
  return {
    pair_id: `${first.household_id}|${second.household_id}`,
    a: first,
    b: second,
    score,
    confidence: confidenceOf(score),
    signals,
    hours_apart: Number.isFinite(hours) ? hours : -1,
  };
}

/**
 * Find candidate duplicates across the registry, highest score first.
 *
 * Blocked by municipality, so the comparison count stays in the thousands for a
 * registry of this size and would stay tractable for a real 25,872-household one.
 */
export function findDuplicates(
  households: DamnificadoHousehold[],
  minScore: number = DEDUP_MIN_SCORE,
): DuplicateCandidate[] {
  const blocks = new Map<string, DamnificadoHousehold[]>();
  for (const h of households) {
    const key = h.municipality;
    const block = blocks.get(key);
    if (block) block.push(h);
    else blocks.set(key, [h]);
  }

  const out: DuplicateCandidate[] = [];
  for (const block of blocks.values()) {
    for (let i = 0; i < block.length; i++) {
      for (let j = i + 1; j < block.length; j++) {
        const candidate = scorePair(block[i], block[j]);
        if (candidate && candidate.score >= minScore) out.push(candidate);
      }
    }
  }
  // Ties broken by pair_id so the order is identical on every run and machine.
  return out.sort((x, y) => y.score - x.score || x.pair_id.localeCompare(y.pair_id));
}

/* ─── Operator decisions ─────────────────────────────────────────────────── */

export type DedupDecision = "fusionado" | "descartado";

export interface DedupDecisionRecord {
  pair_id: string;
  decision: DedupDecision;
  /** ISO timestamp of the review. */
  ts: string;
}

/**
 * Apply recorded decisions to a candidate list: merged and dismissed pairs leave
 * the queue but are never deleted, because "who merged these two households and
 * when" is exactly the audit trail a subsidy dispute needs.
 */
export function pendingCandidates(
  candidates: DuplicateCandidate[],
  decisions: Record<string, DedupDecisionRecord>,
): DuplicateCandidate[] {
  return candidates.filter((c) => !decisions[c.pair_id]);
}
