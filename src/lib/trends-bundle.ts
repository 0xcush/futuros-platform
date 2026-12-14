// The historical-series bundle behind /comparar and the correlations block.
//
// Both surfaces need the same thing: the latest point (and the full series) of
// every (eje, country) tuple, all 250 of them, client-side. Until the 2026-08-13
// audit this loader existed **twice**, copied verbatim into `routes/comparar.tsx`
// and `blocks/CorrelationsBlock.tsx`, each with its own hardcoded slug list and
// ISO roster, and each firing a blind fetch for all 250 tuples.
//
// Only 239 of those tuples exist. Eleven have no upstream series at all — the
// World Bank returns nothing for `GB.XPD.RSDV.GD.ZS` in BLZ/DOM/GUY/HTI/JAM/SUR
// and nothing for `SI.POV.GINI` in CUB/GUY/HTI/SUR/TTO (see
// `state/NEEDS_DATA_D.md`, written by `scripts/fetch-trends.ts` on every run).
// Fetching them anyway produced 11 console 404s per loader — 22 per session.
//
// So the manifest, not the guess: `public/data/trends/_index.json` lists the
// tuples that exist, and this loader asks only for those. When the manifest is
// absent or unreadable the loader falls back to the full cartesian product, so a
// stale deploy degrades to the old behaviour (noisy) rather than to an empty
// page (broken).
//
// One module-level promise serves both consumers, so visiting /comparar and then
// an /atlas eje page reuses the same 239 responses instead of re-fetching them.

import { COUNTRIES } from "@/data/geographies";
import { PARAMETER_SLUGS } from "@/shared";

/** The 10 ejes, in canonical order. */
export const TREND_PARAM_SLUGS: string[] = [...PARAMETER_SLUGS];

/** The 25 covered economies, in canonical roster order. */
export const TREND_ISO_ROSTER: string[] = COUNTRIES.map((c) => c.iso3);

export interface TrendPoint {
  year: number;
  value: number;
}

/** One `public/data/trends/<eje>__<ISO3>.json` file, narrowed to what the UI reads. */
export interface TrendFile {
  parameter: string;
  iso3: string;
  unit?: string;
  good_direction?: "up" | "down" | "neutral";
  citation_id?: string;
  series: TrendPoint[];
}

/** bundle[ejeSlug][iso3] — absent key = no series exists for that tuple. */
export type TrendBundle = Record<string, Record<string, TrendFile>>;

/** `public/data/trends/_index.json`, baked by `scripts/bake-trends-index.ts`. */
export interface TrendsManifest {
  generated_at: string;
  /** "<eje>__<ISO3>" for every file that exists on disk. */
  files: string[];
  /** Tuples with no upstream series, carried so the gap is data, not folklore. */
  missing: { parameter: string; iso3: string }[];
}

const MANIFEST_URL = "/data/trends/_index.json";
const fileKey = (param: string, iso3: string) => `${param}__${iso3}`;

async function loadManifest(): Promise<Set<string> | null> {
  try {
    const r = await fetch(MANIFEST_URL);
    if (!r.ok) return null;
    const m = (await r.json()) as TrendsManifest;
    if (!Array.isArray(m.files) || m.files.length === 0) return null;
    return new Set(m.files);
  } catch {
    return null;
  }
}

async function fetchTrend(param: string, iso3: string): Promise<TrendFile | null> {
  try {
    const r = await fetch(`/data/trends/${fileKey(param, iso3)}.json`);
    if (!r.ok) return null;
    return (await r.json()) as TrendFile;
  } catch {
    return null;
  }
}

let BUNDLE: Promise<TrendBundle> | null = null;

/**
 * Every (eje, country) series that exists, fetched once per page load and shared
 * by every caller. Never rejects: a tuple that fails to load is simply absent
 * from the bundle, which every consumer already treats as "no data".
 */
export function loadTrendsBundle(): Promise<TrendBundle> {
  if (BUNDLE) return BUNDLE;
  BUNDLE = (async () => {
    const available = await loadManifest();
    const out: TrendBundle = {};
    const tasks: Promise<void>[] = [];
    for (const param of TREND_PARAM_SLUGS) {
      out[param] = {};
      for (const iso3 of TREND_ISO_ROSTER) {
        // No manifest → ask for everything, exactly as the two old loaders did.
        if (available && !available.has(fileKey(param, iso3))) continue;
        tasks.push(
          fetchTrend(param, iso3).then((f) => {
            if (f) out[param][iso3] = f;
          }),
        );
      }
    }
    await Promise.all(tasks);
    return out;
  })();
  return BUNDLE;
}

/** For tests: drop the cached bundle so the next call re-fetches. */
export function __resetTrendsBundle(): void {
  BUNDLE = null;
}

/** The most recent observation of a series, or null when the series is empty. */
export function latestPoint(file: TrendFile | undefined): TrendPoint | null {
  const s = file?.series;
  if (!s || s.length === 0) return null;
  const last = s[s.length - 1];
  return Number.isFinite(last?.value) ? last : null;
}
