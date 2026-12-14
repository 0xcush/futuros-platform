/**
 * ingest-hf.ts — high-frequency batch ingest (POWER / FIRMS / CHIRPS / Ember
 * monthly / Wikimedia / GHS / ASIS / GFW / Meta movement).
 *
 * Writes compact JSON under public/data/hf-observations/. Does NOT touch
 * parameter-cache or bake-api's observations.csv (already over GitHub's 100 MB
 * wall). Does NOT bump refresh-meta generated_at — same honesty contract as
 * the social lane.
 *
 * Dead endpoints return [] (adapters never throw). FIRMS_MAP_KEY unset → skip
 * FIRMS cleanly. GFW_API_KEY unset → keyless download/csv (skip only if that
 * 403s). HF_SKIP_CHIRPS=1 isolates a CHIRPS legal hold from POWER.
 *
 * Usage:
 *   bun run scripts/ingest-hf.ts                  # all nine
 *   bun run scripts/ingest-hf.ts --feed=daily     # POWER + FIRMS + CHIRPS + GFW
 *   bun run scripts/ingest-hf.ts --feed=ember     # monthly CSV (1st + 15th)
 *   bun run scripts/ingest-hf.ts --feed=wiki      # pageviews (monthly day 3–5)
 *   bun run scripts/ingest-hf.ts --feed=ghs       # JRC built-up epochs (1st)
 *   bun run scripts/ingest-hf.ts --feed=asis      # FAO crop stress (1st)
 *   bun run scripts/ingest-hf.ts --feed=meta      # Meta movement rollup (1st + 15th)
 *   bun run scripts/ingest-hf.ts --feed=banxico   # Banxico SIE remesas/SPEI + FIX/tasa/TIIE/reservas
 *   bun run scripts/ingest-hf.ts --feed=wfp       # WFP market food prices via HDX (monthly)
 *   bun run scripts/ingest-hf.ts --feed=cammesa   # CAMMESA monthly demand via SSPM (monthly)
 *   bun run scripts/ingest-hf.ts --feed=chilecompra # ChileCompra OC monthly aggregates
 *   bun run scripts/ingest-hf.ts --feed=openaq    # OpenAQ S3 archive daily PM (unpublished)
 *   bun run scripts/ingest-hf.ts --feed=ons       # ONS Brazil load + reservoirs (unpublished)
 *   bun run scripts/ingest-hf.ts --feed=procurement # Mercado Publico CL daily counts (unpublished)
 *   bun run scripts/ingest-hf.ts --feed=paho      # PAHO dengue weekly (unpublished)
 *   bun run scripts/ingest-hf.ts --feed=remittances # CA remittances monthly (unpublished)
 *   bun run scripts/ingest-hf.ts --feed=s5p       # Sentinel-5P TROPOMI CO/NO2 (unpublished)
 *   bun run scripts/ingest-hf.ts --sources=NASA_POWER,CHIRPS
 *
 * INGEST_GUARD=1 snapshots hf-observations counts and aborts on >30% loss.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compareSnapshots, formatDeltaTable, GUARD_LOSS_THRESHOLD_PCT } from "./ingest-guard";
import {
  hoursFromNow,
  loadRefreshMeta,
  mergeSources,
  saveRefreshMeta,
  stampLane,
} from "./lib/refresh-meta";
import {
  adaptersFor,
  HF_ASIS_SOURCES,
  HF_BANXICO_SOURCES,
  HF_CAMMESA_SOURCES,
  HF_CHILECOMPRA_SOURCES,
  HF_DAILY_SOURCES,
  HF_EMBER_SOURCES,
  HF_GHS_SOURCES,
  HF_META_SOURCES,
  HF_ONS_SOURCES,
  HF_OPENAQ_SOURCES,
  HF_PAHO_SOURCES,
  HF_PROCUREMENT_SOURCES,
  HF_REMITTANCES_SOURCES,
  HF_S5P_SOURCES,
  HF_SOURCES,
  HF_WFP_SOURCES,
  HF_WIKI_SOURCES,
  snapshotHfCounts,
  writeStore,
  purgeUnpublishedHfStores,
  isPublishedHfSource,
  type HfSource,
} from "./sources/hf";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const FEEDS: Record<string, readonly HfSource[]> = {
  daily: HF_DAILY_SOURCES,
  ember: HF_EMBER_SOURCES,
  wiki: HF_WIKI_SOURCES,
  ghs: HF_GHS_SOURCES,
  asis: HF_ASIS_SOURCES,
  meta: HF_META_SOURCES,
  banxico: HF_BANXICO_SOURCES,
  wfp: HF_WFP_SOURCES,
  cammesa: HF_CAMMESA_SOURCES,
  chilecompra: HF_CHILECOMPRA_SOURCES,
  openaq: HF_OPENAQ_SOURCES,
  ons: HF_ONS_SOURCES,
  procurement: HF_PROCUREMENT_SOURCES,
  paho: HF_PAHO_SOURCES,
  remittances: HF_REMITTANCES_SOURCES,
  s5p: HF_S5P_SOURCES,
  all: HF_SOURCES,
};

const FORTNIGHT = new Set<HfSource>(["EMBER_MONTHLY", "EMBER_MONTHLY_MIX", "WIKIMEDIA_TOP", "META_MOVEMENT"]);
const WEEKLY = new Set<HfSource>(["PAHO_DENGUE"]);
const MONTHLY = new Set<HfSource>([
  "GHS_COUNTRY_STATS",
  "FAO_ASIS",
  "WFP_PRICES",
  "CAMMESA_DEMAND",
  "CHILECOMPRA_OC",
  "CA_REMITTANCES",
]);

function parseSources(): HfSource[] {
  const feedArg = process.argv.find((a) => a.startsWith("--feed="))?.split("=")[1];
  const srcArg = process.argv.find((a) => a.startsWith("--sources="))?.split("=")[1];
  if (srcArg) {
    const wanted = srcArg.split(",").map((s) => s.trim()).filter(Boolean);
    const unknown = wanted.filter((s) => !(HF_SOURCES as readonly string[]).includes(s));
    if (unknown.length) {
      console.error(`[ingest-hf] unknown source(s): ${unknown.join(",")} — known: ${HF_SOURCES.join(",")}`);
      process.exit(2);
    }
    return wanted as HfSource[];
  }
  const feed = feedArg ?? "all";
  const list = FEEDS[feed];
  if (!list) {
    console.error(
      `[ingest-hf] unknown --feed=${feed} — use daily|ember|wiki|ghs|asis|meta|banxico|wfp|cammesa|chilecompra|openaq|ons|procurement|paho|remittances|s5p|all`,
    );
    process.exit(2);
  }
  return [...list];
}

async function loadEnv() {
  try {
    const txt = await fs.readFile(path.join(ROOT, ".env.local"), "utf8");
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch {
    /* keys may come from the shell / Actions env */
  }
}

