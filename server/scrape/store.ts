// Window-counter store for scrape observation — the stateful half of the
// detector. Same posture as server/http/rate-limit.ts (whose env reader we
// reuse): Upstash/Vercel-KV REST when configured, a bounded in-memory Map
// otherwise, degrade — never throw — on store errors. Detection READS must
// never cost a user request anything: the middleware calls record() inside
// waitUntil(), off the response path.
//
// Data model, per client IP, per tumbling window (default 10 min, aligned to
// windowStart = now - now % windowMs):
//   sc:{windowStart}:{ip}:pages    SET of distinct page paths        (SADD/SCARD)
//   sc:{windowStart}:{ip}:api      SET of distinct /api/v1+/feeds files
//   sc:{windowStart}:{ip}:data     SET of distinct /data files
//   sc:{windowStart}:{ip}:mcp     COUNTER of /api/mcp POSTs         (INCR)
//   sc:{windowStart}:{ip}:bulk    COUNTER of bulk-dump GETs (non-browser UAs)
//   sc:{windowStart}:{ip}:notable COUNTER of requests from notable UAs
//   sc:{windowStart}:{ip}:tripwire COUNTER of trap-path hits
// plus sc:once:{...} SET-NX keys for alert dedup. All keys carry a TTL of
// 2× the window, EXPIRE…NX on every touch (self-healing, same rationale as the
// rate limiter's pipeline — a counter must never survive its window).
//
// One record() call = ONE Upstash /pipeline round trip. CONCURRENCY CONTRACT:
// an Upstash pipeline is NOT atomic (their docs: commands from other clients
// can interleave), so a request must never have to observe the count at an
// EXACT value to see a threshold crossing — under parallel scraping the reads
// would skip integers and the crossing would be missed for the whole window.
// record() therefore returns a {prev, counts} pair built so that the request
// contributing a field's crossing always straddles it:
//   • touched counter → prev from that INCR's own atomic return value − 1
//     (exactly one concurrent request observes each integer);
//   • touched set     → prev from a SCARD issued BEFORE the SADD in the same
//     pipeline (pre ≤ T−1 for the member that makes the set reach T, post ≥ T);
//   • untouched field → prev = post-read (this request can't cross it).
// Worst case is a duplicate fire under a concurrent burst — the alert channel
// dedups via markOnce and PostHog absorbs dupes; a duplicate is strictly safer
// than a permanent per-window miss.

import { readRateLimitStore, type UpstashRestEnv } from "../http/rate-limit.js";

export type SetKind = "pages" | "api" | "data";
export type CounterKind = "mcp" | "bulk" | "notable" | "tripwire";

export interface WindowCounts {
  pages: number;
  apiFiles: number;
  dataFiles: number;
  mcp: number;
  bulk: number;
  notable: number;
  tripwire: number;
}

export const ZERO_COUNTS: WindowCounts = Object.freeze({
  pages: 0,
  apiFiles: 0,
  dataFiles: 0,
  mcp: 0,
  bulk: 0,
  notable: 0,
  tripwire: 0,
});

export interface RecordInput {
  ip: string;
  /** Distinct-member contribution of this request, if any. */
  set?: { kind: SetKind; member: string };
  /** Counter contributions of this request (e.g. a bulk GET from an AI UA
   *  increments both "bulk" and "notable"). */
  counters?: CounterKind[];
  windowMs: number;
  now: number;
}

export interface RecordResult {
  /** Post-increment counts for the whole window. */
  counts: WindowCounts;
  /** Pre-request counts, race-robust per the concurrency contract above —
   *  feed straight into evaluateFlags() as `prev`. */
  prev: WindowCounts;
  windowStart: number;
}

export interface ScrapeStore {
  record(input: RecordInput): Promise<RecordResult>;
  /** SET-NX-EX semantics: true exactly once per key per ttl — alert dedup. */
  markOnce(key: string, ttlSec: number, now: number): Promise<boolean>;
}

