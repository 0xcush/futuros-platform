/**
 * Guard tests for the enterprise-tenant SPEC (Friday-review upgrade #3).
 *
 * Two jobs:
 *   1. The spec's executable vocabulary exists and behaves: the `tnt-`
 *      namespace predicate, the id-minting grammar, the exported interfaces.
 *   2. Leak guards pin — from TODAY, before any implementation — that no
 *      tenant material has reached the public surfaces, and that the spec
 *      stayed spec: production chat code neither mentions LatamGPT/tenant
 *      levers nor imports this layer. When the implementation PR lands,
 *      each guard it invalidates must be flipped DELIBERATELY in that PR —
 *      that is the point of a spec guard.
 *
 * Run with `bun test`.
 */
import { test, expect } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import {
  TENANT_CITATION_PREFIX,
  TENANT_SPEC_ENV_LEVERS,
  isTenantCitationId,
  mintTenantCitationId,
} from "./types.js";
import { inferSourceKey, syntheticCitation } from "../../src/lib/source-registry";
import type {
  Tenant,
  TenantCitationAuditEntry,
  TenantFallbackRecord,
  TenantPrincipal,
  TenantProviderPolicy,
} from "./types.js";

const ROOT = join(import.meta.dir, "..", "..");

// --- 1. The spec vocabulary exists and behaves ------------------------------

test("tnt- namespace: prefix constant and shared predicate", () => {
  expect(TENANT_CITATION_PREFIX).toBe("tnt-");
  expect(isTenantCitationId("tnt-minambiente-co-decreto-1523-2026")).toBe(true);
  // Existing namespaces must never read as tenant ids.
  expect(isTenantCitationId("wb-si-pov-gini-arg-2024")).toBe(false);
  expect(isTenantCitationId("web-exa-1")).toBe(false);
  expect(isTenantCitationId("calc-gap-col-2025")).toBe(false);
  expect(isTenantCitationId("pilot-agua-src-1")).toBe(false);
});

test("mintTenantCitationId pins the id grammar, lowercase like all citation ids", () => {
  expect(mintTenantCitationId("minambiente-co", "Decreto 1523", 2026)).toBe(
    "tnt-minambiente-co-decreto-1523-2026",
  );
  expect(mintTenantCitationId("CAF", "Contrato de Crédito")).toBe(
    "tnt-caf-contrato-de-credito",
  );
  expect(isTenantCitationId(mintTenantCitationId("caf", "x"))).toBe(true);
});

test("source registry does not claim tnt-: no synthetic reconstruction, ever (T2)", () => {
  // Today this holds because no prefix rule matches tnt-; this pin turns the
  // accident into an invariant — a future gap-source prefix that collides
  // with the tenant namespace must go red here, not silently start
  // synthesizing resolvable records for tenant citations.
  const id = mintTenantCitationId("caf", "contrato de credito", 2026);
  expect(inferSourceKey(id)).toBe("UNKNOWN");
  expect(syntheticCitation(id)).toBeNull();
  expect(inferSourceKey(TENANT_CITATION_PREFIX)).toBe("UNKNOWN");
});

test("spec interfaces exist and compose (compile-time via tsconfig.server, shape here)", () => {
  const principal: TenantPrincipal = {
    tenant_id: "caf",
    subject: "a1b2c3", // salted pseudonym — never an email
    roles: ["analyst", "auditor"],
    session_id: "s-1",
    authenticated_at: "2026-09-02T12:00:00Z",
    expires_at: "2026-09-02T20:00:00Z",
  };
  const audit: TenantCitationAuditEntry = {
    tenant_id: principal.tenant_id,
    subject: principal.subject,
    session_id: principal.session_id,
    generation_id: "g-1",
    citation_id: "wb-si-pov-gini-arg-2024",
    event: "emitted",
    surface: "chat",
    cell: { parameter: "gini", geography: "ARG", year: 2024 },
    shown_at: "2026-09-02T12:01:00Z",
  };
  const policy: TenantProviderPolicy = {
    default_provider: "sovereign",
    provider_label: "LatamGPT",
    fallback: "deny",
  };
  const fallback: TenantFallbackRecord = {
    tenant_id: "caf",
    session_id: "s-1",
    from_provider: "sovereign",
    to_provider: "openrouter",
    to_sovereign: false,
    reason: "APIConnectionTimeoutError",
    policy: "record-and-allow",
    occurred_at: "2026-09-02T12:02:00Z",
  };
  const tenant: Tenant = {
    id: "caf",
    name: "CAF — Banco de Desarrollo de América Latina",
    kind: "dfi",
    sso: { protocol: "oidc", issuer: "https://idp.caf.com", allowed_domains: ["caf.com"] },
    overlay: { enabled: false, store_uri_env: "TENANT_OVERLAY_STORE_URL", sensitivity: "T2", retention_days: 365 },
    provider_policy: policy,
    status: "spec",
  };
  expect(audit.event).toBe("emitted");
  expect(fallback.to_sovereign).toBe(false);
  expect(tenant.status).toBe("spec");
  expect(TENANT_SPEC_ENV_LEVERS.length).toBe(3);
  for (const lever of TENANT_SPEC_ENV_LEVERS) {
    expect(lever.env.length).toBeGreaterThan(0);
    for (const name of lever.env) expect(name.startsWith("TENANT_")).toBe(true);
  }
});

