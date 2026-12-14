// Lightweight session browsing trail — recent route/country/parameter visits
// that starter questions can use when the current URL lacks a country filter
// but the reader was just looking at one on the same surface.

export interface BrowseSnapshot {
  route: string;
  country?: string;
  parameter?: string;
}

const KEY = "futuros_browse_trail";
const MAX = 12;

function read(): BrowseSnapshot[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as BrowseSnapshot[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(trail: BrowseSnapshot[]) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(trail.slice(0, MAX)));
  } catch {
    /* quota / private mode */
  }
}

/** Record a page visit (deduped: same route+country+parameter moves to front). */
export function pushBrowseTrail(snapshot: BrowseSnapshot): void {
  const key = `${snapshot.route}|${snapshot.country ?? ""}|${snapshot.parameter ?? ""}`;
  const next = [
    snapshot,
    ...read().filter((e) => `${e.route}|${e.country ?? ""}|${e.parameter ?? ""}` !== key),
  ];
  write(next);
}

export function getBrowseTrail(): BrowseSnapshot[] {
  return read();
}

/** Most recent country the reader looked at on this route prefix, if any. */
export function recentCountryOnRoute(route: string, trail = getBrowseTrail()): string | undefined {
  const prefix = route.replace(/\/+$/, "") || "/";
  for (const entry of trail) {
    const r = entry.route.replace(/\/+$/, "") || "/";
    if (!entry.country) continue;
    if (r === prefix || r.startsWith(prefix + "/") || prefix.startsWith(r + "/")) return entry.country;
  }
  return undefined;
}
