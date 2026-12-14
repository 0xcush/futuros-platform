/**
 * Electoral participation — International IDEA Voter Turnout Database.
 *
 * Futuros could describe how democratic a country's institutions are (V-Dem,
 * GSoD, Freedom House) but not whether its citizens actually vote. This is the
 * canonical comparative turnout series: every national election since 1945,
 * 25/25 of our geos, with both denominators — registered voters and the
 * voting-age population — plus invalid-vote shares and the compulsory-voting flag.
 *
 * Access (keyless, verified live 2026-08-17):
 *   https://www.idea.int/data-tools/export?type=region_only&themeId=293&world=all&loc=home
 *   → 502 KB .xlsx, sheets All | Parliamentary | Presidential | EU Parliament.
 *   Read "All"; the per-type sheets are subsets of it.
 *
 * Shape gotchas, all observed in the file:
 *   - `Year` is an ISO DATE string ("2022-10-02"), not an integer.
 *   - Percentages are strings with a "%" suffix; counts are strings with
 *     thousands separators. Both must be stripped before casting.
 *   - Two-round elections appear as TWO rows in the same year. We keep the
 *     EARLIEST date in a country-year — the first round is the figure the
 *     comparative literature cites — rather than silently letting row order pick.
 *
 * Licence: International IDEA site terms — free use with attribution; treated as
 * non-commercial here, the same posture as the already-wired IDEA GSoD adapter.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, toSeries,
} from "../lib";
import * as XLSX from "xlsx";

const EXPORT_URL =
  "https://www.idea.int/data-tools/export?type=region_only&themeId=293&world=all&loc=home";

/** "45.23%" → 45.23 · "4,000,000" → 4000000 · "" / null → null. */
function num(raw: unknown): number | null {
  if (raw == null) return null;
  const s = String(raw).trim().replace(/%$/, "").replace(/,/g, "");
  if (!s || s === "-") return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

interface TurnoutPick {
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  /** Which `Election Type` rows feed this series. */
  electionType: "Presidential" | "Parliamentary";
  /** Column in the sheet. */
  column: "Voter Turnout" | "VAP Turnout" | "Invalid votes";
  citation_prefix: string;
  pillars: string[];
}

const PICKS: TurnoutPick[] = [
  {
    id: "idea_turnout_presidential", electionType: "Presidential", column: "Voter Turnout",
    label_es: "Participación electoral en elecciones presidenciales (sobre padrón)",
    label_en: "Voter turnout in presidential elections (share of registered voters)",
    unit: "% del padrón", good_direction: "up", pillars: ["gobernanza-democratica"],
    citation_prefix: "ideavt-pres",
  },
  {
    id: "idea_turnout_parliamentary", electionType: "Parliamentary", column: "Voter Turnout",
    label_es: "Participación electoral en elecciones legislativas (sobre padrón)",
    label_en: "Voter turnout in parliamentary elections (share of registered voters)",
    unit: "% del padrón", good_direction: "up", pillars: ["gobernanza-democratica"],
    citation_prefix: "ideavt-parl",
  },
  {
    id: "idea_vap_turnout_presidential", electionType: "Presidential", column: "VAP Turnout",
    label_es: "Participación presidencial sobre la población en edad de votar",
    label_en: "Presidential turnout as a share of the voting-age population",
    unit: "% de la población en edad de votar", good_direction: "up",
    pillars: ["gobernanza-democratica", "cohesion-social-inclusion"],
    citation_prefix: "ideavt-vappres",
  },
  {
    id: "idea_invalid_votes_presidential", electionType: "Presidential", column: "Invalid votes",
    label_es: "Votos inválidos en elecciones presidenciales",
    label_en: "Invalid votes in presidential elections", unit: "% de votos emitidos",
    good_direction: "down", pillars: ["gobernanza-democratica"],
    citation_prefix: "ideavt-invalidpres",
  },
];

/** The database view filtered to one country — the tightest citable IDEA URL. */
function turnoutUrl(countryName: string): string {
  return (
    "https://www.idea.int/data-tools/data/voter-turnout-database?country=" +
    encodeURIComponent(countryName)
  );
}

export const adapterIDEAVoterTurnout: Adapter = {
  name: "International IDEA Voter Turnout",
  run: async () => {
    const buf = await fetchBuffer(EXPORT_URL, { timeoutMs: 120_000 });
    if (!buf) {
      console.warn("  [idea-turnout] export download failed");
      return [];
    }
    let rows: Record<string, unknown>[];
    try {
      const wb = XLSX.read(Buffer.from(buf), { type: "buffer" });
      const sheet = wb.Sheets.All ?? wb.Sheets[wb.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
    } catch (e) {
      console.warn(`  [idea-turnout] workbook unreadable: ${(e as Error).message}`);
      return [];
    }

    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const countryName = new Map<string, string>();
    // pickId → iso3 → year → { date, value } (earliest date in the year wins).
    const store = new Map<string, Map<string, Map<number, { date: string; value: number }>>>();
    for (const p of PICKS) store.set(p.id, new Map());

    for (const r of rows) {
      const iso3 = String(r.ISO3 ?? "").trim();
      if (!ours.has(iso3)) continue;
      const date = String(r.Year ?? "").trim();
      const year = Number(date.slice(0, 4));
      if (!Number.isFinite(year)) continue;
      const type = String(r["Election Type"] ?? "").trim();
      const name = String(r.Country ?? "").trim();
      if (name) countryName.set(iso3, name);
      for (const p of PICKS) {
        if (p.electionType !== type) continue;
        const value = num(r[p.column]);
        if (value == null) continue;
        const byIso = store.get(p.id)!;
        let byYear = byIso.get(iso3);
        if (!byYear) { byYear = new Map(); byIso.set(iso3, byYear); }
        const prev = byYear.get(year);
        if (!prev || date < prev.date) byYear.set(year, { date, value });
      }
    }

    const out: IndicatorData[] = [];
    for (const p of PICKS) {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, byYear] of store.get(p.id)!) {
        const series = toSeries([...byYear].map(([year, v]) => ({ year, value: v.value })));
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      if (byCountry.size < 8) {
        console.warn(`  [idea-turnout] ${p.id}: only ${byCountry.size} countries — skipped`);
        continue;
      }
      const spec: IndicatorSpec = {
        id: p.id, label_es: p.label_es, label_en: p.label_en, unit: p.unit,
        good_direction: p.good_direction, pillars: p.pillars,
        source_key: "IDEA_TURNOUT",
        source_name: "International IDEA · Base de datos de participación electoral",
        citation_prefix: p.citation_prefix,
        source_url: (iso3: string) => turnoutUrl(countryName.get(iso3) ?? iso3),
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
