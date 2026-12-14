---
title: Pillar 1 — Data Trust
description: The region's data trust — how /contribuir validates consent, scores with a transparent rubric, and issues a hash-verifiable provenance receipt where the email is never stored.
---

# Pillar 1 — Data Trust

**The thesis.** Build the region's data trust: a contribution infrastructure where institutions, companies and individuals contribute data under granular, revocable consent, receive a verifiable provenance receipt, and become first-class stakeholders. **Rights, not ownership.** Immediate compensation in reputation, not deferred promises.

This is the first pillar of the [four-pillar cycle](/en/pilares/): the provenance-backed corpus is the only asset that makes possible a [Sovereign Model](/en/pilares/modelo-soberano) that no one else can replicate.

## Why a trust and not a data purchase {#por-que-un-fideicomiso-y-no-una-compra-de-datos}

Buying or scraping data produces a corpus with no consent, no clear license, and no one invested in its quality. A trust inverts the relationship: the contributor is a stakeholder, not a supplier. They receive a verifiable receipt on the spot, see exactly why their contribution was worth what it was worth, and retain the right to revoke. The asset that grows is not a table, it is a network of contributors with an incentive for the data to be good.

## How `/contribuir` works, end to end {#como-funciona-contribuir-de-punta-a-punta}

The live surface is [/contribuir](https://futuros.xyz/contribuir?lang=en). The client form (`src/routes/contribuir.tsx`) sends the pledge to the `POST /api/contribute` function, a thin transport over a pure, test-covered core (`server/trust/ledger.ts`). The flow, end to end:

```mermaid
sequenceDiagram
    autonumber
    participant Client
    participant API as POST api contribute
    participant Ledger as pure ledger.ts
    participant Redis as Upstash Redis
    participant Mailgun
    Client->>API: JSON pledge (body max 64 KB)
    API->>API: rate limit 10 per minute and IP
    API->>API: rate limit 8 per hour and contributor
    API->>Ledger: validateContribution and scoreContribution
    Ledger-->>API: makeReceipt (canonical SHA-256)
    API->>Redis: SADD dedupe key
    API->>Redis: RPUSH to the ledger if fresh
    Redis-->>API: persisted true or false
    API--)Mailgun: best-effort notice, never blocks
    API-->>Client: receipt + persisted
```

### 1. Validation with a consent gate {#1-validacion-con-puerta-de-consentimiento}

`validateContribution()` normalizes the untrusted body, it **never throws**: and **rejects every pledge without explicit consent**: if `consent !== true`, the contribution is not created. It validates the email by regex, requires a title (3–160 characters) and a description (10–1,200), and filters geographies against the canonical set of 27 ISO3 codes for the region (`LATAM_ISO3`), deduplicated and capped, a provenance ledger admits no junk country codes. Pillars pass through a slug regex (`[a-z0-9-]`, cap 12); an unrecognized language falls back to `es`.

### 2. Scoring with a transparent rubric {#2-puntuacion-con-una-rubrica-transparente}

`scoreContribution()` assigns points with a **deterministic, explained** rubric, not an opaque Shapley (its combinatorial cost was ruled out at launch). Points decompose into: **base** (20; +8 bonus if the pledge is explicitly regional, with empty geographies), **geographic coverage** (3 per ISO3, cap 30), **pillar breadth** (3 per pillar, cap 12), **license openness** (open 15 · cc-by 12 · share-alike 9 · non-commercial 5 · cite-only 2) and **privacy mode** (open, clean room and private compute all at 10; aggregates-only 7). The decomposition (`points_breakdown`) travels in the receipt, so the contributor sees exactly why they earned what they earned.

::: tip Privacy is rewarded, not penalized
A privacy-preserving contribution (clean room or private compute) unlocks data that otherwise could not be shared, which is why it is rewarded **on par with** open raw data, not below it. It is the "compute without possess" principle: the value without the exposure.
:::

### 3. A hash-verifiable, chain-ready provenance receipt {#3-recibo-de-procedencia-verificable-por-hash-listo-para-cadena}

`makeReceipt()` issues a `Receipt` whose assurance level depends on an environment switch, and the receipt declares which one it got in its `version` field:

- **v1, hash-verifiable (the default).** The `receipt_hash` proves content integrity, not issuer authenticity; the proof of issuance is the receipt's presence in the server's ledger.
- **v2, issuer-signed.** With `TRUST_RECEIPT_HMAC_KEY` configured, the receipt becomes `version: 2` and adds `sig_alg: "hmac-sha256"` plus `signature` = HMAC-SHA256(key, `receipt_hash`). That **authenticates the issuer**, but is not third-party verifiable: verifying requires the secret key.

Public third-party verifiability needs an **Ed25519** signature over the canonical body, and remains on the roadmap, see [Advanced provenance](../plataforma/procedencia-avanzada). Its verifiable properties:

- **The email is never stored.** The public record carries a pseudonymous `contributor_id`: a salted hash of the email. The same email produces the same id, but the raw email is not recoverable and never enters the persistent ledger. One operational prerequisite upholds that irreversibility: `TRUST_ID_SALT` must be set to a secret value, because the fallback salt shipped in the code is public, and with a public salt the id is no longer irreversible against anyone testing candidate emails. The receipt also stamps a public `salt_version`, so that a salt rotation never breaks revocability (see below).
- **The receipt is reproducible.** The `receipt_hash` is a SHA-256 over the canonical body (keys recursively sorted with `stableStringify`), so the same logical value always produces the same digest. Anyone can recompute the hash from the inputs and verify it.
- **Chain-ready by construction.** The schema maps 1:1 to a future on-chain attestation: `contributor_id`, `contribution_id` and `receipt_hash` are that attestation's columns, and `chain_anchor` is the slot reserved for the transaction hash when on-chain settlement arrives (a later phase). Today: `chain_ready: true`, `chain_anchor: null`: ready, off-chain.

Exact anatomy of the `Receipt` (interface in `server/trust/ledger.ts`):

| Field | Derivation |
|-------|-----------|
| `receipt_hash` | SHA-256 hex over the canonical body — every other field, keys sorted. |
| `contribution_id` | `d_` + 24 hex: hash of (contributor_id, title, description, geographies, pillars, license, privacy, `issuedAt`, UUID nonce). Unique per pledge. |
| `contributor_id` | `c_` + 24 hex: `sha256(salt + ":" + email)`. Stable, pseudonymous, irreversible. |
| `points` / `points_breakdown` | Total + decomposition `{base, coverage, breadth, license, privacy}`. |
| `corpus_posture` | What the license allows in the corpus (the license gate, stamped up front). |
| `salt_version` | `s_` + 12 hex: a public label of *which* salt produced the id — a one-way hash that reveals nothing about the salt. |
| `issued_at` / `version` | Issuance ISO-8601 · schema version: `1` (hash only) or `2` (issuer-signed with HMAC). |
| `chain_ready` / `chain_anchor` | `true` · `null` (slot reserved for the tx hash). |

The declarative fields (`tier`, `dataset_title`, `geographies`, `pillars`, `license`, `privacy`, `indigenous_data`) travel exactly as validated. `makeReceipt()` is deterministic given (pledge, `issuedAt`, nonce, salt): the same input always produces the same receipt, the basis of independent verification.

### 4. An append-only ledger {#4-registro-append-only-y-honestidad-cuando-no-esta-configurado}

The ledger is **append-only**: `server/trust/store.ts` does `RPUSH` to Upstash Redis via REST (commands as JSON arrays with plain `fetch`, no npm dependency). A receipt is never mutated. It reads the same env names as the rate limiter: `KV_REST_API_URL`/`TOKEN` (Vercel KV) or `UPSTASH_REDIS_REST_URL`/`TOKEN`, with `KV_*` first (`server/http/redis-env.ts`). In production the store is configured (checked 2026-10-16: `GET /api/contribute` returns `configured: true` and the public registry is empty, `stats.count` 0). If the env pair is missing, the function is honest: it returns the receipt with `persisted: false` instead of faking persistence. The append is resilient while staying honest: it retries with bounded backoff (3 attempts, 100·n ms) before degrading to `persisted: false`, and reads skip corrupt rows instead of taking down the ledger.

The Redis key layout separates the source of truth from optimizations:

| Key | Structure | Role |
|-------|-----------|-----|
| `trust:ledger:v1` | LIST | Append-only **source of truth** (`RPUSH` / `LRANGE`). |
| `trust:revocations:v1` | LIST | Tombstones, in a sibling list — each list is single-type, so a typed read never mistakes a row. |
| `trust:ledger:index:v1` | HASH id→record | O(1) lookup for revocation (`HGET`); best-effort — if it fails, the append does **not** fail. |
| `trust:revocations:index:v1` | SET | Idempotent revocation: `SADD` = 0 → already revoked, no-op. |
| `trust:ledger:dedupe:v1` | SET | Pledge dedupe keys. |

The ledger also defends itself:

- **Deduping identical pledges.** The key is content-addressed: `dk_` + 32 hex of the hash of `{salted contributor_id, title, description}`, it never contains the raw email. Two identical pledges collapse into one row via `SADD`; the contributor still receives a valid receipt, with a note that it was not duplicated. And the dedupe **fails open**: a store error returns `fresh: true`, a Redis hiccup never blocks a genuine contribution.
- **Rate and body limits.** `POST /api/contribute` caps **two axes**: 10 requests/minute per IP, and 8 pledges/hour per contributor. The second axis exists because an IP rotates for free and the dedupe key covers (contributor, title, description), so one character of drift in the title makes every pledge "new" and the per-IP axis alone bounds nobody who rotates IPs against an endpoint that writes the durable ledger and pages the operator by email. That second cap is keyed on the **pseudonymous** `contributor_id` (`contribute-addr:<contributor_id>`), **never on the raw email address**: rate-limit keys are written to a third-party Redis and surface in error paths, and the trust's design requires that a contributor's address never leaves this request. It is computed after the `TRUST_ID_SALT` gate, so no deployment can ever key on the public fallback salt. The body accepts at most 64 KB with a two-stage guard (immediate rejection on `Content-Length`, plus byte counting during the read against a lying `Content-Length`); the Redis indexes and sets have a growth ceiling (500,000 entries), past the cap indexing stops, but the list and the scan keep working.
- **A public registry with an honest window.** `GET /api/contribute` publishes aggregates over a bounded window of 500 records, labeled as such (`stats.window {limit, complete}`), and the public list **deliberately omits** the `contribution_id`, so a revocation cannot be forged from the outside, nor the email→record mapping confirmed.

### 5. Revocation by tombstone {#5-revocacion-por-tombstone}

Consent was promised revocable; `api/revoke.ts` is the mechanism. `makeRevocation()` writes an append-only **tombstone** that `computeStats` subtracts at read time, the original receipt remains in the ledger forever (chain-ready, never mutated), but the contribution is excluded from the aggregates and the public list. Ownership is proven by recomputing the salted `contributor_id` from the email (`matchingSalt`, of which `verifyRevocation` is the wrapper): since the raw email was never stored, only whoever controls that email can prove control of the contribution.

Two engineering guarantees uphold the promise:

- **Salt rotation does not break revocation.** The resolution order is precise (`saltCandidates` + `matchingSalt` in `ledger.ts`): the candidate salts are the current `TRUST_ID_SALT`, then each comma-separated entry of `TRUST_ID_SALT_PREVIOUS`, with the code's default salt as fallback. If the record carries a stamped `salt_version`, the candidate whose label matches is looked up and **only that one** must reproduce the `contributor_id`: an unknown version fails safe (ownership cannot be proven). A legacy record without a stamp tries every candidate directly.
- **Revocation is O(1) and idempotent.** An `HSET` index (contribution_id → record) resolves the lookup with a single `HGET` without scanning the full ledger (with a one-time full scan as fallback for legacy records that predate the index) and a revocations index (`SADD`) turns revoking twice into a cheap no-op. The endpoint validates the id's shape (`d_` + 24 hex) before touching the store, and responds 404 if the contribution does not exist and 403 if the email does not prove ownership.

## The license gate: cite-only never becomes a value {#la-puerta-de-licencia-solo-cita-nunca-se-vuelve-valor}

This is the structural gate that lets contributed data flow into the corpus **without violating its license** (`server/trust/license-gate.ts`). It mirrors the `LicensePosture` gate of the source registry: a contribution whose license forbids redistribution **can only become a citation reference, never a baked indicator value**.

| License | Action in the corpus | What it allows |
|----------|--------------------|-------------|
| `open` / `cc-by` / `share-alike` | `indicator` | Values can be baked into the corpus and the public API. |
| `non-commercial` | `aggregates_only` | Derived aggregates only; never row-by-row republication. |
| `cite-only` | `citation_only` | Citation reference only; never a baked value. |

The gate is enforced at bake time: `scripts/bake-contributions.ts` reads the ledger export (`public/data/contributions.json`) and publishes the license-enforced projection (`gateContribution()`) to `public/api/v1/contributions.json`: the public API's contributions surface. When a cite-only contribution is projected to its public form, its geographies and pillars are emptied to `[]`: no coverage whatsoever is republished (`gateViolation()` is the test-proven invariant behind that rule). The receipt stamps the posture (`corpus_posture`) so the contributor sees up front what their data can become.

```mermaid
flowchart TD
    S["Ledger export (public/data/contributions.json)"] --> G["gateContribution per record"]
    G -->|"open, cc-by, share-alike"| I["indicator: bakeable values"]
    G -->|"non-commercial"| A["aggregates_only: derived aggregates only"]
    G -->|"cite-only"| C["citation_only: geographies and pillars emptied"]
    I --> P["public/api/v1/contributions.json with count,<br/>redistributable and citation_only counters"]
    A --> P
    C --> P
    P --> M["Additive patch to the index.json manifest"]
```

The artifact declares its own contract: it carries the `license_gate` note in plain text and the `redistributable` / `citation_only` counters, so an API consumer sees how many records are gated without reading the code. The script rewrites only that artifact and two manifest fields, it never regenerates the full API tree (`bake-api.ts` also produces it in a full rebake).

## The empty registry is the honest state {#el-registro-vacio-es-el-estado-honesto}

The public artifact publishes `{ "count": 0, "contributions": [] }` today — and that zero is a product guarantee, not an error and not a stub waiting to be filled with fakes. The ledger accrues only real pledges under explicit, revocable consent: **there are no demo, seeded, or invented contributions** — the same honesty pattern as the empty correction log on [/confianza](https://futuros.xyz/confianza).

The interface discloses that state on-screen instead of hiding it. Both the public registry on [/contribuir](https://futuros.xyz/contribuir) and the data-trust block on /confianza render a diligence panel readable in a single screenshot: the explicit `count: 0`, the license gate that fixes what each contribution may become (cite-only → citation reference only; non-commercial → aggregates only; open/cc-by/share-alike → bakeable indicators), and the live link to the artifact that proves it (`GET /api/v1/contributions.json`). The panel also distinguishes two states that must not be conflated: the shared ledger **unconfigured** on a deployment (receipts still issue, and it says so) versus a configured, **honestly empty** ledger. For a diligence review, empty and verifiable *is* the demo: any row that ever appears will be a real pledge. Both surfaces read the same public artifact (`GET /api/v1/contributions.json`), so the numeral on screen is bound to its `count` field rather than a literal in the code, and when the artifact carries them the panel also shows its `generated_at` date and its verbatim `license_gate` note — the gate as the machine publishes it, next to the three posture bullets that are our reading of it. If the artifact omits one of those fields, nothing is rendered in its place: never an invented date, never an invented gate.

## Rights, not ownership — and the CARE / LGPD anchor {#derechos-no-propiedad-y-el-anclaje-care-lgpd}

The framework is **rights, not ownership**: the contributor does not "sell" an asset, they retain rights over its use, consent with a bounded purpose, revocable. Data tagged as Indigenous carries an explicit authority-to-control flag, following the **CARE** principles (Collective Benefit, Authority to Control, Responsibility, Ethics). Email handling (used only for an out-of-band operational notification (Mailgun, best-effort), never persisted) follows the data-minimization logic of Brazil's **LGPD** and kindred frameworks in the region, not an imported template. The same discipline extends to analytics: the client identifies with a SHA-256 of the email computed in the browser; the raw address never leaves the page.

## What is live today vs. phased {#que-esta-en-vivo-hoy-vs-por-fases}

| | Status |
|---|--------|
| Contribution with a consent gate | **Live** — [/contribuir](https://futuros.xyz/contribuir?lang=en) |
| Hash-verifiable receipt (reproducible SHA-256) | **Live** |
| Append-only ledger + tombstone revocation | **Live** (KV Redis configured in production; public registry empty, count 0 as of 2026-10-16; if the store is missing, `persisted: false`) |
| License gate (cite-only never becomes a value) | **Live** (build rule) |
| Transparent points rubric | **Live** |
| HMAC-SHA256 issuer signature (v2 receipt) | **Live, per environment** — enabled by `TRUST_RECEIPT_HMAC_KEY`; authenticates the issuer, not third-party verifiable |
| Third-party-verifiable Ed25519 signature | **On the roadmap** — without it, issuance is proven by presence in the ledger |
| Custody by an independent trustee | **Phased** — long-term, administration moves out of the operator |
| Operational privacy tiers / clean rooms | **Phased** — the schema already models them; execution comes later |
| On-chain settlement | **Phased** — schema ready (`chain_anchor` reserved); no chain yet |
| Sensitivity tiers + record encryption | **Phased**: today the privacy mode (`PrivacyMode`) is declared metadata only, not enforced; records are stored in plaintext |
| Zero-knowledge proof-of-record | **Phased**: no code yet; it would prove a record's presence in the ledger without revealing it |
| Community notes on contributions | **Phased**: no code yet |
| Contributor incentive charter | **Phased**: the transparent points rubric is already live; what remains phased is the governing charter and token settlement |

## Related surfaces {#superficies-relacionadas}

- [/contribuir](https://futuros.xyz/contribuir?lang=en): the contribution form and the public receipt registry.
- [/datos-abiertos](https://futuros.xyz/datos-abiertos?lang=en): the open corpus with its declared license.
- [/linaje](https://futuros.xyz/linaje?lang=en): the provenance lineage of the figures.
- [/confianza](https://futuros.xyz/confianza?lang=en): the trust badges and traceability.

Follow the cycle to [Pillar 2 — Sovereign Model](/en/pilares/modelo-soberano), the model this corpus makes possible.
