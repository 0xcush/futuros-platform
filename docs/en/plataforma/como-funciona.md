---
title: How it works
description: "The technical, visual walkthrough at /como-funciona: how Futuros captures, verifies, protects and publishes data, with two tracks (public data and contributed data), a declared status per stage and labs that run the real cryptography in the browser."
---

# How it works

[futuros.xyz/como-funciona](https://futuros.xyz/como-funciona?lang=en) is the page we show technical and institutional partners to explain, stage by stage, what happens to a data point from the moment it exists at an agency (or at an institution that contributes it) until it appears as a cited figure. It is public, trilingual and needs no credential. This page documents what it shows and what it guarantees.

## Two tracks, one corpus

```mermaid
flowchart LR
  subgraph A["A · Public data"]
    A1["A1 Source registry"] --> A2["A2 Ingestion"] --> A3["A3 Provenance"] --> A4["A4 Bake and gates"] --> A5["A5 Publishing"]
  end
  subgraph B["B · Contributed data"]
    B1["B1 Consent"] --> B2["B2 Client-side encryption"] --> B3["B3 Pseudonymization"] --> B4["B4 Receipt"] --> B5["B5 Ledger and revocation"]
    B5 --> B6["B6 TEE clean room"]
    B5 --> B7["B7 Compute at source"]
    B5 --> B8["B8 Public signature and anchoring"]
  end
  A5 --> C["Cited corpus: UI, API, assistant"]
  B6 --> C
  B7 --> C
```

The track is chosen with tabs and kept in the URL hash (`#publicos` or `#aportados`), so a shared link opens the right track directly.

## The status of each stage

Each stage wears a badge that must match the code on `main`. The source of truth is `src/routes/como-funciona.content.ts`; if a stage changes status, it changes there and in this table in the same PR.

| Stage | Status | What it means today |
|---|---|---|
| A1–A5 | In production | The full public-data pipeline, described in [The data pipeline](./pipeline-de-datos) and [Provenance](./procedencia). |
| B1 Consent | In production | `validateContribution()` requires `consent: true`; the license fixes the corpus posture. The pledge is recorded, not the dataset. |
| B2 Client-side encryption | Next phase | Envelope encryption (AES-256-GCM + HPKE RFC 9180) specified in [phase H](./procedencia-avanzada#fase-h-niveles-de-sensibilidad-y-cifrado-por-registro). Not built. |
| B3 Pseudonymization | In production | `contributor_id` = SHA-256 with the secret salt `TRUST_ID_SALT`; without it, production issues no receipts. |
| B4 Receipt | In production | `receipt_hash` SHA-256 over the canonical body; v2 adds an issuer HMAC-SHA256 when `TRUST_RECEIPT_HMAC_KEY` exists. |
| B5 Ledger and revocation | In production | The code and the shared store are in production: KV Redis, with the same env names and the same precedence as the rate limiter (`KV_REST_API_*` first, then `UPSTASH_REDIS_REST_*`; #1287). `GET /api/contribute` returns `configured: true`. The public registry is live and currently empty (`count` 0, checked 2026-10-16). The page checks it live. |
| B6 TEE clean room | Design | Confidential VM (AMD SEV-SNP / Intel TDX, confidential GPU) with remote attestation, attestation-gated key release and aggregate-only, differentially private output. |
| B7 Compute at source | Design | A node inside the contributor's infrastructure that runs only Ed25519-signed manifests; federated learning with secure aggregation. |
| B8 Public signature and anchoring | Design | Ed25519 over `receipt_hash` + an RFC 6962 Merkle log anchored with RFC 3161 / OpenTimestamps ([phases C and D](./procedencia-avanzada#fase-d-log-de-transparencia-con-anclaje-externo)). |

Design stages name candidate technologies in as much technical detail as possible, but none is built or contracted, and the page says so on each one. The page closes with a "What we do not claim today" block and the sovereignty posture regarding US hardware roots of trust.

## Two reading layers

Each stage first shows a plain-language line and the "in → out" flow. The **Show technical detail** button (or the **Technical mode** switch, which opens them all) reveals the specification, the notes, a two-column threat model (what you can verify / what is not possible) and references to this documentation.

## The labs

Nothing on the page is a mock:

- **Trace a figure (A3).** Takes a real `citation_id`, parses it with `parseMultiId()`, resolves it with the source registry's `inferSourceKey()` / `deepLinkFor()` and looks up the published record in `public/data/citations/<ISO3>.json`.
- **Recompute a receipt (B3–B4).** Recomputes `contributor_id`, `salt_version`, `contribution_id`, the canonical body, `receipt_hash` and the optional v2 signature with Web Crypto, in the browser, with no network calls. `src/lib/trust-receipt-web.ts` is a port of `server/trust/ledger.ts`, and `src/lib/trust-receipt-web.test.ts` requires byte-for-byte parity with `makeReceipt()` for v1 and v2 receipts: if the server changes the algorithm, the build fails before the demo can drift. It uses the **public** development salt and says so: its ids never match production ones.
- **Independent verifier.** Accepts any receipt, including a real one from [/contribuir](https://futuros.xyz/contribuir?lang=en): strips `receipt_hash` and the signature, canonicalizes the rest and recomputes SHA-256. A button tampers with a field to show the hash stops matching.
- **Attacker's view.** Demonstrates the dictionary attack against a `contributor_id` computed with the public salt, which is exactly why production requires a secret `TRUST_ID_SALT`.
- **Ledger status (B5).** Reads `GET /api/contribute` and shows whether the shared store is configured.

The headline figures (observations, citation records) are read live from `/api/v1/index.json` and link to that file.

## Related pages

- The thesis and full receipt mechanics live in [Data Trust](../pilares/fideicomiso-de-datos).
- The target cryptographic sequence (phases C, D, G, H) lives in [Provenance: roadmap](./procedencia-avanzada); `/como-funciona` presents it and does not redefine it. If the two diverge, the page is corrected, not the roadmap.
