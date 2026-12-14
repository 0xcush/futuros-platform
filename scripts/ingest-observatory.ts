/**
 * ingest-observatory.ts — scoped ingestion for the observatory layer.
 *
 * Runs ONLY scripts/sources/observatory.ts (PEN + IBGE-SIS) and writes ONLY the
 * parameter-cache cells for the countries those adapters cover (CRI, BRA). It is
 * a surgical companion to ingest-multisource.ts (which runs every adapter over
 * all 260 cells): same append/citation contract, but it never touches a cell or
 * citation outside the observatory layer, so the data diff stays tight and the
 * concurrent multi-source work is left untouched.
 *
 *   - additive   — existing World-Bank/multi-source indicators in the cell are
 *                  kept; only observatory indicators (by their stable ids) are
 *                  replaced on re-run.
 *   - idempotent — re-running replaces only `pen_*` / `ibge_sis_*` rows + their
 *                  citations; never duplicates.
 *   - honest     — every value carries a deep-link resolved exactly as the trace
 *                  panel resolves it (registry url_template for PEN).
 *
 * Run: bun run scripts/ingest-observatory.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OBSERVATORY_ADAPTERS } from "./sources/observatory";
import { type IndicatorData, type SeriesPoint, deltaPct } from "./sources/lib";
import { deepLinkFor, inferSourceKey } from "../src/lib/source-registry";

// PEN deep-links are reconstructed from the citation id by the runtime registry,
// so we take the baked URL from `deepLinkFor` (identical to what the UI resolves).
// Other observatory adapters (IBGE-SIS) carry their own specific source_url.
const REGISTRY_LINKED = new Set(["PEN"]);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");
const CITATIONS = path.join(ROOT, "public", "data", "citations.json");
const REPORT = path.join(ROOT, "state", "OBSERVATORY_INGEST.md");
const REFRESH_AT = new Date().toISOString();

const COUNTRY_LABEL: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belice", BOL: "Bolivia", BRA: "Brasil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "República Dominicana",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haití",
  JAM: "Jamaica", MEX: "México", NIC: "Nicaragua", PAN: "Panamá", PER: "Perú",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Surinam", TTO: "Trinidad y Tobago",
  URY: "Uruguay", VEN: "Venezuela",
};

interface PayloadIndicator {
  id: string; label: string; unit?: string; value: number | null;
  delta_pct?: number; series: SeriesPoint[]; citation_id: string;
  good_direction?: string; coverage?: string; source?: string;
  source_url?: string; vintage_year?: number | null; provenance?: string;
}
interface CitationRec {
  id: string; source: string; title: string; url?: string;
  retrieved_at: string; year?: number | null;
}

async function main() {
  console.log(`[observatory] start ${REFRESH_AT}`);

  // 1. Run the observatory adapters (failure-isolated by each adapter).
  // OBSERVATORY_ONLY=<substr> restricts to adapters whose name matches — used to
  // ingest a single layer (e.g. the curated NSO files) without re-fetching the
  // live adapters and churning unrelated country cells into the diff.
  const ONLY = process.env.OBSERVATORY_ONLY?.toLowerCase();
  const adapters = ONLY
    ? OBSERVATORY_ADAPTERS.filter((a) => a.name.toLowerCase().includes(ONLY))
    : OBSERVATORY_ADAPTERS;
  if (ONLY) console.log(`[observatory] OBSERVATORY_ONLY=${ONLY} → ${adapters.length} adapter(s): ${adapters.map((a) => a.name).join("; ")}`);
  const collected: IndicatorData[] = [];
  for (const adapter of adapters) {
    const t0 = Date.now();
    try {
      const data = await adapter.run();
      const countries = data.reduce((acc, d) => acc + d.byCountry.size, 0);
      console.log(`[observatory] ${adapter.name}: ${data.length} indicator(s), ${countries} country-series (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      collected.push(...data);
    } catch (e) {
      console.warn(`[observatory] ${adapter.name} threw: ${(e as Error).message}`);
    }
  }
  if (!collected.length) throw new Error("no data from any observatory adapter · aborting (no files written).");

  // 2. Index by pillar; collect this layer's ids + citation prefixes + countries.
  const byPillar = new Map<string, IndicatorData[]>();
  const myIds = new Set<string>();
  const myPrefixes: string[] = [];
  const myCountries = new Set<string>();
  for (const d of collected) {
    myIds.add(d.spec.id);
    if (!myPrefixes.includes(d.spec.citation_prefix)) myPrefixes.push(d.spec.citation_prefix);
    for (const iso of d.byCountry.keys()) myCountries.add(iso);
    for (const pillar of d.spec.pillars) {
      const arr = byPillar.get(pillar) ?? [];
      arr.push(d);
      byPillar.set(pillar, arr);
    }
  }
  const isMine = (id: string) => myPrefixes.some((p) => id.startsWith(p + "-"));

  // 3. Walk ONLY the parameter-cache cells for the covered countries.
  const newCitations = new Map<string, CitationRec>();
  const files = (await fs.readdir(PCACHE)).filter((f) => f.endsWith(".json")).sort();
  let cellsTouched = 0;
  let indicatorsWritten = 0;
  const perSource = new Map<string, number>();

  for (const f of files) {
    const fp = path.join(PCACHE, f);
    let cell: any;
    try { cell = JSON.parse(await fs.readFile(fp, "utf8")); } catch { continue; }
    const payload = cell.payload;
    if (!payload) continue;
    const iso3: string = cell.geography_iso;
    if (!myCountries.has(iso3)) continue; // scope: only covered countries
    const relevant = byPillar.get(cell.parameter_slug);
    if (!relevant?.length) continue;

    const existing: PayloadIndicator[] = Array.isArray(payload.indicators) ? payload.indicators : [];
    const kept = existing.filter((ind) => !myIds.has(ind.id)); // keep all non-observatory rows
    const appended: PayloadIndicator[] = [];
    const cellCites: CitationRec[] = [];

    for (const d of relevant) {
      const series = d.byCountry.get(iso3) ?? [];
      if (series.length < 2) continue;
      const latest = series[series.length - 1];
      const citationId = `${d.spec.citation_prefix}-${iso3.toLowerCase()}-${latest.year}`;
      const url = REGISTRY_LINKED.has(inferSourceKey(citationId))
        ? deepLinkFor(citationId)
        : d.spec.source_url(iso3);
      const geoLabel = COUNTRY_LABEL[iso3] ?? iso3;

      appended.push({
        id: d.spec.id, label: d.spec.label_es, unit: d.spec.unit,
        value: latest.value, delta_pct: deltaPct(series), series,
        citation_id: citationId, good_direction: d.spec.good_direction,
        coverage: "primary", source: d.spec.source_name, source_url: url,
        vintage_year: latest.year, provenance: "cited",
      });
      indicatorsWritten++;
      perSource.set(d.spec.source_key, (perSource.get(d.spec.source_key) ?? 0) + 1);

      const citeRec: CitationRec = {
        id: citationId, source: d.spec.source_name,
        title: `${d.spec.label_es} (${d.spec.label_en}) · ${geoLabel}, ${latest.year}`,
        url, retrieved_at: REFRESH_AT, year: latest.year,
      };
      newCitations.set(citationId, citeRec);
      cellCites.push(citeRec);
    }

    if (!appended.length) continue;
    payload.indicators = [...kept, ...appended];
    const existingCites: CitationRec[] = Array.isArray(payload.citations) ? payload.citations : [];
    const citeMap = new Map(existingCites.filter((c) => !isMine(c.id)).map((c) => [c.id, c] as const));
    for (const rec of cellCites) citeMap.set(rec.id, rec);
    payload.citations = [...citeMap.values()];
    await fs.writeFile(fp, JSON.stringify(cell, null, 2) + "\n");
    cellsTouched++;
  }

  // 4. Merge into citations.json (idempotent by id; prune only this layer's stale rows).
  let citations: CitationRec[] = [];
  try { citations = JSON.parse(await fs.readFile(CITATIONS, "utf8")); } catch { citations = []; }
  const citeIndex = new Map(citations.filter((c) => !isMine(c.id)).map((c) => [c.id, c] as const));
  const preExisting = new Set(citations.map((c) => c.id));
  let citationsAdded = 0, citationsUpdated = 0;
  for (const [id, rec] of newCitations) {
    if (preExisting.has(id)) citationsUpdated++; else citationsAdded++;
    citeIndex.set(id, rec);
  }
  await fs.writeFile(CITATIONS, JSON.stringify([...citeIndex.values()], null, 2) + "\n");

  // 5. Report.
  const perSourceLines = [...perSource.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `| ${k} | ${n} |`).join("\n");
  const covLines = collected.map((d) => `| ${d.spec.source_key} | \`${d.spec.id}\` | ${d.spec.pillars.join(", ")} | ${[...d.byCountry.keys()].join(",")} |`).join("\n");
  await fs.mkdir(path.dirname(REPORT), { recursive: true });
  await fs.writeFile(REPORT,
    `# Observatory ingestion report\n\nGenerated: ${REFRESH_AT}\n\n` +
    `Appended **${indicatorsWritten}** observatory indicator instances across **${cellsTouched}** ` +
    `parameter-cache cells (${[...myCountries].join(", ")}). Citations: +${citationsAdded} new, ${citationsUpdated} refreshed.\n\n` +
    `## Instances per source\n\n| Source | Instances |\n|---|--:|\n${perSourceLines}\n\n` +
    `## Indicators ingested\n\n| Source | Indicator | Pillar(s) | Countries |\n|---|---|---|---|\n${covLines}\n`);

  console.log(`[observatory] done · ${indicatorsWritten} indicators into ${cellsTouched} cells; +${citationsAdded} citations. Report: state/OBSERVATORY_INGEST.md`);
}

main().catch((e) => { console.error("[observatory] fatal:", e); process.exit(1); });
