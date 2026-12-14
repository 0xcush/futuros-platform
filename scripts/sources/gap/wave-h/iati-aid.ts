/**
 * IATI aid activities · disbursements and commitments per recipient country.
 *
 * Upstream: the IATI Registry (publisher-declared open licences, mostly
 * CC BY 4.0 / ODC-PDDL / CC0), queried through d-portal.org, the IATI
 * Secretariat's keyless query layer over the full registry. The IATI
 * Datastore (api.iatistandard.org) needs a subscription key; d-portal does not.
 *
 * One GET per (transaction type, calendar year) returns every Futuros country
 * at once, grouped by recipient country and reporting organisation:
 *
 *   https://d-portal.org/q.json?from=act,trans,country
 *     &country_code=AR|BZ|...|VE&trans_code=D
 *     &trans_day_gteq=2025-01-01&trans_day_lt=2026-01-01
 *     &groupby=country_code,reporting_ref
 *     &select=country_code,reporting_ref,sum_of_percent_of_trans_usd&limit=-1
 *
 * `sum_of_percent_of_trans_usd` = SUM(trans_usd * country_percent / 100): a
 * multi-country activity contributes only its declared share to each country.
 *
 * Indicators (all good_direction "neutral" · more aid is not "better"):
 *   iati_disbursements_usd          trans_code D, every reporter
 *   iati_disbursements_excl_mdb_usd trans_code D, minus multilateral
 *                                   development banks (MDB_REPORTERS below)
 *   iati_commitments_usd            trans_code C, every reporter
 *
 * Why the MDB cut: IFI loan and equity disbursements are lumpy and dwarf grant
 * cooperation (PAN 2025: USD 9.36B total, of which one IFC transaction
 * XM-DAC-903-SII-51825 = USD 7.0B). The cut is a fixed, named reporter list
 * (verified by reporting-org name on d-portal 2026-09-30), never a heuristic.
 *
 * Honesty:
 *   - Only complete calendar years (up to currentYear - 1). The running year
 *     is partial and never emitted.
 *   - A country-year with no rows is a gap, not a zero. A non-positive net sum
 *     (reversals exceed flows) is dropped, not clamped.
 *   - Pass-through flows reported by both funder and implementer can be
 *     double-counted; IATI coverage also grew over time, so part of any trend
 *     is reporting coverage. Both caveats live in the source methodology.
 *   - Fewer than 8 countries for an indicator -> indicator skipped.
 */
import {
  ISO3_COUNTRIES, ISO3_TO_ISO2, ISO2_TO_ISO3,
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, mapLimit, toSeries,
} from "../../lib";

export const DPORTAL_ROOT = "https://d-portal.org";
export const IATI_START_YEAR = 2015;

/**
 * Multilateral development banks reporting to IATI with LAC flows. Verified by
 * `reporting` name on d-portal (2026-09-30). Grant windows that are NOT banks
 * (World Bank Trust Funds XI-IATI-WBTF, Global Fund 47045, Green Climate Fund
 * XM-DAC-41317) stay in.
 */
export const MDB_REPORTERS: ReadonlySet<string> = new Set([
  "XM-DAC-903",   // International Finance Corporation
  "44000",        // World Bank (IBRD/IDA)
  "XI-IATI-IADB", // Inter-American Development Bank
  "XM-DAC-46012", // IDB Invest
  "XM-DAC-46007", // Banco Centroamericano de Integracion Economica (CABEI)
  "XM-DAC-46008", // CAF Development Bank of Latin America and the Caribbean
  "XM-DAC-46009", // Caribbean Development Bank
  "XM-DAC-46027", // FONPLATA Development Bank
  "XM-DAC-918-3", // European Investment Bank
]);

export type IatiTransCode = "D" | "C";

export interface DportalRow {
  country_code?: string | null;
  reporting_ref?: string | null;
  sum_of_percent_of_trans_usd?: number | string | null;
}

/** The exact d-portal GET for one transaction type and one calendar year. */
export function dportalYearUrl(transCode: IatiTransCode, year: number): string {
  const codes = ISO3_COUNTRIES.map((iso) => ISO3_TO_ISO2[iso]).join("|");
  const q = [
    "from=act,trans,country",
    `country_code=${codes}`,
    `trans_code=${transCode}`,
    `trans_day_gteq=${year}-01-01`,
    `trans_day_lt=${year + 1}-01-01`,
    "groupby=country_code,reporting_ref",
    "select=country_code,reporting_ref,sum_of_percent_of_trans_usd",
    "limit=-1",
  ].join("&");
  return `${DPORTAL_ROOT}/q.json?${q}`;
}

/** Per-country deep link: the d-portal recipient-country dashboard. */
export function iatiCountryUrl(iso3: string): string {
  const iso2 = ISO3_TO_ISO2[iso3] ?? iso3;
  return `${DPORTAL_ROOT}/ctrack.html?country=${iso2}#view=main`;
}

/**
 * Sum d-portal rows to one USD total per Futuros ISO3. Rows outside the 25
 * Futuros geos, rows with a non-finite amount, and (optionally) rows from an
 * excluded reporter are ignored. A non-positive country total is dropped.
 */
