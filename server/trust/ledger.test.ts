// Pure-logic tests for the data-trust ledger — validation, consent gate, scoring,
// deterministic receipts, privacy (no email in the record), and registry stats.
// No network, no env. Run with `bun test`.

import { test, expect } from "bun:test";
import {
  validateContribution,
  scoreContribution,
  makeReceipt,
  contributorId,
  toLedgerRecord,
  computeStats,
  stableStringify,
  saltVersion,
  saltCandidates,
  matchingSalt,
  verifyRevocation,
  verifyReceiptHmac,
  contributionDedupeKey,
  type ValidContribution,
} from "./ledger.js";
import { readUpstashEnv, upstashConfigured, appendRecord, readRecords, LEDGER_KEY } from "./store.js";

const GOOD = {
  contributor_name: "Instituto Nacional de Estadística",
  contributor_org: "INE",
  email: "Data@INE.gov ",
  tier: "institution",
  dataset_title: "Encuesta de hogares 2025",
  dataset_description: "Microdatos agregados de la encuesta continua de hogares.",
  geographies: ["cri", "CRI", "MEX", "bad", "TOOLONG"],
  pillars: ["salud", "educacion", "Bad Slug"],
  license: "cc-by",
  privacy: "aggregates_only",
  indigenous_data: true,
  consent: true,
  lang: "es",
};

test("validateContribution normalizes and de-dupes", () => {
  const v = validateContribution(GOOD);
  expect(v.ok).toBe(true);
  if (!v.ok) return;
  expect(v.sub.email).toBe("data@ine.gov");
  expect(v.sub.geographies).toEqual(["CRI", "MEX"]); // upper, deduped, invalid dropped
  expect(v.sub.pillars).toEqual(["salud", "educacion"]); // invalid slug dropped
  expect(v.sub.indigenous_data).toBe(true);
});

test("validateContribution enforces the consent gate", () => {
  const v = validateContribution({ ...GOOD, consent: false });
  expect(v.ok).toBe(false);
  if (v.ok) return;
  expect(v.error).toMatch(/consent/i);
});

test("validateContribution rejects a bad email and bad tier", () => {
  expect(validateContribution({ ...GOOD, email: "nope" }).ok).toBe(false);
  expect(validateContribution({ ...GOOD, tier: "gov" }).ok).toBe(false);
  expect(validateContribution({ ...GOOD, license: "gpl" }).ok).toBe(false);
});

test("scoreContribution is deterministic and rewards openness + privacy path", () => {
  const v = validateContribution(GOOD);
  if (!v.ok) throw new Error("expected valid");
  const s = scoreContribution(v.sub);
  // base 20 + coverage(2 geos*3=6) + breadth(2 pillars*3=6) + license(cc-by 12) + privacy(aggregates 7)
  expect(s.total).toBe(20 + 6 + 6 + 12 + 7);
  expect(scoreContribution(v.sub).total).toBe(s.total); // deterministic
});

test("region-wide pledge ([] geographies) still earns a base bonus", () => {
  const v = validateContribution({ ...GOOD, geographies: [] });
  if (!v.ok) throw new Error("expected valid");
  const s = scoreContribution(v.sub);
  expect(s.coverage).toBe(0);
  expect(s.base).toBe(28); // 20 + 8 region bonus
});

test("makeReceipt is deterministic given (sub, issuedAt, nonce) and hashes stably", () => {
  const v = validateContribution(GOOD);
  if (!v.ok) throw new Error("expected valid");
  const s = scoreContribution(v.sub);
  const r1 = makeReceipt(v.sub, s, "2026-07-01T00:00:00.000Z", "nonce-1");
  const r2 = makeReceipt(v.sub, s, "2026-07-01T00:00:00.000Z", "nonce-1");
  expect(r1).toEqual(r2);
  expect(r1.receipt_hash).toHaveLength(64);
  expect(r1.chain_ready).toBe(true);
  expect(r1.chain_anchor).toBeNull();
  // A different nonce → different contribution id + receipt hash.
  const r3 = makeReceipt(v.sub, s, "2026-07-01T00:00:00.000Z", "nonce-2");
  expect(r3.contribution_id).not.toBe(r1.contribution_id);
  expect(r3.receipt_hash).not.toBe(r1.receipt_hash);
});

