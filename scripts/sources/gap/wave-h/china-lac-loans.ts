/**
 * Chinese Loans to Latin America and the Caribbean Database
 * (Myers & Gallagher; Boston University Global Development Policy Center +
 * Inter-American Dialogue). Key BU_CHINA_LAC, citation prefixes `bu-china-lac-*`.
 *
 * Verified live 2026-09-30:
 *   - The old hint URLs are dead or stale: bu.edu/gdp/chinese-loans-to-latin-america-database
 *     is a 404 and bu.edu/gdp/china-latin-america-database/ is a 2017 blog post.
 *   - The live database is the Dialogue React app at
 *     https://thedialogue.org/MapLists/index.html (embedded on
 *     thedialogue.org/china-latin-america-finance-databases). It bundles the
 *     loan-level CSV as a content-hashed static asset
 *     (static/media/data2024.4da4abc3.csv today). The hash changes with every
 *     edition, so the adapter DISCOVERS it at run time:
 *       index.html → static/js/main.<hash>.chunk.js → static/media/data<YYYY>.<hash>.csv
 *   - CSV columns: BU ID, Year, Country, Type, Lender, Amount ($m), Purpose.
 *     133 sovereign loans from CDB and CHEXIM, loan years 2005-2023, 18
 *     borrowers, of which 13 are Futuros geos (VEN BRA ECU ARG BOL JAM MEX SUR
 *     TTO CRI GUY CUB PER). ATG, BHS, BRB, DMA and GRD are outside the 25-ISO3
 *     set and are dropped.
 *
 * What Futuros derives (and why only these two):
 *   - Cumulative committed lending since the country's first recorded loan, per
 *     year up to the edition's last loan year (max `Year` in the CSV). This is a
 *     running sum of recorded loans, not an estimate: the database is the
 *     exhaustive register of CDB/CHEXIM sovereign lending to the region, so a
 *     year with no new loan leaves the recorded stock unchanged. It is a stock
 *     of commitments, NOT outstanding debt (no repayment data).
 *   - The same running sum restricted to the database's own `Type =
 *     Infrastructure` classification.
 *   - An annual-commitments series was considered and NOT shipped: it would
 *     need a zero written for every loan-free year, which the honesty contract
 *     treats as imputation. The per-loan table is better served as an entity
 *     surface later.
 *   - Countries with no recorded loan get NO series (never a zero). The LATAM
 *     cell is therefore the mean among borrowing countries, stated in the
 *     methodology.
 *   - good_direction is "neutral": more or less Chinese state lending is not a
 *     normative good, and neutral keeps it out of the composite.
 *
 * License: no explicit license is published; citation is requested
 * (Myers & Gallagher). Registry posture = cite-only, redistribute:true for the
 * derived aggregates.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  BROWSER_UA, fetchText, parseCsv,
} from "../../lib";

export const DIALOGUE_APP_ROOT = "https://thedialogue.org/MapLists/";
export const DIALOGUE_INDEX = `${DIALOGUE_APP_ROOT}index.html`;

/** CSV `Country` value → Futuros ISO3. Only the 25 Futuros geos are listed. */
export const CHINA_LAC_NAME_TO_ISO3: Record<string, string> = {
  "Argentina": "ARG",
  "Belize": "BLZ",
  "Bolivia": "BOL",
  "Brazil": "BRA",
  "Chile": "CHL",
  "Colombia": "COL",
  "Costa Rica": "CRI",
  "Cuba": "CUB",
  "Dominican Republic": "DOM",
  "Ecuador": "ECU",
  "Guatemala": "GTM",
  "Guyana": "GUY",
  "Honduras": "HND",
  "Haiti": "HTI",
  "Jamaica": "JAM",
  "Mexico": "MEX",
  "Nicaragua": "NIC",
  "Panama": "PAN",
  "Peru": "PER",
  "Paraguay": "PRY",
  "El Salvador": "SLV",
  "Suriname": "SUR",
  "Trinidad and Tobago": "TTO",
  "Uruguay": "URY",
  "Venezuela": "VEN",
};

