# /api/consensus — frozen anonymous baseline (read-only)

> **Since accounts launched (2026-10) this endpoint is read-only.** `POST` answers
> `410 { error: "consensus_writes_moved", use: "/api/civic" }`. New answers are
> `civic_action` rows (`kind=consensus`, one per person) written by signed-in
> users through `/api/civic`; `/consenso` merges them with this frozen baseline
> and labels it ("incluye respuestas anónimas anteriores a octubre de 2026").
> The sections below describe the historical anonymous write path and the read
> contract that remains.

Anonymous vote aggregation for `/consenso` (the Pol.is-style deliberation
layer). Without a Redis store it degrades gracefully: the API returns
`{ configured: false }` and the page stays in local-only self-positioning mode —
nothing breaks. Add a store to turn on real cross-visitor aggregation.

## What it stores

One Redis HASH `consensus:v1` — `field = anonymous client id`, `value = encoded
vote vector` (12 chars of `a|d|p`). A returning browser updates its own record
(dedup), so the aggregate is participants, not page-views. No personal data is
collected — only the answer vector.

## Activate (≈3 minutes)

1. **Create a free Upstash Redis database** — https://upstash.com (or add the
   *Upstash* integration from the Vercel Marketplace, which provisions one and
   sets the env vars for you).
2. **Set two environment variables** in the Vercel project (`futuros`),
   Production + Preview. Either naming works:
   - `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`  (native Upstash), or
   - `KV_REST_API_URL` + `KV_REST_API_TOKEN`  (Vercel KV / Marketplace).
   The Vercel Upstash integration sets these automatically.
3. **Redeploy.** `/consenso` will show the live "Group consensus" section once
   ≥3 people have voted.

For local dev, put the same vars in `.env.local` (Bun auto-loads it); the Vite
dev middleware (`server/consensus/dev-middleware.ts`) serves `/api/consensus`.

## Files

- `store.ts` — Upstash REST client (plain `fetch`, no SDK) + validation.
- `handler.ts` — shared read logic; never throws, degrades to `configured:false`.
- `../../api/consensus.ts` — Vercel Node function (GET; POST = 410).
- `dev-middleware.ts` — Vite plugin serving the same in `bun run dev`.

## API contract

- **`GET /api/consensus`** → `{ configured, degraded?, n, vectors[] }`, HTTP 200
  (429 when the per-IP read limiter of 60/min is exceeded — cache-busting query
  strings would otherwise turn the 15s CDN TTL into an unbounded HVALS loop).
  Read-only aggregate. Cached at the shared edge:
  `Cache-Control: public, s-maxage=15, stale-while-revalidate=30` — spares Upstash
  an `HVALS` on every organic reader while staying near-live.
- **`POST /api/consensus`** → `410 Gone` (see the note at the top). No anonymous write is accepted.

### `configured` vs `degraded` (two distinct failure modes)

- `{ configured: false }` — **unconfigured**: no Redis env is set at all. The page
  stays in local-only self-positioning; this is the expected local-dev state.
- `{ configured: true, degraded: true }` — **degraded**: a store IS configured but
  the Upstash call failed *this request* (transient). The page still falls back to
  local-only, but this is a monitorable outage, not a missing setup — don't treat it
  as "not configured".

### Abuse controls

- **Read limiter:** 60 GETs / 60 s per client IP.
- **No write path:** the store exports no `upsert`; the participant cap and the per-IP mint limiter went with it.

## CORS posture (source of truth for the CORS lane)

Consensus is **same-origin only** — it is called by `/consenso` on the Futuros
deployment itself, never by third-party agents. `api/consensus.ts` therefore sets
**no** `Access-Control-Allow-*` headers and handles no `OPTIONS` preflight. Do not
add wildcard CORS here (unlike `/api/mcp`, which is intentionally cross-origin);
keeping it same-origin keeps third parties off it.

## Notes

- Bump the `KEY` version in `store.ts` (and `EXPECTED_LEN`) whenever the
  `STATEMENTS` set in `src/routes/consenso.tsx` changes, so old vote vectors
  never mix with a new questionnaire.
- Clustering + consensus/divisive detection runs client-side over the returned
  anonymous vectors (k-means on the two policy axes).
- Redis `HVALS` has no defined ordering, so `readAll`'s safety cap yields an
  arbitrary bounded subset — not a "most recent" slice.
