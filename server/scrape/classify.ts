// Request classification for scrape observation — pure functions, no I/O.
//
// The middleware (repo-root middleware.ts) calls these on every matched request
// and MUST stay cheap: string checks only, no allocation-heavy work, never
// throws. Everything here is also directly unit-tested under bun:test.
//
// Path taxonomy mirrors how the site is actually served (see the inventory in
// server/scrape/README.md):
//   • Every app route returns the same /spa.html shell, so a real human fetches
//     a "page" from the server roughly ONCE per session — client-side routing
//     handles the rest. Many distinct page paths from one IP is therefore a
//     strong scraper signal on this site specifically.
//   • The SPA reads /data/** heavily (trends bundle: ~242 distinct files from
//     one view; StaleWhileRevalidate service worker re-fetches them) and takes
//     exactly two files from /api/v1/** (index.json, sdg-crosswalk.json) — it
//     never enumerates the observation/signal grid. Enumerating that grid is a
//     machine, by construction.

import type { UaClass } from "./known-agents.js";

export type PathClass =
  | "page" // an app route / prerendered HTML page
  | "api_v1" // static open-data API files under /api/v1/** (+ /data.json DCAT)
  | "bulk" // the monolithic dumps (observations.csv/sdmx, xlsx, citations.*)
  | "data" // corpus JSON under /data/** (also read by the SPA itself)
  | "feeds" // RSS/Atom under /feeds/**
  | "mcp" // POST /api/mcp
  | "tripwire" // the robots.txt-only trap path — nothing legitimate links to it
  | "skip"; // assets, other /api functions, anything we deliberately don't count

/** The robots.txt-disallowed trap prefix. Its ONLY mention anywhere is
 *  public/robots.txt — reaching it means the client read robots.txt and went
 *  where it was told not to. Keep in sync with public/robots.txt. */
export const TRIPWIRE_PREFIX = "/datos-internos";

const BULK_FILES = new Set([
  "/api/v1/observations.csv",
  "/api/v1/observations.sdmx.csv",
  "/api/v1/futuros-data.xlsx",
  "/api/v1/citations.json",
  "/api/v1/citations.csv",
]);

/** Path prefixes that are pure static assets — never counted even if the
 *  middleware matcher lets one through (defense in depth vs matcher drift).
 *  /atlas/ is deliberately NOT here: /atlas/$iso country pages are real app
 *  routes, and the atlas asset files all carry extensions (caught below). */
const ASSET_PREFIXES = ["/assets/", "/geo/", "/personas/img/", "/icons/", "/vendor/"];

/** Classify a URL pathname. Pure; never throws. */
export function classifyPath(pathname: string): PathClass {
  const p = pathname || "/";
  // Boundary-respecting, NOT a bare prefix match: the tripwire is the one class
  // the middleware answers with a hard 404, so a bare startsWith would silently
  // black-hole any future route that merely begins with the same string
  // (/datos-internacionales, /datos-internos-abiertos…). That is a self-inflicted
  // outage shipped by an unrelated route addition, discovered in production.
  if (p === TRIPWIRE_PREFIX || p.startsWith(`${TRIPWIRE_PREFIX}/`)) return "tripwire";
  if (BULK_FILES.has(p)) return "bulk";
  if (p.startsWith("/api/v1/") || p === "/data.json") return "api_v1";
  if (p === "/api/mcp") return "mcp";
  if (p.startsWith("/api/")) return "skip"; // other functions carry their own limits
  if (p.startsWith("/data/")) return "data";
  if (p.startsWith("/feeds/")) return "feeds";
  for (const pre of ASSET_PREFIXES) if (p.startsWith(pre)) return "skip";
  // Anything with a file extension is an asset (sw.js, manifest, images, the
  // prerendered *.html decks…) — app routes are extensionless by convention.
  if (/\.[^/]+$/.test(p)) return "skip";
  return "page";
}

/** Lightweight header heuristics for self-evident automation. Conservative on
 *  purpose: each reason alone is common in privacy tooling, so these reasons
 *  are carried only as properties on events fired by other flags — they NEVER
 *  alert and NEVER block on their own. */
export function headerFingerprint(
  headers: { get(name: string): string | null },
  uaCls: UaClass,
  ua: string | null,
): string[] {
  const reasons: string[] = [];
  if (uaCls !== "browser") return reasons; // only meaningful when the UA claims to be human
  const low = (ua ?? "").toLowerCase();
  if (!headers.get("accept-language")) reasons.push("no_accept_language");
  // Every Chromium ≥ 80 sends Sec-Fetch-* on real navigations; a "Chrome" UA
  // without them is a non-browser HTTP stack wearing a browser suit.
  if (low.includes("chrome/") && !headers.get("sec-fetch-mode")) reasons.push("no_sec_fetch");
  return reasons;
}
