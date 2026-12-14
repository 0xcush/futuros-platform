/**
 * Ingest the Open Budget Survey (International Budget Partnership) for the LAC
 * economies from TWO sources, in this order:
 *
 *   1. History (2006 → 2023): the World Bank Data360 mirror (IBP_OBS). It
 *      carries the full country-year panel at full precision.
 *   2. Current round: IBP's own per-country results page, scraped directly.
 *      Data360 lags IBP by a full round — as of 2026-07-23 the mirror still
 *      ends at OBS 2023 even though OBS 2025 (10th edition) published in 2026.
 *      That lag is why the panel sat on 2023 for a year; the fix is to read the
 *      publisher, not only the mirror.
 *
 * WHY: fiscal transparency + budget oversight + public participation is the
 * clearest anti-corruption signal that no LatAm platform surfaces interactively
 * — OBS lives in PDFs. This bakes it into a cited, comparable layer for the
 * Democracy & Rule-of-Law Observatory. Complementary to the numeric IRD (OBS
 * covers a subset of the 25, so it is NOT folded into the 25/25 composite).
 *
 * Three dimensions (IBP's own pillars):
 *   IBP_OBS_OBI            → Open Budget Index (transparency, 0–100)
 *   IBP_OBS_OVERSIGHT_OBI  → budget oversight (legislature + audit)
 *   IBP_OBS_PUB_ENG        → public participation
 *
 * COVERAGE IS NOT CONSTANT ACROSS ROUNDS. OBS 2023 assessed 125 countries;
 * OBS 2025 assessed 82. Seven LAC economies we carry (COL, CRI, ECU, MEX, PRY,
 * TTO, VEN) were surveyed in 2023 but NOT in 2025. Their series therefore end
 * at 2023 and the panel labels them 2023. We never carry a score forward into
 * a round the country was not surveyed in, and we never invent one: every
 * geography's `latest_year` is the year of its own most recent real assessment.
 *
 * Output: public/data/democracy/open-budget.json
 * Also appends citation records to public/data/citations.json (ibp-… prefix),
 * resolved by src/lib/source-registry.ts (IBP SourceMeta) for deep-links.
 *
 * Usage: bun run scripts/ingest-open-budget.ts
 *   --round=2027   ingest a newer IBP round when it publishes
 *   --no-scrape    Data360 only (history rebuild / offline)
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "data", "democracy");
const OUT_FILE = path.join(OUT_DIR, "open-budget.json");
const CITATIONS_FILE = path.join(ROOT, "public", "data", "citations.json");

// ISO3 → IBP country-results slug (only the countries OBS actually surveys).
const OBS_SLUGS: Record<string, string> = {
  ARG: "argentina",
  BOL: "bolivia",
  BRA: "brazil",
  CHL: "chile",
  COL: "colombia",
  CRI: "costa-rica",
  DOM: "dominican-republic",
  ECU: "ecuador",
  GTM: "guatemala",
  HND: "honduras",
  JAM: "jamaica",
  MEX: "mexico",
  NIC: "nicaragua",
  PER: "peru",
  PRY: "paraguay",
  SLV: "el-salvador",
  TTO: "trinidad-and-tobago",
  VEN: "venezuela",
};

const DIMS = [
  { key: "obi", indicator: "IBP_OBS_OBI", label_es: "Transparencia presupuestaria (Open Budget Index)" },
  { key: "oversight", indicator: "IBP_OBS_OVERSIGHT_OBI", label_es: "Fiscalización presupuestaria (legislativo + auditoría)" },
  { key: "participation", indicator: "IBP_OBS_PUB_ENG", label_es: "Participación pública en el presupuesto" },
] as const;

// Latest published IBP round. Bump when IBP publishes the next edition; the
// scraper then discovers on its own which countries it covers (404 = not in
// that round, which is a fact we record rather than paper over).
const CURRENT_ROUND = Number(
  process.argv.find((a) => a.startsWith("--round="))?.split("=")[1] ?? 2025,
);
const SCRAPE = !process.argv.includes("--no-scrape");
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";

interface SeriesPoint { year: number; value: number }

async function fetchDim(iso: string, indicator: string): Promise<SeriesPoint[]> {
  const url = `https://data360api.worldbank.org/data360/data?DATABASE_ID=IBP_OBS&INDICATOR=${indicator}&REF_AREA=${iso}`;
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (futuros-ingest)" } });
  if (!res.ok) throw new Error(`${indicator} ${iso} → ${res.status}`);
  const json = (await res.json()) as { value?: Array<{ TIME_PERIOD?: string; OBS_VALUE?: string }> };
  const pts = (json.value ?? [])
    .filter((v) => v.TIME_PERIOD && v.OBS_VALUE != null)
    .map((v) => ({ year: Number(v.TIME_PERIOD), value: Number(v.OBS_VALUE) }))
    .filter((p) => Number.isFinite(p.year) && Number.isFinite(p.value))
    .sort((a, b) => a.year - b.year);
  return pts;
}

function deepLink(iso: string, year: number): string {
  return `https://internationalbudget.org/open-budget-survey/country-results/${year}/${OBS_SLUGS[iso]}`;
}

/**
 * Scrape one country's results page for the given round.
 *
 * IBP renders the three headline scores server-side in a single run of text:
 *   "Open Budget Survey Results Transparency 46 Public Participation 19
 *    Oversight 44 Open Budget Survey 2025"
 * The trailing round year is part of the match, so a page for a DIFFERENT round
 * can never be mistaken for this one. A 404 means the country was not surveyed
 * in this round → null, and the caller leaves the series where it really ends.
 */
