# Scrape / AI-copy observation — operator runbook

Answers one question for ops: **is someone scraping futuros.xyz, or using an AI
agent to copy the site?** It observes and flags; it never blocks, never slows a
request, and adds no SaaS. Strategic pillars served: **Fideicomiso de Datos**
(knowing who takes the corpus is part of provenance stewardship) and
**Inteligencia de Frontera** (integrity of the public API surface).

## Why this shape (what the inventory found, 2026-08)

- The harvestable surface is overwhelmingly **static files the functions never
  see**: `/api/v1/**` (800 baked files incl. the ~90 MB `observations.csv`,
  no auth, no rate limit, CORS `*`), `/data/**` (~11.7k corpus files),
  `/feeds/**` (277 files: 276 feeds + manifest). Per-function guards
  (`server/http/rate-limit.ts`) cover only the 10 functions in `api/`.
- All ~90 app routes serve one identical `/spa.html` shell — a human fetches a
  page from the server about once per session, so *many distinct page paths
  from one IP* is a high-precision scraper signal here.
- The SPA reads `/data/**` heavily (one atlas/comparar view fans out the
  ~242-file trends bundle; the service worker re-fetches too) and takes exactly
  **two** files from `/api/v1/**` (`index.json`, `sdg-crosswalk.json`) — it
  never enumerates the observation/signal grid, so grid enumeration is machine
  behavior by construction.
- There was **no robots.txt, no sitemap, no UA/bot measure** of any kind, and
  PostHog capture was client-side only (invisible to non-JS clients — i.e. to
  every scraper).
- `/api/mcp` is unauthenticated (60 msgs/min/IP) — the sanctioned AI door.

