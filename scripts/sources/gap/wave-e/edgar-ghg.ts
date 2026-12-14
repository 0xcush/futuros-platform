/**
 * Emisiones GEI por sector y por gas — EDGAR (JRC, Comisión Europea).
 *
 * WHY this source at all, given Climate Watch and Climate TRACE are already
 * wired: both of those give Futuros a *headline total* and nothing else.
 * EDGAR is the third, methodologically independent leg — the bottom-up
 * inventory the EU and the IPCC cite, built from IEA energy balances and
 * activity statistics rather than from national self-reporting (Climate Watch /
 * CAIT) or from satellite inversion (Climate TRACE). Its comparative advantage
 * is *resolution*: the same 1970-2025 series broken down by IPCC 2006 source
 * category and by gas. So this adapter deliberately ships NO country total —
 * `climatewatch_ghg_total` and `climatetrace_co2e_total` already carry that
 * fact — and ships instead the eight sector splits, two structural shares, and
 * the three non-CO2 gases that no wired source has.
 *
 * Transport (keyless, verified live 2026-08-18):
 *   https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/EDGAR/datasets/EDGAR_2026_GHG/
 *   Apache directory listing, plain HTTPS (the "FTP" in the path is a legacy
 *   name; there is no FTP protocol involved), no key, no cookie, no redirect.
 *   Four ZIPs are downloaded, each holding ONE .xlsx plus a `_readme.html`
 *   stub (listing confirmed 2026-09-30):
 *     EDGAR_AR5_GHG_1970_2025.zip        → all gases, CO2e (AR5 GWP-100)
 *     EDGAR_CH4_1970_2025.zip            → CH4 in Gg of CH4
 *     EDGAR_N2O_1970_2025.zip            → N2O in Gg of N2O
 *     EDGAR_AR5g_F-gases_1990_2025.zip   → HFC/HCFC/PFC/SF6/NF3 in CO2e
 *   The `*_m_*.zip` twins on the same listing are the monthly grids (63-68 MB
 *   each) — not downloaded; Futuros series are annual.
 *
 * Shape gotchas, all measured on the real workbooks:
 *   - Each workbook has 4 sheets: `citations and references`, `IPCC 2006`,
 *     `IPCC 1996`, `TOTALS BY COUNTRY`. The first SIX rows of every data sheet
 *     are a 2-column metadata block (Content / Compound / Start year / End year
 *     / Unit / Data download) — the real header is row 7. Do NOT pass a fixed
 *     `range` to `sheet_to_json`: with `blankrows:false` the offsets do not line
 *     up (range:6 lands on the metadata row). The header row is located by
 *     searching for the `Country_code_A3` cell, which is stable across all four
 *     files.
 *   - Values live in columns `Y_1970`…`Y_2025` (`Y_1990`… for F-gases) and a
 *     missing observation is a genuinely empty cell, so the year map is built
 *     from the header rather than from a fixed column offset.
 *   - `Country_code_A3` is ISO3 and matched all 25 Futuros geos exactly — no
 *     name matching anywhere. International aviation and shipping are carried as
 *     pseudo-countries `AIR`/`SEA`, so country rows are domestic-only by
 *     construction and never double-count bunkers.
 *   - Rows are split by `fossil_bio` (`fossil` | `bio`). BOTH must be summed:
 *     the sum of every sector row for BRA 2023 (fossil 1,261,881.3 + bio
 *     38,287.5) reproduces the `TOTALS BY COUNTRY` value 1,300,168.8666752
 *     to the last stored digit. Dropping the `bio` rows would silently
 *     under-count non-CO2 combustion emissions from biofuels.
 *   - The F-gases file starts in 1990, not 1970, and `TOTALS BY COUNTRY` there
 *     has ONE ROW PER SUBSTANCE (HFC, HCFC, PFC, SF6, NF3) — five rows per
 *     country that have to be summed. Coverage is 22/25: BLZ, GUY and HTI have
 *     no F-gas rows at all and SUR's stop in 1999. Above the floor, shipped with
 *     that stated in the methodology.
 *   - EDGAR excludes LULUCF from these totals, so the sector shares below are
 *     shares of the *non-LULUCF* inventory — which is why they are not
 *     comparable with Climate Watch's `incl. LUCF` total and are not meant to be.
 *   - Unit is Gg (= kilotonnes) as printed in each file's own metadata block;
 *     Gg CO2e for the AR5 GHG and F-gas files, Gg of the gas itself for CH4/N2O.
 *   - No projections: the 2026 release's GHG files run through 2025 (re-ingested
 *     2026-10-15; tip year 2025 is the publisher data end, not the release year).
 *     Empty trailing year cells (F-gases were still empty for 2025 on the previous
 *     release) are skipped by the empty-cell rule, so a gas that has not been
 *     populated yet does not invent a year.
 *
 * Deliberate omissions (dedup — the corpus already has the fact):
 *   - the country GHG total (`TOTALS BY COUNTRY`) → `climatewatch_ghg_total`
 *     (incl. LULUCF) and `climatetrace_co2e_total`.
 *   - fossil CO2 per capita → `owid_co2_per_capita`, `cepal_co2_pc`,
 *     `en_ghg_co2_pc_ce_ar5`.
 *   - any per-capita derivation: EDGAR ships no population, and inventing a
 *     denominator from another source would make the number untraceable.
 *   - `IEA_EDGAR_CO2_1970_2025.zip`: its fossil-CO2 total duplicates the
 *     per-capita CO2 series above, and IEA licences that component CC BY-NC-ND
 *     (see the workbook's own citations sheet) — stricter than the CC BY 4.0
 *     that covers the rest of EDGAR, so it is left out entirely.
 *
 * Citations: `https://edgar.jrc.ec.europa.eu/country_profile/<ISO3>` — a real
 * per-country page, server-rendered with that country's own figures (`var cc =
 * 'BRA'`, `var co2_country = 491469`). Verified 200 with the correct `cc` for
 * all 25 geos. Note an UNKNOWN code silently falls back to the World profile
 * rather than 404-ing, which is why every one of our 25 was checked individually
 * instead of trusting the pattern.
 *
 * Licence: CC BY 4.0 (copyright.txt on the dataset directory, Commission
 * Decision 2011/833/EU), with the attribution obligation EDGAR states
 * explicitly: cite the dataset page and the Crippa et al. (2024) report.
 */