async function fetchRoundFromIBP(
  iso: string,
  round: number,
): Promise<{
  obi: number;
  oversight: number;
  participation: number;
  edition?: number;
  countries_global?: number;
} | null> {
  const url = deepLink(iso, round);
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" } });
  if (res.status === 404) return null; // not surveyed in this round
  if (!res.ok) throw new Error(`IBP ${iso} ${round} → ${res.status}`);
  const text = (await res.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const m = text.match(
    /Open Budget Survey Results Transparency (\d{1,3}) Public Participation (\d{1,3}) Oversight (\d{1,3}) Open Budget Survey (\d{4})/,
  );
  if (!m) throw new Error(`IBP ${iso} ${round}: scores block not found (page markup changed?)`);
  if (Number(m[4]) !== round) {
    throw new Error(`IBP ${iso}: page for ${round} reports round ${m[4]}`);
  }
  const nums = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (nums.some((n) => !Number.isFinite(n) || n < 0 || n > 100)) {
    throw new Error(`IBP ${iso} ${round}: out-of-range scores ${nums.join("/")}`);
  }
  // IBP states the edition + global country count on every country page:
  // "This 10th edition of the OBS covers 82 countries." Read it, don't assume.
  const ed = text.match(/This (\d+)(?:st|nd|rd|th) edition of the OBS covers (\d+) countries/);
  return {
    obi: nums[0],
    participation: nums[1],
    oversight: nums[2],
    edition: ed ? Number(ed[1]) : undefined,
    countries_global: ed ? Number(ed[2]) : undefined,
  };
}

/** Append a round's point to a Data360 series, replacing any same-year point. */
/** A country in the current round can still be missing one dimension. Leave the
 *  series alone in that case: an absent score must read as absent, never as a
 *  carried-forward or invented point. */
function withRoundPoint(series: SeriesPoint[], year: number, value: number | undefined): SeriesPoint[] {
  if (value == null || !Number.isFinite(value)) return series;
  return [...series.filter((p) => p.year !== year), { year, value }].sort((a, b) => a.year - b.year);
}

async function main() {
  const now = new Date().toISOString();
  const geographies: Record<string, any> = {};
  const newCitations: any[] = [];

  const inCurrentRound: string[] = [];
  const notInCurrentRound: string[] = [];
  let editionNo: number | undefined;
  let countriesGlobal: number | undefined;

  for (const iso of Object.keys(OBS_SLUGS)) {
    // 1. current round, straight from the publisher (may be null = not surveyed)
    let round: Awaited<ReturnType<typeof fetchRoundFromIBP>> = null;
    if (SCRAPE) {
      round = await fetchRoundFromIBP(iso, CURRENT_ROUND); // throws on real failure — never silently stale
    }
    (round ? inCurrentRound : notInCurrentRound).push(iso);
    if (round?.edition) {
      if (editionNo && editionNo !== round.edition) {
        throw new Error(`IBP round ${CURRENT_ROUND}: inconsistent edition (${editionNo} vs ${round.edition})`);
      }
      editionNo = round.edition;
      countriesGlobal = round.countries_global;
    }

    const dims: Record<string, any> = {};
    let latestYear = 0;
    for (const dim of DIMS) {
      let series: SeriesPoint[] = [];
      try {
        series = await fetchDim(iso, dim.indicator); // Data360 history
      } catch (e) {
        console.warn(`  ! ${iso} ${dim.key}: ${(e as Error).message}`);
      }
      if (round) {
        series = withRoundPoint(series, CURRENT_ROUND, round[dim.key as keyof typeof round]);
      }
      if (series.length === 0) {
        dims[dim.key] = null;
        continue;
      }
      const latest = series[series.length - 1];
      latestYear = Math.max(latestYear, latest.year);
      const prev = series.find((p) => p.year === latest.year - 4) ?? series[0];
      dims[dim.key] = {
        label_es: dim.label_es,
        value: Math.round(latest.value * 10) / 10,
        year: latest.year,
        series,
        delta: prev ? Math.round((latest.value - prev.value) * 10) / 10 : null,
      };
    }
    if (latestYear === 0) continue;

    const link = deepLink(iso, latestYear);
    geographies[iso] = {
      ...dims,
      latest_year: latestYear,
      in_latest_round: latestYear === CURRENT_ROUND,
      source_url: link,
    };

    // one citation per present dimension at its latest year (auditable trail)
    for (const dim of DIMS) {
      const d = dims[dim.key];
      if (!d) continue;
      newCitations.push({
        id: `ibp-${dim.key}-${iso.toLowerCase()}-${d.year}`,
        // Separator is "·", not an em-dash: the platform-wide de-AI copy sweep
        // normalised these records once and the generator must not undo it.
        source: "International Budget Partnership · Open Budget Survey",
        title: `${dim.label_es} · ${iso}, ${d.year}`,
        url: deepLink(iso, d.year),
        retrieved_at: now,
        year: d.year,
      });
    }
  }

  const scored = Object.keys(geographies);
  const obiVals = scored
    .map((g) => geographies[g].obi?.value)
    .filter((v): v is number => v != null)
    .sort((a, b) => a - b);
  const median = obiVals.length ? obiVals[Math.floor(obiVals.length / 2)] : null;

  const roundOnly = scored.filter((g) => geographies[g].in_latest_round);
  const roundObi = roundOnly
    .map((g) => geographies[g].obi?.value)
    .filter((v): v is number => v != null)
    .sort((a, b) => a - b);
  const roundMedian = roundObi.length ? roundObi[Math.floor(roundObi.length / 2)] : null;

  const out = {
    generated_at: now,
    source:
      `International Budget Partnership · Open Budget Survey ${CURRENT_ROUND} (ronda vigente, leída de internationalbudget.org) + histórico 2006–2023 vía World Bank Data360 (IBP_OBS)`,
    method:
      "Open Budget Index (transparencia), fiscalización (legislativo + entidad de auditoría) y participación pública, 0–100. Encuesta estructurada bienal (no percepción) sobre disponibilidad y oportunidad de 8 documentos presupuestarios clave. Capa complementaria, no incluida en el IRD numérico.",
    coverage: `${scored.length}/25`,
    coverage_note:
      `La cobertura de la OBS cambia de ronda a ronda: la OBS 2023 evaluó 125 países y la OBS ${CURRENT_ROUND}` +
      `${editionNo ? ` (${editionNo}ª edición)` : ""} evaluó ${countriesGlobal ?? "menos"}. ` +
      `${roundOnly.length} de nuestras 25 economías entraron en la ronda ${CURRENT_ROUND}; ` +
      `${notInCurrentRound.length} (${notInCurrentRound.join(", ")}) fueron evaluadas en rondas anteriores pero no en ${CURRENT_ROUND}, ` +
      `así que su cifra queda anclada en su último año realmente evaluado. Ninguna puntuación se arrastra a una ronda en la que el país no fue evaluado. ` +
      `Las 7 economías que la OBS nunca ha evaluado (BLZ, CUB, GUY, HTI, PAN, SUR, URY) quedan vacías.`,
    latest_round: CURRENT_ROUND,
    latest_round_edition: editionNo ?? null,
    latest_round_countries_global: countriesGlobal ?? null,
    regional: {
      obi_median: median,
      n_scored: scored.length,
      obi_median_latest_round: roundMedian,
      n_in_latest_round: roundOnly.length,
    },
    geographies,
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT_FILE, JSON.stringify(out, null, 2));

  // merge citations (dedupe by id)
  const existing = JSON.parse(await fs.readFile(CITATIONS_FILE, "utf8")) as any[];
  const byId = new Map(existing.map((c) => [c.id, c]));
  let added = 0;
  for (const c of newCitations) {
    if (!byId.has(c.id)) {
      byId.set(c.id, c);
      added++;
    } else {
      byId.set(c.id, c); // refresh
    }
  }
  const merged = Array.from(byId.values());
  await fs.writeFile(CITATIONS_FILE, JSON.stringify(merged, null, 2));

  console.log(
    `✓ open-budget.json · ${scored.length}/25 economías con datos · OBS ${CURRENT_ROUND}` +
      `${editionNo ? ` (${editionNo}ª ed., ${countriesGlobal} países)` : ""}: ${roundOnly.length} economías` +
      ` [${inCurrentRound.join(" ")}] · sin ronda ${CURRENT_ROUND}: ${notInCurrentRound.length}` +
      ` [${notInCurrentRound.join(" ")}] · OBI mediana ${median} (ronda vigente ${roundMedian})` +
      ` · +${added} citas (total ${merged.length})`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
