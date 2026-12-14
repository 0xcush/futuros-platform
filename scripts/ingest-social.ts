/**
 * ingest-social.ts — the social / real-time "pulse" refresh.
 *
 * Wraps runTrends() (scripts/bake-trends.ts) and records a freshness ledger entry
 * in public/data/refresh-meta.json under `social:*`, beside the series:/doc:/signal:
 * entries written by ingest-all.ts. Does NOT bump top-level `generated_at` —
 * that field is the last non-social ingest; social freshness lives in
 * sources.social:* and lanes.social (scripts/lib/refresh-meta.ts). Loads .env.local so provider keys (REDDIT_*,
 * YOUTUBE_API_KEY, SERPAPI_KEY) are available; GDELT needs none.
 *
 * Usage:
 *   bun run scripts/ingest-social.ts                       # all pillars × countries
 *   bun run scripts/ingest-social.ts --countries=MEX,BRA   # slice (for a daemon tick)
 *   bun run scripts/ingest-social.ts --days-back=7
 *
 * Production cadence: invoked by the parent /futuros-tick daemon (preferred) or the
 * .github/workflows/social-ingest.yml cron. GDELT updates every ~15 min.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runTrends } from "./bake-trends";
import { runCivic } from "./bake-civic";
import { runAttention } from "./bake-attention";
import {
  hoursFromNow,
  loadRefreshMeta,
  mergeSources,
  saveRefreshMeta,
  stampLane,
} from "./lib/refresh-meta";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

async function loadEnv() {
  try {
    const txt = await fs.readFile(path.join(ROOT, ".env.local"), "utf8");
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch { /* no .env.local — keys may come from shell env (GDELT needs none) */ }
}

async function main() {
  await loadEnv();
  const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split("=")[1];
  // Blank --countries= (how the GH Action passes "all") must mean ALL countries, not a
  // [""] filter that matches nothing — that variant baked empty civic/social indexes and
  // made the workflow's prebuild green-gate fail on every scheduled run.
  const countriesRaw = (arg("countries") ?? "").split(",").map((c) => c.trim()).filter(Boolean);
  const countries = countriesRaw.length ? countriesRaw : null;
  const daysBack = arg("days-back") ? Math.max(1, parseInt(arg("days-back")!, 10)) : 14;
  const concurrency = arg("concurrency") ? parseInt(arg("concurrency")!, 10) : 2;

  const now = new Date().toISOString();
  console.log(`[ingest-social] start ${now} (countries: ${countries?.join(",") ?? "all"}, window: ${daysBack}d)`);

  const r = await runTrends({ countries, daysBack, cellConcurrency: concurrency });

  // Civic pulse (GDELT Events / CAMEO) — failure-isolated so a dead Events harvest
  // never sinks the whole social refresh.
  let civic = { countries: 0, totalEvents: 0 };
  try {
    civic = await runCivic({ countries });
  } catch (e) {
    console.warn(`[ingest-social] civic ✗ — ${(e as Error).message}`);
  }

  // Civic attention (Wikimedia pageviews of tracked decision-makers) — failure-isolated.
  let attn = { countries: 0, figures: 0, totalViews: 0 };
  try {
    attn = await runAttention({ countries, daysBack: 7 });
  } catch (e) {
    console.warn(`[ingest-social] attention ✗ — ${(e as Error).message}`);
  }

  // Freshness ledger — social must NOT bump top-level generated_at (that field
  // means last non-social ingest). Stamp sources.social:* + lanes.social only.
  const meta = await loadRefreshMeta();
  const socialRows: Record<string, unknown> = {};
  for (const [prov, posts] of Object.entries(r.perProvider)) {
    socialRows[`social:${prov}`] = {
      kind: "social", last_refreshed: now, next_refresh_due: hoursFromNow(1), posts,
    };
  }
  socialRows["social:_summary"] = {
    kind: "social", last_refreshed: now,
    cells_with_data: r.cellsWithData, cells_total: r.cells, countries: r.countries,
    total_volume: r.totalVolume, window_days: daysBack,
  };
  socialRows["social:civic"] = {
    kind: "civic", last_refreshed: now, next_refresh_due: hoursFromNow(2),
    countries: civic.countries, events: civic.totalEvents,
  };
  socialRows["social:attention"] = {
    kind: "attention", last_refreshed: now, next_refresh_due: hoursFromNow(6),
    countries: attn.countries, figures: attn.figures, views: attn.totalViews,
  };
  mergeSources(meta, socialRows);
  stampLane(meta, "social", "ingest-social", now);
  await saveRefreshMeta(meta);

  console.log(`[ingest-social] done — ${r.cellsWithData}/${r.cells} cells, ${r.countries} countries, vol ${r.totalVolume}; civic ${civic.countries} countries / ${civic.totalEvents} events; attention ${attn.figures} figures / ${attn.countries} countries. Ledger: refresh-meta.json (social:*)`);
}

main().catch((e) => { console.error("[ingest-social] fatal:", e); process.exit(1); });