/** Borrowers in the database that are outside the 25-ISO3 set: dropped quietly. */
export const CHINA_LAC_KNOWN_OUT_OF_SET = new Set([
  "Antigua and Barbuda", "Bahamas", "Barbados", "Dominica", "Grenada",
]);

const ISO3_TO_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(CHINA_LAC_NAME_TO_ISO3).map(([n, iso]) => [iso, n]),
);

/**
 * Same slug the Dialogue app computes for its country route (Trott `slug`
 * package, default mode: lowercase, spaces → "-"), e.g. "trinidad-and-tobago".
 */
export function chinaLacCountrySlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "-");
}

/** Per-country view in the Dialogue app (policy-bank lending, country panel). */
export function chinaLacCountryUrl(iso3: string): string {
  const name = ISO3_TO_NAME[iso3];
  if (!name) return `${DIALOGUE_INDEX}#/Policy/List/amount`;
  return `${DIALOGUE_INDEX}#/Policy/country/${chinaLacCountrySlug(name)}`;
}

/** index.html → main chunk path (relative to the app root), or null. */
export function findMainChunk(html: string): string | null {
  const m = html.match(/static\/js\/main\.[0-9a-f]+\.chunk\.js/);
  return m ? m[0] : null;
}

/** main chunk JS → newest bundled `data<YYYY>.<hash>.csv` path, or null. */
export function findDataCsv(js: string): { path: string; edition: number } | null {
  const hits = [...js.matchAll(/static\/media\/data(\d{4})\.[0-9a-f]+\.csv/g)];
  if (!hits.length) return null;
  hits.sort((a, b) => Number(b[1]) - Number(a[1]));
  return { path: hits[0][0], edition: Number(hits[0][1]) };
}

export interface ChinaLacLoan {
  bu_id: string;
  iso3: string;
  year: number;
  type: string;
  lender: string;
  amount_usd_m: number;
}

/**
 * CSV rows → loans in Futuros geos. Drops out-of-set borrowers, rows with a
 * non-finite or non-positive amount, and rows with an implausible year. Unknown
 * country names are returned so the caller can warn (never guessed).
 */
export function parseChinaLacRows(
  rows: Array<Record<string, string>>,
): { loans: ChinaLacLoan[]; unknownCountries: string[] } {
  const loans: ChinaLacLoan[] = [];
  const unknown = new Set<string>();
  for (const r of rows) {
    const country = (r["Country"] ?? "").trim();
    if (!country) continue;
    const iso3 = CHINA_LAC_NAME_TO_ISO3[country];
    if (!iso3) {
      if (!CHINA_LAC_KNOWN_OUT_OF_SET.has(country)) unknown.add(country);
      continue;
    }
    const year = Number((r["Year"] ?? "").trim());
    if (!Number.isInteger(year) || year < 2000 || year > 2100) continue;
    const rawAmt = (r["Amount ($m)"] ?? "").trim().replace(/,/g, "");
    if (rawAmt === "") continue;
    const amount = Number(rawAmt);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    loans.push({
      bu_id: (r["BU ID"] ?? "").trim(),
      iso3,
      year,
      type: (r["Type"] ?? "").trim(),
      lender: (r["Lender"] ?? "").trim(),
      amount_usd_m: amount,
    });
  }
  return { loans, unknownCountries: [...unknown].sort() };
}

/**
 * Running sum of recorded commitments per country, one point per year from the
 * country's first recorded loan through `endYear` (the edition's last loan
 * year). Countries without a matching loan get no entry at all.
 */
export function cumulativeByCountry(
  loans: ChinaLacLoan[],
  endYear: number,
  filter: (l: ChinaLacLoan) => boolean = () => true,
): Map<string, SeriesPoint[]> {
  const perYear = new Map<string, Map<number, number>>();
  for (const l of loans) {
    if (!filter(l) || l.year > endYear) continue;
    const m = perYear.get(l.iso3) ?? new Map<number, number>();
    m.set(l.year, (m.get(l.year) ?? 0) + l.amount_usd_m);
    perYear.set(l.iso3, m);
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso3, m] of perYear) {
    const first = Math.min(...m.keys());
    let running = 0;
    const series: SeriesPoint[] = [];
    for (let y = first; y <= endYear; y++) {
      running += m.get(y) ?? 0;
      series.push({ year: y, value: Math.round(running * 100) / 100 });
    }
    out.set(iso3, series);
  }
  return out;
}

