// Run manifest — completeness tests. A manifest that can be written while
// incomplete produces an unfalsifiable provenance appendix; these tests pin
// that every required field is named loudly when absent (spec §13.3, MF5/MF9/SF5).

import { expect, test } from "bun:test";
import { PRIMARY_FAMILY } from "../stats/inference.js";
import { assertComplete, buildRunManifest, type RunManifestInput } from "./run.js";

const INPUT: RunManifestInput = {
  preregLock: {
    preregSha256: "a".repeat(64),
    questionsSha256: "b".repeat(64),
    lockedAt: "2026-08-23T00:00:00.000Z",
    scorerGitSha: "c".repeat(40),
  },
  models: {
    armAB: "claude-sonnet-4-6",
    armCD: "latam-gpt/Llama-3.1-70B-LatamGPT-SFT-1.0@2026-06-08",
    judges: ["qwen-32b", "mistral-24b"],
  },
  box: { vllmVersion: "0.8.2", maxModelLen: 4096, dtype: "bfloat16", configuration: "as-shipped" as const },
  seeds: { anchorSample: 20260823, bootstrap: 20260823 },
  holmFamilySize: 17,
  primaryFamily: PRIMARY_FAMILY,
  retryPolicies: {
    armsAB: "up to 2 retries on transport error, exponential backoff 1s/4s",
    armsCD: "up to 2 retries on vLLM 5xx, fixed 5s backoff (disclosed as approximately equivalent; F15)",
  },
  retryCounts: null,
  envBundleSha256: null,
  startedAt: "2026-08-24T09:00:00.000Z",
  finishedAt: "2026-08-24T13:00:00.000Z",
};

test("a complete manifest passes the completeness assertion", () => {
  const m = buildRunManifest(INPUT);
  expect(() => assertComplete(m)).not.toThrow();
  expect(m.box.configuration).toBe("as-shipped");
});

test("a missing box configuration is named in the error", () => {
  const m = buildRunManifest({ ...INPUT, box: { ...INPUT.box, configuration: undefined as never } });
  expect(() => assertComplete(m)).toThrow(/box\.configuration/);
});

test("an empty judge list is named in the error", () => {
  const m = buildRunManifest({ ...INPUT, models: { ...INPUT.models, judges: [] } });
  expect(() => assertComplete(m)).toThrow(/models\.judges/);
});

test("holmFamilySize !== 17 is named in the error", () => {
  const m = buildRunManifest({ ...INPUT, holmFamilySize: 16 });
  expect(() => assertComplete(m)).toThrow(/holmFamilySize.*16.*17/);
});

test("holmFamilySize !== primaryFamily.length names both values", () => {
  const m = buildRunManifest({ ...INPUT, primaryFamily: PRIMARY_FAMILY.slice(0, 12) });
  expect(() => assertComplete(m)).toThrow(/holmFamilySize.*17.*primaryFamily\.length.*12/);
});

test("empty retry policies are named in the error", () => {
  const m = buildRunManifest({ ...INPUT, retryPolicies: { armsAB: "", armsCD: "" } });
  expect(() => assertComplete(m)).toThrow(/retryPolicies\.armsAB/);
  expect(() => assertComplete(m)).toThrow(/retryPolicies\.armsCD/);
});

test("phase 'final' requires retryCounts and envBundleSha256 non-null", () => {
  const m = buildRunManifest(INPUT); // both null
  expect(() => assertComplete(m, { phase: "final" })).toThrow(/retryCounts/);
  expect(() => assertComplete(m, { phase: "final" })).toThrow(/envBundleSha256/);
});

test("phase 'final' passes once retryCounts and envBundleSha256 are captured", () => {
  const m = buildRunManifest({
    ...INPUT,
    retryCounts: { A: 0, B: 1, C: 3, D: 0 },
    envBundleSha256: "d".repeat(64),
  });
  expect(() => assertComplete(m, { phase: "final" })).not.toThrow();
});

test("default phase 'pre-run' tolerates null retryCounts and envBundleSha256", () => {
  const m = buildRunManifest(INPUT);
  expect(() => assertComplete(m, { phase: "pre-run" })).not.toThrow();
  expect(() => assertComplete(m)).not.toThrow();
});
