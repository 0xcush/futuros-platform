// Shared rate limiter: in-memory by default, cross-instance via Upstash when set.
//
// The existing per-endpoint `buckets` Maps (api/chat.ts, api/mcp.ts) never expire
// stale keys and grow unbounded — a long-running instance leaks memory. This
// replacement:
//   • sweeps expired buckets periodically AND enforces a HARD entry cap (evicting
//     oldest, insertion-ordered) so the Map can never grow without bound;
//   • when a Redis REST store is configured (Vercel-KV `KV_REST_API_*` or native
//     `UPSTASH_REDIS_REST_*`), applies a cross-instance ceiling via a single
//     pipelined INCR + EXPIRE…NX + PTTL round trip (atomic enough that a counter
//     can never be created without a TTL attempt), falling back to the in-memory
//     limiter on ANY store error — it never throws, so a flaky store degrades to
//     per-instance limiting rather than 500s.
//
// Two additions guard the failure mode that fail-open creates on serverless:
//
//   • CIRCUIT BREAKER. The middleware and the scrape counters share this Redis,
//     so a DB under quota/latency pressure sees every single request retry it —
//     the limiter re-degrades on each one, adding a doomed round trip to the hot
//     path of the exact store it needs back. After BREAKER_THRESHOLD consecutive
//     errors we stop calling Upstash for BREAKER_COOLDOWN_MS, then re-probe.
//     Same shape and naming as server/scrape/store.ts's breaker.
//
//   • FAIL-CLOSED MODE (`failClosed`, opt-in per call). Fail-open is right for
//     cheap read endpoints — consensus reads, contribute stats, backlog must
//     keep working through an Upstash outage — but on serverless it multiplies
//     every cap by the live instance count, and for the PAID surfaces (chat,
//     MCP) that removes the only ceiling on inference + paid-search spend. Those
//     callers pass `failClosed: true`. DEFAULT STAYS FAIL-OPEN — do not flip it.
//     Unconfigured is deliberately NOT the same as erroring. A store that is
//     configured and then fails is the attacker-reachable transition this exists
//     to catch. A store that was NEVER configured is an operator steady state —
//     local dev, a self-hoster, or a Vercel project missing the env var — and it
//     stays fail-open with a loud warning, because 503-ing every chat turn on
//     deploy is a worse outage than the spend it would prevent. Set
//     RATE_LIMIT_REQUIRE_STORE=1 once the store is known to be provisioned to
//     make a missing store a hard fault too (see `onManagedDeployment`).
//
//   • DEGRADED CEILING (`degradedMax`), because fail-closed alone is too blunt.
//     Shipped as a bare refusal, it took /api/chat and /api/mcp fully down on
//     2026-09-08: the Upstash endpoint stopped answering ("fetch failed"), and
//     for ~21h every chat turn came back `rate_limited` while the product looked
//     configured and healthy. A store outage must not be a product outage — that
//     is the same self-inflicted denial of service the unconfigured branch below
//     refuses to commit, and an unreachable store is if anything MORE likely than
//     a missing env var. So a fail-closed caller may name a much tighter
//     per-isolate ceiling to fall back to: spend stays bounded (a small cap times
//     the live instance count, not the full one), the product stays up, and the
//     logs say it is degraded. A caller that names no `degradedMax` still gets
//     the bare refusal, and RATE_LIMIT_REQUIRE_STORE=1 overrides the fallback for
//     an operator who would rather refuse than serve unmetered.
//
// Dependency-light: a plain `fetch` to the Upstash REST endpoint, mirroring
// server/consensus/store.ts and server/trust/store.ts.

import { readRedisRestEnv } from "./redis-env.js";

export interface RateLimitOptions {
  /** Max requests permitted per window (inclusive). The (max+1)-th is limited. */
  max: number;
  /** Rolling window length in milliseconds. */
  windowMs: number;
  /** Refuse (verdict `unavailable`) instead of degrading to the per-isolate
   *  memory limiter at the FULL `max` when the cross-instance store cannot be
   *  consulted. Opt-in, for surfaces where an unbounded admission is expensive. */
  failClosed?: boolean;
  /** Tight per-isolate ceiling to fall back to while the store is unavailable,
   *  instead of refusing outright. Only read when `failClosed` is set. Size it
   *  well below `max`: it is charged per live instance, so the effective ceiling
   *  is this number times the instance count. Absent → bare refusal. */
  degradedMax?: number;
}

