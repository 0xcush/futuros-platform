/**
 * Fiscal structure — IMF DataMapper API (two datasets: FPP + Fiscal Monitor).
 *
 * WHAT IS NEW HERE. Futuros already carries the two headline IMF fiscal numbers
 * through `ingest-weo.ts`: gross public debt (`imf_weo_govt_debt`, WEO code
 * GGXWDG_NGDP) and the overall balance (`imf_weo_fiscal_balance`, GGXCNL_NGDP).
 * What no wired source carries is the *composition* behind them — how large the
 * state is on both sides of the ledger (total revenue and total expenditure as
 * % of GDP, not just the OECD/OWID *tax* aggregates), how much of the deficit is
 * inherited interest rather than current policy (interest expense, primary
 * balance), how much debt survives netting financial assets (net debt), and how
 * much of the balance is the cycle rather than the stance (the cyclically
 * adjusted balances). Those are the six facts this adapter adds.
 *
 * TRANSPORT (keyless, verified live 2026-08-18)
 *   https://www.imf.org/external/datamapper/api/v1/<CODE>
 *   → 200, one JSON per indicator, ~75-215 kB, shaped
 *       {"values":{"<CODE>":{"<ISO3>":{"<year>": number, …}, …}}}
 *     Keys are ISO3 for countries and mixed pseudo-codes for aggregates
 *     (ADVEC, EMDE, WEOWORLD…), which we simply never look up. One call per
 *     indicator returns every country and every year, so seven calls cover the
 *     whole module; no per-country fan-out and no rate limiting observed.
 *   The indicator catalogue at /api/v1/indicators (200, ~48 kB) carries the
 *   publisher's own `label`, `unit`, `dataset` and `source` strings; every
 *   `label_en` and `unit` below is copied from it verbatim, never invented.
 *
 * GOTCHAS, all measured on the live API, not assumed:
 *   - **The country filter in the URL path is INERT.** The documented form
 *     `/api/v1/rev/ARG` returns the *identical* 211,557-byte all-country payload
 *     as `/api/v1/rev`; so do `/rev/USA`, `/rev/arg` and `/rev/ARG/BRA`. Query
 *     parameters (`?countries=ARG`, `?periods=2024`) are worse: the WAF in front
 *     of imf.org answers 200 with a 189-byte "Request Rejected" HTML body, which
 *     `fetchJson` would surface as a parse failure. So: never pass a filter,
 *     always slice locally.
 *   - **The DBnomics mirror of the Fiscal Monitor is a STALE VINTAGE.** This is
 *     the same defect `ingest-weo.ts` was written to fix, re-confirmed here:
 *     `IMF/FM/A.BR.GGXWDN_G01_GDP_PT` ends at 2030 and reads 70.35 for 2026,
 *     while the live April-2026 Fiscal Monitor on DataMapper ends at 2031 and
 *     reads 70.84. DataMapper is therefore both the transport AND the citation
 *     target — no mirror is used or cited anywhere in this module.
 *   - **The Fiscal Monitor ships PROJECTIONS through 2031** and the API exposes
 *     no flag separating them from outturns (the SDMX 3.0 dataflow IMF.FAD:FM
 *     declares a DERIVATION_TYPE observation attribute, but every data key we
 *     tried — `BRA.GGXWDN_G01_GDP_PT.A`, `BRA..A`, `*.…`, with and without
 *     `format=csv` — returns an empty `dataSets`, so the attribute is not
 *     reachable). The cut is therefore taken from the IMF's own historical
 *     compilation: the FPP database, published 12 December 2025, stops at 2024
 *     for every country. 2024 is the last year the Fund itself treats as
 *     history, so every series here is truncated at MAX_YEAR = 2024 and the
 *     2025-2031 Fiscal Monitor path is dropped rather than shipped as fact.
 *   - **CUBA is absent from both datasets** (0 observations on all seven codes),
 *     so every indicator here tops out at 24 of the 25 Futuros geographies.
 *   - Coverage of the Fiscal Monitor's derived series is much thinner than of
 *     its headline ones: net debt exists for 12 of our 25 (missing ARG BLZ CRI
 *     CUB ECU GTM HND HTI JAM NIC SLV SUR VEN) and the cyclically adjusted
 *     balances for 16 (missing BLZ BOL CUB HND HTI JAM NIC TTO VEN). All three
 *     clear the 8-country ingest floor; none of them is a LATAM-wide series and
 *     downstream comparisons must not read the gaps as zeros.
 *   - Values are full-precision floats (`33.805168381982`), years are string
 *     keys, and a missing year is an ABSENT KEY — never null, never "".
 *
 * DELIBERATE OMISSIONS (each would duplicate a fact the corpus already holds):
 *   - FPP `d` (gross public debt, % of GDP) — same concept as
 *     `imf_weo_govt_debt`, already ingested from the IMF's own SDMX WEO feed.
 *     Its 1827-2024 history is tempting, but a second copy of a live number is
 *     the failure mode this wave is explicitly guarding against.
 *   - FM `GGR_G01_GDP_PT` and `G_X_G01_GDP_PT` (revenue / expenditure, % of GDP)
 *     — byte-identical to FPP `rev` and `exp` over the overlap (ARG 2024 =
 *     31.477046285186 in both), and FPP runs from 1810 instead of 1990. The
 *     long series wins; the Fiscal Monitor copy is dropped.
 *   - FM `GGXONLB_G01_GDP_PT` (primary net lending/borrowing) — same concept as
 *     FPP `pb`, again with less history.
 *   - FPP `prim_exp` (primary expenditure) — identically `exp` − `ie`, both of
 *     which are shipped; a third series adds no information.
 *
 * CITATIONS. The per-country deep link is the DataMapper view the IMF itself
 * publishes, `…/datamapper/<CODE>@<DATASET>/<ISO3>` — the same pattern the wired
 * WEO citations use (`src/lib/source-registry.ts`, IMF `url_template`). Be aware
 * of what it is: a client-rendered SPA route, so the HTML the server returns is
 * byte-identical for ARG and BRA; the country is resolved in the browser. The
 * machine-readable artifact that literally contains each row is the API endpoint
 * documented above, and it is named in the source record's methodology so a
 * reader of the citation drawer can reach the numbers without a browser.
 *
 * Licence: IMF DataMapper / IMF Data terms — free redistribution with
 * attribution, no key and no account. Recorded as `cite-only` on both source
 * records; see the methodology text.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchText,
} from "../../lib";

const API = "https://www.imf.org/external/datamapper/api/v1";

/**
 * A plain, non-browser agent string. imf.org sits behind a WAF that inverts the
 * usual rule: a UA claiming to be Chrome is answered 403, while `curl/8.5.0`,
 * an empty UA and this honest identifier are all answered 200 (measured
 * 2026-08-18 with three UAs against the same URL in the same minute). That is
 * why this module cannot use `fetchJson`/`BROWSER_UA`.
 */
