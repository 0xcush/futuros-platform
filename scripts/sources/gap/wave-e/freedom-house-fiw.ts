/**
 * Freedom House · Freedom in the World (FIW) — country totals into parameter-cache.
 *
 * Live workbook (verified 2026-08-24):
 *   https://freedomhouse.org/sites/default/files/2025-02/All_data_FIW_2013-2024.xlsx
 * The filename still says 2013-2024; the workbook's data sheet is `FIW13-25`
 * (Freedom in the World 2025). The 2026 edition is not ingested: its licence
 * was unresolved as of 2026-09-30.
 * Sheet `FIW13-25`: one row per country×edition, columns Edition / Status /
 * PR (0-40) / CL (0-60) / Total (0-100). Higher Total/PR/CL = freer.
 *
 * Only `C/T = c` (country) rows are kept; territories are dropped. Edition year
 * is used as the series year (FIW's own edition label). All 25 Futuros geos are
 * present for every edition 2013-2024.
 *
 * Deep links go to the country Freedom World page for the latest edition in
 * the series (never the generic freedomhouse.org landing page) so
 * check-source-links stays fail-closed.
 */
import {
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
  toSeries,
} from "../../lib";
import { downloadTemp, xlsxSheet } from "../../xlsx";

const FIW_URL =
  "https://freedomhouse.org/sites/default/files/2025-02/All_data_FIW_2013-2024.xlsx";

/** English Country/Territory names as published in the FIW workbook. */
const NAME_TO_ISO3: Record<string, string> = {
  Argentina: "ARG",
  Belize: "BLZ",
  Bolivia: "BOL",
  Brazil: "BRA",
  Chile: "CHL",
  Colombia: "COL",
  "Costa Rica": "CRI",
  Cuba: "CUB",
  "Dominican Republic": "DOM",
  Ecuador: "ECU",
  "El Salvador": "SLV",
  Guatemala: "GTM",
  Guyana: "GUY",
  Haiti: "HTI",
  Honduras: "HND",
  Jamaica: "JAM",
  Mexico: "MEX",
  Nicaragua: "NIC",
  Panama: "PAN",
  Paraguay: "PRY",
  Peru: "PER",
  Suriname: "SUR",
  "Trinidad and Tobago": "TTO",
  Uruguay: "URY",
  Venezuela: "VEN",
};

const ISO3_TO_SLUG: Record<string, string> = {
  ARG: "argentina",
  BLZ: "belize",
  BOL: "bolivia",
  BRA: "brazil",
  CHL: "chile",
  COL: "colombia",
  CRI: "costa-rica",
  CUB: "cuba",
  DOM: "dominican-republic",
  ECU: "ecuador",
  SLV: "el-salvador",
  GTM: "guatemala",
  GUY: "guyana",
  HTI: "haiti",
  HND: "honduras",
  JAM: "jamaica",
  MEX: "mexico",
  NIC: "nicaragua",
  PAN: "panama",
  PRY: "paraguay",
  PER: "peru",
  SUR: "suriname",
  TTO: "trinidad-and-tobago",
  URY: "uruguay",
  VEN: "venezuela",
};

function deepLink(iso3: string, edition: number): string {
  const slug = ISO3_TO_SLUG[iso3];
  return slug
    ? `https://freedomhouse.org/country/${slug}/freedom-world/${edition}`
    : "https://freedomhouse.org/report/freedom-world";
}