async function main() {
  await loadEnv();
  const sources = parseSources();
  const now = new Date().toISOString();
  const guardOn = process.env.INGEST_GUARD === "1";
  console.log(`[ingest-hf] start ${now} sources=${sources.join(",")} guard=${guardOn ? "on" : "off"}`);

  const purged = await purgeUnpublishedHfStores();
  if (purged.length) {
    console.log(`[ingest-hf] unpublished/empty HF shells removed: ${purged.join(", ")}`);
  }

  const before = guardOn ? await snapshotHfCounts() : {};

  const coverage: Record<string, string[]> = {};
  const counts: Record<string, number> = {};
  const skipped: Record<string, string> = {};

  for (const adapter of adaptersFor(sources)) {
    let result;
    try {
      result = await adapter.run();
    } catch (e) {
      console.warn(`  [${adapter.source}] threw — treated as []: ${(e as Error).message}`);
      result = { source: adapter.source, observations: [], coverage_iso3: [] };
    }
    if (result.skipped) {
      skipped[adapter.source] = result.skip_reason ?? "skipped";
      continue;
    }
    if (result.observations.length === 0) {
      console.log(`  [${adapter.source}] no new rows — store unchanged (dead/empty, not a wipe)`);
      coverage[adapter.source] = [];
      continue;
    }
    if (!isPublishedHfSource(adapter.source)) {
      console.log(`  [${adapter.source}] ${result.observations.length} rows fetched — unpublished, not written`);
      coverage[adapter.source] = result.coverage_iso3;
      counts[adapter.source] = result.observations.length;
      continue;
    }
    const file = await writeStore(adapter.source, result.observations, {
      version: result.observations[0]?.version,
      geo_method: result.observations[0]?.geo_method,
    });
    coverage[adapter.source] = result.coverage_iso3;
    counts[adapter.source] = file.observations.length;
    console.log(`  [${adapter.source}] stored ${file.observations.length} rows (${result.coverage_iso3.length} ISO3 this run)`);
  }

  if (guardOn) {
    const after = await snapshotHfCounts();
    const rows = compareSnapshots(before, after, GUARD_LOSS_THRESHOLD_PCT);
    const breached = rows.filter((r) => r.breached);
    if (breached.length) {
      console.error(`[ingest-hf] INGEST_GUARD breach (>${GUARD_LOSS_THRESHOLD_PCT}% loss)\n${formatDeltaTable(rows)}`);
      process.exit(1);
    }
    if (rows.length) console.log(`[ingest-hf] guard ok\n${formatDeltaTable(rows)}`);
  }

  const meta = await loadRefreshMeta();
  stampLane(meta, "hf", "ingest-hf", now);
  const sourceRows: Record<string, unknown> = {};
  for (const src of sources) {
    sourceRows[`hf:${src.toLowerCase()}`] = {
      kind: "hf",
      last_refreshed: now,
      next_refresh_due: hoursFromNow(
        MONTHLY.has(src) ? 24 * 30 : FORTNIGHT.has(src) ? 24 * 14 : WEEKLY.has(src) ? 24 * 7 : 24,
      ),
      observations: counts[src] ?? 0,
      coverage_iso3: coverage[src] ?? [],
      ...(skipped[src] ? { skipped: skipped[src] } : {}),
    };
  }
  mergeSources(meta, sourceRows);
  await saveRefreshMeta(meta);
  console.log(`[ingest-hf] done ${new Date().toISOString()}`);
}

main().catch((e) => {
  console.error(`[ingest-hf] fatal: ${(e as Error).message}`);
  process.exit(1);
});
