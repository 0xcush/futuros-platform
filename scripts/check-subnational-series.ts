/**
 * check-subnational-series.ts — honesty gate for the subnational temporal layer.
 *
 * Verifies, deterministically and exhaustively, that the subnational series and
 * convergence artifacts contain ONLY real GDL observations — no fabricated,
 * rounded-away, or interpolated values. It re-parses the GDL source CSV and
 * asserts that EVERY state_series point and EVERY embedded region trajectory
 * matches the source value (to the index→0–100 rounding), that years are a
 * subset of GDL's actual years (no imputation), that citations are well-formed
 * and deep-link into the GDL SHDI database, and that province slugs resolve to real cells.
 *
 * Non-zero exit on any violation. Run: bun run scripts/check-subnational-series.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadGdlShdiCsv } from "./sources/gdl-shdi";
import { checkAdm1Deltas } from "./check-adm1-deltas";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SERIES_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1-series");
const CONV_DIR = path.join(ROOT, "public", "data", "subnational-convergence");
const GENDER_DIR = path.join(ROOT, "public", "data", "gender-gap");
const ADM1_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1");

const PARAM_COL: Record<string, string> = {
  "salud": "healthindex",
  "educacion": "edindex",
  "trabajo-economia": "incindex",
  "cohesion-social-inclusion": "shdi",
};

type Row = Record<string, string>;
function parseCsv(text: string): Row[] {
  const rows: string[][] = [];
  let field = "", row: string[] = [], inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; } else field += c; }
    else if (c === '"') inQ = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c === "\r") { /* */ }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const h = rows[0];
  return rows.slice(1).filter((r) => r.length > 1).map((r) => { const o: Row = {}; h.forEach((k, i) => (o[k] = r[i] ?? "")); return o; });
}
const idx100 = (n: number) => Math.round(n * 1000) / 10;

const loadCsv = loadGdlShdiCsv;

/** Citations must deep-link into the GDL SHDI database (any ungated view). */
const isGdlUrl = (u: unknown) =>
  typeof u === "string" && /^https:\/\/globaldatalab\.org\/shdi\//.test(u);

