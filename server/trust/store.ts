// Data Trust — durable ledger store (Upstash Redis REST).
//
// Functions in this repo are stateless (api/alerts-subscribe: "there is no
// subscriptions store"). The data trust needs a DURABLE, append-only ledger, so this
// introduces one deliberately — over Upstash's REST API, hit with plain `fetch` (no
// npm dependency, same style as every other provider in the repo). It is an
// append-only list: RPUSH each public LedgerRecord, LRANGE to read the registry.
//
// Honest-when-unconfigured (the alerts-subscribe pattern): with no Redis REST
// env (KV_REST_API_* or UPSTASH_REDIS_REST_*), `upstashConfigured()` is false and
// callers return { persisted:false, reason:"store_not_configured" } — the
// contributor still gets a valid receipt, we just don't pretend it was written
// to the shared ledger. Same precedence as the rate limiter (see redis-env.ts).

import type { LedgerRecord, RevocationRecord } from "./ledger.js";
import { readRedisRestEnv } from "../http/redis-env.js";

export const LEDGER_KEY = "trust:ledger:v1";
// Revocations live in a sibling append-only list (keeps each list single-typed, so the
// typed LRANGE parse in readRecords/readRevocations never mis-types a row).
export const REVOCATIONS_KEY = "trust:revocations:v1";
// O(1) lookup index: a HASH mapping contribution_id → the JSON LedgerRecord. Written
// alongside the append-only list so a revoke can HGET one field instead of LRANGE-ing
// the whole ledger (the revoke-DoS fix). The list stays the source of truth.
export const LEDGER_INDEX_KEY = "trust:ledger:index:v1";
// SET of already-revoked contribution_ids — a read-only SISMEMBER probe makes a repeat
// revoke idempotent without re-scanning the revocations list. The SADD happens only
// AFTER the RPUSH tombstone persists (see appendRevocation): indexing first would turn
// a failed tombstone write into a permanently "already revoked" — yet still published —
// contribution.
export const REVOCATIONS_INDEX_KEY = "trust:revocations:index:v1";
// SET of contribution dedupe keys (contributor_id+title+description) — rejects a flood
// of identical pledges from the same contributor before they hit the durable ledger.
export const DEDUPE_KEY = "trust:ledger:dedupe:v1";
// Hard growth ceiling on the index/dedupe SETs+HASH so a hostile append loop cannot
// grow Redis without bound; past the cap we stop indexing (list + scan still work).
export const MAX_INDEX = 500_000;

export interface UpstashEnv {
  url?: string;
  token?: string;
}

export function readUpstashEnv(env: Record<string, string | undefined>): UpstashEnv {
  const r = readRedisRestEnv(env);
  return r ? { url: r.url, token: r.token } : {};
}

export function upstashConfigured(e: UpstashEnv): boolean {
  return !!(e.url && e.token);
}

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Run one Upstash REST command: POST the command array, Bearer-authed.
 *  e.g. cmd(["RPUSH", key, value]) → { result: <n> }. Throws on transport/HTTP error
 *  so callers can degrade gracefully. */
