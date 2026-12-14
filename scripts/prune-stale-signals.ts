#!/usr/bin/env bun
/**
 * prune-stale-signals.ts — drop signals that fail the check-signals honesty gate.
 *
 * Documents rotate (365-day window, daily refresh); a signal whose source
 * document left the window has no in-repo provenance and must not ship.
 * This applies the exact same matching rules as scripts/check-signals.ts:
 *   (a) non-empty source_url,
 *   (b) source_url present (URL-normalized) in documents/<param>__<iso>.json,
 *   (c) figure, if any, verbatim (whitespace/case-folded) in the doc snippet.
 *
 * EXCEPTION — type "earth_obs" (deterministic, bake-earthobs-signals.ts):
 * these cite the upstream machine source directly and have no documents/
 * sibling, so the doc-window rule would delete them on every docs refresh.
 * They are kept while they pass earthObsSignalViolation() and pruned (with a
 * ledger entry) when they don't — same exemption as check-signals.ts. The
 * exemption is bounded by a per-source age cap (earthObsSignalStale, capped by
 * EARTH_OBS_MAX_AGE_DAYS): the doc window is what expires an LLM signal, so
 * without a cap the earth-obs lane would be the one lane that never expires.
 *
 * Pruned signals are appended to state/pruned-signals.jsonl with a reason so
 * nothing is silently deleted.
 *
 * Usage: bun run scripts/prune-stale-signals.ts [--dry-run]
 */

import { readdirSync, readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { earthObsSignalStale, earthObsSignalViolation } from "./sources/lib";

const ROOT = new URL("..", import.meta.url).pathname;
const SIGNALS_DIR = join(ROOT, "public", "data", "signals");
const DOCS_DIR = join(ROOT, "public", "data", "documents");
const LEDGER = join(ROOT, "state", "pruned-signals.jsonl");
const DRY = process.argv.includes("--dry-run");
// One clock for the whole run, so every cell is judged against the same instant.
const NOW = new Date();

// Mirrors check-signals.ts exactly — keep in sync.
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
    console.log("[prune-signals] no signals/ directory — nothing to prune.");
    return;
  }

  const files = readdirSync(SIGNALS_DIR).filter((f) => f.endsWith(".json"));
  let kept = 0;
  let pruned = 0;
  const ledgerRows: string[] = [];

  for (const f of files) {
    let signals: any[];
    try {
      signals = JSON.parse(readFileSync(join(SIGNALS_DIR, f), "utf8"));
    } catch {
      continue; // unparseable files are the gate's problem, not the pruner's
    }
    if (!Array.isArray(signals) || signals.length === 0) continue;

    const docPath = join(DOCS_DIR, f);
    const docs: any[] = existsSync(docPath) ? JSON.parse(readFileSync(docPath, "utf8")) : [];
    const byUrl = new Map<string, any>();
    for (const d of docs) byUrl.set(normalizeUrl(String(d.url ?? "")), d);

    const next = signals.filter((s) => {
      const url = String(s.source_url ?? "");
      let reason = "";
      // Deterministic earth-obs lane: never doc-window-bound. Keep while the
      // structural gate passes; prune (ledgered) when it doesn't.
      if (s.type === "earth_obs") {
        // Structural gate first, then the clock: an earth_obs signal has no
        // document window to age out of, so without a cadence cap a dead
        // upstream would leave its last reading on screen as "última alerta"
        // forever. See EARTH_OBS_MAX_AGE_DAYS for why the cap is per source.
        const r = earthObsSignalViolation(s) ?? earthObsSignalStale(s, NOW);
        if (!r) return true;
        pruned++;
        ledgerRows.push(JSON.stringify({ pruned_at: new Date().toISOString(), file: f, id: s.id, reason: `earth_obs: ${r}`, signal: s }));
        return false;
      }
      const doc = url ? byUrl.get(normalizeUrl(url)) : undefined;
      if (!url) reason = "empty source_url";
      else if (!doc) reason = "source document no longer in window";
      else if (s.figure != null && String(s.figure).trim() && !fold(String(doc.snippet ?? "")).includes(fold(String(s.figure))))
        reason = "figure not verbatim in source snippet";
      if (!reason) return true;
      pruned++;
      ledgerRows.push(JSON.stringify({ pruned_at: new Date().toISOString(), file: f, id: s.id, reason, signal: s }));
      return false;
    });

    kept += next.length;
    if (next.length !== signals.length && !DRY) {
      writeFileSync(join(SIGNALS_DIR, f), JSON.stringify(next, null, 2) + "\n");
    }
  }

  if (ledgerRows.length && !DRY) appendFileSync(LEDGER, ledgerRows.join("\n") + "\n");
  console.log(`[prune-signals] ${DRY ? "(dry-run) " : ""}pruned ${pruned}, kept ${kept} across ${files.length} files.${pruned ? ` Ledger: state/pruned-signals.jsonl` : ""}`);
}

main();
