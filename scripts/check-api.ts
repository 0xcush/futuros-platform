#!/usr/bin/env bun
/**
 * check-api.ts — post-bake integrity gate for the static read API (v1).
 *
 * Runs in `prebuild` immediately AFTER `bake-api.ts`, so every Vercel deploy both
 * regenerates public/api/v1 from current public/data AND proves the regeneration
 * is internally consistent before `vite build` ships it. This is the backstop
 * against the old failure mode: the baked API silently drifting stale from the
 * data it claims to mirror.
 *
 * Asserts (fails the build with a clear diff + process.exit(1) on any mismatch):
 *   1. index.json.counts.citations === length(public/data/citations.json)
 *   2. every non-empty public/data/parameter-cache cell has a matching
 *      public/api/v1/observations/<param>__<ISO>.json
 *   3. bulk observations.csv / observations.sdmx.csv / futuros-data.xlsx exist,
 *      are non-empty, and parse (CSV: header + ≥1 row; XLSX: openable)
 *   4. index.json.generated_at is newer than (or equal to) the newest public/data mtime
 *   5. total bulk rows < 1_000_000 (the XLSX single-sheet row ceiling is 1,048,576)
 *   6. search-index refs resolve to files on disk
 *   7. the public API is not Spanish-only: parameters/geographies carry
 *      name_es+name_en+name_pt, observations carry label_es+label_en+label_pt
 *      (CSV header, cell JSON) and every localized label matches
 *      public/data/metrics/registry.json exactly — so a future bake cannot
 *      silently drop, rename or desync the EN/PT labels partners consume
 *
 * Run: bun run scripts/check-api.ts
 */

import { readdirSync, readFileSync, existsSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readZipCentralDirectory, readZipEntryAt } from "./lib/zip-binary.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "public", "data");
const API = join(ROOT, "public", "api", "v1");
const OBS = join(API, "observations");
const XLSX_ROW_CEILING = 1_000_000;

const errors: string[] = [];
const fail = (msg: string) => errors.push(msg);

const readJson = (p: string) => JSON.parse(readFileSync(p, "utf8"));

// Manifest must exist for anything else to be meaningful.
const indexPath = join(API, "index.json");
if (!existsSync(indexPath)) {
  console.error("✗ check-api: public/api/v1/index.json missing — run scripts/bake-api.ts first.");
  process.exit(1);
}
const index = readJson(indexPath);

// ── 1. citation count parity ────────────────────────────────────────────────
const citations = readJson(join(DATA, "citations.json"));
const citationLen = Array.isArray(citations) ? citations.length : NaN;
const manifestCitations = index?.counts?.citations;
if (manifestCitations !== citationLen) {
  fail(`citation drift: index.json.counts.citations=${manifestCitations} but citations.json has ${citationLen} records`);
}

// ── 2. every non-empty cache cell has a matching observations JSON ───────────
const cacheDir = join(DATA, "parameter-cache");
const cacheFiles = readdirSync(cacheDir).filter((f) => f.endsWith(".json")).sort();
const missing: string[] = [];
let expected = 0;
let skippedEmpty = 0;
for (const f of cacheFiles) {
  let cell: any;
  try { cell = readJson(join(cacheDir, f)); }
  catch (e) { fail(`parameter-cache/${f}: invalid JSON — ${(e as Error).message}`); continue; }
  const hasIndicators = cell?.payload?.indicators?.length > 0;
  if (!hasIndicators) { skippedEmpty++; continue; } // bake legitimately skips empty cells
  expected++;
  if (!existsSync(join(OBS, f))) missing.push(f);
}
if (missing.length) {
  fail(
    `${missing.length} of ${expected} non-empty cells have no baked observations JSON:\n` +
    missing.slice(0, 12).map((m) => `      - observations/${m}`).join("\n") +
    (missing.length > 12 ? `\n      … +${missing.length - 12} more` : ""),
  );
}

