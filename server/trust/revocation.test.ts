// Tests for consent revocation: ownership proof (email → contributor_id), deterministic
// tombstones, computeStats exclusion, and the sibling Upstash list. Run with `bun test`.

import { test, expect } from "bun:test";
import {
  validateContribution,
  scoreContribution,
  makeReceipt,
  toLedgerRecord,
  makeRevocation,
  verifyRevocation,
  revokedIdSet,
  computeStats,
  type LedgerRecord,
} from "./ledger.js";
import { readUpstashEnv, appendRevocation, readRevocations, findRecordById, REVOCATIONS_KEY, LEDGER_KEY } from "./store.js";

function record(email: string, geos: string[] = ["CRI"]): LedgerRecord {
  const v = validateContribution({
    contributor_name: "Contributor",
    email,
    tier: "institution",
    dataset_title: "Dataset",
    dataset_description: "a long enough description",
    geographies: geos,
    license: "cc-by",
    privacy: "open",
    consent: true,
    lang: "es",
  });
  if (!v.ok) throw new Error("expected valid");
  return toLedgerRecord(v.sub, makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", email));
}

test("verifyRevocation proves ownership only for the contributing email", () => {
  const rec = record("owner@ine.gov");
  expect(verifyRevocation(rec, "owner@ine.gov")).toBe(true);
  expect(verifyRevocation(rec, "OWNER@INE.gov ")).toBe(true); // normalized
  expect(verifyRevocation(rec, "attacker@evil.com")).toBe(false);
});

test("salt threading: a mismatched salt fails verification (mirrors prod TRUST_ID_SALT)", () => {
  const rec = record("owner@ine.gov"); // built with the default salt
  expect(verifyRevocation(rec, "owner@ine.gov", "a-different-salt")).toBe(false);
});

test("makeRevocation is deterministic and hashes stably", () => {
  const r1 = makeRevocation("d_abc", "owner@ine.gov", "2026-07-01T00:00:00.000Z");
  const r2 = makeRevocation("d_abc", "owner@ine.gov", "2026-07-01T00:00:00.000Z");
  expect(r1).toEqual(r2);
  expect(r1.type).toBe("revocation");
  expect(r1.revocation_hash).toMatch(/^[0-9a-f]{64}$/);
  // Attributed to the same pseudonymous id as the pledge (so it can be audited).
  expect(r1.contributor_id).toBe(record("owner@ine.gov").contributor_id);
});

test("computeStats excludes revoked contributions from aggregates AND recent", () => {
  const a = record("a@x.org", ["CRI"]);
  const b = record("b@y.org", ["MEX", "BRA"]);
  const records = [a, b];

  const before = computeStats(records);
  expect(before.count).toBe(2);
  expect(before.geographies_covered).toBe(3);

  const revoked = revokedIdSet([makeRevocation(a.contribution_id, "a@x.org", "2026-07-01T00:00:00.000Z")]);
  const after = computeStats(records, revoked);
  expect(after.count).toBe(1);
  expect(after.contributors).toBe(1);
  expect(after.geographies_covered).toBe(2); // CRI dropped with pledge a
  // The public `recent` projection no longer exposes contribution_id (deanonymization
  // fix), so locate entries by the safe receipt_hash instead.
  expect(after.recent.find((r) => r.receipt_hash === a.receipt_hash)).toBeUndefined();
  expect(after.recent.find((r) => r.receipt_hash === b.receipt_hash)).toBeDefined();
});

test("store: appendRevocation honest when unconfigured, RPUSHes to the sibling key", async () => {
  const unconf = readUpstashEnv({});
  expect((await appendRevocation(unconf, {} as never, async () => ({ ok: true, status: 200, json: async () => ({ result: 1 }) }))).ok).toBe(false);

  const e = readUpstashEnv({ UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "tok" });
  let seen: unknown;
  const fakeFetch = async (_u: string, init: { body?: string }) => {
    seen = JSON.parse(init.body || "[]");
    return { ok: true, status: 200, json: async () => ({ result: 3 }) };
  };
  const res = await appendRevocation(e, { revocation_hash: "h" } as never, fakeFetch);
  expect(res.ok).toBe(true);
  expect((seen as unknown[])[0]).toBe("RPUSH");
  expect((seen as unknown[])[1]).toBe(REVOCATIONS_KEY);
});

test("findRecordById scans the FULL ledger (no recency window) so old pledges revoke", async () => {
  const e = readUpstashEnv({ UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "tok" });
  let seenCmd: unknown;
  const fakeFetch = async (_u: string, init: { body?: string }) => {
    seenCmd = JSON.parse(init.body || "[]");
    return { ok: true, status: 200, json: async () => ({ result: ['{"contribution_id":"d_old"}', '{"contribution_id":"d_new"}'] }) };
  };
  const hit = await findRecordById(e, "d_old", fakeFetch);
  expect(hit?.contribution_id).toBe("d_old");
  expect(seenCmd).toEqual(["LRANGE", LEDGER_KEY, 0, -1]); // 0..-1 = whole list, not -N..-1
  expect(await findRecordById(e, "d_absent", fakeFetch)).toBeNull();
});

test("findRecordById is null when the store is unconfigured", async () => {
  expect(await findRecordById(readUpstashEnv({}), "d_x", async () => ({ ok: true, status: 200, json: async () => ({}) }))).toBeNull();
});

test("store: readRevocations parses the sibling list", async () => {
  const e = readUpstashEnv({ UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "tok" });
  const fakeFetch = async () => ({ ok: true, status: 200, json: async () => ({ result: ['{"contribution_id":"d_1"}', '{"contribution_id":"d_2"}'] }) });
  const revs = await readRevocations(e, fakeFetch);
  expect(revs.map((r) => r.contribution_id)).toEqual(["d_1", "d_2"]);
});
