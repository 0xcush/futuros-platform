// Titled route misses. `/atlas/{ISO3}` for an unknown code falls back to the
// region view (atlasIsoFromPath returns null) — that used to look like a
// successful $pageview titled "Atlas". `route_error` makes the miss countable.

import { atlasIsoFromPath } from "./atlas-route";

export function unknownAtlasIso(pathname: string): string | null {
  const m = /^\/atlas\/([^/]+)\/?$/.exec(pathname);
  if (!m) return null;
  if (atlasIsoFromPath(pathname)) return null;
  try {
    return decodeURIComponent(m[1]).trim().toUpperCase() || null;
  } catch {
    return m[1].trim().toUpperCase() || null;
  }
}
