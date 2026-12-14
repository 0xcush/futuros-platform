// Tests for the contributed-data license gate + the corpus_posture stamped on receipts.
// Run with `bun test`.

import { test, expect } from "bun:test";
import { corpusPosture, gateViolation, gateContribution } from "./license-gate.js";
import { validateContribution, scoreContribution, makeReceipt, toLedgerRecord } from "./ledger.js";

test("open/cc-by/share-alike are redistributable indicators", () => {
  for (const l of ["open", "cc-by", "share-alike"] as const) {
    const p = corpusPosture(l);
    expect(p.redistribute).toBe(true);
    expect(p.corpus_action).toBe("indicator");
  }
});

test("non-commercial is redistributable but aggregates-only", () => {
  const p = corpusPosture("non-commercial");
  expect(p.redistribute).toBe(true);
  expect(p.corpus_action).toBe("aggregates_only");
});

test("cite-only forbids redistribution — citation only", () => {
  const p = corpusPosture("cite-only");
  expect(p.redistribute).toBe(false);
  expect(p.corpus_action).toBe("citation_only");
});

test("gateViolation blocks values for cite-only, allows everything else", () => {
  expect(gateViolation("cite-only", true)).toMatch(/forbids redistribution/);
  expect(gateViolation("cite-only", false)).toBeNull(); // citation-only publication is fine
  expect(gateViolation("open", true)).toBeNull();
  expect(gateViolation("non-commercial", true)).toBeNull();
});

test("makeReceipt stamps the corpus_posture from the license", () => {
  const base = {
    contributor_name: "Xoco", email: "a@b.co", tier: "institution", dataset_title: "Test dataset",
    dataset_description: "long enough description", license: "cite-only", privacy: "open",
    consent: true, lang: "es",
  };
  const v = validateContribution(base);
  if (!v.ok) throw new Error("expected valid");
  const r = makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", "n");
  expect(r.corpus_posture.corpus_action).toBe("citation_only");
  expect(r.corpus_posture.redistribute).toBe(false);

  const v2 = validateContribution({ ...base, license: "open" });
  if (!v2.ok) throw new Error("expected valid");
  const r2 = makeReceipt(v2.sub, scoreContribution(v2.sub), "2026-07-01T00:00:00.000Z", "n");
  expect(r2.corpus_posture.corpus_action).toBe("indicator");
});

test("gateContribution strips coverage for cite-only, keeps it otherwise", () => {
  const mk = (license: "cite-only" | "open") => {
    const v = validateContribution({
      contributor_name: "Org", email: "a@b.co", tier: "institution", dataset_title: "Dataset title",
      dataset_description: "a long enough description", geographies: ["CRI", "MEX"], pillars: ["salud"],
      license, privacy: "open", consent: true, lang: "es",
    });
    if (!v.ok) throw new Error("expected valid");
    return toLedgerRecord(v.sub, makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", "n"));
  };
  const cite = gateContribution(mk("cite-only"));
  expect(cite.corpus_action).toBe("citation_only");
  expect(cite.geographies).toEqual([]); // stripped — no values republished
  expect(cite.pillars).toEqual([]);

  const open = gateContribution(mk("open"));
  expect(open.corpus_action).toBe("indicator");
  expect(open.geographies).toEqual(["CRI", "MEX"]); // coverage kept
  expect(open.receipt_hash).toMatch(/^[0-9a-f]{64}$/);
});

test("PUBLIC gated projection contains NO contribution_id / contributor_id / salt_version", () => {
  // Mirrors ledger.test.ts's computeStats projection test: contribution_id is the
  // SECRET revocation handle (api/revoke.ts authenticates with only id+email), so the
  // world-readable /api/v1/contributions.json artifact must never carry it.
  const v = validateContribution({
    contributor_name: "Org", email: "a@b.co", tier: "institution", dataset_title: "Dataset title",
    dataset_description: "a long enough description", geographies: ["CRI"], pillars: ["salud"],
    license: "open", privacy: "open", consent: true, lang: "es",
  });
  if (!v.ok) throw new Error("expected valid");
  const rec = toLedgerRecord(v.sub, makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", "n"));
  const pub = gateContribution(rec) as unknown as Record<string, unknown>;
  expect("contribution_id" in pub).toBe(false); // cannot forge a revoke from the public artifact
  expect("contributor_id" in pub).toBe(false); // no deanonymization handle either
  expect("salt_version" in pub).toBe(false);
  expect(JSON.stringify(pub)).not.toContain(rec.contribution_id);
  expect(JSON.stringify(pub)).not.toContain(rec.contributor_id);
  // The safe, non-actionable public handle stays.
  expect(pub.receipt_hash).toBe(rec.receipt_hash);
});
