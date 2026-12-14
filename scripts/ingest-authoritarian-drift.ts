/**
 * ingest-authoritarian-drift.ts — Authoritarian-Drift Tracker (HRF "Tyranny Tracker"
 * mirror) computed from V-Dem CY-Core v16.
 *
 * Three pillars of freedom, each a 0–100 score (higher = freer):
 *   1. Electoral competition  (free/fair elections, multipartism, no intimidation/irregularities, elected regime)
 *   2. Freedom of dissent     (freedom of expression & alt info, no media censorship, no journalist harassment,
 *                              freedom of discussion, no CSO repression)
 *   3. Institutional accountability (horizontal accountability, high/lower-court independence,
 *                              legislative oversight, judicial constraints on executive)
 *
 * For each country and pillar we emit:
 *   - score_now      (latest available year)
 *   - score_past     (~10 years earlier)
 *   - drift          (score_now - score_past; NEGATIVE = authoritarian backsliding)
 * plus a composite freedom score (mean of the 3 pillars), a composite drift, and the
 * pillar that dropped most (worst_pillar).
 *
 * NORMALIZATION: V-Dem ships two column families —
 *   - interval "x-vars" already on 0–1 (v2x_*, v2xel_*): used directly ×100, direction = higher-better.
 *   - ordinal indicators (v2el*, v2me*, v2cl*, v2cs*, v2ju*, v2lg*): measurement-model point estimates
 *     roughly on a z-scale (~ -4..+4). We min-max normalize each such variable across all 24 country-years
 *     used (both endpoints, all countries) to 0–100, applying direction (some are inverted: intimidation,
 *     irregularities, censorship, journalist harassment, CSO repression are BAD → inverted so higher = freer).
 * Pillar score = mean of its normalized member variables.
 *
 * Coverage: V-Dem does not code Belice (BLZ) → 24/25.
 *
 * Output:
 *   public/data/democracy/authoritarian-drift.json
 *   public/data/democracy/authoritarian-drift.citations.json
 *
 * Run: bun run scripts/ingest-authoritarian-drift.ts
 */
import { inflateRawSync } from "node:zlib";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "data", "democracy");
const OUT = path.join(OUT_DIR, "authoritarian-drift.json");
const OUT_CIT = path.join(OUT_DIR, "authoritarian-drift.citations.json");

const URL = "https://www.v-dem.net/media/datasets/V-Dem-CY-Core-v16_csv.zip";
const OURS = new Set(["ARG","BLZ","BOL","BRA","CHL","COL","CRI","CUB","DOM","ECU","SLV","GTM","GUY","HTI","HND","JAM","MEX","NIC","PAN","PRY","PER","SUR","TTO","URY","VEN"]);

// Country display names (ES)
const NAME_ES: Record<string, string> = {
  ARG:"Argentina", BOL:"Bolivia", BRA:"Brasil", CHL:"Chile", COL:"Colombia", CRI:"Costa Rica",
  CUB:"Cuba", DOM:"República Dominicana", ECU:"Ecuador", SLV:"El Salvador", GTM:"Guatemala",
  GUY:"Guyana", HTI:"Haití", HND:"Honduras", JAM:"Jamaica", MEX:"México", NIC:"Nicaragua",
  PAN:"Panamá", PRY:"Paraguay", PER:"Perú", SUR:"Surinam", TTO:"Trinidad y Tobago",
  URY:"Uruguay", VEN:"Venezuela",
};

// V-Dem country page slugs for deep-link citations
const VDEM_SLUG: Record<string, string> = {
  ARG:"argentina", BOL:"bolivia", BRA:"brazil", CHL:"chile", COL:"colombia", CRI:"costa-rica",
  CUB:"cuba", DOM:"dominican-republic", ECU:"ecuador", SLV:"el-salvador", GTM:"guatemala",
  GUY:"guyana", HTI:"haiti", HND:"honduras", JAM:"jamaica", MEX:"mexico", NIC:"nicaragua",
  PAN:"panama", PRY:"paraguay", PER:"peru", SUR:"suriname", TTO:"trinidad-and-tobago",
  URY:"uruguay", VEN:"venezuela",
};

type Dir = 1 | -1; // 1 = higher is freer, -1 = higher is worse (invert)
type VarSpec = { col: string; label_es: string; xvar: boolean; dir: Dir };
type Pillar = { id: string; label_es: string; label_en: string; vars: VarSpec[] };

