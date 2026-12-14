import { countryByIso } from "@/data/geographies";

/**
 * The atlas country route — `/atlas/<ISO3>`.
 *
 * Before this existed, selecting a country mutated the zustand store and wrote
 * the ISO into `?country=` with a raw `history.replaceState`. That produced zero
 * history entries, so Back left /atlas entirely instead of returning to the
 * region view, and no URL ever *was* the country's page.
 *
 * The country now lives in the PATH and the router owns it. `?state=` and
 * `?parameter=` stay in the query: they are selections *within* a country page,
 * not pages of their own.
 *
 * Both helpers are pure so the routing rule can be tested without a router.
 */

/**
 * ISO3 carried by an `/atlas/<iso>` pathname, normalized to upper case.
 *
 * Returns null for `/atlas`, for any other route, and for an ISO3 outside the
 * covered roster — an unknown code must fall back to the region view rather
 * than render an empty country pane.
 */
export function atlasIsoFromPath(pathname: string): string | null {
  const m = /^\/atlas\/([^/]+)\/?$/.exec(pathname);
  if (!m) return null;
  let raw: string;
  try {
    raw = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  const iso = raw.trim().toUpperCase();
  return countryByIso(iso) ? iso : null;
}

/** Canonical atlas pathname for a selection (null ISO3 → the region view). */
export function atlasPathFor(iso3: string | null): string {
  if (!iso3) return "/atlas";
  const iso = iso3.trim().toUpperCase();
  return countryByIso(iso) ? `/atlas/${iso}` : "/atlas";
}

/** True for /atlas and every page under it. */
export function isAtlasPath(pathname: string): boolean {
  return pathname === "/atlas" || pathname.startsWith("/atlas/");
}
