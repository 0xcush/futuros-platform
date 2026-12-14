/**
 * Ingest the Heritage Foundation — Index of Economic Freedom for the 25 LAC
 * economies. Adds the economic- & monetary-freedom axis that The Reynolds
 * Foundation cares about most (property rights, government integrity, judicial
 * effectiveness, MONETARY freedom, FINANCIAL freedom) — a classical-liberal
 * measurement of "freedom" distinct from our governance/democracy indices.
 *
 * Source: economicfreedom.heritage.org (CSV assets are open to a browser UA;
 * the HTML pages are Akamai-blocked but the /assets/data/csv/ files are not).
 *   ef-country-scores.csv — 184 economies × 1995–2026, factor scores 0–100
 *   ef-country-names.csv  — name_web slug → ISO3 join (scores CSV has no ISO)
 *
 * We present Heritage's OFFICIAL 0–100 factor scores (no Futuros re-normalization
 * — they are already absolute & comparable), grouped into 3 readable buckets,
 * each figure cited + deep-linked to the country's Heritage page.
 *
 * Output: public/data/democracy/economic-freedom.json
 * Appends citation records (heritage-… prefix) resolved by source-registry.
 *
 * Usage: bun run scripts/ingest-economic-freedom.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "data", "democracy");
const OUT_FILE = path.join(OUT_DIR, "economic-freedom.json");
const CITATIONS_FILE = path.join(ROOT, "public", "data", "citations.json");

const SCORES_URL = "https://economicfreedom.heritage.org/assets/data/csv/ef-country-scores.csv";
const NAMES_URL = "https://economicfreedom.heritage.org/assets/data/csv/ef-country-names.csv";

const GEOS = new Set(
  "ARG BLZ BOL BRA CHL COL CRI CUB DOM ECU GTM GUY HND HTI JAM MEX NIC PAN PER PRY SLV SUR TTO URY VEN".split(" "),
);

// Heritage country-page slug per ISO3 (name_web column) — for deep-links.
const HERITAGE_SLUGS: Record<string, string> = {
  ARG: "argentina", BLZ: "belize", BOL: "bolivia", BRA: "brazil", CHL: "chile",
  COL: "colombia", CRI: "costa-rica", CUB: "cuba", DOM: "dominican-rep", ECU: "ecuador",
  GTM: "guatemala", GUY: "guyana", HND: "honduras", HTI: "haiti", JAM: "jamaica",
  MEX: "mexico", NIC: "nicaragua", PAN: "panama", PER: "peru", PRY: "paraguay",
  SLV: "el-salvador", SUR: "suriname", TTO: "trinidad-tobago", URY: "uruguay", VEN: "venezuela",
};

// Heritage CSV column → our factor key/label (verbatim column names).
const FACTORS: { col: string; key: string; label_es: string }[] = [
  { col: "Property Rights", key: "property_rights", label_es: "Derechos de propiedad" },
  { col: "Judicial Effectiveness", key: "judicial_effectiveness", label_es: "Eficacia judicial" },
  { col: "Government Integrity", key: "government_integrity", label_es: "Integridad del gobierno" },
  { col: "Monetary Freedom", key: "monetary_freedom", label_es: "Libertad monetaria" },
  { col: "Financial Freedom", key: "financial_freedom", label_es: "Libertad financiera" },
  { col: "Investment Freedom", key: "investment_freedom", label_es: "Libertad de inversión" },
  { col: "Business Freedom", key: "business_freedom", label_es: "Libertad de empresa" },
  { col: "Trade Freedom", key: "trade_freedom", label_es: "Libertad comercial" },
  { col: "Labor Freedom", key: "labor_freedom", label_es: "Libertad laboral" },
];

// 3 readable buckets (Futuros grouping of Heritage's official factors).
const BUCKETS: { key: string; label_es: string; blurb_es: string; factors: string[] }[] = [
  {
    key: "propiedad_estado_derecho",
    label_es: "Derechos de propiedad y Estado de derecho económico",
    blurb_es: "Protección de la propiedad, eficacia judicial e integridad del gobierno.",
    factors: ["property_rights", "judicial_effectiveness", "government_integrity"],
  },
  {
    key: "libertad_monetaria_financiera",
    label_es: "Libertad monetaria y financiera",
    blurb_es: "Estabilidad monetaria, apertura financiera y libertad de inversión — el eje monetario.",
    factors: ["monetary_freedom", "financial_freedom", "investment_freedom"],
  },
  {
    key: "apertura_mercado",
    label_es: "Apertura de mercado y empresa",
    blurb_es: "Libertad para emprender, comerciar y contratar.",
    factors: ["business_freedom", "trade_freedom", "labor_freedom"],
  },
];

function parseCSV(text: string): Record<string, string>[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.length);
  const headers = lines[0].split(",");
  return lines.slice(1).map((line) => {
    // Heritage CSV has no embedded commas in fields; simple split is safe.
    const cells = line.split(",");
    const row: Record<string, string> = {};
    headers.forEach((h, i) => (row[h] = cells[i]));
    return row;
  });
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (futuros-ingest)" } });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.text();
}

function num(s: string | undefined): number | null {
  if (s == null || s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
const round = (n: number) => Math.round(n * 10) / 10;

async function main() {
  const now = new Date().toISOString();
  const [scoresText, namesText] = await Promise.all([fetchText(SCORES_URL), fetchText(NAMES_URL)]);
  const scores = parseCSV(scoresText);
  const names = parseCSV(namesText);
  const slugToIso = new Map(names.map((r) => [r.name_web, r.name_ISO3166_3]));

  // group rows by ISO
  const byIso = new Map<string, Record<string, string>[]>();
  for (const r of scores) {
    const iso = slugToIso.get(r.name_web);
    if (iso && GEOS.has(iso)) {
      (byIso.get(iso) ?? byIso.set(iso, []).get(iso)!).push(r);
    }
  }

  const deepLink = (iso: string) =>
    `https://economicfreedom.heritage.org/pages/country-pages/${HERITAGE_SLUGS[iso]}.html`;

  const geographies: Record<string, any> = {};
  const newCitations: any[] = [];

  for (const iso of GEOS) {
    const rows = (byIso.get(iso) ?? []).sort((a, b) => Number(a.Year) - Number(b.Year));
    if (rows.length === 0) continue;
    const latest = rows[rows.length - 1];
    const year = Number(latest.Year);
    const link = deepLink(iso);

    // factor latest values + delta (5y)
    const factors: Record<string, any> = {};
    const prev = rows.find((r) => Number(r.Year) === year - 5);
    for (const f of FACTORS) {
      const v = num(latest[f.col]);
      if (v == null) continue;
      const pv = prev ? num(prev[f.col]) : null;
      factors[f.key] = { label_es: f.label_es, value: round(v), delta: pv != null ? round(v - pv) : null };
      newCitations.push({
        id: `heritage-${f.key}-${iso.toLowerCase()}-${year}`,
        source: "The Heritage Foundation — Index of Economic Freedom",
        title: `${f.label_es} (${f.col}) — ${iso}, ${year}`,
        url: link,
        retrieved_at: now,
        year,
      });
    }

    // buckets = mean of present factors
    const buckets: Record<string, any> = {};
    for (const b of BUCKETS) {
      const vals = b.factors.map((k) => factors[k]?.value).filter((v): v is number => v != null);
      buckets[b.key] = {
        label_es: b.label_es,
        blurb_es: b.blurb_es,
        score: vals.length ? round(vals.reduce((a, c) => a + c, 0) / vals.length) : null,
      };
    }

    // overall (official Heritage summary) + series 2000+
    const overall = num(latest.Overall);
    const overallSeries = rows
      .filter((r) => Number(r.Year) >= 2000 && num(r.Overall) != null)
      .map((r) => ({ year: Number(r.Year), score: round(num(r.Overall)!) }));
    const overallPrev = rows.find((r) => Number(r.Year) === year - 5);
    newCitations.push({
      id: `heritage-overall-${iso.toLowerCase()}-${year}`,
      source: "The Heritage Foundation — Index of Economic Freedom",
      title: `Libertad económica (Overall Economic Freedom) — ${iso}, ${year}`,
      url: link,
      retrieved_at: now,
      year,
    });

    geographies[iso] = {
      overall: overall != null ? round(overall) : null,
      overall_series: overallSeries,
      overall_delta_5y: overall != null && overallPrev && num(overallPrev.Overall) != null
        ? round(overall - num(overallPrev.Overall)!)
        : null,
      rank_world: num(latest.rankWorld),
      year,
      source_url: link,
      buckets,
      factors,
    };
  }

  const isos = Object.keys(geographies);
  const overalls = isos.map((g) => geographies[g].overall).filter((v): v is number => v != null).sort((a, b) => a - b);
  const median = overalls.length ? overalls[Math.floor(overalls.length / 2)] : null;
  const ranked = isos.filter((g) => geographies[g].overall != null).sort((a, b) => geographies[b].overall - geographies[a].overall);

  const out = {
    generated_at: now,
    source: "The Heritage Foundation — Index of Economic Freedom",
    method:
      "Puntuaciones oficiales del Índice de Libertad Económica de la Heritage Foundation (0–100, mayor = más libre), factores agrupados por Futuros en tres ejes legibles. No hay re-normalización: son las cifras publicadas por Heritage. Cobertura 25/25. El eje monetario/financiero operacionaliza la dimensión de libertad monetaria.",
    scope: "25 economías de América Latina y el Caribe",
    buckets: BUCKETS.map((b) => ({ key: b.key, label_es: b.label_es, blurb_es: b.blurb_es, factors: b.factors })),
    factors: FACTORS.map((f) => ({ key: f.key, label_es: f.label_es })),
    regional: { overall_median: median, best: ranked[0] ?? null, worst: ranked[ranked.length - 1] ?? null, n_scored: isos.length },
    geographies,
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT_FILE, JSON.stringify(out, null, 2));

  // merge citations (dedupe/refresh by id)
  const existing = JSON.parse(await fs.readFile(CITATIONS_FILE, "utf8")) as any[];
  const byId = new Map(existing.map((c) => [c.id, c]));
  let added = 0;
  for (const c of newCitations) {
    if (!byId.has(c.id)) added++;
    byId.set(c.id, c);
  }
  await fs.writeFile(CITATIONS_FILE, JSON.stringify(Array.from(byId.values()), null, 2));

  console.log(
    `✓ economic-freedom.json — ${isos.length}/25 · libertad económica mediana ${median} · best=${ranked[0]} worst=${ranked[ranked.length - 1]} · +${added} citas`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