const PILLARS: Pillar[] = [
  {
    id: "electoral_competition",
    label_es: "Competencia electoral",
    label_en: "Electoral competition",
    vars: [
      { col: "v2elfrfair",  label_es: "Elecciones libres y justas", xvar: false, dir: 1 },
      { col: "v2elmulpar",  label_es: "Multipartidismo", xvar: false, dir: 1 },
      { col: "v2elintim",   label_es: "Ausencia de intimidación al votante", xvar: false, dir: 1 },
      { col: "v2elirreg",   label_es: "Ausencia de irregularidades electorales", xvar: false, dir: 1 },
      { col: "v2x_elecreg", label_es: "Régimen electoral vigente", xvar: true, dir: 1 },
    ],
  },
  {
    id: "freedom_of_dissent",
    label_es: "Libertad de disenso",
    label_en: "Freedom of dissent",
    vars: [
      { col: "v2x_freexp_altinf", label_es: "Libertad de expresión e información alternativa", xvar: true, dir: 1 },
      { col: "v2mecenefm", label_es: "Ausencia de censura de medios", xvar: false, dir: 1 },
      { col: "v2meharjrn", label_es: "Ausencia de acoso a periodistas", xvar: false, dir: 1 },
      { col: "v2cldiscm",  label_es: "Libertad de discusión (hombres)", xvar: false, dir: 1 },
      { col: "v2csreprss", label_es: "Ausencia de represión a la sociedad civil", xvar: false, dir: 1 },
    ],
  },
  {
    id: "institutional_accountability",
    label_es: "Rendición de cuentas institucional",
    label_en: "Institutional accountability",
    vars: [
      // v2x_horacc in CY-Core is a z-scale point estimate (~-2.3..+2.3), NOT a
      // 0–1 index — so min-max normalize it like the ordinals (xvar:false),
      // else val*100 saturates and pins real democracies (DOM/MEX/GUY/BOL) to 0.
      { col: "v2x_horacc", label_es: "Rendición de cuentas horizontal", xvar: false, dir: 1 },
      { col: "v2juhcind",  label_es: "Independencia de la alta corte", xvar: false, dir: 1 },
      { col: "v2juncind",  label_es: "Independencia de tribunales inferiores", xvar: false, dir: 1 },
      { col: "v2lgotovst", label_es: "Supervisión legislativa del ejecutivo", xvar: false, dir: 1 },
      { col: "v2x_jucon",  label_es: "Restricciones judiciales al ejecutivo", xvar: true, dir: 1 },
    ],
  },
];

const ALL_VARS = PILLARS.flatMap((p) => p.vars);
const DRIFT_WINDOW = 10;

