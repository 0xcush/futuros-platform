/**
 * RSF World Press Freedom Index — historical bridge into parameter-cache.
 *
 * `scripts/ingest-press-freedom.ts` already writes the CURRENT year's RSF
 * scores (+ the five 2022+ context indicators) to the isolated
 * `public/data/democracy/press-freedom.json` side file, one CSV fetch. That
 * file is real and cited, but it never reaches `get_parameter_data` (the chat
 * tool reads `public/data/parameter-cache/**`) and it carries no history — a
 * fresh run overwrites the prior year in place.
 *
 * This adapter fills both gaps: it walks RSF's own per-year CSV archive
 * (`import_classement/{year}.csv`, one small HTTP GET per year, verified live
 * 2026-08-24) from 2013 through the current edition and returns a genuine
 * multi-year SeriesPoint[] per country — the thing `ingest-multisource.ts`
 * actually needs to append a real trend line to a parameter-cache cell.
 *
 * Two CSV eras on the SAME wire format (';'-delimited, Windows-1252, comma
 * decimals, ISO3 column) that this adapter reconciles instead of picking one:
 *   - 2013-2021 ("Year (N);ISO;Rank N;Score N;…"): RSF's pre-2022 methodology.
 *     No context breakdown. The score column is literally "Score N".
 *   - 2022-2024 ("ISO;Score;Rank;Political Context;…"): the 2022+ methodology
 *     (five contextual sub-indicators). Score column is plain "Score".
 *   - 2025-2026 ("ISO;Score 2025;Rank;…" / "…Score 2026;…"): same 2022+
 *     methodology, but the score column is now year-suffixed.
 * All three eras publish the SAME 0-100 scale, higher = freer (verified:
 * 2013's #1 Finland scores 93.62, 2021's #1 Norway scores 93.28, 2026's a
 * comparable range) — RSF itself presents one continuous history on its site,
 * so concatenating the three eras into one series is what the publisher does,
 * not an invented splice. The five context columns only exist from 2022 on;
 * pre-2022 years simply contribute no context point for that year (dropped,
 * never faked) rather than blocking the whole series.
 *
 * Coverage: 2014-2026 are 25/25; 2013 is 24/25 (RSF's 2013 edition has no
 * Belize row at all — a real gap in that one vintage, not a parse failure).
 *
 * Citation ids reuse the EXACT prefixes `ingest-press-freedom.ts` already
 * mints (`rsf-score-…`, `rsf-political-…`, …) and `RSF`/`ndgain-`-style
 * built-in rules in `inferSourceKey` (src/lib/source-registry.ts) already
 * route them to the `RSF` source record — no registry edit needed, the key
 * and its per-country `url_template` (RSF_COUNTRY_SLUGS) already exist.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, toSeries,
} from "../../lib";

const ISO3 = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU", "GTM",
  "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY", "SLV", "SUR",
  "TTO", "URY", "VEN",
] as const;

/** RSF country-page slugs (rsf.org/en/country/{slug}) — mirrors ingest-press-freedom.ts. */
const RSF_SLUGS: Record<string, string> = {
  ARG: "argentina", BLZ: "belize", BOL: "bolivia", BRA: "brazil", CHL: "chile",
  COL: "colombia", CRI: "costa-rica", CUB: "cuba", DOM: "dominican-republic", ECU: "ecuador",
  GTM: "guatemala", GUY: "guyana", HND: "honduras", HTI: "haiti", JAM: "jamaica",
  MEX: "mexico", NIC: "nicaragua", PAN: "panama", PER: "peru", PRY: "paraguay",
  SLV: "el-salvador", SUR: "suriname", TTO: "trinidad-and-tobago", URY: "uruguay", VEN: "venezuela",
};

const YEAR_START = 2013;
const YEAR_END = new Date().getUTCFullYear();

interface ContextSpec { col: string; slug: string; label_es: string; label_en: string }
const CONTEXTS: ContextSpec[] = [
  { col: "Political Context", slug: "political", label_es: "Libertad de prensa: contexto político", label_en: "Press freedom: political context" },
  { col: "Economic Context", slug: "economic", label_es: "Libertad de prensa: contexto económico", label_en: "Press freedom: economic context" },
  { col: "Legal Context", slug: "legal", label_es: "Libertad de prensa: contexto legal", label_en: "Press freedom: legal context" },
  { col: "Social Context", slug: "social", label_es: "Libertad de prensa: contexto sociocultural", label_en: "Press freedom: sociocultural context" },
  { col: "Safety", slug: "safety", label_es: "Libertad de prensa: seguridad de periodistas", label_en: "Press freedom: journalist safety" },
];

// comma-decimal → float ("45,23" → 45.23), matches ingest-press-freedom.ts.
function num(s: string | undefined): number | null {
  if (s == null || s === "") return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** ';'-delimited, no quoting on this wire (verified across all 14 editions). */
function parseCsv(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.length);
  if (!lines.length) return [];
  const headers = lines[0].split(";");
  return lines.slice(1).map((line) => {
    const cells = line.split(";");
    const row: Record<string, string> = {};
    headers.forEach((h, i) => (row[h] = cells[i]));
    return row;
  });
}

