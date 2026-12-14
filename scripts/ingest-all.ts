/**
 * ingest-all.ts — unified, failure-isolated data refresh.
 *
 * Runs the three source kinds in order and records a freshness ledger:
 *   1. series   — runMultisource()  → parameter-cache cells (+ citations)
 *   2. documents — runDocuments()   → documents/ + news/ (multi-provider)
 *   3. signals   — runSignals()     → signals/ (LLM extraction, cited+validated)
 *
 * Each stage is wrapped so a dead stage logs and the others still run. After
 * each, public/data/refresh-meta.json gains a namespaced `sources` entry
 * (series:* / doc:* / signal:*) beside the existing WB-keyed `indicators` block
 * (left intact for back-compat). Writes go through scripts/lib/refresh-meta.ts
 * so a successful docs/series/signals stage cannot skip the ledger (the 07-28
 * bypass-refresh defect) and so social cannot overwrite `generated_at`.
 *
 * Usage:
 *   bun run scripts/ingest-all.ts
 *   bun run scripts/ingest-all.ts --countries=MEX,BRA --days-back=30
 *   bun run scripts/ingest-all.ts --skip-series        # docs + signals only
 *   bun run scripts/ingest-all.ts --skip-docs --skip-signals   # series only
 *   bun run scripts/ingest-all.ts --model=claude-sonnet-4-6 --api
 *   INGEST_GUARD=1 bun run scripts/ingest-all.ts   # abort if a source loses >30% records
 */

import { runMultisource } from "./ingest-multisource";
import { runDocuments } from "./ingest-documents";
import { runSignals, pruneOrphanSignals } from "./bake-signals";
import { snapshotPerSourceCounts, compareSnapshots, formatDeltaTable } from "./ingest-guard";
import {
  hoursFromNow,
  loadRefreshMeta,
  mergeSources,
  saveRefreshMeta,
  stampLane,
  type RefreshMetaFile,
} from "./lib/refresh-meta";

