/**
 * check-adm1-coverage.ts — the honesty gate for the subnational (ADM1) layer.
 *
 * Why this exists
 * ---------------
 * Project memory said "432 of 456 ADM1 units carry real data". That number is
 * true only of the GDL *universal overlay* (life expectancy / GNI pc / expected
 * schooling). At eje level the truth measured on 2026-08-13 was very different:
 * no ADM1 unit anywhere carried more than 5 of the 10 ejes on a real
 * measurement, five ejes were 100% modelled across every unit, and 26 units
 * had their six non-GDL cells written under slugs the app can never request.
 * Nothing detected any of that, so it drifted silently for months.
 *
 * What it checks — all of it recomputed from the files, never from a manifest:
 *   R1  every cell resolves to a unit in `src/data/adm1-units.ts` (no orphan
 *       slugs — the class that 404'd Rio de Janeiro, CDMX, Bogotá D.C. and
 *       Santiago on six ejes each);
 *   R2  every (unit × eje) pair has a cell, or is on the declared-gap list;
 *   R3  every cell carries `vintage_year` (the year used to live only
 *       inside `citation_id`);
 *   R4  every cell carries a `coverage` from the canonical five-tier vocabulary
 *       and a `citation_id`;
 *   R5  a cell claiming a MEASURED tier (official/primary/partial) does not cite
 *       the national anchor of a modelled sibling — i.e. "real" means real;
 *   R6  the series and universal overlays key on canonical slugs too;
 *   R7  `_index.json` is not older than the newest cell it indexes, and its
 *       coverage claims match the recomputed tally.
 *
 * It also prints the coverage table — per eje and per country — so the honest
 * numbers are one command away instead of an archaeology exercise.
 *
 * Exit codes: 0 clean. With `--warn` (the prebuild mode) violations print and
 * exit 0 as long as they stay at or below the recorded RATCHET; a NEW class of
 * violation, or a count above the ratchet, still fails. Without `--warn` any
 * violation fails. `--write-index` regenerates `_index.json` from this same
 * tally, which is what `bake-subnational.ts` calls so the two can never
 * disagree.
 *
 * Run: bun run scripts/check-adm1-coverage.ts [--warn] [--write-index] [--json]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ADM1_BY_ISO3 } from "../src/data/adm1-units";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CELL_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1");
const UNIV_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1-universal");
const SERIES_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1-series");

/** Canonical eje order — mirrors ADM1_PARAM_SLUGS in src/lib/state-adm1.ts. */
const EJES = [
  "salud",
  "educacion",
  "trabajo-economia",
  "seguridad",
  "justicia-estado-derecho",
  "medio-ambiente-clima",
  "infraestructura",
  "innovacion-soberania-tecnologica",
  "cohesion-social-inclusion",
  "gobernanza-democratica",
] as const;

/**
 * The five coverage tiers, in decreasing strength. Only the first three are
 * MEASURED — `isRealRow()` in src/lib/state-adm1.ts must agree with this set,
 * and R5 below checks that it does in effect.
 *
 *   official  — the unit's own statistics office / administrative record
 *               (INEGI homicide by state, IBGE population by state)
 *   primary   — a unit-level observation from an international dataset
 *               (Global Data Lab SHDI at ADM1 granularity)
 *   partial   — a real measurement published at a COARSER geography and shared
 *               across the units inside it (a GDL macro-region). Real, but not
 *               unit-specific; the UI marks it "·reg".
 *   anchored  — a hand-authored directional anchor around the national value.
 *               Expert judgement, not a measurement: it reuses the NATIONAL
 *               citation. Modelled.
 *   synthetic — deterministic offset around the national anchor. Modelled.
 */
const TIERS = ["official", "primary", "partial", "anchored", "synthetic"] as const;
type Tier = (typeof TIERS)[number];
const MEASURED: ReadonlySet<string> = new Set<Tier>(["official", "primary", "partial"]);

