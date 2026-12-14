# Alerts / subscriptions (SOW 5.1)

A scheduled "what changed" digest over the Futuros corpus, on the
Vercel-cron + static-data architecture (no new paid SaaS).

## Shipped (MVP)

- **`server/alerts/digest.ts`** — `buildDigest(data, limit)`: ranks the corpus's
  largest year-over-year anomalies (from the baked `data-health.json`) by |z|,
  each cited. Pure + unit-tested.
- **`api/alerts-digest.ts`** — Vercel function:
  - `GET /api/alerts-digest` → **two branches, split on the cron credential.**
    *Authenticated* (`Authorization: Bearer $CRON_SECRET`): builds the digest and
    fans it out, exactly as `POST` does. This is the scheduled path, because
    `vercel.json` schedules this route and Vercel crons only ever issue a `GET`; with
    the fan-out on `POST` alone the weekly run just rendered the public preview and no
    webhook was ever called. The credential is checked **before** the per-IP limiter,
    so a busy preview minute (30/min, shared with whatever IP the platform's cron
    presents) cannot silently eat the weekly run, and the dispatch response is
    `Cache-Control: no-store` so a cached `200` can never report a fan-out this
    invocation did not perform.
    *Unauthenticated*: the unchanged public preview of the current digest (public
    corpus data, `?lang=es|en|pt`, `30`/min per IP, CDN-cacheable for 5 min).
  - `POST /api/alerts-digest` → the same dispatch, **hard-authenticated**. Requires the exact
    header `Authorization: Bearer $CRON_SECRET`, and is **rejected `401` when
    `CRON_SECRET` is unset**. Vercel automatically sends this Bearer on scheduled
    invocations once `CRON_SECRET` is configured. The old presence-only
    `x-vercel-cron-signature` acceptance was **removed** — any client could send that
    header, so it let unauthenticated callers trigger the webhook fan-out. Builds the
    digest and POSTs it as JSON to each URL in `ALERTS_WEBHOOKS`. The corpus is fetched
    from this deployment's own **platform-derived origin** (`selfOrigin`), never a
    client `Host` header. **No-op until `ALERTS_WEBHOOKS` is set**, so it's safe to ship dark.
- **`vercel.json` `crons`** — weekly schedule (`0 13 * * 1`).

### Configure

