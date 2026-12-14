/**
 * Organized crime — GI-TOC Global Organized Crime Index (ocindex.net).
 *
 * The corpus measures crime almost entirely through *counts of outcomes*:
 * homicides (UNODC, CEPAL, PAHO, IPEA, FBSP), conflict deaths (UCDP), prison
 * population (UNODC), trafficking victims (UN SDG). What it has nowhere is a
 * comparable, expert-assessed reading of the criminal *economy* and of the
 * state's capacity to resist it: how pervasive the cocaine trade, arms
 * trafficking or state-embedded criminal actors are, and how strong the
 * anti-money-laundering, judicial and law-enforcement responses are. That is
 * exactly what the GI-TOC index scores, on a 1-10 scale, for 193 countries.
 *
 * Access (keyless, verified live 2026-08-18):
 *   https://ocindex.net/assets/downloads/global_oc_index.xlsx  → 200, 298,951 B
 *   (the single .xlsx href on https://ocindex.net/downloads). One small
 *   workbook, four sheets: a cover sheet plus `2025_dataset`, `2023_dataset`,
 *   `2021_dataset`, 193 rows each. At 300 KB the whole file goes through
 *   `XLSX.read` — no streaming needed, unlike the 39 MB GHED workbook.
 *
 * Shape gotchas, all measured on the real file:
 *   - The sheets carry COUNTRY NAMES, no ISO codes. The name→ISO3 map below is
 *     the publisher's own (ocindex.net ships a `{"name","slug","iso3"}` table
 *     inline in its pages); all 25 Futuros geos matched exactly in all three
 *     editions.
 *   - Header text drifts between editions in ways that break naive lookups:
 *     2025 writes `Criminality avg.` while 2021/2023 write `Criminality avg,`
 *     (comma, not period) for some headers — `Criminal actors avg,` and
 *     `Resilience avg,` in 2023 — and 2021 drops the suffix entirely
 *     (`Criminal actors`, `Resilience`). Every column is therefore resolved
 *     through a normalizer that strips trailing `avg` punctuation.
 *   - The 2021 edition has 33 columns vs 39 in 2023/2025: extortion and
 *     protection racketeering, trade in counterfeit goods, illicit trade in
 *     excisable goods, cyber-dependent crimes, financial crimes and private
 *     sector actors were only introduced in 2023. Those six series therefore
 *     carry TWO observations (2023, 2025), the rest carry three.
 *   - The index is biennial and the workbook holds three editions only; the
 *     2019 first edition is referenced on the site but is NOT in this file, so
 *     the series starts at 2021. Edition year == observation year; there are no
 *     projections in this source, so nothing had to be cut.
 *   - Three points per country is thin, but every point is a full expert
 *     assessment and it clears the two-observation minimum.
 *
 * Citations: the per-country profile `https://ocindex.net/country/<slug>` (slug
 * from the publisher's own table) returns 200 with country-specific bytes for
 * all 25 — verified by size (e.g. brazil 200,885 B, haiti 195,279 B, guyana
 * 198,010 B), all distinct from the 107,843-byte "not found" shell that any
 * invalid slug (`/country/zzzfake`) renders. That shell check matters: the SPA
 * answers 200 to everything.
 *
 * Deliberate omissions (duplicates or thin value):
 *   - Heroin / cannabis / synthetic drug trade, human smuggling, mafia-style
 *     groups, criminal networks, foreign actors, and most resilience
 *     sub-pillars (political leadership, transparency, international
 *     cooperation, national policies, territorial integrity, economic
 *     regulatory capacity, victim support, prevention, non-state actors) — the
 *     index would otherwise flood a pillar with 39 near-collinear expert scores
 *     and several restate governance facts the corpus already carries from
 *     V-Dem, WJP, BTI, CPI and the Fragile States Index. The seventeen shipped
 *     below are the ones with no equivalent anywhere in the corpus.
 *
 * Licence: GI-TOC publishes the index openly and asks for attribution, but
 * neither ocindex.net/downloads, /about, /privacy nor the home page carries an
 * explicit or machine-readable licence (grepped live, 2026-08-18). Recorded
 * honestly as `cite-only` rather than claiming a CC grant the publisher never
 * made.
 */
import * as XLSX from "xlsx";
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer,
} from "../../lib";

const XLSX_URL = "https://ocindex.net/assets/downloads/global_oc_index.xlsx";

/** Sheet name → observation year. Edition year is the observation year. */
const SHEETS: Array<[string, number]> = [
  ["2021_dataset", 2021],
  ["2023_dataset", 2023],
  ["2025_dataset", 2025],
];

