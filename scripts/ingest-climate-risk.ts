/**
 * ingest-climate-risk.ts — fetch real, cited climate adaptation/risk indicators
 * for the 25 LATAM countries and write them to a single isolated data file that
 * the IAC bake (scripts/bake-climate-action.ts) folds into its 5th sub-index,
 * "Adaptación y riesgo".
 *
 * Why a separate file (not parameter-cache / citations.json): those are hot,
 * collision-prone append-points edited by every data PR (CLAUDE.md → "one open
 * PR at a time"). This layer is self-contained — values keep their citation_id
 * and the runtime registry (src/lib/source-registry.ts: CCKP / NDGAIN) resolves
 * each one's per-country deep-link, so every number stays traceable without
 * touching the shared registry of citation records.
 *
 * Sources (both key-free, verified reachable for all 25):
 *   • WB Climate Change Knowledge Portal (CCKP) — CMIP6 ensemble, one HTTP call
 *     per indicator via a comma-separated ISO3 list:
 *       - tas anomaly (ΔT °C, ssp245, 2040–2059 vs 1995–2014)   [scored, ↓]
 *       - hd35 (días/año con tasmax>35 °C, 2040–2059 ssp245)     [scored, ↓]
 *       - txx (máx. anual de T máx., context)                    [context]
 *       - tas baseline (T media 1995–2014, historical, context)  [context]
 *   • ND-GAIN Country Index (Notre Dame) — 2026 release zip (needs a browser
 *     UA + Referer), latest column = 2023:
 *       - vulnerability (0–1)                                    [scored, ↓]
 *       - readiness (0–1)                                        [scored, ↑]
 *       - index (0–100, composite, context)                      [context]
 *
 * Output: public/data/climate-action/risk-inputs.json
 * Usage:  bun run scripts/ingest-climate-risk.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { unzipMember, zipList } from "./sources/xlsx";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data", "climate-action", "risk-inputs.json");

const ISO3 = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU", "GTM",
  "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY", "SLV", "SUR",
  "TTO", "URY", "VEN",
];

// ── CCKP ─────────────────────────────────────────────────────────────────────
const CCKP_BASE = "https://cckpapi.worldbank.org/cckp/v1";
// The advertised 12-token format actually needs 11 codes (model-code dropped):
// {collection}_{type}_{variable}_{product}_{aggregation}_{period}_{percentile}_{scenario}_{grid}_{model-calc}_{statistic}
function cckpUrl(variable: string, product: string, period: string, scenario: string): string {
  const code = `cmip6-x0.25_climatology_${variable}_${product}_annual_${period}_median_${scenario}_ensemble_all_mean`;
  return `${CCKP_BASE}/${code}/${ISO3.join(",")}?_format=json`;
}

interface CckpSpec {
  key: string; label_es: string; unit: string; good: "up" | "down" | "neutral";
  variable: string; product: string; period: string; scenario: string;
  vintage: number; scored: boolean; note_es: string;
}
const CCKP_SPECS: CckpSpec[] = [
  { key: "cckp_tas_anomaly", label_es: "Calentamiento proyectado ΔT (°C, 2040–59, SSP2-4.5)", unit: "°C", good: "down",
    variable: "tas", product: "anomaly", period: "2040-2059", scenario: "ssp245", vintage: 2040, scored: true,
    note_es: "Anomalía de temperatura media proyectada vs. línea base 1995–2014 (CMIP6, ensemble, SSP2-4.5)." },
  { key: "cckp_hd35", label_es: "Días de calor extremo >35 °C (2040–59, SSP2-4.5)", unit: "días/año", good: "down",
    variable: "hd35", product: "climatology", period: "2040-2059", scenario: "ssp245", vintage: 2040, scored: true,
    note_es: "Días al año con temperatura máxima > 35 °C, proyección 2040–2059 (CMIP6, SSP2-4.5)." },
  { key: "cckp_txx", label_es: "Máxima anual de temperatura (2040–59, SSP2-4.5)", unit: "°C", good: "neutral",
    variable: "txx", product: "climatology", period: "2040-2059", scenario: "ssp245", vintage: 2040, scored: false,
    note_es: "Máximo anual de la temperatura máxima diaria, proyección 2040–2059 (contexto, no puntuado)." },
  { key: "cckp_tas_baseline", label_es: "Temperatura media histórica (1995–2014)", unit: "°C", good: "neutral",
    variable: "tas", product: "climatology", period: "1995-2014", scenario: "historical", vintage: 2014, scored: false,
    note_es: "Temperatura media anual de referencia 1995–2014 (CMIP6 historical; contexto, no puntuado)." },
];

async function fetchCckp(spec: CckpSpec): Promise<Record<string, number>> {
  const url = cckpUrl(spec.variable, spec.product, spec.period, spec.scenario);
  const r = await fetch(url, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`CCKP ${spec.key} HTTP ${r.status}`);
  const j: any = await r.json();
  if (j?.metadata?.status !== "success") throw new Error(`CCKP ${spec.key} status ${j?.metadata?.status}`);
  const out: Record<string, number> = {};
  for (const iso of ISO3) {
    const cell = j?.data?.[iso];
    if (!cell || typeof cell !== "object") continue;
    // value object is keyed by an annual-aggregation month artifact (e.g. "2040-07"):
    const v = Number(Object.values(cell)[0]);
    if (Number.isFinite(v)) out[iso] = v;
  }
  return out;
}

// ── ND-GAIN ──────────────────────────────────────────────────────────────────
const NDGAIN_ZIP = "https://gain.nd.edu/assets/647440/ndgain_countryindex_2026.zip";
const NDGAIN_REFERER = "https://gain.nd.edu/our-work/country-index/download-data/";
const NDGAIN_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

interface NdgainSpec { key: string; label_es: string; unit: string; good: "up" | "down"; csv: string; scored: boolean; note_es: string; }
const NDGAIN_SPECS: NdgainSpec[] = [
  { key: "ndgain_vulnerability", label_es: "Vulnerabilidad climática (ND-GAIN, 0–1)", unit: "índice 0–1", good: "down", csv: "vulnerability", scored: true,
    note_es: "Exposición + sensibilidad + falta de capacidad adaptativa en 6 sectores (ND-GAIN 2023; menos es mejor)." },
  { key: "ndgain_readiness", label_es: "Preparación para adaptarse (ND-GAIN, 0–1)", unit: "índice 0–1", good: "up", csv: "readiness", scored: true,
    note_es: "Disposición económica, de gobernanza y social para captar inversión en adaptación (ND-GAIN 2023; más es mejor)." },
  { key: "ndgain_index", label_es: "Índice ND-GAIN (0–100)", unit: "índice 0–100", good: "up", csv: "gain", scored: false,
    note_es: "Índice compuesto de vulnerabilidad y preparación (contexto, no puntuado para evitar doble conteo)." },
];

/** Quote-aware CSV line split (handles country names containing commas). */
function splitCsvLine(line: string): string[] {
  const out: string[] = []; let cur = ""; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === "," && !q) { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

interface NdgainParsed { values: Record<string, number>; year: number; }
function parseNdgainCsv(text: string): NdgainParsed {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const header = splitCsvLine(lines[0]).map((h) => h.replace(/^"|"$/g, "").trim());
  const yearCols = header.map((h, i) => ({ h, i })).filter((x) => /^\d{4}$/.test(x.h));
  const lastYear = yearCols[yearCols.length - 1];
  const values: Record<string, number> = {};
  for (const line of lines.slice(1)) {
    const f = splitCsvLine(line).map((x) => x.replace(/^"|"$/g, "").trim());
    const iso = f[0];
    if (!ISO3.includes(iso)) continue;
    // take latest non-empty year, walking back from the last column
    for (let k = yearCols.length - 1; k >= 0; k--) {
      const v = Number(f[yearCols[k].i]);
      if (Number.isFinite(v) && f[yearCols[k].i] !== "") { values[iso] = v; break; }
    }
  }
  return { values, year: Number(lastYear.h) };
}

async function fetchNdgain(): Promise<{ data: Record<string, NdgainParsed>; year: number }> {
  const r = await fetch(NDGAIN_ZIP, { headers: { "User-Agent": NDGAIN_UA, Referer: NDGAIN_REFERER } });
  if (!r.ok) throw new Error(`ND-GAIN zip HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 1000) throw new Error(`ND-GAIN zip too small (${buf.length} bytes)`);
  const zipPath = path.join(tmpdir(), "futuros-ndgain.zip");
  writeFileSync(zipPath, buf);
  const members = zipList(zipPath);
  const data: Record<string, NdgainParsed> = {};
  let year = 0;
  for (const spec of NDGAIN_SPECS) {
    const member = members.find((m) => new RegExp(`(^|/)${spec.csv}/${spec.csv}\\.csv$`).test(m))
      ?? members.find((m) => new RegExp(`(^|/)${spec.csv}\\.csv$`).test(m));
    if (!member) throw new Error(`ND-GAIN member not found for ${spec.csv} (have ${members.length} members)`);
    const text = unzipMember(zipPath, member);
    if (!text) throw new Error(`ND-GAIN could not read ${member}`);
    const parsed = parseNdgainCsv(text);
    data[spec.csv] = parsed;
    year = parsed.year;
  }
  return { data, year };
}

// ── main ─────────────────────────────────────────────────────────────────────
interface RiskInput {
  key: string; label_es: string; value: number; unit: string;
  direction: "up" | "down" | "neutral"; scored: boolean;
  citation_id: string; source: string; source_url: string; vintage_year: number; note_es: string;
}

async function main() {
  const records: Record<string, RiskInput[]> = {};
  for (const iso of ISO3) records[iso] = [];

  // CCKP
  for (const spec of CCKP_SPECS) {
    const vals = await fetchCckp(spec);
    const got = Object.keys(vals).length;
    console.log(`[risk] CCKP ${spec.key}: ${got}/25 countries`);
    if (got < 20) throw new Error(`CCKP ${spec.key} returned only ${got}/25 — refusing to bake a thin layer`);
    for (const iso of ISO3) {
      if (!(iso in vals)) continue;
      const lc = iso.toLowerCase();
      records[iso].push({
        key: spec.key, label_es: spec.label_es, value: Math.round(vals[iso] * 100) / 100, unit: spec.unit,
        direction: spec.good, scored: spec.scored,
        citation_id: `cckp-${spec.variable}-${spec.product}-${spec.scenario}-${spec.period.slice(0, 4)}-${lc}`,
        source: "World Bank Climate Change Knowledge Portal (CCKP) — CMIP6",
        source_url: `https://climateknowledgeportal.worldbank.org/country/${lc}`,
        vintage_year: spec.vintage, note_es: spec.note_es,
      });
    }
  }

  // ND-GAIN
  const nd = await fetchNdgain();
  console.log(`[risk] ND-GAIN latest year: ${nd.year}`);
  for (const spec of NDGAIN_SPECS) {
    const parsed = nd.data[spec.csv];
    const got = Object.keys(parsed.values).length;
    console.log(`[risk] ND-GAIN ${spec.key}: ${got}/25 countries`);
    if (got < 20) throw new Error(`ND-GAIN ${spec.key} returned only ${got}/25 — refusing to bake a thin layer`);
    for (const iso of ISO3) {
      if (!(iso in parsed.values)) continue;
      const lc = iso.toLowerCase();
      records[iso].push({
        key: spec.key, label_es: spec.label_es, value: Math.round(parsed.values[iso] * 1000) / 1000, unit: spec.unit,
        direction: spec.good, scored: spec.scored,
        citation_id: `ndgain-${spec.csv}-${lc}-${nd.year}`,
        source: "ND-GAIN Country Index — University of Notre Dame",
        source_url: "https://gain.nd.edu/our-work/country-index/rankings/",
        vintage_year: nd.year, note_es: spec.note_es,
      });
    }
  }

  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify({
    generated_at: new Date().toISOString(),
    description_es: "Indicadores de riesgo climático y adaptación por país, obtenidos en vivo y citados: proyecciones CMIP6 del World Bank CCKP (key-free) y el Índice ND-GAIN (Notre Dame). Alimentan el subíndice 'Adaptación y riesgo' del IAC. Ningún valor es sintético.",
    sources: [
      { source: "World Bank Climate Change Knowledge Portal (CCKP)", url: "https://climateknowledgeportal.worldbank.org" },
      { source: "ND-GAIN Country Index — University of Notre Dame", url: "https://gain.nd.edu/our-work/country-index/" },
    ],
    records,
  }, null, 2) + "\n");

  const totIso = ISO3.filter((iso) => records[iso].length > 0).length;
  const perCountry = records["CRI"].length;
  console.log(`[risk] wrote ${path.relative(ROOT, OUT)} · ${totIso}/25 countries · ${perCountry} indicators each`);
  for (const iso of ["URY", "CRI", "BRA", "TTO", "HTI"]) {
    const r = records[iso];
    const dt = r.find((x) => x.key === "cckp_tas_anomaly")?.value;
    const vul = r.find((x) => x.key === "ndgain_vulnerability")?.value;
    const rdy = r.find((x) => x.key === "ndgain_readiness")?.value;
    console.log(`  ${iso}: ΔT ${dt}°C · vuln ${vul} · ready ${rdy}`);
  }
}

main().catch((e) => { console.error("[risk] fatal:", e); process.exit(1); });
