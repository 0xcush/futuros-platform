import type { PilotArchetype, PilotTemplate } from "@/types/pilot";
import { sanitizeArchetype } from "./pilot-validate";

/**
 * Archetype loader + cache. Pilot detail pages call loadArchetype(template)
 * to fetch the matching /data/pilot-archetypes/<slug>.json. ~55 archetypes
 * cover the 335 per-country pilots; one fetch is cached and shared across
 * all variants of the same archetype.
 *
 * Lookup order:
 *  1. template.archetype field (explicit reference)
 *  2. inferArchetypeSlug(template.slug) (filename heuristic)
 *  3. null — caller renders without archetype sections
 */

const CACHE = new Map<string, Promise<PilotArchetype | null>>();

export function archetypeRef(template: PilotTemplate): string | null {
  if (template.archetype) return template.archetype;
  return inferArchetypeSlug(template.slug);
}

export function loadArchetype(template: PilotTemplate): Promise<PilotArchetype | null> {
  const ref = archetypeRef(template);
  if (!ref) return Promise.resolve(null);
  const cached = CACHE.get(ref);
  if (cached) return cached;
  const fetched = fetch(`/data/pilot-archetypes/${ref}.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((raw) => (raw ? sanitizeArchetype(raw) : null))
    .catch(() => null);
  CACHE.set(ref, fetched);
  return fetched;
}

/**
 * Filename heuristic — most country-variant slugs look like
 * `<archetype>-<iso3>-<suffix>` (e.g. ai-tutor-chl-eeduc) or
 * `<archetype>-<iso3>-flagship-e`. Strip the trailing ISO3 + optional tag.
 *
 * Standalone slugs without an ISO3 token are treated as their own archetype.
 */
export function inferArchetypeSlug(pilotSlug: string): string | null {
  if (!pilotSlug) return null;
  const parts = pilotSlug.split("-");
  if (parts.length < 2) return pilotSlug;
  // Drop trailing "flagship-e" or similar two-token suffixes after an ISO3.
  for (let cut = parts.length - 1; cut >= 1; cut--) {
    if (looksLikeIso3(parts[cut])) {
      const head = parts.slice(0, cut).join("-");
      return head || null;
    }
  }
  return pilotSlug;
}

const ISO3_PAT = /^[a-z]{3}$/;
function looksLikeIso3(token: string): boolean {
  if (!ISO3_PAT.test(token)) return false;
  // Common false-positive tokens that look like ISO3 but aren't.
  if (token === "ifi" || token === "pyq" || token === "esc") return false;
  return true;
}

/** Test helper — exposes the cache for unit tests. */
export function __resetArchetypeCache() {
  CACHE.clear();
}
