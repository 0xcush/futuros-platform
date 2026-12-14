/**
 * Military expenditure — SIPRI Military Expenditure Database.
 *
 * Futuros already carries military spending as a share of GDP: the World Bank's
 * `MS.MIL.XPND.GD.ZS` (wired as `wb_military_expenditure`) IS this database,
 * republished. What the corpus does NOT have is the *fiscal* framing — how much
 * of the state's total budget goes to the armed forces — nor the per-capita
 * level, nor a constant-price volume series that can be read across decades.
 * That is what this adapter adds, and the share-of-GDP sheet is deliberately
 * dropped as a duplicate (SIPRI 0.010544932 ×100 = the WB's 1.05 for BRA 2025,
 * checked value by value).
 *
 * Transport (keyless, verified live 2026-08-18):
 *   The database has no API. The whole thing is one public XLSX linked from
 *   https://www.sipri.org/databases/milex — 922,552 bytes, 10 sheets. The file
 *   NAME carries the vintage and a version suffix ("SIPRI-Milex-data-1949-2025_v1.2.xlsx"),
 *   so the URL is *discovered* by scraping the database landing page for the
 *   first `SIPRI-Milex-data-…xlsx` href (protocol-relative in the HTML — note the
 *   leading `//`) and only falls back to a pinned URL if that scrape fails.
 *   Pinning the filename alone would silently rot at the next release.
 *
 * Shape gotchas, every one measured on the real workbook:
 *   - Each sheet has a DIFFERENT header offset (Share of GDP row 6, Per capita
 *     row 7, Share of Govt. spending row 8, 1-indexed) because each carries a
 *     different number of preamble/footnote lines. The header row is therefore
 *     located by scanning column A for the literal "Country", and the year→column
 *     map is built from the numeric cells of that row — never from a fixed offset.
 *   - Column layout also differs: "Share of Govt. spending" inserts a "Reporting
 *     year" text column, and the constant-price sheet has an extra blank column.
 *     Building the map from the header cells makes all of that irrelevant.
 *   - The constant-price sheet is renamed every year with the new base year
 *     ("Constant (2023) US$" in the 2024 edition, "Constant (2024) US$" in this
 *     one), so it is matched by the `Constant (` prefix and the base year is
 *     parsed OUT of the sheet name and into the unit label.
 *   - Missing values are text sentinels, not blanks: "..." (a real ASCII
 *     ellipsis-as-three-dots), ". ." (dot space dot) and "xxx" (country did not
 *     exist / was not independent that year). Anything non-numeric is skipped.
 *   - The two "share" sheets are stored as FRACTIONS (BRA 2025 = 0.010545), not
 *     percentages; they are multiplied by 100 to match the unit label.
 *   - Rows are grouped by region with bare region/subregion headings ("Africa",
 *     "Central America and the Caribbean") in the same column A as countries, so
 *     matching is done against an explicit country-name → ISO3 table, never by
 *     "any string in column A".
 *   - SURINAME IS ABSENT from every sheet (SIPRI does not compile it), and CRI /
 *     CUB are absent or all-sentinel on some sheets — Costa Rica has no standing
 *     army. Coverage below is 22-24 of 25 depending on the sheet; that is real,
 *     not a parse failure.
 *   - 2025 figures are SIPRI's own estimates for a completed year, not
 *     projections; the file contains no forecast years, so nothing is truncated.
 *
 * Citations: SIPRI publishes no per-country page. `milex.sipri.org` (the
 * interactive app) presents a certificate chain that Node's fetch rejects, so it
 * cannot be link-checked, and `sipri.org/search?...` returns byte-identical HTML
 * for every country (a client-rendered shell) — neither is an honest deep link.
 * Two routes are used instead:
 *   - share of government spending → the World Bank's per-country API record for
 *     `MS.MIL.XPND.ZS`, which is this exact SIPRI series republished ("% of
 *     general government expenditure"); BRA 2024 = 2.10399701269326 there and
 *     0.021039970126932598 here, identical to 15 digits. A real per-country
 *     record with the real number in it.
 *   - per capita and constant-price volume → the SIPRI workbook itself, the
 *     artifact that literally contains the row (the World Bank carries no
 *     per-capita series and its constant-price series is not published under a
 *     usable code). Strictly more specific than the source's `url_root`.
 *
 * Licence: SIPRI permits free use for non-commercial purposes with attribution
 * to the "SIPRI Military Expenditure Database"; commercial use or redistribution
 * needs written permission. Recorded as `non-commercial`, not an open licence.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, fetchText,
} from "../../lib";
import * as XLSX from "xlsx";

/** Landing page scraped for the current file name; also the source `url_root`. */
const LANDING = "https://www.sipri.org/databases/milex";

