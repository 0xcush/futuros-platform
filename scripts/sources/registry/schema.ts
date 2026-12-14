/**
 * Source registry — the machine-readable spec for the 1000x ingestion system.
 *
 * One `SourceRecord` per data source. This file is the single source of truth
 * that the generic adapter engines (SdmxAdapter / CkanAdapter / OcdsAdapter /
 * EventAdapter / EntityAdapter / MicrodataAdapter, plus the existing
 * Series/Bulk/Provider kinds) consume by config rather than bespoke code.
 *
 * See DATA_1000X_PLAN.md §2 (registry-as-data) and SOURCES_CATALOG.md (the
 * human-readable view, generated from these records). Per-source endpoints,
 * volumes, licenses, and access gotchas were probe-verified 2026-06-13 and are
 * captured in state/source-research-2026-06-13/*.md.
 *
 * Honesty contract (unchanged from scripts/sources/README.md): a record's
 * `license.redistribute === false` makes it STRUCTURALLY ineligible for any
 * T1-writing adapter — validateRegistry() rejects a non-`provider` engine on a
 * cite-only source. Cite-only data can only ever become a citation reference.
 */

/** Generic ingestion engine that consumes this record (plan §3). */
export type AdapterEngine =
  | "series" // SeriesAdapter — numeric time-series from a live JSON API
  | "bulk" // BulkAdapter — downloads + parses CSV/XLSX/ZIP
  | "sdmx" // SdmxAdapter — SDMX REST (ILOSTAT, IMF, OECD, UNICEF, BIS, UNdata…)
  | "ckan" // CkanAdapter — CKAN/Socrata package_search/datastore (HDX, IDB, NSO portals)
  | "ocds" // OcdsAdapter — Open Contracting releases/records (SECOP, DNCP, PNCP…)
  | "event" // EventAdapter — (event_type, geo, time, magnitude, url) firehoses
  | "entity" // EntityAdapter — structured entities (laws, projects, politicians…)
  | "microdata" // MicrodataAdapter — bulk microdata aggregated to ADM1/ADM2 at ingest
  | "provider" // Document Provider — news/search/RSS/gazette, snippet+link only
  | "meta"; // meta-transport (DBnomics) — proxies many providers through one API

export type GeoLevel = "country" | "adm1" | "adm2" | "point" | "supranational";

/** Wiring lifecycle. The daemon's `ingest:due` tick drains `ready` rows. */
export type SourceStatus = "wired" | "ready" | "blocked" | "research";

export type Priority = "P0" | "P1" | "P2";

export interface LicensePosture {
  /** open | cc-by | non-commercial | share-alike | cite-only. */
  kind: "open" | "cc-by" | "non-commercial" | "share-alike" | "cite-only";
  /**
   * May the raw values be stored in T1/T2 and re-served? `false` ⇒ cite-only:
   * the source can ONLY become a citation reference, never a baked indicator.
   * Survey microdata that permits derived aggregates only is `redistribute:true`
   * with `aggregates_only:true`.
   */
  redistribute: boolean;
  /** Microdata that permits computed aggregates but not row-level republication. */
  aggregates_only?: boolean;
  note?: string;
}

export interface AuthSpec {
  kind: "none" | "env_key" | "registration" | "approval";
  /** Env var the adapter reads when kind === "env_key". */
  env?: string;
  note?: string;
}

export interface VerifySpec {
  /** Observations re-fetched and compared per due cycle by the value re-verifier. */
  sample_n: number;
  method: "refetch-compare" | "liveness-only" | "checksum";
}

