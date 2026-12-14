/**
 * ingest-adm1-gdl.ts — fill subnational (ADM1) cells with REAL data from the
 * Global Data Lab Subnational HDI (UNDP methodology), the only open all-LATAM
 * source of ADM1 human-development indicators.
 *
 * Source: SHDI v10.2 (published 13-May-2026, data 1990–2023), harvested from
 * GDL's ungated per-indicator table views — see scripts/sources/gdl-shdi.ts,
 * which documents why the bulk CSV (login-gated) and the old Zenodo v8.3
 * mirror are no longer used.
 *
 * TWO outputs, both honest, both keyed by the DRAWER slug
 * (= slugify(state name in src/data/adm1-units.ts), the exact path
 * StateDetailDrawer fetches — NOT the legacy cache filename, which for some
 * states was built from a divergent name source and is an unread orphan):
 *
 *  1. Per-pillar cells  public/data/parameter-cache-adm1/<param>__<ISO>__<slug>.json
 *     GDL sub-index → Futuros pillar (each measures that dimension directly):
 *       salud                     ← healthindex
 *       educacion                 ← edindex
 *       trabajo-economia          ← incindex
 *       cohesion-social-inclusion ← shdi (overall human-development composite)
 *
 *  2. Universal-indicator overlay  public/data/parameter-cache-adm1-universal/<ISO>__<slug>.json
 *     Real subnational life expectancy (lifexp), GNI per capita PPP
 *     (= e^lgnic) and expected years of schooling (esch). The drawer overlays
 *     these onto its top "Indicadores universales" block so the [SIMULATED]
 *     flag stops firing for them.
 *
 * MATCHING (scripts/adm1-region-map.json): a GDL region maps to one-or-more
 * platform departments. fan-out 1 = a true ADM1 match → coverage "primary" /
 * confidence "high". fan-out >1 = a coarser GDL aggregate whose single real
 * value is SHARED across its constituent departments → coverage "partial" /
 * confidence "medium", disclosed as 'región GDL X (incl. …)'. GDL regions whose
 * default slug already equals a drawer slug need no map entry. Departments with
 * no honest GDL mapping stay synthetic — never half-matched, never faked.
 *
 * ZERO-VARIANCE GUARD: when every matched GDL subnational value for a
 * country×indicator is identical (national broadcast / no real ADM1 variance),
 * emit coverage "partial" / confidence "medium" with `national_broadcast: true`
 * instead of "primary"/"high", even when fan-out === 1.
 *
 * GUARD: a cell already carrying coverage "official" (e.g. IBGE Contas
 * Regionais for BRA trabajo-economia) is NEVER downgraded to a GDL index — the
 * national-statistics-office value always wins.
 *
 * Idempotent. Usage: bun run scripts/ingest-adm1-gdl.ts [--dry-run] [--only=CUB,PAN]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv } from "./sources/lib";
import { ADM1_BY_ISO3 } from "../src/data/adm1-units";
import {
  GDL_SOURCE, GDL_URL, GDL_VERSION, gdlNum, gdlTableUrl, loadGdlShdiCsv,
} from "./sources/gdl-shdi";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ADM1_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1");
const UNIV_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1-universal");
const MAP_PATH = path.join(__dirname, "adm1-region-map.json");


const ISO3 = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
  "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
  "SLV", "SUR", "TTO", "URY", "VEN",
];

/** GDL column → pillar slug + a Spanish label for the metric. All up-good. */
const PILLAR_INDEX: Record<string, { col: string; label_es: string }> = {
  "salud": { col: "healthindex", label_es: "Índice de salud subnacional (IDH-S, GDL/PNUD)" },
  "educacion": { col: "edindex", label_es: "Índice de educación subnacional (IDH-S, GDL/PNUD)" },
  "trabajo-economia": { col: "incindex", label_es: "Índice de ingreso subnacional (IDH-S, GDL/PNUD)" },
  "cohesion-social-inclusion": { col: "shdi", label_es: "IDH subnacional (IDH-S, GDL/PNUD)" },
};

