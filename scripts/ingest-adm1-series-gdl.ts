/**
 * ingest-adm1-series-gdl.ts — subnational (ADM1) TIME SERIES, 1990–2023.
 *
 * The platform shows subnational data as a single latest-year value
 * (parameter-cache-adm1/). The richest development story — whether regions
 * WITHIN a country are converging or diverging across decades — is invisible.
 * Global Data Lab (GDL) Subnational HDI v10.2 carries 34 annual observations
 * (1990–2023) per region for the human-development sub-indices. This script
 * builds the time dimension the platform lacks:
 *
 *   public/data/parameter-cache-adm1-series/<param>__<ISO>__<slug>.json
 *
 * Mapping GDL composite → Futuros pillar (same as the single-value layer):
 *   salud                     ← healthindex   (detail: lifexp)
 *   educacion                 ← edindex        (detail: esch, msch)
 *   trabajo-economia          ← incindex
 *   cohesion-social-inclusion ← shdi
 *
 * HONEST by construction:
 *   - Only province-level GDL data is mapped to province cells. Countries where
 *     GDL only publishes MACRO-REGIONS (ARG/CHL/PER/URY/…) are intentionally
 *     skipped here — mapping a macro-region value onto a province would be false
 *     precision. (The convergence baker analyses those at GDL's native level.)
 *   - A region is filled only when its GDL name resolves to an EXACT platform
 *     state_slug (via slugify → normalisation candidates → a small curated alias
 *     map). No fuzzy "contains" guessing.
 *   - Every series point is a real GDL observation. No interpolation of missing
 *     years; gaps are simply absent.
 *
 * Source: SHDI v10.2 (13-May-2026), harvested from GDL's ungated table views —
 * see scripts/sources/gdl-shdi.ts for why the login-gated bulk CSV and the
 * stale Zenodo v8.3 mirror are no longer used.
 *
 * Usage: bun run scripts/ingest-adm1-series-gdl.ts [--dry-run]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GDL_SOURCE, gdlNum, gdlTableUrl, loadGdlShdiCsv } from "./sources/gdl-shdi";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ADM1_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1");
const OUT_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1-series");

const ISO3 = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
  "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
  "SLV", "SUR", "TTO", "URY", "VEN",
];

/** GDL composite column → pillar + ES label + optional detail columns. */
const PILLAR_INDEX: Record<
  string,
  { col: string; label_es: string; detail?: { col: string; label_es: string; unit: string }[] }
> = {
  "salud": {
    col: "healthindex",
    label_es: "Índice de salud subnacional (IDH-S)",
    detail: [{ col: "lifexp", label_es: "Esperanza de vida al nacer", unit: "años" }],
  },
  "educacion": {
    col: "edindex",
    label_es: "Índice de educación subnacional (IDH-S)",
    detail: [
      { col: "esch", label_es: "Años de escolaridad esperados", unit: "años" },
      { col: "msch", label_es: "Años de escolaridad promedio", unit: "años" },
    ],
  },
  "trabajo-economia": { col: "incindex", label_es: "Índice de ingreso subnacional (IDH-S)" },
  "cohesion-social-inclusion": { col: "shdi", label_es: "IDH subnacional (IDH-S)" },
};

/**
 * Curated GDL-region-name → platform-state-slug aliases, per ISO3. Covers the
 * naming variants exact-slug matching misses: parenthetical city annotations,
 * GDL short names vs the platform's full official names, GDL typos, renamed
 * states, and (deliberately) the platform's own slug typos. Built from a
 * GDL-vs-platform mismatch report; every target is a real platform slug.
 */
