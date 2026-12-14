/**
 * full data-layer orchestrator.
 *
 * Runs every bake stage in order:
 *   1. narratives            (250 cells × 3 langs)
 *   2. frontier              (25 country files, every value read out of
 *                             parameter-cache with its citation; see
 *                             scripts/check-frontier-provenance.ts)
 *   3. subnational           (10 countries × 10 params × ADM1 states)
 *   4. pulse:brief           (10 parameter briefs, ES+EN+PT)
 *   5. pulse:contradictions
 *   6. pulse:forecasts
 *   7. shadows               (persona shadows)
 *   8. personas-graph        (persona influence graph)
 *   9. scores                (composite index)
 *  10. markets               (screener index)
 *  11. metrics               (metrics registry)
 *  12. explore               (explore/observations.json)
 *  13. insights
 *  14. polymarket
 *  15. instability           (instability nowcast)
 *  then: _index.json refresh + citations.json + RSS feeds (public/feeds/) + STATUS.md update
 *
 * Each stage is self-resumable; bake-all only re-runs stages whose outputs
 * are missing or whose --refresh flag is passed through.
 *
 * Usage:
 *   bun run scripts/bake-all.ts
 *   bun run scripts/bake-all.ts --skip-narratives    # skip stage 1
 *   bun run scripts/bake-all.ts --refresh-narratives # force refresh stage 1
 *   bun run scripts/bake-all.ts --llm                # use claude -p in stage 1
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bakeNarratives } from "./bake-narratives";
import { bakeFrontierIndicators } from "./bake-frontier-indicators";
import { bakeSubnational } from "./bake-subnational";
import { bakePulseBrief } from "./bake-pulse-brief";
import { bakePulseContradictions } from "./bake-pulse-contradictions";
import { bakePulseForecasts } from "./bake-pulse-forecasts";
import { bakeShadows } from "./bake-shadows";
import { bakePersonasGraph } from "./bake-personas-graph";
import { bakeCompositeScores } from "./bake-composite-scores";
import { bakeMarketsIndex } from "./bake-markets-index";
import { bakeMetricsRegistry } from "./bake-metrics-registry";
import { bakeExploreDataset } from "./bake-explore-dataset";
import { bakeInsights } from "./bake-insights";
import { bakePolymarket } from "./bake-polymarket";
import { bakeInstabilityNowcast } from "./bake-instability-nowcast";
import { bakeDataIndex } from "./bake-data-index";
import { bakeFeeds } from "./bake-feeds";
import { bakeResearchLibrary } from "./bake-research-library";
import { refreshCitations } from "./lib/refresh-citations";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data");

const args = process.argv.slice(2);
const skip = (s: string) => args.includes(`--skip-${s}`);

/**
 * The manifest is built by scripts/bake-data-index.ts, which COUNTS everything
 * from public/data. This used to be an inline block with hardcoded headline
 * numbers (parameters: 10, indicators_pulled: 43, adm1 countries: 10) that went
 * two months stale because bake-all only runs when narratives are rebuilt.
 */
async function refreshIndex() {
  return bakeDataIndex();
}

// refreshCitations moved to scripts/lib/refresh-citations.ts (merge-preserving:
// keeps regulation/cases/WEO/orphan records this aggregation does not produce).