/**
 * Declared gaps — (unit, eje) pairs we knowingly do NOT publish, with the
 * reason. A declared gap is worth more than an invented number, but it must be
 * declared HERE so it shows up in the report instead of looking like an
 * accident. Shrink this list; never grow it without a reason a reader would
 * accept.
 */
const DECLARED_GAPS: Record<string, string> = {
  // Entre Ríos is absent from the geoBoundaries ADM1 2024 extract this repo was
  // built from (public/atlas/adm1-shapes/ARG.json ships 23 of Argentina's 24
  // provinces), so it never entered the modelled baseline and has no clickable
  // polygon either. Its four GDL cells exist because GDL is keyed on its own
  // region roster. Closing this needs a re-pull of the source geojson, not a
  // fabricated outline.
  "ARG__entre-rios": "no polygon in the geoBoundaries ADM1 2024 extract; six non-GDL ejes never generated",
};

/**
 * Ratchet for `--warn` mode: the violation counts recorded when this gate
 * shipped (2026-08-13, after the re-key and the vintage backfill).
 * Every number here must go DOWN over time. A count above its entry, or a
 * violation class absent from this table, fails the build even in warn mode —
 * otherwise the gate would be decorative.
 */
const RATCHET: Record<string, number> = {
  orphan_slug: 0,
  missing_cell: 6, // the six declared Entre Ríos ejes
  no_vintage: 0,
  bad_coverage: 0,
  no_citation: 0,
  measured_cites_national_anchor: 0,
  orphan_series: 0,
  orphan_universal: 0,
  stale_index: 0,
};