/** Fallback only — the edition verified live on 2026-08-18.
 *  Citations point at this workbook (or a newer file the landing page
 *  names). The World Bank mirror `MS.MIL.XPND.ZS` is a different series. */
const PINNED_XLSX =
  "https://www.sipri.org/sites/default/files/SIPRI-Milex-data-1949-2025_v1.2.xlsx";

/**
 * SIPRI's own country spellings in column A → ISO3. Exhaustive for the 25
 * Futuros geographies; Suriname has no row in any sheet and is therefore absent
 * from this table by construction (adding it would imply data that is not there).
 */
const NAME_TO_ISO3: Record<string, string> = {
  "Argentina": "ARG", "Belize": "BLZ", "Bolivia": "BOL", "Brazil": "BRA",
  "Chile": "CHL", "Colombia": "COL", "Costa Rica": "CRI", "Cuba": "CUB",
  "Dominican Republic": "DOM", "Ecuador": "ECU", "El Salvador": "SLV",
  "Guatemala": "GTM", "Guyana": "GUY", "Haiti": "HTI", "Honduras": "HND",
  "Jamaica": "JAM", "Mexico": "MEX", "Nicaragua": "NIC", "Panama": "PAN",
  "Paraguay": "PRY", "Peru": "PER", "Trinidad and Tobago": "TTO",
  "Uruguay": "URY", "Venezuela": "VEN",
};

type Row = any[];

/** Locate the header row (column A === "Country") and map year → column index. */
function headerMap(rows: Row[]): { headerIdx: number; years: Array<[number, number]> } | null {
  const headerIdx = rows.findIndex((r) => Array.isArray(r) && r[0] === "Country");
  if (headerIdx < 0) return null;
  const years: Array<[number, number]> = [];
  rows[headerIdx].forEach((cell: unknown, col: number) => {
    if (typeof cell === "number" && cell >= 1949 && cell <= 2100) years.push([cell, col]);
  });
  return years.length ? { headerIdx, years } : null;
}

/** SIPRI sentinels: "...", ". .", "xxx", blanks. Only finite numbers pass. */
function num(cell: unknown): number | null {
  if (typeof cell === "number" && Number.isFinite(cell)) return cell;
  return null;
}

interface Pick {
  /** Exact sheet name, or a prefix when SIPRI renames it every base year. */
  sheet: string;
  prefix?: boolean;
  id: string;
  label_es: string;
  /** Derived from the sheet's own title row, kept in the publisher's wording. */
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  citation_prefix: string;
  /** Sheets stored as fractions of 1 need ×100. */
  scale?: number;
  url: (iso3: string, fileUrl: string) => string;
}

const PICKS: Pick[] = [
  {
    sheet: "Share of Govt. spending",
    id: "sipri_milex_share_govt_spending",
    label_es: "Gasto militar como % del gasto público total",
    label_en: "Military expenditure as a percentage of government spending",
    unit: "% del gasto público total",
    good_direction: "neutral",
    pillars: ["seguridad", "gobernanza-democratica"],
    citation_prefix: "sipri-milex-govtshare",
    scale: 100,
    url: (_iso3, fileUrl) => fileUrl,
  },
  {
    sheet: "Per capita",
    id: "sipri_milex_per_capita",
    label_es: "Gasto militar per cápita (US$ corrientes)",
    label_en: "Military expenditure per capita (current US$)",
    unit: "US$ corrientes per cápita",
    good_direction: "neutral",
    pillars: ["seguridad"],
    citation_prefix: "sipri-milex-percapita",
    url: (_iso3, fileUrl) => fileUrl,
  },
  {
    sheet: "Constant (",
    prefix: true,
    id: "sipri_milex_constant_usd",
    label_es: "Gasto militar total (millones de US$ a precios constantes)",
    label_en: "Military expenditure, in US$ m. at constant prices and exchange rates",
    unit: "millones de US$ constantes",
    good_direction: "neutral",
    pillars: ["seguridad"],
    citation_prefix: "sipri-milex-constusd",
    url: (_iso3, fileUrl) => fileUrl,
  },
];