const INGEST_UA = "FuturosIngest/1.0 (+https://futuros.xyz)";

/**
 * Last year the IMF itself treats as history: the Public Finances in Modern
 * History database (Dec 2025 vintage) ends here for every country, while the
 * Fiscal Monitor continues to 2031 with projections.
 */
const MAX_YEAR = 2024;

interface Pick {
  /** DataMapper indicator code. */
  code: string;
  /** DataMapper dataset the code belongs to — part of the deep link. */
  dataset: "FPP" | "FM";
  id: string;
  citation_prefix: string;
  label_es: string;
  /** Verbatim from /api/v1/indicators → `label`. */
  label_en: string;
  /** Verbatim from /api/v1/indicators → `unit`, expressed in Spanish. */
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  source_key: string;
  source_name: string;
}

const PICKS: Pick[] = [
  {
    code: "rev", dataset: "FPP", id: "imf_fpp_revenue",
    citation_prefix: "imfdm-fpp-rev",
    label_es: "Ingresos totales del gobierno (% del PIB)",
    label_en: "Government revenue, percent of GDP",
    unit: "% del PIB", good_direction: "neutral",
    pillars: ["trabajo-economia", "gobernanza-democratica"],
    source_key: "IMF_FPP", source_name: "FMI · Public Finances in Modern History",
  },
  {
    code: "exp", dataset: "FPP", id: "imf_fpp_expenditure",
    citation_prefix: "imfdm-fpp-exp",
    label_es: "Gasto total del gobierno (% del PIB)",
    label_en: "Government expenditure, percent of GDP",
    unit: "% del PIB", good_direction: "neutral",
    pillars: ["trabajo-economia", "gobernanza-democratica"],
    source_key: "IMF_FPP", source_name: "FMI · Public Finances in Modern History",
  },
  {
    code: "pb", dataset: "FPP", id: "imf_fpp_primary_balance",
    citation_prefix: "imfdm-fpp-pb",
    label_es: "Resultado primario del gobierno (% del PIB)",
    label_en: "Government primary balance, percent of GDP",
    unit: "% del PIB", good_direction: "up",
    pillars: ["trabajo-economia"],
    source_key: "IMF_FPP", source_name: "FMI · Public Finances in Modern History",
  },
  {
    code: "ie", dataset: "FPP", id: "imf_fpp_interest_expense",
    citation_prefix: "imfdm-fpp-ie",
    label_es: "Intereses pagados por la deuda pública (% del PIB)",
    label_en: "Interest paid on public debt, percent of GDP",
    unit: "% del PIB", good_direction: "down",
    pillars: ["trabajo-economia"],
    source_key: "IMF_FPP", source_name: "FMI · Public Finances in Modern History",
  },
  {
    code: "GGXWDN_G01_GDP_PT", dataset: "FM", id: "imf_fm_net_debt",
    citation_prefix: "imfdm-fm-netdebt",
    label_es: "Deuda pública neta (% del PIB)",
    label_en: "Net debt",
    unit: "% del PIB", good_direction: "down",
    pillars: ["trabajo-economia"],
    source_key: "IMF_FM", source_name: "FMI · Fiscal Monitor",
  },
  {
    code: "GGCB_G01_PGDP_PT", dataset: "FM", id: "imf_fm_cyclically_adjusted_balance",
    citation_prefix: "imfdm-fm-cab",
    label_es: "Resultado fiscal ajustado por el ciclo (% del PIB potencial)",
    label_en: "Cyclically adjusted balance",
    unit: "% del PIB potencial", good_direction: "up",
    pillars: ["trabajo-economia"],
    source_key: "IMF_FM", source_name: "FMI · Fiscal Monitor",
  },
  {
    code: "GGCBP_G01_PGDP_PT", dataset: "FM", id: "imf_fm_cyclically_adjusted_primary_balance",
    citation_prefix: "imfdm-fm-capb",
    label_es: "Resultado primario ajustado por el ciclo (% del PIB potencial)",
    label_en: "Cyclically adjusted primary balance",
    unit: "% del PIB potencial", good_direction: "up",
    pillars: ["trabajo-economia"],
    source_key: "IMF_FM", source_name: "FMI · Fiscal Monitor",
  },
];

