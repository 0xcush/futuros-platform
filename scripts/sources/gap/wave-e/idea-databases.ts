/**
 * Electoral architecture — International IDEA Electoral System Design Database.
 *
 * Futuros already carries how many people vote (IDEA Voter Turnout, themeId=293)
 * and how democratic the institutions score (V-Dem, GSoD). What was missing is
 * the *structural* description of the legislature people are voting for: how
 * many seats it has, and how that has changed with constitutional reform. This
 * is the canonical comparative record — one row per lower-house election since
 * 1991, published by the same body, with a real `Year` column.
 *
 * Access (keyless, verified live 2026-08-18 — same export mechanism as turnout):
 *   https://www.idea.int/data-tools/export?type=region_only&themeId=307&world=all&loc=home
 *   → 68 KB .xlsx, ONE sheet whose name is truncated ("Electoral System Des..."),
 *   so it is read by index, never by name. 1,592 rows × 10 columns; 214 of those
 *   rows are our 25 geos, 213 with a numeric legislature size (HTI 2021 is blank).
 *
 * Shape gotchas, all observed in the file:
 *   - `Year` is an INTEGER here (1991…2026), not the ISO date string the turnout
 *     workbook uses. The defensive `String(v).slice(0,4)` parse handles both,
 *     and matters because globally the column carries one string year and one null.
 *   - No duplicate country-year rows in any of our 25 geos (measured: 0), so the
 *     first/second-round de-duplication the turnout adapter needs is not needed here.
 *   - `Number of tiers` is NOT reliably numeric — 1/2/3, floats 1.0/2.0/3.0, and
 *     the literal "H" (hybrid) for all seven Panama rows. It is deliberately not
 *     shipped as a series.
 *   - The remaining columns (`Electoral system family`, `…for national legislature`,
 *     `…for the president`) are categorical, sometimes multi-valued
 *     ("#FPTP\n#List PR\n") — also not series.
 *   - The series is election-cycle sparse: irregular 4–5 year gaps, the same
 *     profile as the shipped turnout series.
 *
 * NOT shipped, deliberately: the IDEA **Political Finance Database** (themeId=302).
 * It downloads fine (130 KB xlsx, 25/25 geos) but its 61-column `All` sheet has NO
 * year/date/as-of column anywhere — exactly one undated row per country, and the
 * publisher states the snapshot's vintage differs country to country (2021 vs 2022
 * updates). Turning it into a number would mean counting "Yes" answers across the
 * ban questions: an index IDEA does not publish, over cells that do not binarise
 * ("Yes, above certain threshold", "Sometimes", "Not applicable", "No data",
 * multi-value cells), producing zeros for BLZ/CUB/GUY/SUR that conflate "no
 * regulation" with "no data". One undated point is not a series, and the score
 * would be a Futuros construct, not an IDEA figure. See the probe note in the
 * wave-E report; if it is ever wanted it belongs as qualitative context, not a series.
 *
 * Licence: International IDEA site terms (https://www.idea.int/terms-and-conditions):
 * non-commercial use with attribution and copyright notices kept intact. Same
 * posture as the already-wired IDEA GSoD and Voter Turnout adapters.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, toSeries,
} from "../../lib";
import * as XLSX from "xlsx";

const EXPORT_URL =
  "https://www.idea.int/data-tools/export?type=region_only&themeId=307&world=all&loc=home";

/** "155" → 155 · "1,592" → 1592 · "" / "-" / null → null. */
function num(raw: unknown): number | null {
  if (raw == null) return null;
  const s = String(raw).trim().replace(/,/g, "");
  if (!s || s === "-") return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

interface Pick {
  id: string;
  /** Exact column header in the sheet — the publisher's own wording. */
  column: string;
  label_es: string;
  label_en: string;
  unit: string;
  citation_prefix: string;
}

/**
 * Two columns, both printed by IDEA, both genuine counts of seats — nothing
 * derived. They differ in only 10 of 213 rows (GUY 2006/2011/2015, HTI 2011,
 * NIC 1996–2016, VEN 2020), where appointed or reserved seats open a gap
 * between the chamber that votes and the part of it citizens elect directly;
 * that gap is the reason both are worth carrying.
 *
 * `good_direction` is "neutral" for both: a bigger legislature is neither good
 * nor bad, it is a structural descriptor. Seats per capita is NOT derived — that
 * would need an external population denominator and would be a Futuros composite,
 * not an IDEA figure.
 */
const PICKS: Pick[] = [
  {
    id: "idea_legislature_size_voting",
    column: "Legislative size (voting members)",
    label_es: "Tamaño de la legislatura nacional (miembros con voto)",
    label_en: "Size of the national legislature (voting members)",
    unit: "escaños",
    citation_prefix: "ideaesd-legsize",
  },
  {
    id: "idea_legislature_size_elected",
    column: "Legislative size (directly elected)",
    label_es: "Tamaño de la legislatura nacional (escaños de elección directa)",
    label_en: "Size of the national legislature (directly elected seats)",
    unit: "escaños",
    citation_prefix: "ideaesd-elected",
  },
];

/**
 * The database view filtered to one country — the tightest citable IDEA URL,
 * mirroring `turnoutUrl()` in gap/civic-participation.ts. `/data-tools/country-view/<a>/<b>`
 * returns 500 and `/data-tools/question-view/<id>` returns 404 (both verified),
 * so the query-filtered database page is the deepest link that actually resolves.
 * The filter is applied client-side, so the query string is cosmetic-but-stable —
 * the same trade-off already accepted for turnout.
 */
function esdUrl(countryName: string): string {
  return (
    "https://www.idea.int/data-tools/data/electoral-system-design-database?country=" +
    encodeURIComponent(countryName)
  );
}

export const adapterIDEAElectoralSystemDesign: Adapter = {
  name: "International IDEA Electoral System Design",
  run: async () => {
    const buf = await fetchBuffer(EXPORT_URL, { timeoutMs: 120_000 });
    if (!buf) {
      console.warn("  [idea-esd] export download failed");
      return [];
    }
    let rows: Record<string, unknown>[];
    try {
      const wb = XLSX.read(Buffer.from(buf), { type: "buffer" });
      // The single sheet's name is truncated by the exporter — index it.
      const sheet = wb.Sheets[wb.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
    } catch (e) {
      console.warn(`  [idea-esd] workbook unreadable: ${(e as Error).message}`);
      return [];
    }

    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const countryName = new Map<string, string>();
    // pickId → iso3 → year → seats.
    const store = new Map<string, Map<string, Map<number, number>>>();
    for (const p of PICKS) store.set(p.id, new Map());

    for (const r of rows) {
      const iso3 = String(r.ISO3 ?? "").trim();
      if (!ours.has(iso3)) continue;
      // Integer here, ISO date in the sibling turnout workbook — parse both.
      const year = Number(String(r.Year ?? "").trim().slice(0, 4));
      if (!Number.isFinite(year)) continue;
      const name = String(r.Country ?? "").trim();
      if (name) countryName.set(iso3, name);
      for (const p of PICKS) {
        const value = num(r[p.column]);
        if (value == null) continue;
        const byIso = store.get(p.id)!;
        let byYear = byIso.get(iso3);
        if (!byYear) { byYear = new Map(); byIso.set(iso3, byYear); }
        byYear.set(year, value);
      }
    }

    const out: IndicatorData[] = [];
    for (const p of PICKS) {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, byYear] of store.get(p.id)!) {
        const series = toSeries([...byYear].map(([year, value]) => ({ year, value })));
        // One election is not a series.
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      if (byCountry.size < 8) {
        console.warn(`  [idea-esd] ${p.id}: only ${byCountry.size} countries — skipped`);
        continue;
      }
      const spec: IndicatorSpec = {
        id: p.id,
        label_es: p.label_es,
        label_en: p.label_en,
        unit: p.unit,
        good_direction: "neutral",
        pillars: ["gobernanza-democratica"],
        source_key: "IDEA_ESD",
        source_name: "International IDEA · Base de datos de diseño de sistemas electorales",
        citation_prefix: p.citation_prefix,
        source_url: (iso3: string) => esdUrl(countryName.get(iso3) ?? iso3),
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
