/**
 * Meta Movement Distribution via HDX — differentially private mobility bands.
 *
 * Country rollup only. NOT an OD matrix. No device column. ε=1 Laplace;
 * upstream suppresses noisy counts below 10. CC BY. HDX retains ~90 days.
 * Unweighted polygon mean of `distance_category_ping_fraction` by
 * (iso3, ds, band). Never population-weight — no citeable weights in-file.
 * Never commit the 48–195 MB raw CSVs.
 *
 * Live `country` field is ISO3 (verified 28 Aug 2026). CUB/VEN absent from
 * HDX groups; NIC is listed — omit whatever the payload actually lacks.
 * https://data.humdata.org/dataset/movement-distribution
 */
import { BROWSER_UA, fetchJson, ISO3_COUNTRIES, parseCsv } from "../lib";
import { type HfAdapter, type HfAdapterResult, type HfObservation, periodToTs } from "./types";

export const META_PACKAGE_URL =
  "https://data.humdata.org/api/3/action/package_show?id=movement-distribution";
export const META_LANDING = "https://data.humdata.org/dataset/movement-distribution";
export const META_METHOD =
  "https://ai.meta.com/ai-for-good/datasets/movement-distribution-maps/";

const ATLAS = new Set<string>(ISO3_COUNTRIES as readonly string[]);
const VERSION = "meta-movement-hdx-unweighted";
const GEO_METHOD = "unweighted_polygon_mean";

export type MovementFracKey = "frac_0km" | "frac_0_10km" | "frac_10_100km" | "frac_100km_plus";

const BAND_ALIASES: Record<string, MovementFracKey> = {
  "0": "frac_0km",
  "0km": "frac_0km",
  "(0, 10)": "frac_0_10km",
  "0-10km": "frac_0_10km",
  "[10, 100)": "frac_10_100km",
  "10-100km": "frac_10_100km",
  "100+": "frac_100km_plus",
  "100km+": "frac_100km_plus",
};

export function normalizeMovementBand(raw: string): MovementFracKey | null {
  return BAND_ALIASES[raw.trim()] ?? null;
}

/** Reject OD-matrix / device-trace dumps. The live file has no device column. */
export function isMovementDistributionCsv(text: string): boolean {
  if (!text) return false;
  const head = text.slice(0, 400).toLowerCase();
  if (head.includes("<html") || head.includes("<!doctype")) return false;
  if (/\b(origin|destination|od_)\b/.test(head)) return false;
  return (
    head.includes("country") &&
    head.includes("home_to_ping_distance_category") &&
    head.includes("distance_category_ping_fraction") &&
    head.includes("ds")
  );
}

function roundFrac(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

export function parseMovementCsv(
  text: string,
  sourceUrl: string,
  availableTs: string,
): HfObservation[] {
  if (!isMovementDistributionCsv(text)) return [];
  const rows = parseCsv(text);
  type Acc = { n: Record<MovementFracKey, number>; sum: Record<MovementFracKey, number> };
  const acc = new Map<string, Acc>();
  const empty = (): Acc => ({
    n: { frac_0km: 0, frac_0_10km: 0, frac_10_100km: 0, frac_100km_plus: 0 },
    sum: { frac_0km: 0, frac_0_10km: 0, frac_10_100km: 0, frac_100km_plus: 0 },
  });

  for (const r of rows) {
    const iso = (r.country || "").trim().toUpperCase();
    if (!ATLAS.has(iso)) continue;
    const period = (r.ds || "").trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(period)) continue;
    const band = normalizeMovementBand(r.home_to_ping_distance_category || "");
    if (!band) continue;
    const frac = Number(r.distance_category_ping_fraction);
    if (!Number.isFinite(frac)) continue;
    const k = `${iso}|${period}`;
    const slot = acc.get(k) ?? empty();
    slot.n[band] += 1;
    slot.sum[band] += frac;
    acc.set(k, slot);
  }

  const out: HfObservation[] = [];
  for (const [k, slot] of acc) {
    const [iso3, period] = k.split("|");
    const row: HfObservation = {
      iso3,
      period,
      observation_ts: periodToTs(period),
      available_ts: availableTs,
      source: "META_MOVEMENT",
      version: VERSION,
      source_url: sourceUrl,
      geo_method: GEO_METHOD,
    };
    for (const band of Object.keys(slot.n) as MovementFracKey[]) {
      if (slot.n[band] > 0) row[band] = roundFrac(slot.sum[band] / slot.n[band]);
    }
    out.push(row);
  }
  return out.sort((a, b) => a.iso3.localeCompare(b.iso3) || a.period.localeCompare(b.period));
}

interface HdxResource {
  format?: string;
  url?: string;
  created?: string;
  last_modified?: string;
  name?: string;
}

export function pickLatestMovementCsv(resources: HdxResource[]): HdxResource | null {
  const csvs = resources.filter((r) => {
    const fmt = (r.format || "").toUpperCase();
    const name = (r.name || "").toLowerCase();
    const url = (r.url || "").toLowerCase();
    return fmt === "CSV" || name.endsWith(".csv") || url.includes(".csv");
  });
  csvs.sort((a, b) => (b.created || b.last_modified || "").localeCompare(a.created || a.last_modified || ""));
  return csvs[0] ?? null;
}

export const adapterMetaMovement: HfAdapter = {
  name: "Meta Movement Distribution",
  source: "META_MOVEMENT",
  run: async (): Promise<HfAdapterResult> => {
    const pkg = await fetchJson<{ success?: boolean; result?: { resources?: HdxResource[] } }>(
      META_PACKAGE_URL,
      { timeoutMs: 60_000 },
    );
    const resources = pkg?.result?.resources;
    if (!pkg?.success || !Array.isArray(resources)) {
      console.warn("  [meta] HDX package_show dead — skipped");
      return { source: "META_MOVEMENT", observations: [], coverage_iso3: [] };
    }
    const latest = pickLatestMovementCsv(resources);
    if (!latest?.url) {
      console.warn("  [meta] no CSV resource on package — skipped");
      return { source: "META_MOVEMENT", observations: [], coverage_iso3: [] };
    }
    let text = "";
    try {
      const res = await fetch(latest.url, {
        headers: { "User-Agent": BROWSER_UA },
        signal: AbortSignal.timeout(300_000),
        redirect: "follow",
      });
      if (!res.ok) {
        console.warn(`  [meta] ${res.status} downloading ${latest.name ?? latest.url} — skipped`);
        return { source: "META_MOVEMENT", observations: [], coverage_iso3: [] };
      }
      text = await res.text();
    } catch (e) {
      console.warn(`  [meta] download dead: ${(e as Error).message}`);
      return { source: "META_MOVEMENT", observations: [], coverage_iso3: [] };
    }
    if (!isMovementDistributionCsv(text)) {
      console.warn("  [meta] payload is not a movement-distribution CSV — skipped");
      return { source: "META_MOVEMENT", observations: [], coverage_iso3: [] };
    }
    const availableTs = new Date().toISOString();
    const observations = parseMovementCsv(text, latest.url, availableTs);
    const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
    console.log(
      `  [meta] ${observations.length} country-days across ${coverage.join(",") || "none"} (raw CSV discarded, unweighted mean)`,
    );
    return { source: "META_MOVEMENT", observations, coverage_iso3: coverage };
  },
};