async function main() {
  const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
  const countries = arg("countries")?.split(",") ?? null;
  const daysBack = arg("days-back") ? Math.max(1, parseInt(arg("days-back")!, 10)) : 365;
  const model = arg("model");
  const backend = process.argv.includes("--api") ? "api" : "cli";
  const signalConcurrency = arg("signal-concurrency") ? parseInt(arg("signal-concurrency")!, 10) : 3;
  const skipSeries = process.argv.includes("--skip-series");
  const skipDocs = process.argv.includes("--skip-docs");
  const skipSignals = process.argv.includes("--skip-signals");

  const now = new Date().toISOString();
  const meta: RefreshMetaFile = await loadRefreshMeta();
  meta.sources ??= {};

  console.log(`[ingest-all] start ${now}  (countries: ${countries?.join(",") ?? "all"}, daysBack: ${daysBack})`);

  // ── Stage 1: numeric + bulk series ──────────────────────────────────────────
  if (!skipSeries) {
    // Optional loss guard (INGEST_GUARD=1): snapshot per-source record counts
    // before the run so an adapter that "succeeds" with a fraction of its usual
    // coverage cannot silently delete cells (the fetch-failed-written-as-
    // nothing-there defect class). Flag unset: no snapshot, behavior unchanged.
    const guardOn = process.env.INGEST_GUARD === "1";
    const guardBefore = guardOn ? await snapshotPerSourceCounts() : null;
    try {
      const r = await runMultisource();
      // Compare before touching the ledger: an aborted run must not record a
      // successful series refresh in refresh-meta.json.
      if (guardBefore) {
        const rows = compareSnapshots(guardBefore, await snapshotPerSourceCounts());
        const changed = rows.filter((x) => x.delta !== 0);
        if (changed.length) console.log(`[ingest-guard] per-source deltas:\n${formatDeltaTable(changed)}`);
        else console.log(`[ingest-guard] per-source counts unchanged`);
        const breaches = rows.filter((x) => x.breached);
        if (breaches.length) {
          console.error(
            `[ingest-guard] ABORT: ${breaches.length} source(s) lost >30% of records: ` +
            breaches.map((x) => `${x.source} (${x.before}→${x.after})`).join(", ") +
            `. Inspect the deltas above; if the run was bad, restore the cache ` +
            `(git checkout -- public/data/parameter-cache public/data/citations.json).`,
          );
          process.exit(1);
        }
      }
      const seriesRows: Record<string, unknown> = {};
      for (const [src, n] of Object.entries(r.perSource)) {
        const cov = r.coverage.filter((c) => c.source_key === src);
        const maxCountries = cov.reduce((m, c) => Math.max(m, c.countries), 0);
        // Spread the existing row so fields written by bake-source-ledger
        // (cadence_*, vintage, tier) survive between prebuild re-bakes.
        const prev = (meta.sources?.[`series:${src}`] ?? {}) as Record<string, unknown>;
        seriesRows[`series:${src}`] = {
          ...prev,
          kind: "series", last_refreshed: now, next_refresh_due: hoursFromNow(720),
          indicator_instances: n, indicators: cov.length, coverage: { countries: maxCountries, of: 25 },
        };
      }
      mergeSources(meta, seriesRows);
      stampLane(meta, "corpus", "ingest-all", now);
      console.log(`[ingest-all] series ✓ — ${r.indicatorsWritten} instances, ${r.cellsTouched} cells`);
      await saveRefreshMeta(meta);
    } catch (e) {
      console.warn(`[ingest-all] series ✗ — ${(e as Error).message}`);
    }
  }

  // ── Stage 2: documents (newspapers / RSS / gazettes / search) ───────────────
  if (!skipDocs) {
    try {
      const r = await runDocuments({ countries, daysBack });
      const docRows: Record<string, unknown> = {};
      for (const [prov, n] of Object.entries(r.perProvider)) {
        docRows[`doc:${prov}`] = {
          kind: "document", last_refreshed: now, next_refresh_due: hoursFromNow(24), docs: n,
        };
      }
      docRows["doc:_summary"] = {
        kind: "document", last_refreshed: now,
        keys_with_results: r.keysWithResults, keys_total: r.keysTotal, docs: r.docsWritten,
        keys_preserved: r.keysPreserved,
      };
      mergeSources(meta, docRows);
      stampLane(meta, "docs", "ingest-all", now);
      console.log(`[ingest-all] documents ✓ — ${r.docsWritten} docs across ${r.keysWithResults} keys`);
      await saveRefreshMeta(meta);
    } catch (e) {
      console.warn(`[ingest-all] documents ✗ — ${(e as Error).message}`);
    }
  }

  // ── Stage 3: signal extraction (LLM, cited + validated) ─────────────────────
  if (!skipSignals) {
    try {
      const r = await runSignals({ countries, model, backend, concurrency: signalConcurrency });
      mergeSources(meta, {
        [`signal:${backend === "api" ? (model ?? "haiku") : "cli"}`]: {
          kind: "signal", last_refreshed: now, next_refresh_due: hoursFromNow(24),
          signals: r.signalsWritten, figures_validated: r.figuresValidated,
          dropped: r.dropped, cells: r.cellsProcessed,
        },
      });
      stampLane(meta, "signals", "ingest-all", now);
      console.log(`[ingest-all] signals ✓ — +${r.signalsWritten} (${r.figuresValidated} figures, ${r.dropped} dropped)`);
      await saveRefreshMeta(meta);
    } catch (e) {
      console.warn(`[ingest-all] signals ✗ — ${(e as Error).message}`);
    }
  }

  // ── Integrity guard: drop signals orphaned by a docs refresh ────────────────
  // A docs refresh rotates URLs; any signal whose source doc left the file would
  // fail the check-signals build gate. This deterministic, LLM-free sweep runs
  // whenever docs or signals were touched — even if a per-cell extraction failed.
  if (!skipDocs || !skipSignals) {
    try {
      const p = await pruneOrphanSignals();
      if (p.removed) console.log(`[ingest-all] signal-integrity ✓ — pruned ${p.removed} orphan(s) across ${p.cells} cell(s)`);
    } catch (e) {
      console.warn(`[ingest-all] signal-integrity ✗ — ${(e as Error).message}`);
    }
  }

  await saveRefreshMeta(meta);
  console.log(`[ingest-all] done. Ledger: public/data/refresh-meta.json (sources block)`);
}

main().catch((e) => {
  console.error("[ingest-all] fatal:", e);
  process.exit(1);
});
