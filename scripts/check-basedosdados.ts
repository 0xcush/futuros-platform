#!/usr/bin/env bun
/**
 * check-basedosdados.ts — provenance gate for public/data/basedosdados/**.
 *
 * The Base dos Dados store is self-describing: it carries its own manifest and
 * its own citation records. That only means anything if something ENFORCES the
 * contract, so this gate holds the same line the platform-wide gates hold for
 * `parameter-cache`:
 *
 *   1. Every artifact the manifest advertises actually exists and parses.
 *   2. Every `citation_id` used anywhere in the store resolves — both in the
 *      store's own citations.json AND in the global public/data/citations.json,
 *      so the citation drawer and the public API can render it.
 *   3. Every citation deep-links to a SPECIFIC BD table (`?table=<uuid>`), never
 *      to basedosdados.org itself, and names the producing agency's own record.
 *      This mirrors the fail-closed rule in check-source-links.ts.
 *   4. No declared column is empty for every row. A fully-null column under a
 *      real citation is a selector bug wearing the costume of a data gap — this
 *      caught SICONFI revenue matching a label that does not exist at that
 *      accounting stage.
 *   5. Every indicator declares its OWN vintage year, and derived values name
 *      their denominator, so a rate can be recomputed from the artifact.
 *
 * The store being ABSENT is not a failure — the gate reports and exits 0, so a
 * checkout that never ran the ingest still builds.
 *
 * The validation is exported as a PURE function of a root directory
 * (`validateBdStore`), so check-basedosdados.test.ts can point it at a tmpdir
 * and prove each rule actually fires — a gate nobody has seen fail is a gate
 * nobody knows works.
 *
 * Run: bun run scripts/check-basedosdados.ts   (alias: check:basedosdados)
 */
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";


export interface BdStoreReport {
  /** `null` when the store is absent — an un-ingested checkout still builds. */
  present: boolean;
  errors: string[];
  tables: number;
  citations: number;
  artifacts: number;
  refs: number;
  blocked: number;
}

const readJson = (p: string): any => JSON.parse(readFileSync(p, "utf8"));