async function fetchYear(year: number): Promise<Record<string, string>[] | null> {
  const url = `https://rsf.org/sites/default/files/import_classement/${year}.csv`;
  const buf = await fetchBuffer(url, { timeoutMs: 30_000 });
  if (!buf) return null;
  // Windows-1252 / ISO-8859-1 encoded; strip the BOM some editions carry.
  let text = new TextDecoder("windows-1252").decode(buf);
  text = text.replace(/^ï»¿/, "");
  const rows = parseCsv(text);
  return rows.length ? rows : null;
}

/** The score column name has changed twice: "Score N" → "Score" → "Score {year}". */
function scoreColumn(year: number, headers: string[]): string | null {
  if (headers.includes(`Score ${year}`)) return `Score ${year}`;
  if (headers.includes("Score")) return "Score";
  if (headers.includes("Score N")) return "Score N";
  return null;
}

async function run(): Promise<IndicatorData[]> {
  const scorePts = new Map<string, Array<{ year: number; value: number | null }>>();
  const contextPts: Record<string, Map<string, Array<{ year: number; value: number | null }>>> = {};
  for (const c of CONTEXTS) contextPts[c.slug] = new Map();

  let yearsOk = 0;
  for (let year = YEAR_START; year <= YEAR_END; year++) {
    const rows = await fetchYear(year);
    if (!rows) { console.warn(`  [rsf] ${year}: fetch failed — skipped`); continue; }
    const headers = Object.keys(rows[0] ?? {});
    const col = scoreColumn(year, headers);
    if (!col) { console.warn(`  [rsf] ${year}: no recognizable score column — skipped`); continue; }

    let got = 0;
    for (const r of rows) {
      const iso = r.ISO;
      if (!iso || !(ISO3 as readonly string[]).includes(iso)) continue;
      const score = num(r[col]);
      if (score == null) continue;
      const pts = scorePts.get(iso) ?? [];
      pts.push({ year, value: score });
      scorePts.set(iso, pts);
      got++;

      for (const c of CONTEXTS) {
        if (!(c.col in r)) continue;
        const v = num(r[c.col]);
        if (v == null) continue;
        const m = contextPts[c.slug];
        const cp = m.get(iso) ?? [];
        cp.push({ year, value: v });
        m.set(iso, cp);
      }
    }
    yearsOk++;
    console.log(`  [rsf] ${year}: ${got}/${ISO3.length} countries (col="${col}")`);
  }

  if (yearsOk < 2) {
    console.warn("  [rsf] fewer than 2 editions fetched — refusing to bake a near-empty series");
    return [];
  }

  const round1 = (n: number) => Math.round(n * 10) / 10;
  const out: IndicatorData[] = [];

  const scoreByCountry = new Map<string, SeriesPoint[]>();
  for (const [iso, pts] of scorePts) {
    const series = toSeries(pts.map((p) => ({ year: p.year, value: p.value == null ? null : round1(p.value) })));
    if (series.length >= 2) scoreByCountry.set(iso, series);
  }
  if (scoreByCountry.size >= 8) {
    const spec: IndicatorSpec = {
      id: "rsf_press_freedom_score",
      label_es: "Libertad de prensa (RSF, 0–100)",
      label_en: "Press freedom (RSF World Press Freedom Index, 0–100)",
      unit: "índice 0–100 (mayor = más libre)",
      good_direction: "up",
      pillars: ["gobernanza-democratica"],
      source_key: "RSF",
      source_name: "RSF · Clasificación Mundial de la Libertad de Prensa",
      citation_prefix: "rsf-score",
      source_url: (iso3: string) =>
        RSF_SLUGS[iso3] ? `https://rsf.org/en/country/${RSF_SLUGS[iso3]}` : "https://rsf.org/en/index",
    };
    out.push({ spec, byCountry: scoreByCountry });
  } else {
    console.warn(`  [rsf] score: only ${scoreByCountry.size} countries with >=2 obs — skipped`);
  }

  for (const c of CONTEXTS) {
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, pts] of contextPts[c.slug]) {
      const series = toSeries(pts.map((p) => ({ year: p.year, value: p.value == null ? null : round1(p.value) })));
      if (series.length >= 2) byCountry.set(iso, series);
    }
    if (byCountry.size < 8) {
      console.warn(`  [rsf] context "${c.slug}": only ${byCountry.size} countries — skipped`);
      continue;
    }
    const spec: IndicatorSpec = {
      id: `rsf_${c.slug}_context`,
      label_es: c.label_es,
      label_en: c.label_en,
      unit: "índice 0–100 (mayor = más libre)",
      good_direction: "up",
      pillars: ["gobernanza-democratica"],
      source_key: "RSF",
      source_name: "RSF · Clasificación Mundial de la Libertad de Prensa",
      citation_prefix: `rsf-${c.slug}`,
      source_url: (iso3: string) =>
        RSF_SLUGS[iso3] ? `https://rsf.org/en/country/${RSF_SLUGS[iso3]}` : "https://rsf.org/en/index",
    };
    out.push({ spec, byCountry });
  }

  return out;
}

export const rsfPressFreedomAdapter: Adapter = { name: "rsf-press-freedom", run };
