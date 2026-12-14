/**
 * fix-adm1-negative-anchor-deltas.ts — persist the negative-anchor delta
 * correction into the ADM1 parameter cache at rest.
 *
 * THE DEFECT
 * ----------
 * The ADM1 generators compute the state-vs-country delta as
 *     (state - national) / national * 100
 * (see scripts/synthesize-adm1-cache.mjs, scripts/ingest-adm1-gdl.ts). When the
 * national anchor is NEGATIVE — the WGI-style z-score anchors used by the
 * `justicia-estado-derecho` and `gobernanza-democratica` cells — that
 * denominator inverts the sign: a state BETTER than its country carries a
 * negative delta and a worse state carries a positive one. 303 of the 4,658
 * cached cells have a negative anchor; 300 of them stored a sign-inverted
 * delta.
 *
 * The RENDER path was fixed by adding effectiveDelta() in
 * src/lib/state-adm1.ts, which recomputes against |national| whenever the
 * anchor is negative. But the files on disk still stored the inverted value, so
 * every consumer that reads them directly (the chat corpus, the public/api
 * bake, any future bake) still got the wrong sign. This script writes the
 * correction into the data.
 *
 * WHAT IT DOES
 * ------------
 * Applies effectiveDelta() — imported from src/lib/state-adm1.ts, NOT
 * reimplemented, so the at-rest definition can never drift from the render-time
 * one — to every cell, and rewrites `delta_vs_country_pct` where the stored
 * value differs. effectiveDelta is the identity for non-negative and null
 * anchors, so only negative-anchor cells can change; the script asserts that
 * every other file comes out byte-identical.
 *
 * src/lib/state-adm1.ts is deliberately NOT changed: the render-time guard
 * stays in place as defense in depth, so a future ingest that reintroduces the
 * bad formula still renders correctly while scripts/check-adm1-deltas.ts fails
 * the build.
 *
 * KNOWN PRECISION CAVEAT (documented, not hidden)
 * -----------------------------------------------
 * The generators store `state_value` rounded to 2 decimals but computed the
 * stored delta from the UNROUNDED state value. Recomputing from the rounded
 * value (what effectiveDelta must do — it only sees the file) therefore shifts
 * the magnitude slightly: median 0.4 pp, max 6.2 pp across the 303 cells, and
 * for 2 cells with a near-zero anchor (justicia JAM saint-andrew, saint-thomas;
 * anchor -0.0777, state rounded to -0.08) it even lands on the opposite sign
 * from the algebraic flip of the stored value. That is accepted on purpose: the
 * value at rest must equal what the UI renders from the same file, and the file
 * only carries the rounded state value. Fixing the residual noise requires
 * storing state_value at full precision, which is a generator change (see
 * DEFERRED below) and outside this script's remit.
 *
 * DEFERRED (other owners): the generators still emit the bad formula and would
 * reintroduce the inversion on the next ingest. All 303 negative-anchor cells in
 * the cache today carry the "[SIMULATED] … ponderada por población/área" note,
 * i.e. they came from synthesize-adm1-cache.mjs. Three write-paths need the fix:
 *   - scripts/synthesize-adm1-cache.mjs:165 — divides by `nationalValue`; use
 *     `Math.abs(nationalValue)` (this is the one that produced all 303).
 *   - scripts/ingest-adm1-gdl.ts:196 — divides by `natVal`; same fix. GDL values
 *     are positive today, so it is latent, not active.
 *   - scripts/bake-subnational.ts:203 — stores the jitter fraction directly while
 *     `state_value = baseline * (1 + delta)`; with a negative baseline a positive
 *     delta yields a state BELOW its country, so the stored sign inverts the same
 *     way. Compute it from the values instead:
 *     `(stateValue - baseline) / Math.abs(baseline) * 100`, using the same rounded
 *     `state_value` that lands in the file so at-rest equals what the UI renders.
 * scripts/ingest-adm1-homicide.ts:136 and scripts/bake-adm1-ibge.ts:119 divide by
 * the raw national too, but their anchors (rates, per-capita GDP) cannot go
 * negative — leave them, the gate covers them if that ever changes.
 *
 * scripts/check-adm1-deltas.ts is the gate that catches the regression. It runs
 * inside scripts/check-subnational-series.ts, which is NOT part of `prebuild`
 * today, so it is not yet enforced on every deploy: wiring
 * `bun run scripts/check-adm1-deltas.ts` into the package.json `prebuild` chain
 * (it needs no network and takes ~1s over 4,658 files) is deferred to the
 * package.json owner.
 *
 * Usage:
 *   bun run scripts/fix-adm1-negative-anchor-deltas.ts            # dry run
 *   bun run scripts/fix-adm1-negative-anchor-deltas.ts --apply    # write
 */

import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { effectiveDelta, type AdmCacheRow } from "../src/lib/state-adm1";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ADM1_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1");

const APPLY = process.argv.includes("--apply");

/** Matches the delta line without disturbing any other byte of the file. */
const DELTA_LINE =
  /^([ \t]*"delta_vs_country_pct":[ \t]*)(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|null)([ \t]*,?)[ \t]*$/gm;

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

/** Deep-equal ignoring the delta field — proves nothing else moved. */
function sameExceptDelta(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const strip = (o: Record<string, unknown>) => {
    const c = { ...o };
    delete c.delta_vs_country_pct;
    return JSON.stringify(c);
  };
  return strip(a) === strip(b);
}