/** Publisher's own country table (name → ISO3), restricted to the Futuros 25. */
const NAME_TO_ISO3: Record<string, string> = {
  "Argentina": "ARG", "Belize": "BLZ", "Bolivia": "BOL", "Brazil": "BRA",
  "Chile": "CHL", "Colombia": "COL", "Costa Rica": "CRI", "Cuba": "CUB",
  "Dominican Republic": "DOM", "Ecuador": "ECU", "El Salvador": "SLV",
  "Guatemala": "GTM", "Guyana": "GUY", "Haiti": "HTI", "Honduras": "HND",
  "Jamaica": "JAM", "Mexico": "MEX", "Nicaragua": "NIC", "Panama": "PAN",
  "Paraguay": "PRY", "Peru": "PER", "Suriname": "SUR",
  "Trinidad and Tobago": "TTO", "Uruguay": "URY", "Venezuela": "VEN",
};

/** ISO3 → the publisher's profile slug (same table). */
const ISO3_TO_SLUG: Record<string, string> = {
  ARG: "argentina", BLZ: "belize", BOL: "bolivia", BRA: "brazil", CHL: "chile",
  COL: "colombia", CRI: "costa-rica", CUB: "cuba", DOM: "dominican-republic",
  ECU: "ecuador", GTM: "guatemala", GUY: "guyana", HND: "honduras",
  HTI: "haiti", JAM: "jamaica", MEX: "mexico", NIC: "nicaragua", PAN: "panama",
  PER: "peru", PRY: "paraguay", SLV: "el-salvador", SUR: "suriname",
  TTO: "trinidad-and-tobago", URY: "uruguay", VEN: "venezuela",
};

/**
 * Header normalizer. Absorbs the edition-to-edition drift documented above:
 * `Criminality avg.` / `Criminality avg,` / `Criminality` all collapse to
 * `criminality`.
 */
function normHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/\s+avg[.,]?\s*$/, "")
    .replace(/[.,]+\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

interface Pick {
  /** Normalized header the column is matched by. */
  key: string;
  id: string;
  label_es: string;
  /** Verbatim indicator name from the publisher's own indicator index. */
  label_en: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
}

/**
 * Seventeen picks. `label_en` is the publisher's own indicator name (from the
 * `$indicatorsindex` definition table ocindex.net ships with its downloads
 * page); the scale is the index's own 1-10, where 10 is the WORST for
 * criminality-side scores and the BEST for resilience-side scores — hence the
 * split `good_direction`.
 */
const PICKS: Pick[] = [
  {
    key: "criminality", id: "gitoc_criminality",
    label_es: "Criminalidad: puntaje global del Índice de Crimen Organizado",
    label_en: "Criminality",
    good_direction: "down", pillars: ["seguridad", "justicia-estado-derecho"],
  },
  {
    key: "criminal markets", id: "gitoc_criminal_markets",
    label_es: "Mercados criminales: puntaje agregado",
    label_en: "Criminal markets",
    good_direction: "down", pillars: ["seguridad"],
  },
  {
    key: "criminal actors", id: "gitoc_criminal_actors",
    label_es: "Actores criminales: puntaje agregado",
    label_en: "Criminal actors",
    good_direction: "down", pillars: ["seguridad"],
  },
  {
    key: "resilience", id: "gitoc_resilience",
    label_es: "Resiliencia frente al crimen organizado: puntaje global",
    label_en: "Resilience",
    good_direction: "up", pillars: ["seguridad", "gobernanza-democratica"],
  },
  {
    key: "state-embedded actors", id: "gitoc_state_embedded_actors",
    label_es: "Actores criminales incrustados en el Estado",
    label_en: "State-embedded actors",
    good_direction: "down", pillars: ["gobernanza-democratica", "justicia-estado-derecho"],
  },
  {
    key: "cocaine trade", id: "gitoc_cocaine_trade",
    label_es: "Comercio de cocaína: magnitud del mercado ilícito",
    label_en: "Cocaine trade",
    good_direction: "down", pillars: ["seguridad"],
  },
  {
    key: "arms trafficking", id: "gitoc_arms_trafficking",
    label_es: "Tráfico de armas",
    label_en: "Arms trafficking",
    good_direction: "down", pillars: ["seguridad"],
  },
  {
    key: "human trafficking", id: "gitoc_human_trafficking",
    label_es: "Trata de personas",
    label_en: "Human trafficking",
    good_direction: "down", pillars: ["seguridad", "cohesion-social-inclusion"],
  },
  {
    key: "extortion and protection racketeering", id: "gitoc_extortion",
    label_es: "Extorsión y cobro de protección",
    label_en: "Extortion and protection racketeering",
    good_direction: "down", pillars: ["seguridad", "trabajo-economia"],
  },
  {
    key: "financial crimes", id: "gitoc_financial_crimes",
    label_es: "Delitos financieros",
    label_en: "Financial crimes",
    good_direction: "down", pillars: ["trabajo-economia", "justicia-estado-derecho"],
  },
  {
    key: "cyber-dependent crimes", id: "gitoc_cyber_dependent_crimes",
    label_es: "Delitos cibernéticos (cyber-dependientes)",
    label_en: "Cyber-dependent crimes",
    good_direction: "down", pillars: ["seguridad", "innovacion-soberania-tecnologica"],
  },
  {
    key: "flora crimes", id: "gitoc_flora_crimes",
    label_es: "Delitos contra la flora",
    label_en: "Flora crimes",
    good_direction: "down", pillars: ["medio-ambiente-clima"],
  },
  {
    key: "fauna crimes", id: "gitoc_fauna_crimes",
    label_es: "Delitos contra la fauna",
    label_en: "Fauna crimes",
    good_direction: "down", pillars: ["medio-ambiente-clima"],
  },
  {
    key: "non-renewable resource crimes", id: "gitoc_non_renewable_resource_crimes",
    label_es: "Delitos vinculados a recursos no renovables (minería e hidrocarburos ilícitos)",
    label_en: "Non-renewable resource crimes",
    good_direction: "down", pillars: ["medio-ambiente-clima", "trabajo-economia"],
  },
  {
    key: "anti-money laundering", id: "gitoc_anti_money_laundering",
    label_es: "Capacidad antilavado de dinero",
    label_en: "Anti-money laundering",
    good_direction: "up", pillars: ["justicia-estado-derecho", "trabajo-economia"],
  },
  {
    key: "law enforcement", id: "gitoc_law_enforcement",
    label_es: "Capacidad de las fuerzas del orden",
    label_en: "Law enforcement",
    good_direction: "up", pillars: ["seguridad", "justicia-estado-derecho"],
  },
  {
    key: "judicial system and detention", id: "gitoc_judicial_system",
    label_es: "Sistema judicial y régimen de detención",
    label_en: "Judicial system and detention",
    good_direction: "up", pillars: ["justicia-estado-derecho"],
  },
];

function makeSpec(p: Pick): IndicatorSpec {
  return {
    id: p.id,
    label_es: p.label_es,
    label_en: p.label_en,
    unit: "puntaje 1-10",
    good_direction: p.good_direction,
    pillars: p.pillars,
    source_key: "GITOC_OCINDEX",
    source_name: "GI-TOC · Índice Global de Crimen Organizado",
    citation_prefix: "gitoc-oc",
    source_url: (iso3: string) =>
      `https://ocindex.net/country/${ISO3_TO_SLUG[iso3] ?? ""}`,
  };
}

export const adapterGITOCOCIndex: Adapter = {
  name: "GI-TOC Global Organized Crime Index",
  run: async (): Promise<IndicatorData[]> => {
    const raw = await fetchBuffer(XLSX_URL, { timeoutMs: 120_000, retries: 2 });
    if (!raw) {
      console.warn("  [gitoc-ocindex] global_oc_index.xlsx download failed");
      return [];
    }

    let wb: XLSX.WorkBook;
    try {
      wb = XLSX.read(Buffer.from(raw), { type: "buffer" });
    } catch (e) {
      console.warn(`  [gitoc-ocindex] workbook unreadable: ${(e as Error).message}`);
      return [];
    }

    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    /** pick id → iso3 → year → value. */
    const store = new Map<string, Map<string, Map<number, number>>>();
    for (const p of PICKS) store.set(p.id, new Map());

    for (const [sheetName, year] of SHEETS) {
      const sheet = wb.Sheets[sheetName];
      if (!sheet) {
        console.warn(`  [gitoc-ocindex] sheet ${sheetName} missing: layout changed`);
        continue;
      }
      let rows: Record<string, unknown>[];
      try {
        rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
      } catch (e) {
        console.warn(`  [gitoc-ocindex] ${sheetName} unreadable: ${(e as Error).message}`);
        continue;
      }
      if (!rows.length) continue;

      // Normalized header → the raw key `sheet_to_json` produced for it.
      const headerOf = new Map<string, string>();
      for (const key of Object.keys(rows[0])) headerOf.set(normHeader(key), key);
      // Country column: "Country" in every edition, but resolve defensively.
      const countryKey = headerOf.get("country");
      if (!countryKey) {
        console.warn(`  [gitoc-ocindex] ${sheetName} has no Country column`);
        continue;
      }

      for (const row of rows) {
        const name = String(row[countryKey] ?? "").trim();
        const iso3 = NAME_TO_ISO3[name];
        if (!iso3 || !ours.has(iso3)) continue;
        for (const p of PICKS) {
          const key = headerOf.get(p.key);
          if (!key) continue;          // 2021: the six later indicators are absent
          const v = Number(row[key]);
          if (!Number.isFinite(v)) continue;
          const byIso = store.get(p.id)!;
          if (!byIso.has(iso3)) byIso.set(iso3, new Map());
          byIso.get(iso3)!.set(year, v);
        }
      }
    }

    const out: IndicatorData[] = [];
    for (const p of PICKS) {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, years] of store.get(p.id)!) {
        const series: SeriesPoint[] = [...years.entries()]
          .map(([year, value]) => ({ year, value }))
          .sort((a, b) => a.year - b.year);
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      if (byCountry.size < 8) {
        console.warn(
          `  [gitoc-ocindex] ${p.id}: only ${byCountry.size} countries: dropped (floor is 8)`,
        );
        continue;
      }
      out.push({ spec: makeSpec(p), byCountry });
    }
    return out;
  },
};
