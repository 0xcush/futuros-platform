#!/usr/bin/env bun
/**
 * check-signals.ts — data-level honesty gate for the signals layer.
 *
 * check-traced.ts greps rendered numbers in components; it cannot see JSON data
 * files. This sibling gate validates the extracted-signal store at build time so
 * a dishonest signal never ships:
 *
 *   For every public/data/signals/<param>__<iso>.json signal:
 *     (a) source_url is a non-empty URL;
 *     (b) source_url exists in the matching public/data/documents/<param>__<iso>.json
 *         (provenance is real, not hallucinated);
 *     (c) if `figure` is present, the referenced document's snippet contains it
 *         verbatim (normalized) — no invented numbers;
 *     (d) doc_id matches that document.
 *
 * EXCEPTION — type "earth_obs": deterministic signals emitted by
 * bake-earthobs-signals.ts (no LLM). They cite the upstream machine source
 * (Climate TRACE / INPE) directly, so no documents/ sibling exists; they are
 * held to earthObsSignalViolation() instead (allowlisted https host, ISO date,
 * figure verbatim in claim_es). The LLM path (a)–(d) is unchanged, and
 * bake-signals' VALID_TYPES still rejects "earth_obs" from model output.
 *
 * Exits 0 on pass, 1 on first batch of violations (mirrors check-traced).
 *
 * Usage: bun run scripts/check-signals.ts
 */

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { earthObsSignalViolation } from "./sources/lib";

const ROOT = new URL("..", import.meta.url).pathname;
const SIGNALS_DIR = join(ROOT, "public", "data", "signals");
const DOCS_DIR = join(ROOT, "public", "data", "documents");

interface Violation { file: string; signal: string; reason: string }

function normalizeUrl(u: string): string {
  try {
    const url = new URL(u);
    url.hash = "";
    for (const k of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|ref|ref_src|mc_|igs|cmpid)/i.test(k)) url.searchParams.delete(k);
    }
    let s = `${url.hostname.replace(/^www\./, "")}${url.pathname}`.toLowerCase().replace(/\/+$/, "");
    const q = url.searchParams.toString();
    return q ? `${s}?${q}` : s;
  } catch {
    return (u || "").trim().toLowerCase();
  }
}

const fold = (s: string) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();

function main() {
  if (!existsSync(SIGNALS_DIR)) {
    console.log("[check-signals] no signals/ directory — nothing to verify. OK.");
    process.exit(0);
  }

  const files = readdirSync(SIGNALS_DIR).filter((f) => f.endsWith(".json"));
  const violations: Violation[] = [];
  let signalsChecked = 0;
  let figuresChecked = 0;
  let earthObsChecked = 0;

  for (const f of files) {
    let signals: any[];
    try {
      signals = JSON.parse(readFileSync(join(SIGNALS_DIR, f), "utf8"));
    } catch (e) {
      violations.push({ file: f, signal: "(file)", reason: `unparseable JSON: ${(e as Error).message}` });
      continue;
    }
    if (!Array.isArray(signals) || signals.length === 0) continue;

    // Load the sibling documents file for provenance checks.
    const docPath = join(DOCS_DIR, f);
    const docs: any[] = existsSync(docPath) ? JSON.parse(readFileSync(docPath, "utf8")) : [];
    const byUrl = new Map<string, any>();
    for (const d of docs) byUrl.set(normalizeUrl(String(d.url ?? "")), d);

    for (const s of signals) {
      signalsChecked++;
      const id = String(s.id ?? "(no-id)");
      const url = String(s.source_url ?? "");
      if (!url) { violations.push({ file: f, signal: id, reason: "empty source_url" }); continue; }

      // Deterministic earth-obs lane: no documents/ sibling — structural gate,
      // plus cell binding (the signal must live in its own parameter×geo file).
      if (s.type === "earth_obs") {
        earthObsChecked++;
        const reason = earthObsSignalViolation(s);
        if (reason) violations.push({ file: f, signal: id, reason });
        else if (f !== `${s.parameter}__${s.geography_id}.json`) {
          violations.push({ file: f, signal: id, reason: `earth_obs cell mismatch: signal says ${s.parameter}__${s.geography_id}` });
        }
        continue;
      }

      const doc = byUrl.get(normalizeUrl(url));
      if (!doc) {
        violations.push({ file: f, signal: id, reason: `source_url not found in documents/${f} (hallucinated provenance)` });
        continue;
      }
      if (s.doc_id && doc.id && String(s.doc_id) !== String(doc.id)) {
        violations.push({ file: f, signal: id, reason: `doc_id ${s.doc_id} ≠ matched document ${doc.id}` });
      }
      if (s.figure != null && String(s.figure).trim()) {
        figuresChecked++;
        if (!fold(String(doc.snippet ?? "")).includes(fold(String(s.figure)))) {
          violations.push({ file: f, signal: id, reason: `figure "${s.figure}" not verbatim in source snippet (invented number)` });
        }
      }
    }
  }

  if (violations.length) {
    console.error(`\n[check-signals] ✗ ${violations.length} violation(s):\n`);
    for (const v of violations.slice(0, 40)) {
      console.error(`  ${v.file} · ${v.signal}\n    → ${v.reason}`);
    }
    if (violations.length > 40) console.error(`  … and ${violations.length - 40} more`);
    console.error(`\nEvery signal figure must trace verbatim to its source document. Fix or drop the offending signals.`);
    process.exit(1);
  }

  console.log(`[check-signals] ✓ ${signalsChecked} signals across ${files.length} files (of which ${earthObsChecked} earth-obs pass the structural gate); ${figuresChecked} figures all trace to source. OK.`);
  process.exit(0);
}

main();
