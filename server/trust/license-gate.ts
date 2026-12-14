// Data Trust — the license gate for contributed data entering the corpus.
//
// Mirrors the source-registry LicensePosture gate (scripts/sources/registry/schema.ts):
// a contribution whose license forbids redistribution may ONLY become a citation
// reference, never a baked indicator value. This is the structural rule that lets
// contributed data flow into the corpus + public API without violating its license.
//
// Pure + unit-tested; consumed by the ledger (stamps each receipt with its posture so
// the contributor sees exactly what their data is allowed to become) and by
// scripts/bake-contributions.ts (which refuses to publish values for cite-only data).

import type { LicenseKind, LedgerRecord } from "./ledger.js"; // type-only — no runtime cycle

/** What a contribution's license permits inside the corpus. */
export type CorpusAction = "indicator" | "aggregates_only" | "citation_only";

export interface CorpusPosture {
  license: LicenseKind;
  redistribute: boolean; // may the raw values be re-served, or citation-only?
  corpus_action: CorpusAction;
  note: string;
}

// The gate table. `redistribute:false` ⇒ citation_only (the cite-only semantic from
// the registry's LicensePosture). non-commercial is redistributable but restricted to
// derived aggregates — never row-level republication.
const GATE: Record<LicenseKind, { redistribute: boolean; corpus_action: CorpusAction; note: string }> = {
  open: { redistribute: true, corpus_action: "indicator", note: "Open — values may be baked into the corpus and public API." },
  "cc-by": { redistribute: true, corpus_action: "indicator", note: "CC-BY — values may be baked; attribution preserved via the citation." },
  "share-alike": { redistribute: true, corpus_action: "indicator", note: "Share-alike — values may be baked; derivatives inherit the license." },
  "non-commercial": { redistribute: true, corpus_action: "aggregates_only", note: "Non-commercial — derived aggregates only, never row-level republication." },
  "cite-only": { redistribute: false, corpus_action: "citation_only", note: "Cite-only — may become a citation reference only, never a baked value." },
};

/** The corpus posture for a license. Deterministic, total over LicenseKind. */
export function corpusPosture(license: LicenseKind): CorpusPosture {
  const g = GATE[license];
  return { license, redistribute: g.redistribute, corpus_action: g.corpus_action, note: g.note };
}

/** Build-time gate (mirrors assertRegistryValid semantics): a cite-only contribution
 *  must never produce a value artifact. Returns the violation reason, or null if OK. */
export function gateViolation(license: LicenseKind, producesValues: boolean): string | null {
  if (producesValues && corpusPosture(license).corpus_action === "citation_only") {
    return `license "${license}" forbids redistribution — it may only become a citation, not a baked value`;
  }
  return null;
}

/** The public, license-gated shape published to the data API.
 *  Deliberately OMITS `contribution_id` (and `contributor_id`/`salt_version`): the
 *  revocation endpoint authenticates with only (contribution_id, email), so the id is
 *  the SECRET revocation handle — publishing it in the world-readable artifact would
 *  let anyone who knows a contributor's email forge a revoke (and use the 200/403
 *  split as an email→record oracle). Mirrors computeStats' `recent` projection
 *  (ledger.ts) — `receipt_hash` is the safe, non-actionable public handle. */
export interface PublicContribution {
  contributor_name: string;
  contributor_org: string | null;
  tier: string;
  dataset_title: string;
  license: LicenseKind;
  privacy: string;
  corpus_action: CorpusAction;
  redistribute: boolean;
  geographies: string[]; // stripped to [] for citation_only — no values republished
  pillars: string[]; // stripped to [] for citation_only
  indigenous_data: boolean;
  points: number;
  issued_at: string;
  receipt_hash: string;
}

/** The record shape the gate reads — satisfied by a full LedgerRecord AND by the
 *  REDACTED public seed (scripts/export-contributions.ts strips contribution_id /
 *  contributor_id / salt_version before writing it). The gate must never need the
 *  secret revocation handle to build the public artifact. */
export type GateableRecord = Omit<LedgerRecord, "contribution_id" | "contributor_id" | "salt_version">;

/** Project a ledger record to its public, LICENSE-GATED corpus form. A cite-only
 *  contribution is published as a citation reference with NO republished coverage
 *  (geographies/pillars stripped to []); everything else keeps its declared coverage.
 *  This is how contributed data enters the corpus/public API without breaking its license.
 *  NEVER emits contribution_id/contributor_id/salt_version — see PublicContribution. */
export function gateContribution(r: GateableRecord): PublicContribution {
  const posture = r.corpus_posture ?? corpusPosture(r.license);
  const citationOnly = posture.corpus_action === "citation_only";
  return {
    contributor_name: r.contributor_name,
    contributor_org: r.contributor_org,
    tier: r.tier,
    dataset_title: r.dataset_title,
    license: r.license,
    privacy: r.privacy,
    corpus_action: posture.corpus_action,
    redistribute: posture.redistribute,
    geographies: citationOnly ? [] : r.geographies,
    pillars: citationOnly ? [] : r.pillars,
    indigenous_data: r.indigenous_data,
    points: r.points,
    issued_at: r.issued_at,
    receipt_hash: r.receipt_hash,
  };
}