// ── 3. bulk files exist, are non-empty, and parse ────────────────────────────
// Stream / bound reads only — observations.csv is ~220 MB; loading it whole OOMs
// the 8 GB build machine alongside the rest of prebuild.
const countNonEmptyLines = (p: string, want: number): number => {
  const fd = openSync(p, "r");
  let count = 0;
  let leftover = "";
  const buf = Buffer.alloc(64 * 1024);
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      const chunk = leftover + buf.subarray(0, n).toString("utf8");
      const parts = chunk.split("\n");
      leftover = parts.pop() ?? "";
      for (const line of parts) {
        if (line.length > 0) {
          count++;
          if (count >= want) return count;
        }
      }
    }
    if (leftover.length > 0) count++;
  } finally {
    closeSync(fd);
  }
  return count;
};
const csvOk = (rel: string) => {
  const p = join(API, rel);
  if (!existsSync(p)) { fail(`bulk file missing: ${rel}`); return; }
  const size = statSync(p).size;
  if (size === 0) { fail(`bulk file empty: ${rel}`); return; }
  const lines = countNonEmptyLines(p, 2);
  if (lines < 2) { fail(`bulk CSV has no data rows (only header?): ${rel}`); return; }
  // Header check: first line only (bounded).
  const fd = openSync(p, "r");
  try {
    const buf = Buffer.alloc(8192);
    const n = readSync(fd, buf, 0, buf.length, 0);
    const txt = buf.subarray(0, n).toString("utf8");
    const nl = txt.indexOf("\n");
    const header = nl === -1 ? txt : txt.slice(0, nl);
    if (!header.includes(",")) fail(`bulk CSV header looks malformed (no comma): ${rel}`);
  } finally {
    closeSync(fd);
  }
};
csvOk("observations.csv");
csvOk("observations.sdmx.csv");

const xlsxPath = join(API, "futuros-data.xlsx");
if (!existsSync(xlsxPath)) {
  fail("bulk file missing: futuros-data.xlsx");
} else if (statSync(xlsxPath).size === 0) {
  fail("bulk file empty: futuros-data.xlsx");
} else {
  try {
    // Do not inflate sheet4 (533 MB uncompressed). Validate via the central
    // directory + a small inflate of workbook.xml only.
    const entries = readZipCentralDirectory(xlsxPath);
    const byName = new Map(entries.map((e) => [e.name, e]));
    const wbEnt = byName.get("xl/workbook.xml");
    if (!wbEnt) {
      fail("futuros-data.xlsx opened but contains no sheets");
    } else {
      const workbookXml = readZipEntryAt(
        xlsxPath,
        wbEnt.localOffset,
        wbEnt.compSize,
        wbEnt.compressionMethod,
      ).toString("utf8");
      if (!workbookXml.includes("<sheet")) {
        fail("futuros-data.xlsx opened but contains no sheets");
      }
    }
    const sheet4 = byName.get("xl/worksheets/sheet4.xml");
    if (!sheet4 || sheet4.uncompSize === 0) {
      fail("futuros-data.xlsx does not parse: observations sheet (sheet4) missing or empty");
    }
  } catch (e) {
    fail(`futuros-data.xlsx does not parse: ${(e as Error).message}`);
  }
}

// ── 4. baked API newer than or equal to newest public/data mtime ─────────────
// Compare index.json's FILE mtime (not its generated_at content stamp) against
// the newest public/data mtime. The content stamp is frozen at bake time and
// committed, while every git checkout/merge rewrites data-file mtimes to "now" —
// so the old generated_at comparison false-failed on any fresh checkout even
// when the bake was current. mtime-vs-mtime travels with the same checkout.
// A small tolerance absorbs checkout write-ordering (public/api is written
// before public/data, so data files can trail by a few seconds).
const generatedAt = Date.parse(index?.generated_at ?? "");
if (Number.isNaN(generatedAt)) {
  fail(`index.json.generated_at is not a valid timestamp: ${JSON.stringify(index?.generated_at)}`);
} else {
  const STALE_TOLERANCE_MS = 5 * 60 * 1000;
  const bakedMtime = statSync(indexPath).mtimeMs;
  let newestMtime = 0;
  let newestFile = "";
  const walk = (dir: string) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, ent.name);
      if (ent.isDirectory()) { walk(abs); continue; }
      const m = statSync(abs).mtimeMs;
      if (m > newestMtime) { newestMtime = m; newestFile = abs; }
    }
  };
  walk(DATA);
  if (newestMtime > bakedMtime + STALE_TOLERANCE_MS) {
    fail(
      `stale API: public/api/v1/index.json (baked ${new Date(bakedMtime).toISOString()}) is OLDER than the newest ` +
      `public/data file (${new Date(newestMtime).toISOString()} — ${newestFile.replace(ROOT + "/", "")}). ` +
      `Re-run scripts/bake-api.ts.`,
    );
  }
}

