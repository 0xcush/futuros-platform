/**
 * OpenAlex facets · open-access share + SDG-tagged output per country.
 *
 * Extends the two OpenAlex series already wired (`openalex_ai_works` in
 * adapters.ts, `openalex_total_works` in wave-f) with facets neither covers:
 *   openalex_oa_share                  % of works that are open access (is_oa)
 *   openalex_sdg{3,4,7,10,13,16}_*     works tagged with a UN SDG, per year
 *
 * Every value is a `group_by=publication_year` count from the keyless REST
 * API, filtered by `authorships.institutions.country_code:<iso2>`. Live
 * 2026-09-30: all 25 geos return series; BRA 2024 OA 84.7%; CRI 2024 SDG3 305.
 *
 * Honesty rules applied here:
 *   - The current calendar year (year-to-date) and stray future-dated rows are
 *     dropped (`year < THIS_YEAR`).
 *   - A year absent from the group_by response is a gap, never a zero.
 *   - OA share is only computed where BOTH the OA count and the total count
 *     exist for that year and the total is >= OA_MIN_TOTAL works, so a
 *     4-of-5 year in a tiny economy is not published as "80%".
 *   - Trailing years whose pooled SDG tag rate collapses vs the prior year
 *     (classifier lag upstream) are dropped for all countries, see
 *     `laggingTailYears`.
 *   - SDG tags come from OpenAlex's own ML classifier (not author-declared);
 *     the registry methodology says so.
 *
 * Source key is OPENALEX_FACETS (not OPENALEX): the built-in OPENALEX
 * `url_template` always rebuilds the AI-concept link, and `bakedUrl()` prefers
 * the registry template over the adapter URL, so reusing that key would cite
 * an AI filter for a health/climate count. source_name stays identical to the
 * wired OpenAlex series so the "fuentes primarias" count does not inflate.
 *
 * Call budget: 25 geos x (2 OA + 6 SDG) = 200 calls per run, mapLimit 3.
 * Anonymous OpenAlex budget is 1000 calls/day (x-ratelimit-limit, 2026-09-30).
 */
import {
  ISO3_COUNTRIES,
  ISO3_TO_ISO2,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
  fetchJson,
  mapLimit,
  toSeries,
} from "../../lib";

export const OPENALEX_API = "https://api.openalex.org/works";
export const OPENALEX_UI = "https://openalex.org/works";
const MAILTO = "hola@futuros.xyz";
const THIS_YEAR = new Date().getFullYear();
export const OA_FIRST_YEAR = 2000;
/** Minimum total works in a year before an OA percentage is published. */
export const OA_MIN_TOTAL = 30;
const SOURCE_KEY = "OPENALEX_FACETS";
const SOURCE_NAME = "OpenAlex · índice de investigación abierta";

export interface GroupRow { key?: string | number; count?: number | null }

interface SdgPick {
  sdg: number;
  spec: Omit<IndicatorSpec, "source_url">;
}