export interface RateLimitResult {
  limited: boolean;
  /** Seconds until the caller may retry (0 when not limited). */
  retryAfter: number;
  /** Set only on a `failClosed` refusal: the request was NOT over its ordinary
   *  quota, the shared store could not be consulted (and either the caller named
   *  no `degradedMax`, or the request also exceeded that tighter fallback).
   *  Callers surface this as a distinct "temporarily unavailable" message;
   *  `limited` stays true so a caller that only reads `limited` still refuses. */
  unavailable?: boolean;
  /** Set on an ADMITTED request that was charged against the tight `degradedMax`
   *  ceiling because the shared store was unavailable. Purely informational —
   *  for logging and health surfaces; the request proceeds. */
  degraded?: boolean;
}

/** One bucket to charge. Several can share a single pipelined round trip. */
export interface RateLimitSpec extends RateLimitOptions {
  key: string;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/** A bounded, self-sweeping in-memory limiter. Exposed as a factory so tests can
 *  drive a small cap and inject `now` deterministically. */
export function createMemoryLimiter(maxEntries = 50_000, sweepIntervalMs = 30_000) {
  const buckets = new Map<string, Bucket>();
  let lastSweep = 0;

  function sweep(now: number): void {
    if (now - lastSweep < sweepIntervalMs) return;
    lastSweep = now;
    for (const [key, b] of buckets) {
      if (now > b.resetAt) buckets.delete(key);
    }
  }

  /** Drop enough entries to stay under the hard cap. Prefers expired buckets;
   *  falls back to evicting the oldest (Map preserves insertion order). */
  function enforceCap(now: number): void {
    if (buckets.size < maxEntries) return;
    for (const [key, b] of buckets) {
      if (buckets.size < maxEntries) break;
      if (now > b.resetAt) buckets.delete(key);
    }
    while (buckets.size >= maxEntries) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }

  function check(key: string, opts: RateLimitOptions, now: number = Date.now()): RateLimitResult {
    sweep(now);
    const b = buckets.get(key);
    if (!b || now > b.resetAt) {
      enforceCap(now);
      buckets.set(key, { count: 1, resetAt: now + opts.windowMs });
      return { limited: false, retryAfter: 0 };
    }
    b.count += 1;
    if (b.count > opts.max) {
      return { limited: true, retryAfter: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
    }
    return { limited: false, retryAfter: 0 };
  }

  return {
    check,
    reset: () => buckets.clear(),
    size: () => buckets.size,
  };
}

const defaultLimiter = createMemoryLimiter();

export type UpstashRestEnv = import("./redis-env.js").RedisRestEnv;

/** Resolve a Redis REST config from env, supporting both name conventions. Returns
 *  null when unconfigured (the common case) so callers use the in-memory path. */
export function readRateLimitStore(
  env: Record<string, string | undefined> = process.env,
): UpstashRestEnv | null {
  return readRedisRestEnv(env);
}

/** True only on a real hosted deployment, where "no Redis configured" is an
 *  operator mistake rather than the normal case. A laptop (`bun test`, `vite`)
 *  and a self-hoster on their own box set none of these, and `vercel dev` sets
 *  VERCEL_ENV=development — all three must keep a working chat with no Redis at
 *  all, so they stay fail-open even when the caller asked for fail-closed. */
export function onManagedDeployment(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.VERCEL_ENV === "development") return false;
  return Boolean(env.VERCEL) || env.VERCEL_ENV === "production";
}

type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    /** Set only by the health probe, which bounds its own round trip. */
    signal?: AbortSignal;
  },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Cross-instance limit via ONE Upstash REST `/pipeline` round trip per BATCH:
 *  INCR + EXPIRE…NX + PTTL for each spec, in order. The previous two-call shape
 *  (INCR, then EXPIRE only when count===1) had a fatal gap: any failure between
 *  the calls — a store blip, a killed function — left the freshly created counter
 *  with NO TTL, and since count===1 never recurs on an immortal key, the EXPIRE
 *  was never retried. Once the count crossed `max`, that IP was rate-limited on
 *  every request FOREVER, until someone hand-deleted the Redis key. The pipeline
 *  closes both halves of that gap:
 *    • one HTTP request — the server executes the whole batch once it arrives,
 *      so the store can never observe the INCR without its EXPIRE attempt;
 *    • EXPIRE…NX (Redis ≥ 7, supported by Upstash) sets a TTL only when the
 *      key has none, so it is safe to send on EVERY request — it starts each
 *      window AND self-heals any counter that somehow lost its expiry.
 *  Batching several specs matters because each bucket is otherwise another
 *  serial REST round trip on the hot path: /api/chat charges three (per-IP,
 *  per-minute global, hourly global) and six more for a briefing surcharge.
 *  PTTL rides along so `retryAfter` reports the seconds actually left in the
 *  window instead of a full fresh window. Throws on any store error so
 *  `rateLimitBatch` can fall back (or fail closed). Exported for direct testing. */
