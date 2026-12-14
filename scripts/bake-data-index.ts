/**
 * bake-data-index.ts — public/data/_index.json, derived from the shipped tree.
 *
 * WHY THIS EXISTS (2026-07-23)
 * ---------------------------------------------------------------------------
 * The top-level manifest was written by a hand-maintained block inside
 * bake-all.ts whose headline numbers were LITERALS: `parameters: 10`,
 * `countries: 25`, `indicators_pulled: 43`, `parameter_cache_adm1.countries:
 * 10`. bake-all.ts is the LLM narrative orchestrator, so it had not run since
 * 2026-05-22 — and the manifest, which is served publicly at
 * futuros.xyz/data/_index.json and is crawlable as an authoritative
 * description of the corpus, still claimed 43 live indicators (48 today) and
 * an ADM1 layer of 10 countries (25 today, 4,658 cells).
 *
 * Every number below is now COUNTED from public/data at bake time. There are no
 * literals left to drift: if the corpus grows, the manifest grows with it, and
 * if a layer disappears its count goes to zero instead of lying.
 *
 * Usage: bun run scripts/bake-data-index.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data");

async function jsonFiles(dir: string): Promise<string[]> {
  return (await fs.readdir(dir).catch(() => [] as string[]))
    .filter((f) => f.endsWith(".json") && f !== "_index.json");
}
async function readJson<T = any>(p: string): Promise<T | null> {
  try { return JSON.parse(await fs.readFile(p, "utf8")) as T; } catch { return null; }
}
async function countJson(rel: string): Promise<number> {
  return (await jsonFiles(path.join(OUT, rel))).length;
}

export async function bakeDataIndex(): Promise<any> {
  const cacheDir = path.join(OUT, "parameter-cache");
  const cacheFiles = await jsonFiles(cacheDir);

  const keys: { param: string; geo: string; quarantine: boolean; confidence: string }[] = [];
  const indicatorIds = new Set<string>();
  const params = new Set<string>();
  const geos = new Set<string>();
  let withEs = 0, withEn = 0, withPt = 0;

  for (const f of cacheFiles) {
    const env = await readJson(path.join(cacheDir, f));
    if (!env) continue;
    const geo = env.geography_id ?? env.geography_iso;
    keys.push({
      param: env.parameter_slug,
      geo,
      quarantine: !!env.quarantine,
      confidence: env.confidence ?? "medium",
    });
    if (env.parameter_slug) params.add(env.parameter_slug);
    if (geo) geos.add(geo);
    for (const ind of env.payload?.indicators ?? []) if (ind?.id) indicatorIds.add(String(ind.id));
    if (env.payload?.overview_md_es) withEs++;
    if (env.payload?.overview_md_en) withEn++;
    if (env.payload?.overview_md_pt) withPt++;
  }

  // ADM1: countries counted from `<param>__<ISO>__<slug>.json`, never assumed.
  const adm1Files = await jsonFiles(path.join(OUT, "parameter-cache-adm1"));
  const adm1Countries = new Set(adm1Files.map((f) => f.split("__")[1]).filter(Boolean));

  const frontierFiles = await jsonFiles(path.join(OUT, "frontier-indicators"));
  let frontierPerCountry: number | null = null;
  {
    const counts = new Set<number>();
    for (const f of frontierFiles) {
      const j = await readJson(path.join(OUT, "frontier-indicators", f));
      counts.add((j?.indicators ?? []).length);
    }
    // Only claim a per-country figure when every country really has it.
    frontierPerCountry = counts.size === 1 ? [...counts][0] : null;
  }

  // The live multi-source refresh keeps its own ledger; read the count from it
  // rather than restating a number that goes stale the next time it runs.
  const refreshMeta = await readJson(path.join(OUT, "refresh-meta.json"));
  const liveIndicators = Number(refreshMeta?.total_indicators) || null;

  const [
    briefFiles, citationShards, adm1Universal, adm1Series,
    subConvergence, regConvergence, genderGap, stateHistory, countryHistory,
    personaFiles, pilotFiles, caseFiles, transparencyFiles, electionFiles,
  ] = await Promise.all([
    countJson("pulse/brief"), countJson("citations"), countJson("parameter-cache-adm1-universal"),
    countJson("parameter-cache-adm1-series"), countJson("subnational-convergence"),
    countJson("regional-convergence"), countJson("gender-gap"), countJson("state-history"),
    countJson("country-history"), countJson("personas"), countJson("pilots"), countJson("cases"),
    countJson("transparency"), countJson("elections"),
  ]);

  const citations = await readJson<any[]>(path.join(OUT, "citations.json"));

  const idx = {
    generated_at: new Date().toISOString(),
    generator: "scripts/bake-data-index.ts",
    note:
      "Every count in this manifest is derived from the files under public/data at bake time. " +
      "No figure is hardcoded; re-run the generator after any data change.",
    parameters: params.size,
    countries: [...geos].filter((g) => g !== "LATAM").length,
    cache_rows: cacheFiles.length,
    /** Indicators kept fresh by the live multi-source refresh (refresh-meta.json). */
    indicators_pulled: liveIndicators,
    /** Distinct indicator ids present across every parameter-cache cell. */
    indicators_distinct: indicatorIds.size,
    refresh_meta_generated_at: refreshMeta?.generated_at ?? null,
    layers: {
      parameter_cache: {
        rows: cacheFiles.length,
        narratives_es: withEs, narratives_en: withEn, narratives_pt: withPt,
      },
      parameter_cache_adm1: { rows: adm1Files.length, countries: adm1Countries.size },
      parameter_cache_adm1_universal: { rows: adm1Universal },
      parameter_cache_adm1_series: { rows: adm1Series },
      frontier_indicators: { rows: frontierFiles.length, indicators_per_country: frontierPerCountry },
      subnational_convergence: { rows: subConvergence },
      regional_convergence: { rows: regConvergence },
      gender_gap: { rows: genderGap },
      state_history: { rows: stateHistory },
      country_history: { rows: countryHistory },
      personas: { rows: personaFiles },
      pilots: { rows: pilotFiles },
      cases: { rows: caseFiles },
      transparency: { rows: transparencyFiles },
      elections: { rows: electionFiles },
      citations: { registry_records: citations?.length ?? 0, country_shards: citationShards },
      pulse: {
        briefs: briefFiles,
        contradictions_path: "public/data/pulse/contradictions.json",
        forecasts_path: "public/data/pulse/forecasts.json",
      },
    },
    keys,
  };

  await fs.writeFile(path.join(OUT, "_index.json"), JSON.stringify(idx, null, 2) + "\n");
  return idx;
}

if (import.meta.main) {
  bakeDataIndex()
    .then((idx) => {
      console.log(
        `[data-index] ${idx.cache_rows} cache rows · ${idx.parameters} parameters · ${idx.countries} countries · ` +
        `${idx.indicators_pulled} live indicators · ${idx.indicators_distinct} distinct · ` +
        `ADM1 ${idx.layers.parameter_cache_adm1.rows} cells / ${idx.layers.parameter_cache_adm1.countries} countries`,
      );
    })
    .catch((e) => { console.error("[data-index] fatal:", e); process.exit(1); });
}
