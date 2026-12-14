// Export-transform tests (pure, no network): revocation subtraction over the ledger
// read, the license gate flowing through the shared artifact builder (cite-only stays
// citation-only with coverage stripped), and the empty-overwrite outage guard.
// Run with `bun test scripts/export-contributions.test.ts`.

import { test, expect } from "bun:test";
import { liveLedgerRecords, shouldRefuseEmptyOverwrite, redactForPublicSeed } from "./export-contributions.js";
import { buildContributionsArtifact } from "./bake-contributions.js";
import type { LedgerRecord, RevocationRecord, LicenseKind } from "../server/trust/ledger.js";

/** A minimal mock LedgerRecord carrying only the fields the transform + gate read. */
const rec = (id: string, license: LicenseKind = "open"): LedgerRecord =>
  ({
    contribution_id: id,
    contributor_id: "c_x",
    contributor_name: "Ana",
    contributor_org: null,
    tier: "individual",
    dataset_title: `Dataset ${id}`,
    license,
    privacy: "open",
    geographies: ["URY", "PRY"],
    pillars: ["educacion"],
    indigenous_data: false,
    points: 40,
    issued_at: "2026-08-01T00:00:00.000Z",
    receipt_hash: "h_" + id,
  }) as unknown as LedgerRecord;

const rev = (id: string): RevocationRecord =>
  ({ version: 1, type: "revocation", contribution_id: id, contributor_id: "c_x", revoked_at: "2026-08-02T00:00:00.000Z", revocation_hash: "rh" }) as RevocationRecord;

test("liveLedgerRecords subtracts revoked ids and preserves ledger order", () => {
  const records = [rec("d_a"), rec("d_b"), rec("d_c")];
  const live = liveLedgerRecords(records, [rev("d_b")]);
  expect(live.map((r) => r.contribution_id)).toEqual(["d_a", "d_c"]); // oldest-to-newest, d_b gone
});

test("liveLedgerRecords is a no-op for a revocation of an unknown id", () => {
  const records = [rec("d_a"), rec("d_b")];
  expect(liveLedgerRecords(records, [rev("d_nope")])).toEqual(records);
  expect(liveLedgerRecords(records, [])).toEqual(records);
});

test("transform + builder: cite-only survives as citation-only with coverage stripped", () => {
  const records = [rec("d_open", "open"), rec("d_cite", "cite-only"), rec("d_gone", "cc-by")];
  const live = liveLedgerRecords(records, [rev("d_gone")]);
  const artifact = buildContributionsArtifact(live, "2026-08-05T00:00:00.000Z");

  // Counts reflect the POST-revocation set, gated per license.
  expect(artifact.count).toBe(2);
  expect(artifact.redistributable).toBe(1);
  expect(artifact.citation_only).toBe(1);

  // Locate by receipt_hash — the artifact deliberately omits contribution_id (the
  // secret revocation handle must never appear in the public projection).
  const cite = artifact.contributions.find((c) => c.receipt_hash === "h_d_cite")!;
  expect(cite.corpus_action).toBe("citation_only");
  expect(cite.geographies).toEqual([]); // no values republished for cite-only
  expect(cite.pillars).toEqual([]);

  const open = artifact.contributions.find((c) => c.receipt_hash === "h_d_open")!;
  expect(open.corpus_action).toBe("indicator");
  expect(open.geographies).toEqual(["URY", "PRY"]); // declared coverage kept
  expect(JSON.stringify(artifact)).not.toContain('"contribution_id"'); // never published
});

test("public seed redaction strips the secret/pseudonymous handles, keeps public fields", () => {
  const pub = redactForPublicSeed([rec("d_a")]);
  expect(pub).toHaveLength(1);
  const r = pub[0] as Record<string, unknown>;
  expect("contribution_id" in r).toBe(false); // secret revocation handle
  expect("contributor_id" in r).toBe(false); // dictionary-testable email hash
  expect("salt_version" in r).toBe(false);
  expect(r.receipt_hash).toBe("h_d_a"); // the safe public handle stays
  expect(r.dataset_title).toBe("Dataset d_a");
  // The redacted shape still feeds the shared license-gated artifact builder.
  const artifact = buildContributionsArtifact(pub, "2026-08-19T00:00:00.000Z");
  expect(artifact.count).toBe(1);
  expect(artifact.contributions[0].receipt_hash).toBe("h_d_a");
});

test("empty-overwrite guard: refuses to blank a non-empty seed unless forced", () => {
  expect(shouldRefuseEmptyOverwrite(0, 5, false)).toBe(true); // outage reads as empty
  expect(shouldRefuseEmptyOverwrite(0, 5, true)).toBe(false); // explicit --force
  expect(shouldRefuseEmptyOverwrite(0, 0, false)).toBe(false); // seed already empty
  expect(shouldRefuseEmptyOverwrite(3, 5, false)).toBe(false); // a shrink is legitimate (revocations)
});
