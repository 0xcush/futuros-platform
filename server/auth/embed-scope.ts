// Which paths an embed token may touch. Dependency-free on purpose:
// the login wall (middleware bundle) and the token store both import it.
//
// Two kinds of path:
//   • the /embed/<kind> pages, gated by the token's scope list;
//   • the corpus files those pages fetch. NOT "/data/*": an embed token is a
//     credential handed to third-party sites, so it must not read the whole
//     ~12k-file corpus. The data allowlist below is derived from what the
//     embedded views actually request:
//       - src/lib/api.ts fetchParameter()      → /data/parameter-cache/<slug>__<geo>.json
//       - src/lib/metrics.ts loadMetricsRegistry() → /data/metrics/registry.json
//     embed-scope.test.ts greps those two sources, so a change there fails the
//     test until this list follows.

export const EMBED_ROUTES = ["/embed/stat", "/embed/chart", "/embed/board"] as const;
export type EmbedRoute = (typeof EMBED_ROUTES)[number];

/** Exact data files (or one-segment patterns) a valid embed token may read. */
export const EMBED_DATA_PATTERNS: readonly RegExp[] = [
  /^\/data\/parameter-cache\/[A-Za-z0-9_-]+__[A-Za-z0-9-]+\.json$/,
  /^\/data\/metrics\/registry\.json$/,
];

export function normalizeEmbedPath(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

export function isEmbedDataPath(pathname: string): boolean {
  const p = normalizeEmbedPath(pathname);
  return EMBED_DATA_PATTERNS.some((re) => re.test(p));
}

/** "/embed/stat/anything" → "/embed/stat"; null when not a known embed route. */
export function embedRouteOf(pathname: string): EmbedRoute | null {
  const p = normalizeEmbedPath(pathname);
  for (const r of EMBED_ROUTES) if (p === r || p.startsWith(`${r}/`)) return r;
  return null;
}

/** A board mounts stat and chart children with the same token, so a board
 *  scope implies both (a board-only token would otherwise render an empty grid). */
export function expandScope(scope: readonly string[]): string[] {
  const out = new Set(scope);
  if (out.has("/embed/board")) {
    out.add("/embed/stat");
    out.add("/embed/chart");
  }
  return [...out];
}

export function normalizeScope(input: unknown): string[] | null {
  if (input === undefined || input === null) return [...EMBED_ROUTES];
  if (!Array.isArray(input)) return null;
  const out: string[] = [];
  for (const v of input) {
    if (typeof v !== "string" || !(EMBED_ROUTES as readonly string[]).includes(v)) return null;
    if (!out.includes(v)) out.push(v);
  }
  return out.length ? out : null;
}

/** Does a token with `scope` reach `pathname`? Data files are open to any
 *  valid token, but only the allowlisted ones. */
export function scopeAllows(scope: readonly string[], pathname: string): boolean {
  if (pathname.startsWith("/data/")) return isEmbedDataPath(pathname);
  const route = embedRouteOf(pathname);
  return route !== null && expandScope(scope).includes(route);
}
