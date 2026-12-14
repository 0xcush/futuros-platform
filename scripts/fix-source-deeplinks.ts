/**
 * fix-source-deeplinks.ts — rewrite generic source URLs to specific,
 * per-indicator/per-country deep-links across the baked data.
 *
 * The multi-source ingestion layer historically pointed several providers at
 * their generic database landing (e.g. every UN SDG cell → /dataportal/database,
 * every UNESCO cell → databrowser root). This script rewrites those to the
 * specific record for each (indicator, country), using the SAME logic the
 * runtime uses: `deepLinkFor` from src/lib/source-registry.ts (the single
 * source of truth). Re-running is safe and idempotent.
 *
 * It rewrites the URL in all three places a citation's link is stored:
 *   1. public/data/citations.json                    — flat citation list
 *   2. parameter-cache/*.json payload.indicators[]    — .source_url
 *   3. parameter-cache/*.json payload.citations[]     — .url
 *
 * Only citation ids whose prefix belongs to a fixed-up provider are touched;
 * World Bank and already-specific sources are left untouched.
 *
 * Run: bun run scripts/fix-source-deeplinks.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deepLinkFor, sourceFor } from "../src/lib/source-registry";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");
const CITATIONS = path.join(ROOT, "public", "data", "citations.json");

// Providers whose URLs this script repairs. A citation id is in scope iff it
// starts with one of these prefixes followed by "-".
const FIXED_PREFIXES = [
  "unsdg", "uis", "unhcr", "who", "ticpi", "owid", "github",
  // Multi-source gap sources with per-country deep-links (url_template added in
  // src/lib/source-registry.ts): WID per-country CSV, WJP/BTI/Ember country pages.
  "wid", "wjp", "bti", "ember",
  // IMF WEO: deep-link to the IMF DataMapper primary view (was a DBnomics
  // re-publisher URL); url_template added in src/lib/source-registry.ts.
  "imf",
  // Deep-link audit 2026-07-23: HFI → 2025-edition PDF (2023 data, matching the
  // rendered vintage); GDACS → date-ranged event-list query (the bare SEARCH
  // answered HTTP 204 for countries with no current events); USGS_EQ → the
  // exact per-year FDSN query the ingest runs (the search UI landing carried no
  // parameters); GEM → per-country gem.wiki Energy profile pages.
  "hfi", "gdacs", "usgseq", "gem",
];
const inScope = (id: string) =>
  FIXED_PREFIXES.some((p) => id.startsWith(p + "-"));

// The specific deep-link for a citation, or null when the registry can only
// offer the source's generic landing (e.g. an unmapped prefix) — in which case
// we leave the existing URL untouched rather than regress it to a bare domain.
function specificUrlFor(id: string): string | null {
  const url = deepLinkFor(id);
  if (!url || url === sourceFor(id).url_root) return null;
  return url;
}

interface CitationRec { id: string; url?: string; [k: string]: unknown }

let citationsRewritten = 0;
let cellFilesTouched = 0;
let indicatorUrls = 0;
let cellCitationUrls = 0;
const sample: Array<{ id: string; url: string }> = [];

// ── 1. citations.json ────────────────────────────────────────────────────────
const citations: CitationRec[] = JSON.parse(await fs.readFile(CITATIONS, "utf8"));
for (const row of citations) {
  if (!row.id || !inScope(row.id)) continue;
  const url = specificUrlFor(row.id);
  if (url && url !== row.url) {
    row.url = url;
    citationsRewritten++;
    if (sample.length < 8) sample.push({ id: row.id, url });
  } else if (url) {
    row.url = url; // keep in sync even when unchanged
  }
}
await fs.writeFile(CITATIONS, JSON.stringify(citations, null, 2) + "\n");

// ── 2 + 3. parameter-cache cells ─────────────────────────────────────────────
const files = (await fs.readdir(PCACHE)).filter((f) => f.endsWith(".json")).sort();
for (const f of files) {
  const fp = path.join(PCACHE, f);
  let cell: any;
  try {
    cell = JSON.parse(await fs.readFile(fp, "utf8"));
  } catch {
    continue;
  }
  const payload = cell?.payload;
  if (!payload) continue;
  let mutated = false;

  for (const ind of payload.indicators ?? []) {
    const cid: string | undefined = ind?.citation_id;
    if (!cid || !inScope(cid)) continue;
    const url = specificUrlFor(cid);
    if (url && ind.source_url !== url) {
      ind.source_url = url;
      indicatorUrls++;
      mutated = true;
    }
  }
  for (const cit of payload.citations ?? []) {
    if (!cit?.id || !inScope(cit.id)) continue;
    const url = specificUrlFor(cit.id);
    if (url && cit.url !== url) {
      cit.url = url;
      cellCitationUrls++;
      mutated = true;
    }
  }

  if (mutated) {
    await fs.writeFile(fp, JSON.stringify(cell, null, 2) + "\n");
    cellFilesTouched++;
  }
}

console.log("fix-source-deeplinks — done");
console.log(`  citations.json rows rewritten   : ${citationsRewritten}`);
console.log(`  parameter-cache files touched   : ${cellFilesTouched}`);
console.log(`  indicator .source_url rewritten : ${indicatorUrls}`);
console.log(`  cell .citations[].url rewritten : ${cellCitationUrls}`);
console.log("  sample:");
for (const s of sample) console.log(`    ${s.id}\n      → ${s.url}`);