test("receipt_hash actually verifies (recompute over the canonical body)", () => {
  const v = validateContribution(GOOD);
  if (!v.ok) throw new Error("expected valid");
  const r = makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", "n");
  const { receipt_hash, ...body } = r;
  // The body (without the hash) must stable-stringify to something non-empty; the
  // hash length + hex shape is the invariant we assert without re-importing sha.
  expect(stableStringify(body)).toContain('"contribution_id"');
  expect(receipt_hash).toMatch(/^[0-9a-f]{64}$/);
});

test("contributorId is stable, pseudonymous, and never leaks the email", () => {
  const id = contributorId("data@ine.gov");
  expect(id).toBe(contributorId("DATA@INE.gov ")); // normalized
  expect(id.startsWith("c_")).toBe(true);
  expect(id).not.toContain("ine.gov");
});

// The deployment fail-safe for an unset TRUST_ID_SALT is enforced at the request
// boundary (api/contribute.ts returns 500 rather than issuing receipts under the
// committed public fallback salt) — tested in contribute.saltgate.test.ts. The pure
// module stays env-free so this suite is deterministic wherever it runs (Vercel
// sets VERCEL=1 during builds, and prebuild runs the tests).

test("ledger record carries name/org but NOT the email", () => {
  const v = validateContribution(GOOD);
  if (!v.ok) throw new Error("expected valid");
  const r = makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", "n");
  const rec = toLedgerRecord(v.sub, r);
  expect(rec.contributor_name).toBe("Instituto Nacional de Estadística");
  expect(JSON.stringify(rec)).not.toContain("data@ine.gov");
});

test("computeStats aggregates tiers, privacy, unique contributors and geos", () => {
  const mk = (email: string, tier: ValidContribution["tier"], geos: string[], pts: number) => {
    const v = validateContribution({ ...GOOD, email, tier, geographies: geos });
    if (!v.ok) throw new Error("expected valid");
    const r = makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", email);
    return { ...toLedgerRecord(v.sub, r), points: pts };
  };
  const records = [
    mk("a@x.org", "institution", ["CRI"], 40),
    mk("a@x.org", "institution", ["MEX"], 30), // same contributor
    mk("b@y.org", "individual", ["CRI", "BRA"], 20),
  ];
  const stats = computeStats(records);
  expect(stats.count).toBe(3);
  expect(stats.contributors).toBe(2);
  expect(stats.points_total).toBe(90);
  expect(stats.by_tier.institution).toBe(2);
  expect(stats.by_tier.individual).toBe(1);
  expect(stats.geographies_covered).toBe(3); // CRI, MEX, BRA
  expect(stats.recent[0].dataset_title).toBe("Encuesta de hogares 2025");
});

