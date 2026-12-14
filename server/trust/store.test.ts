// Store-layer tests (Upstash REST over an INJECTED fetch — no network): the O(1)
// lookup index (HGET, not a full LRANGE), the HSET-at-append index write + growth cap,
// idempotent revocation (SADD short-circuit), dedupe-key claiming (fail-open), and the
// transient-error RPUSH retry. Run with `bun test`.

import { test, expect } from "bun:test";
import {
  readUpstashEnv,
  upstashConfigured,
  appendRecord,
  appendRevocation,
  findRecordById,
  claimDedupeKey,
  releaseDedupeKey,
  LEDGER_KEY,
  LEDGER_INDEX_KEY,
  REVOCATIONS_KEY,
  REVOCATIONS_INDEX_KEY,
  DEDUPE_KEY,
} from "./store.js";
import type { LedgerRecord } from "./ledger.js";

const CONF = { UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "tok" };

test("readUpstashEnv: KV-only → configured (same precedence as rate limiter)", () => {
  const e = readUpstashEnv({
    KV_REST_API_URL: "https://kv.upstash.io/",
    KV_REST_API_TOKEN: "kt",
  });
  expect(upstashConfigured(e)).toBe(true);
  expect(e).toEqual({ url: "https://kv.upstash.io", token: "kt" });
});

test("readUpstashEnv: UPSTASH-only → configured", () => {
  expect(upstashConfigured(readUpstashEnv(CONF))).toBe(true);
});

test("readUpstashEnv: both set → KV wins; mixed pairs fall back per field", () => {
  expect(
    readUpstashEnv({
      KV_REST_API_URL: "https://kv.upstash.io",
      KV_REST_API_TOKEN: "kt",
      UPSTASH_REDIS_REST_URL: "https://x.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "ut",
    }),
  ).toEqual({ url: "https://kv.upstash.io", token: "kt" });
  expect(
    readUpstashEnv({
      KV_REST_API_URL: "https://kv.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "ut",
    }),
  ).toEqual({ url: "https://kv.upstash.io", token: "ut" });
});

test("readUpstashEnv: one half missing or empty → unconfigured", () => {
  expect(upstashConfigured(readUpstashEnv({ KV_REST_API_URL: "https://kv.upstash.io" }))).toBe(false);
  expect(upstashConfigured(readUpstashEnv({ KV_REST_API_TOKEN: "kt" }))).toBe(false);
  expect(
    upstashConfigured(
      readUpstashEnv({ KV_REST_API_URL: "", KV_REST_API_TOKEN: "kt" }),
    ),
  ).toBe(false);
  expect(upstashConfigured(readUpstashEnv({}))).toBe(false);
});

/** A fetch stub that records every Upstash command and answers each by its verb. */
function stub(byVerb: Record<string, unknown>, fallback: unknown = null) {
  const commands: (string | number)[][] = [];
  const fetchImpl = async (_url: string, init: { body?: string }) => {
    const cmd = JSON.parse(init.body || "[]") as (string | number)[];
    commands.push(cmd);
    const verb = String(cmd[0]);
    const result = verb in byVerb ? byVerb[verb] : fallback;
    return { ok: true, status: 200, json: async () => ({ result }) };
  };
  return { fetchImpl, commands };
}

const rec = (id: string): LedgerRecord =>
  ({ contribution_id: id, receipt_hash: "h", contributor_id: "c_x" } as unknown as LedgerRecord);

test("appendRecord RPUSHes the list AND HSETs the O(1) index (bounded by HLEN)", async () => {
  const e = readUpstashEnv(CONF);
  const { fetchImpl, commands } = stub({ RPUSH: 5, HLEN: 5, HSET: 1 });
  const res = await appendRecord(e, rec("d_aaaaaaaaaaaaaaaaaaaaaaaa"), fetchImpl);
  expect(res.ok).toBe(true);
  expect(res.length).toBe(5); // returns the RPUSH length, not the HSET result
  const verbs = commands.map((c) => c[0]);
  expect(verbs).toContain("RPUSH");
  expect(verbs).toContain("HSET");
  const hset = commands.find((c) => c[0] === "HSET")!;
  expect(hset[1]).toBe(LEDGER_INDEX_KEY);
  expect(hset[2]).toBe("d_aaaaaaaaaaaaaaaaaaaaaaaa"); // keyed by contribution_id
});

