// Run manifest — the provenance appendix's spine (spec §13.3).
//
// A third party must be able to reconstruct the run without asking us. The
// manifest therefore carries the prereg lock, both model identifiers with
// dates, the exact box configuration, every seed, the 17-test Holm family as
// enumerated triples (MF5), both arms' retry policies verbatim — disclosed as
// approximately equivalent, never assumed identical (ruling F15, MF9) — and,
// after the run, per-arm retry counts plus the environment-bundle hash (SF5).

import type { PreregLock } from "../prereg/lock.js";
import { PRIMARY_FAMILY } from "../stats/inference.js";

export interface RunManifestInput {
  preregLock: PreregLock;
  models: { armAB: string; armCD: string; judges: string[] };
  box: {
    vllmVersion: string;
    maxModelLen: number;
    dtype: string;
    /** Which of the two documented box configurations produced these rows. */
    configuration: "as-shipped" | "repaired";
  };
  seeds: { anchorSample: number; bootstrap: number };
  /** Must equal 17 AND primaryFamily.length — the Holm family is not adjustable. */
  holmFamilySize: number;
  /** The enumerated (dimension, contrast, metric) triples — the canonical
   *  constant from stats/inference.ts, never retyped. */
  primaryFamily: typeof PRIMARY_FAMILY;
  /** Verbatim policy descriptions per arm pair. Disclosed as approximately
   *  equivalent, not assumed identical (ruling F15). */
  retryPolicies: { armsAB: string; armsCD: string };
  /** Observed retries per arm; null until the run has happened. */
  retryCounts: { A: number; B: number; C: number; D: number } | null;
  /** sha256 of the captured environment bundle (SF5); null until capture. */
  envBundleSha256: string | null;
  startedAt: string;
  finishedAt: string;
}

export interface RunManifest extends RunManifestInput {
  schema: "futuros-h2h-run-manifest/1";
}

export function buildRunManifest(input: RunManifestInput): RunManifest {
  return { schema: "futuros-h2h-run-manifest/1", ...input };
}

/** Fail loudly at write time. A manifest missing its box configuration or its
 *  model dates produces an appendix nobody can reconstruct the run from, which
 *  is worse than no appendix — it looks complete. Phase "final" (post-run)
 *  additionally demands the observed retry counts and the environment-bundle
 *  hash; the default "pre-run" phase tolerates their absence. */
export function assertComplete(
  m: RunManifest,
  opts: { phase?: "pre-run" | "final" } = {},
): void {
  const phase = opts.phase ?? "pre-run";
  const missing: string[] = [];
  const req = (cond: boolean, path: string) => { if (!cond) missing.push(path); };

  req(/^[0-9a-f]{64}$/.test(m.preregLock?.preregSha256 ?? ""), "preregLock.preregSha256");
  req(/^[0-9a-f]{64}$/.test(m.preregLock?.questionsSha256 ?? ""), "preregLock.questionsSha256");
  req(!!m.preregLock?.lockedAt, "preregLock.lockedAt");
  req(!!m.preregLock?.scorerGitSha, "preregLock.scorerGitSha");
  req(!!m.models?.armAB, "models.armAB");
  req(!!m.models?.armCD, "models.armCD");
  req((m.models?.judges?.length ?? 0) > 0, "models.judges");
  req(!!m.box?.vllmVersion, "box.vllmVersion");
  req(Number.isFinite(m.box?.maxModelLen), "box.maxModelLen");
  req(!!m.box?.dtype, "box.dtype");
  req(m.box?.configuration === "as-shipped" || m.box?.configuration === "repaired", "box.configuration");
  req(Number.isFinite(m.seeds?.anchorSample), "seeds.anchorSample");
  req(Number.isFinite(m.seeds?.bootstrap), "seeds.bootstrap");
  req(!!m.startedAt, "startedAt");
  req(!!m.finishedAt, "finishedAt");

  // MF5: the Holm family is fixed at 17 and must match the enumeration shipped
  // in the manifest — name both sides so the failure is diagnosable.
  if (m.holmFamilySize !== 17) {
    missing.push(`holmFamilySize (got ${m.holmFamilySize}, must be 17)`);
  }
  if (m.holmFamilySize !== (m.primaryFamily?.length ?? 0)) {
    missing.push(
      `holmFamilySize (${m.holmFamilySize}) !== primaryFamily.length (${m.primaryFamily?.length ?? 0})`,
    );
  }

  // MF9 / ruling F15: both arms' retry policies are disclosed verbatim.
  req(typeof m.retryPolicies?.armsAB === "string" && m.retryPolicies.armsAB.trim().length > 0, "retryPolicies.armsAB");
  req(typeof m.retryPolicies?.armsCD === "string" && m.retryPolicies.armsCD.trim().length > 0, "retryPolicies.armsCD");

  // Post-run obligations (SF5): the final manifest must carry what actually
  // happened, not placeholders.
  if (phase === "final") {
    req(m.retryCounts !== null && m.retryCounts !== undefined, "retryCounts (required for final manifest)");
    req(
      typeof m.envBundleSha256 === "string" && /^[0-9a-f]{64}$/.test(m.envBundleSha256),
      "envBundleSha256 (required for final manifest)",
    );
  }
  if (m.retryCounts != null) {
    for (const arm of ["A", "B", "C", "D"] as const) {
      req(Number.isFinite(m.retryCounts[arm]), `retryCounts.${arm}`);
    }
  }
  if (m.envBundleSha256 != null) {
    req(/^[0-9a-f]{64}$/.test(m.envBundleSha256), "envBundleSha256 (not 64-hex)");
  }

  if (missing.length) throw new Error(`run manifest incomplete: ${missing.join(", ")}`);
}
