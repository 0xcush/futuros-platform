#!/usr/bin/env bun
/**
 * bake-adm1-tse.ts · Brazil UF electoral-participation series from the TSE
 * (Tribunal Superior Eleitoral) open-data portal, gobernanza-democratica eje.
 *
 * Two steps, SESNSP pattern (commit the derived aggregate, bake offline):
 *
 *   bun run scripts/sources/adm1/bake-tse.ts --fetch [--dry-run]
 *       Live: downloads detalhe_votacao_munzona_<YEAR>.zip (2002-2022
 *       presidential, 2012-2024 municipal, ~35 MB total), aggregates to UF,
 *       writes scripts/sources/gap/wave-h/data/tse-brazil-turnout.json.
 *       --dry-run prints the excerpt and writes nothing.
 *
 *   bun run scripts/sources/adm1/bake-tse.ts [--dry-run]
 *       Offline: reads the snapshot and writes
 *       public/data/parameter-cache-adm1-series-icfes/gobernanza-democratica__BRA__<slug>.json
 *       plus one citation per UF (tse-br-turnout-bra-<slug>-<year>) into
 *       public/data/citations.json.
 *
 * Every slug is asserted against ADM1_BY_ISO3.BRA before anything is written.
 * Aggregates only; no voter or candidate microdata is stored.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { ADM1_BY_ISO3 } from "../../../src/data/adm1-units";
import {
  buildTseCell,
  buildTseCitation,
  fetchTseSnapshot,
  slugifyUf,
  type TseSnapshot,
} from "../gap/wave-h/tse-brazil";

const ROOT = resolve(import.meta.dir, "../../..");
export const TSE_SNAPSHOT_PATH = resolve(ROOT, "scripts/sources/gap/wave-h/data/tse-brazil-turnout.json");
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series-icfes");
const CITATIONS = resolve(ROOT, "public/data/citations.json");

const argv = process.argv.slice(2);
const DRY = argv.includes("--dry-run");
const FETCH = argv.includes("--fetch");

function assertSlugs(snap: TseSnapshot): void {
  const canon = new Set((ADM1_BY_ISO3.BRA ?? []).map((u) => slugifyUf(u.name)));
  const bad = snap.states.filter((s) => !canon.has(s.slug)).map((s) => s.slug);
  if (bad.length) throw new Error(`[tse] slugs not in ADM1_BY_ISO3.BRA: ${bad.join(", ")}`);
}

function excerpt(snap: TseSnapshot): void {
  const fmt = (a: { year: number; value: number }[]) => a.map((p) => `${p.year}:${p.value}`).join(" ");
  console.log(`retrieved ${snap.retrieved_at} · presidential ${snap.presidential_years.join(",")} · municipal ${snap.municipal_years.join(",")}`);
  const n22 = snap.national.counts["2022"]?.presidential;
  if (n22) console.log(`BRA national 2022 r1: aptos ${n22.aptos} comparecimento ${n22.comparecimento}`);
  console.log(`BRA national turnout   ${fmt(snap.national.presidential_turnout)}`);
  console.log(`BRA national blank+null ${fmt(snap.national.presidential_blank_null)}`);
  console.log(`BRA national municipal ${fmt(snap.national.municipal_turnout)}`);
  for (const uf of ["SP", "BA", "RS", "AM", "DF"]) {
    const s = snap.states.find((x) => x.uf === uf);
    if (!s) continue;
    console.log(`${uf} ${s.slug}: turnout ${fmt(s.presidential_turnout)} | blank+null ${fmt(s.presidential_blank_null)} | municipal ${fmt(s.municipal_turnout)}`);
  }
  console.log(`states with >=2 presidential points: ${snap.states.filter((s) => s.presidential_turnout.length >= 2).length}/27`);
}

async function main() {
  if (FETCH) {
    const snap = await fetchTseSnapshot();
    if (!snap) { console.warn("[tse] live fetch returned nothing; snapshot left untouched"); process.exitCode = 1; return; }
    assertSlugs(snap);
    excerpt(snap);
    if (!DRY) {
      mkdirSync(dirname(TSE_SNAPSHOT_PATH), { recursive: true });
      writeFileSync(TSE_SNAPSHOT_PATH, JSON.stringify(snap, null, 1) + "\n");
      console.log(`wrote ${TSE_SNAPSHOT_PATH}`);
    }
    return;
  }

  if (!existsSync(TSE_SNAPSHOT_PATH)) throw new Error(`[tse] snapshot missing: run with --fetch first`);
  const snap = JSON.parse(readFileSync(TSE_SNAPSHOT_PATH, "utf8")) as TseSnapshot;
  assertSlugs(snap);

  const citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
  const byId = new Map(citations.map((c, i) => [c.id as string, i]));
  let written = 0;
  mkdirSync(OUT_DIR, { recursive: true });
  for (const st of snap.states) {
    const cell = buildTseCell(snap, st);
    const cit = buildTseCitation(snap, st);
    if (!cell || !cit) { console.warn(`  [tse] ${st.uf}: <2 presidential points, skipped`); continue; }
    const out = resolve(OUT_DIR, `${cell.parameter}__BRA__${st.slug}.json`);
    if (!DRY) writeFileSync(out, JSON.stringify(cell, null, 2) + "\n");
    const i = byId.get(cit.id);
    if (i != null) citations[i] = cit; else { byId.set(cit.id, citations.length); citations.push(cit); }
    written++;
  }
  if (!DRY) writeFileSync(CITATIONS, JSON.stringify(citations, null, 2) + "\n");
  console.log(`✔ TSE ADM1 series: ${written} UFs ${DRY ? "(dry-run)" : "written"} · gobernanza-democratica__BRA__*`);
}

if (import.meta.main) await main();
