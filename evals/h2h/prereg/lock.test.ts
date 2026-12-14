// Pre-registration hash lock — pure-logic tests. No network.
// The lock's whole value is that it cannot be written after results exist;
// see PREREGISTRATION.md and design spec §13.1 for why this gate exists.

import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assertUnlocked,
  FREEZE_LINE_RE,
  lockPrereg,
  lockPreregVerified,
  PreregNotFrozen,
  QuestionsShaMismatch,
  type PreregLock,
} from "./lock.js";

test("assertUnlocked passes when nothing is locked yet", () => {
  expect(() => assertUnlocked(null)).not.toThrow();
});

test("assertUnlocked throws once a lock exists", () => {
  const lock: PreregLock = {
    preregSha256: "a".repeat(64),
    questionsSha256: "b".repeat(64),
    lockedAt: "2026-08-23T00:00:00.000Z",
    scorerGitSha: "c".repeat(40),
  };
  expect(() => assertUnlocked(lock)).toThrow(/already locked/i);
});

test("lockPrereg hashes the prereg file content and records the given inputs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prereg-lock-"));
  try {
    const preregPath = join(dir, "PREREGISTRATION.md");
    const content = "# Pre-registration\n\nHypotheses frozen before data.\n";
    await writeFile(preregPath, content, "utf8");

    const expectedSha = createHash("sha256").update(content).digest("hex");
    const fixedNow = () => new Date("2026-08-23T12:00:00.000Z");

    const lock = await lockPrereg(preregPath, "b".repeat(64), "c".repeat(40), fixedNow);

    expect(lock.preregSha256).toBe(expectedSha);
    expect(lock.questionsSha256).toBe("b".repeat(64));
    expect(lock.scorerGitSha).toBe("c".repeat(40));
    expect(lock.lockedAt).toBe("2026-08-23T12:00:00.000Z");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("lockPrereg produces a different hash when the prereg content changes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prereg-lock-"));
  try {
    const preregPath = join(dir, "PREREGISTRATION.md");
    await writeFile(preregPath, "version one", "utf8");
    const lockOne = await lockPrereg(preregPath, "b".repeat(64), "c".repeat(40));

    await writeFile(preregPath, "version two", "utf8");
    const lockTwo = await lockPrereg(preregPath, "b".repeat(64), "c".repeat(40));

    expect(lockOne.preregSha256).not.toBe(lockTwo.preregSha256);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Freeze-order contract (RED-TEAM must-fix 1): lockPreregVerified refuses a
// prereg whose §5 line is still a placeholder, and refuses a questionsSha that
// differs from the embedded value. Fixtures copy the real §5 shape — the real
// PREREGISTRATION.md is never read here.
// ---------------------------------------------------------------------------

/** Mirrors the §5 freeze line of PREREGISTRATION.md, value injectable. */
function preregFixture(embedded: string): string {
  return [
    "# Pre-registration (fixture)",
    "",
    "## 5. Freeze order and stopping rule",
    "",
    "The complete authored set (160 items) and the deterministically sampled borrowed",
    "sets exist, are frozen, and are hashed **before** this document is hashed.",
    "`questions.json` SHA-256 = `" + embedded + "` is recorded here, in the",
    "body of this document, so that the items and the falsification thresholds that",
    "apply to them are covered by a single hash taken at a single moment.",
    "",
  ].join("\n");
}

const FROZEN_SHA = "e".repeat(64);

test("lockPreregVerified throws PreregNotFrozen while §5 still holds the placeholder", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prereg-lock-"));
  try {
    const preregPath = join(dir, "PREREGISTRATION.md");
    await writeFile(preregPath, preregFixture("<TO BE WRITTEN AT FREEZE>"), "utf8");

    expect(lockPreregVerified(preregPath, FROZEN_SHA, "c".repeat(40))).rejects.toThrow(PreregNotFrozen);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("lockPreregVerified throws PreregNotFrozen when the §5 freeze line is absent", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prereg-lock-"));
  try {
    const preregPath = join(dir, "PREREGISTRATION.md");
    await writeFile(preregPath, "# Pre-registration without a freeze line\n", "utf8");

    expect(lockPreregVerified(preregPath, FROZEN_SHA, "c".repeat(40))).rejects.toThrow(PreregNotFrozen);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("lockPreregVerified throws QuestionsShaMismatch naming both hashes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prereg-lock-"));
  try {
    const preregPath = join(dir, "PREREGISTRATION.md");
    await writeFile(preregPath, preregFixture(FROZEN_SHA), "utf8");

    const other = "f".repeat(64);
    const attempt = lockPreregVerified(preregPath, other, "c".repeat(40));
    expect(attempt).rejects.toThrow(QuestionsShaMismatch);
    await attempt.catch((e: Error) => {
      expect(e.message).toContain(FROZEN_SHA);
      expect(e.message).toContain(other);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("lockPreregVerified with a matching sha delegates to lockPrereg and hashes the frozen file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prereg-lock-"));
  try {
    const preregPath = join(dir, "PREREGISTRATION.md");
    const content = preregFixture(FROZEN_SHA);
    await writeFile(preregPath, content, "utf8");

    const fixedNow = () => new Date("2026-08-24T00:00:00.000Z");
    const lock = await lockPreregVerified(preregPath, FROZEN_SHA, "c".repeat(40), fixedNow);

    // preregSha256 covers the document WITH the embedded questions hash —
    // one hash, one moment, covering both instrument and thresholds.
    const expectedSha = createHash("sha256").update(content).digest("hex");
    expect(lock.preregSha256).toBe(expectedSha);
    expect(lock.questionsSha256).toBe(FROZEN_SHA);
    expect(lock.scorerGitSha).toBe("c".repeat(40));
    expect(lock.lockedAt).toBe("2026-08-24T00:00:00.000Z");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("T14: the live prereg has exactly one §5 freeze line, now a 64-hex", async () => {
  const text = await readFile("evals/h2h/prereg/PREREGISTRATION.md", "utf8");
  const hits = [...text.matchAll(new RegExp(FREEZE_LINE_RE.source, "g"))];
  expect(hits).toHaveLength(1);
  const captured = hits[0]![1]!.trim();
  expect(/^[0-9a-f]{64}$/.test(captured)).toBe(true);
  expect(text).not.toContain("TO BE WRITTEN AT FREEZE");
});
