/**
 * preserve-citations.ts — which citation ids the World Bank refresher must
 * keep when it rebuilds a parameter-cache cell.
 *
 * The refresher used to hard-code a dozen prefixes (`who-`, `uis-`, …). Every
 * source-gap wave after that (D, E, F) minted new prefixes that fell off the
 * list, so the next `refresh-from-live-apis` run silently dropped those
 * citations. The generic rule: keep (1) the pipeline-owned curated prefixes
 * and (2) every prefix registered in `GAP_PREFIX_RULES`. Adding a wave-F
 * source is then enough — no edit of the refresher.
 */
import { GAP_PREFIX_RULES } from "../../src/lib/gap-sources";

/** Prefixes the bake / narrative pipeline owns, plus the original multisource
 *  layer that pre-dates the gap-wave prefix table. */
const LEGACY_PRESERVE_PREFIXES = [
  "gov-",
  "event-",
  "corr-",
  "oecd-bench",
  "frontier-",
  "who-",
  "uis-",
  "openalex-",
  "climatewatch-",
  "unsdg-",
  "unhcr-",
  "owid-",
  "github-",
  "imf-",
] as const;

export function shouldPreserveCitation(id: string | undefined | null): boolean {
  if (!id) return false;
  const lower = id.toLowerCase();
  for (const p of LEGACY_PRESERVE_PREFIXES) {
    if (lower.startsWith(p)) return true;
  }
  for (const [pfx] of GAP_PREFIX_RULES) {
    if (lower.startsWith(pfx)) return true;
  }
  return false;
}

export { LEGACY_PRESERVE_PREFIXES };
