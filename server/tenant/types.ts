/**
 * Enterprise tenant + sovereign inference — SPEC TYPES ONLY.
 *
 * This module is the executable half of docs/plataforma/tenant-empresarial.md
 * (Friday-review upgrade #3, 2026-09-02). It defines the vocabulary of the
 * tenant boundary so the implementation PR can be reviewed against a fixed
 * contract — it is deliberately NOT wired into anything:
 *
 *   - types and pure functions only; no env access, no I/O, no side effects
 *   - nothing under server/chat/ may import this module until the
 *     implementation PR flips that guard on purpose
 *     (see server/tenant/types.test.ts)
 *
 * Vocabulary reuse, not invention: citation ids stay snake_case `citation_id`
 * (src/types/parameter.ts, server/backlog/turns.ts), citation records reuse
 * ChatCitation (server/chat/types.ts), provider ids extend the ProviderInfo
 * universe (server/chat/provider.ts), and the `tnt-` namespace predicate
 * mirrors isWebNamespaced (server/chat/quarantine.ts) /
 * isExternalCitationId (src/lib/source-registry.ts).
 */

import type { ChatCitation } from "../chat/types.js";

// ---------------------------------------------------------------------------
// §A — Identity & tenant boundary
// ---------------------------------------------------------------------------

/**
 * Stable tenant identifier. Lowercase slug, minted once at onboarding
 * (e.g. "minambiente-co", "caf"). Appears inside `tnt-` citation ids, audit
 * entries and fallback records; never contains PII.
 */
export type TenantId = string;

/** The institution classes the tenant layer is designed for. */
export type TenantKind = "ministry" | "regulator" | "dfi" | "multilateral";

/**
 * Federated identity only — the platform never stores credentials. OIDC is
 * the spec'd protocol; SAML is a later phase if a ministerial IdP requires it.
 * Broker choice (Auth0 / WorkOS / direct OIDC) is explicitly out of scope
 * for this spec.
 */
export type TenantSsoProtocol = "oidc" | "saml";

export interface TenantSsoConfig {
  protocol: TenantSsoProtocol;
  /** Exact issuer URL the token must come from — verified, never inferred. */
  issuer: string;
  /** Email domains allowed to map into this tenant (T5: IdP spoofing). */
  allowed_domains: string[];
  /** OIDC client id. Secrets live in deployment config, never in the repo. */
  client_id?: string;
}

export type TenantRole = "viewer" | "analyst" | "admin" | "auditor";

/**
 * The identity inside one authenticated session. `subject` is a salted
 * pseudonym (TRUST_ID_SALT pattern, server/trust/ledger.ts) — email never
 * enters logs or audit entries (T4).
 */
export interface TenantPrincipal {
  tenant_id: TenantId;
  /** Salted pseudonym of the IdP subject — stable per tenant, not reversible. */
  subject: string;
  roles: TenantRole[];
  session_id: string;
  /** ISO-8601 timestamps bounding the session's validity window. */
  authenticated_at: string;
  expires_at: string;
}

// ---------------------------------------------------------------------------
// §B — Private corpus overlay & the `tnt-` citation namespace
// ---------------------------------------------------------------------------

/**
 * Reserved citation_id prefix for tenant overlay documents. A `tnt-` id
 * resolves ONLY inside the session that emitted it: never written to
 * public/data/citations.json, never registered in server/chat/datasets.ts
 * (check-catalog.ts inventories that registry publicly on every build), and
 * syntheticCitation() must return null for it. Grammar:
 * `tnt-<tenant>-<doc>[-<year>]`, minted lowercase like every citation id.
 */
export const TENANT_CITATION_PREFIX = "tnt-";

/**
 * The one legitimate way to test the tenant namespace — the same shared-
 * predicate discipline as isExternalCitationId()/isWebNamespaced() for
 * `web-`. Surfaces must never re-inline the prefix.
 */
export function isTenantCitationId(id: string): boolean {
  return id.startsWith(TENANT_CITATION_PREFIX);
}

/**
 * Pure formatting helper pinning the id grammar. Inputs are slugified to
 * the citation-id charset; ids come out lowercase.
 */
export function mintTenantCitationId(
  tenantId: TenantId,
  docSlug: string,
  year?: number,
): string {
  const slug = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  const base = `${TENANT_CITATION_PREFIX}${slug(tenantId)}-${slug(docSlug)}`;
  return year ? `${base}-${year}` : base;
}

