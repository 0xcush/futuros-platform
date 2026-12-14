#!/usr/bin/env bun
// Export the REAL durable ledger (Upstash) into the baked contribution artifacts.
//
// scripts/bake-contributions.ts publishes whatever sits at public/data/contributions.json
// (the seed). Until now no automated path moved real pledges out of Upstash into that
// seed, so the baked public artifact could never reflect live contributions. This script
// closes the gap: it reads the ledger + revocation tombstones via server/trust/store.ts
// (env-gated on KV_REST_API_* or UPSTASH_REDIS_REST_*), subtracts revoked contributions
// at read time (the append-only log itself is never mutated), and writes BOTH:
//   - public/data/contributions.json: the REDACTED ledger export that
//     bake-contributions.ts / bake-api.ts consume on any later rebake. Vite serves
//     public/** statically world-readable, so each record is stripped of
//     contribution_id (the SECRET revocation handle), contributor_id (the salted
//     email hash) and salt_version before it is written — the raw LedgerRecords
//     never leave the live Upstash ledger. And
//   - public/api/v1/contributions.json: the license-gated public artifact, built with
//     the SAME buildContributionsArtifact as bake-contributions.ts (cite-only stays
//     citation-only; no values republished) + the additive manifest patch.
//
// Honest-when-unconfigured (the store.ts contract): with no Redis REST env (neither
// KV_* nor UPSTASH_*) it prints "store not configured" and exits 0 without touching
// either file; the seed keeps whatever it held, exactly the pre-export behavior.
//
// Outage guard: readRecords returns [] on an unreachable store as well as on a genuinely
// empty ledger. An export must never rewrite a non-empty seed to [] on a transient blip
// ("fetch failed" written as "nothing there" is a known defect class), so a
// zero-record read over a non-empty seed aborts with exit 1 unless --force is passed.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readUpstashEnv, upstashConfigured, readRecords, readRevocations } from "../server/trust/store.js";
import { revokedIdSet, type LedgerRecord, type RevocationRecord } from "../server/trust/ledger.js";
import { buildContributionsArtifact } from "./bake-contributions.js";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");

// Export window: far above the API's 500-record registry view, since an export should
// carry the whole ledger, not a page. Still bounded (LRANGE -N..-1) so a hostile append
// flood cannot make the export unbounded.
export const EXPORT_WINDOW = 10_000;

/** Pure transform: subtract revocation tombstones from the ledger read (oldest-to-newest
 *  order preserved). The append-only log keeps revoked rows forever; the public export
 *  must not. Unit-tested via scripts/export-contributions.test.ts. */
export function liveLedgerRecords(records: LedgerRecord[], revocations: RevocationRecord[]): LedgerRecord[] {
  const revoked = revokedIdSet(revocations);
  return records.filter((r) => !revoked.has(r.contribution_id));
}

/** Pure outage guard: a zero-record read must not silently blank a non-empty seed
 *  (an unreachable store and an empty ledger both read as []). `force` overrides for
 *  the legitimate everything-was-revoked case. */
export function shouldRefuseEmptyOverwrite(liveCount: number, seedCount: number, force: boolean): boolean {
  return liveCount === 0 && seedCount > 0 && !force;
}

/** The redacted record shape written to the PUBLIC seed: everything the license-gated
 *  artifact builder needs, minus the secret revocation handle (contribution_id), the
 *  pseudonymous email hash (contributor_id) and the salt label (salt_version). */
export type RedactedSeedRecord = Omit<LedgerRecord, "contribution_id" | "contributor_id" | "salt_version">;

/** PUBLIC-SEED redaction. public/data/contributions.json is statically served
 *  world-readable (Cache-Control: public), so raw LedgerRecords must never be written
 *  there: a leaked contribution_id lets anyone who knows a contributor's email forge a
 *  revoke (api/revoke.ts authenticates with only that pair), and contributor_id is an
 *  offline-dictionary-testable hash of the email. The consumers of this seed
 *  (bake-contributions.ts / bake-api.ts) only run the license gate, which reads none
 *  of the stripped fields — anything needing the raw records must read the LIVE store. */
export function redactForPublicSeed(records: LedgerRecord[]): RedactedSeedRecord[] {
  return records.map(({ contribution_id: _cid, contributor_id: _uid, salt_version: _sv, ...pub }) => pub);
}

if (import.meta.main) {
  const e = readUpstashEnv(process.env);
  if (!upstashConfigured(e)) {
    console.log(
      "export:contributions → store not configured (set KV_REST_API_URL + KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN); nothing exported, seed untouched",
    );
    process.exit(0);
  }

  const [records, revocations] = await Promise.all([
    readRecords(e, fetch as never, EXPORT_WINDOW),
    readRevocations(e, fetch as never, EXPORT_WINDOW),
  ]);
  const live = liveLedgerRecords(records, revocations);

  const seed = join(ROOT, "public", "data", "contributions.json");
  const existing: RedactedSeedRecord[] = existsSync(seed) ? JSON.parse(readFileSync(seed, "utf8")) : [];
  const force = process.argv.includes("--force");
  if (shouldRefuseEmptyOverwrite(live.length, existing.length, force)) {
    console.error(
      `export:contributions → read 0 live record(s) but the seed holds ${existing.length}; ` +
        "refusing to blank it (a store outage reads as empty). Re-run with --force if the ledger is truly empty.",
    );
    process.exit(1);
  }
  // REDACTED write: the public seed never carries contribution_id / contributor_id /
  // salt_version — those stay in the live Upstash ledger only.
  writeFileSync(seed, JSON.stringify(redactForPublicSeed(live), null, 2));

  // Publish the license-gated artifact + manifest patch, same as bake:contributions.
  const out = join(ROOT, "public", "api", "v1", "contributions.json");
  const artifact = buildContributionsArtifact(live, new Date().toISOString());
  writeFileSync(out, JSON.stringify(artifact, null, 2));
  const idx = join(ROOT, "public", "api", "v1", "index.json");
  if (existsSync(idx)) {
    const m = JSON.parse(readFileSync(idx, "utf8"));
    if (m.counts) m.counts.contributions = artifact.count;
    if (m.endpoints) m.endpoints.contributions_json = "/api/v1/contributions.json";
    writeFileSync(idx, JSON.stringify(m, null, 2));
  }
  console.log(
    `export:contributions → ${records.length} ledger row(s) minus ${revocations.length} revocation(s) → ` +
      `${live.length} live → public/data/contributions.json + public/api/v1/contributions.json`,
  );
}