- **`CRON_SECRET` is REQUIRED** to dispatch the digest, by either verb (cron or
  manual). A high-entropy value; set it in Vercel project env. Without it there is no
  dispatch at all: every `POST` is `401` and every `GET` (including the cron's) falls
  through to the public preview.
- Set `ALERTS_WEBHOOKS` (comma-separated receiver URLs) in Vercel project env.
- Each subscriber receives `{ source, generated_at, count, items[] }`; every item
  carries its `citation_id`.

### Webhook payload

```jsonc
{ "source": "futuros-alerts", "generated_at": "…Z", "count": 12,
  "items": [ { "kind": "anomaly", "parameter": "seguridad", "country": "BRA",
               "label": "…", "year": 2023, "delta_pct": -11.6, "dir": "drop",
               "z": 3.2, "citation_id": "…" } ] }
```

## Self-serve subscribe (shipped — `/alertas` + `/api/alerts-subscribe`)

- **`/alertas`** (`src/routes/alertas.tsx`) — a no-self-ID-wall page: email +
  optional country/pillar interest → POST `/api/alerts-subscribe`.
- **`api/alerts-subscribe.ts`** + **`server/alerts/subscribe.ts`** (pure, unit-tested):
  validates the body, then via **Mailgun over fetch** emails the subscriber a
  confirmation and notifies the Futuros inbox. Configure with
  `MAILGUN_API_KEY` + `MAILGUN_DOMAIN` + `MAILGUN_FROM` (and optional
  `MAILGUN_NOTIFY` / `ALERTS_NOTIFY_EMAIL` for the internal copy).
  - **Honest no-op:** with those env vars unset, POST returns
    `{ ok:false, reason:"email_not_configured" }` and the page falls back to a
    `mailto:` link, so a subscription is never silently dropped — and we never
    claim a watch is persisted when it isn't.
  - **Anti email-bomb rate limits** (the confirmation goes to a client-supplied
    address, so an unbounded POST is a spam cannon):
    - **Per-IP:** `5` requests / 60 s (`clientIp` keyed, shared limiter) → `429
      { reason:"rate_limited", retry_after }`.
    - **Per-address:** `3` confirmations / hour to any single inbox, keyed on the
      **shared cross-instance limiter** (`alerts-subscribe-addr:<key>`) so an
      attacker rotating IPs — which spreads load across serverless instances — still
      can't flood one inbox → `429`. `<key>` is an **HMAC-SHA256 of the CANONICAL
      address** (salt: `RATE_LIMIT_KEY_SALT`, else `TRUST_ID_SALT`, else an in-repo
      default), which buys two things at once: the limiter store never holds a raw
      subscriber address in a key name (key names surface in REST listings, console
      views and backups), and sub-addressing folds to one bucket, so `user+1@x.io`,
      `user+2@x.io`, … all count against the `user@x.io` inbox that actually receives
      them. Dots are deliberately NOT folded (dot-insensitivity is a Google-domain
      convention, not an email rule, and folding it would merge distinct mailboxes).
      **Canonicalization is for KEYING ONLY:** the address stored, emailed and echoed
      back keeps its `+tag` exactly as the user typed it (validation only trims and
      lowercases). (`addressSendAllowed` remains as an in-memory per-instance
      backstop, canonicalized the same way.) Body is size-capped (`readJsonLimited`,
      `413` over cap).
    - **Global ceiling:** `100` sends / hour aggregate (`alerts-subscribe:global`),
      bounding Mailgun cost/reputation from distinct-address + rotating-IP floods.
    - Full double-opt-in (a confirm-token store) is the deferred follow-on; these
      limits close the practical bomb today.

### Still follow-on (needs a store)

- **Per-user watches** — filter the digest by a subscriber's country/sector/screen
  (today's digest is global, and the confirmation email says so). Needs a
  subscriptions store: a tiny KV (Upstash/Vercel KV free tier) or the parent
  daemon's `state/subscriptions.jsonl`. Until then a human adds new subscribers
  (surfaced by the notify email) to the weekly delivery list.
- **Recurring email delivery** — the weekly cron currently fans out to
  `ALERTS_WEBHOOKS`; add a Mailgun batch send to the stored subscriber list.
- **On-change (not just scheduled)** — diff `refresh-meta.json` / feed index
  snapshots between bakes to alert on threshold crossings + ranking moves.
  Spec in the parent daemon's tick routing (`futuros-tick`).

## Data-trust operator notes (contribute / revoke)

The data-trust endpoints (`api/contribute.ts`, `api/revoke.ts`, `server/trust/*`) share
this operator surface. Documented here as the source for the public developer reference.

### `TRUST_ID_SALT` — REQUIRED, high-entropy operator secret

The public `contributor_id` is `sha256(TRUST_ID_SALT : email)` — the pseudonym that lets a
contributor prove ownership (to revoke) **without the raw email ever being stored**. If the
salt is weak/guessable, an attacker who guesses it can pre-image emails → deanonymize
contributors. **Set `TRUST_ID_SALT` to a high-entropy secret in production.**

- **Safe rotation:** every record is stamped with a public, one-way `salt_version` label.
  To rotate, set the new value in `TRUST_ID_SALT` and move the old value into
  `TRUST_ID_SALT_PREVIOUS` (comma-separated for multiple retained salts). Revocation
  matches each old pledge to its original salt by `salt_version`, so **rotation never
  bricks a prior pledge's revocability**. Drop a previous salt only when you accept that
  pledges written under it can no longer be revoked.
- The default fallback salt exists only so the feature works out of the box in dev; it is
  **not** an operator secret.

### Privacy of the public registry (`GET /api/contribute`)

The public `stats.recent[]` projection **deliberately omits `contribution_id`** (and any
`contributor_id`). Without a leaked `contribution_id` an attacker can neither forge a
revoke nor confirm an email→record mapping. Only a non-actionable `receipt_hash` is
exposed. Aggregate counts are **windowed** — computed over the 500 most-recent records
(`stats.window = { limit, complete }`), not the absolute all-time total.

### `POST /api/contribute` — flood controls & `persisted` semantics

- **Per-IP rate limit:** `10` / 60 s → `429 { error:"rate_limited", retry_after }`. Body
  size-capped (`readJsonLimited`, `413`).
- **Dedupe:** identical `(contributor_id, dataset_title, dataset_description)` pledges
  collapse — the contributor still gets a valid receipt but the ledger isn't re-appended.
- **`persisted` is honest:** `persisted:true` only when the durable RPUSH succeeded.
  Otherwise `persisted:false` with `reason` ∈ `store_not_configured` (no Upstash env) /
  `duplicate` (dedupe hit) / an append error. The receipt is always returned regardless.

### `POST /api/revoke` — error contract

Body: `{ contribution_id, email }`. The email must recompute to the pledge's stored
`contributor_id` (verified against the record's own salt). Responses:

| Status | Body | Meaning |
|--------|------|---------|
| `200` | `{ ok:true, revoked, persisted }` | Tombstone appended (idempotent — a repeat revoke is a no-op that still reports `ok`). |
| `200` | `{ ok:false, persisted:false, reason:"store_not_configured" }` | No Upstash store — honest no-op, never a 500. |
| `400` | `{ ok:false, error }` | Malformed `contribution_id` / `email` (or oversized/invalid body). |
| `403` | `{ ok:false, error:"ownership_not_verified" }` | Email doesn't own the pledge (or no retained salt matches its version). |
| `404` | `{ ok:false, error:"contribution_not_found" }` | No such `contribution_id` in the ledger. |

Lookup is `HGET` on an O(1) index (`trust:ledger:index:v1`) with a legacy full-scan
fallback, so a revoke never LRANGEs the whole ledger on the hot path.