export async function upstashRateLimitBatch(
  store: UpstashRestEnv,
  specs: RateLimitSpec[],
  fetchImpl: FetchLike,
): Promise<RateLimitResult[]> {
  const call = async (url: string, payload: unknown): Promise<unknown> => {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${store.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`upstash ${res.status}`);
    return res.json();
  };

  const redisKeys = specs.map((s) => `rl:${s.key}`);
  const windowSecs = specs.map((s) => Math.max(1, Math.ceil(s.windowMs / 1000)));
  const commands: unknown[] = [];
  for (let i = 0; i < specs.length; i++) {
    commands.push(
      ["INCR", redisKeys[i]],
      ["EXPIRE", redisKeys[i], windowSecs[i], "NX"],
      ["PTTL", redisKeys[i]],
    );
  }

  const rows = (await call(`${store.url}/pipeline`, commands)) as Array<{
    result?: unknown;
    error?: string;
  }>;
  if (!Array.isArray(rows) || rows.length < commands.length) {
    throw new Error("upstash: malformed pipeline response");
  }

  const out: RateLimitResult[] = [];
  for (let i = 0; i < specs.length; i++) {
    const [incrRow, expireRow, pttlRow] = rows.slice(i * 3, i * 3 + 3);
    if (!incrRow || typeof incrRow !== "object") {
      throw new Error("upstash: malformed pipeline response");
    }
    if (incrRow.error) throw new Error(String(incrRow.error));
    const count = typeof incrRow.result === "number" ? incrRow.result : Number(incrRow.result);
    if (!Number.isFinite(count)) throw new Error("upstash: non-numeric INCR result");

    // A store that rejects the NX flag (pre-Redis-7 syntax) would still leave the
    // counter immortal, so retry as a plain EXPIRE — genuinely best-effort this
    // time: the INCR already succeeded, so a failure here must not discard its
    // verdict by throwing.
    if (expireRow?.error) {
      try {
        await call(store.url, ["EXPIRE", redisKeys[i], windowSecs[i]]);
      } catch {
        /* best-effort */
      }
    }

    const pttlMs = Number(pttlRow?.result);
    const retryAfter =
      Number.isFinite(pttlMs) && pttlMs > 0
        ? Math.max(1, Math.ceil(pttlMs / 1000))
        : windowSecs[i];
    out.push(count > specs[i].max ? { limited: true, retryAfter } : { limited: false, retryAfter: 0 });
  }
  return out;
}

/** Single-bucket convenience over `upstashRateLimitBatch`. Exported for testing. */
export async function upstashRateLimit(
  store: UpstashRestEnv,
  key: string,
  opts: RateLimitOptions,
  fetchImpl: FetchLike,
): Promise<RateLimitResult> {
  const [only] = await upstashRateLimitBatch(store, [{ key, ...opts }], fetchImpl);
  return only;
}