// --- 2. Leak guards: the boundary holds, and the spec stayed spec -----------

test("types module is pure: no env access, no runtime imports, no I/O", () => {
  const src = readFileSync(join(ROOT, "server", "tenant", "types.ts"), "utf8");
  expect(src).not.toContain("process.env");
  expect(src).not.toContain("node:fs");
  expect(src).not.toContain("fetch(");
  // Only type-only imports — the module must stay side-effect free.
  const runtimeImports = src
    .split("\n")
    .filter((l) => /^import\s/.test(l) && !/^import type\s/.test(l));
  expect(runtimeImports).toHaveLength(0);
});

test("public dataset registry carries no tenant material (check-catalog inventories it publicly)", () => {
  const src = readFileSync(join(ROOT, "server", "chat", "datasets.ts"), "utf8");
  expect(src).not.toContain(TENANT_CITATION_PREFIX);
  expect(src).not.toMatch(/tenant/i);
});

test("public bake generators never reach tenant material", () => {
  // bake-api.ts republishes public/data verbatim; check-catalog.ts inventories
  // DATASETS publicly; bake-feeds.ts and build-search-index.ts bake the other
  // two public content surfaces the spec's threat T1 enumerates; and
  // bake-data-index.ts is the DISCOVERY-driven path — it readdir's public/data
  // and republishes what it finds into the crawlable _index.json manifest,
  // with no registration step to withhold (T1b).
  for (const script of [
    "bake-api.ts",
    "check-catalog.ts",
    "bake-feeds.ts",
    "build-search-index.ts",
    "bake-data-index.ts",
  ]) {
    const src = readFileSync(join(ROOT, "scripts", script), "utf8");
    expect(src).not.toMatch(/tenant/i);
    expect(src).not.toContain(TENANT_CITATION_PREFIX);
  }
});

test("public single-file artifacts contain no tnt- ids (content canaries)", () => {
  for (const rel of [
    ["public", "data", "citations.json"],
    ["public", "data", "catalog.json"],
    ["public", "data", "data-health.json"],
    ["public", "data", "search-index.json"],
    ["public", "data", "_index.json"],
    ["public", "data.json"],
  ] as const) {
    const path = join(ROOT, ...rel);
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path, "utf8")).not.toContain(`"${TENANT_CITATION_PREFIX}`);
  }
});

test("the WHOLE public tree carries no tenant-named file (filename canary)", () => {
  // Deliberately not an enumerated list of bake outputs. ~25 generators
  // discover their inputs with readdir + `.endsWith(".json")` and no
  // registration step (bake-data-index, bake-data-health, bake-composite-scores,
  // bake-explore-dataset, bake-markets-index, …), so a misplaced tenant file is
  // republished because it EXISTS, not because anyone registered it. The
  // boundary is therefore placement, and the canary must be the whole tree.
  // Names, not content: a full content scan of ~260MB has no place in the
  // suite that gates every build and scheduled refresh. This walk is ~14k
  // dirents in ~60ms.
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
    );
  const root = join(ROOT, "public");
  const files = walk(root);
  // Sanity: a canary that silently scanned nothing is not a canary.
  expect(files.length).toBeGreaterThan(1000);
  for (const file of files) {
    // Only judge the path below public/ — the worktree itself may be
    // named *-tenant.
    const below = file.slice(root.length);
    expect(below.includes(TENANT_CITATION_PREFIX)).toBe(false);
    expect(/tenant/i.test(below)).toBe(false);
  }
});

test("_index.json republishes discovered cells — none of them tenant-shaped (T1b)", () => {
  // bake-data-index.ts reads every public/data/parameter-cache/*.json it finds
  // and copies that cell's parameter_slug + geography into `keys[]` of a
  // manifest its own header calls "served publicly at
  // futuros.xyz/data/_index.json and crawlable as an authoritative description
  // of the corpus". So the leak here is CONTENT lifted out of a discovered
  // file, which a filename canary alone would not catch.
  const idx = JSON.parse(
    readFileSync(join(ROOT, "public", "data", "_index.json"), "utf8"),
  ) as { keys?: { param?: string; geo?: string }[] };
  const keys = idx.keys ?? [];
  expect(keys.length).toBeGreaterThan(0);
  for (const k of keys) {
    for (const v of [k.param, k.geo]) {
      if (!v) continue;
      expect(isTenantCitationId(v)).toBe(false);
      expect(/tenant/i.test(v)).toBe(false);
    }
  }
});

test("production provider seam is untouched this week: no LatamGPT, no tenant levers", () => {
  const src = readFileSync(join(ROOT, "server", "chat", "provider.ts"), "utf8");
  expect(src).not.toMatch(/latamgpt/i);
  expect(src).not.toContain("TENANT_");
});

test("nothing in server/chat imports the tenant layer yet (spec stayed spec)", () => {
  const dir = join(ROOT, "server", "chat");
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".ts")) continue;
    const src = readFileSync(join(dir, file), "utf8");
    expect(src).not.toContain("../tenant/");
  }
});
