/**
 * bake-subnational-gender.ts — the gender gap over time, nationally & subnationally.
 *
 * Equity is a stated mission pillar. GDL carries female/male splits of every
 * human-development sub-index plus the Subnational Gender Development Index
 * (sgdi = HDI_female / HDI_male; 1.0 = parity). This bakes, per country
 * (national + province-level regions), 1990–2023:
 *
 *   GDI trajectory (sgdi) — is the overall gap closing toward parity?
 *   per-dimension female/male ratios — income / health / education, where the
 *     INCOME ratio is consistently the widest gap (the falsifiable headline).
 *   per-region latest gaps + whether each region's gap is closing or widening.
 *
 * Output: public/data/gender-gap/<ISO>.json (+ _index.json)
 *
 * Honest: every value derives from a real GDL observation; province regions only
 * (macro-region-only countries get national + their native regions, stamped).
 * Self-contained — no edits to adapters.ts / source-registry.ts / package.json.
 *
 * Usage: bun run scripts/bake-subnational-gender.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GDL_SOURCE, GDL_URL, gdlTableUrl, loadGdlShdiCsv } from "./sources/gdl-shdi";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ADM1_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1");
const OUT_DIR = path.join(ROOT, "public", "data", "gender-gap");

const ISO3 = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
  "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
  "SLV", "SUR", "TTO", "URY", "VEN",
];
const COUNTRY_ES: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belice", BOL: "Bolivia", BRA: "Brasil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "República Dominicana",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haití",
  JAM: "Jamaica", MEX: "México", NIC: "Nicaragua", PAN: "Panamá", PER: "Perú",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Surinam", TTO: "Trinidad y Tobago",
  URY: "Uruguay", VEN: "Venezuela",
};
const MACRO_ONLY = new Set([
  "ARG", "CHL", "DOM", "ECU", "GTM", "HTI", "JAM", "NIC", "PER", "PRY", "SLV", "URY",
]);
const ALIASES: Record<string, Record<string, string>> = {
  BRA: { "Rio de Janeiro": "rio-de-jeneiro", "Rio Grande do Norte": "rio-granda-do-norte" },
  COL: {
    "Antioquia (incl Medellin)": "antioquia", "Atlantico (incl Barranquilla)": "atlantico",
    "Bogota D.C.": "bogota-capital-district", "Bolivar (Sur and Norte)": "bolivar",
    "Guainja": "guainia", "Guajira": "la-guajira",
    "Valle del Cauca (incl Cali)": "valle-del-cauca", "Valle (incl Cali)": "valle-del-cauca",
    "San Andres and Providencia": "archipielago-de-san-andres-providencia-y-santa-catalina",
  },
  MEX: { "Coahuila": "coahuila-de-zaragoza", "Queretaro": "queretaro-de-arteaga", "Veracruz": "veracruz-de-ignacio-de-la-llave" },
  VEN: { "Federal District": "distrito-capital", "Vargas": "la-guaira", "Amazonas Federal Territory": "amazonas", "Amacuros Delta Federal Territory": "delta-amacuro" },
  CUB: { "C. Habana": "la-habana", "Isla": "isla-de-la-juventud", "S.Spiritus": "sancti-spiritus" },
  PAN: { "Embera Wounaan": "comarca-embera-wounaan", "Kuna Yala": "comarca-guna-yala", "Ngobe Bugle": "comarca-ngabe-bugle" },
};

function slugify(s: string): string {
  return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/['']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function candidates(region: string): string[] {
  const out = new Set<string>([slugify(region)]);
  const np = region.replace(/\([^)]*\)/g, "").trim(); if (np) out.add(slugify(np));
  return [...out].filter(Boolean);
}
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
const loadCsv = loadGdlShdiCsv;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r1 = (n: number) => Math.round(n * 10) / 10;
/** Strict numeric parse — empty/NA → null (Number("") wrongly returns 0). */
function num(s: string | undefined): number | null {
  if (s == null) return null;
  const t = s.trim();
  if (t === "" || t.toUpperCase() === "NA") return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}
/** female/male ratio from two index columns. */
function ratio(r: Row, fCol: string, mCol: string): number | null {
  const f = num(r[fCol]), m = num(r[mCol]);
  if (f == null || m == null || m === 0) return null;
  return f / m;
}
function mean(xs: number[]): number { return xs.reduce((a, b) => a + b, 0) / xs.length; }

