/**
 * check-adm1-deltas.ts — regression gate for the ADM1 delta sign inversion.
 *
 * The ADM1 generators compute the state-vs-country delta as
 * (state - national) / national. With a NEGATIVE national anchor (the WGI-style
 * z-scores behind `justicia-estado-derecho` and `gobernanza-democratica`) that
 * denominator inverts the sign, so a state better than its country reads as
 * worse. 300 of 4,658 cached cells shipped inverted; the render path was patched
 * with effectiveDelta(), and scripts/fix-adm1-negative-anchor-deltas.ts
 * persisted the correction into the files.
 *
 * This gate stops a future ingest from putting it back. Two assertions, both
 * exhaustive over public/data/parameter-cache-adm1:
 *
 *   1. STORED vs RECOMPUTED — the stored delta must not disagree in sign with
 *      effectiveDelta() (imported from src/lib/state-adm1.ts, never
 *      reimplemented, so the gate cannot drift from the renderer).
 *   2. STORED vs OBSERVATION — the stored delta must not disagree in sign with
 *      (state_value - national_value). This one is independent of any formula:
 *      a positive delta must mean the state sits above its country, whatever
 *      the anchor. It is skipped when |state - national| falls inside the
 *      rounding half-width of the stored state_value, because the generators
 *      store state_value rounded to 2 decimals while computing the delta from
 *      the unrounded value: with a near-zero anchor (e.g. innovacion GTM,
 *      anchor 0.00609, state stored 0.01) the rounded difference carries no
 *      trustworthy sign. 21 such cells exist today and are legitimate.
 *
 * Exits non-zero on any violation. Run:
 *   bun run scripts/check-adm1-deltas.ts
 * Also invoked from scripts/check-subnational-series.ts.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { effectiveDelta, type AdmCacheRow } from "../src/lib/state-adm1";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ADM1_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1");

/** Deltas below this magnitude are noise, not a direction claim. */
const SIGN_FLOOR = 0.05;

export interface Adm1DeltaReport {
  cells: number;
  negativeAnchors: number;
  errors: string[];
}

export async function checkAdm1Deltas(): Promise<Adm1DeltaReport> {
  const errors: string[] = [];
  let files: string[] = [];
  try {
    files = (await fs.readdir(ADM1_DIR)).filter((f) => f.endsWith(".json") && f !== "_index.json");
  } catch {
    return { cells: 0, negativeAnchors: 0, errors: [`adm1 cache dir missing: ${ADM1_DIR}`] };
  }

  let negativeAnchors = 0;
  for (const f of files.sort()) {
    let row: AdmCacheRow;
    try {
      row = JSON.parse(await fs.readFile(path.join(ADM1_DIR, f), "utf8")) as AdmCacheRow;
    } catch (e) {
      errors.push(`adm1/${f}: unparseable JSON (${String(e)})`);
      continue;
    }
    const stored = row.delta_vs_country_pct ?? null;
    const n = row.national_value ?? null;
    const s = row.state_value ?? null;
    if (n != null && n < 0) negativeAnchors++;
    if (stored == null) continue;

    // 1. sign(stored) vs sign(effectiveDelta)
    const want = effectiveDelta(row);
    if (want != null && Math.abs(stored) >= SIGN_FLOOR && Math.abs(want) >= SIGN_FLOOR && stored > 0 !== want > 0) {
      errors.push(
        `adm1/${f}: stored delta ${stored} disagrees in sign with recomputed ${want} ` +
          `(national ${String(n)} — negative anchor inversion is back; divide by Math.abs(national))`,
      );
    }

    // 2. sign(stored) vs sign(state - national), outside state_value rounding
    if (n != null && s != null) {
      const decimals = (String(s).split(".")[1] ?? "").length;
      const eps = 0.5 * Math.pow(10, -decimals);
      const diff = s - n;
      if (Math.abs(diff) > eps && Math.abs(stored) >= SIGN_FLOOR && stored > 0 !== diff > 0) {
        errors.push(
          `adm1/${f}: stored delta ${stored} contradicts the observation ` +
            `state ${s} vs national ${n} (difference ${diff.toFixed(4)})`,
        );
      }
    }
  }

  return { cells: files.length, negativeAnchors, errors };
}

async function main() {
  const r = await checkAdm1Deltas();
  console.log(
    `[check-adm1-deltas] ${r.cells} ADM1 cells checked (${r.negativeAnchors} negative national anchors).`,
  );
  if (r.errors.length) {
    console.error(`\n✗ check-adm1-deltas: ${r.errors.length} violation(s):`);
    for (const e of r.errors.slice(0, 40)) console.error("  - " + e);
    if (r.errors.length > 40) console.error(`  …and ${r.errors.length - 40} more`);
    process.exit(1);
  }
  console.log("✓ check-adm1-deltas: every stored delta points the same way as the data it describes.");
}

if (import.meta.main) {
  main().catch((e) => {
    console.error("[check-adm1-deltas] fatal:", e);
    process.exit(1);
  });
}