async function main() {
  const files = (await fs.readdir(ADM1_DIR))
    .filter((f) => f.endsWith(".json") && f !== "_index.json")
    .sort();

  const before = new Map<string, string>();
  const errors: string[] = [];
  const changed: { file: string; from: number | null; to: number | null }[] = [];
  let negAnchor = 0;
  let inverted = 0;

  for (const f of files) {
    const p = path.join(ADM1_DIR, f);
    const raw = await fs.readFile(p, "utf8");
    before.set(f, raw);
    let row: AdmCacheRow;
    try {
      row = JSON.parse(raw) as AdmCacheRow;
    } catch (e) {
      errors.push(`${f}: unparseable JSON (${String(e)})`);
      continue;
    }

    const stored = row.delta_vs_country_pct ?? null;
    const want = effectiveDelta(row);
    const neg = row.national_value != null && row.national_value < 0;
    if (neg) negAnchor++;
    if (
      neg && stored != null && want != null &&
      stored !== 0 && want !== 0 && stored > 0 !== want > 0
    ) inverted++;

    if (stored === want) continue;

    if (!neg) {
      // effectiveDelta is the identity for non-negative / null anchors, so a
      // diff here means the imported definition changed shape. Refuse to write.
      errors.push(`${f}: non-negative anchor but effectiveDelta differs (${stored} -> ${want}) — aborting`);
      continue;
    }

    const matches = raw.match(DELTA_LINE) ?? [];
    if (matches.length !== 1) {
      errors.push(`${f}: expected exactly 1 delta_vs_country_pct line, found ${matches.length}`);
      continue;
    }
    const next = raw.replace(DELTA_LINE, (_m, head: string, _v: string, tail: string) =>
      `${head}${want === null ? "null" : JSON.stringify(want)}${tail}`,
    );
    const reparsed = JSON.parse(next) as Record<string, unknown>;
    if (!sameExceptDelta(row as unknown as Record<string, unknown>, reparsed)) {
      errors.push(`${f}: rewrite touched a field other than delta_vs_country_pct — aborting`);
      continue;
    }
    if (reparsed.delta_vs_country_pct !== want) {
      errors.push(`${f}: rewritten delta ${String(reparsed.delta_vs_country_pct)} != ${String(want)}`);
      continue;
    }
    changed.push({ file: f, from: stored, to: want });
    if (APPLY) await fs.writeFile(p, next);
  }

  if (errors.length) {
    console.error(`✗ fix-adm1-deltas: ${errors.length} error(s), nothing further written:`);
    for (const e of errors.slice(0, 20)) console.error("  - " + e);
    process.exit(1);
  }

  console.log(
    `[fix-adm1-deltas] ${files.length} cells scanned · ${negAnchor} negative anchors · ` +
      `${inverted} sign-inverted before · ${changed.length} ${APPLY ? "rewritten" : "would be rewritten"}`,
  );
  for (const c of changed.slice(0, 5)) console.log(`  e.g. ${c.file}: ${c.from} -> ${c.to}`);
  if (changed.length > 5) console.log(`  …and ${changed.length - 5} more`);

  if (!APPLY) {
    console.log("dry run — re-run with --apply to write");
    return;
  }

  /* ── verification sweep over every cell ───────────────────────────────── */
  const changedSet = new Set(changed.map((c) => c.file));
  const vErr: string[] = [];
  let stillInverted = 0;
  let untouched = 0;

  for (const f of files) {
    const raw = await fs.readFile(path.join(ADM1_DIR, f), "utf8");
    const row = JSON.parse(raw) as AdmCacheRow;
    const want = effectiveDelta(row);
    const stored = row.delta_vs_country_pct ?? null;

    if (stored !== want) vErr.push(`${f}: stored ${String(stored)} != effectiveDelta ${String(want)}`);
    if (
      stored != null && want != null && stored !== 0 && want !== 0 && stored > 0 !== want > 0
    ) stillInverted++;

    // sign must agree with (state - national) wherever the stored, rounded
    // state_value resolves the comparison beyond its own rounding half-width.
    const n = row.national_value, s = row.state_value;
    if (n != null && s != null && stored != null) {
      const dec = (String(s).split(".")[1] ?? "").length;
      const eps = 0.5 * Math.pow(10, -dec);
      const diff = s - n;
      if (Math.abs(diff) > eps && Math.abs(stored) >= 0.05 && stored > 0 !== diff > 0) {
        vErr.push(`${f}: delta ${stored} contradicts state(${s}) - national(${n})`);
      }
    }

    if (!changedSet.has(f)) {
      if (sha(raw) !== sha(before.get(f)!)) vErr.push(`${f}: unchanged cell is not byte-identical`);
      else untouched++;
    }
  }

  console.log(
    `[verify] ${files.length} cells · ${stillInverted} direction inversions remain · ` +
      `${untouched}/${files.length - changed.length} non-negative-anchor cells byte-identical`,
  );
  if (vErr.length) {
    console.error(`✗ verification failed with ${vErr.length} violation(s):`);
    for (const e of vErr.slice(0, 20)) console.error("  - " + e);
    process.exit(1);
  }
  console.log("✓ zero direction inversions; every untouched cell byte-identical.");
}

main().catch((e) => {
  console.error("[fix-adm1-deltas] fatal:", e);
  process.exit(1);
});