import * as XLSX from "xlsx";
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, toSeries, unzipFindCsv,
} from "../../lib";

const DIR =
  "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/EDGAR/datasets/EDGAR_2026_GHG/";

const ISO = new Set<string>(ISO3_COUNTRIES);

/** Per-country EDGAR profile page (server-rendered with that country's data). */
function profileUrl(iso3: string): string {
  return `https://edgar.jrc.ec.europa.eu/country_profile/${iso3}`;
}

interface Grid {
  hdr: string[];
  body: unknown[][];
  /** year → column index, built from the Y_#### header cells. */
  years: Array<[number, number]>;
  col: (name: string) => number;
}

/**
 * Download one EDGAR zip and hand back one sheet as a located grid.
 * Fail-soft: any failure (network, unexpected archive, missing sheet, missing
 * header row) returns null and the caller drops the affected indicators.
 */
async function loadSheet(zipName: string, sheet: string): Promise<Grid | null> {
  const buf = await fetchBuffer(DIR + zipName, { timeoutMs: 180_000 });
  if (!buf) {
    console.warn(`  [edgar] download failed: ${zipName}`);
    return null;
  }
  const xlsx = unzipFindCsv(Buffer.from(buf), (n) => n.toLowerCase().endsWith(".xlsx"));
  if (!xlsx) {
    console.warn(`  [edgar] no .xlsx member in ${zipName}`);
    return null;
  }
  let rows: unknown[][];
  try {
    const wb = XLSX.read(xlsx, { type: "buffer" });
    const ws = wb.Sheets[sheet];
    if (!ws) {
      console.warn(`  [edgar] ${zipName}: sheet "${sheet}" absent (${wb.SheetNames.join(", ")})`);
      return null;
    }
    rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false });
  } catch (e) {
    console.warn(`  [edgar] ${zipName}: parse failed — ${(e as Error).message}`);
    return null;
  }
  // The header is row 7 behind a 6-row metadata block; locate it by content.
  const hi = rows.findIndex((r) => Array.isArray(r) && r.includes("Country_code_A3"));
  if (hi < 0) {
    console.warn(`  [edgar] ${zipName}/${sheet}: no Country_code_A3 header row`);
    return null;
  }
  const hdr = (rows[hi] as unknown[]).map((c) => String(c ?? ""));
  const years: Array<[number, number]> = [];
  hdr.forEach((h, i) => {
    const m = /^Y_(\d{4})$/.exec(h);
    if (m) years.push([Number(m[1]), i]);
  });
  years.sort((a, b) => a[0] - b[0]);
  return {
    hdr,
    body: rows.slice(hi + 1) as unknown[][],
    years,
    col: (name: string) => hdr.indexOf(name),
  };
}