export const SDG_PICKS: SdgPick[] = [
  {
    sdg: 3,
    spec: {
      id: "openalex_sdg3_health_works",
      label_es: "Publicaciones científicas sobre salud (ODS 3)",
      label_en: "Scholarly works on health (SDG 3)",
      unit: "art./año", good_direction: "up", pillars: ["salud"],
      source_key: SOURCE_KEY, source_name: SOURCE_NAME, citation_prefix: "openalex-sdg3",
    },
  },
  {
    sdg: 4,
    spec: {
      id: "openalex_sdg4_education_works",
      label_es: "Publicaciones científicas sobre educación (ODS 4)",
      label_en: "Scholarly works on education (SDG 4)",
      unit: "art./año", good_direction: "up", pillars: ["educacion"],
      source_key: SOURCE_KEY, source_name: SOURCE_NAME, citation_prefix: "openalex-sdg4",
    },
  },
  {
    sdg: 7,
    spec: {
      id: "openalex_sdg7_energy_works",
      label_es: "Publicaciones científicas sobre energía limpia (ODS 7)",
      label_en: "Scholarly works on clean energy (SDG 7)",
      unit: "art./año", good_direction: "up", pillars: ["infraestructura"],
      source_key: SOURCE_KEY, source_name: SOURCE_NAME, citation_prefix: "openalex-sdg7",
    },
  },
  {
    sdg: 10,
    spec: {
      id: "openalex_sdg10_inequality_works",
      label_es: "Publicaciones científicas sobre reducción de desigualdades (ODS 10)",
      label_en: "Scholarly works on reduced inequalities (SDG 10)",
      unit: "art./año", good_direction: "up", pillars: ["cohesion-social-inclusion"],
      source_key: SOURCE_KEY, source_name: SOURCE_NAME, citation_prefix: "openalex-sdg10",
    },
  },
  {
    sdg: 13,
    spec: {
      id: "openalex_sdg13_climate_works",
      label_es: "Publicaciones científicas sobre acción climática (ODS 13)",
      label_en: "Scholarly works on climate action (SDG 13)",
      unit: "art./año", good_direction: "up", pillars: ["medio-ambiente-clima"],
      source_key: SOURCE_KEY, source_name: SOURCE_NAME, citation_prefix: "openalex-sdg13",
    },
  },
  {
    sdg: 16,
    spec: {
      id: "openalex_sdg16_institutions_works",
      label_es: "Publicaciones científicas sobre paz, justicia e instituciones (ODS 16)",
      label_en: "Scholarly works on peace, justice and strong institutions (SDG 16)",
      unit: "art./año", good_direction: "up", pillars: ["justicia-estado-derecho"],
      source_key: SOURCE_KEY, source_name: SOURCE_NAME, citation_prefix: "openalex-sdg16",
    },
  },
];

export const OA_SPEC: Omit<IndicatorSpec, "source_url"> = {
  id: "openalex_oa_share",
  label_es: "Proporción de producción científica en acceso abierto",
  label_en: "Share of scholarly output that is open access",
  unit: "%",
  // Neutral: a higher OA share is partly a publishing-market artefact (diamond
  // OA journals, APC exposure), not an unambiguous welfare gain. Excluded from
  // the composite; displayed with its citation.
  good_direction: "neutral",
  pillars: ["innovacion-soberania-tecnologica"],
  source_key: SOURCE_KEY,
  source_name: SOURCE_NAME,
  citation_prefix: "openalex-oa-share",
};

function iso2Of(iso3: string): string {
  return ISO3_TO_ISO2[iso3]?.toLowerCase() ?? "";
}

/** Extra filter fragment per facet (appended after the country filter). */
export function facetFilter(facet: "oa" | "all" | number): string {
  if (facet === "oa") return ",open_access.is_oa:true";
  if (facet === "all") return "";
  return `,sustainable_development_goals.id:sdgs/${facet}`;
}

/** API call: counts by publication_year for one country + facet. */
export function openAlexApiUrl(iso3: string, facet: "oa" | "all" | number): string {
  return (
    `${OPENALEX_API}?filter=authorships.institutions.country_code:${iso2Of(iso3)}` +
    `${facetFilter(facet)}&group_by=publication_year&per_page=200&mailto=${MAILTO}`
  );
}

/** Human deep link on openalex.org for the exact filtered record set. */
export function openAlexFacetUrl(iso3: string, facet: "oa" | number): string {
  return (
    `${OPENALEX_UI}?filter=authorships.institutions.country_code:${iso2Of(iso3)}` +
    facetFilter(facet)
  );
}

/**
 * group_by rows → {year → count}. Drops non-numeric keys, null/negative counts,
 * years before OA_FIRST_YEAR and the current (incomplete) or future years.
 */
export function yearCounts(rows: GroupRow[], thisYear = THIS_YEAR): Map<number, number> {
  const out = new Map<number, number>();
  for (const r of rows) {
    const year = parseInt(String(r.key ?? ""), 10);
    const c = r.count;
    if (!Number.isFinite(year) || year < OA_FIRST_YEAR || year >= thisYear) continue;
    if (c == null || !Number.isFinite(c) || c < 0) continue;
    out.set(year, Number(c));
  }
  return out;
}

/** Year-to-date count of the current (incomplete) year, or null if absent. */
export function ytdCount(rows: GroupRow[], thisYear = THIS_YEAR): number | null {
  const r = rows.find((x) => parseInt(String(x.key ?? ""), 10) === thisYear);
  const c = r?.count;
  return c != null && Number.isFinite(c) && c >= 0 ? Number(c) : null;
}