// ── 5. total bulk rows under the XLSX ceiling ────────────────────────────────
const obsRows = index?.counts?.observations;
if (typeof obsRows !== "number") {
  fail(`index.json.counts.observations missing or non-numeric: ${JSON.stringify(obsRows)}`);
} else if (obsRows >= XLSX_ROW_CEILING) {
  fail(`bulk row count ${obsRows} ≥ ${XLSX_ROW_CEILING} — exceeds the safe XLSX single-sheet ceiling; split the workbook.`);
}

// ── 6. semantic search index refs resolve on disk ────────────────────────────
// The chat's search_corpus tool retrieves against public/data/search-index.json;
// persona/case hits are resolved to public/data/personas/<id>.json and
// public/data/cases/<slug>.json by get_dataset. A content wave that deletes or
// renames those files without re-baking the index leaves dead refs that 404 at
// retrieval time and displace live hits (137 dead persona refs shipped in July
// 2026). This is a pure set-diff — no embedding API key needed.
const searchIndexPath = join(DATA, "search-index.json");
if (existsSync(searchIndexPath)) {
  try {
    const sidx = readJson(searchIndexPath) as { entries?: Array<{ dataset_id?: string; ref?: Record<string, string> }> };
    const entries = Array.isArray(sidx?.entries) ? sidx.entries : [];
    const deadRefs: string[] = [];
    const dirCache = new Map<string, Set<string>>();
    const filesIn = (dir: string): Set<string> => {
      let s = dirCache.get(dir);
      if (!s) {
        s = new Set(
          existsSync(dir)
            ? readdirSync(dir).filter((f) => f.endsWith(".json") && !f.startsWith("_")).map((f) => f.replace(/\.json$/, ""))
            : [],
        );
        dirCache.set(dir, s);
      }
      return s;
    };
    for (const e of entries) {
      if (e?.dataset_id === "personas") {
        const id = e.ref?.id ?? "";
        if (!filesIn(join(DATA, "personas")).has(id)) deadRefs.push(`personas/${id}`);
      } else if (e?.dataset_id === "cases") {
        const slug = e.ref?.slug ?? "";
        if (!filesIn(join(DATA, "cases")).has(slug)) deadRefs.push(`cases/${slug}`);
      }
    }
    if (deadRefs.length) {
      fail(
        `${deadRefs.length} search-index entries reference files that no longer exist ` +
        `(chat retrieval returns dead hits). Re-run scripts/build-search-index.ts (VOYAGE_API_KEY) or prune the entries:\n` +
        deadRefs.slice(0, 10).map((r) => `      - ${r}`).join("\n") +
        (deadRefs.length > 10 ? `\n      … +${deadRefs.length - 10} more` : ""),
      );
    }
  } catch (e) {
    fail(`search-index.json does not parse: ${(e as Error).message}`);
  }
}

// ── 7. localized labels: the public API must not regress to Spanish-only ─────
// /api/v1 is consumed by partners in ES, EN and PT. parameters.json and
// geographies.json must carry all three name_* fields; every observation must
// carry label_es (canonical, never renamed) plus label_en/label_pt joined from
// public/data/metrics/registry.json. Coverage is checked two ways: exact-match
// against the registry (catches a dropped or desynced join) and a floor on the
// share of indicator instances that resolve (catches a wholesale regression
// while tolerating indicator ids the registry has not caught up with).
const L10N_MIN_COVERAGE = 0.9;
let l10nInstances = 0;
let l10nLocalized = 0;
const l10nUnresolved = new Set<string>();

const nonEmpty = (v: unknown): boolean => typeof v === "string" && v.trim().length > 0;

const checkNameTriplet = (rel: string, keyField: string) => {
  const p = join(API, rel);
  if (!existsSync(p)) { fail(`localized labels: ${rel} missing`); return; }
  let rows: any[];
  try { rows = readJson(p); } catch (e) { fail(`localized labels: ${rel} does not parse — ${(e as Error).message}`); return; }
  if (!Array.isArray(rows) || rows.length === 0) { fail(`localized labels: ${rel} is not a non-empty array`); return; }
  const bad: string[] = [];
  for (const r of rows) {
    const missing = (["name_es", "name_en", "name_pt"] as const).filter((k) => !nonEmpty(r?.[k]));
    if (missing.length) bad.push(`${r?.[keyField] ?? "?"} (missing ${missing.join(", ")})`);
  }
  if (bad.length) {
    fail(
      `${bad.length} of ${rows.length} rows in ${rel} lack a localized name (public API would be Spanish-only):\n` +
      bad.slice(0, 10).map((b) => `      - ${b}`).join("\n") +
      (bad.length > 10 ? `\n      … +${bad.length - 10} more` : ""),
    );
  }
};
checkNameTriplet("parameters.json", "slug");
checkNameTriplet("geographies.json", "iso3");