const ALIASES: Record<string, Record<string, string>> = {
  BRA: {
    "Rio de Janeiro": "rio-de-jeneiro",          // platform slug is mis-spelled
    "Rio Grande do Norte": "rio-granda-do-norte", // platform slug is mis-spelled
  },
  COL: {
    "Antioquia (incl Medellin)": "antioquia",
    "Atlantico (incl Barranquilla)": "atlantico",
    "Bogota D.C.": "bogota-capital-district",
    "Bolivar (Sur and Norte)": "bolivar",
    "Guainja": "guainia",                         // GDL typo
    "Guajira": "la-guajira",
    "Valle del Cauca (incl Cali)": "valle-del-cauca",
    "Valle (incl Cali)": "valle-del-cauca",
    "San Andres and Providencia": "archipielago-de-san-andres-providencia-y-santa-catalina",
  },
  MEX: {
    "Coahuila": "coahuila-de-zaragoza",
    "Queretaro": "queretaro-de-arteaga",
    "Veracruz": "veracruz-de-ignacio-de-la-llave",
  },
  VEN: {
    "Federal District": "distrito-capital",
    "Vargas": "la-guaira",                        // Vargas renamed La Guaira (2019)
    "Amazonas Federal Territory": "amazonas",
    "Amacuros Delta Federal Territory": "delta-amacuro",
  },
  CUB: {
    "C. Habana": "la-habana",
    "Isla": "isla-de-la-juventud",
    "S.Spiritus": "sancti-spiritus",
  },
  PAN: {
    "Embera Wounaan": "comarca-embera-wounaan",
    "Kuna Yala": "comarca-guna-yala",
    "Ngobe Bugle": "comarca-ngabe-bugle",
  },
};

/** Countries where GDL only publishes macro-regions → no honest province map. */
const MACRO_ONLY = new Set([
  "ARG", "CHL", "DOM", "ECU", "GTM", "HTI", "JAM", "NIC", "PER", "PRY", "SLV", "URY",
]);

function slugify(s: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Candidate slugs for a GDL region name, most-specific first. */
function candidates(region: string): string[] {
  const out = new Set<string>();
  out.add(slugify(region));
  // strip parentheticals: "Antioquia (incl Medellin)" → "Antioquia"
  const noParen = region.replace(/\([^)]*\)/g, "").trim();
  if (noParen) out.add(slugify(noParen));
  // before first comma: "Corozal, Orange Walk" → "Corozal" (rarely useful but cheap)
  if (region.includes(",")) out.add(slugify(region.split(",")[0]));
  return [...out].filter(Boolean);
}

type Row = Record<string, string>;

/** Minimal CSV parser (quoted fields, embedded commas/newlines). */
function parseCsv(text: string): Row[] {
  const rows: string[][] = [];
  let field = "", row: string[] = [], inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c === "\r") { /* skip */ }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const header = rows[0];
  return rows.slice(1).filter((r) => r.length > 1).map((r) => {
    const o: Row = {};
    header.forEach((h, i) => (o[h] = r[i] ?? ""));
    return o;
  });
}

const DRY = process.argv.includes("--dry-run");

const loadCsv = loadGdlShdiCsv;

function round1(n: number): number { return Math.round(n * 10) / 10; }
function indexTo100(n: number): number { return Math.round(n * 1000) / 10; }

async function platformSlugs(iso: string): Promise<Set<string>> {
  // Derive valid platform state_slugs for this ISO from the salud cells.
  const out = new Set<string>();
  let files: string[] = [];
  try { files = await fs.readdir(ADM1_DIR); } catch { return out; }
  const prefix = `salud__${iso}__`;
  for (const f of files) {
    if (f.startsWith(prefix) && f.endsWith(".json")) {
      out.add(f.slice(prefix.length, -5));
    }
  }
  return out;
}

