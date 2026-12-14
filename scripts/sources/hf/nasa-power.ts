/**
 * NASA POWER Daily — keyless capital-point ingest.
 *
 * GET one point per Atlas ISO3. Live 200 for CRI (9.93, -84.09) on 24 Aug 2026.
 * Schema: iso3, period=YYYY-MM-DD, observation_ts, available_ts,
 * source_url=exact GET, version, t2m_c, prectotcorr_mm.
 * geo_method=capital_point. Dead endpoint → [] (never throw).
 *
 * Docs: https://power.larc.nasa.gov/docs/services/api/temporal/daily/
 */
import { fetchJson, ISO3_COUNTRIES, mapLimit, sleep } from "../lib";
import { CAPITAL_POINTS, GEO_METHOD_CAPITAL } from "./capitals";
import {
  type HfAdapter,
  type HfAdapterResult,
  type HfObservation,
  periodToTs,
  ymd,
  ymdCompact,
} from "./types";

const POWER_HOST = "https://power.larc.nasa.gov/api/temporal/daily/point";
const LOOKBACK_DAYS = 7;
const FILL = -999;

export interface PowerDailyBody {
  header?: { api?: { version?: string; name?: string } };
  properties?: { parameter?: Record<string, Record<string, number>> };
}

export function powerUrl(lat: number, lon: number, start: string, end: string): string {
  const q = new URLSearchParams({
    parameters: "T2M,PRECTOTCORR",
    community: "AG",
    longitude: String(lon),
    latitude: String(lat),
    start,
    end,
    format: "JSON",
  });
  return `${POWER_HOST}?${q.toString()}`;
}

export function parsePowerDaily(
  body: PowerDailyBody | null,
  iso3: string,
  sourceUrl: string,
  availableTs: string,
): HfObservation[] {
  const params = body?.properties?.parameter;
  if (!params) return [];
  const t2m = params.T2M ?? {};
  const pr = params.PRECTOTCORR ?? {};
  const version = body?.header?.api?.version ?? "power-daily";
  const days = new Set([...Object.keys(t2m), ...Object.keys(pr)]);
  const out: HfObservation[] = [];
  for (const compact of [...days].sort()) {
    if (!/^\d{8}$/.test(compact)) continue;
    const period = `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
    const t = t2m[compact];
    const p = pr[compact];
    const row: HfObservation = {
      iso3,
      period,
      observation_ts: periodToTs(period),
      available_ts: availableTs,
      source: "NASA_POWER",
      version,
      source_url: sourceUrl,
      geo_method: GEO_METHOD_CAPITAL,
    };
    if (typeof t === "number" && Number.isFinite(t) && t !== FILL) row.t2m_c = t;
    if (typeof p === "number" && Number.isFinite(p) && p !== FILL) row.prectotcorr_mm = p;
    if (row.t2m_c == null && row.prectotcorr_mm == null) continue;
    out.push(row);
  }
  return out;
}

function window(): { start: string; end: string } {
  const end = new Date();
  end.setUTCDate(end.getUTCDate() - 1); // POWER NRT lags the current UTC day
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (LOOKBACK_DAYS - 1));
  return { start: ymdCompact(start), end: ymdCompact(end) };
}

export const adapterNasaPower: HfAdapter = {
  name: "NASA POWER Daily",
  source: "NASA_POWER",
  run: async (): Promise<HfAdapterResult> => {
    const { start, end } = window();
    const availableTs = new Date().toISOString();
    const observations: HfObservation[] = [];
    await mapLimit([...CAPITAL_POINTS], 4, async (cap) => {
      if (!(ISO3_COUNTRIES as readonly string[]).includes(cap.iso3)) return;
      const url = powerUrl(cap.lat, cap.lon, start, end);
      const body = await fetchJson<PowerDailyBody>(url, { timeoutMs: 45_000 });
      if (!body) {
        console.warn(`  [power] ${cap.iso3}: empty/dead — skipped`);
        return;
      }
      observations.push(...parsePowerDaily(body, cap.iso3, url, availableTs));
      await sleep(80);
    });
    const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
    console.log(`  [power] ${observations.length} daily rows across ${coverage.length} ISO3 (${ymd(new Date())})`);
    return { source: "NASA_POWER", observations, coverage_iso3: coverage };
  },
};