// EXACT drawer slugify (mirror of StateDetailDrawer.tsx — keep in lockstep).
function slugify(s: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’‘]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const DRY = process.argv.includes("--dry-run");
const onlyArg = process.argv.find((a) => a.startsWith("--only="));
const ONLY = onlyArg
  ? new Set(onlyArg.slice("--only=".length).split(",").map((s) => s.trim().toUpperCase()))
  : null;

/** True when ≥2 finite positive values are all equal (national broadcast). */
export function isZeroVariance(values: number[]): boolean {
  const vals = values.filter((v) => Number.isFinite(v) && v > 0);
  return vals.length >= 2 && vals.every((v) => v === vals[0]);
}

interface Plan {
  iso: string;
  slug: string;        // drawer slug (target department)
  name: string;        // canonical department name
  region: string;      // GDL region name
  regionSlug: string;  // slug of the GDL region (used in citation ids)
  fanOut: number;      // # departments this GDL region maps to
  siblings: string[];  // canonical names of all departments in the fan-out
  row: Record<string, string>;
}

async function main() {
  console.log(`[adm1-gdl] loading GDL Subnational HDI v${GDL_VERSION}…`);
  const csv = await loadGdlShdiCsv();
  if (!csv) {
    console.error("[adm1-gdl] load failed — aborting (no cells touched).");
    process.exit(1);
  }
  const rows = parseCsv(csv);
  console.log(`[adm1-gdl] parsed ${rows.length} rows`);

  const regionMap: Record<string, Record<string, string[]>> = JSON.parse(
    await fs.readFile(MAP_PATH, "utf8"),
  );

  // Index GDL rows by ISO3.
  const byIso = new Map<string, Record<string, string>[]>();
  for (const r of rows) {
    const iso = String(r.isocode3 || "").toUpperCase();
    if (!ISO3.includes(iso)) continue;
    (byIso.get(iso) ?? byIso.set(iso, []).get(iso)!).push(r);
  }

  if (!DRY) await fs.mkdir(UNIV_DIR, { recursive: true });

  let pillarCells = 0, pillarSkippedOfficial = 0, univFiles = 0;
  const perCountry: Record<string, { primary: number; partial: number; year: string }> = {};

  for (const iso of ISO3) {
    if (ONLY && !ONLY.has(iso)) {
      perCountry[iso] = { primary: 0, partial: 0, year: "—" };
      continue;
    }
    const isoRows = byIso.get(iso) ?? [];
    const units = ADM1_BY_ISO3[iso] ?? [];
    const slugToName = new Map(units.map((u) => [slugify(u.name), u.name]));
    const unitSlugs = new Set(slugToName.keys());
    perCountry[iso] = { primary: 0, partial: 0, year: "—" };
    if (!isoRows.length || !units.length) continue;

    // Latest year that has BOTH a national row and ≥1 subnational row.
    const years = [...new Set(isoRows.map((r) => r.year))].sort();
    let year = "";
    let national: Record<string, string> | undefined;
    let subnats: Record<string, string>[] = [];
    for (const y of years.reverse()) {
      const yr = isoRows.filter((r) => r.year === y);
      const nat = yr.find((r) => r.level === "National");
      const sub = yr.filter((r) => r.level === "Subnat");
      if (nat && sub.length) { year = y; national = nat; subnats = sub; break; }
    }
    if (!national || !subnats.length) continue;
    perCountry[iso].year = year;

    const cfg = regionMap[iso] ?? {};

    // Build the fan-out plan: GDL region → its valid drawer-slug targets.
    const plans: Plan[] = [];
    for (const sub of subnats) {
      const region = sub.region;
      const targets = cfg[region] ?? [slugify(region)];
      const valid = targets.filter((t) => unitSlugs.has(t));
      if (!valid.length) continue;
      const siblings = valid.map((t) => slugToName.get(t)!);
      for (const t of valid) {
        plans.push({
          iso, slug: t, name: slugToName.get(t)!, region,
          regionSlug: slugify(region), fanOut: valid.length, siblings, row: sub,
        });
      }
    }

    // Per-indicator zero-variance: all matched GDL subnat values identical.
    const zeroVarByCol = new Map<string, boolean>();
    for (const col of [
      ...Object.values(PILLAR_INDEX).map((p) => p.col),
      "lifexp", "esch", "lgnic",
    ]) {
      const vals = plans
        .map((p) => gdlNum(p.row[col]))
        .filter((v) => Number.isFinite(v) && v > 0);
      zeroVarByCol.set(col, vals.length >= 2 && vals.every((v) => v === vals[0]));
    }

    // 1) Per-pillar cells.
    for (const p of plans) {
      for (const [param, { col, label_es }] of Object.entries(PILLAR_INDEX)) {
        const natRaw = gdlNum(national[col]);
        const subRaw = gdlNum(p.row[col]);
        if (!Number.isFinite(natRaw) || !Number.isFinite(subRaw) || natRaw <= 0) continue;

        const broadcast = zeroVarByCol.get(col) === true;
        const coverage = p.fanOut === 1 && !broadcast ? "primary" : "partial";
        const confidence = p.fanOut === 1 && !broadcast ? "high" : "medium";

        const cellPath = path.join(ADM1_DIR, `${param}__${iso}__${p.slug}.json`);
        // Guard: never downgrade a national-statistics-office (official) cell.
        let existing: any = null;
        try { existing = JSON.parse(await fs.readFile(cellPath, "utf8")); } catch { /* none */ }
        if (existing?.coverage === "official") { pillarSkippedOfficial++; continue; }

        const natVal = Math.round(natRaw * 1000) / 10;   // 0–1 index → 0–100, 1dp
        const stateVal = Math.round(subRaw * 1000) / 10;
        let region_note: string;
        if (broadcast) {
          region_note =
            `${label_es}, ${p.name} ${year}. GDL SHDI v${GDL_VERSION} publica el mismo valor en todas las unidades subnacionales de ${iso} (sin varianza ADM1) — cobertura «partial» / national-broadcast, no «primary». Fuente: ${GDL_SOURCE}.`;
        } else if (p.fanOut === 1) {
          region_note =
            `${label_es}, ${p.name} ${year}. Fuente: ${GDL_SOURCE}. Reemplaza el valor sintético previo.`;
        } else {
          region_note =
            `${label_es}. Valor del nivel regional GDL «${p.region}» (incluye ${p.siblings.join(", ")}), ${year} — compartido entre sus departamentos por falta de granularidad ADM1 abierta. Fuente: ${GDL_SOURCE}. Reemplaza el valor sintético previo.`;
        }

        const cell = {
          parameter: param,
          geography_iso: iso,
          state_id: `state:adm1-${iso.toLowerCase()}-${p.slug}`,
          state_name: p.name,
          state_slug: p.slug,
          national_value: natVal,
          national_unit: "índice 0–100",
          state_value: stateVal,
          state_value_display: `${stateVal.toFixed(1).replace(".", ",")} índice`,
          delta_vs_country_pct: natVal ? Math.round(((stateVal - natVal) / natVal) * 1000) / 10 : 0,
          good_direction: "up",
          coverage,
          confidence,
          generated_at: GEN_AT,
          vintage_year: Number(year),
          citation_id: `gdl-${col}-${iso.toLowerCase()}-${p.regionSlug}-${year}`,
          metric_label_es: label_es,
          notes_es: region_note,
          provenance: "cited",
          // Deep-link to the exact GDL table (this indicator, this country).
          source_url: gdlTableUrl(col, iso),
          source_version: `SHDI v${GDL_VERSION}`,
          ...(p.fanOut > 1 ? { gdl_region: p.region } : {}),
          ...(broadcast ? { national_broadcast: true } : {}),
        };
        if (!DRY) await fs.writeFile(cellPath, JSON.stringify(cell, null, 2) + "\n");
        pillarCells++;
        if (coverage === "primary") perCountry[iso].primary++; else perCountry[iso].partial++;
      }
    }

    // 2) Universal-indicator overlay (one file per target department).
    const lifeBroadcast = zeroVarByCol.get("lifexp") === true;
    for (const p of plans) {
      const coverage = p.fanOut === 1 && !lifeBroadcast ? "primary" : "partial";
      const lifexp = gdlNum(p.row.lifexp);
      const esch = gdlNum(p.row.esch);
      const lgnic = gdlNum(p.row.lgnic);
      const indicators: Record<
        string,
        { value: number; unit: string; citation_id: string; source_url: string }
      > = {};
      if (Number.isFinite(lifexp) && lifexp > 0) {
        indicators.life = {
          value: Math.round(lifexp * 10) / 10, unit: "años",
          citation_id: `gdl-lifexp-${iso.toLowerCase()}-${p.regionSlug}-${year}`,
          source_url: gdlTableUrl("lifexp", iso),
        };
      }
      if (Number.isFinite(lgnic) && lgnic > 0) {
        indicators.gni_pc = {
          value: Math.round(Math.exp(lgnic)), unit: "USD PPA",
          citation_id: `gdl-gnic-${iso.toLowerCase()}-${p.regionSlug}-${year}`,
          source_url: gdlTableUrl("lgnic", iso),
        };
      }
      if (Number.isFinite(esch) && esch > 0) {
        indicators.esch = {
          value: Math.round(esch * 10) / 10, unit: "años",
          citation_id: `gdl-esch-${iso.toLowerCase()}-${p.regionSlug}-${year}`,
          source_url: gdlTableUrl("esch", iso),
        };
      }
      if (!Object.keys(indicators).length) continue;

      let note_es: string;
      if (lifeBroadcast) {
        note_es =
          `Indicadores GDL para ${p.name}, ${year}. GDL SHDI v${GDL_VERSION} publica el mismo valor de esperanza de vida en todas las unidades subnacionales de ${iso} (national-broadcast / sin varianza ADM1) — cobertura «partial». INB en PPA internacional.`;
      } else if (p.fanOut === 1) {
        note_es =
          `Indicadores subnacionales GDL para ${p.name}, ${year} (IDH-S GDL/PNUD, metodología PNUD). Esperanza de vida, INB per cápita (PPA) y años esperados de escolaridad reales; reemplazan la estimación sintética. INB en PPA internacional.`;
      } else {
        note_es =
          `Indicadores del nivel regional GDL «${p.region}» (incluye ${p.siblings.join(", ")}), ${year} — compartidos entre sus departamentos por falta de granularidad ADM1 abierta. IDH-S GDL/PNUD (metodología PNUD). INB en PPA internacional.`;
      }

      const overlay = {
        iso3: iso,
        state_slug: p.slug,
        state_name: p.name,
        gdl_region: p.region,
        gdl_year: year,
        coverage,
        source: "GDL",
        source_url: GDL_URL,
        source_version: `SHDI v${GDL_VERSION}`,
        indicators,
        note_es,
        ...(lifeBroadcast ? { national_broadcast: true } : {}),
      };
      const outPath = path.join(UNIV_DIR, `${iso}__${p.slug}.json`);
      if (!DRY) await fs.writeFile(outPath, JSON.stringify(overlay, null, 2) + "\n");
      univFiles++;
    }
  }

  console.log(`\n[adm1-gdl] ${DRY ? "(DRY) " : ""}pillar cells written ${pillarCells} (skipped ${pillarSkippedOfficial} official), universal overlays ${univFiles}`);
  console.log("[adm1-gdl] per-country (primary/partial pillar cells @ year):");
  for (const iso of ISO3) {
    const p = perCountry[iso];
    console.log(`  ${iso}: ${p.primary}+${p.partial} @ ${p.year}`);
  }
}

// Single timestamp for the whole run (deterministic-ish provenance stamp).
const GEN_AT = new Date().toISOString();

if (import.meta.main) {
  main().catch((e) => { console.error("[adm1-gdl] fatal:", e); process.exit(1); });
}