async function main() {
  const csv = await loadCsv();
  const rows = parseCsv(csv);
  console.log(`[adm1-series] parsed ${rows.length} rows`);

  // index subnat + national rows by iso → year
  const byIso = new Map<string, Row[]>();
  for (const r of rows) {
    const iso = (r.isocode3 || "").toUpperCase();
    if (!ISO3.includes(iso)) continue;
    (byIso.get(iso) ?? byIso.set(iso, []).get(iso)!).push(r);
  }

  if (!DRY) await fs.mkdir(OUT_DIR, { recursive: true });

  let filesWritten = 0;
  let regionsMatched = 0;
  const perCountry: Record<string, { regions: number; skipped: string }> = {};

  for (const iso of ISO3) {
    if (MACRO_ONLY.has(iso)) { perCountry[iso] = { regions: 0, skipped: "macro-region only" }; continue; }
    const isoRows = byIso.get(iso) ?? [];
    if (!isoRows.length) { perCountry[iso] = { regions: 0, skipped: "no GDL data" }; continue; }

    const plat = await platformSlugs(iso);
    const alias = ALIASES[iso] ?? {};

    // national series by year
    const natByYear = new Map<string, Row>();
    for (const r of isoRows) if (r.level === "National") natByYear.set(r.year, r);

    // subnat rows grouped by region name
    const subByRegion = new Map<string, Row[]>();
    for (const r of isoRows) {
      if (r.level !== "Subnat") continue;
      (subByRegion.get(r.region) ?? subByRegion.set(r.region, []).get(r.region)!).push(r);
    }

    let matched = 0;
    for (const [region, regRows] of subByRegion) {
      // resolve region → platform slug
      let slug = alias[region];
      if (!slug) {
        for (const c of candidates(region)) if (plat.has(c)) { slug = c; break; }
      }
      if (!slug || !plat.has(slug)) continue; // honest: no match → skip
      matched++;

      for (const [param, spec] of Object.entries(PILLAR_INDEX)) {
        const byYear = new Map(regRows.map((r) => [r.year, r]));
        const stateSeries: { year: number; value: number }[] = [];
        const nationalSeries: { year: number; value: number }[] = [];
        const deltaSeries: { year: number; value: number }[] = [];
        const detailSeries: Record<string, { year: number; value: number }[]> = {};

        const years = [...byYear.keys()].sort();
        for (const y of years) {
          const sub = byYear.get(y)!;
          const nat = natByYear.get(y);
          const sv = gdlNum(sub[spec.col]);
          const nv = nat ? gdlNum(nat[spec.col]) : NaN;
          if (!Number.isFinite(sv)) continue;
          const yr = Number(y);
          stateSeries.push({ year: yr, value: indexTo100(sv) });
          if (Number.isFinite(nv) && nv > 0) {
            nationalSeries.push({ year: yr, value: indexTo100(nv) });
            deltaSeries.push({ year: yr, value: round1(((sv - nv) / nv) * 100) });
          }
          for (const d of spec.detail ?? []) {
            const dv = gdlNum(sub[d.col]);
            if (Number.isFinite(dv)) {
              (detailSeries[d.col] ??= []).push({ year: yr, value: round1(dv) });
            }
          }
        }
        if (stateSeries.length < 2) continue; // need a trajectory, not a point

        const sFirst = stateSeries[0], sLast = stateSeries[stateSeries.length - 1];
        const span = sLast.year - sFirst.year;
        const cagr = (a: number, b: number, yrs: number) =>
          yrs > 0 && a > 0 ? round1((Math.pow(b / a, 1 / yrs) - 1) * 100) : 0;

        const cell = {
          parameter: param,
          geography_iso: iso,
          state_slug: slug,
          state_name: region,
          metric_label_es: spec.label_es,
          unit: "índice 0–100",
          source: GDL_SOURCE,
          source_url: gdlTableUrl(spec.col, iso),
          citation_id: `gdl-${spec.col}-${iso.toLowerCase()}-${slug}`,
          coverage: "primary" as const,
          confidence: "high" as const,
          first_year: sFirst.year,
          last_year: sLast.year,
          state_first: sFirst.value,
          state_last: sLast.value,
          state_cagr_pct: cagr(sFirst.value, sLast.value, span),
          national_first: nationalSeries[0]?.value ?? null,
          national_last: nationalSeries[nationalSeries.length - 1]?.value ?? null,
          national_series: nationalSeries,
          state_series: stateSeries,
          delta_series: deltaSeries,
          detail: Object.entries(detailSeries).map(([col, series]) => ({
            col,
            label_es: (spec.detail ?? []).find((d) => d.col === col)?.label_es ?? col,
            unit: (spec.detail ?? []).find((d) => d.col === col)?.unit ?? "",
            series,
          })),
          notes_es: `${spec.label_es}, ${region} (${iso}), serie ${sFirst.year}–${sLast.year}. Fuente: ${GDL_SOURCE}.`,
          provenance: "cited" as const,
          generated_at: new Date().toISOString(),
        };
        if (!DRY) {
          await fs.writeFile(
            path.join(OUT_DIR, `${param}__${iso}__${slug}.json`),
            JSON.stringify(cell, null, 2) + "\n",
          );
        }
        filesWritten++;
      }
    }
    regionsMatched += matched;
    perCountry[iso] = { regions: matched, skipped: matched ? "" : "no slug matches" };
  }

  console.log(`\n[adm1-series] ${DRY ? "(DRY) " : ""}wrote ${filesWritten} series files across ${regionsMatched} regions`);
  console.log("[adm1-series] per-country (province-level only):");
  for (const iso of ISO3) {
    const p = perCountry[iso];
    if (!p) continue;
    console.log(`  ${iso}: ${p.regions} regions${p.skipped ? `  (${p.skipped})` : ""}`);
  }
}

main().catch((e) => { console.error("[adm1-series] fatal:", e); process.exit(1); });