export function totalsFromDportalRows(
  rows: DportalRow[],
  exclude?: ReadonlySet<string>,
): Map<string, number> {
  const acc = new Map<string, number>();
  for (const r of rows) {
    const iso2 = (r.country_code ?? "").toUpperCase();
    const iso3 = ISO2_TO_ISO3[iso2];
    if (!iso3) continue;
    if (exclude && r.reporting_ref && exclude.has(r.reporting_ref)) continue;
    const v = typeof r.sum_of_percent_of_trans_usd === "string"
      ? Number(r.sum_of_percent_of_trans_usd)
      : r.sum_of_percent_of_trans_usd;
    if (v == null || !Number.isFinite(v)) continue;
    acc.set(iso3, (acc.get(iso3) ?? 0) + v);
  }
  const out = new Map<string, number>();
  for (const [iso3, v] of acc) if (v > 0) out.set(iso3, Math.round(v));
  return out;
}

/** Fold per-year country totals into ascending, gap-preserving series. */
export function seriesFromYearTotals(
  byYear: Map<number, Map<string, number>>,
  minPoints = 2,
): Map<string, SeriesPoint[]> {
  const pts = new Map<string, Array<{ year: number; value: number | null }>>();
  for (const [year, totals] of byYear) {
    for (const [iso3, value] of totals) {
      if (!pts.has(iso3)) pts.set(iso3, []);
      pts.get(iso3)!.push({ year, value });
    }
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso3, p] of pts) {
    const s = toSeries(p);
    if (s.length >= minPoints) out.set(iso3, s);
  }
  return out;
}

const BASE = {
  unit: "USD",
  good_direction: "neutral" as const,
  source_key: "IATI",
  source_name: "IATI · Iniciativa Internacional para la Transparencia de la Ayuda (vía d-portal)",
  source_url: iatiCountryUrl,
};

interface Pick {
  transCode: IatiTransCode;
  exclude?: ReadonlySet<string>;
  spec: IndicatorSpec;
}

export const IATI_PICKS: Pick[] = [
  {
    transCode: "D",
    spec: {
      ...BASE,
      id: "iati_disbursements_usd",
      label_es: "Desembolsos de cooperación reportados a IATI (USD corrientes)",
      label_en: "Aid disbursements reported to IATI (current USD)",
      pillars: ["gobernanza-democratica", "trabajo-economia"],
      citation_prefix: "iati-aid-disb",
    },
  },
  {
    transCode: "D",
    exclude: MDB_REPORTERS,
    spec: {
      ...BASE,
      id: "iati_disbursements_excl_mdb_usd",
      label_es: "Desembolsos reportados a IATI sin bancos multilaterales de desarrollo (USD corrientes)",
      label_en: "Aid disbursements reported to IATI excluding multilateral development banks (current USD)",
      pillars: ["gobernanza-democratica"],
      citation_prefix: "iati-aid-disbnomdb",
    },
  },
  {
    transCode: "C",
    spec: {
      ...BASE,
      id: "iati_commitments_usd",
      label_es: "Compromisos de cooperación reportados a IATI (USD corrientes)",
      label_en: "Aid commitments reported to IATI (current USD)",
      pillars: ["gobernanza-democratica"],
      citation_prefix: "iati-aid-commit",
    },
  },
];

async function fetchYear(
  transCode: IatiTransCode,
  year: number,
): Promise<DportalRow[] | null> {
  const body = await fetchJson<{ rows?: DportalRow[]; error?: string }>(
    dportalYearUrl(transCode, year),
    { retries: 2, timeoutMs: 90_000 },
  );
  if (!body || body.error || !Array.isArray(body.rows)) {
    console.warn(`  [iati-aid] ${transCode} ${year}: no rows${body?.error ? ` (${body.error})` : ""}`);
    return null;
  }
  return body.rows;
}

export const adapterIatiAid: Adapter = {
  name: "IATI aid disbursements (d-portal)",
  run: async (): Promise<IndicatorData[]> => {
    const lastYear = new Date().getUTCFullYear() - 1; // running year is partial
    const years: number[] = [];
    for (let y = IATI_START_YEAR; y <= lastYear; y++) years.push(y);

    const codes: IatiTransCode[] = ["D", "C"];
    const jobs = codes.flatMap((c) => years.map((y) => ({ c, y })));
    const fetched = await mapLimit(jobs, 3, async ({ c, y }) => ({ c, y, rows: await fetchYear(c, y) }));

    const rowsBy = new Map<IatiTransCode, Map<number, DportalRow[]>>();
    for (const { c, y, rows } of fetched) {
      if (!rows) continue; // failed year = gap, never imputed
      if (!rowsBy.has(c)) rowsBy.set(c, new Map());
      rowsBy.get(c)!.set(y, rows);
    }

    const out: IndicatorData[] = [];
    for (const pick of IATI_PICKS) {
      const perYear = rowsBy.get(pick.transCode);
      if (!perYear || perYear.size === 0) {
        console.warn(`  [iati-aid] ${pick.spec.id}: upstream returned nothing, skipped`);
        continue;
      }
      const byYear = new Map<number, Map<string, number>>();
      for (const [y, rows] of perYear) byYear.set(y, totalsFromDportalRows(rows, pick.exclude));
      const byCountry = seriesFromYearTotals(byYear, 2);
      if (byCountry.size < 8) {
        console.warn(`  [iati-aid] ${pick.spec.id}: ${byCountry.size} countries < 8, skipped`);
        continue;
      }
      out.push({ spec: pick.spec, byCountry });
    }
    return out;
  },
};