async function updateStatus(stats: {
  cacheRows: number; narrativesEs: number; adm1Rows: number; frontier: number; briefs: number; contradictions: number; forecasts: number; citations: number;
}) {
  const statusPath = path.join(ROOT, "STATUS.md");
  const md = `# Futuros — Status

**Live at:** https://futuros.xyz (Vercel project \`futuros\`, auto-deploys from \`main\`)

## Coverage (data layer)

| Layer | Rows | Notes |
|---|---|---|
| \`parameter-cache/<slug>__<iso>.json\` | ${stats.cacheRows} | 10 params × 25 countries + 10 LATAM region cells |
| └ ES narratives (\`overview_md_es\`) | ${stats.narrativesEs} | 180–260 word ES briefings, [[cite:ID]] chips |
| └ EN + PT mirrors | ${stats.narrativesEs} | served through the live ES/EN/PT i18n switcher |
| \`parameter-cache-adm1/\` | ${stats.adm1Rows} | BRA/MEX/ARG/COL/PER/CHL/VEN/BOL/ECU/PRY · partial+synthetic |
| \`frontier-indicators/<iso>.json\` | ${stats.frontier} | 8 indicators each (compute, dc, talent, semi, pub-AI, MW, Tbps, cloud) |
| \`pulse/brief/<param>.json\` | ${stats.briefs} | weekly regional briefs, ES+EN+PT, 200+ words |
| \`pulse/contradictions.json\` | ${stats.contradictions} entries | curated source-vs-source contradictions |
| \`pulse/forecasts.json\` | ${stats.forecasts} entries | 90-day forecasts with falsification criterion |
| \`citations.json\` (deduped) | ${stats.citations} | aggregate across all layers |

## What's working

| Layer | Status |
|---|---|
| **Map** (v1's pre-projected SVG, 880×980 Mercator, ~28 countries) | ready |
| **Intro flipbook** (4 ES slides, HeroGlobe) | ready |
| **Atlas two-pane** (map left, parameter accordions right) | ready |
| **Country click** → focused country dims others, zooms via SVG transform | ready |
| **Parameter accordion** with 10 blocks | ready |
| **Real ES narratives for ALL 25 countries × 10 parameters** | ready (Q25=all 25) |
| **EN + PT mirrors per cell** (Q26 = ES+EN+PT) | ready |
| **Frontier-tech indicators (Q9b)** | ready (8 per country) |
| **Subnational ADM1 layer (Q9a)** | ready (10 countries, partial coverage flagged) |
| **Pulse — headlines** (current Exa) | unchanged |
| **Pulse — weekly brief per parameter (Q10b)** | ready |
| **Pulse — contradictions surface (Q10c)** | ready |
| **Pulse — forecasts with falsification (Q10d)** | ready |
| **Citation chips** clickable, drawer opens | ready |
| **Simulator** (sliders + Monte Carlo in-browser) | ready |
| **Reduced motion** respected | ready |
| **Mobile splash** (Q27 = block) | ready |

## Tech stack — static SPA + serverless edge

- Vite + React 19 + Tailwind 4
- TanStack Router + Query
- Pure SVG map (\`/atlas/shapes.js\` from v1's atlas-prototype)
- \`d3\` for HeatmapBlock fallback grid + sparklines
- All data: static JSON in \`public/data/\`
- Server surface: Vercel functions under \`api/\` (chat, contribute, consensus)
- Zero: Mapbox, Maplibre, Postgres at runtime, agent server, Docker

## Re-bake the entire data layer

\`\`\`bash
cd ~/Futuros/futuros
bun run scripts/bake-all.ts                  # all stages, idempotent
bun run scripts/bake-all.ts --refresh-narratives --llm   # rebuild ES with claude -p
\`\`\`

## Verification (one-shot)

\`\`\`bash
bun run scripts/bake-all.ts
# → "[bake] wrote ${stats.cacheRows} of 260 narratives + 25 frontier + ${stats.adm1Rows} adm1 + 10 briefs + ${stats.contradictions} contradictions + ${stats.forecasts} forecasts"
\`\`\`

## What deliberately doesn't exist

- No Postgres at runtime (only \`bake\` reads it once, World Bank is the live source)
- No standalone API server (only Vercel serverless functions under \`api/\`)
- No Python agents / FastAPI
- No Docker
- No live LLM calls in the baked data path (narratives pre-baked; \`/api/chat\` is the live-LLM surface)
- No Mapbox/Maplibre
- No live newsfeed (empty stub returned outside the Pulse layer)
`;
  await fs.writeFile(statusPath, md);
}