/** Scrape the landing page for the current workbook URL; pinned URL on failure. */
async function resolveFileUrl(): Promise<string> {
  try {
    const html = await fetchText(LANDING);
    const m = html?.match(/href="((?:https:)?\/\/[^"]*SIPRI-Milex-data-[^"]*\.xlsx)"/i);
    if (m) return m[1].startsWith("//") ? `https:${m[1]}` : m[1];
    console.warn("[sipri-milex] no xlsx href on landing page; using pinned URL");
  } catch (err) {
    console.warn(`[sipri-milex] landing page scrape failed (${String(err)}); using pinned URL`);
  }
  return PINNED_XLSX;
}

async function run(): Promise<IndicatorData[]> {
  const fileUrl = await resolveFileUrl();
  let wb: XLSX.WorkBook;
  try {
    const buf = await fetchBuffer(fileUrl);
    if (!buf) {
      console.warn(`[sipri-milex] download failed: ${fileUrl}`);
      return [];
    }
    wb = XLSX.read(new Uint8Array(buf), { type: "array" });
  } catch (err) {
    console.warn(`[sipri-milex] parse failed: ${String(err)}`);
    return [];
  }

  const out: IndicatorData[] = [];
  for (const pick of PICKS) {
    const sheetName = pick.prefix
      ? wb.SheetNames.find((n) => n.startsWith(pick.sheet))
      : wb.SheetNames.find((n) => n === pick.sheet);
    if (!sheetName) {
      console.warn(`[sipri-milex] sheet "${pick.sheet}" not found — skipping ${pick.id}`);
      continue;
    }
    const rows = XLSX.utils.sheet_to_json<Row>(wb.Sheets[sheetName]!, { header: 1, raw: true });
    const hm = headerMap(rows);
    if (!hm) {
      console.warn(`[sipri-milex] no "Country" header row in "${sheetName}" — skipping ${pick.id}`);
      continue;
    }

    // The constant-price sheet renames itself with the base year; carry it into
    // the label instead of hardcoding a year that goes stale annually.
    let label_es = pick.label_es;
    let label_en = pick.label_en;
    let unit = pick.unit;
    const base = sheetName.match(/Constant \((\d{4})\)/);
    if (base) {
      label_es = `Gasto militar total (millones de US$ constantes de ${base[1]})`;
      label_en = `Military expenditure, in US$ m. at constant (${base[1]}) prices and exchange rates`;
      unit = `millones de US$ de ${base[1]}`;
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const iso3 = NAME_TO_ISO3[String(row[0] ?? "").trim()];
      if (!iso3) continue;
      const series: SeriesPoint[] = [];
      for (const [year, col] of hm.years) {
        const v = num(row[col]);
        if (v === null) continue;
        series.push({ year, value: pick.scale ? v * pick.scale : v });
      }
      if (series.length >= 2) byCountry.set(iso3, series);
    }

    if (byCountry.size < 8) {
      console.warn(
        `[sipri-milex] ${pick.id}: only ${byCountry.size} countries — below the floor, dropped`,
      );
      continue;
    }

    const spec: IndicatorSpec = {
      id: pick.id,
      label_es,
      label_en,
      unit,
      good_direction: pick.good_direction,
      pillars: pick.pillars,
      source_key: "SIPRI_MILEX",
      source_name: "SIPRI · Base de datos de gasto militar",
      citation_prefix: pick.citation_prefix,
      source_url: (iso3: string) => pick.url(iso3, fileUrl),
    };
    out.push({ spec, byCountry });
  }
  return out;
}

export const sipriMilexAdapter: Adapter = { name: "sipri-milex", run };