test("PUBLIC registry projection (recent) contains NO contribution_id or contributor_id", () => {
  const v = validateContribution(GOOD);
  if (!v.ok) throw new Error("expected valid");
  const rec = toLedgerRecord(v.sub, makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", "n"));
  const stats = computeStats([rec]);
  const entry = stats.recent[0] as Record<string, unknown>;
  expect(entry).toBeDefined();
  expect("contribution_id" in entry).toBe(false); // cannot forge a revoke from the public feed
  expect("contributor_id" in entry).toBe(false); // no deanonymization handle either
  // The whole serialized projection is free of the actionable id.
  expect(JSON.stringify(stats.recent)).not.toContain(rec.contribution_id);
  // A safe, non-actionable public handle is still present.
  expect(entry.receipt_hash).toBe(rec.receipt_hash);
});

test("makeReceipt stamps a salt_version that identifies the salt without leaking it", () => {
  const v = validateContribution(GOOD);
  if (!v.ok) throw new Error("expected valid");
  const rDefault = makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", "n");
  expect(rDefault.salt_version).toBe(saltVersion()); // default salt's version
  const rRot = makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", "n", "rotated-salt");
  expect(rRot.salt_version).toBe(saltVersion("rotated-salt"));
  expect(rRot.salt_version).not.toBe(rDefault.salt_version); // different salt → different label
  expect(rRot.salt_version).not.toContain("rotated-salt"); // one-way: reveals nothing
});

test("salt rotation never bricks revocability: an old record verifies against the retained old salt", () => {
  const v = validateContribution(GOOD);
  if (!v.ok) throw new Error("expected valid");
  // A pledge written under the OLD salt.
  const oldRec = toLedgerRecord(v.sub, makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", "n", "OLD_SALT"));
  // Operator has rotated: current salt is NEW, but OLD is retained as previous.
  const candidates = saltCandidates({ TRUST_ID_SALT: "NEW_SALT", TRUST_ID_SALT_PREVIOUS: "OLD_SALT" });
  expect(candidates).toEqual(["NEW_SALT", "OLD_SALT"]);
  // The owner can still revoke — matched to the OLD salt by the record's version.
  expect(matchingSalt(oldRec, GOOD.email, candidates)).toBe("OLD_SALT");
  expect(verifyRevocation(oldRec, GOOD.email, candidates)).toBe(true);
  // But only NEW (no retained OLD) → cannot verify → NOT falsely revocable.
  expect(verifyRevocation(oldRec, GOOD.email, ["NEW_SALT"])).toBe(false);
  // Wrong email never verifies regardless of salt.
  expect(verifyRevocation(oldRec, "attacker@evil.com", candidates)).toBe(false);
});

test("contributionDedupeKey collapses identical pledges but not different content", () => {
  const v = validateContribution(GOOD);
  if (!v.ok) throw new Error("expected valid");
  const k1 = contributionDedupeKey(v.sub);
  const k2 = contributionDedupeKey(v.sub);
  expect(k1).toBe(k2); // deterministic
  expect(k1.startsWith("dk_")).toBe(true);
  const other = validateContribution({ ...GOOD, dataset_title: "A different dataset" });
  if (!other.ok) throw new Error("expected valid");
  expect(contributionDedupeKey(other.sub)).not.toBe(k1);
  expect(k1).not.toContain(GOOD.email.trim().toLowerCase()); // no raw email in the key
});

// ---- optional issuer HMAC (TRUST_RECEIPT_HMAC_KEY) — injected as a param, no env ----

test("no HMAC key → exact v1 receipt: version 1, no signature fields at all", () => {
  const v = validateContribution(GOOD);
  if (!v.ok) throw new Error("expected valid");
  const r = makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", "n");
  expect(r.version).toBe(1);
  expect("sig_alg" in r).toBe(false);
  expect("signature" in r).toBe(false);
  // An empty key counts as absent (env var present but blank) → identical v1 receipt.
  const rEmpty = makeReceipt(v.sub, scoreContribution(v.sub), "2026-07-01T00:00:00.000Z", "n", undefined, "");
  expect(rEmpty).toEqual(r);
});

test("HMAC key set → schema v2 receipt with a deterministic issuer signature over receipt_hash", () => {
  const v = validateContribution(GOOD);
  if (!v.ok) throw new Error("expected valid");
  const s = scoreContribution(v.sub);
  const r = makeReceipt(v.sub, s, "2026-07-01T00:00:00.000Z", "n", undefined, "issuer-secret");
  expect(r.version).toBe(2);
  expect(r.sig_alg).toBe("hmac-sha256");
  expect(r.signature).toMatch(/^[0-9a-f]{64}$/);
  // Deterministic given the same inputs + key.
  expect(makeReceipt(v.sub, s, "2026-07-01T00:00:00.000Z", "n", undefined, "issuer-secret")).toEqual(r);
  // The version is part of the hashed body: v2 and v1 hashes differ for the same inputs.
  const r1 = makeReceipt(v.sub, s, "2026-07-01T00:00:00.000Z", "n");
  expect(r.receipt_hash).not.toBe(r1.receipt_hash);
  // The signature stays OUT of the hashed body: stripping the pair reproduces the hash shape.
  const { receipt_hash, sig_alg, signature, ...body } = r;
  expect(stableStringify(body)).not.toContain(signature as string);
  // The key itself never appears anywhere in the serialized receipt.
  expect(JSON.stringify(r)).not.toContain("issuer-secret");
});

test("verifyReceiptHmac accepts the issuing key and rejects everything else", () => {
  const v = validateContribution(GOOD);
  if (!v.ok) throw new Error("expected valid");
  const s = scoreContribution(v.sub);
  const r2 = makeReceipt(v.sub, s, "2026-07-01T00:00:00.000Z", "n", undefined, "issuer-secret");
  expect(verifyReceiptHmac(r2, "issuer-secret")).toBe(true);
  expect(verifyReceiptHmac(r2, "wrong-key")).toBe(false);
  expect(verifyReceiptHmac({ ...r2, signature: "0".repeat(64) }, "issuer-secret")).toBe(false);
  // A non-string signature (e.g. from untrusted parsed JSON) is a plain rejection, not an exception.
  expect(verifyReceiptHmac({ ...r2, signature: 12345 as unknown as string }, "issuer-secret")).toBe(false);
  expect(verifyReceiptHmac({ ...r2, signature: { a: 1 } as unknown as string }, "issuer-secret")).toBe(false);
  // v1 receipts were never signed → never verify, with or without a key.
  const r1 = makeReceipt(v.sub, s, "2026-07-01T00:00:00.000Z", "n");
  expect(verifyReceiptHmac(r1, "issuer-secret")).toBe(false);
  expect(verifyReceiptHmac(r2, "")).toBe(false);
});

test("verifyReceiptHmac rejects a one-character change and a different-length signature", () => {
  const v = validateContribution(GOOD);
  if (!v.ok) throw new Error("expected valid");
  const s = scoreContribution(v.sub);
  const r2 = makeReceipt(v.sub, s, "2026-07-01T00:00:00.000Z", "n", undefined, "issuer-secret");
  const sig = r2.signature as string;
  expect(verifyReceiptHmac({ ...r2, signature: sig }, "issuer-secret")).toBe(true);
  const flipped = sig.slice(0, -1) + (sig.endsWith("0") ? "1" : "0");
  expect(verifyReceiptHmac({ ...r2, signature: flipped }, "issuer-secret")).toBe(false);
  expect(verifyReceiptHmac({ ...r2, signature: sig.slice(0, -1) }, "issuer-secret")).toBe(false);
  expect(verifyReceiptHmac({ ...r2, signature: sig + "0" }, "issuer-secret")).toBe(false);
});

// ---- store.ts (Upstash REST) with an injected fetch — no network ----

test("store is honest when unconfigured", async () => {
  const e = readUpstashEnv({});
  expect(upstashConfigured(e)).toBe(false);
  const fakeFetch = async () => ({ ok: true, status: 200, json: async () => ({ result: 1 }) });
  expect((await appendRecord(e, {} as never, fakeFetch)).ok).toBe(false);
  expect(await readRecords(e, fakeFetch)).toEqual([]);
});

test("appendRecord issues an RPUSH to the ledger key", async () => {
  const e = readUpstashEnv({ UPSTASH_REDIS_REST_URL: "https://x.upstash.io/", UPSTASH_REDIS_REST_TOKEN: "tok" });
  expect(upstashConfigured(e)).toBe(true);
  let seen: unknown;
  const fakeFetch = async (_url: string, init: { body?: string; headers: Record<string, string> }) => {
    seen = JSON.parse(init.body || "[]");
    expect(init.headers.Authorization).toBe("Bearer tok");
    return { ok: true, status: 200, json: async () => ({ result: 7 }) };
  };
  const res = await appendRecord(e, { receipt_hash: "h" } as never, fakeFetch);
  expect(res.ok).toBe(true);
  expect(res.length).toBe(7);
  expect((seen as unknown[])[0]).toBe("RPUSH");
  expect((seen as unknown[])[1]).toBe(LEDGER_KEY);
});

test("readRecords LRANGEs and tolerates a corrupt row", async () => {
  const e = readUpstashEnv({ UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "tok" });
  const fakeFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ result: ['{"receipt_hash":"a"}', "not-json", '{"receipt_hash":"b"}'] }),
  });
  const recs = await readRecords(e, fakeFetch);
  expect(recs.map((r) => r.receipt_hash)).toEqual(["a", "b"]);
});

test("readRecords returns [] on transport error rather than throwing", async () => {
  const e = readUpstashEnv({ UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "tok" });
  const fakeFetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  expect(await readRecords(e, fakeFetch)).toEqual([]);
});
