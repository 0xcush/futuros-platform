/**
 * Ingest: Digital Freedom layer (Freedom-Tech / digital-rights axis)
 * Source: V-Dem Digital Society Project (DSP) v8 — country-year CSV.
 *   https://digitalsocietyproject.org/data/
 *
 * We select 6 on-thesis point-estimate variables (measurement-model interval
 * estimates — the base variable name, WITHOUT _codelow/_codehigh/_sd/_ord/_nr):
 *   v2smgovfilprc — Government Internet filtering in practice (censorship)
 *   v2smgovshut   — Government Internet shut down in practice
 *   v2smgovsm     — Government social media shut down in practice
 *   v2smgovdom    — Government dissemination of false info (domestic)
 *   v2smpardom    — Party dissemination of false info (domestic)
 *   v2smfordom    — Foreign govts dissemination of false info
 *
 * DSP latent point estimates run ~ -4..+4 where HIGHER = MORE free (less
 * censorship / less disinformation). Verified empirically: URY/CHL high (free),
 * CUB/VEN negative (unfree). So no inversion is required — we min-max normalize
 * each variable to 0-100 (higher raw -> higher freedom) across the 24 covered
 * countries at the latest year, then average the 6 sub-scores into a composite
 * "libertad digital" 0-100.
 *
 * Scope: 25 LAC economies (BLZ absent in DSP -> 24/25 covered).
 * Run: bun run scripts/ingest-digital-freedom.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCOPE = ["ARG","BLZ","BOL","BRA","CHL","COL","CRI","CUB","DOM","ECU","GTM","GUY","HND","HTI","JAM","MEX","NIC","PAN","PER","PRY","SLV","SUR","TTO","URY","VEN"];

const VARS: { key: string; label_es: string; label_en: string; desc_es: string }[] = [
  { key: "v2smgovfilprc", label_es: "Censura de internet",        label_en: "Internet censorship (filtering)", desc_es: "Filtrado/bloqueo gubernamental de contenidos en internet" },
  { key: "v2smgovshut",   label_es: "Cortes de internet",         label_en: "Internet shutdowns",              desc_es: "Interrupciones deliberadas del acceso a internet por el gobierno" },
  { key: "v2smgovsm",     label_es: "Cortes de redes sociales",   label_en: "Social-media shutdowns",          desc_es: "Bloqueo gubernamental de plataformas de redes sociales" },
  { key: "v2smgovdom",    label_es: "Desinformación estatal",     label_en: "Government disinformation",       desc_es: "Difusión de información falsa por el gobierno (interna)" },
  { key: "v2smpardom",    label_es: "Desinformación partidaria",  label_en: "Party disinformation",            desc_es: "Difusión de información falsa por partidos políticos" },
  { key: "v2smfordom",    label_es: "Desinformación extranjera",  label_en: "Foreign disinformation",          desc_es: "Difusión de información falsa por gobiernos extranjeros" },
];

const SERIES_FROM = 2000;
const DSP_VERSION = "v8";
const DSP_ZIP_URL = "https://digitalsocietyproject.org/wp-content/uploads/2026/03/DigitalSocietyProject-v8-CSV.zip";
const CSV = `/tmp/dsp/DigitalSocietyProject-${DSP_VERSION}-CSV/DSP_CY_${DSP_VERSION}.csv`;
const OUT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "data", "democracy");

// --- ensure CSV present ---
if (!existsSync(CSV)) {
  console.log(`CSV not found, downloading DSP ${DSP_VERSION}…`);
  execSync(`curl -A "Mozilla/5.0" -L -s -o /tmp/dsp.zip "${DSP_ZIP_URL}"`);
  execSync("rm -rf /tmp/dsp && mkdir -p /tmp/dsp && cd /tmp/dsp && unzip -o /tmp/dsp.zip");
}

// --- parse CSV (RFC-ish; values here are simple numbers / quoted names, no embedded commas in used cols) ---
const raw = readFileSync(CSV, "utf8");
const lines = raw.split(/\r?\n/).filter((l) => l.length > 0);
const header = lines[0].split(",").map((h) => h.replace(/^"|"$/g, ""));
const col = (name: string) => {
  const i = header.indexOf(name);
  if (i < 0) throw new Error(`column not found: ${name}`);
  return i;
};
const ciso = col("country_text_id");
const cyear = col("year");
const varCols = VARS.map((v) => ({ ...v, idx: col(v.key) }));

// rows[iso][year][varkey] = number
type Row = Record<string, number | undefined>;
const data: Record<string, Record<number, Row>> = {};
for (let i = 1; i < lines.length; i++) {
  const f = lines[i].split(",");
  const iso = (f[ciso] || "").replace(/^"|"$/g, "");
  if (!SCOPE.includes(iso)) continue;
  const year = Number(f[cyear]);
  if (!Number.isFinite(year)) continue;
  const row: Row = {};
  for (const vc of varCols) {
    const raw = f[vc.idx];
    const n = raw === "" || raw === undefined ? undefined : Number(raw);
    row[vc.key] = Number.isFinite(n as number) ? (n as number) : undefined;
  }
  (data[iso] ||= {})[year] = row;
}

const covered = SCOPE.filter((c) => data[c] && Object.keys(data[c]).length > 0);
const missing = SCOPE.filter((c) => !covered.includes(c));

// latest year in the dataset (derived, not hardcoded — v8 runs to 2025)
const LATEST = Math.max(...Object.values(data).flatMap((byYear) => Object.keys(byYear).map(Number)));
function latestVal(iso: string, key: string): number | undefined {
  const years = data[iso] ? Object.keys(data[iso]).map(Number).sort((a, b) => b - a) : [];
  for (const y of years) {
    const v = data[iso][y][key];
    if (v !== undefined) return v;
  }
  return undefined;
}

// min-max per variable across covered countries at latest available value
const scale: Record<string, { min: number; max: number }> = {};
for (const v of VARS) {
  const vals = covered.map((c) => latestVal(c, v.key)).filter((x): x is number => x !== undefined);
  scale[v.key] = { min: Math.min(...vals), max: Math.max(...vals) };
}
const norm = (key: string, x: number) => {
  const { min, max } = scale[key];
  if (max === min) return 50;
  return Math.round(((x - min) / (max - min)) * 100 * 10) / 10; // higher raw -> more free
};

// build output
const countries: Record<string, any> = {};
for (const iso of covered) {
  const subs = VARS.map((v) => {
    const rawVal = latestVal(iso, v.key);
    return {
      key: v.key,
      label_es: v.label_es,
      label_en: v.label_en,
      desc_es: v.desc_es,
      raw: rawVal !== undefined ? Math.round(rawVal * 1000) / 1000 : null,
      score: rawVal !== undefined ? norm(v.key, rawVal) : null,
    };
  });
  const scored = subs.filter((s) => s.score !== null).map((s) => s.score as number);
  const composite = scored.length ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length) * 10) / 10 : null;

  // composite series (fixed latest-year scale so trends are comparable)
  const years = Object.keys(data[iso]).map(Number).filter((y) => y >= SERIES_FROM).sort((a, b) => a - b);
  const series: { year: number; score: number }[] = [];
  for (const y of years) {
    const parts: number[] = [];
    for (const v of VARS) {
      const val = data[iso][y][v.key];
      if (val !== undefined) parts.push(norm(v.key, val));
    }
    if (parts.length) series.push({ year: y, score: Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 10) / 10 });
  }

  countries[iso] = { iso, latest_year: LATEST, composite, sub_scores: subs, series };
}

// ranking sanity
const ranked = covered
  .map((c) => ({ c, s: countries[c].composite as number }))
  .sort((a, b) => b.s - a.s);

const out = {
  meta: {
    layer: "digital-freedom",
    title_es: "Libertad digital",
    title_en: "Digital Freedom",
    source: `V-Dem Digital Society Project (DSP) ${DSP_VERSION}`,
    source_url: "https://digitalsocietyproject.org/data/",
    latest_year: LATEST,
    scale: "0-100 (higher = more free); min-max normalized across covered LAC countries",
    variables: VARS.map((v) => ({ key: v.key, label_es: v.label_es, label_en: v.label_en })),
    coverage: `${covered.length}/${SCOPE.length}`,
    missing,
    generated_at: new Date().toISOString(),
  },
  countries,
};

if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(`${OUT_DIR}/digital-freedom.json`, JSON.stringify(out, null, 2));

// citations — one per covered country, VDEM source, prefix vdem-dsp-
const citations = covered.map((iso) => ({
  id: `vdem-dsp-${iso.toLowerCase()}`,
  source: `V-Dem Digital Society Project (DSP) ${DSP_VERSION}`,
  title: `Digital Society Project — Digital freedom indicators, ${iso}`,
  url: "https://digitalsocietyproject.org/data/",
  retrieved_at: new Date().toISOString().slice(0, 10),
  year: LATEST,
}));
writeFileSync(`${OUT_DIR}/digital-freedom.citations.json`, JSON.stringify(citations, null, 2));

console.log(`Coverage ${covered.length}/${SCOPE.length}; missing: ${missing.join(",") || "none"}`);
console.log("Top 5 (freest):", ranked.slice(0, 5).map((r) => `${r.c}=${r.s}`).join(" "));
console.log("Bottom 5 (least free):", ranked.slice(-5).map((r) => `${r.c}=${r.s}`).join(" "));
console.log(`Wrote ${OUT_DIR}/digital-freedom.json (+ .citations.json)`);