function unzipFindCsv(buf: Buffer): Buffer | null {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const cdCount = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < cdCount; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    if (name.toLowerCase().endsWith(".csv")) {
      if (buf.readUInt32LE(localOff) !== 0x04034b50) return null;
      const lhNameLen = buf.readUInt16LE(localOff + 26);
      const lhExtraLen = buf.readUInt16LE(localOff + 28);
      const dataStart = localOff + 30 + lhNameLen + lhExtraLen;
      const comp = buf.subarray(dataStart, dataStart + compSize);
      return method === 0 ? Buffer.from(comp) : method === 8 ? inflateRawSync(comp) : null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

function extractCsvFields(line: string, wanted: Set<number>, maxIdx: number): Record<number, string> {
  const out: Record<number, string> = {};
  let field = "", inQ = false, idx = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') { if (line[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { if (wanted.has(idx)) out[idx] = field; field = ""; idx++; if (idx > maxIdx) return out; }
    else field += c;
  }
  if (wanted.has(idx)) out[idx] = field;
  return out;
}

async function main() {
  console.log("[drift] downloading V-Dem CY-Core zip…");
  const res = await fetch(URL, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  const raw = Buffer.from(await res.arrayBuffer());
  console.log(`[drift] ${(raw.length / 1e6).toFixed(1)}MB zip; inflating…`);
  let csvBuf = unzipFindCsv(raw);
  if (!csvBuf) throw new Error("no CSV in zip");
  const text = csvBuf.toString("utf8");
  csvBuf = null;
  console.log(`[drift] CSV ${(text.length / 1e6).toFixed(0)}MB; parsing…`);

  const nl = text.indexOf("\n");
  const header = extractCsvFields(text.slice(0, nl), new Set(Array.from({ length: 4500 }, (_, i) => i)), 4500);
  const headerArr: string[] = [];
  for (const k of Object.keys(header)) headerArr[Number(k)] = header[Number(k)];
  const idxIso = headerArr.indexOf("country_text_id");
  const idxYear = headerArr.indexOf("year");
  if (idxIso < 0 || idxYear < 0) throw new Error("missing country_text_id/year");

  const colIdx: Record<string, number> = {};
  const missing: string[] = [];
  for (const v of ALL_VARS) {
    const i = headerArr.indexOf(v.col);
    if (i < 0) missing.push(v.col);
    colIdx[v.col] = i;
  }
  if (missing.length) throw new Error("missing V-Dem columns: " + missing.join(", "));

  const wanted = new Set<number>([idxIso, idxYear, ...ALL_VARS.map((v) => colIdx[v.col])]);
  const maxIdx = Math.max(...wanted);

  // raw[iso][year][col] = number
  const rawData: Record<string, Record<number, Record<string, number>>> = {};
  let latestYearGlobal = 0;
  let pos = nl + 1;
  while (pos < text.length) {
    let end = text.indexOf("\n", pos); if (end < 0) end = text.length;
    const line = text.slice(pos, end); pos = end + 1;
    if (!line) continue;
    const f = extractCsvFields(line, wanted, maxIdx);
    const iso = (f[idxIso] ?? "").trim().toUpperCase();
    if (!OURS.has(iso)) continue;
    const year = parseInt(f[idxYear] ?? "", 10);
    if (!Number.isFinite(year) || year < 1990) continue;
    const rec: Record<string, number> = {};
    for (const v of ALL_VARS) {
      const val = Number(f[colIdx[v.col]]);
      if (Number.isFinite(val)) rec[v.col] = val;
    }
    (rawData[iso] ||= {})[year] = rec;
    if (year > latestYearGlobal) latestYearGlobal = year;
  }

  // Determine, per country, latest year and the ~10-yr-prior year with data.
  const yearNow: Record<string, number> = {};
  const yearPast: Record<string, number> = {};
  for (const iso of Object.keys(rawData)) {
    const years = Object.keys(rawData[iso]).map(Number).sort((a, b) => a - b);
    const ny = years[years.length - 1];
    yearNow[iso] = ny;
    const target = ny - DRIFT_WINDOW;
    // closest year <= target, else earliest available
    let py = years.filter((y) => y <= target).pop();
    if (py === undefined) py = years[0];
    yearPast[iso] = py;
  }

  // Min-max normalization ranges for NON-xvar (ordinal) columns, computed across all
  // country-values used (every country's now+past raw values) so the scale is stable.
  const ranges: Record<string, { min: number; max: number }> = {};
  for (const v of ALL_VARS) {
    if (v.xvar) continue;
    let mn = Infinity, mx = -Infinity;
    for (const iso of Object.keys(rawData)) {
      for (const y of [yearNow[iso], yearPast[iso]]) {
        const val = rawData[iso][y]?.[v.col];
        if (val !== undefined) { mn = Math.min(mn, val); mx = Math.max(mx, val); }
      }
    }
    ranges[v.col] = { min: mn, max: mx };
  }

  function norm(iso: string, year: number, v: VarSpec): number | null {
    const val = rawData[iso]?.[year]?.[v.col];
    if (val === undefined) return null;
    let n: number;
    if (v.xvar) {
      n = val * 100; // 0–1 → 0–100 (higher better already)
    } else {
      const r = ranges[v.col];
      const span = r.max - r.min;
      n = span > 0 ? ((val - r.min) / span) * 100 : 50;
    }
    if (v.dir === -1) n = 100 - n;
    return Math.max(0, Math.min(100, n));
  }

  function pillarScore(iso: string, year: number, pil: Pillar): { score: number | null; vars: Record<string, number> } {
    const vals: number[] = [];
    const detail: Record<string, number> = {};
    for (const v of pil.vars) {
      const n = norm(iso, year, v);
      if (n !== null) { vals.push(n); detail[v.col] = Math.round(n * 10) / 10; }
    }
    return { score: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null, vars: detail };
  }

  const countries = Object.keys(rawData).sort();
  const rows = countries.map((iso) => {
    const ny = yearNow[iso], py = yearPast[iso];
    const pillars = PILLARS.map((pil) => {
      const now = pillarScore(iso, ny, pil);
      const past = pillarScore(iso, py, pil);
      const scoreNow = now.score;
      const scorePast = past.score;
      const drift = scoreNow !== null && scorePast !== null ? scoreNow - scorePast : null;
      return {
        id: pil.id,
        label_es: pil.label_es,
        label_en: pil.label_en,
        score_now: scoreNow !== null ? Math.round(scoreNow * 10) / 10 : null,
        score_past: scorePast !== null ? Math.round(scorePast * 10) / 10 : null,
        drift: drift !== null ? Math.round(drift * 10) / 10 : null,
        vars_now: now.vars,
      };
    });
    const nowScores = pillars.map((p) => p.score_now).filter((x): x is number => x !== null);
    const pastScores = pillars.map((p) => p.score_past).filter((x): x is number => x !== null);
    const composite_now = nowScores.length ? Math.round((nowScores.reduce((a, b) => a + b, 0) / nowScores.length) * 10) / 10 : null;
    const composite_past = pastScores.length ? Math.round((pastScores.reduce((a, b) => a + b, 0) / pastScores.length) * 10) / 10 : null;
    const composite_drift = composite_now !== null && composite_past !== null ? Math.round((composite_now - composite_past) * 10) / 10 : null;
    // worst pillar = most negative drift (biggest decline)
    let worst_pillar: string | null = null;
    let worst = Infinity;
    for (const p of pillars) {
      if (p.drift !== null && p.drift < worst) { worst = p.drift; worst_pillar = p.id; }
    }
    return {
      iso,
      name_es: NAME_ES[iso] ?? iso,
      year_now: ny,
      year_past: py,
      pillars,
      composite_now,
      composite_past,
      composite_drift,
      worst_pillar,
      // tyranny-risk 0–100: higher = more authoritarian (inverse of composite freedom)
      tyranny_risk: composite_now !== null ? Math.round((100 - composite_now) * 10) / 10 : null,
    };
  });

  // Rank by drift (most negative first = fastest backsliding)
  rows.sort((a, b) => {
    const da = a.composite_drift ?? 0, db = b.composite_drift ?? 0;
    return da - db;
  });

  const out = {
    generated_at: new Date().toISOString(),
    source: "V-Dem — Varieties of Democracy (Country-Year Core v16)",
    source_url: "https://www.v-dem.net/data/the-v-dem-dataset/",
    title_es: "Deriva autoritaria",
    title_en: "Authoritarian drift",
    method:
      "Réplica Futuros del Tyranny Tracker de la Human Rights Foundation, computada desde V-Dem CY-Core v16. " +
      "Tres pilares de libertad (0–100, mayor = más libre): competencia electoral, libertad de disenso y rendición de cuentas institucional. " +
      "Variables de índice (v2x_*) usadas directamente ×100; indicadores ordinales normalizados min-max 0–100 a través de las 24 economías. " +
      "V-Dem codifica todos los indicadores con mayor = más democrático (p. ej. v2mecenefm=4 significa ausencia de censura), por lo que no se aplican inversiones. " +
      "El puntaje de cada pilar es el promedio de sus variables. La 'deriva' es el cambio en ~10 años (negativo = retroceso autoritario). " +
      "Riesgo de tiranía = 100 − puntaje compuesto de libertad. Cobertura 24/25 (V-Dem no codifica Belice).",
    scope: "24 economías de América Latina y el Caribe (Belice no codificado por V-Dem)",
    drift_window_years: DRIFT_WINDOW,
    latest_year: latestYearGlobal,
    pillars: PILLARS.map((p) => ({
      id: p.id, label_es: p.label_es, label_en: p.label_en,
      vars: p.vars.map((v) => ({ col: v.col, label_es: v.label_es, inverted: v.dir === -1 })),
    })),
    countries,
    rows,
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(out, null, 2) + "\n");

  // Citations: one per country deep-linking to its V-Dem country graph page.
  const retrieved = new Date().toISOString();
  const citations = countries.map((iso) => ({
    id: `vdem-drift-${iso.toLowerCase()}`,
    source: "V-Dem — Varieties of Democracy (Country-Year Core v16)",
    title: `V-Dem — Perfil de ${NAME_ES[iso] ?? iso} (deriva autoritaria)`,
    url: `https://www.v-dem.net/data_analysis/CountryGraph/`,
    retrieved_at: retrieved,
    year: latestYearGlobal,
  }));
  // plus a dataset-level citation
  citations.unshift({
    id: "vdem-drift-dataset",
    source: "V-Dem — Varieties of Democracy (Country-Year Core v16)",
    title: "V-Dem Country-Year Core dataset v16 (1789–2025)",
    url: "https://www.v-dem.net/data/the-v-dem-dataset/",
    retrieved_at: retrieved,
    year: latestYearGlobal,
  });
  await fs.writeFile(OUT_CIT, JSON.stringify(citations, null, 2) + "\n");

  console.log(`[drift] ${countries.length} countries, latest year ${latestYearGlobal} → ${path.relative(ROOT, OUT)}`);
  console.log("[drift] fastest backsliders (composite drift):");
  for (const r of rows.slice(0, 6)) {
    console.log(`  ${r.iso} ${r.name_es}: now ${r.composite_now} drift ${r.composite_drift} worst=${r.worst_pillar}`);
  }
  console.log("[drift] freest now (top composite):");
  const byNow = [...rows].sort((a, b) => (b.composite_now ?? 0) - (a.composite_now ?? 0));
  for (const r of byNow.slice(0, 4)) console.log(`  ${r.iso} ${r.name_es}: ${r.composite_now}`);
  console.log("[drift] least free now (bottom composite):");
  for (const r of byNow.slice(-4)) console.log(`  ${r.iso} ${r.name_es}: ${r.composite_now} tyranny_risk ${r.tyranny_risk}`);
}

main().catch((e) => { console.error("[drift]", e.message); process.exit(1); });