type DmPayload = { values?: Record<string, Record<string, Record<string, unknown>>> };

/** The IMF's own per-country view of one indicator (client-rendered SPA route). */
function deepLink(code: string, dataset: string, iso3: string): string {
  return `https://www.imf.org/external/datamapper/${code}@${dataset}/${iso3}`;
}

function specFor(p: Pick): IndicatorSpec {
  return {
    id: p.id,
    label_es: p.label_es,
    label_en: p.label_en,
    unit: p.unit,
    good_direction: p.good_direction,
    pillars: p.pillars,
    source_key: p.source_key,
    source_name: p.source_name,
    citation_prefix: p.citation_prefix,
    source_url: (iso3: string) => deepLink(p.code, p.dataset, iso3),
  };
}

async function runOne(p: Pick): Promise<IndicatorData | null> {
  // No filter in the URL: the path form is inert and query params are WAF-blocked.
  // And no `fetchJson`: its shared UA claims to be Chrome, which imf.org's WAF
  // rejects (see the header note in the module comment). `fetchText` lets us
  // send a plain, honest agent string and parse the body ourselves.
  const body = await fetchText(`${API}/${p.code}`, { timeoutMs: 60_000, ua: INGEST_UA });
  let json: DmPayload | null = null;
  if (body) {
    try {
      json = JSON.parse(body) as DmPayload;
    } catch {
      console.warn(`  [imf-datamapper] ${p.code}: body is not JSON (${body.slice(0, 60)})`);
    }
  }
  const table = json?.values?.[p.code];
  if (!table) {
    console.warn(`  [imf-datamapper] ${p.code}: no payload — skipped`);
    return null;
  }

  const byCountry = new Map<string, SeriesPoint[]>();
  for (const iso3 of ISO3_COUNTRIES) {
    const row = table[iso3];
    if (!row) continue;
    const series: SeriesPoint[] = [];
    for (const [yearKey, raw] of Object.entries(row)) {
      const year = Number(yearKey);
      // Projections live past MAX_YEAR; they are forecasts, not observations.
      if (!Number.isFinite(year) || year > MAX_YEAR) continue;
      if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
      series.push({ year, value: raw });
    }
    series.sort((a, b) => a.year - b.year);
    if (series.length >= 2) byCountry.set(iso3, series);
  }

  if (byCountry.size < 8) {
    console.warn(
      `  [imf-datamapper] ${p.id}: only ${byCountry.size} countries — below the ingest floor, dropped`,
    );
    return null;
  }
  return { spec: specFor(p), byCountry };
}

export const adapterIMFDataMapper: Adapter = {
  name: "imf-datamapper",
  async run(): Promise<IndicatorData[]> {
    const out: IndicatorData[] = [];
    for (const p of PICKS) {
      try {
        const d = await runOne(p);
        if (d) out.push(d);
      } catch (e) {
        console.warn(`  [imf-datamapper] ${p.id} failed: ${(e as Error).message}`);
      }
    }
    return out;
  },
};
