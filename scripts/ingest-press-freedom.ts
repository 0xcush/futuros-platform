/**
 * Ingest the RSF (Reporters Without Borders) World Press Freedom Index for the
 * 25 LAC economies. Press freedom = the individual-liberty / free-expression
 * dimension of freedom (on TRF's core-principles list). 25/25 coverage.
 *
 * Source: rsf.org/sites/default/files/import_classement/{year}.csv
 *   ';'-delimited, Windows-1252 encoded, comma decimal separator, ISO3 codes.
 *   Columns: ISO, Score, Rank, + 5 contexts (Political/Economic/Legal/Social/
 *   Safety) each 0–100, + rank/score evolution vs prior year.
 *
 * We present RSF's official 0–100 scores (higher = freer), cited + deep-linked
 * to each country's RSF page. Complementary layer, not folded into the IRD.
 *
 * Output: public/data/democracy/press-freedom.json  (+ rsf-… citations)
 * Usage: bun run scripts/ingest-press-freedom.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "data", "democracy");
const OUT_FILE = path.join(OUT_DIR, "press-freedom.json");
const CITATIONS_FILE = path.join(ROOT, "public", "data", "citations.json");
const YEAR = 2026;
const CSV_URL = `https://rsf.org/sites/default/files/import_classement/${YEAR}.csv`;

const GEOS = new Set(
  "ARG BLZ BOL BRA CHL COL CRI CUB DOM ECU GTM GUY HND HTI JAM MEX NIC PAN PER PRY SLV SUR TTO URY VEN".split(" "),
);

const RSF_SLUGS: Record<string, string> = {
  ARG: "argentina", BLZ: "belize", BOL: "bolivia", BRA: "brazil", CHL: "chile",
  COL: "colombia", CRI: "costa-rica", CUB: "cuba", DOM: "dominican-republic", ECU: "ecuador",
  GTM: "guatemala", GUY: "guyana", HND: "honduras", HTI: "haiti", JAM: "jamaica",
  MEX: "mexico", NIC: "nicaragua", PAN: "panama", PER: "peru", PRY: "paraguay",
  SLV: "el-salvador", SUR: "suriname", TTO: "trinidad-and-tobago", URY: "uruguay", VEN: "venezuela",
};

const CONTEXTS: { col: string; key: string; label_es: string }[] = [
  { col: "Political Context", key: "political", label_es: "Contexto político" },
  { col: "Economic Context", key: "economic", label_es: "Contexto económico" },
  { col: "Legal Context", key: "legal", label_es: "Contexto legal" },
  { col: "Social Context", key: "social", label_es: "Contexto sociocultural" },
  { col: "Safety", key: "safety", label_es: "Seguridad de periodistas" },
];

// comma-decimal → float ("45,23" → 45.23)
function num(s: string | undefined): number | null {
  if (s == null || s === "") return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
const round = (n: number) => Math.round(n * 10) / 10;

function parseCSV(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.length);
  const headers = lines[0].split(";");
  return lines.slice(1).map((line) => {
    const cells = line.split(";");
    const row: Record<string, string> = {};
    headers.forEach((h, i) => (row[h] = cells[i]));
    return row;
  });
}

async function main() {
  const now = new Date().toISOString();
  const res = await fetch(CSV_URL, { headers: { "User-Agent": "Mozilla/5.0 (futuros-ingest)" } });
  if (!res.ok) throw new Error(`RSF CSV → ${res.status}`);
  // Windows-1252 / ISO-8859-1 encoded
  const buf = await res.arrayBuffer();
  const text = new TextDecoder("windows-1252").decode(buf);
  const rows = parseCSV(text);

  const geographies: Record<string, any> = {};
  const newCitations: any[] = [];

  for (const r of rows) {
    const iso = r.ISO;
    if (!GEOS.has(iso)) continue;
    const score = num(r["Score 2026"] ?? r[`Score ${YEAR}`]);
    if (score == null) continue;
    const link = `https://rsf.org/en/country/${RSF_SLUGS[iso]}`;

    const contexts: Record<string, any> = {};
    for (const c of CONTEXTS) {
      const v = num(r[c.col]);
      if (v == null) continue;
      contexts[c.key] = { label_es: c.label_es, value: round(v) };
      newCitations.push({
        id: `rsf-${c.key}-${iso.toLowerCase()}-${YEAR}`,
        source: "RSF — Clasificación Mundial de la Libertad de Prensa",
        title: `${c.label_es} (${c.col}) — ${iso}, ${YEAR}`,
        url: link,
        retrieved_at: now,
        year: YEAR,
      });
    }

    geographies[iso] = {
      score: round(score),
      rank: num(r.Rank),
      rank_prev: num(r["Rank N-1"]),
      rank_evolution: num(r["Rank evolution"]),
      score_evolution: num(r["Score evolution"]),
      year: YEAR,
      source_url: link,
      contexts,
    };
    newCitations.push({
      id: `rsf-score-${iso.toLowerCase()}-${YEAR}`,
      source: "RSF — Clasificación Mundial de la Libertad de Prensa",
      title: `Libertad de prensa (World Press Freedom Index) — ${iso}, ${YEAR}`,
      url: link,
      retrieved_at: now,
      year: YEAR,
    });
  }

  const isos = Object.keys(geographies);
  const scores = isos.map((g) => geographies[g].score).filter((v): v is number => v != null).sort((a, b) => a - b);
  const median = scores.length ? scores[Math.floor(scores.length / 2)] : null;
  const ranked = isos.sort((a, b) => geographies[b].score - geographies[a].score);

  const out = {
    generated_at: now,
    source: "RSF (Reporteros Sin Fronteras) — Clasificación Mundial de la Libertad de Prensa",
    method:
      "Puntuación oficial de RSF (0–100, mayor = más libre) y sus cinco indicadores contextuales (político, económico, legal, sociocultural, seguridad de los periodistas). Metodología 2022+. Cobertura 25/25. Capa complementaria de libertad de expresión, no incluida en el IRD numérico.",
    scope: "25 economías de América Latina y el Caribe",
    contexts: CONTEXTS.map((c) => ({ key: c.key, label_es: c.label_es })),
    regional: { score_median: median, best: ranked[0] ?? null, worst: ranked[ranked.length - 1] ?? null, n_scored: isos.length },
    geographies,
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT_FILE, JSON.stringify(out, null, 2));

  const existing = JSON.parse(await fs.readFile(CITATIONS_FILE, "utf8")) as any[];
  const byId = new Map(existing.map((c) => [c.id, c]));
  let added = 0;
  for (const c of newCitations) {
    if (!byId.has(c.id)) added++;
    byId.set(c.id, c);
  }
  await fs.writeFile(CITATIONS_FILE, JSON.stringify(Array.from(byId.values()), null, 2));

  console.log(
    `✓ press-freedom.json — ${isos.length}/25 · mediana ${median} · best=${ranked[0]} worst=${ranked[ranked.length - 1]} · +${added} citas`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