export interface SourceRecord {
  /** UPPER_SNAKE stable key; matches SourceKey in src/lib/source-registry.ts where wired. */
  key: string;
  name: string;
  tier: "primary" | "secondary" | "curated";
  priority: Priority;
  status: SourceStatus;
  engine: AdapterEngine;
  license: LicensePosture;
  auth: AuthSpec;
  /** Callable endpoint or URL pattern ({iso3}/{code}/… placeholders allowed). */
  endpoint: string;
  /** Citation deep-link pattern (the per-record URL stamped into citations.json). */
  deep_link?: string;
  /** Days between refreshes; the freshness ledger compares against this. */
  cadence_days: number;
  /** ISO3 list, or "ALL" for the full 26-geo set. */
  geos: string[] | "ALL";
  geo_level: GeoLevel;
  /** Parameter slugs / pillar keys this source feeds. */
  pillars: string[];
  /** Estimated ingestible rows for our geos — drives the ±50% volume sentinel. */
  expected_volume: number;
  verify: VerifySpec;
  /** Free-form: gotchas, WAF notes, migration warnings (from the research files). */
  notes?: string;
}

// ─── Validation: the build-time honesty + license gate ───────────────────────

export interface RegistryIssue {
  key: string;
  severity: "error" | "warn";
  message: string;
}

const ENGINES: AdapterEngine[] = [
  "series", "bulk", "sdmx", "ckan", "ocds", "event", "entity", "microdata", "provider", "meta",
];
const ISO3_26 = new Set([
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
  "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
  "SLV", "SUR", "TTO", "URY", "VEN", "LATAM",
]);

/**
 * Validate the registry. Returns issues; an `error` means the build should fail.
 * The load-bearing rule (plan §4 license gate): a source whose license forbids
 * redistribution must NOT be wired to a value-producing engine — only `provider`
 * (snippet+link) or left as a cite-only reference. This makes "accidentally bake
 * a cite-only source" a compile-time impossibility, not a code-review hope.
 */
export function validateRegistry(records: SourceRecord[]): RegistryIssue[] {
  const issues: RegistryIssue[] = [];
  const seen = new Set<string>();

  for (const r of records) {
    const err = (message: string) => issues.push({ key: r.key, severity: "error", message });
    const warn = (message: string) => issues.push({ key: r.key, severity: "warn", message });

    if (!r.key || !/^[A-Z0-9_]+$/.test(r.key)) err(`invalid key "${r.key}" (need UPPER_SNAKE)`);
    if (seen.has(r.key)) err(`duplicate key "${r.key}"`);
    seen.add(r.key);

    if (!ENGINES.includes(r.engine)) err(`unknown engine "${r.engine}"`);
    if (!r.endpoint) err("missing endpoint");
    if (!r.pillars?.length && r.engine !== "provider") warn("no pillars declared");
    if (typeof r.expected_volume !== "number" || r.expected_volume < 0) {
      err("expected_volume must be a non-negative number (drives the volume sentinel)");
    }
    if (!r.verify || r.verify.sample_n < 0) err("missing/invalid verify block");

    // THE LICENSE GATE — structural, not advisory.
    if (r.license.redistribute === false && r.engine !== "provider" && r.status === "wired") {
      err(
        `license forbids redistribution but engine is "${r.engine}" and status is "wired" — ` +
          `cite-only sources may only feed a document provider or remain a citation reference`,
      );
    }
    if (r.license.aggregates_only && r.engine === "microdata") {
      // allowed, but flag so the adapter author remembers to aggregate, never row-dump.
      warn("aggregates_only microdata — adapter MUST emit derived aggregates, never raw rows");
    }

    if (Array.isArray(r.geos)) {
      for (const g of r.geos) if (!ISO3_26.has(g)) warn(`geo "${g}" not in the 26-geo set`);
    }
  }
  return issues;
}

/** Convenience: throw on any error-level issue (used by the build gate). */
export function assertRegistryValid(records: SourceRecord[]): void {
  const issues = validateRegistry(records);
  const errors = issues.filter((i) => i.severity === "error");
  if (errors.length) {
    const lines = errors.map((e) => `  [${e.key}] ${e.message}`).join("\n");
    throw new Error(`source registry invalid (${errors.length} error(s)):\n${lines}`);
  }
}
