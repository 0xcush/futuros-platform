/**
 * dpa-digital-policy.ts · Digital Policy Alert (SGEPT), keyless mirror path.
 *
 * The keyed DPA API (DPA_API_KEY, OAuth sign-up + self-served demo key) is not
 * needed for this indicator: digitalpolicyalert.org's own front-end reads an
 * unauthenticated JSON backend on api.globaltradealert.org. This adapter pages
 * the global event list once (~27k events, 6 calls of 5,000) and counts, per
 * Futuros country and calendar year, the digital-policy events in which that
 * country is a named implementer.
 *
 * WHY latest_events and not /dpa/intervention/?jurisdiction=
 *   The intervention list filtered by jurisdiction also returns interventions
 *   whose implementer is a GROUP the country belongs to (WTO members, UN
 *   members, OECD, "Latin America and the Caribbean"), which inflates small
 *   states. The event list carries the literal implementer ids, so a country
 *   is counted only when DPA names it.
 *
 * Honesty rules:
 *   - UNDOCUMENTED endpoint. `parseDpaEventPage` is a schema guard: any shape
 *     drift throws, `run` logs it loudly (console.error) and returns [] so the
 *     cell keeps its last good values instead of silently writing zeros.
 *   - Completeness guard: the enumeration must reach >= 99% of the server's
 *     `count`, else nothing is emitted (a partial dump would read as a drop).
 *   - Only COMPLETE calendar years (2021 .. currentYear-1). DPA's 2020 rows are
 *     back-fill from its launch year; the running year is partial.
 *   - Zero years are real counts from a complete enumeration, not imputation,
 *     but a country enters only with >= DPA_MIN_EVENTS events in the window, so
 *     monitoring gaps in thinly covered states are dropped rather than shown as
 *     "no policy activity".
 *   - Licence: CC BY-NC 4.0 (site footer). Futuros is non-commercial; the
 *     citation credits "Digital Policy Alert (SGEPT)". Aggregate counts only.
 */
import {
  fetchJson,
  ISO3_TO_M49,
  M49_TO_ISO3,
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
} from "../../lib";

export const DPA_API_ROOT = "https://api.globaltradealert.org/dpa";
export const DPA_SITE_ROOT = "https://digitalpolicyalert.org";
export const DPA_PAGE_SIZE = 5000;
export const DPA_MAX_PAGES = 20; // 100k events; today ~27k
export const DPA_FIRST_YEAR = 2021;
export const DPA_MIN_EVENTS = 10; // events in the window for a country to enter
export const DPA_COMPLETENESS = 0.99;

/**
 * DPA jurisdiction slugs (from /dpa/jurisdiction/?limit=1000, 2026-09-30).
 * Used only for the per-country citation deep link /countries/<slug>.
 * Note Trinidad and Tobago is `trinidad-tobago` upstream.
 */
export const DPA_ISO3_TO_SLUG: Record<string, string> = {
  ARG: "argentina", BLZ: "belize", BOL: "bolivia", BRA: "brazil", CHL: "chile",
  COL: "colombia", CRI: "costa-rica", CUB: "cuba", DOM: "dominican-republic",
  ECU: "ecuador", GTM: "guatemala", GUY: "guyana", HND: "honduras", HTI: "haiti",
  JAM: "jamaica", MEX: "mexico", NIC: "nicaragua", PAN: "panama", PER: "peru",
  PRY: "paraguay", SLV: "el-salvador", SUR: "suriname", TTO: "trinidad-tobago",
  URY: "uruguay", VEN: "venezuela",
};

export function dpaCountryUrl(iso3: string): string {
  const slug = DPA_ISO3_TO_SLUG[iso3];
  return slug ? `${DPA_SITE_ROOT}/countries/${slug}` : `${DPA_SITE_ROOT}/countries`;
}

export function dpaEventsPageUrl(offset: number, limit = DPA_PAGE_SIZE): string {
  return `${DPA_API_ROOT}/event/latest_events/?limit=${limit}&offset=${offset}`;
}

export interface DpaEvent {
  id: number;
  date: string; // YYYY-MM-DD
  implementerIds: number[];
}

