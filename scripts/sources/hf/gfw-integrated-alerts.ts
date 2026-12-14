/**
 * Global Forest Watch integrated deforestation alerts — ISO daily aggregates.
 *
 * Dataset `gadm__integrated_alerts__iso_daily_alerts`. The /query path 403s
 * without a key; `/latest/download/csv?sql=` is keyless (verified 28 Aug 2026).
 * Optional `GFW_API_KEY` is sent as `x-api-key` when set (ToS); unset → keyless
 * default. If keyless fails and no key is set, skip cleanly (same as FIRMS).
 *
 * Store n_alerts + alert_area_ha by ISO3+day. Never persist points.
 * Licence: CC BY 4.0 via the ArcGIS Hub item.
 * https://data.globalforestwatch.org/datasets/gfw::integrated-deforestation-alerts/about
 */
import { BROWSER_UA, ISO3_COUNTRIES, parseCsv } from "../lib";
import { type HfAdapter, type HfAdapterResult, type HfObservation, periodToTs, ymd } from "./types";

export const GFW_KEY_ENV = "GFW_API_KEY";
export const GFW_DATASET = "gadm__integrated_alerts__iso_daily_alerts";
export const GFW_LANDING =
  "https://data.globalforestwatch.org/datasets/gfw::integrated-deforestation-alerts/about";
export const GFW_LOOKBACK_DAYS = 90;

const ATLAS = [...ISO3_COUNTRIES];
const VERSION = "gfw-integrated-iso-daily";

export function gfwKey(): string {
  return (process.env[GFW_KEY_ENV] ?? "").trim();
}

export function gfwDownloadUrl(since: string, isos: readonly string[] = ATLAS): string {
  const list = isos.map((i) => `'${i}'`).join(",");
  const sql =
    `SELECT iso, gfw_integrated_alerts__date AS d, SUM(alert__count) AS n, ` +
    `SUM(alert_area__ha) AS ha FROM data WHERE iso IN (${list}) ` +
    `AND gfw_integrated_alerts__date >= '${since}' ` +
    `GROUP BY iso, gfw_integrated_alerts__date`;
  return `https://data-api.globalforestwatch.org/dataset/${GFW_DATASET}/latest/download/csv?sql=${encodeURIComponent(sql)}`;
}

/** Header-only: the key lives in `x-api-key`, never in the URL. */
export function citeGfwUrl(url: string): string {
  return url;
}

export function isGfwDailyCsv(text: string): boolean {
  if (!text) return false;
  const head = text.slice(0, 300).toLowerCase();
  if (head.includes("<html") || head.includes("<!doctype") || head.trim().startsWith("{")) return false;
  return /iso/.test(head) && (/\bn\b/.test(head) || /alert/.test(head));
}

export function parseGfwDailyCsv(
  text: string,
  sourceUrl: string,
  availableTs: string,
): HfObservation[] {
  if (!isGfwDailyCsv(text)) return [];
  const rows = parseCsv(text);
  const out: HfObservation[] = [];
  const atlas = new Set<string>(ATLAS);
  for (const r of rows) {
    const iso = (r.iso || r.ISO || "").trim().toUpperCase();
    if (!atlas.has(iso)) continue;
    const period = (r.d || r.gfw_integrated_alerts__date || "").trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(period)) continue;
    const n = Number(r.n || r.alert__count);
    const ha = Number(r.ha || r.alert_area__ha);
    if (!Number.isFinite(n) && !Number.isFinite(ha)) continue;
    out.push({
      iso3: iso,
      period,
      observation_ts: periodToTs(period),
      available_ts: availableTs,
      source: "GFW_INTEGRATED",
      version: VERSION,
      source_url: sourceUrl,
      ...(Number.isFinite(n) ? { n_alerts: n } : {}),
      ...(Number.isFinite(ha) ? { alert_area_ha: Math.round(ha * 10_000) / 10_000 } : {}),
    });
  }
  return out;
}

async function fetchGfwCsv(url: string, key: string): Promise<{ status: number; text: string | null }> {
  const headers: Record<string, string> = { "User-Agent": BROWSER_UA };
  if (key) headers["x-api-key"] = key;
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(90_000) });
    const text = await res.text();
    return { status: res.status, text };
  } catch (e) {
    console.warn(`  [gfw] fetch failed: ${(e as Error).message}`);
    return { status: 0, text: null };
  }
}

export const adapterGfwIntegrated: HfAdapter = {
  name: "GFW integrated alerts",
  source: "GFW_INTEGRATED",
  run: async (): Promise<HfAdapterResult> => {
    const since = ymd(new Date(Date.now() - GFW_LOOKBACK_DAYS * 86_400_000));
    const url = gfwDownloadUrl(since);
    const cited = citeGfwUrl(url);
    const key = gfwKey();

    let { status, text } = await fetchGfwCsv(url, "");
    if ((status === 403 || status === 401) && key) {
      console.warn("  [gfw] keyless 403 — retrying with GFW_API_KEY");
      ({ status, text } = await fetchGfwCsv(url, key));
    } else if ((status === 403 || status === 401) && !key) {
      console.warn("  [gfw] keyless 403 and GFW_API_KEY unset · skipped (no fail)");
      return {
        source: "GFW_INTEGRATED",
        observations: [],
        skipped: true,
        skip_reason: "GFW_API_KEY unset and keyless path 403",
        coverage_iso3: [],
      };
    }

    if (text == null || !isGfwDailyCsv(text)) {
      console.warn(`  [gfw] payload not a daily CSV (status ${status}) — skipped`);
      return { source: "GFW_INTEGRATED", observations: [], coverage_iso3: [] };
    }

    const availableTs = new Date().toISOString();
    const observations = parseGfwDailyCsv(text, cited, availableTs);
    const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
    console.log(`  [gfw] ${observations.length} day-cells across ${coverage.length} ISO3 (points never stored)`);
    return { source: "GFW_INTEGRATED", observations, coverage_iso3: coverage };
  },
};
