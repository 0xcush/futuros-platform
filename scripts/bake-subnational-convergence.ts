/**
 * bake-subnational-convergence.ts — regional convergence intelligence.
 *
 * The development question the platform doesn't answer: within each country, are
 * the regions CONVERGING (poorer regions catching up) or DIVERGING (the gap
 * widening) over 1990–2023? This bakes the canonical development-economics
 * diagnostics from the GDL Subnational HDI series, per country × pillar:
 *
 *   σ-convergence — is cross-region dispersion (coefficient of variation)
 *                   shrinking over time? (declining CV ⇒ convergence)
 *   β-convergence — did initially-poorer regions grow faster? OLS of each
 *                   region's annualised growth on its initial (log) level;
 *                   a negative slope ⇒ convergence (Barro-style).
 *   per-region    — catching-up / falling-behind / pulling-ahead vs national.
 *
 * Output: public/data/subnational-convergence/<param>__<ISO>.json (+ _index.json)
 *
 * Covers ALL 25 countries at GDL's NATIVE granularity — provinces where GDL is
 * province-level, macro-regions where it isn't. `granularity` is stamped on each
 * record so a macro-region verdict is never mistaken for a province one. Every
 * number derives from real GDL observations; methodology is published in the
 * record. Self-contained: no edits to adapters.ts / source-registry.ts.
 *
 * Usage: bun run scripts/bake-subnational-convergence.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GDL_SOURCE, GDL_URL, gdlNum, gdlTableUrl, loadGdlShdiCsv } from "./sources/gdl-shdi";
import {
  BETA_GATE_NOTE_ES, P_MAX, R2_MIN, SLOPE_MIN,
  betaConvergenceVerdict, linRegInference,
} from "./lib/ols";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ADM1_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1");
const OUT_DIR = path.join(ROOT, "public", "data", "subnational-convergence");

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

const MACRO_ONLY = new Set([
  "ARG", "CHL", "DOM", "ECU", "GTM", "HTI", "JAM", "NIC", "PER", "PRY", "SLV", "URY",
]);

// Curated GDL-name → platform-slug aliases (so province regions can deep-link to
// their cells). Mirrors ingest-adm1-series-gdl.ts.
const ALIASES: Record<string, Record<string, string>> = {
  BRA: { "Rio de Janeiro": "rio-de-jeneiro", "Rio Grande do Norte": "rio-granda-do-norte" },
  COL: {
    "Antioquia (incl Medellin)": "antioquia", "Atlantico (incl Barranquilla)": "atlantico",
    "Bogota D.C.": "bogota-capital-district", "Bolivar (Sur and Norte)": "bolivar",
    "Guainja": "guainia", "Guajira": "la-guajira",
    "Valle del Cauca (incl Cali)": "valle-del-cauca", "Valle (incl Cali)": "valle-del-cauca",
    "San Andres and Providencia": "archipielago-de-san-andres-providencia-y-santa-catalina",
  },
  MEX: {
    "Coahuila": "coahuila-de-zaragoza", "Queretaro": "queretaro-de-arteaga",
    "Veracruz": "veracruz-de-ignacio-de-la-llave",
  },
  VEN: {
    "Federal District": "distrito-capital", "Vargas": "la-guaira",
    "Amazonas Federal Territory": "amazonas", "Amacuros Delta Federal Territory": "delta-amacuro",
  },
  CUB: { "C. Habana": "la-habana", "Isla": "isla-de-la-juventud", "S.Spiritus": "sancti-spiritus" },
  PAN: { "Embera Wounaan": "comarca-embera-wounaan", "Kuna Yala": "comarca-guna-yala", "Ngobe Bugle": "comarca-ngabe-bugle" },
};

function slugify(s: string): string {
  return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/['']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function candidates(region: string): string[] {
  const out = new Set<string>([slugify(region)]);
  const np = region.replace(/\([^)]*\)/g, "").trim();
  if (np) out.add(slugify(np));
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
    else if (c === "\r") { /* skip */ }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const h = rows[0];
  return rows.slice(1).filter((r) => r.length > 1).map((r) => {
    const o: Row = {}; h.forEach((k, i) => (o[k] = r[i] ?? "")); return o;
  });
}

const loadCsv = loadGdlShdiCsv;