/** Counts → ascending series (no gap-filling). */
export function countSeries(rows: GroupRow[], thisYear = THIS_YEAR): SeriesPoint[] {
  return toSeries([...yearCounts(rows, thisYear)].map(([year, value]) => ({ year, value })));
}

/**
 * OA share (%) per year: only years present in BOTH responses, with a total of
 * at least `minTotal`, and oa <= total (anything else is an upstream
 * inconsistency and is dropped, not clamped). One decimal.
 */
export function oaShareSeries(
  oaRows: GroupRow[],
  allRows: GroupRow[],
  thisYear = THIS_YEAR,
  minTotal = OA_MIN_TOTAL,
): SeriesPoint[] {
  const oa = yearCounts(oaRows, thisYear);
  const all = yearCounts(allRows, thisYear);
  const pts: SeriesPoint[] = [];
  for (const [year, total] of all) {
    const open = oa.get(year);
    if (open == null || total < minTotal || open > total) continue;
    pts.push({ year, value: Math.round((open / total) * 1000) / 10 });
  }
  return toSeries(pts);
}

/**
 * Vintage floor, mirroring check-vintage (`currentYear - STALE_AFTER_YEARS`,
 * 2 years). A country series whose newest surviving point is older than this
 * is dropped, not backfilled: after the lag guard an SDG series can end in a
 * year the build would flag as stale (live 2026-09-30: SDG16 lost 2024+2025 to
 * classifier lag, so every country would ship a 2023 vintage; BLZ SDG13 has no
 * tagged work after 2023). Such indicators fall under the 8-country floor and
 * are skipped until OpenAlex's tagging catches up.
 */
export const STALE_AFTER_YEARS = 2;

/** True when the series' newest year is within the vintage floor. */
export function freshEnough(s: SeriesPoint[], thisYear = THIS_YEAR): boolean {
  const last = s.at(-1)?.year;
  return last != null && last >= thisYear - STALE_AFTER_YEARS;
}

/** Pooled tag-rate ratio below which a trailing year counts as classifier lag. */
export const SDG_LAG_RATIO = 0.8;

/**
 * Classifier-lag guard. OpenAlex assigns SDG tags asynchronously, so the most
 * recent complete year can be badly under-tagged (live 2026-09-30: BRA SDG3
 * 31,421 works in 2024 but 10,941 in 2025, below the 2026 year-to-date 19,626,
 * while total output kept growing). Publishing that year would show a
 * fictitious collapse.
 *
 * For each trailing year Y (newest first) the pooled regional tag rate
 * sum(sdg[Y]) / sum(all[Y]), over countries that have both, is compared with
 * the same rate for Y-1. If rate(Y) < ratio x rate(Y-1), Y is dropped for every
 * country and the check moves to Y-1; the first year that passes stops it.
 * Second signal: if the pooled year-to-date count of the current (incomplete)
 * year already exceeds the pooled count of the newest complete year, that
 * year is under-tagged by construction and is dropped too (live 2026-09-30:
 * SDG13 BRA 2025 = 2,460 vs 2026 YTD 3,335; COL 330 vs 578).
 * Years are only ever dropped, never filled.
 */
export function laggingTailYears(
  sdgBy: Map<string, Map<number, number>>,
  allBy: Map<string, Map<number, number>>,
  ratio = SDG_LAG_RATIO,
  ytdBy?: Map<string, number>,
): Set<number> {
  const rate = (year: number): number | null => {
    let tagged = 0;
    let total = 0;
    for (const [iso3, sdg] of sdgBy) {
      const t = sdg.get(year);
      const a = allBy.get(iso3)?.get(year);
      if (t == null || a == null || a <= 0) continue;
      tagged += t;
      total += a;
    }
    return total > 0 ? tagged / total : null;
  };
  const years = new Set<number>();
  for (const m of sdgBy.values()) for (const y of m.keys()) years.add(y);
  const sorted = [...years].sort((a, b) => b - a);
  const drop = new Set<number>();
  const newest = sorted[0];
  if (newest != null && ytdBy?.size) {
    let ytd = 0;
    let full = 0;
    for (const [iso3, n] of ytdBy) {
      const f = sdgBy.get(iso3)?.get(newest);
      if (f == null) continue;
      ytd += n;
      full += f;
    }
    if (full > 0 && ytd > full) drop.add(newest);
  }
  for (const y of sorted) {
    if (drop.has(y)) continue;
    const cur = rate(y);
    const prev = rate(y - 1);
    if (cur == null || prev == null || prev <= 0) break;
    if (cur < ratio * prev) drop.add(y);
    else break;
  }
  return drop;
}

