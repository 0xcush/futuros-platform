/**
 * Composition of national parliaments — IPU Parline.
 *
 * The Inter-Parliamentary Union is the upstream authority for who actually sits
 * in a national legislature: it collects the figures directly from each
 * chamber's secretariat after every renewal. Futuros already carries a women-in-
 * parliament share via the UN SDG Global Database (`unsdg_women_parliament`,
 * indicator SG_GEN_PARL) and via CEPALSTAT (`cepal_mujeres_parlamento`) — but
 * BOTH of those are re-publications of this same IPU collection, annualised and
 * lagged. Ingesting Parline directly buys (a) the original, dated series back to
 * 1945 instead of the ~1997+ SDG window, (b) the upper chamber, which the SDG
 * indicator collapses away, and (c) three things nobody else publishes at all:
 * chamber size, the share of MPs under 30, and the average age of the house.
 *
 * Access (keyless, verified live 2026-08-18):
 *   GET https://api.data.ipu.org/v1/chambers?filter=country_code:in:AR,BZ,…,VE&page[size]=100
 *   → 200 application/json, ~3.7 MB, meta.total = 39 chambers across our 25 geos.
 *   The old `data.ipu.org/api/v1/*` host is dead (it serves a WordPress 404 page);
 *   the live API lives on the `api.data.ipu.org` subdomain, documented at
 *   https://data.ipu.org/api. The route is GET-only — a HEAD request 404s, so do
 *   not probe it with `curl -I`.
 *
 * Shape gotchas, all observed in the payload:
 *   - Attributes come in two shapes: static scalars (`{value, missing_reason,
 *     annotation}`) and DATED ARRAYS. Everything we want is a dated array.
 *   - A dated entry is a STEP INTERVAL, not an annual observation:
 *     `{value, date_from, date_to, …}`, valid from `date_from` until `date_to`
 *     (empty `date_to` = still in force). We take `date_from`'s calendar year as
 *     the observation year and never forward-fill: a chamber whose last interval
 *     is closed and in the past (Haiti's lapsed parliament, `date_to`
 *     2025-01-31) legitimately ends there, and inventing a current value for it
 *     would be a fabrication.
 *   - Two intervals can start in the same calendar year (a renewal plus a
 *     by-election). The LATER `date_from` wins — the end-of-year state of the house.
 *   - ISO3 is NOT on the chamber record; the country key is the chamber code
 *     `{ISO2}-LC01` / `{ISO2}-UC01`. We map ISO2→ISO3 with the repo's own table
 *     rather than pulling /v1/countries for 25 rows we already know.
 *   - Unicameral parliaments are coded `lower_chamber` / `*-LC01`, so the
 *     "single or lower chamber" series is complete for all 25 geos.
 *
 * Licence: the API states it in every response body (`meta.licence.en`):
 * CC BY-NC-SA 4.0 — NonCommercial AND ShareAlike. Recorded as `non-commercial`
 * in the source record; the ShareAlike leg is spelled out in the methodology
 * text so the licence gate sees it.
 */
import {
  ISO2_TO_ISO3, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, toSeries,
} from "../../lib";

/** The 25 Futuros geos as IPU country codes (= ISO2), in the filter's order. */
const ISO2_LIST = Object.keys(ISO2_TO_ISO3).sort();

const CHAMBERS_URL =
  "https://api.data.ipu.org/v1/chambers?filter=country_code:in:" +
  ISO2_LIST.join(",") +
  "&page[size]=100";

/** One dated entry of a Parline time-series attribute. */
interface DatedPoint {
  value: unknown;
  date_from?: string;
  date_to?: string;
  missing_reason?: string;
}

interface ChamberRow {
  id: string;
  attributes: Record<string, unknown>;
}

/**
 * A dated attribute → one {year, value} per calendar year.
 * Drops nulls and anything the publisher flagged with a `missing_reason`;
 * within a year the entry with the LATER `date_from` wins.
 */
function datedSeries(attr: unknown): SeriesPoint[] {
  if (!Array.isArray(attr)) return [];
  const byYear = new Map<number, { from: string; value: number }>();
  for (const raw of attr as DatedPoint[]) {
    if (!raw || typeof raw !== "object") continue;
    if (raw.missing_reason) continue;
    const from = String(raw.date_from ?? "");
    const year = Number(from.slice(0, 4));
    if (!Number.isFinite(year) || year < 1900) continue;
    const value = typeof raw.value === "number" ? raw.value : Number(raw.value);
    if (raw.value == null || !Number.isFinite(value)) continue;
    const prev = byYear.get(year);
    if (!prev || from > prev.from) byYear.set(year, { from, value });
  }
  return toSeries([...byYear.entries()].map(([year, v]) => ({ year, value: v.value })));
}

function round(series: SeriesPoint[], dp: number): SeriesPoint[] {
  const f = 10 ** dp;
  return series.map((p) => ({ year: p.year, value: Math.round(p.value * f) / f }));
}