test("appendRecord skips the index when at the growth cap (HLEN >= MAX)", async () => {
  const e = readUpstashEnv(CONF);
  const { fetchImpl, commands } = stub({ RPUSH: 1, HLEN: 500_000, HSET: 1 });
  const res = await appendRecord(e, rec("d_bbbbbbbbbbbbbbbbbbbbbbbb"), fetchImpl);
  expect(res.ok).toBe(true); // append still succeeds
  expect(commands.map((c) => c[0])).not.toContain("HSET"); // but the index is not grown
});

test("appendRecord retries a transient RPUSH failure before succeeding", async () => {
  const e = readUpstashEnv(CONF);
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) return { ok: false, status: 503, json: async () => ({}) }; // transient
    return { ok: true, status: 200, json: async () => ({ result: 9 }) };
  };
  const res = await appendRecord(e, rec("d_cccccccccccccccccccccccc"), fetchImpl);
  expect(res.ok).toBe(true);
  expect(res.length).toBe(9);
  expect(calls).toBeGreaterThanOrEqual(2); // retried
});

test("findRecordById uses HGET (O(1)) and does NOT LRANGE when the index has the record", async () => {
  const e = readUpstashEnv(CONF);
  const { fetchImpl, commands } = stub({ HGET: JSON.stringify(rec("d_dddddddddddddddddddddddd")) });
  const hit = await findRecordById(e, "d_dddddddddddddddddddddddd", fetchImpl);
  expect(hit?.contribution_id).toBe("d_dddddddddddddddddddddddd");
  const verbs = commands.map((c) => c[0]);
  expect(verbs).toContain("HGET");
  expect(verbs).not.toContain("LRANGE"); // the DoS fix: no full-list scan on the hot path
  const hget = commands.find((c) => c[0] === "HGET")!;
  expect(hget[1]).toBe(LEDGER_INDEX_KEY);
});

test("findRecordById falls back to a full LRANGE scan on an index MISS (legacy record)", async () => {
  const e = readUpstashEnv(CONF);
  // HGET returns null (not in index) → scan the authoritative list.
  const { fetchImpl, commands } = stub({
    HGET: null,
    LRANGE: [JSON.stringify(rec("d_old")), JSON.stringify(rec("d_new"))],
  });
  const hit = await findRecordById(e, "d_old", fetchImpl);
  expect(hit?.contribution_id).toBe("d_old");
  const verbs = commands.map((c) => c[0]);
  expect(verbs).toContain("HGET");
  expect(verbs).toContain("LRANGE");
  expect(commands.find((c) => c[0] === "LRANGE")).toEqual(["LRANGE", LEDGER_KEY, 0, -1]);
});

test("appendRevocation is idempotent — read-only SISMEMBER hit (already revoked) → no RPUSH, no SADD", async () => {
  const e = readUpstashEnv(CONF);
  const { fetchImpl, commands } = stub({ SISMEMBER: 1, RPUSH: 1, SADD: 1 });
  const res = await appendRevocation(e, { contribution_id: "d_x", revocation_hash: "h" } as never, fetchImpl);
  expect(res.ok).toBe(true);
  expect(res.alreadyRevoked).toBe(true);
  const verbs = commands.map((c) => c[0]);
  expect(verbs).toContain("SISMEMBER");
  expect(commands.find((c) => c[0] === "SISMEMBER")![1]).toBe(REVOCATIONS_INDEX_KEY);
  expect(verbs).not.toContain("RPUSH"); // short-circuited
  expect(verbs).not.toContain("SADD"); // the probe never writes
});

test("appendRevocation appends a new tombstone, indexing it only AFTER the RPUSH", async () => {
  const e = readUpstashEnv(CONF);
  const { fetchImpl, commands } = stub({ SISMEMBER: 0, RPUSH: 4, SADD: 1 });
  const res = await appendRevocation(e, { contribution_id: "d_y", revocation_hash: "h" } as never, fetchImpl);
  expect(res.ok).toBe(true);
  expect(res.length).toBe(4);
  const verbs = commands.map((c) => c[0]);
  // Ordering is the trust-3 fix: probe (read-only) → durable tombstone → index.
  expect(verbs).toEqual(["SISMEMBER", "RPUSH", "SADD"]);
  const rpush = commands.find((c) => c[0] === "RPUSH")!;
  expect(rpush[1]).toBe(REVOCATIONS_KEY);
  const sadd = commands.find((c) => c[0] === "SADD")!;
  expect(sadd[1]).toBe(REVOCATIONS_INDEX_KEY);
  expect(sadd[2]).toBe("d_y");
});