// ── stats ────────────────────────────────────────────────────────────────────
function mean(xs: number[]): number { return xs.reduce((a, b) => a + b, 0) / xs.length; }
function stdevPop(xs: number[]): number {
  const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
}
const r1 = (n: number) => Math.round(n * 10) / 10;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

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

    const natByYear = new Map<string, Row>();
    for (const r of isoRows) if (r.level === "National") natByYear.set(r.year, r);
    const subByRegion = new Map<string, Row[]>();
    for (const r of isoRows) {
      if (r.level !== "Subnat") continue;
      (subByRegion.get(r.region) ?? subByRegion.set(r.region, []).get(r.region)!).push(r);
    }
    if (subByRegion.size < 2) continue;

    for (const [param, spec] of Object.entries(PILLAR_INDEX)) {
      const col = spec.col;

      // region → {year: value(0–100)}
      const regSeries = new Map<string, Map<number, number>>();
      for (const [region, rr] of subByRegion) {
        const m = new Map<number, number>();
        for (const r of rr) {
          const v = gdlNum(r[col]);
          if (Number.isFinite(v)) m.set(Number(r.year), Math.round(v * 1000) / 10);
        }
        if (m.size >= 2) regSeries.set(region, m);
      }
      if (regSeries.size < 2) continue;

      const natSeries = new Map<number, number>();
      for (const [y, r] of natByYear) {
        const v = gdlNum(r[col]); if (Number.isFinite(v)) natSeries.set(Number(y), Math.round(v * 1000) / 10);
      }

      // shared year window
      const allYears = [...new Set([...regSeries.values()].flatMap((m) => [...m.keys()]))].sort((a, b) => a - b);
      const baseYear = allYears[0], endYear = allYears[allYears.length - 1];

      // ── σ-convergence: CV per year across regions present that year ──
      const cvByYear: { x: number; y: number }[] = [];
      for (const y of allYears) {
        const vals = [...regSeries.values()].map((m) => m.get(y)).filter((v): v is number => v != null);
        if (vals.length >= 3) {
          const mu = mean(vals);
          if (mu > 0) cvByYear.push({ x: y, y: stdevPop(vals) / mu });
        }
      }
      const cvFirst = cvByYear[0]?.y ?? null;
      const cvLast = cvByYear[cvByYear.length - 1]?.y ?? null;
      const cvReg = linRegInference(cvByYear);
      // Dispersion floor: for some countries GDL publishes NO subnational
      // variation in a sub-index (every region carries the national value, e.g.
      // salud__PAN). A CV below 0.002 is a standard deviation of ~0.2 points on
      // a 0–100 index, i.e. at GDL's own rounding floor — its trend is noise,
      // not convergence, so no directional verdict is emitted.
      const CV_FLOOR = 0.002;
      const sigmaVerdict =
        cvFirst == null || cvLast == null ? "sin datos"
          : cvFirst < CV_FLOOR && cvLast < CV_FLOOR ? "no-concluyente"
            : cvLast < cvFirst * 0.97 ? "convergencia"
              : cvLast > cvFirst * 1.03 ? "divergencia" : "estable";

      // ── β-convergence: annualised growth vs initial log-level ──
      const betaPts: { x: number; y: number; region: string }[] = [];
      const regionSummaries: any[] = [];
      const natBase = natSeries.get(baseYear) ?? null;
      const natEnd = natSeries.get(endYear) ?? null;

      for (const [region, m] of regSeries) {
        const yrs = [...m.keys()].sort((a, b) => a - b);
        const rb = yrs[0], re = yrs[yrs.length - 1];
        const vb = m.get(rb)!, ve = m.get(re)!;
        const span = re - rb;
        if (span <= 0 || vb <= 0) continue;
        const growth = (Math.log(ve / vb) / span) * 100; // %/yr (log)
        betaPts.push({ x: Math.log(vb), y: growth, region });

        // classification vs national
        const nb = natSeries.get(rb), ne = natSeries.get(re);
        let classification = "sin referencia";
        if (nb != null && ne != null) {
          const gapB = vb - nb, gapE = ve - ne;
          const below = gapB < 0;
          const widened = Math.abs(gapE) > Math.abs(gapB) + 0.3;
          const narrowed = Math.abs(gapE) < Math.abs(gapB) - 0.3;
          classification = below
            ? (narrowed ? "alcanzando" : widened ? "rezagándose" : "estable-bajo")
            : (widened ? "adelantándose" : narrowed ? "convergiendo-a-la-media" : "estable-alto");
        }
        regionSummaries.push({
          region,
          slug: alias[region] ?? candidates(region).find((c) => plat.has(c)) ?? null,
          base_year: rb, end_year: re,
          base: r1(vb), end: r1(ve),
          cagr_pct: span > 0 && vb > 0 ? r1((Math.pow(ve / vb, 1 / span) - 1) * 100) : 0,
          gap_end: nb != null ? r1(ve - (ne ?? nb)) : null,
          classification,
          // compact trajectory so the UI renders a sparkline from one fetch
          traj: yrs.map((y) => ({ year: y, value: r1(m.get(y)!) })),
        });
      }
      // β verdict passes an inference gate (R², two-sided p on the slope) — a
      // sign alone is not evidence. See scripts/lib/ols.ts.
      const beta = linRegInference(betaPts.map((p) => ({ x: p.x, y: p.y })));
      const betaVerdict = betaConvergenceVerdict(beta, 4);

      // rankings (latest year)
      regionSummaries.sort((a, b) => b.end - a.end);
      regionSummaries.forEach((r, i) => (r.rank_end = i + 1));
      const leaders = regionSummaries.slice(0, 3).map((r) => ({ region: r.region, value: r.end }));
      const laggards = regionSummaries.slice(-3).reverse().map((r) => ({ region: r.region, value: r.end }));
      const catchingUp = regionSummaries.filter((r) => r.classification === "alcanzando").length;
      const fallingBehind = regionSummaries.filter((r) => r.classification === "rezagándose").length;

      const record = {
        parameter: param,
        geography_iso: iso,
        country_name: COUNTRY_ES[iso] ?? iso,
        metric_label_es: spec.label_es,
        granularity,
        granularity_note_es:
          granularity === "macro-region"
            ? "GDL publica este país por macro-regiones (agrupaciones de provincias), no por provincia individual. El análisis es honesto a esa resolución."
            : "Análisis a nivel de provincia/estado/departamento (resolución nativa de GDL).",
        source: GDL_SOURCE,
        source_url: gdlTableUrl(col, iso),
        citation_id: `gdl-${col}-${iso.toLowerCase()}`,
        base_year: baseYear,
        end_year: endYear,
        n_regions: regionSummaries.length,
        national: {
          base: natBase != null ? r1(natBase) : null,
          end: natEnd != null ? r1(natEnd) : null,
          cagr_pct:
            natBase && natEnd && endYear > baseYear
              ? r1((Math.pow(natEnd / natBase, 1 / (endYear - baseYear)) - 1) * 100)
              : null,
        },
        sigma: {
          // 4 dp: at 3 dp a country with no subnational variation prints 0 and
          // the reader cannot see WHY the verdict is inconclusive.
          cv_first: cvFirst != null ? Math.round(cvFirst * 10000) / 10000 : null,
          cv_last: cvLast != null ? Math.round(cvLast * 10000) / 10000 : null,
          // A % change off a CV at the rounding floor is noise amplified (PAN
          // salud used to print "+72.1%" off 0.0001 → 0.0002). Report it only
          // when there is real dispersion to change.
          cv_change_pct:
            cvFirst && cvLast && cvFirst >= CV_FLOOR ? r1(((cvLast - cvFirst) / cvFirst) * 100) : null,
          slope_per_year: r3(cvReg.slope),
          verdict: sigmaVerdict,
          series: cvByYear.map((p) => ({ year: p.x, cv: r3(p.y) })),
        },
        beta: {
          slope: r3(beta.slope),
          r2: r3(beta.r2),
          n: beta.n,
          se: beta.se != null ? r3(beta.se) : null,
          p_value: beta.p != null ? Math.round(beta.p * 10000) / 10000 : null,
          significant: beta.p != null && beta.p <= P_MAX && beta.r2 >= R2_MIN,
          gate: { r2_min: R2_MIN, p_max: P_MAX, slope_min: SLOPE_MIN, min_n: 4 },
          verdict: betaVerdict,
        },
        summary: {
          catching_up: catchingUp,
          falling_behind: fallingBehind,
          leaders,
          laggards,
        },
        methodology_es:
          "σ-convergencia: tendencia del coeficiente de variación (desv. est. / media) entre regiones por año; CV decreciente ⇒ convergencia. " +
          "Si el CV se mantiene por debajo de 0,002 (dispersión inferior al redondeo de la fuente: GDL no publica variación subnacional para ese índice), el veredicto σ es \"no concluyente\". " +
          "β-convergencia: regresión MCO del crecimiento anualizado (log) de cada región contra su nivel inicial (log); pendiente negativa ⇒ las regiones inicialmente más rezagadas crecieron más rápido (convergencia, estilo Barro). " +
          BETA_GATE_NOTE_ES + " " +
          "Clasificación por región: comparación de la brecha con el nivel nacional al inicio vs. al final del período.",
        regions: regionSummaries,
        generated_at: new Date().toISOString(),
      };

      await fs.writeFile(path.join(OUT_DIR, `${param}__${iso}.json`), JSON.stringify(record, null, 2) + "\n");
      written++;

      index.push({
        parameter: param, geography_iso: iso, country_name: record.country_name,
        granularity, n_regions: record.n_regions,
        base_year: baseYear, end_year: endYear,
        sigma_verdict: sigmaVerdict, sigma_change_pct: record.sigma.cv_change_pct,
        beta_verdict: betaVerdict, beta_slope: record.beta.slope,
        beta_r2: record.beta.r2, beta_p: record.beta.p_value,
        catching_up: catchingUp, falling_behind: fallingBehind,
      });
    }
  }

  index.sort((a, b) =>
    a.parameter.localeCompare(b.parameter) || a.country_name.localeCompare(b.country_name));
  await fs.writeFile(
    path.join(OUT_DIR, "_index.json"),
    JSON.stringify(
      { generated_at: new Date().toISOString(), source: GDL_SOURCE, source_url: GDL_URL, count: index.length, entries: index },
      null, 2,
    ) + "\n",
  );

  console.log(`[convergence] wrote ${written} records + _index.json (${index.length} entries)`);
  // headline counts
  const conv = index.filter((e) => e.sigma_verdict === "convergencia").length;
  const div = index.filter((e) => e.sigma_verdict === "divergencia").length;
  console.log(`[convergence] σ: ${conv} converging · ${div} diverging · ${index.length - conv - div} stable/none`);
}

main().catch((e) => { console.error("[convergence] fatal:", e); process.exit(1); });