The only Vercel hook that sees every request **including CDN cache hits for
static files** is [Routing Middleware](https://vercel.com/docs/routing-middleware)
(runs before the cache, works with any framework). That is what this is.

## Architecture

```
middleware.ts (repo root, edge runtime, fail-open, response path untouched)
  └─ waitUntil(observe())          ← all state + delivery off the hot path
       ├─ server/scrape/known-agents.ts   UA registry (AI/search/tool/headless)
       ├─ server/scrape/classify.ts       path taxonomy + header fingerprints
       ├─ server/scrape/store.ts          per-IP tumbling-window counters
       │                                  (same Redis as the rate limiter;
       │                                  bounded in-memory fallback)
       ├─ server/scrape/signals.ts        edge-triggered flag evaluation
       └─ server/scrape/emit.ts           PostHog event + webhook/Mailgun alert
```

- **Fail-open by construction**: an unhandled middleware error would 500 the
  whole site (`MIDDLEWARE_INVOCATION_FAILED`), so every exit is wrapped;
  trouble always resolves to "continue the request, skip the observation".
- **Zero response-path cost**: the middleware does string classification only,
  then schedules the store round-trip + delivery via `context.waitUntil`.
- The one behavioral change: `/datos-internos/*` (the robots trap) returns a
  plain 404 instead of the SPA shell — correct for a path that doesn't exist.
- Own traffic (chat/MCP corpus grounding via `FetchDataSource`) tags itself
  with the `x-futuros-internal` header (`server/scrape/internal.ts`) and is
  not counted. Set `SCRAPE_INTERNAL_TOKEN` for **all Vercel environments**
  (preview deployments ground their corpus fetches against the production
  origin, so a production-only token would count previews as external traffic).
  A spoofed tag can only suppress a flag, never grant anything — and it cannot
  suppress the tripwire.

## The flags

Events are edge-triggered: each flag fires **once per IP per 10-min window**
(threshold crossing), so volume is bounded without sampling. Under a heavily
parallel burst a flag can rarely fire twice (the store trades exact-once for
never-missed — see the concurrency contract in `store.ts`); ops alerts are
additionally hard-deduped to one alert per IP+flag per 6 h.

| Flag | Severity | Fires when (defaults) |
|---|---|---|
| `agent_seen` | info | First request of the window from an AI or headless UA |
| `bulk_dump` | info | Non-browser client GETs a monolithic dump (`observations.csv`, `.sdmx.csv`, `.xlsx`, `citations.*`) — one bulk GET is legitimate open-data use; browser downloads of the same files are not counted (that's the `/datos-abiertos` download link) |
| `ai_volume` | alert | ≥ 60 requests from AI/headless UAs in one window (`info` for on-demand fetchers like ChatGPT-User — provider egress IPs aggregate many humans) |
| `page_harvest` | alert | ≥ 30 **distinct page paths** in one window (the SPA fetches ~1/session; ~90 routes exist) |
| `api_harvest` | alert | ≥ 40 distinct `/api/v1` + `/feeds` files in one window (the SPA requests only `index.json` + `sdg-crosswalk.json`; 260-cell grid, 800 files) |
| `data_harvest` | alert | ≥ 800 distinct `/data` files in one window. SPA-shaped fetches (browser UA + `Sec-Fetch-*`) are **not counted at all** — the SPA's own trends bundle is ~242 files per view — so this counts mirrors and browser-suited HTTP stacks only |
| `mcp_harvest` | alert | ≥ 120 `/api/mcp` calls in one window (a real assistant session makes tens; the per-IP limiter allows 60/min) |
| `tripwire` | alert | First hit this window on `/datos-internos/` — its only mention anywhere is a robots.txt `Disallow` line. Every hit gets the 404, **any HTTP method**; the internal header cannot suppress it |
| `ai_copy` | alert | **The AI-copy signature**: ≥ 20 distinct pages AND (≥ 10 MCP calls OR ≥ 50 api files OR ≥ 200 data files OR ≥ 2 bulk dumps) in one window. For browser-claiming UAs the data-files leg is ignored (that's the SPA's own shape) — a browser-suited copier must show an mcp/api/bulk leg |

Volume flags from UAs that *claim* to be search engines (Googlebot, Bingbot…)
are downgraded to `info` — crawling is their job — but stay recorded for the
spoof check below. All thresholds are `SCRAPE_*` env vars (see `env.example`);
the defaults derive from the route/file counts above, re-derive them if the
site's shape changes materially (the trends-bundle fan-out is the number to
re-check first).

## How to read the flag

**PostHog** (project 478450, US cloud — same project as client analytics):

- Activity → filter `event = scrape_flag`. Alert-worthy: `severity = alert`.
- One scraper = one `ip_hash` (salted SHA-256 prefix; raw IPs are **not** sent
  to PostHog), but **only when `SCRAPE_HASH_SALT` is set in production**. Group
  by `ip_hash` to see a session's full flag sequence; `distinct_id` is
  `scrape:<ip_hash>` so a session reads as one actor.
- **Without `SCRAPE_HASH_SALT` on a production deployment there is no
  `ip_hash`.** The in-repo default salt is committed, so a hash built with it is
  reversible to the exact IP by anyone holding the repo (an IPv4 preimage sweep
  is minutes of compute), and that hash is exactly what we ship to a third
  party, which makes the pseudonymization illusory. Production refuses it:
  `hashIp` returns empty, the event carries **no `ip_hash` property at all**,
  and every such event shares the literal `distinct_id` `scrape:unsalted`.
  Nothing else changes (all other properties still ship, the ops alert still
  carries the raw IP), so a missing env var costs the per-client join key, never
  the detection. Dev and preview keep the default salt because nothing is
  delivered off-box there.
- Properties: `flag`, `severity`, `reason` (human-readable), `agent`
  (canonical bot name if known), `ua_class`, `ua`, `path`, `path_class`,
  `pages` / `api_files` / `data_files` / `mcp_calls` / `bulk_gets` /
  `notable_reqs` / `tripwire_hits` (window totals at fire time), `fingerprint`
  (header anomalies: `no_accept_language`, `no_sec_fetch`), `window_start`.
- A useful weekly HogQL (same pattern as `scripts/posthog-weekly-digest.ts`):
  `select properties.flag, count() from events where event = 'scrape_flag' and timestamp > now() - interval 7 day group by properties.flag`.

**Ops alerts** (raw IP included — these stay internal):

- Every URL in `ALERTS_WEBHOOKS` receives the JSON payload
  (`source: "futuros-scrape"`, flag, reason, `ip`, `ip_hash` (null when
  production has no `SCRAPE_HASH_SALT`), ua, counts).
- If Mailgun is configured (`MAILGUN_*` + `ALERTS_NOTIFY_EMAIL`), the same
  goes to the ops inbox with subject `[Futuros] Scrape flag: …`.
- **Two bounds on this push leg.** Per IP+flag: one alert per
  `SCRAPE_ALERT_TTL_SEC` (default 6 h). Globally: at most
  `SCRAPE_ALERT_MAX_PER_HOUR` alerts per hour across **all** clients (default
  `20`). The dedup bounds one scraper, the hourly ceiling bounds a crowd: one
  unauthenticated GET of the tripwire path (whose location is published in
  robots.txt) earns an ops email plus the full webhook fan-out, so a client
  rotating source IPs would otherwise turn the detector into a mail bomb aimed
  at the ops inbox and the Mailgun quota, burying real alerts under manufactured
  ones.
- **Only the push is shed. PostHog capture is uncapped**, by design: under an
  alert flood the operator loses the ping, never the record, so read the flags
  in PostHog rather than the inbox. A shed alert still consumes its IP's dedup
  mark (the mark is taken first, so a hammering IP can't burn the global
  allowance), so that IP stays quiet for the TTL even though no alert was sent.

**Interpretation guide**

- `ai_copy` = the thing Marcus asked about: one session both walked the
  human-facing pages and pulled the machine corpus. A strong signal, not a
  verdict: first check the ops-alert IP isn't something we run, then check the
  `ip_hash` timeline (present only when `SCRAPE_HASH_SALT` is set; see Degraded
  modes) — several distinct `ua` values under one `ip_hash` with
  `data_files` ≈ 240 reads as a shared NAT of humans (trends bundle), while one
  UA sweeping pages plus `mcp_calls`/`api_files`/`bulk_gets` reads as a copier.
- `page_harvest` alone = classic mirroring (wget/httrack-style) — or a shared
  NAT aggregating several first visits (see false-positive posture below).
- `api_harvest` / `mcp_harvest` / `data_harvest` / repeated `bulk_dump` =
  corpus extraction. Note the data is **openly licensed** — extraction is only
  *hostile* when it ignores the sanctioned paths while pretending to be human
  traffic.
- `tripwire` = read robots.txt, then went where it said not to. Near-zero
  false positives (a curious human typing the path in is the known one).
- A claimed Googlebot at harvest volume: verify before trusting the downgrade —
  `host <ip>` must resolve within `googlebot.com`/`google.com` and resolve
  back. Fails → it's a scraper wearing a Googlebot suit.

## False-positive posture (kept low by design)

- Real humans: SPA navigation doesn't hit the server per route; one person
  cannot reach 30 distinct hard navigations in 10 min by hand.
- The SPA's own `/data` fan-out (trends bundle ≈ 242 distinct files from one
  atlas/comparar view, service-worker revalidations): **not counted at all** —
  browser-UA requests carrying `Sec-Fetch-*` (every modern browser) skip the
  counters entirely. The `data_harvest` bar (800) applies to what remains.