// CSV header must expose the localized label columns (read the first line only —
// observations.csv is tens of MB).
const firstLine = (p: string): string => {
  const fd = openSync(p, "r");
  try {
    const buf = Buffer.alloc(8192);
    const n = readSync(fd, buf, 0, buf.length, 0);
    const txt = buf.subarray(0, n).toString("utf8");
    const nl = txt.indexOf("\n");
    return nl === -1 ? txt : txt.slice(0, nl);
  } finally {
    closeSync(fd);
  }
};
const checkCsvLabelColumns = (rel: string) => {
  const p = join(API, rel);
  if (!existsSync(p)) return; // absence already reported by check 3
  const cols = firstLine(p).trim().split(",");
  for (const col of ["label_es", "label_en", "label_pt"]) {
    if (!cols.includes(col)) fail(`localized labels: ${rel} header has no "${col}" column (header: ${cols.join(",")})`);
  }
};
checkCsvLabelColumns("observations.csv");

// Registry join: exact-match every localized label the registry does define.
const registryPath = join(DATA, "metrics", "registry.json");
const registryLabels = new Map<string, { en: string | null; pt: string | null }>();
if (existsSync(registryPath)) {
  try {
    const reg = readJson(registryPath) as { metrics?: Array<{ id?: string; label_en?: string | null; label_pt?: string | null }> };
    for (const m of reg.metrics ?? []) {
      if (!m?.id) continue;
      registryLabels.set(m.id, { en: m.label_en ?? null, pt: m.label_pt ?? null });
    }
    if (registryLabels.size === 0) fail("localized labels: public/data/metrics/registry.json has no metrics[] records");
  } catch (e) {
    fail(`localized labels: public/data/metrics/registry.json does not parse — ${(e as Error).message}`);
  }
}

// Per-cell parameter/geography labels must equal the source registries, not
// merely be present — an all-null localized block would otherwise pass.
const srcParamBySlug = new Map<string, any>();
const srcGeoByIso = new Map<string, any>();
try {
  for (const p of readJson(join(DATA, "parameters.json"))) srcParamBySlug.set(p.slug, p);
  for (const g of readJson(join(DATA, "geographies.json"))) srcGeoByIso.set(g.iso_code, g);
} catch (e) {
  fail(`localized labels: public/data/{parameters,geographies}.json unreadable — ${(e as Error).message}`);
}