async function cmd(e: UpstashEnv, command: (string | number)[], fetchImpl: FetchLike): Promise<unknown> {
  const res = await fetchImpl(e.url!, {
    method: "POST",
    headers: { Authorization: `Bearer ${e.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  if (!res.ok) throw new Error(`upstash ${res.status}`);
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data && typeof data === "object" && "error" in data && data.error) throw new Error(String(data.error));
  return (data as { result?: unknown }).result;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Run one command with a small bounded backoff — a transient Upstash blip (a 5xx or a
 *  dropped connection) shouldn't silently lose a durable append. Throws after the last
 *  attempt so the caller can still degrade to ok:false. */
async function cmdWithRetry(
  e: UpstashEnv,
  command: (string | number)[],
  fetchImpl: FetchLike,
  attempts = 3,
): Promise<unknown> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await cmd(e, command, fetchImpl);
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) await sleep(100 * (i + 1));
    }
  }
  throw lastErr;
}

/** Best-effort maintenance of the O(1) lookup index — NEVER fails the append (the list
 *  is the source of truth; the index is an optimization). Bounded by MAX_INDEX. */
async function indexRecord(e: UpstashEnv, record: LedgerRecord, fetchImpl: FetchLike): Promise<void> {
  if (!record.contribution_id) return;
  try {
    const size = await cmd(e, ["HLEN", LEDGER_INDEX_KEY], fetchImpl);
    if (typeof size === "number" && size >= MAX_INDEX) return; // cap growth
    await cmd(e, ["HSET", LEDGER_INDEX_KEY, record.contribution_id, JSON.stringify(record)], fetchImpl);
  } catch {
    // Index write failed — fine; findRecordById falls back to a full scan.
  }
}

/** Append one public record to the durable ledger. Returns ok:false (never throws)
 *  so the function can still hand back the receipt when the store is down. The RPUSH is
 *  retried on a transient error before giving up; the O(1) index is then updated
 *  best-effort. */
export async function appendRecord(
  e: UpstashEnv,
  record: LedgerRecord,
  fetchImpl: FetchLike,
): Promise<{ ok: boolean; length?: number; error?: string }> {
  if (!upstashConfigured(e)) return { ok: false, error: "store_not_configured" };
  let length: number | undefined;
  try {
    const result = await cmdWithRetry(e, ["RPUSH", LEDGER_KEY, JSON.stringify(record)], fetchImpl);
    length = typeof result === "number" ? result : undefined;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "append_failed" };
  }
  await indexRecord(e, record, fetchImpl);
  return { ok: true, length };
}

/** Claim a contribution dedupe key. `fresh:false` means an identical pledge from this
 *  contributor was already recorded, so the caller should skip the durable append.
 *  Fails OPEN (fresh:true) on any store error or when unconfigured — a dedupe blip must
 *  never block a genuine contribution. Bounded by MAX_INDEX. */
export async function claimDedupeKey(
  e: UpstashEnv,
  key: string,
  fetchImpl: FetchLike,
): Promise<{ fresh: boolean }> {
  if (!upstashConfigured(e) || !key) return { fresh: true };
  try {
    const size = await cmd(e, ["SCARD", DEDUPE_KEY], fetchImpl);
    if (typeof size === "number" && size >= MAX_INDEX) return { fresh: true }; // cap: stop deduping
    const added = await cmd(e, ["SADD", DEDUPE_KEY, key], fetchImpl);
    return { fresh: added !== 0 };
  } catch {
    return { fresh: true };
  }
}

/** Release a dedupe key claimed by claimDedupeKey. Best-effort SREM, never throws.
 *  Ordering is load-bearing (same lesson as appendRevocation's index-after-write): the
 *  dedupe key is SADD-ed BEFORE the durable RPUSH, so if the append then fails, the key
 *  must be released or an identical retry is stranded forever as a phantom "duplicate"
 *  that never actually persisted. Caller releases only when it claimed the key AND the
 *  append did not land. A miss here costs at worst one un-deduped retry — never a lost
 *  contribution. */
export async function releaseDedupeKey(e: UpstashEnv, key: string, fetchImpl: FetchLike): Promise<void> {
  if (!upstashConfigured(e) || !key) return;
  try {
    await cmd(e, ["SREM", DEDUPE_KEY, key], fetchImpl);
  } catch {
    // Fine — the key simply lingers; the next identical retry is rejected as a duplicate
    // but the flood-protection invariant is preserved, and manual cleanup is possible.
  }
}

/** Read the most recent `limit` records (oldest→newest within the window). Returns []
 *  when the store is unconfigured or unreachable — the registry then shows empty,
 *  never a crash. */
export async function readRecords(e: UpstashEnv, fetchImpl: FetchLike, limit = 500): Promise<LedgerRecord[]> {
  return readList<LedgerRecord>(e, LEDGER_KEY, fetchImpl, limit);
}

/** Find one contribution by id. Fast path: HGET the O(1) index (one field, no scan) —
 *  this is the revoke-DoS fix, so a revoke no longer LRANGEs the entire ledger. Fallback:
 *  a legacy record written before the index existed isn't in the hash, so on an index
 *  MISS we scan the full append-only list once (`LRANGE 0 -1`) — an old pledge must
 *  always stay revocable. Returns null if absent or the store is unconfigured/unreachable. */
export async function findRecordById(
  e: UpstashEnv,
  contribution_id: string,
  fetchImpl: FetchLike,
): Promise<LedgerRecord | null> {
  if (!upstashConfigured(e)) return null;
  // Fast path: O(1) hash lookup.
  try {
    const hit = await cmd(e, ["HGET", LEDGER_INDEX_KEY, contribution_id], fetchImpl);
    if (typeof hit === "string") {
      try {
        const r = JSON.parse(hit) as LedgerRecord;
        if (r.contribution_id === contribution_id) return r;
      } catch {
        // Corrupt index entry — fall through to the authoritative list scan.
      }
    }
  } catch {
    // Index unavailable — fall through to the list scan.
  }
  // Fallback: legacy records not yet in the index. Scans the whole list ONCE.
  try {
    const result = await cmd(e, ["LRANGE", LEDGER_KEY, 0, -1], fetchImpl);
    if (!Array.isArray(result)) return null;
    for (const item of result) {
      if (typeof item !== "string") continue;
      try {
        const r = JSON.parse(item) as LedgerRecord;
        if (r.contribution_id === contribution_id) return r;
      } catch {
        // Skip a corrupt row.
      }
    }
    return null;
  } catch {
    return null;
  }
}

/** Append a revocation tombstone to the sibling list. Idempotent via a READ-ONLY
 *  SISMEMBER probe against the revocations index, so a repeated revoke is a cheap no-op
 *  instead of a growing pile of duplicate rows. Ordering is load-bearing: the id enters
 *  the index (SADD) only AFTER the RPUSH tombstone durably exists — writing the index
 *  first meant a failed RPUSH left the id permanently indexed, so every later revoke
 *  short-circuited as "already revoked" while no read path ever saw a tombstone: a
 *  silently lost consent revocation. The index is best-effort (like indexRecord); a
 *  rare duplicate tombstone row is harmless because readers dedupe into a Set. Same
 *  honest-when-unconfigured contract as appendRecord — never throws. RPUSH is retried
 *  on a transient error before giving up. */
export async function appendRevocation(
  e: UpstashEnv,
  rev: RevocationRecord,
  fetchImpl: FetchLike,
): Promise<{ ok: boolean; length?: number; error?: string; alreadyRevoked?: boolean }> {
  if (!upstashConfigured(e)) return { ok: false, error: "store_not_configured" };
  if (rev.contribution_id) {
    try {
      const member = await cmd(e, ["SISMEMBER", REVOCATIONS_INDEX_KEY, rev.contribution_id], fetchImpl);
      if (member === 1) return { ok: true, alreadyRevoked: true }; // idempotent: already revoked
    } catch {
      // Index unavailable — fall through and append (the read-time tombstone still applies).
    }
  }
  let length: number | undefined;
  try {
    const result = await cmdWithRetry(e, ["RPUSH", REVOCATIONS_KEY, JSON.stringify(rev)], fetchImpl);
    length = typeof result === "number" ? result : undefined;
  } catch (err) {
    // The tombstone did NOT persist, so the id must NOT enter the idempotency index.
    return { ok: false, error: err instanceof Error ? err.message : "append_failed" };
  }
  // Only after the tombstone durably exists: best-effort index write. A miss here costs
  // at worst a duplicate row on a future retry — never a lost revocation.
  if (rev.contribution_id) {
    try {
      await cmd(e, ["SADD", REVOCATIONS_INDEX_KEY, rev.contribution_id], fetchImpl);
    } catch {
      // Fine — readers consult the list, not the set.
    }
  }
  return { ok: true, length };
}

/** Read revocation tombstones (revocations are cheap; default to a larger window so an
 *  old contribution can always be found revoked). */
export async function readRevocations(e: UpstashEnv, fetchImpl: FetchLike, limit = 1000): Promise<RevocationRecord[]> {
  return readList<RevocationRecord>(e, REVOCATIONS_KEY, fetchImpl, limit);
}

/** Shared LRANGE reader: parse each JSON row, skip corrupt ones, [] on any failure. */
async function readList<T>(e: UpstashEnv, key: string, fetchImpl: FetchLike, limit: number): Promise<T[]> {
  if (!upstashConfigured(e)) return [];
  try {
    const start = -Math.abs(limit);
    const result = await cmd(e, ["LRANGE", key, start, -1], fetchImpl);
    if (!Array.isArray(result)) return [];
    const out: T[] = [];
    for (const item of result) {
      if (typeof item !== "string") continue;
      try {
        out.push(JSON.parse(item) as T);
      } catch {
        // Skip a corrupt row rather than failing the whole read.
      }
    }
    return out;
  } catch {
    return [];
  }
}
