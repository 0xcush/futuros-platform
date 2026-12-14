/**
 * build-agi-datasets.ts — fold the cited frontier datasets (gathered under
 * state/agi-data/) into the /economia-agi endowment payload, replacing the
 * remaining hand-assigned ordinal bands with real, source-traced scores:
 *   • minerales   ← USGS Mineral Commodity Summaries (reserve/production shares)
 *   • tierra_agua ← FAO / World Bank (agri land, freshwater, ag value-added)
 *   • demografia  ← UN WPP / World Bank (median age, working-age share, TFR)
 *   • reshoring   ← OEC export baskets × AI-automation-erosion coefficients
 *
 * Each dataset entry carries its own {source, year, url} facts (these come from
 * external sources, not the in-repo citations.json), so per-country we store a
 * representative source URL + label + a short detail string for the tooltip.
 *
 * Run AFTER build-agi-endowment.ts:  bun scripts/build-agi-datasets.ts
 * Idempotent; only touches endowment[minerales|tierra_agua|demografia],
 * country.reshoring, per-country `sources`, and dimension `provenance`.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const END_PATH = "public/data/agi-economy/endowment.json";
const DIR = "state/agi-data";

interface Fact { source?: string; url?: string }
interface DimEntry {
  score?: number;
  facts?: Fact[];
  notable_es?: string; notable_en?: string;
  summary_es?: string; summary_en?: string;
}
interface DimFile { countries: Record<string, DimEntry>; sources?: string[] }
interface BasketItem { sector?: string; sector_es?: string; share_pct?: number; erosion_coef?: number; source?: string; url?: string }
interface ReshoreEntry { score?: number; basket?: BasketItem[]; concentration_note_es?: string; concentration_note_en?: string }
interface ReshoreFile { countries: Record<string, ReshoreEntry> }

function load<T>(name: string): T | null {
  const p = `${DIR}/${name}.json`;
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as T) : null;
}

const end = JSON.parse(readFileSync(END_PATH, "utf8")) as {
  dimensions: Array<Record<string, unknown> & { key: string }>;
  reshoring: Record<string, unknown>;
  countries: Array<{
    iso3: string;
    endowment: Record<string, number>;
    reshoring: number;
    sources?: Record<string, { url: string | null; label: string | null; detail_es: string; detail_en: string }>;
    reshoring_basket?: Array<{ sector?: string; sector_es?: string; share_pct?: number; erosion_coef?: number }>;
  }>;
  datasets_at?: string;
};

const firstUrl = (facts?: Fact[]) => facts?.find((f) => f.url)?.url ?? null;
const firstLabel = (facts?: Fact[]) => facts?.find((f) => f.source)?.source ?? null;
const detail = (e: DimEntry, l: "es" | "en") => e[`notable_${l}`] ?? e[`summary_${l}`] ?? "";

const DIM_FILES: Record<string, string> = { minerales: "minerales", tierra_agua: "tierra_agua", demografia: "demografia" };

let dimCount = 0;
for (const [dim, file] of Object.entries(DIM_FILES)) {
  const ds = load<DimFile>(file);
  if (!ds) { console.warn("missing dataset:", file); continue; }
  for (const c of end.countries) {
    const e = ds.countries[c.iso3];
    if (!e || typeof e.score !== "number") continue;
    c.endowment[dim] = e.score;
    c.sources = c.sources ?? {};
    c.sources[dim] = { url: firstUrl(e.facts), label: firstLabel(e.facts), detail_es: detail(e, "es"), detail_en: detail(e, "en") };
  }
  const d = end.dimensions.find((x) => x.key === dim);
  if (d) d.provenance = { method: "derived-external" };
  dimCount++;
}

const rs = load<ReshoreFile>("reshoring");
if (rs) {
  for (const c of end.countries) {
    const e = rs.countries[c.iso3];
    if (!e || typeof e.score !== "number") continue;
    c.reshoring = e.score;
    c.sources = c.sources ?? {};
    c.sources.reshoring = {
      url: e.basket?.find((b) => b.url)?.url ?? null,
      label: e.basket?.find((b) => b.source)?.source ?? "OEC",
      detail_es: e.concentration_note_es ?? "",
      detail_en: e.concentration_note_en ?? "",
    };
    // Bake the top export products so the page can make the reshoring score
    // transparent (each product's share × its AGI-erosion coefficient).
    c.reshoring_basket = (e.basket ?? [])
      .slice(0, 5)
      .map((b) => ({ sector: b.sector, sector_es: b.sector_es, share_pct: b.share_pct, erosion_coef: b.erosion_coef }));
  }
  (end.reshoring as Record<string, unknown>).provenance = { method: "derived-external" };
  console.log("integrated reshoring");
} else {
  console.warn("reshoring dataset not present yet — skipped");
}

end.datasets_at = "2026-06-14";
writeFileSync(END_PATH, JSON.stringify(end, null, 2) + "\n");
console.log(`integrated ${dimCount}/3 endowment datasets`);
