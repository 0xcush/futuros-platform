#!/usr/bin/env bun
// Publish license-gated contributed data to the public data API.
//
// Honesty contract: a contributed dataset is published under its declared license and
// NOTHING more. A cite-only contribution appears ONLY as a citation reference — its
// geographies/pillars are stripped so no values are republished (mirrors the source
// registry's redistribute:false gate). Reads the durable-ledger export at
// public/data/contributions.json (an array of REDACTED ledger records — no
// contribution_id / contributor_id / salt_version, see scripts/export-contributions.ts;
// [] until the trust grows) and writes public/api/v1/contributions.json + patches the
// API manifest.
//
// Runs standalone (`bun run bake:contributions`) — it only rewrites the one artifact +
// two manifest fields, so it never regenerates the whole API tree. `scripts/bake-api.ts`
// also produces this artifact natively on a full rebake.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gateContribution, type GateableRecord } from "../server/trust/license-gate.js";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");

const LICENSE_GATE_NOTE =
  "License-gated: cite-only contributions are published as citation references only " +
  "(no values republished); non-commercial is aggregates-only; open/cc-by/share-alike " +
  "may be baked as indicators.";

/** Pure builder — the license gate applied to every record. Accepts full LedgerRecords
 *  (live export path) or the redacted public seed; either way the artifact never
 *  carries contribution_id/contributor_id/salt_version (the gate omits them).
 *  Unit-tested via server/trust/license-gate.test.ts (gateContribution). */
export function buildContributionsArtifact(records: GateableRecord[], generatedAt: string) {
  const contributions = records.map(gateContribution);
  return {
    api_version: "1",
    generated_at: generatedAt,
    license_gate: LICENSE_GATE_NOTE,
    count: contributions.length,
    redistributable: contributions.filter((c) => c.redistribute).length,
    citation_only: contributions.filter((c) => c.corpus_action === "citation_only").length,
    contributions,
  };
}

if (import.meta.main) {
  const seed = join(ROOT, "public", "data", "contributions.json");
  const out = join(ROOT, "public", "api", "v1", "contributions.json");
  const records: GateableRecord[] = existsSync(seed) ? JSON.parse(readFileSync(seed, "utf8")) : [];
  const artifact = buildContributionsArtifact(records, new Date().toISOString());
  writeFileSync(out, JSON.stringify(artifact, null, 2));

  // Keep the manifest consistent without a full bake:api regen (additive only).
  const idx = join(ROOT, "public", "api", "v1", "index.json");
  if (existsSync(idx)) {
    const m = JSON.parse(readFileSync(idx, "utf8"));
    if (m.counts) m.counts.contributions = artifact.count;
    if (m.endpoints) m.endpoints.contributions_json = "/api/v1/contributions.json";
    writeFileSync(idx, JSON.stringify(m, null, 2));
  }
  console.log(
    `bake:contributions → ${artifact.count} contribution(s), ${artifact.citation_only} citation-only → public/api/v1/contributions.json`,
  );
}