const SOURCE_NAME =
  "Chinese Loans to Latin America and the Caribbean Database (BU GDP Center / Inter-American Dialogue)";

const BASE: Omit<IndicatorSpec, "id" | "label_es" | "label_en" | "pillars" | "citation_prefix"> = {
  unit: "USD millones",
  good_direction: "neutral",
  source_key: "BU_CHINA_LAC",
  source_name: SOURCE_NAME,
  source_url: chinaLacCountryUrl,
  // A borrower whose only loan falls in the edition's last year has one real
  // point; dropping it would hide a recorded loan.
  minPoints: 1,
};

export const CHINA_LAC_SPECS: Array<{ spec: IndicatorSpec; filter: (l: ChinaLacLoan) => boolean }> = [
  {
    spec: {
      ...BASE,
      id: "bu_china_lac_loans_cumulative_usd_m",
      label_es: "Préstamos acumulados de bancos estatales chinos (CDB/CHEXIM) desde el primer préstamo",
      label_en: "Cumulative Chinese state-bank loans (CDB/CHEXIM) since first loan",
      pillars: ["trabajo-economia"],
      citation_prefix: "bu-china-lac-cum",
    },
    filter: () => true,
  },
  {
    spec: {
      ...BASE,
      id: "bu_china_lac_loans_infra_cumulative_usd_m",
      label_es: "Préstamos acumulados de bancos estatales chinos para infraestructura",
      label_en: "Cumulative Chinese state-bank loans for infrastructure",
      pillars: ["infraestructura"],
      citation_prefix: "bu-china-lac-infra",
    },
    filter: (l) => l.type === "Infrastructure",
  },
];

export const adapterChinaLacLoans: Adapter = {
  name: "BU GDP Center China-LAC loans",
  run: async () => {
    const html = await fetchText(DIALOGUE_INDEX, { ua: BROWSER_UA, timeoutMs: 30_000 });
    const chunk = html ? findMainChunk(html) : null;
    if (!chunk) {
      console.warn("  [bu-china-lac] MapLists index or main chunk unreachable · honest empty");
      return [];
    }
    const js = await fetchText(DIALOGUE_APP_ROOT + chunk, { ua: BROWSER_UA, timeoutMs: 60_000 });
    const csvRef = js ? findDataCsv(js) : null;
    if (!csvRef) {
      console.warn("  [bu-china-lac] no data<YYYY>.<hash>.csv referenced in main chunk · honest empty");
      return [];
    }
    const csv = await fetchText(DIALOGUE_APP_ROOT + csvRef.path, { ua: BROWSER_UA, timeoutMs: 60_000 });
    if (!csv) {
      console.warn(`  [bu-china-lac] ${csvRef.path} unreachable · honest empty`);
      return [];
    }
    const rows = parseCsv(csv);
    const { loans, unknownCountries } = parseChinaLacRows(rows);
    if (unknownCountries.length) {
      console.warn(`  [bu-china-lac] unmapped borrower names (dropped): ${unknownCountries.join(", ")}`);
    }
    if (!loans.length) {
      console.warn("  [bu-china-lac] CSV parsed to zero LAC loans · honest empty");
      return [];
    }
    const endYear = Math.max(...loans.map((l) => l.year));
    console.log(
      `  [bu-china-lac] edition ${csvRef.edition}: ${rows.length} rows, ${loans.length} in Futuros geos, loan years to ${endYear}`,
    );
    const out: IndicatorData[] = [];
    for (const { spec, filter } of CHINA_LAC_SPECS) {
      const byCountry = cumulativeByCountry(loans, endYear, filter);
      if (byCountry.size < 8) {
        console.warn(`  [bu-china-lac] ${spec.id}: only ${byCountry.size} countries · skipped`);
        continue;
      }
      out.push({ spec, byCountry });
    }
    return out;
  },
};
