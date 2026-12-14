/**
 * bake-regional-convergence.ts — is LATIN AMERICA converging as a region?
 *
 * The within-country lens (bake-subnational-convergence.ts) asks whether regions
 * inside a country are catching up. This asks the question at the initiative's
 * own scale (CELAC / regional): over 1990–2023, are the 25 countries converging
 * with EACH OTHER, or is the region pulling apart?
 *
 *   σ-convergence — trend in the coefficient of variation ACROSS the 25 national
 *                   values per year. Declining ⇒ the region is homogenising.
 *   β-convergence — OLS of each country's annualised growth on its initial
 *                   (log) level. Negative slope ⇒ initially-poorer countries
 *                   grew faster (catch-up).
 *
 * Units are GDL NATIONAL values (1990–2023) for the 4 composite sub-indices.
 * Output: public/data/regional-convergence/<param>.json (+ _index.json).
 * Honest: every country point is a real GDL national observation. Self-contained.
 *
 * Usage: bun run scripts/bake-regional-convergence.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GDL_SOURCE, GDL_URL, gdlIndicatorUrl, loadGdlShdiCsv } from "./sources/gdl-shdi";
import {
  BETA_GATE_NOTE_ES, P_MAX, R2_MIN, SLOPE_MIN,
  betaConvergenceVerdict, linRegInference,
} from "./lib/ols";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "data", "regional-convergence");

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
const PILLAR_INDEX: Record<string, { col: string; label_es: string }> = {
  "salud": { col: "healthindex", label_es: "Salud (índice IDH-S)" },
  "educacion": { col: "edindex", label_es: "Educación (índice IDH-S)" },
  "trabajo-economia": { col: "incindex", label_es: "Ingreso (índice IDH-S)" },
  "cohesion-social-inclusion": { col: "shdi", label_es: "Desarrollo humano (IDH-S)" },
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
const loadCsv = loadGdlShdiCsv;
function num(s: string | undefined): number | null {
  if (s == null) return null; const t = s.trim();
  if (t === "" || t.toUpperCase() === "NA") return null;
  const v = Number(t); return Number.isFinite(v) ? v : null;
}
function mean(xs: number[]): number { return xs.reduce((a, b) => a + b, 0) / xs.length; }
function stdevPop(xs: number[]): number { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); }
const r1 = (n: number) => Math.round(n * 10) / 10;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const idx100 = (n: number) => Math.round(n * 1000) / 10;

async function main() {
  const rows = parseCsv(await loadCsv());
  // national value per iso per year per col (×100)
  const nat = new Map<string, Map<number, number>>(); // `${iso}|${col}` -> year -> v100
  for (const r of rows) {
    if (r.level !== "National") continue;
    const iso = (r.isocode3 || "").toUpperCase();
    if (!ISO3.includes(iso)) continue;
    const y = Number(r.year);
    for (const { col } of Object.values(PILLAR_INDEX)) {
      const v = num(r[col]);
      if (v != null) {
        const key = `${iso}|${col}`;
        (nat.get(key) ?? nat.set(key, new Map()).get(key)!).set(y, idx100(v));
      }
    }
  }

  await fs.mkdir(OUT_DIR, { recursive: true });
  const index: any[] = [];

  for (const [param, spec] of Object.entries(PILLAR_INDEX)) {
    const col = spec.col;
    // country trajectories
    const traj = new Map<string, { year: number; value: number }[]>();
    for (const iso of ISO3) {
      const m = nat.get(`${iso}|${col}`);
      if (!m) continue;
      const series = [...m.entries()].sort((a, b) => a[0] - b[0]).map(([year, value]) => ({ year, value }));
      if (series.length >= 2) traj.set(iso, series);
    }
    if (traj.size < 5) continue;

    const allYears = [...new Set([...traj.values()].flatMap((s) => s.map((p) => p.year)))].sort((a, b) => a - b);
    const baseYear = allYears[0], endYear = allYears[allYears.length - 1];

    // σ across countries per year
    const cvByYear: { x: number; y: number }[] = [];
    const sigmaSeries: { year: number; cv: number }[] = [];
    for (const y of allYears) {
      const vals = [...traj.values()].map((s) => s.find((p) => p.year === y)?.value).filter((v): v is number => v != null);
      if (vals.length >= 5) {
        const mu = mean(vals);
        if (mu > 0) { const cv = stdevPop(vals) / mu; cvByYear.push({ x: y, y: cv }); sigmaSeries.push({ year: y, cv: r3(cv) }); }
      }
    }
    const cvFirst = sigmaSeries[0]?.cv ?? null, cvLast = sigmaSeries[sigmaSeries.length - 1]?.cv ?? null;
    const sigmaVerdict = cvFirst == null || cvLast == null ? "sin datos"
      : cvLast < cvFirst * 0.97 ? "convergencia" : cvLast > cvFirst * 1.03 ? "divergencia" : "estable";

    // β across countries + per-country summary
    const betaPts: { x: number; y: number }[] = [];
    const countries: any[] = [];
    for (const [iso, s] of traj) {
      const vb = s[0].value, ve = s[s.length - 1].value, span = s[s.length - 1].year - s[0].year;
      if (span <= 0 || vb <= 0) continue;
      const growth = (Math.log(ve / vb) / span) * 100;
      betaPts.push({ x: Math.log(vb), y: growth });
      countries.push({
        iso, country_name: COUNTRY_ES[iso] ?? iso,
        base_year: s[0].year, end_year: s[s.length - 1].year,
        base: r1(vb), end: r1(ve),
        cagr_pct: r1((Math.pow(ve / vb, 1 / span) - 1) * 100),
        traj: s.map((p) => ({ year: p.year, value: r1(p.value) })),
      });
    }
    // β verdict passes an inference gate (R², two-sided p on the slope) — a
    // sign alone is not evidence. See scripts/lib/ols.ts.
    const beta = linRegInference(betaPts);
    const betaVerdict = betaConvergenceVerdict(beta, 5);

    countries.sort((a, b) => b.end - a.end);
    const leaders = countries.slice(0, 3).map((c) => ({ country_name: c.country_name, value: c.end }));
    const laggards = countries.slice(-3).reverse().map((c) => ({ country_name: c.country_name, value: c.end }));
    const movers = [...countries].sort((a, b) => b.cagr_pct - a.cagr_pct).slice(0, 3).map((c) => ({ country_name: c.country_name, cagr_pct: c.cagr_pct }));

    const record = {
      parameter: param, metric_label_es: spec.label_es,
      scale: "regional", source: GDL_SOURCE, source_url: gdlIndicatorUrl(col), citation_id: `gdl-${col}-latam`,
      base_year: baseYear, end_year: endYear, n_countries: countries.length,
      sigma: { cv_first: cvFirst, cv_last: cvLast, cv_change_pct: cvFirst && cvLast ? r1(((cvLast - cvFirst) / cvFirst) * 100) : null, verdict: sigmaVerdict, series: sigmaSeries },
      beta: {
        slope: r3(beta.slope), r2: r3(beta.r2), n: beta.n,
        se: beta.se != null ? r3(beta.se) : null,
        p_value: beta.p != null ? Math.round(beta.p * 10000) / 10000 : null,
        significant: beta.p != null && beta.p <= P_MAX && beta.r2 >= R2_MIN,
        gate: { r2_min: R2_MIN, p_max: P_MAX, slope_min: SLOPE_MIN, min_n: 5 },
        verdict: betaVerdict,
      },
      summary: { leaders, laggards, fastest: movers },
      countries,
      methodology_es:
        "Unidades = los 25 países (valores nacionales GDL). σ-convergencia: tendencia del coeficiente de variación entre países por año (decreciente ⇒ la región se homogeneíza). " +
        "β-convergencia: MCO del crecimiento anualizado (log) de cada país contra su nivel inicial (log); pendiente negativa ⇒ los países inicialmente más rezagados crecen más rápido. Cada punto-país es una observación nacional directa de GDL. " +
        BETA_GATE_NOTE_ES,
      generated_at: new Date().toISOString(),
    };
    await fs.writeFile(path.join(OUT_DIR, `${param}.json`), JSON.stringify(record, null, 2) + "\n");
    index.push({ parameter: param, metric_label_es: spec.label_es, n_countries: countries.length, base_year: baseYear, end_year: endYear, sigma_verdict: sigmaVerdict, sigma_change_pct: record.sigma.cv_change_pct, beta_verdict: betaVerdict, beta_slope: record.beta.slope, beta_r2: record.beta.r2, beta_p: record.beta.p_value });
  }

  await fs.writeFile(path.join(OUT_DIR, "_index.json"),
    JSON.stringify({ generated_at: new Date().toISOString(), source: GDL_SOURCE, source_url: GDL_URL, count: index.length, entries: index }, null, 2) + "\n");
  console.log(`[regional] wrote ${index.length} pillar records + _index.json`);
  for (const e of index) console.log(`  ${e.parameter}: σ ${e.sigma_verdict} (${e.sigma_change_pct}%) · β ${e.beta_verdict} (${e.beta_slope})`);
}

main().catch((e) => { console.error("[regional] fatal:", e); process.exit(1); });