- Browser bulk downloads (`/datos-abiertos` links) don't feed `bulk_dump` or
  the `ai_copy` bulk leg; and for browser UAs the `ai_copy` data leg is off.
- Our own agents: corpus grounding is header-exempt (above; set the token in
  **all** environments); Vercel cron paths (`/api/alerts-digest`) are outside
  the matcher.
- Search engines: downgraded to info (see above). On-demand AI fetchers:
  `ai_volume` is info for them (shared provider egress IPs).
- Vercel previews/dev: delivery is production-only (`VERCEL_ENV`); previews
  log `[scrape] …` lines to function logs instead — nothing external.
- **Known residual**: a shared NAT (campus/office) aggregating several
  first-time visitors CAN cross the 30-page bar or, more rarely, the `ai_copy`
  20-page leg — hard navigations from many people count into one IP's window.
  The signature in PostHog: several distinct `ua` values under one `ip_hash`
  (so this read needs `SCRAPE_HASH_SALT`), no mcp/api/bulk counts. Read
  `page_harvest` from a browser UA with that shape as "probably a NAT", and tune
  `SCRAPE_PAGE_HARVEST` up if a known campus IP recurs.

## Responding to a flag

1. Confirm in PostHog (`ip_hash` timeline, which exists only when
   `SCRAPE_HASH_SALT` is set) + the ops alert (raw IP, always present).
2. Identify: reverse-DNS the IP; check `agent`/`ua`; declared AI crawlers are
   listed in `server/scrape/known-agents.ts`.
3. Act (all outside this codebase, all reversible):
   - **Vercel dashboard → Firewall**: block/challenge the IP, or enable the
     free managed **AI Bots** / **Bot Protection** rulesets (Log first, then
     Deny for specific bots) — available on all plans, off by default.
   - **robots.txt**: flip the relevant bot group to `Disallow: /` (the polite
     lever — compliant crawlers honor it within a day).
   - MCP/chat per-IP budgets are separate (`api/mcp.ts`, `api/chat.ts`).
4. Tune: raise/lower `SCRAPE_*` envs (no deploy needed beyond env change);
   kill switch `SCRAPE_OBS_DISABLED=1` turns the layer into a pass-through.

## Redis budget (shared with the rate limiter by default)

Each counted request costs one Upstash `/pipeline` round trip of ~9–13
commands, inside `waitUntil`. The dominant term — the SPA's own `/data`
traffic — is excluded by the Sec-Fetch skip above, so steady-state volume is
roughly (page loads + API/feeds consumers + non-browser traffic) per 10 min.
Watch the Upstash command count after deploy: this layer shares the database
that backs the chat/MCP rate limiter, and quota exhaustion would degrade
**both** to per-instance memory (fail-safe, but the limiter's cross-instance
guarantees matter more). To isolate, point `SCRAPE_REDIS_REST_URL/TOKEN` at a
separate database — no other change needed.

## Degraded modes (all safe, all warned once in logs)

- **No Redis** (`KV_REST_API_*`/`UPSTASH_REDIS_REST_*` unset): counters are
  per-edge-instance — bursts to one PoP still detect, distributed slow crawls
  under-count. Detection degraded, never wrong-positive.
