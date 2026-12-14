/**
 * dead-links.ts — the registry of URL shapes a provider has RETIRED.
 *
 * WHY THIS EXISTS SEPARATELY FROM A LINK CRAWLER: an HTTP status code does not
 * tell you whether a cited record still exists. Both directions fail, and we
 * have a concrete case of each:
 *
 *   • 200 but DEAD — data.worldbank.org/indicator/CC.EST?locations=BR answers
 *     HTTP 200 with an archived page. The API is the only honest witness:
 *     api.worldbank.org/v2/country/BR/indicator/CC.EST returns message id 175,
 *     "The indicator was not found. It may have been deleted or archived."
 *     ~2,400 cited urls pointed there; no status crawl would have caught it.
 *   • 404 but ALIVE — www.climatewatchdata.org/ghg-emissions?regions=ARG
 *     answers 404 + an empty SPA shell to an automated User-Agent and 200 +
 *     the real page to a browser one, for the identical url.
 *
 * So the build gate is a curated list of *confirmed* dead shapes, not a crawl.
 * `scripts/check-source-links.ts --live` produces the leads; a human confirms
 * one against the provider's authoritative endpoint; the confirmed shape lands
 * here and from then on the build refuses to ship it.
 *
 * Adding an entry: pin the exact shape (not the host), say WHY it is dead and
 * HOW to rewrite it. Both strings are printed to whoever trips the gate.
 */

export interface DeadPattern {
  /** Stable slug, used in the failure output and in tests. */
  id: string;
  /** Global regex matched against raw file text, so it catches a url in any field. */
  pattern: RegExp;
  /** What the provider did, and how it was confirmed. */
  why: string;
  /** The concrete rewrite. */
  fix: string;
}

export const DEAD_URL_PATTERNS: DeadPattern[] = [
  {
    id: "wb-wgi-archived",
    // Confirmed 2026-09-04 against api.worldbank.org for all six codes.
    // Deliberately NOT anchored on `?locations=` — the bare indicator url
    // (used by refresh-meta source_url) is just as dead.
    // The trailing boundary keeps a longer code that merely starts with one of
    // these stems (a hypothetical CC.ESTIMA) from tripping the gate.
    pattern: /data\.worldbank\.org\/indicator\/(?:CC|GE|PV|RL|RQ|VA)\.EST(?![A-Z0-9.])/g,
    why:
      "the six Worldwide Governance Indicators were archived off the World Bank's " +
      "legacy indicator path — the HTML page still answers 200, but the data API " +
      "replies \"The indicator was not found. It may have been deleted or archived.\"",
    fix:
      "use the live GOV_WGI_<CODE> form (source=3), e.g. " +
      "https://data.worldbank.org/indicator/GOV_WGI_CC.EST?locations=BR — " +
      "liveWbIndicatorCode() in src/lib/source-registry.ts does the remap, so every " +
      "url built through the WB url_template or the ingest adapters is already correct",
  },
];

export interface DeadHit {
  pattern: DeadPattern;
  /** Every distinct matched substring, in first-seen order. */
  matches: string[];
}

/**
 * Find every retired url shape in a blob of text. Pure and allocation-light so
 * the build gate can run it over ~11k data files without a measurable cost.
 */
export function findDeadUrls(text: string): DeadHit[] {
  const hits: DeadHit[] = [];
  for (const pattern of DEAD_URL_PATTERNS) {
    // String.match() with a global regex always scans from 0 and ignores
    // lastIndex, so a shared pattern is safe to reuse across calls. Anything
    // switched to .exec()/.test() here WOULD need an explicit lastIndex reset.
    const matches = text.match(pattern.pattern);
    if (matches?.length) hits.push({ pattern, matches });
  }
  return hits;
}
