/**
 * Frontier deep-link helpers — extracted from the source registry.
 * Citation ids follow `<prefix><metric>-<iso3>-<year>` (state/FRONTIER_CITATION_PREFIXES.md).
 */
import { ISO3_TO_ISO2_WB, ISO3_TO_TI_SLUG, parseMultiId } from "../registry/helpers";

// Frontier citation ids follow `<prefix><metric>-<iso3>-<year>` (see
// state/FRONTIER_CITATION_PREFIXES.md), so parseMultiId already recovers the
// geo. These three builders turn that into the SPECIFIC record the figure came
// from: the country-filtered query, the per-country page, or, for a source
// whose finding is global (an audited zero), the exact dataset page. None of
// them may fall back to a provider's bare landing — check-source-links is
// fail-closed and a citation sitting on `url_root` fails the build.

/** English country names, derived from the shared slug map so the two cannot
 *  drift. Sources keyed by free-text country name (ENA, ClinicalTrials.gov)
 *  need this; ISO-keyed sources use ISO3_TO_ISO2_WB instead. */
export const FR_NAME_LOWER = new Set(["and", "of", "the"]);
export const FR_COUNTRY_EN: Record<string, string> = Object.fromEntries(
  Object.entries(ISO3_TO_TI_SLUG).map(([iso3, slug]) => [
    iso3,
    slug
      .split("-")
      .map((w) => (FR_NAME_LOWER.has(w) ? w : w[0].toUpperCase() + w.slice(1)))
      .join(" "),
  ]),
);

/** Per-country deep link built from the id's ISO2/ISO3 (and year when present);
 *  `fallback` is used for regional aggregates and for ids that carry no geo.
 *  Query-API templates MUST append `publication_year` (or the adapter's year
 *  filter) from the citation id so a click lands on the counted set. */
export function frLink(
  build: (iso2: string, iso3: string, year?: number) => string,
  fallback: string,
): (citationId: string) => string {
  return (citationId) => {
    // Ids are minted lower-case, but the spec quotes upper-case ISO3
    // (`iaea-cnpp-ARG-2025`) and parseMultiId only matches lower-case, so
    // normalise first or the geo silently drops to the fallback.
    const { iso3, year } = parseMultiId(citationId.toLowerCase());
    const iso2 = iso3 ? ISO3_TO_ISO2_WB[iso3] : undefined;
    return iso3 && iso2 ? build(iso2, iso3, year) : fallback;
  };
}

/** Same, for sources whose country key is the English country name. */
export function frName(
  build: (name: string, iso3: string, year?: number) => string,
  fallback: string,
): (citationId: string) => string {
  return (citationId) => {
    const { iso3, year } = parseMultiId(citationId.toLowerCase());
    const name = iso3 ? FR_COUNTRY_EN[iso3] : undefined;
    return iso3 && name ? build(name, iso3, year) : fallback;
  };
}

/** OpenAlex `publication_year` clause — omitted only when the id has no year. */
export function oaYear(year?: number): string {
  return typeof year === "number" && Number.isFinite(year) ? `,publication_year:${year}` : "";
}

/** Topic ids pinned by the semiconductor adapter (scripts/sources/frontier/semiconductors.ts). */
export const OA_SEMI_TOPICS =
  "T10472|T10022|T10099|T10361|T10558|T14117";

/** Topic ids pinned by the frontier-AI adapter (scripts/sources/frontier/research-energy.ts). */
export const OA_FRONTIER_AI_TOPICS =
  "T10036|T12026|T11636|T10653|T10191";

/** Global-only sources: the finding is the whole dataset (usually an audited
 *  zero for the region), so every citation resolves to that dataset's own page,
 *  which is one level below the provider's landing. */
export function frFixed(url: string): () => string {
  return () => url;
}