test("appendRevocation NEVER indexes an id whose tombstone failed to persist (no lost revocation)", async () => {
  const e = readUpstashEnv(CONF);
  // RPUSH fails on every retry; SISMEMBER says "not yet revoked".
  const commands: (string | number)[][] = [];
  const fetchImpl = async (_url: string, init: { body?: string }) => {
    const cmd = JSON.parse(init.body || "[]") as (string | number)[];
    commands.push(cmd);
    if (cmd[0] === "RPUSH") return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ result: 0 }) };
  };
  const res = await appendRevocation(e, { contribution_id: "d_z", revocation_hash: "h" } as never, fetchImpl);
  expect(res.ok).toBe(false); // reported honestly — the contributor is told persisted:false
  expect(res.alreadyRevoked).toBeUndefined();
  // The id must NOT be in the idempotency index: a later retry has to reach the RPUSH
  // instead of short-circuiting as "already revoked" while the pledge stays published.
  expect(commands.map((c) => c[0])).not.toContain("SADD");
});

test("appendRevocation still appends when the idempotency probe itself errors", async () => {
  const e = readUpstashEnv(CONF);
  const commands: (string | number)[][] = [];
  const fetchImpl = async (_url: string, init: { body?: string }) => {
    const cmd = JSON.parse(init.body || "[]") as (string | number)[];
    commands.push(cmd);
    if (cmd[0] === "SISMEMBER") return { ok: false, status: 500, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ result: 2 }) };
  };
  const res = await appendRevocation(e, { contribution_id: "d_w", revocation_hash: "h" } as never, fetchImpl);
  expect(res.ok).toBe(true); // a duplicate row is harmless (readers dedupe); a lost revoke is not
  expect(commands.map((c) => c[0])).toContain("RPUSH");
});

test("claimDedupeKey: fresh key SADDs to the dedupe set; a repeat returns fresh:false", async () => {
  const e = readUpstashEnv(CONF);
  const fresh = stub({ SCARD: 3, SADD: 1 });
  expect((await claimDedupeKey(e, "dk_abc", fresh.fetchImpl)).fresh).toBe(true);
  expect(fresh.commands.find((c) => c[0] === "SADD")![1]).toBe(DEDUPE_KEY);

  const repeat = stub({ SCARD: 3, SADD: 0 });
  expect((await claimDedupeKey(e, "dk_abc", repeat.fetchImpl)).fresh).toBe(false);
});

test("claimDedupeKey fails OPEN (fresh:true) when unconfigured or on a store error", async () => {
  const unconf = readUpstashEnv({});
  expect((await claimDedupeKey(unconf, "dk_x", async () => ({ ok: true, status: 200, json: async () => ({}) }))).fresh).toBe(true);

  const e = readUpstashEnv(CONF);
  const err = async () => ({ ok: false, status: 500, json: async () => ({}) });
  expect((await claimDedupeKey(e, "dk_x", err)).fresh).toBe(true); // never blocks a real contribution
});

test("releaseDedupeKey SREMs the key (best-effort) so a stranded claim can be retried", async () => {
  const e = readUpstashEnv(CONF);
  const s = stub({ SREM: 1 });
  await releaseDedupeKey(e, "dk_strand", s.fetchImpl);
  const srem = s.commands.find((c) => c[0] === "SREM");
  expect(srem).toEqual(["SREM", DEDUPE_KEY, "dk_strand"]);

  // Never throws: unconfigured store issues no command, a store error is swallowed.
  const unconf = readUpstashEnv({});
  let called = false;
  await releaseDedupeKey(unconf, "dk_x", async () => { called = true; return { ok: true, status: 200, json: async () => ({}) }; });
  expect(called).toBe(false);
  const errFetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await releaseDedupeKey(e, "dk_x", errFetch); // resolves, does not reject
});