/**
 * A citation record for an overlay document. Same wire shape the client
 * registry already consumes (SSE `citations` event) — the extra fields make
 * the ACL requirement type-visible: a TenantScopedCitation without a
 * matching session ACL renders as a dangling marker, never as a resolved
 * source (T2).
 */
export interface TenantScopedCitation extends ChatCitation {
  tenant_id: TenantId;
  /** Discriminant: this record must never leave the session that minted it. */
  tenant_only: true;
}

/** Sensitivity tiers, aligned with procedencia-avanzada fase H (T0–T3). */
export type TenantSensitivityTier = "T0" | "T1" | "T2" | "T3";

/**
 * Where and how a tenant's overlay corpus lives. Always outside the repo
 * and outside public/** — placement is not merely the FIRST mitigation for
 * T1, it is the only structural one, because the leak paths come in two
 * classes and only one of them has a chokepoint to gate:
 *
 *   - registration-driven — check-catalog.ts inventories every dataset
 *     registered in server/chat/datasets.ts. Guardable: don't register.
 *   - discovery-driven — bake-api.ts copies public/data/* into the public
 *     API, and ~25 generators (bake-data-index.ts, bake-data-health.ts,
 *     bake-composite-scores.ts, bake-explore-dataset.ts, …) glob their
 *     inputs with readdir + `.endsWith(".json")`. There is no registration
 *     step to withhold: a misplaced file is picked up because it EXISTS.
 *     bake-data-index.ts then republishes each discovered cell's
 *     parameter_slug and geography into public/data/_index.json, which its
 *     own header documents as "served publicly at futuros.xyz/data/_index.json
 *     and crawlable as an authoritative description of the corpus".
 *
 * Plus public/** is served as static assets. Hence the filename canary in
 * types.test.ts walks the WHOLE public tree, not an enumerated list of bake
 * outputs — an enumeration of generators is not the boundary; placement is.
 */
export interface TenantOverlayConfig {
  enabled: boolean;
  /** Env-var NAME holding the object-store URI — the value never enters the repo. */
  store_uri_env: string;
  sensitivity: TenantSensitivityTier;
  retention_days: number;
  max_documents?: number;
}

// ---------------------------------------------------------------------------
// §C — Citation audit log
// ---------------------------------------------------------------------------

/**
 * `emitted`  — the citation_id was shown to the user (streamed in an answer).
 * `opened`   — the user opened the citation (drawer / deep link).
 * `exported` — the citation left the session in an export artifact.
 */
export type TenantCitationAuditEvent = "emitted" | "opened" | "exported";

export type TenantAuditSurface = "chat" | "drawer" | "export" | "embed";

/** The cell a citation backs — derivable from the id grammar itself
 * (extractGeography()/extractYear() in src/lib/source-registry.ts). */
export interface TenantAuditCell {
  parameter?: string;
  geography?: string;
  year?: number;
}

/**
 * One audit record: WHO saw WHICH citation WHEN, and which cell it backs.
 * Written for every citation_id (public or `tnt-`) shown to a tenant user.
 * Never carries email (T4). Tenant citation ids never travel to PostHog:
 * today `source_click` (src/components/citations/CiteRef.tsx and
 * CitationDrawer.tsx) DOES ship the clicked citation id as an event
 * property, so the implementation MUST suppress client analytics whenever
 * isTenantCitationId(id) — threat T7; this audit log replaces that
 * telemetry inside the tenant.
 */
export interface TenantCitationAuditEntry {
  tenant_id: TenantId;
  /** TenantPrincipal.subject — salted pseudonym, never an email. */
  subject: string;
  session_id: string;
  /** Client-minted join key already used by the chat funnel. */
  generation_id?: string;
  citation_id: string;
  event: TenantCitationAuditEvent;
  surface: TenantAuditSurface;
  cell?: TenantAuditCell;
  /** ISO-8601. */
  shown_at: string;
}

/**
 * Persistence seam — implementation follows the proven turn-log pattern
 * (server/backlog/turns.ts): per-tenant Redis key, append-only with
 * tenant-configured retention, time-budgeted best-effort writes, token-gated
 * fail-closed reads. The log belongs to the tenant (exportable by its
 * `auditor` role), it is not a platform surveillance instrument.
 */
