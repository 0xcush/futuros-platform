#!/usr/bin/env bun
/**
 * bake-adm1-conab.ts · ADM1 time series for Brazil grain agriculture from
 * Conab's "Série histórica de grãos por UF" (brasilufseriehist.xls).
 *
 * Writes public/data/parameter-cache-adm1-series/medio-ambiente-clima__BRA__<slug>.json
 * (headline = yield kg/ha vs the BRASIL row; production + area in detail[])
 * and upserts one citation per UF (conab-graos-bra-<slug>-<year>) into
 * public/data/citations.json.
 *
 * Parsing and cell construction live in scripts/sources/gap/wave-h/conab-crops.ts
 * (pure, tested against a committed fixture). This file only does I/O.
 *
 * Usage:
 *   bun run scripts/sources/adm1/bake-conab.ts --dry-run           # live fetch, print excerpt, write nothing
 *   bun run scripts/sources/adm1/bake-conab.ts --xls=/path/file.xls # bake from a local copy
 *   bun run scripts/sources/adm1/bake-conab.ts                      # live fetch + write
 *
 * Render: the UI only fetches ejes in ADM1_SERIES_SLUGS (src/lib/state-adm1.ts);
 * "medio-ambiente-clima" must be appended there for these cells to show.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildConabCells,
  buildConabPanel,
  fetchConabWorkbook,
  readConabWorkbook,
} from "../gap/wave-h/conab-crops";

const ROOT = resolve(import.meta.dir, "../../..");
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const DRY = process.argv.includes("--dry-run");
const XLS = process.argv.find((a) => a.startsWith("--xls="))?.slice(6);

/** Newest CLOSED crop year verified on 2026-09-30 (2024/25 -> 2025). */
const PINNED_LATEST_YEAR = 2025;

async function main() {
  const buf = XLS ? new Uint8Array(readFileSync(XLS)) : await fetchConabWorkbook();
  if (!buf) {
    console.error("✗ Conab workbook unavailable · nothing written");
    process.exit(1);
  }
  const sheets = readConabWorkbook(buf);
  if (!sheets) {
    console.error("✗ Conab workbook missing Área/Produtividade/Produção sheets · layout changed, nothing written");
    process.exit(1);
  }
  const panel = buildConabPanel(sheets);
  if (!panel) {
    console.error("✗ Conab sheets have no UF/REGIÃO header · layout changed, nothing written");
    process.exit(1);
  }
  if (panel.latest_year < PINNED_LATEST_YEAR) {
    console.error(`✗ Conab latest closed year ${panel.latest_year} < pinned ${PINNED_LATEST_YEAR} · refusing to regress`);
    process.exit(1);
  }
  if (panel.latest_year > PINNED_LATEST_YEAR) {
    console.warn(`! Conab now closes ${panel.latest_crop_year} (${panel.latest_year}); raise PINNED_LATEST_YEAR after review.`);
  }
  if (panel.unmatched_rows.length) {
    console.warn(`! unmatched Conab rows (not a canonical BRA UF): ${panel.unmatched_rows.join(", ")}`);
  }

  const generatedAt = new Date().toISOString();
  const { cells, citations } = buildConabCells(panel, { generatedAt });

  console.log(
    `Conab UF panel: ${panel.states.length} UFs, closed crop years ${panel.first_year}..${panel.latest_year} ` +
      `(latest ${panel.latest_crop_year}); dropped columns: ${panel.dropped_columns.join(" | ") || "none"}`,
  );
  const nat = panel.national;
  const last = (s: { year: number; value: number }[]) => s[s.length - 1];
  console.log(
    `  BRASIL ${last(nat.production)?.year}: production ${last(nat.production)?.value} mil t · ` +
      `area ${last(nat.area)?.value} mil ha · yield ${last(nat.yield)?.value} kg/ha`,
  );
  for (const { cell } of cells.slice(0, 27)) {
    const det = (cell.detail as Array<{ col: string; series: { year: number; value: number }[] }>) ?? [];
    const prod = det.find((d) => d.col === "producao")?.series.at(-1);
    console.log(
      `  ${String(cell.state_slug).padEnd(22)} yield ${cell.first_year}..${cell.last_year} last=${cell.state_last} kg/ha ` +
        `(BR ${cell.national_last}) · production ${prod?.year}=${prod?.value} mil t · ${cell.citation_id}`,
    );
  }

  if (DRY) {
    console.log(`✔ dry-run: ${cells.length} cells + ${citations.length} citations NOT written`);
    return;
  }

  mkdirSync(OUT_DIR, { recursive: true });
  for (const { file, cell } of cells) writeFileSync(resolve(OUT_DIR, file), JSON.stringify(cell, null, 2) + "\n");

  const all = (existsSync(CITATIONS) ? JSON.parse(readFileSync(CITATIONS, "utf8")) : []) as Array<Record<string, unknown>>;
  const byId = new Map(all.map((c, i) => [c.id as string, i]));
  for (const c of citations) {
    const i = byId.get(c.id);
    if (i != null) all[i] = { ...all[i], ...c };
    else all.push({ ...c });
  }
  writeFileSync(CITATIONS, JSON.stringify(all, null, 2) + "\n");
  console.log(`✔ Conab ADM1 series: ${cells.length} cells written · ${citations.length} citations upserted`);
}

main().catch((e) => {
  console.error("[bake-adm1-conab] fatal:", e);
  process.exit(1);
});