// Degraded-mode visibility. The memory fallback is deliberate (a flaky store
// must never 500 requests), but on serverless it silently multiplies every cap
// by the number of concurrent instances — and each admitted chat request is
// expensive (multiple model rounds plus paid search calls). Warn ONCE per
// instance so the degradation shows up in logs instead of only in the bill:
// once when a configured store starts erroring, once when no store is
// configured at all on a platform deployment (local dev stays quiet — running
// without Redis there is the normal case, not a misconfiguration), and once the
// first time a fail-closed caller is actually REFUSED, which is a user-visible
// outage an operator must see immediately rather than infer from traffic.
let warnedStoreError = false;
let warnedUnconfigured = false;
let warnedFailClosed = false;
let warnedDegraded = false;

// Per-instance circuit breaker for the shared Upstash store. The middleware
// counts one write per matched request and the scrape counters default to this
// same DB, so when it starts erroring (quota pressure, latency) EVERY request
// would otherwise retry it and re-degrade — piling doomed round trips onto the
// store the limiter needs back, and adding that latency to the hot path. After
// BREAKER_THRESHOLD consecutive errors we stop calling Upstash for
// BREAKER_COOLDOWN_MS, then re-probe with the next request. Mirrors the breaker
// in server/scrape/store.ts. While the breaker is open, fail-open callers get
// per-instance limiting and fail-closed callers get refused — the breaker never
// silently widens a cap it was opened to protect.
const BREAKER_THRESHOLD = 5;
const BREAKER_COOLDOWN_MS = 30_000;
let breakerOpenUntil = 0;
let consecutiveErrors = 0;

/** Retry hint on a fail-closed refusal: the breaker cooldown, so a client that
 *  honours it retries once the store has actually been re-probed. */
const UNAVAILABLE_RETRY_AFTER = Math.ceil(BREAKER_COOLDOWN_MS / 1000);

function unavailable(): RateLimitResult {
  if (!warnedFailClosed) {
    warnedFailClosed = true;
    console.warn(
      "[rate-limit] shared store unavailable; refusing fail-closed (paid) requests rather than admitting them per-instance",
    );
  }
  return { limited: true, retryAfter: UNAVAILABLE_RETRY_AFTER, unavailable: true };
}

/** The fallback verdict for a fail-closed spec that named a `degradedMax`: charge
 *  the tight ceiling in per-isolate memory and keep serving. Over that ceiling the
 *  refusal still reads as `unavailable`, because the caller is not over the quota
 *  the product advertises — it is over an emergency one they cannot see. The
 *  bucket lives in its own `deg:` namespace so it never shares a counter with the
 *  same key's ordinary (much larger) fail-open bucket. */
function degradedCheck(spec: RateLimitSpec, degradedMax: number, now: number): RateLimitResult {
  if (!warnedDegraded) {
    warnedDegraded = true;
    console.warn(
      "[rate-limit] shared store unavailable; serving fail-closed (paid) requests under the tight per-instance ceiling",
    );
  }
  const r = defaultLimiter.check(
    `deg:${spec.key}`,
    { max: degradedMax, windowMs: spec.windowMs },
    now,
  );
  if (!r.limited) return { limited: false, retryAfter: 0, degraded: true };
  return { limited: true, retryAfter: r.retryAfter, unavailable: true };
}

/** What actually broke, for the operator. `fetch failed` is undici's single
 *  wrapper for DNS failure, connection refused, TLS error and connect timeout
 *  alike — unactionable on its own, and it is exactly what a dead Upstash DB
 *  produces. The transport code rides in `cause.code`; the cause MESSAGE does
 *  not, because it embeds the store hostname. */
function storeErrorDetail(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  const cause = (e as { cause?: unknown } | null)?.cause;
  const code =
    cause && typeof cause === "object" && "code" in cause
      ? String((cause as { code: unknown }).code)
      : undefined;
  return code ? `${message} (${code})` : message;
}