export const SET_FIELD: Record<SetKind, keyof WindowCounts> = {
  pages: "pages",
  api: "apiFiles",
  data: "dataFiles",
};
export const COUNTER_FIELD: Record<CounterKind, keyof WindowCounts> = {
  mcp: "mcp",
  bulk: "bulk",
  notable: "notable",
  tripwire: "tripwire",
};

/** Long harvested paths still count as one member each; cap the stored bytes. */
function trimMember(member: string): string {
  return member.length > 120 ? member.slice(0, 120) : member;
}

function windowStartOf(now: number, windowMs: number): number {
  return now - (now % windowMs);
}

// ————— in-memory implementation (dev / unconfigured / store-error fallback) —————

interface MemoryEntry {
  expiresAt: number;
  n?: number;
  set?: Set<string>;
}

const MAX_MEMORY_ENTRIES = 50_000;
const SWEEP_INTERVAL_MS = 30_000;

export function createMemoryScrapeStore(): ScrapeStore {
  const map = new Map<string, MemoryEntry>();
  let lastSweep = 0;

  function sweep(now: number): void {
    if (now - lastSweep < SWEEP_INTERVAL_MS) return;
    lastSweep = now;
    for (const [k, v] of map) if (v.expiresAt <= now) map.delete(k);
    // Same emergency valve as the rate limiter: evict oldest-inserted.
    while (map.size > MAX_MEMORY_ENTRIES) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  }

  function live(key: string, now: number): MemoryEntry | undefined {
    const e = map.get(key);
    if (!e) return undefined;
    if (e.expiresAt <= now) {
      map.delete(key);
      return undefined;
    }
    return e;
  }

  return {
    async record(input: RecordInput): Promise<RecordResult> {
      const now = input.now;
      sweep(now);
      const windowStart = windowStartOf(now, input.windowMs);
      const expiresAt = windowStart + input.windowMs * 2;
      const prefix = `sc:${windowStart}:${input.ip}`;

      const read = (): WindowCounts => {
        const counts: WindowCounts = { ...ZERO_COUNTS };
        for (const kind of Object.keys(SET_FIELD) as SetKind[]) {
          const e = live(`${prefix}:${kind}`, now);
          counts[SET_FIELD[kind]] = e?.set?.size ?? 0;
        }
        for (const kind of Object.keys(COUNTER_FIELD) as CounterKind[]) {
          const e = live(`${prefix}:${kind}`, now);
          counts[COUNTER_FIELD[kind]] = e?.n ?? 0;
        }
        return counts;
      };

      // Synchronous per call, so the pre/post snapshots are exact.
      const prev = read();

      if (input.set) {
        const key = `${prefix}:${input.set.kind}`;
        let e = live(key, now);
        if (!e) {
          e = { expiresAt, set: new Set() };
          map.set(key, e);
        }
        e.set!.add(trimMember(input.set.member));
      }
      for (const counter of input.counters ?? []) {
        const key = `${prefix}:${counter}`;
        let e = live(key, now);
        if (!e) {
          e = { expiresAt, n: 0 };
          map.set(key, e);
        }
        e.n = (e.n ?? 0) + 1;
      }

      return { counts: read(), prev, windowStart };
    },

    async markOnce(key: string, ttlSec: number, now: number): Promise<boolean> {
      sweep(now);
      const full = `sc:once:${key}`;
      if (live(full, now)) return false;
      map.set(full, { expiresAt: now + ttlSec * 1000, n: 1 });
      return true;
    },
  };
}

// ————— Upstash REST implementation —————

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Extract Upstash pipeline results ([{result}|{error}, …]) or throw.
 *  Errors at `lenient` indices (the best-effort EXPIRE…NX commands) resolve to
 *  null instead of throwing: the pipeline executes server-side even when one
 *  command errors, so throwing after the SADD/INCR writes landed would both
 *  degrade the wrapper to memory AND leave the just-written keys without a
 *  TTL — the exact leak the rate limiter defends against. */