/** iso3 → year → value, summing every row the predicate keeps. */
type Store = Map<string, Map<number, number>>;

function accumulate(
  g: Grid,
  keep: (row: unknown[]) => boolean,
): Store {
  const isoCol = g.col("Country_code_A3");
  const out: Store = new Map();
  for (const r of g.body) {
    const iso3 = String(r[isoCol] ?? "");
    if (!ISO.has(iso3)) continue;
    if (!keep(r)) continue;
    let byYear = out.get(iso3);
    if (!byYear) { byYear = new Map(); out.set(iso3, byYear); }
    for (const [year, ci] of g.years) {
      const v = r[ci];
      // A missing observation is an ABSENT cell, not 0 — only real numbers add.
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      byYear.set(year, (byYear.get(year) ?? 0) + v);
    }
  }
  return out;
}

function emit(
  spec: IndicatorSpec,
  store: Store,
  out: IndicatorData[],
  transform?: (iso3: string, year: number, value: number) => number | null,
): void {
  const byCountry = new Map<string, SeriesPoint[]>();
  for (const [iso3, byYear] of store) {
    const pts: Array<{ year: number; value: number | null }> = [];
    for (const [year, value] of byYear) {
      pts.push({ year, value: transform ? transform(iso3, year, value) : value });
    }
    const series = toSeries(pts);
    if (series.length >= 2) byCountry.set(iso3, series);   // a point is not a series
  }
  if (byCountry.size < 8) {
    console.warn(`  [edgar] ${spec.id}: only ${byCountry.size} countries — skipped`);
    return;
  }
  out.push({ spec, byCountry });
}

/**
 * The eight sector groups, keyed on `ipcc_code_2006_for_standard_report`.
 * The code→name mapping is EDGAR's own (the sheet's
 * `ipcc_code_2006_for_standard_report_name` column); the grouping into the eight
 * blocks below follows the IPCC 2006 top-level structure:
 *   1.A energy combustion · 1.B fugitive · 2 IPPU · 3 agriculture · 4 waste.
 * `5.A`/`5.B` (indirect N2O from atmospheric deposition, fossil-fuel fires) are
 * in the national total but in no group — which is correct, and why the two
 * share indicators do not sum to 100 across the groups.
 */
interface SectorSpec {
  id: string;
  label_es: string;
  label_en: string;
  pillars: string[];
  citation: string;
  match: (code: string) => boolean;
}