/**
 * The citable per-country page. Verified 200 for all 25 lower chambers and for
 * the 14 upper chambers; `.../parliament/{ISO2}/` alone 302s here, so the
 * chamber code is what makes the link specific (and distinct from `url_root`).
 */
function chamberUrl(iso3: string, chamber: "LC01" | "UC01"): string {
  const iso2 = Object.entries(ISO2_TO_ISO3).find(([, v]) => v === iso3)?.[0] ?? "";
  return `https://data.ipu.org/parliament/${iso2}/${iso2}-${chamber}/`;
}

interface Pick {
  id: string;
  field: string;
  chamber: "lower_chamber" | "upper_chamber";
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  citation_prefix: string;
  /** Decimal places to round the published float to. */
  dp: number;
}

/**
 * Field ids are Parline's own (`https://api.data.ipu.org/v1/metadata/fields/`),
 * and the labels below restate what that dictionary says the field measures.
 * `gender_quota_or_reserved_seats` is deliberately NOT here: it is dated but
 * near-constant (42 points across 39 chambers), an attribute rather than a series.
 */
const PICKS: Pick[] = [
  {
    id: "ipu_women_share_lower", field: "current_women_percent", chamber: "lower_chamber",
    label_es: "Mujeres en la cámara única o baja",
    label_en: "Women in the single or lower chamber",
    unit: "% de escaños", good_direction: "up", dp: 2,
    pillars: ["gobernanza-democratica", "cohesion-social-inclusion"],
    citation_prefix: "ipuparl-womenlc",
  },
  {
    id: "ipu_women_share_upper", field: "current_women_percent", chamber: "upper_chamber",
    label_es: "Mujeres en la cámara alta o senado",
    label_en: "Women in the upper chamber or senate",
    unit: "% de escaños", good_direction: "up", dp: 2,
    pillars: ["gobernanza-democratica", "cohesion-social-inclusion"],
    citation_prefix: "ipuparl-womenuc",
  },
  // `current_members_number` is deliberately NOT shipped. IPU publishes it as a
  // dated "in force since" record rather than an annual observation, so a chamber
  // whose size last changed in 1980 (BOL) yields a series whose final point is
  // 1980 — which reads as "the data stops in 1980" rather than "130 seats, still
  // in force". International IDEA's Electoral System Design database carries the
  // SAME values (BOL 130, SUR 51, HND 128, BRA 513 — identical) as a genuine
  // country-year panel running to 2025, and ships here as
  // `idea_legislature_size_voting`. Forward-filling IPU's step function would
  // have meant minting observations the publisher never published.
  {
    id: "ipu_youth_share_u30_lower", field: "total_younger_30_percentage", chamber: "lower_chamber",
    label_es: "Parlamentarios menores de 30 años (cámara única o baja)",
    label_en: "MPs under 30 years old (single or lower chamber)",
    unit: "% de escaños", good_direction: "up", dp: 2,
    pillars: ["gobernanza-democratica", "cohesion-social-inclusion"],
    citation_prefix: "ipuparl-u30lc",
  },
  {
    id: "ipu_avg_age_lower", field: "age_average", chamber: "lower_chamber",
    label_es: "Edad promedio de los parlamentarios (cámara única o baja)",
    label_en: "Average age of MPs (single or lower chamber)",
    unit: "años", good_direction: "neutral", dp: 2,
    pillars: ["gobernanza-democratica"],
    citation_prefix: "ipuparl-avgagelc",
  },
];

export const adapterIPUParline: Adapter = {
  name: "IPU Parline (composición parlamentaria)",
  run: async () => {
    const payload = await fetchJson<{ data?: ChamberRow[] }>(CHAMBERS_URL, {
      timeoutMs: 120_000,
    });
    if (!payload?.data?.length) {
      console.warn("  [ipu-parline] chambers request returned no rows");
      return [];
    }

    const out: IndicatorData[] = [];
    for (const pick of PICKS) {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const row of payload.data) {
        const iso2 = String(row.id ?? "").slice(0, 2);
        const iso3 = ISO2_TO_ISO3[iso2];
        if (!iso3) continue;
        const term = (row.attributes?.struct_parl_status as { value?: { term?: string } } | undefined)
          ?.value?.term;
        if (term !== pick.chamber) continue;
        const series = round(datedSeries(row.attributes?.[pick.field]), pick.dp);
        // Two observations minimum: one point is a snapshot, not a series.
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      if (byCountry.size < 8) {
        console.warn(
          `  [ipu-parline] ${pick.id}: only ${byCountry.size} geos — below the floor, dropped`,
        );
        continue;
      }
      const chamberCode = pick.chamber === "upper_chamber" ? "UC01" : "LC01";
      const spec: IndicatorSpec = {
        id: pick.id,
        label_es: pick.label_es,
        label_en: pick.label_en,
        unit: pick.unit,
        good_direction: pick.good_direction,
        pillars: pick.pillars,
        source_key: "IPU_PARLINE",
        source_name: "UIP · Parline",
        citation_prefix: pick.citation_prefix,
        source_url: (iso3) => chamberUrl(iso3, chamberCode),
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