/** Charge several buckets in ONE store round trip and return a verdict per spec,
 *  in the order given. NEVER throws. `failClosed` is per-spec: a store outage
 *  puts those specs on their `degradedMax` ceiling (or refuses them outright when
 *  they named none) and still degrades the rest to the full in-memory limiter.
 *
 *  Ordering caveat for callers: a batch charges EVERY bucket in it, so buckets
 *  that must short-circuit (a cheap per-IP cap that should stop an abusive
 *  client from also draining a shared global budget) belong in an EARLIER call,
 *  not the same batch. */
export async function rateLimitBatch(
  specs: RateLimitSpec[],
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  now: number = Date.now(),
): Promise<RateLimitResult[]> {
  if (specs.length === 0) return [];
  // An operator who set RATE_LIMIT_REQUIRE_STORE=1 has said the shared store is
  // required, so they get the bare refusal even where a `degradedMax` exists.
  const strict = env.RATE_LIMIT_REQUIRE_STORE === "1" && onManagedDeployment(env);
  const degrade = (): RateLimitResult[] =>
    specs.map((s) => {
      if (!s.failClosed) return defaultLimiter.check(s.key, s, now);
      if (strict || s.degradedMax === undefined) return unavailable();
      return degradedCheck(s, s.degradedMax, now);
    });

  const store = readRateLimitStore(env);
  if (!store) {
    if (!warnedUnconfigured && env.VERCEL) {
      warnedUnconfigured = true;
      console.warn(
        "[rate-limit] no KV_REST_API_* / UPSTASH_REDIS_REST_* configured; limits are per-instance only",
      );
    }
    // Unconfigured ≠ erroring, and this branch deliberately does NOT fail closed
    // by default even on a managed deployment.
    //
    // The finding this whole mechanism answers is a store that DEGRADES under
    // load — the middleware and the scrape counters hammer the same Redis, it
    // hits quota, and the only ceiling on paid inference silently evaporates.
    // That is the `catch` path below, and it never returns to the full cap.
    // "Never configured at all" is a different situation: it is a steady state
    // an operator can see in the logs, not an attacker-reachable transition, and
    // a deployment running that way today is already running without
    // cross-instance limits. Refusing every chat and MCP request the moment this
    // ships would convert a missing env var into a total outage of the
    // platform's flagship surface — a self-inflicted denial of service strictly
    // worse than the unmetered spend it prevents.
    //
    // So it stays fail-open here and shouts in the logs. An operator who has
    // confirmed the store really is provisioned sets RATE_LIMIT_REQUIRE_STORE=1
    // to make a missing store a hard fault, which is the correct end state — but
    // it is opt-in, so turning it on is a deliberate act with a known blast
    // radius rather than a side effect of deploying this commit.
    if (!strict) {
      return specs.map((s) => defaultLimiter.check(s.key, s, now));
    }
    return degrade();
  }

  // Breaker open: skip the store entirely so a failing DB isn't handed another
  // request to time out on.
  if (now < breakerOpenUntil) return degrade();

  try {
    const out = await upstashRateLimitBatch(store, specs, fetchImpl);
    consecutiveErrors = 0;
    return out;
  } catch (e) {
    if (!warnedStoreError) {
      warnedStoreError = true;
      console.warn(
        `[rate-limit] store error; degraded to per-instance limiting: ${storeErrorDetail(e)}`,
      );
    }
    if (++consecutiveErrors >= BREAKER_THRESHOLD) {
      breakerOpenUntil = now + BREAKER_COOLDOWN_MS;
      consecutiveErrors = 0;
    }
    return degrade();
  }
}

/** Rate-limit `key`. Uses the cross-instance store when configured, otherwise the
 *  bounded in-memory limiter; NEVER throws (store errors fall back to memory, to
 *  the caller's `degradedMax` ceiling, or to an `unavailable` verdict). */
export async function rateLimit(key: string, opts: RateLimitOptions): Promise<RateLimitResult> {
  const [only] = await rateLimitBatch([{ key, ...opts }]);
  return only;
}