const SECTORS: SectorSpec[] = [
  {
    id: "edgar_ghg_power_heat",
    label_es: "Emisiones GEI de la generación de electricidad y calor (IPCC 1.A.1.a)",
    label_en: "GHG emissions from main activity electricity and heat production (IPCC 1.A.1.a)",
    pillars: ["medio-ambiente-clima", "infraestructura"],
    citation: "edgar-sec-power",
    match: (c) => c === "1.A.1.a",
  },
  {
    id: "edgar_ghg_manufacturing",
    label_es: "Emisiones GEI de la industria manufacturera y la construcción (IPCC 1.A.2)",
    label_en: "GHG emissions from manufacturing industries and construction (IPCC 1.A.2)",
    pillars: ["medio-ambiente-clima", "trabajo-economia"],
    citation: "edgar-sec-manuf",
    match: (c) => c === "1.A.2",
  },
  {
    id: "edgar_ghg_transport",
    label_es: "Emisiones GEI del transporte interno (IPCC 1.A.3: carretera, ferrocarril, navegación y aviación domésticas)",
    label_en: "GHG emissions from domestic transport (IPCC 1.A.3: road, rail, domestic navigation and aviation)",
    pillars: ["medio-ambiente-clima", "infraestructura"],
    citation: "edgar-sec-transport",
    match: (c) => c.startsWith("1.A.3"),
  },
  {
    id: "edgar_ghg_buildings",
    label_es: "Emisiones GEI del sector residencial y otros usos finales (IPCC 1.A.4)",
    label_en: "GHG emissions from residential and other sectors (IPCC 1.A.4)",
    pillars: ["medio-ambiente-clima", "infraestructura"],
    citation: "edgar-sec-build",
    match: (c) => c === "1.A.4",
  },
  {
    id: "edgar_ghg_fugitive_fuels",
    label_es: "Emisiones GEI fugitivas de la explotación de combustibles (IPCC 1.B: carbón, petróleo y gas)",
    label_en: "Fugitive GHG emissions from fuel exploitation (IPCC 1.B: solid fuels, oil and natural gas)",
    pillars: ["medio-ambiente-clima", "infraestructura"],
    citation: "edgar-sec-fugitive",
    match: (c) => c.startsWith("1.B"),
  },
  {
    id: "edgar_ghg_industrial_processes",
    label_es: "Emisiones GEI de procesos industriales y uso de productos (IPCC 2: cemento, química, metales, refrigerantes)",
    label_en: "GHG emissions from industrial processes and product use (IPCC 2)",
    pillars: ["medio-ambiente-clima", "trabajo-economia"],
    citation: "edgar-sec-ippu",
    match: (c) => c.startsWith("2."),
  },
  {
    id: "edgar_ghg_agriculture",
    label_es: "Emisiones GEI de la agricultura y la ganadería (IPCC 3: fermentación entérica, estiércol, suelos, arroz, quema de biomasa)",
    label_en: "GHG emissions from agriculture (IPCC 3: enteric fermentation, manure, managed soils, rice, biomass burning)",
    pillars: ["medio-ambiente-clima", "trabajo-economia"],
    citation: "edgar-sec-agri",
    match: (c) => c.startsWith("3."),
  },
  {
    id: "edgar_ghg_waste",
    label_es: "Emisiones GEI de los residuos (IPCC 4: rellenos sanitarios, incineración, aguas residuales)",
    label_en: "GHG emissions from waste (IPCC 4: solid waste disposal, incineration, wastewater)",
    pillars: ["medio-ambiente-clima", "infraestructura"],
    citation: "edgar-sec-waste",
    match: (c) => c.startsWith("4."),
  },
];

const UNIT_CO2E = "Gg CO2e (GWP-100 AR5)";
const SOURCE_NAME = "JRC EDGAR · Comisión Europea";

function co2eSpec(s: SectorSpec): IndicatorSpec {
  return {
    id: s.id,
    label_es: s.label_es,
    label_en: s.label_en,
    unit: UNIT_CO2E,
    good_direction: "down",
    pillars: s.pillars,
    source_key: "JRC_EDGAR",
    source_name: SOURCE_NAME,
    citation_prefix: s.citation,
    source_url: profileUrl,
  };
}

