/**
 * backfill-series-2000.ts — surgical history extension.
 *
 * The base WB bake (fetch-and-bake.ts → tenYearSeries) capped every World Bank
 * and WGI indicator series to a rolling 10-year window. The raw data goes back
 * to 2000. This script re-fetches WB/WGI from the public API (keyless, CC-BY)
 * and extends each WB/WGI indicator's `series` back to 2000 *in place*, inside
 * the existing parameter-cache cells.
 *
 * It is deliberately surgical: it ONLY rewrites the `series` of indicators whose
 * `source` is World Bank / WGI (and the `trends.primary` copy + the "ventana"
 * prose). Every other indicator — CEPAL, NSO-curated, observatory, etc., which
 * already run 1990–2026 — and every other field is left byte-identical. This
 * avoids the regression risk of a full re-ingest (flaky/key-gated adapters that
 * would silently drop coverage).
 *
 * Forward end is preserved: for years present in both the fetch and the existing
 * series, the existing (already-vetted) value wins — so latest value / delta_pct
 * / vintage_year / citation_id never change. Only earlier years are prepended.
 *
 * Usage:
 *   bun run scripts/backfill-series-2000.ts --dry      # report only
 *   bun run scripts/backfill-series-2000.ts            # apply
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CACHE_DIR = path.join(ROOT, "public", "data", "parameter-cache");
const THIS_YEAR = new Date().getFullYear();
const START = 2000;
const DRY = process.argv.includes("--dry");

const WGI_CODES = new Set(["VA.EST", "PV.EST", "GE.EST", "RQ.EST", "RL.EST", "CC.EST"]);
const WB_SOURCES = new Set([
  "World Bank Open Data",
  "World Bank — Worldwide Governance Indicators",
]);

const round3 = (v: number) => Math.round(v * 1000) / 1000;
const idToCode = (id: string) => id.toUpperCase().replace(/_/g, ".");

type ByIso = Map<string, Map<number, number>>; // iso3 -> year -> value

async function fetchIndicator(code: string): Promise<ByIso> {
  const isWgi = WGI_CODES.has(code);
  const realCode = isWgi ? `GOV_WGI_${code}` : code;
  const sourceParam = isWgi ? "&source=3" : "";
  const url =
    `https://api.worldbank.org/v2/country/all/indicator/${realCode}` +
    `?format=json&date=${START}:${THIS_YEAR}&per_page=20000${sourceParam}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as any[];
  const rows = (body?.[1] ?? []) as Array<{ countryiso3code: string; date: string; value: number | null }>;
  const out: ByIso = new Map();
  for (const r of rows) {
    if (!r.countryiso3code || r.value == null) continue;
    const y = parseInt(r.date, 10);
    if (!Number.isFinite(y) || y < START) continue;
    const m = out.get(r.countryiso3code) ?? new Map<number, number>();
    m.set(y, Number(r.value));
    out.set(r.countryiso3code, m);
  }
  return out;
}

function isoOf(file: string): string {
  // <slug>__<ISO>.json
  const m = file.match(/__([A-Z]{3}|LATAM)\.json$/);
  return m ? m[1]! : "";
}

function ventanaReplace(text: string, y0: number, y1: number, pctStr: string): string {
  return text
    .replace(
      /En la ventana \d{4}–\d{4} el indicador primario varió [+-]?[\d.]+% acumulado/,
      `En la ventana ${y0}–${y1} el indicador primario varió ${pctStr}% acumulado`,
    )
    .replace(
      /Na janela \d{4}–\d{4} o indicador primário variou [+-]?[\d.]+% acumulado/,
      `Na janela ${y0}–${y1} o indicador primário variou ${pctStr}% acumulado`,
    );
}

async function main() {
  const files = (await fs.readdir(CACHE_DIR)).filter((f) => f.endsWith(".json"));

  // 1. collect WB/WGI codes referenced across all cells
  const codes = new Set<string>();
  const parsed = new Map<string, any>();
  for (const f of files) {
    const cell = JSON.parse(await fs.readFile(path.join(CACHE_DIR, f), "utf8"));
    parsed.set(f, cell);
    for (const ind of cell?.payload?.indicators ?? []) {
      if (WB_SOURCES.has(ind.source)) codes.add(idToCode(ind.id));
    }
  }
  console.log(`[backfill] ${files.length} cells · ${codes.size} distinct WB/WGI codes to fetch`);

  // 2. fetch each code once
  const fetched = new Map<string, ByIso>();
  let i = 0;
  for (const code of [...codes].sort()) {
    process.stdout.write(`[backfill] fetch ${++i}/${codes.size} ${code}…`);
    try {
      const data = await fetchIndicator(code);
      fetched.set(code, data);
      process.stdout.write(` ${data.size} geos\n`);
    } catch (e) {
      process.stdout.write(` FAIL: ${(e as Error).message}\n`);
    }
    if (i % 5 === 0) await new Promise((r) => setTimeout(r, 150));
  }

  // 3. patch cells
  let filesChanged = 0, seriesExtended = 0, ptsAdded = 0, prosePatched = 0;
  const noFetch = new Set<string>();
  for (const f of files) {
    const cell = parsed.get(f)!;
    const iso = isoOf(f);
    const inds = cell?.payload?.indicators;
    if (!Array.isArray(inds)) continue;
    let cellChanged = false;

    for (const ind of inds) {
      if (!WB_SOURCES.has(ind.source)) continue;
      const code = idToCode(ind.id);
      const series = fetched.get(code)?.get(iso);
      if (!series || series.size === 0) { noFetch.add(`${code}/${iso}`); continue; }

      const merged = new Map<number, number>();
      for (const [y, v] of series) if (y >= START && Number.isFinite(v)) merged.set(y, round3(v));
      // existing (vetted) points win on overlap — preserves forward end & rounding
      for (const p of ind.series ?? []) {
        if (p && Number.isFinite(p.year) && Number.isFinite(p.value)) merged.set(p.year, p.value);
      }
      const newSeries = [...merged.keys()].sort((a, b) => a - b).map((y) => ({ year: y, value: merged.get(y)! }));
      const before = (ind.series ?? []).length;
      if (newSeries.length > before) { seriesExtended++; ptsAdded += newSeries.length - before; cellChanged = true; }
      ind.series = newSeries;
    }

    // 4. resync trends.primary from the primary indicator's extended series
    const t = cell?.payload?.trends;
    if (t && Array.isArray(inds)) {
      const prim = inds.find((x: any) => x.citation_id === t.primary_citation_id) ?? inds[0];
      if (prim?.series) {
        t.primary = prim.series.map((x: any) => ({ year: x.year, value: x.value }));
        // 5. ventana prose recompute over the primary series window
        const s = prim.series.filter((x: any) => Number.isFinite(x.value));
        if (s.length >= 2) {
          const y0 = s[0].year, y1 = s[s.length - 1].year, first = s[0].value, last = s[s.length - 1].value;
          if (first !== 0) {
            const pct = ((last - first) / Math.abs(first)) * 100;
            const pctStr = `${pct >= 0 ? "+" : ""}${(Math.round(pct * 10) / 10).toFixed(1)}`;
            for (const fld of ["overview_md", "overview_md_es", "overview_md_pt"]) {
              if (typeof cell.payload[fld] === "string") {
                const next = ventanaReplace(cell.payload[fld], y0, y1, pctStr);
                if (next !== cell.payload[fld]) { cell.payload[fld] = next; prosePatched++; cellChanged = true; }
              }
            }
          }
        }
      }
    }

    if (cellChanged) {
      filesChanged++;
      if (!DRY) await fs.writeFile(path.join(CACHE_DIR, f), JSON.stringify(cell, null, 2) + "\n");
    }
  }

  console.log(`\n[backfill] ${DRY ? "DRY — would change" : "changed"} ${filesChanged} files`);
  console.log(`[backfill] series extended: ${seriesExtended} · points added: ${ptsAdded} · prose sentences updated: ${prosePatched}`);
  if (noFetch.size) console.log(`[backfill] no WB data for ${noFetch.size} (code/iso) pairs (left as-is; e.g. LATAM aggregates)`);
}

main().catch((e) => { console.error("[backfill] fatal:", e); process.exit(1); });