async function main() {
  const errors: string[] = [];
  const warn = (s: string) => errors.push(s);

  // ── ADM1 delta-sign gate ──
  // Runs first and needs no network: a stored delta_vs_country_pct may never
  // disagree in sign with the recomputed delta (effectiveDelta) or with the
  // observation it describes (state_value - national_value). This is the
  // regression gate for the negative-anchor inversion fixed by
  // scripts/fix-adm1-negative-anchor-deltas.ts. See scripts/check-adm1-deltas.ts.
  const deltaReport = await checkAdm1Deltas();
  for (const e of deltaReport.errors) warn(e);

  const rows = parseCsv(await loadCsv());
  // lookup: iso|region|year|col -> idx100 value ; and subnat year set per iso
  const val = new Map<string, number>();
  const k = (iso: string, region: string, year: number, col: string) => `${iso}|${region}|${year}|${col}`;
  const sgdi = new Map<string, number>(); // iso|region|year -> sgdi (raw ratio)
  for (const r of rows) {
    const iso = (r.isocode3 || "").toUpperCase();
    const region = r.level === "National" ? "__NAT__" : r.region;
    const year = Number(r.year);
    for (const col of new Set(Object.values(PARAM_COL))) {
      const v = Number(r[col]);
      if (Number.isFinite(v)) val.set(k(iso, region, year, col), idx100(v));
    }
    const g = (r.sgdi ?? "").trim();
    if (g !== "" && Number.isFinite(Number(g))) sgdi.set(`${iso}|${region}|${year}`, Math.round(Number(g) * 1000) / 1000);
  }

  const platformCells = new Set(
    (await fs.readdir(ADM1_DIR).catch(() => [] as string[])).filter((f) => f.endsWith(".json")),
  );

  // ── series files ──
  let seriesFiles: string[] = [];
  try { seriesFiles = (await fs.readdir(SERIES_DIR)).filter((f) => f.endsWith(".json")); }
  catch { warn(`series dir missing: ${SERIES_DIR}`); }

  let seriesPoints = 0;
  for (const f of seriesFiles) {
    const d = JSON.parse(await fs.readFile(path.join(SERIES_DIR, f), "utf8"));
    const col = PARAM_COL[d.parameter];
    if (!col) { warn(`${f}: unknown parameter ${d.parameter}`); continue; }
    if (!isGdlUrl(d.source_url)) warn(`${f}: source_url not a GDL SHDI URL`);
    if (!/^gdl-[a-z]+-[a-z]{3}-/.test(d.citation_id || "")) warn(`${f}: malformed citation_id ${d.citation_id}`);
    // province slug must resolve to a real platform cell
    if (!platformCells.has(`${d.parameter}__${d.geography_iso}__${d.state_slug}.json`))
      warn(`${f}: slug ${d.state_slug} has no platform cell`);
    // every state_series point must equal the GDL source value for that (region,year)
    for (const pt of d.state_series ?? []) {
      const expect = val.get(k(d.geography_iso, d.state_name, pt.year, col));
      seriesPoints++;
      if (expect == null) warn(`${f}: year ${pt.year} not in GDL (imputed?)`);
      else if (Math.abs(expect - pt.value) > 0.05) warn(`${f}: ${pt.year} value ${pt.value} != GDL ${expect}`);
    }
  }

  // ── convergence records ──
  let convFiles: string[] = [];
  try { convFiles = (await fs.readdir(CONV_DIR)).filter((f) => f.endsWith(".json") && f !== "_index.json"); }
  catch { warn(`conv dir missing: ${CONV_DIR}`); }

  let trajPoints = 0;
  // "no-concluyente" = the R²/p gate in scripts/lib/ols.ts rejected a
  // directional claim (β), or dispersion sits below the source's rounding (σ).
  const VERDICTS = new Set(["convergencia", "divergencia", "estable", "sin-señal", "sin datos", "muestra-insuficiente", "no-concluyente"]);
  for (const f of convFiles) {
    const d = JSON.parse(await fs.readFile(path.join(CONV_DIR, f), "utf8"));
    const col = PARAM_COL[d.parameter];
    if (!col) { warn(`${f}: unknown parameter`); continue; }
    if (!isGdlUrl(d.source_url)) warn(`${f}: source_url not a GDL SHDI URL`);
    if (!["province", "macro-region"].includes(d.granularity)) warn(`${f}: bad granularity ${d.granularity}`);
    if (!VERDICTS.has(d.sigma?.verdict)) warn(`${f}: bad sigma verdict ${d.sigma?.verdict}`);
    if (!VERDICTS.has(d.beta?.verdict)) warn(`${f}: bad beta verdict ${d.beta?.verdict}`);
    // every region trajectory point must equal GDL
    for (const reg of d.regions ?? []) {
      for (const pt of reg.traj ?? []) {
        const expect = val.get(k(d.geography_iso, reg.region, pt.year, col));
        trajPoints++;
        if (expect == null) warn(`${f}: ${reg.region} ${pt.year} not in GDL (imputed?)`);
        else if (Math.abs(expect - pt.value) > 0.05) warn(`${f}: ${reg.region} ${pt.year} ${pt.value} != GDL ${expect}`);
      }
    }
  }

  // ── gender records ──
  let genderFiles: string[] = [];
  try { genderFiles = (await fs.readdir(GENDER_DIR)).filter((f) => f.endsWith(".json") && f !== "_index.json"); }
  catch { /* optional layer */ }
  let gdiPoints = 0;
  for (const f of genderFiles) {
    const d = JSON.parse(await fs.readFile(path.join(GENDER_DIR, f), "utf8"));
    if (!isGdlUrl(d.source_url)) warn(`gender/${f}: source_url not a GDL SHDI URL`);
    if (!/^gdl-sgdi-[a-z]{3}$/.test(d.citation_id || "")) warn(`gender/${f}: malformed citation_id ${d.citation_id}`);
    for (const reg of d.regions ?? []) {
      for (const pt of reg.traj ?? []) {
        const expect = sgdi.get(`${d.geography_iso}|${reg.region}|${pt.year}`);
        gdiPoints++;
        if (expect == null) warn(`gender/${f}: ${reg.region} ${pt.year} sgdi not in GDL`);
        else if (Math.abs(expect - pt.gdi) > 0.0015) warn(`gender/${f}: ${reg.region} ${pt.year} GDI ${pt.gdi} != GDL ${expect}`);
      }
    }
  }

  // ── regional (cross-country) records ──
  const REG_DIR = path.join(ROOT, "public", "data", "regional-convergence");
  let regFiles: string[] = [];
  try { regFiles = (await fs.readdir(REG_DIR)).filter((f) => f.endsWith(".json") && f !== "_index.json"); }
  catch { /* optional layer */ }
  let regPoints = 0;
  for (const f of regFiles) {
    const d = JSON.parse(await fs.readFile(path.join(REG_DIR, f), "utf8"));
    const col = PARAM_COL[d.parameter];
    if (!col) { warn(`regional/${f}: unknown parameter`); continue; }
    if (!isGdlUrl(d.source_url)) warn(`regional/${f}: source_url not a GDL SHDI URL`);
    if (!/^gdl-[a-z]+-latam$/.test(d.citation_id || "")) warn(`regional/${f}: malformed citation_id ${d.citation_id}`);
    for (const c of d.countries ?? []) {
      for (const pt of c.traj ?? []) {
        const expect = val.get(k(c.iso, "__NAT__", pt.year, col));
        regPoints++;
        if (expect == null) warn(`regional/${f}: ${c.iso} ${pt.year} not in GDL national`);
        else if (Math.abs(expect - pt.value) > 0.05) warn(`regional/${f}: ${c.iso} ${pt.year} ${pt.value} != GDL ${expect}`);
      }
    }
  }

  console.log(`[check-subnational] verified ${deltaReport.cells} ADM1 delta cells (${deltaReport.negativeAnchors} negative anchors), ${seriesFiles.length} series files (${seriesPoints} points), ${convFiles.length} convergence records (${trajPoints} trajectory points), ${genderFiles.length} gender records (${gdiPoints} GDI points), ${regFiles.length} regional records (${regPoints} country points) against GDL source.`);
  if (errors.length) {
    console.error(`\n✗ check-subnational: ${errors.length} violation(s):`);
    for (const e of errors.slice(0, 40)) console.error("  - " + e);
    if (errors.length > 40) console.error(`  …and ${errors.length - 40} more`);
    process.exit(1);
  }
  console.log("✓ check-subnational: every value traces to a real GDL observation. No imputation.");
}

main().catch((e) => { console.error("[check-subnational] fatal:", e); process.exit(1); });