if (registryLabels.size > 0 && existsSync(OBS)) {
  const cellJson = readdirSync(OBS).filter((f) => f.endsWith(".json")).sort();
  const mismatches: string[] = [];
  const missingEs: string[] = [];
  const missingCellNames: string[] = [];
  const sampleCsvChecked = new Set<string>();
  for (const f of cellJson) {
    let cell: any;
    try { cell = readJson(join(OBS, f)); }
    catch (e) { fail(`observations/${f}: invalid JSON — ${(e as Error).message}`); continue; }
    // The cell's own geography/parameter blocks must be localized too, with the
    // same text the source registries carry.
    const srcParam = srcParamBySlug.get(cell?.parameter?.slug ?? "");
    if (srcParam) {
      for (const [api, src] of [["label_en", "name_en"], ["label_pt", "name_pt"]] as const) {
        if (nonEmpty(srcParam[src]) && cell?.parameter?.[api] !== srcParam[src]) {
          missingCellNames.push(`${f}: parameter.${api}=${JSON.stringify(cell?.parameter?.[api] ?? null)} (expected ${JSON.stringify(srcParam[src])})`);
        }
      }
    }
    const srcGeo = srcGeoByIso.get(cell?.geography?.iso3 ?? "");
    if (srcGeo) {
      for (const key of ["name_en", "name_pt"] as const) {
        if (nonEmpty(srcGeo[key]) && cell?.geography?.[key] !== srcGeo[key]) {
          missingCellNames.push(`${f}: geography.${key}=${JSON.stringify(cell?.geography?.[key] ?? null)} (expected ${JSON.stringify(srcGeo[key])})`);
        }
      }
    }
    for (const ind of (cell?.indicators ?? []) as any[]) {
      const id = String(ind?.indicator_id ?? "");
      if (!nonEmpty(ind?.label_es)) missingEs.push(`${f}: ${id || "(no id)"}`);
      l10nInstances++;
      const want = registryLabels.get(id);
      if (!want || !want.en || !want.pt) { l10nUnresolved.add(id); continue; }
      if (ind?.label_en === want.en && ind?.label_pt === want.pt) { l10nLocalized++; continue; }
      mismatches.push(
        `${f}: ${id} label_en=${JSON.stringify(ind?.label_en ?? null)} (registry ${JSON.stringify(want.en)}), ` +
        `label_pt=${JSON.stringify(ind?.label_pt ?? null)} (registry ${JSON.stringify(want.pt)})`,
      );
    }
    // Spot-check the matching per-cell CSV header once (same header constant).
    if (sampleCsvChecked.size === 0) {
      const csv = f.replace(/\.json$/, ".csv");
      if (existsSync(join(OBS, csv))) {
        const cols = firstLine(join(OBS, csv)).trim().split(",");
        for (const col of ["label_es", "label_en", "label_pt"]) {
          if (!cols.includes(col)) fail(`localized labels: observations/${csv} header has no "${col}" column`);
        }
        sampleCsvChecked.add(csv);
      }
    }
  }
  if (missingEs.length) {
    fail(
      `${missingEs.length} baked indicators lost their canonical label_es (partners consume it):\n` +
      missingEs.slice(0, 8).map((m) => `      - ${m}`).join("\n"),
    );
  }
  if (missingCellNames.length) {
    fail(
      `${missingCellNames.length} baked cell parameter/geography blocks are missing or out of sync with ` +
      `public/data/{parameters,geographies}.json:\n` +
      missingCellNames.slice(0, 8).map((m) => `      - ${m}`).join("\n") +
      (missingCellNames.length > 8 ? `\n      … +${missingCellNames.length - 8} more` : ""),
    );
  }
  if (mismatches.length) {
    fail(
      `${mismatches.length} baked indicators have label_en/label_pt missing or out of sync with ` +
      `public/data/metrics/registry.json (re-run scripts/bake-api.ts):\n` +
      mismatches.slice(0, 8).map((m) => `      - ${m}`).join("\n") +
      (mismatches.length > 8 ? `\n      … +${mismatches.length - 8} more` : ""),
    );
  }
  const coverage = l10nInstances ? l10nLocalized / l10nInstances : 0;
  if (coverage < L10N_MIN_COVERAGE) {
    fail(
      `localized-label coverage ${(coverage * 100).toFixed(1)}% (${l10nLocalized}/${l10nInstances} indicator instances ` +
      `carry registry-matching label_en+label_pt) is below the ${(L10N_MIN_COVERAGE * 100).toFixed(0)}% floor. ` +
      `Unregistered indicator ids: ${[...l10nUnresolved].slice(0, 10).join(", ") || "none"}`,
    );
  }
}

// ── verdict ──────────────────────────────────────────────────────────────────
if (errors.length) {
  console.error(`\n✗ check-api: ${errors.length} problem(s) in the baked API:\n`);
  for (const e of errors) console.error(`   - ${e}`);
  console.error("");
  process.exit(1);
}
const l10nPct = l10nInstances ? ((100 * l10nLocalized) / l10nInstances).toFixed(1) : "n/a";
console.log(
  `✓ check-api: manifest consistent — ${manifestCitations} citations, ${expected} cells baked ` +
  `(${skippedEmpty} empty skipped), ${obsRows} observation rows, bulk CSV/SDMX/XLSX parse.\n` +
  `  labels es/en/pt: parameters + geographies complete; ${l10nLocalized}/${l10nInstances} indicator instances ` +
  `match the metrics registry (${l10nPct}%)` +
  (l10nUnresolved.size ? `, ${l10nUnresolved.size} indicator id(s) not in the registry: ${[...l10nUnresolved].slice(0, 6).join(", ")}` : "") +
  ".",
);