function num(s: string | undefined): number | null {
  if (s == null || s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

async function run(): Promise<IndicatorData[]> {
  const file = await downloadTemp(FIW_URL, "xlsx");
  if (!file) {
    console.warn("  [fiw] workbook download failed");
    return [];
  }
  const grid = xlsxSheet(file, "FIW13-25");
  if (grid.length < 3) {
    console.warn("  [fiw] sheet FIW13-25 empty or unreadable");
    return [];
  }

  // Row 0 is a title; row 1 is the header.
  const header = grid[1] ?? [];
  const col = (name: string): number => header.findIndex((h) => (h ?? "").trim() === name);
  const iName = col("Country/Territory");
  const iCt = col("C/T");
  const iEdition = col("Edition");
  const iPr = col("PR");
  const iCl = col("CL");
  const iTotal = col("Total");
  if ([iName, iCt, iEdition, iPr, iCl, iTotal].some((i) => i < 0)) {
    console.warn("  [fiw] expected columns missing from header", header.slice(0, 10));
    return [];
  }

  const totalPts = new Map<string, Array<{ year: number; value: number | null }>>();
  const prPts = new Map<string, Array<{ year: number; value: number | null }>>();
  const clPts = new Map<string, Array<{ year: number; value: number | null }>>();
  let latestEdition = 0;

  for (let r = 2; r < grid.length; r++) {
    const row = grid[r];
    if (!row) continue;
    if ((row[iCt] ?? "").trim().toLowerCase() !== "c") continue; // countries only
    const iso = NAME_TO_ISO3[(row[iName] ?? "").trim()];
    if (!iso) continue;
    const edition = num(row[iEdition]);
    if (edition == null || edition < 2013 || edition > 2100) continue;
    latestEdition = Math.max(latestEdition, edition);

    const total = num(row[iTotal]);
    const pr = num(row[iPr]);
    const cl = num(row[iCl]);

    if (!totalPts.has(iso)) totalPts.set(iso, []);
    if (!prPts.has(iso)) prPts.set(iso, []);
    if (!clPts.has(iso)) clPts.set(iso, []);
    // One observation per edition; later duplicate rows (none expected) overwrite.
    const push = (
      map: Map<string, Array<{ year: number; value: number | null }>>,
      value: number | null,
    ) => {
      const arr = map.get(iso)!;
      const existing = arr.findIndex((p) => p.year === edition);
      if (existing >= 0) arr[existing] = { year: edition, value };
      else arr.push({ year: edition, value });
    };
    push(totalPts, total);
    push(prPts, pr);
    push(clPts, cl);
  }

  const editionForLink = latestEdition || 2024;
  const link = (iso3: string) => deepLink(iso3, editionForLink);

  const mk = (
    id: string,
    label_es: string,
    label_en: string,
    unit: string,
    prefix: string,
    byCountryRaw: Map<string, Array<{ year: number; value: number | null }>>,
  ): IndicatorData | null => {
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, pts] of byCountryRaw) {
      const series = toSeries(pts);
      if (series.length >= 2) byCountry.set(iso, series);
    }
    if (byCountry.size < 8) {
      console.warn(`  [fiw] ${id}: only ${byCountry.size} countries — skipped`);
      return null;
    }
    const spec: IndicatorSpec = {
      id,
      label_es,
      label_en,
      unit,
      good_direction: "up",
      pillars: ["gobernanza-democratica"],
      source_key: "FIW",
      source_name: "Freedom House · Freedom in the World",
      citation_prefix: prefix,
      source_url: link,
    };
    return { spec, byCountry };
  };

  const out: IndicatorData[] = [];
  const total = mk(
    "fiw_total_score",
    "Puntaje Freedom in the World (0-100)",
    "Freedom in the World total score (0-100)",
    "puntaje 0-100",
    "fiw-total",
    totalPts,
  );
  const pr = mk(
    "fiw_political_rights",
    "Derechos políticos Freedom House (0-40)",
    "Freedom House political rights (0-40)",
    "puntaje 0-40",
    "fiw-pr",
    prPts,
  );
  const cl = mk(
    "fiw_civil_liberties",
    "Libertades civiles Freedom House (0-60)",
    "Freedom House civil liberties (0-60)",
    "puntaje 0-60",
    "fiw-cl",
    clPts,
  );
  for (const ind of [total, pr, cl]) if (ind) out.push(ind);
  console.log(
    `  [fiw] ${out.length} indicator(s), ${totalPts.size}/25 countries, editions through ${editionForLink}`,
  );
  return out;
}

export const adapterFreedomHouseFiw: Adapter = {
  name: "freedom-house-fiw",
  run,
};
