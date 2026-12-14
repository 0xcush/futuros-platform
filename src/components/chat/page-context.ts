// Resolves the chat's page context from the URL, atlas selection, and search
// params. The last selected country TRAVELS with the visitor: someone who picks
// BRA on the atlas and then opens chat from /, /governance/* or /mercados is
// still asking about Brazil (country_select→chat_submit was the funnel step
// that dropped it). Only an explicit country, or an explicit region-wide pick,
// in the path/search outranks that selection. The open parameter card stays
// atlas-scoped: it names transient UI state, not a topic the visitor chose.

import type { ChatPageContext } from "@server/chat/types";
import { countryByIso } from "@/data/geographies";
import { atlasIsoFromPath, isAtlasPath } from "@/lib/atlas-route";

const ISO3 = /^[A-Z]{3}$/;

/** ISO3 embedded in a pathname (`/atlas/BRA`, `/mercados/mex`, …). */
export function isoFromPath(pathname: string): string | undefined {
  const atlas = atlasIsoFromPath(pathname);
  if (atlas) return atlas;
  const mercados = /^\/mercados\/([^/]+)\/?$/i.exec(pathname);
  if (mercados) {
    let raw: string;
    try {
      raw = decodeURIComponent(mercados[1]);
    } catch {
      return undefined;
    }
    const iso = raw.trim().toUpperCase();
    return countryByIso(iso) ? iso : undefined;
  }
  return undefined;
}

/** Country filter carried in `?c=ISO3` on a handful of surfaces (sala, briefing…). */
export function countryFromSearch(search: Record<string, unknown>): string | undefined {
  const c = search.c;
  if (typeof c !== "string" || !c.trim()) return undefined;
  const iso = c.trim().toUpperCase();
  if (!ISO3.test(iso)) return undefined;
  return countryByIso(iso) ? iso : undefined;
}

export interface PageContextInput {
  pathname: string;
  search: Record<string, unknown>;
  atlasCountry: string | null;
  atlasParameter: string | null;
}

/** The context the assistant and starter questions should see. */
export function resolvePageContext(input: PageContextInput): ChatPageContext {
  const { pathname, search, atlasCountry, atlasParameter } = input;
  const onAtlas = isAtlasPath(pathname);
  const pathCountry = isoFromPath(pathname);
  const searchCountry = countryFromSearch(search);
  // `?c=LATAM` (sala's "Toda la región") is an explicit region-wide pick: the
  // visitor chose the whole region, so the country fallback must stand down.
  const regionWide = typeof search.c === "string" && search.c.trim().toUpperCase() === "LATAM";

  let country = pathCountry ?? searchCountry;
  if (!country && !regionWide && atlasCountry) country = atlasCountry;

  let parameter: string | undefined;
  if (onAtlas && atlasParameter) parameter = atlasParameter;

  return { route: pathname, country, parameter };
}
