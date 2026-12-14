/**
 * ingest-observatory-docs.ts — surgical document ingestion for the observatory
 * layer (PEN DSpace repository → chapter-level cited cards).
 *
 * The full document pipeline (scripts/ingest-documents.ts) now includes the PEN
 * provider for every future run. This companion lets us add the PEN report
 * chapters to Costa Rica's parameter pages WITHOUT re-fetching the news/GDELT
 * providers — it runs only OBSERVATORY_PROVIDERS for CRI and MERGES into the
 * existing documents/<param>__CRI.json (dedup + tier-rank via mergeDocuments),
 * so the diff is PEN-only. Idempotent.
 *
 * Run: bun run scripts/ingest-observatory-docs.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OBSERVATORY_PROVIDERS } from "./sources/observatory";
import { mergeDocuments, type DocumentItem } from "./sources/lib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data");
const ISO = "CRI";

interface Param { slug: string; name_es: string }
interface Geo { iso_code: string; name_es: string; name_en?: string; level: string }

function toNewsItem(d: DocumentItem) {
  return { id: d.url, title: d.title, source: d.source, date: d.date, snippet: d.snippet, url: d.url, parameter: d.parameter, geography_id: d.geography_id, lang: d.lang };
}

async function readJson<T>(p: string, fallback: T): Promise<T> {
  try { return JSON.parse(await fs.readFile(p, "utf8")) as T; } catch { return fallback; }
}

async function main() {
  const params = await readJson<Param[]>(path.join(OUT, "parameters.json"), []);
  const geos = await readJson<Geo[]>(path.join(OUT, "geographies.json"), []);
  const geo = geos.find((g) => g.iso_code === ISO);
  if (!geo) throw new Error(`geography ${ISO} not found`);
  await fs.mkdir(path.join(OUT, "documents"), { recursive: true });
  await fs.mkdir(path.join(OUT, "news"), { recursive: true });

  let added = 0, cells = 0;
  for (const param of params) {
    const q = { parameter: param.slug, geography_id: ISO, country_es: geo.name_es, country_en: geo.name_en ?? geo.name_es, daysBack: 3650 };
    const penItems: DocumentItem[] = [];
    for (const p of OBSERVATORY_PROVIDERS) {
      if (!p.enabled()) continue;
      try { penItems.push(...await p.fetch(q)); } catch (e) { console.warn(`  [${p.key}] ${param.slug} threw: ${(e as Error).message}`); }
    }
    if (!penItems.length) continue;

    const fp = path.join(OUT, "documents", `${param.slug}__${ISO}.json`);
    const existing = await readJson<DocumentItem[]>(fp, []);
    // Merge PEN items into the existing cards (dedup by url/title, tier-ranked).
    const merged = mergeDocuments([existing, penItems]).slice(0, 14);
    await fs.writeFile(fp, JSON.stringify(merged, null, 2) + "\n");
    await fs.writeFile(path.join(OUT, "news", `${param.slug}__${ISO}.json`), JSON.stringify(merged.map(toNewsItem), null, 2) + "\n");
    const n = penItems.length;
    added += n; cells++;
    console.log(`[obs-docs] ${param.slug}__${ISO}: +${n} PEN chapter(s) (merged → ${merged.length})`);
  }
  console.log(`[obs-docs] done — ${added} PEN document cards across ${cells} Costa Rica parameter cells.`);
}

main().catch((e) => { console.error("[obs-docs] fatal:", e); process.exit(1); });