- **Store error**: per-call fallback to the in-memory counters, request
  unaffected. (A failed best-effort `EXPIRE` alone doesn't count as a store
  error — writes keep their window keys and TTLs self-heal on the next touch.)
  After several consecutive store errors a per-instance **circuit breaker**
  observes from memory for a short cooldown before probing Redis again, so a
  scrape burst against a struggling shared database can't pile more load onto the
  Redis that the security rate limiter depends on (isolate entirely with
  `SCRAPE_REDIS_REST_*`).
- **No `SCRAPE_INTERNAL_TOKEN`**: the own-traffic exemption **fails closed in
  production** — because the default `x-futuros-internal` value is the public
  constant `1`, honoring it unconfigured would let any client suppress its own
  counting with one static header. So on a production deployment without a real
  token, own-origin fetches are simply counted (they self-flag, which is
  filterable in PostHog) rather than trusted. Dev/preview stay permissive so
  local corpus grounding isn't counted. **Set `SCRAPE_INTERNAL_TOKEN` to a real
  secret in production** to restore the exemption.
- **No `SCRAPE_HASH_SALT`**: in production the `ip_hash` join key is **omitted**
  rather than computed with the committed default salt (a public salt makes the
  hash reversible to the raw IP). Events still capture, with `distinct_id`
  `scrape:unsalted` and no `ip_hash` property; the ops alert still carries the
  raw IP and its `ip_hash` field is `null`. Triage by `ip_hash` timeline is
  unavailable until the var is set: correlate from the ops alert's raw IP, or
  group on `ua` + `path` + `window_start`, in the meantime. **Set
  `SCRAPE_HASH_SALT` in Vercel production** to restore the join key.
- **No webhooks/Mailgun**: flags still land in PostHog; only ops push is lost.
  (An hourly-ceiling shed has the same shape: the record is in PostHog either
  way.)

## Limitations (honest scope)

- A UA is a claim. Named-bot detection catches the declared crawlers; the
  undeclared ones are caught by the behavioral flags only.
- The Sec-Fetch skip means a copier driving a real browser engine is invisible
  to the `/data` counters *by design* (its traffic is literally the SPA
  running). Note the skip keys on a browser-class UA carrying a `Sec-Fetch-Mode`
  header, both of which are trivially settable by a non-browser client — so a
  scraper that forges a browser UA **and** stamps `Sec-Fetch-Mode` can mirror
  `/data` without tripping `data_harvest`. This is the accepted cost of not
  false-positive-flagging the SPA's own ~242-file trends fan-out (tightening the
  skip to require more corroborating headers still can't beat a scraper that
  copies them, and risks counting privacy-hardened real browsers). A pure `/data`
  mirror still needs to avoid `page_harvest`, the `ai_copy` mcp/api/bulk legs, and
  the tripwire, so a *full-site* clone remains visible.
- **Paced-under-threshold enumeration**: windows are fixed 10-min tumbling
  buckets and every flag is edge-triggered, so a scraper that paces just under
  each per-window bar (e.g. 39 distinct `/api/v1` files per window) enumerates
  slowly without any single window crossing. Bounded by the fact that the crawl
  is then slow and its bot/tool UA still trips `agent_seen`; raise the `SCRAPE_*`
  thresholds or add a longer-horizon query in PostHog if paced enumeration is a
  concern for your deployment.
- A dual-UA session (browser-claiming requests without Sec-Fetch filling
  `data_files`, then a tool-UA request crossing the mcp leg) can leave the
  compound `ai_copy` unfired for that window — the data leg is ignored while
  the UA claims browser, and by the time a tool UA shows up the condition was
  already true, so no edge. The legs still fire individually (`data_harvest`,
  `mcp_harvest`), so the session is flagged either way.
- Per-IP windows: a rotating-proxy scraper spreads below thresholds. The
  events still record (`agent_seen`, `bulk_dump`, fingerprints); correlating
  across IPs is a PostHog query, not an edge decision.
- `docs.futuros.xyz` is a separate Vercel project (`futuros-docs`) — not
  covered by this middleware.
- The self-host static mirror (Caddyfile/Dockerfile tier) runs no middleware;
  this layer exists on Vercel only.
- Middleware does not run under `bun run dev` (Vite); the pure modules are
  fully unit-tested instead (`bun test server/scrape`).

## Verifying on a preview deploy

- `curl -sI https://<preview>/robots.txt` → the policy file.
- `curl -sI https://<preview>/datos-internos/x` → `404` with `content-type:
  text/plain` (SPA shell would be `200 text/html`) proves the middleware runs.
- Function logs show `[scrape] …` lines when thresholds are crossed (previews
  never deliver to PostHog/webhooks).