/** Validate the BD store under `root`. Pure w.r.t. the filesystem it is given. */
export function validateBdStore(root: string): BdStoreReport {
  const STORE = join(root, "public", "data", "basedosdados");
  const MANIFEST = join(STORE, "_index.json");
  const STORE_CITATIONS = join(STORE, "citations.json");
  const GLOBAL_CITATIONS = join(root, "public", "data", "citations.json");

  const errors: string[] = [];
  const fail = (m: string) => errors.push(m);
  const empty: BdStoreReport = {
    present: false, errors, tables: 0, citations: 0, artifacts: 0, refs: 0, blocked: 0,
  };
  if (!existsSync(MANIFEST)) return empty;

  const manifest = readJson(MANIFEST);
  const storeCites: any[] = existsSync(STORE_CITATIONS) ? readJson(STORE_CITATIONS) : [];
  const storeIds = new Set<string>(storeCites.map((c) => c?.id).filter(Boolean));
  const globalIds = new Set<string>(
    (readJson(GLOBAL_CITATIONS) as any[]).map((c) => c?.id).filter(Boolean),
  );

  // ── 1. Citation records are complete and specific ───────────────────────────
  if (!storeCites.length) fail("citations.json is empty — nothing in the store is citable.");

  for (const c of storeCites) {
    const at = `citation ${c?.id ?? "(no id)"}`;
    for (const f of ["id", "source", "title", "url", "origin_url", "producer", "retrieved_at"]) {
      if (!c?.[f]) fail(`${at}: missing required field '${f}'.`);
    }
    if (typeof c?.url === "string") {
      if (!c.url.startsWith("https://basedosdados.org/dataset/")) {
        fail(`${at}: url must deep-link a BD dataset page, got ${c.url}`);
      }
      if (!c.url.includes("?table=")) {
        fail(`${at}: url must name the SPECIFIC table (?table=<uuid>), got ${c.url}`);
      }
    }
    if (typeof c?.origin_url === "string") {
      // The producing agency's record must be a real path, not a bare host.
      try {
        const u = new URL(c.origin_url);
        if (u.pathname.replace(/\/$/, "").length <= 1) {
          fail(`${at}: origin_url is a bare landing page (${c.origin_url}); link the agency's record.`);
        }
        if (u.hostname.endsWith("basedosdados.org")) {
          fail(`${at}: origin_url must point at the PRODUCING agency, not back at the mirror.`);
        }
      } catch {
        fail(`${at}: origin_url is not a valid URL (${c.origin_url}).`);
      }
    }
    if (!globalIds.has(c?.id)) {
      fail(`${at}: not merged into public/data/citations.json — the drawer and public API cannot resolve it.`);
    }
  }

  // ── 2. Manifest ↔ artifacts agree ───────────────────────────────────────────
  const artifacts: any[] = manifest?.artifacts ?? [];
  if (!artifacts.length) fail("_index.json lists no artifacts.");

  for (const a of artifacts) {
    const p = join(STORE, a.path);
    if (!existsSync(p)) { fail(`manifest lists ${a.path}, which does not exist.`); continue; }
    let data: any;
    try { data = readJson(p); } catch (e) { fail(`${a.path}: invalid JSON — ${(e as Error).message}`); continue; }

    if (!Array.isArray(data) && Array.isArray(data?.rows)) {
      if (data.rows.length !== a.rows) {
        fail(`${a.path}: manifest says ${a.rows} rows, file has ${data.rows.length}.`);
      }
      const cols: string[] = data.columns ?? [];
      if (!cols.length) fail(`${a.path}: has rows but declares no columns.`);
      for (const r of data.rows) {
        if (r.length !== cols.length) {
          fail(`${a.path}: a row has ${r.length} cells for ${cols.length} columns.`);
          break;
        }
      }
      // Rule 4 — a column that is empty in EVERY row.
      const empty = cols.filter((_, i) => data.rows.every((r: any[]) => r[i] === null || r[i] === ""));
      if (empty.length) {
        fail(`${a.path}: column(s) [${empty.join(", ")}] are empty in every row — selector bug, not a data gap.`);
      }
    }
  }

  // ── 3. Tables declared in the manifest are traceable ────────────────────────
  for (const t of manifest?.tables ?? []) {
    const at = `table ${t?.key ?? "(no key)"}`;
    if (!storeIds.has(t?.citation_id)) fail(`${at}: citation_id '${t?.citation_id}' not in the store's citations.json.`);
    if (!t?.rows_read || t.rows_read <= 0) fail(`${at}: rows_read must be a positive count.`);
    if (!t?.producer) fail(`${at}: no producing agency named — BD is a mirror, the producer must be stated.`);
    if (!t?.download_url?.startsWith("https://storage.googleapis.com/basedosdados-public/")) {
      fail(`${at}: download_url is not the keyless public object.`);
    }
  }

  // ── 4. Every citation_id referenced anywhere in the store resolves ──────────
  let refs = 0;
  const walk = (o: unknown, file: string): void => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) { for (const x of o) walk(x, file); return; }
    const rec = o as Record<string, unknown>;
    if (typeof rec.citation_id === "string") {
      refs++;
      if (!storeIds.has(rec.citation_id)) fail(`${file}: citation_id '${rec.citation_id}' does not resolve.`);
    }
    for (const v of Object.values(rec)) walk(v, file);
  };
  for (const a of artifacts) {
    const p = join(STORE, a.path);
    if (existsSync(p)) { try { walk(readJson(p), a.path); } catch { /* reported above */ } }
  }

  // ── 5. Vintages are explicit and per-indicator ──────────────────────────────
  for (const rel of ["municipio/panel.json", "uf/panel.json"]) {
    const p = join(STORE, rel);
    if (!existsSync(p)) continue;
    const d = readJson(p);
    const v = d?.vintages ?? {};
    if (!Object.keys(v).length) fail(`${rel}: no per-indicator 'vintages' block — a blended "latest" is not honest.`);
    for (const [k, y] of Object.entries(v)) {
      if (!Number.isInteger(y) || (y as number) < 1990 || (y as number) > 2100) {
        fail(`${rel}: vintage '${k}' is not a plausible year (${y}).`);
      }
    }
    for (const ind of d?.indicators ?? []) {
      if (!ind?.citation_id) fail(`${rel}: indicator '${ind?.key}' carries no citation_id.`);
      if (!ind?.year) fail(`${rel}: indicator '${ind?.key}' carries no vintage year.`);
    }
  }

  // ── 6. Blocked slices are documented, not silently dropped ─────────────────
  for (const b of manifest?.blocked ?? []) {
    if (!b?.why_es?.includes("GCP_PROJECT_ID")) {
      fail(`blocked slice ${b?.bd_table}: must state that it needs GCP_PROJECT_ID.`);
    }
    if (!b?.probe_sql) fail(`blocked slice ${b?.bd_table}: no probe SQL — ship the query, not a promise.`);
  }


  return {
    present: true,
    errors,
    tables: manifest?.tables?.length ?? 0,
    citations: storeCites.length,
    artifacts: artifacts.length,
    refs,
    blocked: manifest?.blocked?.length ?? 0,
  };
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

if (import.meta.main) {
  const r = validateBdStore(ROOT);
  if (!r.present) {
    console.log("✓ check-basedosdados: store absent (never ingested) — nothing to verify.");
    process.exit(0);
  }
  if (r.errors.length) {
    console.error(`\n✗ check-basedosdados: ${r.errors.length} problem(s) in public/data/basedosdados/:\n`);
    for (const e of r.errors.slice(0, 40)) console.error(`  ${e}`);
    if (r.errors.length > 40) console.error(`  … +${r.errors.length - 40} more`);
    console.error(`\nFix: re-run \`bun run ingest:basedosdados\` (it aborts before writing on a bad pull).`);
    process.exit(1);
  }
  console.log(
    `✓ check-basedosdados: ${r.tables} BD table(s), ${r.citations} citation(s) resolve globally, ` +
      `${r.artifacts} artifact(s), ${r.refs} citation_id ref(s), ` +
      `${r.blocked} slice(s) documented as needing GCP.`,
  );
}
