// Pre-registration hash lock.
//
// A pre-registration whose hash can be rewritten after seeing results is not a
// pre-registration (design spec §13.1). This module has exactly two jobs:
// refuse to re-lock, and produce a lock record that hashes PREREGISTRATION.md
// as it stood at commit time. It never reads or writes a lock file itself —
// callers own persistence (git commit is the timestamp; see Task 12 brief).

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

export interface PreregLock {
  preregSha256: string;
  questionsSha256: string;
  /** ISO-8601, UTC. */
  lockedAt: string;
  /** git SHA of this branch when the lock was taken — pins the scorer version. */
  scorerGitSha: string;
}

/**
 * Guards against re-locking. A pre-registration is either absent (safe to
 * lock) or already locked (refuse — amend with a new, separately-hashed and
 * separately-dated document instead of rewriting this one).
 */
export function assertUnlocked(lock: PreregLock | null): void {
  if (lock) {
    throw new Error(
      `pre-registration already locked at ${lock.lockedAt} (${lock.preregSha256.slice(0, 12)}). ` +
        `Amend with a new dated amendment file; never re-lock.`,
    );
  }
}

/**
 * Hashes PREREGISTRATION.md and bundles it with the frozen question-set hash
 * and the scorer's git SHA into a lock record. Pure function of its inputs
 * (aside from reading the file) — persistence and the "before any scored
 * generation" ordering guarantee are the caller's responsibility.
 */
export async function lockPrereg(
  preregPath: string,
  questionsSha: string,
  scorerGitSha: string,
  now: () => Date = () => new Date(),
): Promise<PreregLock> {
  const text = await readFile(preregPath, "utf8");
  return {
    preregSha256: createHash("sha256").update(text).digest("hex"),
    questionsSha256: questionsSha,
    lockedAt: now().toISOString(),
    scorerGitSha,
  };
}

// RED-TEAM must-fix 1 (2026-08-24) — DISCHARGED: `lockPreregVerified` below is
// the freeze-order-aware entry point. Runners lock through it, never through
// bare `lockPrereg`, so a prereg whose §5 line is still a placeholder — or one
// embedding a different questions.json hash — cannot produce a lock.

/** Thrown when PREREGISTRATION.md §5 has no frozen questions.json hash yet —
 *  the freeze line is absent or still holds the `<TO BE WRITTEN AT FREEZE>`
 *  placeholder. Locking before the question set is frozen inverts the freeze
 *  order and voids the pre-registration. */
export class PreregNotFrozen extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PreregNotFrozen";
  }
}

/** Thrown when the caller's questionsSha differs from the hash embedded in
 *  PREREGISTRATION.md §5 — the document and the instrument disagree about
 *  which question set is frozen. */
export class QuestionsShaMismatch extends Error {
  constructor(embedded: string, provided: string) {
    super(
      `questions.json sha mismatch: PREREGISTRATION.md §5 embeds ${embedded} ` +
        `but the caller provided ${provided}. The prereg and the instrument ` +
        `must agree before locking.`,
    );
    this.name = "QuestionsShaMismatch";
  }
}

/** Matches the §5 freeze line, tolerating the surrounding backticks:
 *  `questions.json` SHA-256 = `<value>` — captures whatever stands as the value. */
export const FREEZE_LINE_RE = /`?questions\.json`?\s+SHA-256\s*=\s*`?([^`\r\n]+?)`?(?:\s|$)/;

/**
 * Freeze-order-aware lock (RED-TEAM must-fix 1). Verifies that §5 of the
 * prereg embeds a real (64-hex) questions.json hash and that it equals the
 * caller's `questionsSha`, then delegates to {@link lockPrereg} — so the
 * resulting `preregSha256` covers the document WITH the embedded hash: one
 * hash, taken at one moment, binding items and thresholds together.
 */
export async function lockPreregVerified(
  preregPath: string,
  questionsSha: string,
  scorerGitSha: string,
  now?: () => Date,
): Promise<PreregLock> {
  const text = await readFile(preregPath, "utf8");
  const match = FREEZE_LINE_RE.exec(text);
  if (!match) {
    throw new PreregNotFrozen(
      `${preregPath}: no \`questions.json SHA-256 = <hash>\` freeze line found in §5 — ` +
        `the question set has not been frozen into the pre-registration.`,
    );
  }
  const embedded = match[1].trim();
  if (!/^[0-9a-f]{64}$/.test(embedded)) {
    throw new PreregNotFrozen(
      `${preregPath}: §5 freeze line still holds a placeholder ("${embedded}") — ` +
        `freeze questions.json and write its sha256 into the prereg before locking.`,
    );
  }
  if (embedded !== questionsSha) {
    throw new QuestionsShaMismatch(embedded, questionsSha);
  }
  return now === undefined
    ? lockPrereg(preregPath, questionsSha, scorerGitSha)
    : lockPrereg(preregPath, questionsSha, scorerGitSha, now);
}