export interface RateLimitStoreProbe {
  /** Whether any KV_REST_API_* / UPSTASH_REDIS_REST_* pair is set at all. */
  configured: boolean;
  /** Whether a PING actually reached the store just now. */
  reachable: boolean;
  /** Coarse failure detail when unreachable — the HTTP status or the transport
   *  code, never the hostname. Absent when reachable or unconfigured. */
  error?: string;
}

// The probe answers a HEALTH endpoint, which is exactly the kind of URL that
// gets polled — an uptime monitor, a Vercel health check, a status page, all of
// them on a schedule nobody revisits. Un-cached, every one of those hits is
// another round trip to a store that may already be the thing failing, and while
// it is down each costs up to `timeoutMs`. Two guards, both per isolate:
//   • a short TTL, so a polling loop probes once per window rather than once per
//     request. It stays SHORT because the value of this field is telling an
//     operator the store came back, and a stale "still down" is a worse lie than
//     a slightly extra round trip;
//   • in-flight sharing, so a burst of concurrent probes makes ONE call and all
//     of them await it. Without this, the TTL alone does nothing against
//     simultaneous requests, which is precisely the shape a monitor produces.
const PROBE_TTL_MS = 10_000;
let probeCache: { at: number; result: RateLimitStoreProbe } | null = null;
let probeInFlight: Promise<RateLimitStoreProbe> | null = null;

/** Ping the shared store and say whether it answers. Read-only: it charges no
 *  bucket and touches no key, so a health probe can call it freely.
 *
 *  This exists because the outage it diagnoses was invisible: GET /api/chat
 *  reported `ok:true` for 21 hours while every POST was being refused, since the
 *  probe only checked env config and never whether the store answers. Bounded by
 *  `timeoutMs` so a hanging store cannot hang the health endpoint too, and by a
 *  short per-isolate cache so polling it cannot become its own load. */
export async function probeRateLimitStore(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  timeoutMs = 2_000,
  now: number = Date.now(),
): Promise<RateLimitStoreProbe> {
  const store = readRateLimitStore(env);
  // Unconfigured is free to answer and cannot go stale within a request, so it
  // neither reads nor writes the cache: no call, no entry to invalidate.
  if (!store) return { configured: false, reachable: false };

  if (probeCache && now - probeCache.at < PROBE_TTL_MS) return probeCache.result;
  if (probeInFlight) return probeInFlight;

  probeInFlight = (async (): Promise<RateLimitStoreProbe> => {
    try {
      const res = await fetchImpl(store.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${store.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(["PING"]),
        signal: AbortSignal.timeout(timeoutMs),
      });
      return res.ok
        ? { configured: true, reachable: true }
        : { configured: true, reachable: false, error: `http ${res.status}` };
    } catch (e) {
      return { configured: true, reachable: false, error: storeErrorDetail(e) };
    }
  })();

  try {
    const result = await probeInFlight;
    probeCache = { at: now, result };
    return result;
  } finally {
    // Cleared in `finally` so a rejection — which the IIFE above cannot produce
    // today, but a future edit could — can never wedge every later probe onto a
    // dead promise.
    probeInFlight = null;
  }
}

/** Test/ops hook: clear the module-default in-memory buckets. Also closes the
 *  breaker, because both are per-instance limiter state: a suite that injects
 *  store failures (api/contribute.test.ts does) would otherwise leave a breaker
 *  armed for whatever file bun runs next, silently changing which path that
 *  file's assertions exercise. */
export function resetDefaultLimiter(): void {
  defaultLimiter.reset();
  resetRateLimitBreaker();
}

/** Test hook: re-arm the one-time degraded-mode warnings. */
export function resetRateLimitWarnings(): void {
  warnedStoreError = false;
  warnedUnconfigured = false;
  warnedFailClosed = false;
  warnedDegraded = false;
}

/** Test/ops hook: close the circuit breaker and forget the error streak. */
export function resetRateLimitBreaker(): void {
  breakerOpenUntil = 0;
  consecutiveErrors = 0;
}

/** Test hook: forget the cached store-health probe. A suite that injects a
 *  different fetch per test would otherwise read the previous test's verdict. */
export function resetRateLimitStoreProbe(): void {
  probeCache = null;
  probeInFlight = null;
}