const slugifyState = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['‘’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

interface Cell {
  parameter?: string;
  geography_iso?: string;
  state_slug?: string;
  state_name?: string;
  coverage?: string;
  confidence?: string;
  citation_id?: string;
  vintage_year?: number;
  generated_at?: string;
}

interface Unit {
  iso3: string;
  code: string;
  name: string;
  slug: string;
  key: string;
}

function canonicalUnits(): Unit[] {
  const out: Unit[] = [];
  for (const [iso3, units] of Object.entries(ADM1_BY_ISO3)) {
    for (const u of units) {
      const slug = slugifyState(u.name);
      out.push({ iso3, code: u.code, name: u.name, slug, key: `${iso3}__${slug}` });
    }
  }
  return out;
}

async function readJsonDir<T>(dir: string): Promise<Array<{ file: string; data: T }>> {
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  const out: Array<{ file: string; data: T }> = [];
  for (const f of names) {
    if (!f.endsWith(".json") || f.startsWith("_")) continue;
    out.push({ file: f, data: JSON.parse(await fs.readFile(path.join(dir, f), "utf8")) as T });
  }
  return out;
}

/** `<param>__<ISO>__<slug>.json` → its parts. */
function parseName(file: string): { param: string; iso: string; slug: string } | null {
  const parts = file.replace(/\.json$/, "").split("__");
  if (parts.length < 3) return null;
  return { param: parts[0], iso: parts[1], slug: parts.slice(2).join("__") };
}

export interface Adm1CoverageReport {
  generated_at: string;
  source: string;
  units_total: number;
  ejes: number;
  cells_total: number;
  /** Per eje: how many of the 456 units carry each tier. */
  by_eje: Array<{
    eje: string;
    cells: number;
    official: number;
    primary: number;
    partial: number;
    anchored: number;
    synthetic: number;
    measured: number;
    absent: number;
  }>;
  /** Per country: units, cells, and how many cells are measured. */
  by_country: Array<{ iso3: string; units: number; cells: number; measured: number }>;
  /** How many units carry N measured ejes, N = 0..10. */
  units_by_measured_ejes: number[];
  /** The headline honesty numbers. */
  max_measured_ejes_on_any_unit: number;
  ejes_fully_modelled: string[];
  vintage_histogram: Record<string, number>;
  declared_gaps: Array<{ unit: string; reason: string; ejes: string[] }>;
  violations: Record<string, number>;
}

/** Recompute the whole picture from the files on disk. */
export async function computeAdm1Coverage(): Promise<{
  report: Adm1CoverageReport;
  problems: Record<string, string[]>;
}> {
  const units = canonicalUnits();
  const unitByKey = new Map(units.map((u) => [u.key, u]));
  const problems: Record<string, string[]> = {};
  const add = (kind: string, msg: string) => {
    (problems[kind] ??= []).push(msg);
  };

  const cells = await readJsonDir<Cell>(CELL_DIR);
  const cellByKey = new Map<string, Cell>(); // `${iso}__${slug}|${param}`
  const vintage: Record<string, number> = {};
  let newestCell = "";

  for (const { file, data } of cells) {
    const n = parseName(file);
    if (!n) {
      add("orphan_slug", `${file}: not <param>__<ISO>__<slug>.json`);
      continue;
    }
    const key = `${n.iso}__${n.slug}`;
    if (!unitByKey.has(key)) {
      add("orphan_slug", `${file}: slug "${n.slug}" is not an ADM1 unit of ${n.iso}`);
      continue;
    }
    cellByKey.set(`${key}|${n.param}`, data);
    if (!data.vintage_year || !Number.isFinite(data.vintage_year)) add("no_vintage", file);
    else vintage[String(data.vintage_year)] = (vintage[String(data.vintage_year)] ?? 0) + 1;
    if (!data.coverage || !TIERS.includes(data.coverage as Tier)) add("bad_coverage", `${file}: coverage="${data.coverage ?? ""}"`);
    if (!data.citation_id) add("no_citation", file);
    if (data.generated_at && data.generated_at > newestCell) newestCell = data.generated_at;
  }

  // R5 — a MEASURED cell must not reuse a national anchor citation. The tell is
  // a citation id that a modelled sibling in the same (iso, eje) also carries:
  // a national code cannot be the record for one state's own measurement.
  const nationalCites = new Map<string, Set<string>>(); // `${iso}|${param}` → cites used by modelled cells
  for (const [k, c] of cellByKey) {
    const [unitKey, param] = k.split("|");
    const iso = unitKey.split("__")[0];
    if (!MEASURED.has(c.coverage ?? "") && c.citation_id) {
      (nationalCites.get(`${iso}|${param}`) ?? nationalCites.set(`${iso}|${param}`, new Set()).get(`${iso}|${param}`)!).add(c.citation_id);
    }
  }
  for (const [k, c] of cellByKey) {
    const [unitKey, param] = k.split("|");
    const iso = unitKey.split("__")[0];
    if (MEASURED.has(c.coverage ?? "") && c.citation_id && nationalCites.get(`${iso}|${param}`)?.has(c.citation_id)) {
      add("measured_cites_national_anchor", `${param}__${unitKey}: coverage="${c.coverage}" but cites "${c.citation_id}", the national anchor used by modelled cells`);
    }
  }

  // R2 — completeness, minus the declared gaps.
  const gapEjes: Record<string, string[]> = {};
  for (const u of units) {
    for (const eje of EJES) {
      if (cellByKey.has(`${u.key}|${eje}`)) continue;
      if (DECLARED_GAPS[u.key]) (gapEjes[u.key] ??= []).push(eje);
      else add("missing_cell", `${eje}__${u.key}`);
    }
  }
  // Declared gaps still count as violations so the ratchet can shrink them;
  // they are simply grouped and explained rather than reported as surprises.
  for (const [unit, ejes] of Object.entries(gapEjes)) {
    for (const eje of ejes) add("missing_cell", `${eje}__${unit} (declared: ${DECLARED_GAPS[unit]})`);
  }

  // R6 — series + universal overlays key on canonical slugs.
  for (const { file } of await readJsonDir<unknown>(SERIES_DIR)) {
    const n = parseName(file);
    if (!n || !unitByKey.has(`${n.iso}__${n.slug}`)) add("orphan_series", file);
  }
  for (const { file } of await readJsonDir<unknown>(UNIV_DIR)) {
    const parts = file.replace(/\.json$/, "").split("__");
    if (parts.length < 2 || !unitByKey.has(`${parts[0]}__${parts.slice(1).join("__")}`)) add("orphan_universal", file);
  }

  /* ── the tally ──────────────────────────────────────────────────────── */
  const by_eje = EJES.map((eje) => {
    const row = { eje, cells: 0, official: 0, primary: 0, partial: 0, anchored: 0, synthetic: 0, measured: 0, absent: 0 };
    for (const u of units) {
      const c = cellByKey.get(`${u.key}|${eje}`);
      if (!c) {
        row.absent++;
        continue;
      }
      row.cells++;
      const tier = (c.coverage ?? "synthetic") as Tier;
      if (TIERS.includes(tier)) row[tier]++;
      if (MEASURED.has(tier)) row.measured++;
    }
    return row;
  });

  const by_country = Object.keys(ADM1_BY_ISO3)
    .sort()
    .map((iso3) => {
      const us = units.filter((u) => u.iso3 === iso3);
      let cellCount = 0;
      let measured = 0;
      for (const u of us) {
        for (const eje of EJES) {
          const c = cellByKey.get(`${u.key}|${eje}`);
          if (!c) continue;
          cellCount++;
          if (MEASURED.has(c.coverage ?? "")) measured++;
        }
      }
      return { iso3, units: us.length, cells: cellCount, measured };
    });

  const units_by_measured_ejes = new Array(EJES.length + 1).fill(0) as number[];
  let max_measured = 0;
  for (const u of units) {
    let n = 0;
    for (const eje of EJES) if (MEASURED.has(cellByKey.get(`${u.key}|${eje}`)?.coverage ?? "")) n++;
    units_by_measured_ejes[n]++;
    if (n > max_measured) max_measured = n;
  }

  const report: Adm1CoverageReport = {
    generated_at: new Date().toISOString(),
    source: "scripts/check-adm1-coverage.ts: recomputed from public/data/parameter-cache-adm1/**",
    units_total: units.length,
    ejes: EJES.length,
    cells_total: cellByKey.size,
    by_eje,
    by_country,
    units_by_measured_ejes,
    max_measured_ejes_on_any_unit: max_measured,
    ejes_fully_modelled: by_eje.filter((r) => r.measured === 0).map((r) => r.eje),
    vintage_histogram: Object.fromEntries(Object.entries(vintage).sort(([a], [b]) => a.localeCompare(b))),
    declared_gaps: Object.entries(DECLARED_GAPS).map(([unit, reason]) => ({ unit, reason, ejes: gapEjes[unit] ?? [] })),
    violations: {},
  };

  // R7 — the index must not predate the cells it indexes.
  const idxRaw = await fs.readFile(path.join(CELL_DIR, "_index.json"), "utf8").catch(() => null);
  if (idxRaw) {
    const idx = JSON.parse(idxRaw) as { generated_at?: string; cells_total?: number };
    if (newestCell && idx.generated_at && idx.generated_at < newestCell) {
      add("stale_index", `_index.json generated_at=${idx.generated_at} predates the newest cell (${newestCell})`);
    }
    if (idx.cells_total != null && idx.cells_total !== cellByKey.size) {
      add("stale_index", `_index.json cells_total=${idx.cells_total} but ${cellByKey.size} cells resolve to a canonical unit`);
    }
  }

  report.violations = Object.fromEntries(Object.entries(problems).map(([k, v]) => [k, v.length]));
  return { report, problems };
}

/** Write `_index.json` from the recomputed tally. Returns the report. */
export async function writeAdm1Index(): Promise<Adm1CoverageReport> {
  const { report } = await computeAdm1Coverage();
  const idx = {
    generated_at: report.generated_at,
    source: report.source,
    note_es:
      "Cobertura real por eje, recalculada desde los ficheros. Las capas medidas (official/primary/partial) provienen de " +
      "INEGI, IBGE y Global Data Lab; «partial» es una medición publicada a una geografía más gruesa y compartida entre " +
      "sus unidades. «anchored» y «synthetic» son derivaciones del ancla nacional, no mediciones. " +
      "Este fichero es documentación de procedencia: ninguna superficie de la app lo lee.",
    countries: report.by_country.length,
    parameters: report.ejes,
    units_total: report.units_total,
    cells_total: report.cells_total,
    max_measured_ejes_on_any_unit: report.max_measured_ejes_on_any_unit,
    ejes_fully_modelled: report.ejes_fully_modelled,
    units_by_measured_ejes: report.units_by_measured_ejes,
    by_eje: report.by_eje,
    by_country: report.by_country,
    vintage_histogram: report.vintage_histogram,
    declared_gaps: report.declared_gaps,
  };
  await fs.writeFile(path.join(CELL_DIR, "_index.json"), JSON.stringify(idx, null, 2) + "\n");
  return report;
}

function pct(n: number, d: number): string {
  return d === 0 ? "—" : `${((n / d) * 100).toFixed(1)}%`;
}

async function main() {
  const warn = process.argv.includes("--warn");
  const asJson = process.argv.includes("--json");

  if (process.argv.includes("--write-index")) {
    const r = await writeAdm1Index();
    console.log(`[adm1-coverage] wrote _index.json · ${r.cells_total} cells / ${r.units_total} units`);
  }

  const { report, problems } = await computeAdm1Coverage();

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`\n[adm1-coverage] ${report.cells_total} cells · ${report.units_total} ADM1 units × ${report.ejes} ejes\n`);
    console.log("eje                                cells  offic  prim  part  anch  synth   MEASURED  absent");
    for (const r of report.by_eje) {
      console.log(
        `${r.eje.padEnd(34)}${String(r.cells).padStart(5)}${String(r.official).padStart(7)}${String(r.primary).padStart(6)}` +
          `${String(r.partial).padStart(6)}${String(r.anchored).padStart(6)}${String(r.synthetic).padStart(7)}` +
          `   ${String(r.measured).padStart(4)} ${pct(r.measured, report.units_total).padStart(6)}${String(r.absent).padStart(7)}`,
      );
    }
    console.log(
      `\nunits by number of MEASURED ejes (0…${report.ejes}): ${report.units_by_measured_ejes.join(" · ")}`,
    );
    console.log(`max measured ejes on any single unit: ${report.max_measured_ejes_on_any_unit} of ${report.ejes}`);
    if (report.ejes_fully_modelled.length) {
      console.log(`ejes with ZERO measured units: ${report.ejes_fully_modelled.join(", ")}`);
    }
    for (const g of report.declared_gaps) {
      console.log(`declared gap · ${g.unit}: ${g.ejes.length} ejes — ${g.reason}`);
    }
  }

  const kinds = Object.keys(problems);
  if (!kinds.length) {
    console.log("\n[adm1-coverage] OK — no violations.");
    return;
  }

  let fatal = false;
  console.log("");
  for (const kind of kinds.sort()) {
    const list = problems[kind];
    const allowed = RATCHET[kind];
    const over = allowed == null || list.length > allowed;
    if (over) fatal = true;
    console.log(`[adm1-coverage] ${over ? "FAIL" : "warn"} ${kind}: ${list.length}${allowed == null ? " (no ratchet entry — new violation class)" : ` (ratchet ${allowed})`}`);
    for (const m of list.slice(0, 12)) console.log(`    ${m}`);
    if (list.length > 12) console.log(`    … +${list.length - 12} more`);
  }

  if (fatal || !warn) {
    if (!fatal && !warn) {
      console.log("\n[adm1-coverage] violations present (all within ratchet); run with --warn to allow.");
    }
    process.exit(1);
  }
  console.log("\n[adm1-coverage] within ratchet — warn only.");
}

if (import.meta.main) {
  main().catch((e) => {
    console.error("[adm1-coverage] failed:", e);
    process.exit(1);
  });
}