export interface TenantAuditLog {
  append(entry: TenantCitationAuditEntry): Promise<void>;
  query(filter: {
    tenant_id: TenantId;
    subject?: string;
    citation_id?: string;
    since?: string;
    until?: string;
  }): Promise<TenantCitationAuditEntry[]>;
}

// ---------------------------------------------------------------------------
// §D — Sovereign provider policy (LatamGPT via the existing seam)
// ---------------------------------------------------------------------------

/**
 * Provider ids as the chat seam knows them (ProviderInfo.id in
 * server/chat/provider.ts). LatamGPT is NOT a new provider: it rides the
 * `sovereign` slot via SOVEREIGN_INFERENCE_URL/KEY/MODEL with
 * SOVEREIGN_INFERENCE_LABEL="LatamGPT" and an explicitly declared
 * SOVEREIGN_INFERENCE_REGION (the in-region claim is never inferred).
 */
export type TenantProviderId = "sovereign" | "openrouter" | "anthropic";

/**
 * What happens when the tenant's sovereign provider fails mid-request.
 * There is deliberately NO silent variant: no policy value allows leaving
 * the jurisdiction without a durable record (T3).
 *
 * `deny`             — fail closed: honest error before a non-sovereign
 *                      answer. Default for ministry/regulator tenants.
 * `record-and-allow` — the existing failover chain may proceed, but every
 *                      event writes a TenantFallbackRecord in addition to
 *                      the re-emitted SSE `provider` badge.
 */
export type TenantFallbackPolicy = "deny" | "record-and-allow";

export interface TenantProviderPolicy {
  /** Head of the session's provider chain. For a sovereign tenant: "sovereign". */
  default_provider: TenantProviderId;
  /** Human label the badge shows, e.g. "LatamGPT". */
  provider_label?: string;
  fallback: TenantFallbackPolicy;
}

/**
 * Durable, per-event record of a provider fallback in a tenant session.
 * Today's seam re-emits the SSE `provider` event and persists only the
 * turn's FINAL provider — not enough as compliance evidence. This record
 * survives the turn and is queryable per tenant.
 */
export interface TenantFallbackRecord {
  tenant_id: TenantId;
  session_id: string;
  generation_id?: string;
  from_provider: TenantProviderId;
  to_provider: TenantProviderId;
  /** False when the request left the sovereign jurisdiction — the fact the record exists to prove. */
  to_sovereign: boolean;
  /** Upstream reason, e.g. "APIConnectionTimeoutError". */
  reason: string;
  policy: TenantFallbackPolicy;
  /** ISO-8601. */
  occurred_at: string;
}

// ---------------------------------------------------------------------------
// The tenant record
// ---------------------------------------------------------------------------

export interface Tenant {
  id: TenantId;
  name: string;
  kind: TenantKind;
  sso: TenantSsoConfig;
  overlay: TenantOverlayConfig;
  provider_policy: TenantProviderPolicy;
  /** Nothing is live this week; the field exists so a pilot can be flagged honestly. */
  status: "spec" | "pilot" | "live";
}

/**
 * Env levers this spec introduces, in the registry shape of
 * server/http/env-levers.ts ({id, env, opens, probe}). NAMES only — no
 * value, no env access here; honesty-when-unconfigured (fail-closed)
 * is part of the contract. The sovereign provider levers already exist
 * (SOVEREIGN_INFERENCE_*) and are deliberately not duplicated.
 */
export const TENANT_SPEC_ENV_LEVERS = [
  {
    id: "tenant_registry",
    env: ["TENANT_REGISTRY_URL", "TENANT_REGISTRY_KEY"],
    opens: "the tenant config registry; unset = tenant surface does not exist",
    probe: "GET /api/tenant/health (spec)",
  },
  {
    id: "tenant_overlay",
    env: ["TENANT_OVERLAY_STORE_URL", "TENANT_OVERLAY_STORE_KEY"],
    opens: "per-tenant encrypted object store for the private corpus overlay",
    probe: "session-scoped only; no public probe by design",
  },
  {
    id: "tenant_audit",
    env: ["TENANT_AUDIT_TOKEN"],
    opens: "token-gated fail-closed read of the tenant citation audit log",
    probe: "GET /api/tenant/audit (spec; QUESTION_LOG_TOKEN pattern)",
  },
] as const;
