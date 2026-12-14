// Catalog-validated tool-arg guard. Before a corpus tool runs, we reconcile its
// country / parameter arguments against the REAL catalog (geographies.json,
// parameters.json). Models routinely pass a Spanish country name ("Brasil"), a
// lowercase code ("mex"), or an accented pillar name ("educación") where the
// corpus keys on ISO3 + a bare slug — which would otherwise miss the file and
// force a needless "no tenemos ese dato" decline.
//
// Design contract: PURELY CORRECTIVE, NEVER REJECTING. If a value resolves to a
// real catalog entry we rewrite it to the canonical form; if it does not, we
// leave it EXACTLY as-is so the tool's existing validation / graceful "no data"
// path handles it unchanged. The guard can therefore only improve an outcome,
// never regress one — safe to sit on the hot dispatch path.

import type { DataSource } from "./data.js";

interface GeographyRow {
  iso_code: string;
  name_es: string;
  name_en?: string;
  name_pt?: string;
  level: string;
}
interface ParameterRow {
  slug: string;
  name_es: string;
  name_en?: string;
  name_pt?: string;
}

/** lowercase, strip diacritics, collapse separators — for tolerant matching. */
function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/[\s_]+/g, "-");
}

export interface Catalog {
  /** any tolerant key (ISO3, Spanish name) → canonical ISO3 */
  countryTo: Map<string, string>;
  /** any tolerant key (slug, name) → canonical slug */
  paramTo: Map<string, string>;
}

/** Build the resolution maps from the (LRU-cached) catalog JSON. Cheap: 25
 *  countries × 10 parameters. Returns empty maps if the catalog is unavailable,
 *  which makes the guard a no-op rather than a failure. */
export async function loadCatalog(data: DataSource): Promise<Catalog> {
  const [geos, params] = await Promise.all([
    data.readJson<GeographyRow[]>("geographies.json"),
    data.readJson<ParameterRow[]>("parameters.json"),
  ]);
  const countryTo = new Map<string, string>();
  for (const g of geos ?? []) {
    if (g.level !== "country" || !/^[A-Za-z]{3}$/.test(g.iso_code)) continue;
    const iso = g.iso_code.toUpperCase();
    countryTo.set(iso.toLowerCase(), iso);
    // The catalog is trilingual — an EN session says "Brazil", a PT one
    // "Brasil"/"Equador"; resolving only name_es left those filters silently
    // matching nothing (a false absence). All three names map.
    for (const n of [g.name_es, g.name_en, g.name_pt]) if (n) countryTo.set(norm(n), iso);
  }
  // High-frequency English aliases, kept as a backstop should a name column
  // ever drop out of the bake.
  const aliases: Record<string, string> = { brazil: "BRA", mexico: "MEX", peru: "PER", bolivia: "BOL" };
  for (const [k, v] of Object.entries(aliases)) if (countryTo.has(v.toLowerCase())) countryTo.set(k, v);

  const paramTo = new Map<string, string>();
  for (const p of params ?? []) {
    if (!p.slug) continue;
    paramTo.set(norm(p.slug), p.slug);
    for (const n of [p.name_es, p.name_en, p.name_pt]) if (n) paramTo.set(norm(n), p.slug);
  }
  return { countryTo, paramTo };
}

/** Canonical ISO3 for a country arg, or the original string if unresolvable. */
export function fixCountry(cat: Catalog, raw: unknown): unknown {
  if (typeof raw !== "string" || !raw.trim()) return raw;
  const upper = raw.toUpperCase();
  if (cat.countryTo.get(upper.toLowerCase()) === upper) return upper; // already a valid ISO3
  return cat.countryTo.get(norm(raw)) ?? raw;
}

/** Canonical parameter slug for a parameter arg, or the original if unknown. */
export function fixParameter(cat: Catalog, raw: unknown): unknown {
  if (typeof raw !== "string" || !raw.trim()) return raw;
  return cat.paramTo.get(norm(raw)) ?? raw;
}

// Which args each tool draws from the country / parameter catalogs. Tools whose
// arguments are free-text (resolve_metric) or non-catalog entities (get_pilot's
// pilot slug) are absent — deliberately never touched. search_corpus IS
// covered: its `query` is free-text, but its optional `country`/`parameter`
// FILTERS key on ISO3 + bare slug in both search arms, so an unnormalized value
// ("Brazil", "educación") silently filtered out the whole tagged corpus — a
// false absence, worse than no filter at all. get_dataset is covered for the
// SAME reason: its dataset_id/slug/id ADDRESSING is untouched (not in the
// catalogs, so fixCountry/fixParameter pass it through), but its
// country/parameter FILTER args key on ISO3 + bare slug in every index-mode
// matcher — an accented pillar or a country name matched 0 records and shipped
// the mandated "real absence" note for data the corpus holds.
const COUNTRY_ARGS: Record<string, "country" | "countries" | "both"> = {
  search_corpus: "country",
  // get_dataset batches via `countries` AND filters via `country` (see
  // batchCountries in tools-generic.ts) — normalize both shapes.
  get_dataset: "both",
  get_parameter_data: "country",
  get_news: "country",
  find_pilots: "country",
  get_data_health: "country",
  get_discoveries: "country",
  compute: "country",
  recommend_action: "country",
  compare_countries: "countries",
};
const PARAM_TOOLS = new Set([
  "search_corpus",
  "get_dataset",
  "get_parameter_data",
  "compare_countries",
  "get_news",
  "get_regional_pulse",
  "find_pilots",
  "get_data_health",
  "get_discoveries",
  "compute",
]);
// recommend_action keys its pillar on `pillar`, not `parameter`.
const PILLAR_TOOLS = new Set(["recommend_action"]);

/**
 * Best-effort normalization of a tool call's catalog args. Returns a (possibly
 * new) input object with canonical country/parameter values; unresolvable values
 * pass through unchanged. Never throws.
 */
export async function normalizeToolArgs(name: string, input: unknown, data: DataSource): Promise<unknown> {
  if (!input || typeof input !== "object") return input;
  const countryArg = COUNTRY_ARGS[name];
  const wantsParam = PARAM_TOOLS.has(name);
  const wantsPillar = PILLAR_TOOLS.has(name);
  if (!countryArg && !wantsParam && !wantsPillar) return input;

  let cat: Catalog;
  try {
    cat = await loadCatalog(data);
  } catch {
    return input; // catalog unavailable → no-op
  }
  if (cat.countryTo.size === 0 && cat.paramTo.size === 0) return input;

  const args = { ...(input as Record<string, unknown>) };

  if (countryArg === "country" || countryArg === "both") {
    args.country = fixCountry(cat, args.country);
  }
  if ((countryArg === "countries" || countryArg === "both") && Array.isArray(args.countries)) {
    args.countries = args.countries.map((c) => fixCountry(cat, c));
  }
  if (wantsParam) args.parameter = fixParameter(cat, args.parameter);
  if (wantsPillar) args.pillar = fixParameter(cat, args.pillar);

  return args;
}