async function fetchGroups(iso3: string, facet: "oa" | "all" | number): Promise<GroupRow[] | null> {
  const json = await fetchJson<{ group_by?: GroupRow[] }>(openAlexApiUrl(iso3, facet), {
    retries: 3,
    timeoutMs: 30_000,
  });
  return Array.isArray(json?.group_by) ? json!.group_by! : null;
}

export const adapterOpenAlexExpand: Adapter = {
  name: "openalex-expand (OA share + SDG works)",
  run: async () => {
    const out: IndicatorData[] = [];
    const isos = [...ISO3_COUNTRIES].filter((i) => iso2Of(i));

    // ── Totals (denominator for OA share and the SDG lag guard) + OA share ──
    const allRowsBy = new Map<string, GroupRow[]>();
    const oaBy = new Map<string, SeriesPoint[]>();
    await mapLimit(isos, 3, async (iso3) => {
      const allRows = await fetchGroups(iso3, "all");
      if (allRows?.length) allRowsBy.set(iso3, allRows);
      const oaRows = await fetchGroups(iso3, "oa");
      if (!oaRows?.length || !allRows?.length) {
        console.warn(`  [openalex-expand] ${iso3} OA share: fetch failed or empty · skipped`);
        return;
      }
      const s = oaShareSeries(oaRows, allRows);
      if (s.length >= 2 && freshEnough(s)) oaBy.set(iso3, s);
    });
    if (oaBy.size >= 8) {
      out.push({
        spec: { ...OA_SPEC, source_url: (iso3) => openAlexFacetUrl(iso3, "oa") },
        byCountry: oaBy,
      });
    } else {
      console.warn(`  [openalex-expand] OA share: only ${oaBy.size} countries · skipped`);
    }
    const allCounts = new Map([...allRowsBy].map(([iso3, rows]) => [iso3, yearCounts(rows)]));

    // ── SDG-tagged works ─────────────────────────────────────────────────
    for (const pick of SDG_PICKS) {
      const counts = new Map<string, Map<number, number>>();
      const ytd = new Map<string, number>();
      await mapLimit(isos, 3, async (iso3) => {
        const rows = await fetchGroups(iso3, pick.sdg);
        if (!rows?.length) {
          console.warn(`  [openalex-expand] ${iso3} SDG${pick.sdg}: fetch failed or empty · skipped`);
          return;
        }
        counts.set(iso3, yearCounts(rows));
        const cur = ytdCount(rows);
        if (cur != null) ytd.set(iso3, cur);
      });
      const lag = laggingTailYears(counts, allCounts, SDG_LAG_RATIO, ytd);
      if (lag.size) {
        console.warn(
          `  [openalex-expand] SDG${pick.sdg}: classifier lag, dropped ${[...lag].sort().join(",")}`,
        );
      }
      const by = new Map<string, SeriesPoint[]>();
      for (const [iso3, m] of counts) {
        const s = toSeries(
          [...m].filter(([y]) => !lag.has(y)).map(([year, value]) => ({ year, value })),
        );
        if (s.length < 2) continue;
        if (!freshEnough(s)) {
          console.warn(
            `  [openalex-expand] ${iso3} SDG${pick.sdg}: newest year ${s.at(-1)!.year} is stale · skipped`,
          );
          continue;
        }
        by.set(iso3, s);
      }
      if (by.size < 8) {
        console.warn(`  [openalex-expand] SDG${pick.sdg}: only ${by.size} countries · skipped`);
        continue;
      }
      out.push({
        spec: { ...pick.spec, source_url: (iso3) => openAlexFacetUrl(iso3, pick.sdg) },
        byCountry: by,
      });
    }
    return out;
  },
};