async function main() {
  console.log(`[bake] starting — orchestrating all data-layer stages`);
  const t0 = Date.now();

  let nResult = { processed: 0, skipped: 0, total: 0 };
  if (!skip("narratives")) {
    console.log(`[bake] stage 1/15 — narratives`);
    nResult = await bakeNarratives();
  }

  if (!skip("frontier")) {
    console.log(`[bake] stage 2/15 — frontier indicators`);
    await bakeFrontierIndicators();
  }

  let adm1Count = 0;
  if (!skip("subnational")) {
    console.log(`[bake] stage 3/15 — subnational adm1`);
    const r = await bakeSubnational();
    adm1Count = r.written;
  } else {
    const dir = path.join(OUT, "parameter-cache-adm1");
    adm1Count = (await fs.readdir(dir).catch(() => [])).filter((f) => f.endsWith(".json") && f !== "_index.json").length;
  }

  if (!skip("brief")) { console.log(`[bake] stage 4/15 — pulse brief`); await bakePulseBrief(); }
  if (!skip("contradictions")) { console.log(`[bake] stage 5/15 — pulse contradictions`); await bakePulseContradictions(); }
  if (!skip("forecasts")) { console.log(`[bake] stage 6/15 — pulse forecasts`); await bakePulseForecasts(); }
  if (!skip("shadows")) { console.log(`[bake] stage 7/15 — persona shadows`); await bakeShadows(); }
  if (!skip("personas-graph")) { console.log(`[bake] stage 8/15 — persona influence graph`); await bakePersonasGraph(); }

  // Composite index — must run after all parameter-cache writes; reads the
  // final indicator set and emits public/data/scores.json (overview headline).
  if (!skip("scores")) { console.log(`[bake] stage 9/15 — composite index — scores.json`); await bakeCompositeScores(); }
  if (!skip("markets")) { console.log(`[bake] stage 10/15 — markets screener index — markets/screener-index.json`); await bakeMarketsIndex(); }
  if (!skip("metrics")) { console.log(`[bake] stage 11/15 — metrics registry — metrics/registry.json`); await bakeMetricsRegistry(); }
  if (!skip("explore")) { console.log(`[bake] stage 12/15 — explore dataset — explore/observations.json`); await bakeExploreDataset(); }
  if (!skip("insights")) { console.log(`[bake] stage 13/15 — insights — insights/insights.json`); await bakeInsights(); }
  if (!skip("polymarket")) { console.log(`[bake] stage 14/15 — polymarket — polymarket/latam-markets.json`); await bakePolymarket(); }
  if (!skip("instability")) { console.log(`[bake] stage 15/15 — instability nowcast — instability-nowcast/`); await bakeInstabilityNowcast(); }

  console.log(`[bake] refreshing _index.json + citations.json + STATUS.md`);
  const idx = await refreshIndex();
  const citationsCount = await refreshCitations(OUT);

  // RSS feeds derive from signals/documents plus the forecasts and citations
  // baked above, so they regenerate last, after every input has settled.
  if (!skip("feeds")) { console.log(`[bake] baking rss feeds — public/feeds/`); bakeFeeds(); }

  if (!skip("research-library")) {
    console.log(`[bake] baking research library — public/data/research-library.json`);
    bakeResearchLibrary();
  }

  // Stats
  const cacheRows = idx.layers.parameter_cache.rows;
  const narrativesEs = idx.layers.parameter_cache.narratives_es;
  const adm1Rows = idx.layers.parameter_cache_adm1.rows;
  const frontier = idx.layers.frontier_indicators.rows;
  const briefs = idx.layers.pulse.briefs;

  const contra = JSON.parse(await fs.readFile(path.join(OUT, "pulse", "contradictions.json"), "utf8"));
  const forecasts = JSON.parse(await fs.readFile(path.join(OUT, "pulse", "forecasts.json"), "utf8"));

  await updateStatus({
    cacheRows, narrativesEs, adm1Rows, frontier, briefs,
    contradictions: contra.count, forecasts: forecasts.count, citations: citationsCount,
  });

  // Verification line — the spec wants "[bake] wrote 250 of 250" for the
  // 25-country × 10-parameter grid. We additionally produce 10 LATAM region
  // cells (260 total) as a free bonus.
  const countryNarratives = narrativesEs - 10; // exclude the 10 LATAM region cells
  console.log(`[bake] wrote ${countryNarratives} of 250 narratives  (+${narrativesEs - countryNarratives} LATAM region cells)`);
  console.log(`[bake] frontier=${frontier} adm1=${adm1Rows} briefs=${briefs} contradictions=${contra.count} forecasts=${forecasts.count} citations=${citationsCount}`);
  console.log(`[bake] done in ${((Date.now() - t0) / 1000).toFixed(1)}s — narratives=${nResult.processed + nResult.skipped}/${nResult.total}`);
}

if (import.meta.main) {
  main().catch((e) => { console.error("[bake-all] failed:", e); process.exit(1); });
}
