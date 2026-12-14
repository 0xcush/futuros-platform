#!/usr/bin/env bun
/**
 * bake-adm1-imss.ts · Mexico ADM1 formal-employment series from IMSS
 * "Asegurados" open data (datos.imss.gob.mx, LIBRE USO MX).
 *
 * Two stages, SESNSP pattern (commit the derived aggregate, bake offline):
 *
 *   1. --fetch  (network, slow: 200-410 MB per month over plain HTTP)
 *      Downloads each month-end CSV completely (parallel byte ranges with
 *      resume, verified against Content-Length), aggregates by cve_entidad,
 *      deletes the raw file, and merges the aggregate into
 *        scripts/sources/gap/wave-h/data/imss-asg.json
 *      Default months: every December from 2018 to the last closed year, plus
 *      the newest published month-end. Override with --months=2024-12,2026-08.
 *
 *   2. bake (offline, default): reads the snapshot and writes one cell per
 *      (indicator × state) to --out-dir (default
 *      public/data/parameter-cache-adm1-series-icfes) as
 *      `<eje>__MEX__<slug>__<indicator_id>.json`, and upserts one citation
 *      per indicator into public/data/citations.json.
 *      Writes to parameter-cache-adm1-series-icfes/ (sibling family) so the files
 *      do not trip check-adm1-coverage orphan_series on the canonical series dir,
 *      which only accepts <eje>__<ISO3>__<slug>.json.
 *
 * Usage:
 *   bun run scripts/sources/adm1/bake-imss.ts --fetch [--months=...] [--parallel=8] [--concurrency=2]
 *   bun run scripts/sources/adm1/bake-imss.ts [--dry-run] [--out-dir=<dir>]
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  fetchImssMonth,
  imssAsgFileUrl,
  buildImssCells,
  buildImssCitations,
  IMSS_SOURCE_KEY,
  IMSS_SOURCE_NAME,
  IMSS_ASG_URL_ROOT,
  type ImssSnapshot,
  type ImssMonthAggregate,
} from "../gap/wave-h/imss-asegurados";

const ROOT = resolve(import.meta.dir, "../../..");
export const IMSS_SNAPSHOT = resolve(ROOT, "scripts/sources/gap/wave-h/data/imss-asg.json");
const CITATIONS = resolve(ROOT, "public/data/citations.json");

const arg = (name: string): string | undefined => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
};
const DRY = process.argv.includes("--dry-run");
const FETCH = process.argv.includes("--fetch");
const OUT_DIR = resolve(ROOT, arg("out-dir") ?? "public/data/parameter-cache-adm1-series-icfes");

function loadSnapshot(): ImssSnapshot {
  if (existsSync(IMSS_SNAPSHOT)) return JSON.parse(readFileSync(IMSS_SNAPSHOT, "utf8")) as ImssSnapshot;
  return {
    source_key: IMSS_SOURCE_KEY,
    source_name: IMSS_SOURCE_NAME,
    license: "LIBRE USO MX (datos.imss.gob.mx): reuse and redistribution allowed with attribution",
    dataset_url_root: IMSS_ASG_URL_ROOT,
    retrieved_at: new Date().toISOString().slice(0, 10),
    method_note:
      "Sum by cve_entidad (INEGI 1-32) of asegurados, no_trabajadores, ta, teu, tec, ta_sal, masa_sal_ta over every row of each monthly asg-YYYY-MM-DD.csv (pipe-delimited, latin1). National = sum over all rows. Raw files are never committed.",
    months: [],
  };
}

async function newestPublishedMonth(): Promise<string | null> {
  const now = new Date();
  for (let back = 0; back < 6; back++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
    const p = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    try {
      const r = await fetch(imssAsgFileUrl(p), { method: "HEAD", signal: AbortSignal.timeout(30_000) });
      if (r.ok) return p;
    } catch {
      /* try older */
    }
  }
  return null;
}

async function runFetch(): Promise<void> {
  const snap = loadSnapshot();
  let months: string[];
  const explicit = arg("months");
  if (explicit) months = explicit.split(",").map((s) => s.trim()).filter(Boolean);
  else {
    const latest = await newestPublishedMonth();
    const lastDecYear = new Date().getUTCFullYear() - 1;
    months = [];
    for (let y = 2018; y <= lastDecYear; y++) months.push(`${y}-12`);
    if (latest && !months.includes(latest)) months.push(latest);
  }
  const parallel = Number(arg("parallel") ?? 8);
  const concurrency = Math.max(1, Number(arg("concurrency") ?? 2));
  console.log(`IMSS asg fetch: ${months.join(", ")} (ranges/file=${parallel}, files at once=${concurrency})`);

  const got: ImssMonthAggregate[] = [];
  const queue = [...months];
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (;;) {
        const p = queue.shift();
        if (!p) return;
        const t0 = Date.now();
        const m = await fetchImssMonth(p, { parallel });
        if (!m) continue;
        got.push(m);
        console.log(
          `  ✔ ${p}: ${m.rows} rows, ${Object.keys(m.states).length} states, ta=${m.national.ta}, ` +
            `unmapped_rows=${m.unmapped_rows} (${Math.round((Date.now() - t0) / 1000)}s)`,
        );
        // persist after every month so a long run is resumable
        const byPeriod = new Map(snap.months.map((x) => [x.period, x]));
        byPeriod.set(m.period, m);
        snap.months = [...byPeriod.values()].sort((a, b) => a.period.localeCompare(b.period));
        snap.retrieved_at = new Date().toISOString().slice(0, 10);
        mkdirSync(resolve(IMSS_SNAPSHOT, ".."), { recursive: true });
        writeFileSync(IMSS_SNAPSHOT, JSON.stringify(snap, null, 1) + "\n");
      }
    }),
  );
  const missed = months.filter((p) => !got.some((m) => m.period === p));
  console.log(`IMSS asg fetch done: ${got.length}/${months.length} months${missed.length ? ` · missed ${missed.join(",")}` : ""}`);
  if (missed.length) process.exitCode = 1;
}

function runBake(): void {
  if (!existsSync(IMSS_SNAPSHOT)) {
    console.error(`no snapshot at ${IMSS_SNAPSHOT}; run with --fetch first`);
    process.exit(1);
  }
  const snap = JSON.parse(readFileSync(IMSS_SNAPSHOT, "utf8")) as ImssSnapshot;
  const cells = buildImssCells(snap, new Date().toISOString());
  const cites = buildImssCitations(snap);
  if (!DRY) {
    mkdirSync(OUT_DIR, { recursive: true });
    for (const c of cells) writeFileSync(resolve(OUT_DIR, c.file), JSON.stringify(c.cell, null, 2) + "\n");
    const all = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
    for (const rec of cites) {
      const i = all.findIndex((c) => c.id === rec.id);
      if (i >= 0) all[i] = rec;
      else all.push(rec);
    }
    writeFileSync(CITATIONS, JSON.stringify(all, null, 2) + "\n");
  }
  console.log(`✔ IMSS ADM1 series: ${cells.length} cells ${DRY ? "(dry-run)" : `written to ${OUT_DIR}`} · citations ${cites.map((c) => c.id).join(", ")}`);
  if (DRY) {
    for (const c of cells.filter((x) => /ciudad-de-mexico|jalisco|chiapas/.test(x.file))) {
      const s = c.cell as { state_series: unknown; latest_period: unknown; latest_value: unknown };
      console.log(`  ${c.file}: ${JSON.stringify(s.state_series)} · latest ${s.latest_period}=${s.latest_value}`);
    }
  }
}

if (import.meta.main) {
  if (FETCH) await runFetch();
  else runBake();
}