export const edgarGhgAdapter: Adapter = {
  name: "JRC EDGAR · GHG by sector and gas",
  run: async (): Promise<IndicatorData[]> => {
    const out: IndicatorData[] = [];

    // ── 1. Sector splits + shares, from the all-gas CO2e workbook ────────────
    const sect = await loadSheet("EDGAR_AR5_GHG_1970_2025.zip", "IPCC 2006");
    if (sect) {
      const codeCol = sect.col("ipcc_code_2006_for_standard_report");
      if (codeCol < 0) {
        console.warn("  [edgar] IPCC 2006 sheet has no ipcc_code column — sectors skipped");
      } else {
        const stores = new Map<string, Store>();
        for (const s of SECTORS) {
          const store = accumulate(sect, (r) => s.match(String(r[codeCol] ?? "")));
          stores.set(s.id, store);
          emit(co2eSpec(s), store, out);
        }

        // National totals for the two share indicators: the sum of EVERY sector
        // row (fossil + bio), which reproduces `TOTALS BY COUNTRY` exactly — so
        // the shares are internally consistent with the numerators above and do
        // not depend on a second download.
        const totals = accumulate(sect, () => true);
        const share = (iso3: string, year: number, v: number): number | null => {
          const t = totals.get(iso3)?.get(year);
          if (t == null || !(t > 0)) return null;
          return (v / t) * 100;
        };

        const SHARES: Array<[string, string, string, string, string[]]> = [
          [
            "edgar_ghg_agriculture", "edgar_ghg_agriculture_share",
            "Agricultura y ganadería como % de las emisiones GEI nacionales (sin UTCUTS)",
            "Agriculture as % of national GHG emissions (excl. LULUCF)",
            ["medio-ambiente-clima", "trabajo-economia"],
          ],
          [
            "edgar_ghg_transport", "edgar_ghg_transport_share",
            "Transporte interno como % de las emisiones GEI nacionales (sin UTCUTS)",
            "Domestic transport as % of national GHG emissions (excl. LULUCF)",
            ["medio-ambiente-clima", "infraestructura"],
          ],
        ];
        for (const [srcId, id, es, en, pillars] of SHARES) {
          const store = stores.get(srcId);
          if (!store) continue;
          emit(
            {
              id,
              label_es: es,
              label_en: en,
              unit: "% de las emisiones GEI nacionales",
              // A share is structure, not performance: a country can cut it by
              // growing its fossil sectors. Deliberately neutral.
              good_direction: "neutral",
              pillars,
              source_key: "JRC_EDGAR",
              source_name: SOURCE_NAME,
              citation_prefix: id === "edgar_ghg_agriculture_share"
                ? "edgar-share-agri"
                : "edgar-share-transport",
              source_url: profileUrl,
            },
            store,
            out,
            share,
          );
        }
      }
    }

    // ── 2. Per-gas totals ────────────────────────────────────────────────────
    const GASES: Array<{
      zip: string; id: string; label_es: string; label_en: string; unit: string;
      citation: string;
    }> = [
      {
        zip: "EDGAR_CH4_1970_2025.zip", id: "edgar_ch4_total",
        label_es: "Emisiones de metano (CH4), todas las fuentes salvo UTCUTS",
        label_en: "Methane (CH4) emissions, all sources excl. LULUCF",
        unit: "Gg CH4", citation: "edgar-gas-ch4",
      },
      {
        zip: "EDGAR_N2O_1970_2025.zip", id: "edgar_n2o_total",
        label_es: "Emisiones de óxido nitroso (N2O), todas las fuentes salvo UTCUTS",
        label_en: "Nitrous oxide (N2O) emissions, all sources excl. LULUCF",
        unit: "Gg N2O", citation: "edgar-gas-n2o",
      },
      {
        zip: "EDGAR_AR5g_F-gases_1990_2025.zip", id: "edgar_fgases_co2e",
        label_es: "Emisiones de gases fluorados (HFC, HCFC, PFC, SF6, NF3) en CO2e",
        label_en: "Fluorinated gas emissions (HFC, HCFC, PFC, SF6, NF3) in CO2e",
        unit: UNIT_CO2E, citation: "edgar-gas-fgas",
      },
    ];
    for (const g of GASES) {
      const grid = await loadSheet(g.zip, "TOTALS BY COUNTRY");
      if (!grid) continue;
      // F-gases carry one row per substance; summing every kept row is what
      // gives the country aggregate (and is a no-op for the single-row gases).
      const store = accumulate(grid, () => true);
      emit(
        {
          id: g.id,
          label_es: g.label_es,
          label_en: g.label_en,
          unit: g.unit,
          good_direction: "down",
          pillars: ["medio-ambiente-clima"],
          source_key: "JRC_EDGAR",
          source_name: SOURCE_NAME,
          citation_prefix: g.citation,
          source_url: profileUrl,
        },
        store,
        out,
      );
    }

    return out;
  },
};