function pipelineResults(payload: unknown, expected: number, lenient?: Set<number>): unknown[] {
  if (!Array.isArray(payload) || payload.length !== expected) {
    throw new Error("scrape store: unexpected pipeline shape");
  }
  return payload.map((entry, i) => {
    const rec = entry as Record<string, unknown>;
    if (rec && typeof rec === "object" && "error" in rec && rec.error) {
      if (lenient?.has(i)) return null;
      throw new Error(`scrape store: ${String(rec.error)}`);
    }
    return rec?.result;
  });
}

function toCount(v: unknown): number {
  const n = typeof v === "string" ? Number.parseInt(v, 10) : typeof v === "number" ? v : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Throws on any store/network error so the wrapper can fall back to memory. */
export function createUpstashScrapeStore(store: UpstashRestEnv, fetchImpl: FetchLike): ScrapeStore {
  async function pipeline(commands: unknown[][], lenient?: Set<number>): Promise<unknown[]> {
    const res = await fetchImpl(`${store.url}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${store.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(commands),
    });
    if (!res.ok) throw new Error(`scrape store: pipeline HTTP ${res.status}`);
    return pipelineResults(await res.json(), commands.length, lenient);
  }

  return {
    async record(input: RecordInput): Promise<RecordResult> {
      const windowStart = windowStartOf(input.now, input.windowMs);
      const ttlSec = Math.max(1, Math.ceil((input.windowMs * 2) / 1000));
      const prefix = `sc:${windowStart}:${input.ip}`;

      const commands: unknown[][] = [];
      const lenient = new Set<number>();
      let preScardIndex = -1;
      if (input.set) {
        // SCARD BEFORE the SADD: race-robust `prev` for this set (see the
        // concurrency contract in the module header).
        preScardIndex = commands.length;
        commands.push(["SCARD", `${prefix}:${input.set.kind}`]);
        commands.push(["SADD", `${prefix}:${input.set.kind}`, trimMember(input.set.member)]);
        lenient.add(commands.length); // = the index of the EXPIRE pushed next (same idiom below)
        commands.push(["EXPIRE", `${prefix}:${input.set.kind}`, ttlSec, "NX"]);
      }
      const incrIndex = new Map<CounterKind, number>();
      for (const counter of input.counters ?? []) {
        incrIndex.set(counter, commands.length);
        commands.push(["INCR", `${prefix}:${counter}`]);
        lenient.add(commands.length);
        commands.push(["EXPIRE", `${prefix}:${counter}`, ttlSec, "NX"]);
      }
      const readBase = commands.length;
      commands.push(
        ["SCARD", `${prefix}:pages`],
        ["SCARD", `${prefix}:api`],
        ["SCARD", `${prefix}:data`],
        ["GET", `${prefix}:mcp`],
        ["GET", `${prefix}:bulk`],
        ["GET", `${prefix}:notable`],
        ["GET", `${prefix}:tripwire`],
      );

      const results = await pipeline(commands, lenient);
      const counts: WindowCounts = {
        pages: toCount(results[readBase]),
        apiFiles: toCount(results[readBase + 1]),
        dataFiles: toCount(results[readBase + 2]),
        mcp: toCount(results[readBase + 3]),
        bulk: toCount(results[readBase + 4]),
        notable: toCount(results[readBase + 5]),
        tripwire: toCount(results[readBase + 6]),
      };
      const prev: WindowCounts = { ...counts };
      if (preScardIndex >= 0 && input.set) {
        prev[SET_FIELD[input.set.kind]] = toCount(results[preScardIndex]);
      }
      for (const [counter, idx] of incrIndex) {
        // The INCR return is this request's own atomic value: exactly one
        // concurrent request observes each integer, so crossings can't be
        // skipped. The trailing GET may already include later increments.
        const mine = toCount(results[idx]);
        const field = COUNTER_FIELD[counter];
        prev[field] = Math.max(0, mine - 1);
        if (mine > counts[field]) counts[field] = mine;
      }
      return { counts, prev, windowStart };
    },

    async markOnce(key: string, ttlSec: number): Promise<boolean> {
      const results = await pipeline([["SET", `sc:once:${key}`, "1", "EX", ttlSec, "NX"]]);
      return results[0] === "OK";
    },
  };
}

// ————— default wiring: configured store with silent memory fallback —————

const sharedMemory = createMemoryScrapeStore();
let warnedFallback = false;
let warnedUnconfigured = false;

// Per-instance circuit breaker for the shared Upstash store. The scrape counters share
// the security rate limiter's Redis by default, and the middleware issues one pipeline
// per counted request; if that DB starts erroring (quota pressure under a scrape burst),
// retrying it on every request would pile more load onto the exact store the rate limiter
// needs to stay cross-instance. After BREAKER_THRESHOLD consecutive record() errors we
// observe from per-instance memory for BREAKER_COOLDOWN_MS before probing Upstash again,
// so a struggling shared DB is left alone for the security limiter (whose own fail-open
// to per-instance memory is the thing we must not trigger). Set SCRAPE_REDIS_REST_URL/
// TOKEN to isolate the scrape counters entirely and avoid the contention up front.
const BREAKER_THRESHOLD = 5;
const BREAKER_COOLDOWN_MS = 30_000;
let breakerOpenUntil = 0;
let consecutiveErrors = 0;

/** Never throws, never rejects. Mirrors rateLimit()'s degrade-to-memory
 *  contract: cross-instance when Redis is configured, per-instance otherwise.
 *  SCRAPE_REDIS_REST_URL/TOKEN, when set, isolate these counters on their own
 *  database so observation volume can never eat the quota of the Redis that
 *  protects paid inference (the chat/MCP rate limiter); default is sharing it. */
export function scrapeStore(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): ScrapeStore {
  const dedicated =
    env.SCRAPE_REDIS_REST_URL && env.SCRAPE_REDIS_REST_TOKEN
      ? { url: env.SCRAPE_REDIS_REST_URL.replace(/\/+$/, ""), token: env.SCRAPE_REDIS_REST_TOKEN }
      : undefined;
  const rest = dedicated ?? readRateLimitStore(env);
  if (!rest) {
    if (!warnedUnconfigured) {
      warnedUnconfigured = true;
      console.warn(
        "[scrape] no KV_REST_API_URL/UPSTASH_REDIS_REST_URL — window counters are per-instance (detection degraded, not disabled)",
      );
    }
    return sharedMemory;
  }
  const upstash = createUpstashScrapeStore(rest, fetchImpl);
  return {
    async record(input) {
      // Breaker open: skip Upstash entirely so scrape traffic can't add load to a
      // store that is already failing (and that also backs the security limiter).
      if (input.now < breakerOpenUntil) return sharedMemory.record(input);
      try {
        const rec = await upstash.record(input);
        consecutiveErrors = 0;
        return rec;
      } catch (err) {
        if (!warnedFallback) {
          warnedFallback = true;
          console.warn(`[scrape] store error, using in-memory fallback: ${String(err)}`);
        }
        if (++consecutiveErrors >= BREAKER_THRESHOLD) {
          breakerOpenUntil = input.now + BREAKER_COOLDOWN_MS;
          consecutiveErrors = 0;
        }
        return sharedMemory.record(input);
      }
    },
    async markOnce(key, ttlSec, now) {
      if (now < breakerOpenUntil) return sharedMemory.markOnce(key, ttlSec, now);
      try {
        return await upstash.markOnce(key, ttlSec, now);
      } catch {
        return sharedMemory.markOnce(key, ttlSec, now);
      }
    },
  };
}
