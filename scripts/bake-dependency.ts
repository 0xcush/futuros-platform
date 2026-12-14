/**
 * bake-dependency.ts — trade-dependency lens data.
 *
 * Fetches each of the 25 Futuros countries' total goods trade by partner from
 * the UN Comtrade public preview API (free, no key) and decomposes exports +
 * imports into five blocs — United States, China, EU-27, Latin America & the
 * Caribbean (intra-regional), and Rest of World — plus a real partner-level
 * Herfindahl concentration index (HHI) over all partners.
 *
 * Output: public/data/dependency/<ISO3>.json (full breakdown, with source URL
 * + retrieved_at per record) and public/data/dependency/_index.json (summary).
 * Static at runtime — the SPA never calls Comtrade; this is a build-time bake.
 *
 * Source: UN Comtrade (comtradeapi.un.org), HS classification, annual, TOTAL
 * commodity. Direct reporter data, newest year first with fallback (see YEARS;
 * per-country data year is recorded in year_exports/year_imports). Countries
 * Comtrade has no recent report for are flagged coverage:false and omitted
 * from the lens — never fabricated.
 *
 * When a new annual year becomes available in Comtrade, prepend it to YEARS
 * and re-run; the baked method string and the UI derive the year from the
 * data, so no copy edit is needed.
 *
 * Run: bun run scripts/bake-dependency.ts
 */

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const OUT_DIR = join(import.meta.dir, "..", "public", "data", "dependency");
const API = "https://comtradeapi.un.org/public/v1/preview/C/A/HS";
// Newest first; verified available on comtradeapi.un.org preview 2026-07-23
// (2025 annual returns data for BRA/ARG; 2024 for all majors probed).
const YEARS = [2025, 2024, 2023, 2022];

// ISO3 → M49 numeric (Comtrade reporter/partner codes) for the 25 Futuros countries.
const M49: Record<string, number> = {
  ARG: 32, BOL: 68, BRA: 76, CHL: 152, COL: 170, CRI: 188, CUB: 192, DOM: 214,
  ECU: 218, SLV: 222, GTM: 320, HND: 340, MEX: 484, NIC: 558, PAN: 591,
  PRY: 600, PER: 604, URY: 858, VEN: 862, GUY: 328, SUR: 740, BLZ: 84,
  HTI: 332, JAM: 388, TTO: 780,
};

const USA = 842;
const CHINA = 156;

// EU-27 M49 codes.
const EU27 = new Set([
  40, 56, 100, 191, 196, 203, 208, 233, 246, 250, 276, 300, 348, 372, 380,
  428, 440, 442, 470, 528, 616, 620, 642, 703, 705, 724, 752,
]);

// Latin America & the Caribbean M49 codes (intra-regional bloc; superset of the
// 25 so cross-trade with non-Futuros LAC states still counts as "regional").
const LAC = new Set([
  32, 68, 76, 152, 170, 188, 192, 214, 218, 222, 320, 340, 484, 558, 591, 600,
  604, 858, 862, 328, 740, 84, 332, 388, 780, // the 25
  44, 52, 28, 533, 212, 308, 670, 662, 659, 663, 534, 92, 136, 238, // other Caribbean/LAC
]);

interface Row {
  partnerCode: number;
  primaryValue: number | null;
}

async function fetchFlow(reporter: number, year: number, flow: "X" | "M"): Promise<Row[] | null> {
  // Constrain to the aggregate dimensions so each partner yields exactly ONE
  // row (no mode-of-transport / customs / 2nd-partner breakdowns) and the
  // response stays under the preview's 500-row cap. Without these, big traders
  // were both duplicated and truncated.
  const url = `${API}?reporterCode=${reporter}&period=${year}&partnerCode=&flowCode=${flow}&cmdCode=TOTAL&motCode=0&customsCode=C00&partner2Code=0`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 429) {
        await sleep(8000 * (attempt + 1));
        continue;
      }
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: Row[] };
      const rows = json.data ?? [];
      if (rows.length >= 480) {
        console.warn(`  ! ${reporter}/${year}/${flow}: ${rows.length} rows — near 500-row cap, shares may be truncated`);
      }
      return rows;
    } catch {
      await sleep(3000);
    }
  }
  return null;
}

interface Breakdown {
  total: number;
  us: number;
  cn: number;
  eu: number;
  lac: number;
  row: number;
  hhi: number; // partner-level Herfindahl (0–1) over all partners
  top_partner_share: number;
}