export interface DpaEventPage {
  count: number;
  next: string | null;
  events: DpaEvent[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Schema guard for the undocumented list endpoint. Throws on any drift. */
export function parseDpaEventPage(body: unknown): DpaEventPage {
  if (!body || typeof body !== "object") throw new Error("DPA: page is not an object");
  const b = body as Record<string, unknown>;
  if (typeof b.count !== "number" || !Number.isFinite(b.count)) {
    throw new Error("DPA: page.count missing or not a number");
  }
  if (!(b.next === null || typeof b.next === "string")) {
    throw new Error("DPA: page.next is neither null nor a string");
  }
  if (!Array.isArray(b.results)) throw new Error("DPA: page.results is not an array");
  const events: DpaEvent[] = b.results.map((r: unknown, i: number) => {
    const e = r as Record<string, unknown>;
    if (!e || typeof e.id !== "number") throw new Error(`DPA: results[${i}].id not a number`);
    if (typeof e.date !== "string" || !DATE_RE.test(e.date)) {
      throw new Error(`DPA: results[${i}].date not YYYY-MM-DD (event ${e.id})`);
    }
    if (!Array.isArray(e.implementers)) {
      throw new Error(`DPA: results[${i}].implementers not an array (event ${e.id})`);
    }
    const implementerIds = e.implementers.map((im: unknown, j: number) => {
      const o = im as Record<string, unknown>;
      if (!o || typeof o.id !== "number") {
        throw new Error(`DPA: results[${i}].implementers[${j}].id not a number (event ${e.id})`);
      }
      return o.id;
    });
    return { id: e.id, date: e.date, implementerIds };
  });
  return { count: b.count, next: (b.next as string | null) ?? null, events };
}

/**
 * Annual event counts per Futuros ISO3 over [firstYear, lastYear].
 * Events are de-duplicated by id. Countries under `minEvents` in the window are
 * dropped (monitoring gap, not "zero activity"). Kept countries get one point
 * per year, zero included, because the input is a complete enumeration.
 */
export function countsFromDpaEvents(
  events: DpaEvent[],
  opts: { firstYear: number; lastYear: number; minEvents: number },
): Map<string, SeriesPoint[]> {
  const { firstYear, lastYear, minEvents } = opts;
  const seen = new Set<number>();
  const counts = new Map<string, Map<number, number>>();
  for (const ev of events) {
    if (seen.has(ev.id)) continue;
    seen.add(ev.id);
    const year = Number(ev.date.slice(0, 4));
    if (year < firstYear || year > lastYear) continue;
    for (const id of new Set(ev.implementerIds)) {
      const iso3 = M49_TO_ISO3[String(id)];
      if (!iso3) continue; // non-LAC country or a group (WTO members, LAC region, ...)
      const byYear = counts.get(iso3) ?? new Map<number, number>();
      byYear.set(year, (byYear.get(year) ?? 0) + 1);
      counts.set(iso3, byYear);
    }
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const iso3 of Object.keys(ISO3_TO_M49)) {
    const byYear = counts.get(iso3);
    if (!byYear) continue;
    const total = [...byYear.values()].reduce((a, v) => a + v, 0);
    if (total < minEvents) continue;
    const series: SeriesPoint[] = [];
    for (let y = firstYear; y <= lastYear; y++) series.push({ year: y, value: byYear.get(y) ?? 0 });
    out.set(iso3, series);
  }
  return out;
}

/** Pages the whole event list. Throws on schema drift or an incomplete dump. */
export async function fetchAllDpaEvents(
  get: (url: string) => Promise<unknown | null> = (u) => fetchJson(u, { retries: 2, timeoutMs: 120_000 }),
): Promise<DpaEvent[]> {
  const all: DpaEvent[] = [];
  let expected = -1;
  for (let page = 0; page < DPA_MAX_PAGES; page++) {
    const body = await get(dpaEventsPageUrl(page * DPA_PAGE_SIZE));
    if (body === null) throw new Error(`DPA: fetch failed at offset ${page * DPA_PAGE_SIZE}`);
    const parsed = parseDpaEventPage(body);
    if (expected < 0) expected = parsed.count;
    all.push(...parsed.events);
    if (!parsed.next || parsed.events.length === 0) break;
  }
  const unique = new Set(all.map((e) => e.id)).size;
  if (expected <= 0 || unique < expected * DPA_COMPLETENESS) {
    throw new Error(`DPA: incomplete enumeration (${unique} unique of ${expected} reported)`);
  }
  return all;
}

export const adapterDpaDigitalPolicy: Adapter = {
  name: "Digital Policy Alert events (keyless)",
  run: async (): Promise<IndicatorData[]> => {
    let events: DpaEvent[];
    try {
      events = await fetchAllDpaEvents();
    } catch (e) {
      console.error(`  [dpa] ✗ ${(e as Error).message} · emitting nothing`);
      return [];
    }
    const lastYear = new Date().getUTCFullYear() - 1;
    const byCountry = countsFromDpaEvents(events, {
      firstYear: DPA_FIRST_YEAR,
      lastYear,
      minEvents: DPA_MIN_EVENTS,
    });
    if (byCountry.size < 8) {
      console.warn(`  [dpa] only ${byCountry.size} countries over the coverage threshold · skipped`);
      return [];
    }
    return [
      {
        spec: {
          id: "dpa_digital_policy_events",
          label_es: "Eventos de política digital registrados (Digital Policy Alert)",
          label_en: "Digital policy events recorded (Digital Policy Alert)",
          unit: "eventos/año",
          good_direction: "neutral",
          pillars: ["innovacion-soberania-tecnologica"],
          source_key: "DPALERT",
          source_name: "Digital Policy Alert (SGEPT)",
          citation_prefix: "dpalert-events",
          source_url: dpaCountryUrl,
        },
        byCountry,
      },
    ];
  },
};