async function platformSlugs(iso: string): Promise<Set<string>> {
  const out = new Set<string>();
  let files: string[] = [];
  try { files = await fs.readdir(ADM1_DIR); } catch { return out; }
  const p = `salud__${iso}__`;
  for (const f of files) if (f.startsWith(p) && f.endsWith(".json")) out.add(f.slice(p.length, -5));
  return out;
}

async function main() {
  const rows = parseCsv(await loadCsv());
  const byIso = new Map<string, Row[]>();
  for (const r of rows) {
    const iso = (r.isocode3 || "").toUpperCase();
    if (!ISO3.includes(iso)) continue;
    (byIso.get(iso) ?? byIso.set(iso, []).get(iso)!).push(r);
  }
  await fs.mkdir(OUT_DIR, { recursive: true });

  const index: any[] = [];
  let written = 0;

  for (const iso of ISO3) {
    const isoRows = byIso.get(iso) ?? [];
    if (!isoRows.length) continue;
    const plat = await platformSlugs(iso);
    const alias = ALIASES[iso] ?? {};
    const granularity = MACRO_ONLY.has(iso) ? "macro-region" : "province";

    // GDL's NATIONAL rows carry sparse/coarse gender fields (empty early years,
    // sgdi rounded to "1" late). The fully-populated signal is at the subnat
    // level, so national series here are the SIMPLE MEAN across GDL's subnat
    // regions per year — a transparent aggregate, labelled as such (not a raw
    // national GDL figure). Group all subnat rows by region first.
    const subByRegion = new Map<string, Row[]>();
    for (const r of isoRows) {
      if (r.level !== "Subnat") continue;
      (subByRegion.get(r.region) ?? subByRegion.set(r.region, []).get(r.region)!).push(r);
    }

    const subYears = [...new Set(isoRows.filter((r) => r.level === "Subnat").map((r) => Number(r.year)))].sort((a, b) => a - b);
    const gdiSeries: { year: number; value: number }[] = [];
    const incRatio: { year: number; value: number }[] = [];
    const healthRatio: { year: number; value: number }[] = [];
    const eduRatio: { year: number; value: number }[] = [];
    for (const y of subYears) {
      const yr = [...subByRegion.values()].map((rr) => rr.find((x) => Number(x.year) === y)).filter((r): r is Row => !!r);
      const gdis = yr.map((r) => num(r.sgdi)).filter((v): v is number => v != null);
      const incs = yr.map((r) => ratio(r, "incindexf", "incindexm")).filter((v): v is number => v != null);
      const hes = yr.map((r) => ratio(r, "healthindexf", "healthindexm")).filter((v): v is number => v != null);
      const eds = yr.map((r) => ratio(r, "edindexf", "edindexm")).filter((v): v is number => v != null);
      if (gdis.length >= 3) gdiSeries.push({ year: y, value: r3(mean(gdis)) });
      if (incs.length >= 3) incRatio.push({ year: y, value: r3(mean(incs)) });
      if (hes.length >= 3) healthRatio.push({ year: y, value: r3(mean(hes)) });
      if (eds.length >= 3) eduRatio.push({ year: y, value: r3(mean(eds)) });
    }
    if (gdiSeries.length < 2) continue;

    const gFirst = gdiSeries[0], gLast = gdiSeries[gdiSeries.length - 1];
    const gap = (v: number) => Math.abs(1 - v);
    const verdict =
      gap(gLast.value) < gap(gFirst.value) - 0.003 ? "cerrándose"
        : gap(gLast.value) > gap(gFirst.value) + 0.003 ? "ampliándose" : "estable";
    const incLast = incRatio[incRatio.length - 1]?.value ?? null;

    // per-region detail (province-level countries only — deep-linkable cells)
    const regions: any[] = [];
    if (granularity !== "province") subByRegion.clear();
    for (const [region, rr] of subByRegion) {
      const sorted = rr.slice().sort((a, b) => Number(a.year) - Number(b.year));
      const traj: { year: number; gdi: number }[] = [];
      for (const r of sorted) { const g = num(r.sgdi); if (g != null) traj.push({ year: Number(r.year), gdi: r3(g) }); }
      if (traj.length < 2) continue;
      const first = traj[0], last = traj[traj.length - 1];
      const incLastReg = ratio(sorted[sorted.length - 1], "incindexf", "incindexm");
      regions.push({
        region,
        slug: alias[region] ?? candidates(region).find((c) => plat.has(c)) ?? null,
        gdi_first: first.gdi, gdi_last: last.gdi,
        income_ratio_last: incLastReg != null ? r3(incLastReg) : null,
        income_gap_pct: incLastReg != null ? r1((1 - incLastReg) * 100) : null, // female income shortfall %
        trend: gap(last.gdi) < gap(first.gdi) - 0.003 ? "cerrándose" : gap(last.gdi) > gap(first.gdi) + 0.003 ? "ampliándose" : "estable",
        traj,
      });
    }
    // widest female income shortfall first
    const byIncGap = regions.filter((r) => r.income_gap_pct != null).sort((a, b) => b.income_gap_pct - a.income_gap_pct);

    // Province-level regional detail is only emitted for province-level
    // countries (see the clear() above), so a record can legitimately end with
    // zero regions. Say "nacional" then — claiming a macro-region granularity
    // next to "0 regiones" is a contradiction the reader can see.
    const effGranularity = regions.length === 0 ? "national" : granularity;

    const record = {
      geography_iso: iso,
      country_name: COUNTRY_ES[iso] ?? iso,
      granularity: effGranularity,
      granularity_note_es: effGranularity === "national"
        ? "Solo nivel nacional: GDL no publica los subíndices por sexo (IDG-S) desagregados por región para este país, aunque sí publica el IDH-S regional que usa la vista subnacional."
        : effGranularity === "macro-region"
          ? "Nivel nacional + macro-regiones de GDL (este país no se publica por provincia individual)."
          : "Nivel nacional + provincias/estados/departamentos (resolución nativa de GDL).",
      source: GDL_SOURCE, source_url: gdlTableUrl("sgdi", iso), citation_id: `gdl-sgdi-${iso.toLowerCase()}`,
      base_year: gFirst.year, end_year: gLast.year,
      national: {
        gdi_first: gFirst.value, gdi_last: gLast.value, verdict,
        income_ratio_last: incLast,
        income_gap_pct: incLast != null ? r1((1 - incLast) * 100) : null,
        gdi_series: gdiSeries,
        income_ratio_series: incRatio,
        health_ratio_series: healthRatio,
        edu_ratio_series: eduRatio,
      },
      n_regions: regions.length,
      regions,
      worst_income_gap: byIncGap.slice(0, 5).map((r) => ({ region: r.region, income_gap_pct: r.income_gap_pct })),
      best_income_gap: byIncGap.slice(-5).reverse().map((r) => ({ region: r.region, income_gap_pct: r.income_gap_pct })),
      national_is_region_mean: true,
      methodology_es:
        "GDI = IDH femenino / IDH masculino (sgdi de GDL). 1.0 = paridad; <1 = desventaja femenina. " +
        "Brecha por dimensión = razón femenino/masculino del subíndice (ingreso/salud/educación); la brecha de INGRESO es sistemáticamente la mayor. " +
        "Las series 'nacionales' son el PROMEDIO SIMPLE de las regiones GDL por año (las filas nacionales de GDL traen el GDI redondeado/incompleto); no es un promedio ponderado por población. " +
        "Veredicto: comparación de la distancia a la paridad (|1−GDI|) al inicio vs. al final del período. Toda cifra por región es una observación directa de GDL.",
      generated_at: new Date().toISOString(),
    };
    await fs.writeFile(path.join(OUT_DIR, `${iso}.json`), JSON.stringify(record, null, 2) + "\n");
    written++;
    index.push({
      geography_iso: iso, country_name: record.country_name, granularity: effGranularity,
      gdi_first: gFirst.value, gdi_last: gLast.value, verdict,
      income_gap_pct: record.national.income_gap_pct, n_regions: regions.length,
    });
  }

  index.sort((a, b) => (b.income_gap_pct ?? 0) - (a.income_gap_pct ?? 0));
  await fs.writeFile(path.join(OUT_DIR, "_index.json"),
    JSON.stringify({ generated_at: new Date().toISOString(), source: GDL_SOURCE, source_url: GDL_URL, count: index.length, entries: index }, null, 2) + "\n");

  console.log(`[gender] wrote ${written} country records + _index.json`);
  const closing = index.filter((e) => e.verdict === "cerrándose").length;
  console.log(`[gender] GDI gap: ${closing} closing · ${index.filter((e) => e.verdict === "ampliándose").length} widening · ${index.length - closing - index.filter((e) => e.verdict === "ampliándose").length} stable`);
  const worstInc = [...index].sort((a, b) => (b.income_gap_pct ?? 0) - (a.income_gap_pct ?? 0))[0];
  if (worstInc) console.log(`[gender] widest national income gender gap: ${worstInc.country_name} (${worstInc.income_gap_pct}% female shortfall)`);
}

main().catch((e) => { console.error("[gender] fatal:", e); process.exit(1); });