function decompose(rows: Row[], selfM49: number): Breakdown | null {
  const world = rows.find((r) => r.partnerCode === 0);
  const total = world?.primaryValue ?? 0;
  if (!total || total <= 0) return null;
  let us = 0, cn = 0, eu = 0, lac = 0;
  let hhi = 0;
  let topShare = 0;
  for (const r of rows) {
    const code = r.partnerCode;
    const v = r.primaryValue ?? 0;
    if (code === 0 || code === selfM49 || v <= 0) continue; // skip World + self
    const share = v / total;
    hhi += share * share;
    if (share > topShare) topShare = share;
    if (code === USA) us += v;
    else if (code === CHINA) cn += v;
    else if (EU27.has(code)) eu += v;
    else if (LAC.has(code)) lac += v;
  }
  const named = us + cn + eu + lac;
  const row = Math.max(0, total - named);
  const pct = (x: number) => Math.round((x / total) * 1000) / 10;
  return {
    total: Math.round(total),
    us: pct(us),
    cn: pct(cn),
    eu: pct(eu),
    lac: pct(lac),
    row: pct(row),
    hhi: Math.round(hhi * 1000) / 1000,
    top_partner_share: Math.round(topShare * 1000) / 10,
  };
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const retrieved_at = new Date().toISOString();
  const index: Record<string, unknown>[] = [];

  for (const [iso3, code] of Object.entries(M49)) {
    let exports: Breakdown | null = null;
    let imports: Breakdown | null = null;
    let yearX = 0;
    let yearM = 0;

    for (const y of YEARS) {
      if (!exports) {
        const rows = await fetchFlow(code, y, "X");
        await sleep(2500);
        if (rows) {
          const d = decompose(rows, code);
          if (d) { exports = d; yearX = y; }
        }
      }
      if (!imports) {
        const rows = await fetchFlow(code, y, "M");
        await sleep(2500);
        if (rows) {
          const d = decompose(rows, code);
          if (d) { imports = d; yearM = y; }
        }
      }
      if (exports && imports) break;
    }

    const coverage = !!(exports || imports);
    const sourceUrlX = `https://comtradeplus.un.org/TradeFlow?Reporter=${code}&Partners=all&Flows=X&Period=${yearX || YEARS[0]}`;
    const record = {
      iso3,
      m49: code,
      coverage,
      year_exports: yearX || null,
      year_imports: yearM || null,
      exports,
      imports,
      source: "UN Comtrade",
      source_url: `https://comtradeplus.un.org/TradeFlow?Reporter=${code}&Partners=all&Flows=X,M&Period=${yearX || YEARS[0]}`,
      retrieved_at,
    };
    await writeFile(join(OUT_DIR, `${iso3}.json`), JSON.stringify(record, null, 2));

    index.push({
      iso3,
      coverage,
      year_exports: yearX || null,
      year_imports: yearM || null,
      exports: exports
        ? { us: exports.us, cn: exports.cn, eu: exports.eu, lac: exports.lac, row: exports.row, hhi: exports.hhi, top: exports.top_partner_share }
        : null,
      imports: imports
        ? { us: imports.us, cn: imports.cn, eu: imports.eu, lac: imports.lac, row: imports.row, hhi: imports.hhi, top: imports.top_partner_share }
        : null,
    });

    console.log(
      `${iso3} cov=${coverage} X${yearX}=${exports ? `US${exports.us}/CN${exports.cn}/EU${exports.eu}/LAC${exports.lac}` : "—"} M${yearM}=${imports ? `US${imports.us}/CN${imports.cn}` : "—"}`,
    );
  }

  const covered = index.filter((r) => r.coverage).length;
  await writeFile(
    join(OUT_DIR, "_index.json"),
    JSON.stringify(
      {
        generated_at: retrieved_at,
        source: "UN Comtrade (comtradeapi.un.org) — HS, annual, TOTAL commodity",
        method:
          `Per-country goods trade by partner; shares of total exports/imports to US, China, EU-27, Latin America & Caribbean (intra-regional), and Rest of World. HHI = Herfindahl over all partner shares (0–1). Year fallback ${YEARS.join("→")}; each record carries its own data year. Countries Comtrade has no recent report for are coverage:false.`,
        countries_covered: covered,
        countries_total: Object.keys(M49).length,
        blocs: ["us", "cn", "eu", "lac", "row"],
        records: index,
      },
      null,
      2,
    ),
  );
  console.log(`\nDone. ${covered}/${Object.keys(M49).length} countries covered → ${OUT_DIR}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
