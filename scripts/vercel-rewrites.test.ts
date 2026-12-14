// The SPA-fallback rewrite in vercel.json decides, for every URL that reaches
// the CDN, whether it is served as a static file or handed to the SPA shell.
// Getting it wrong is invisible in dev (Vite serves the shell for everything)
// and invisible to client-side navigation (no request leaves the browser) —
// it only shows up as a hard 404 on a direct load, a refresh, or a shared
// link. `/atlas/<ISO3>` shipped that way: the rule excluded the whole `/atlas/`
// prefix to protect the atlas asset files, and took the country route with it.
//
// These tests pin both halves against the real filesystem, so neither half can
// regress: every app route reaches the shell, and every file that actually
// exists under public/ is still served as a file.
//
// The `headers` block is pinned here too, because the two halves are one
// decision. `/atlas/(.*)` was written to mark the atlas ASSET files
// (`shapes.js`, `adm1-shapes/*.json`) `immutable` for a day - but the rewrite
// above hands `/atlas/<ISO3>` to the SPA shell, and that shell matched the same
// pattern. Production served the app shell for `/atlas/PAN` as
// `public, max-age=86400, immutable`: byte-identical ETag to `/atlas`, but
// pinned in every browser cache for 24h and, because `immutable`, not
// revalidated even on an explicit reload. After the next deploy that shell asks
// for `/assets/*` chunks the new build no longer has, and the reader gets
// `route_error kind=render_error` on a URL that still answers HTTP 200 - a
// crash a refresh cannot clear. Hence the invariant below: whatever reaches the
// shell must never be cached as an immutable asset.

import { test, expect } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;

type Rewrite = { source: string; destination: string };

type HeaderRule = { source: string; headers: { key: string; value: string }[] };

const vercel = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")) as {
  rewrites: Rewrite[];
  headers: HeaderRule[];
};

/** The catch-all rule that hands an app route to the SPA shell. */
function spaFallback(): Rewrite {
  const rule = vercel.rewrites.find((r) => r.destination === "/spa.html");
  if (!rule) throw new Error("SPA-fallback rewrite missing from vercel.json");
  return rule;
}

/** Does `pathname` get rewritten to the SPA shell? Vercel anchors `source`
 *  patterns at both ends, so anchor them here too. */
function rewritesToShell(pathname: string): boolean {
  return new RegExp(`^${spaFallback().source}$`).test(pathname);
}

/** The Cache-Control `pathname` ends up with. Vercel applies EVERY matching
 *  `headers` rule in order, so a later rule wins for a key an earlier one set. */
function cacheControlFor(pathname: string): string | undefined {
  let value: string | undefined;
  for (const rule of vercel.headers) {
    if (!new RegExp(`^${rule.source}$`).test(pathname)) continue;
    for (const h of rule.headers) {
      if (h.key.toLowerCase() === "cache-control") value = h.value;
    }
  }
  return value;
}

/** Every file under public/<dir>, as the URL path it is served at. */
function servedPaths(dir: string): string[] {
  const base = join(ROOT, "public", dir);
  const out: string[] = [];
  const walk = (d: string) => {
    for (const entry of readdirSync(d)) {
      const full = join(d, entry);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(`/${dir}/${relative(base, full)}`);
    }
  };
  walk(base);
  return out;
}

// App routes — extensionless paths the router owns. A direct load of any of
// these must reach the shell, or the user gets a 404 from the CDN.
const APP_ROUTES = [
  "/atlas",
  "/atlas/MEX",
  "/atlas/ARG",
  "/atlas/BRA",
  "/mercados/MEX",
  "/casos/algun-caso",
  "/biblioteca",
  "/biblioteca/angulo-cuidados-productividad",
  "/pulso",
  "/governance/regulacion",
  "/deck",
  "/investigacion",
  "/investigacion/biblioteca",
];

test.each(APP_ROUTES)("app route %s is served the SPA shell", (route) => {
  expect(rewritesToShell(route)).toBe(true);
});

// The counterweight: real files must never be swallowed by the fallback.
// Derived from the filesystem, so adding an extensionless file under one of
// these directories fails here instead of 404-ing (or shell-ing) in production.
test.each(["atlas", "geo"])("every real file under public/%s stays a file", (dir) => {
  const paths = servedPaths(dir);
  expect(paths.length).toBeGreaterThan(0);
  const swallowed = paths.filter(rewritesToShell);
  expect(swallowed).toEqual([]);
});

test("asset and API prefixes are never handed to the shell", () => {
  for (const p of [
    "/assets/index-abc123.js",
    "/data/parameters.json",
    "/api/chat",
    "/api/v1/index.json",
    "/roles/cto",
    "/o",
    "/o/550e8400-e29b-41d4-a716-446655440000",
    "/atlas/shapes.js",
    "/atlas/adm1-shapes/MEX.json",
    "/research/angulo-cuidados-productividad.json",
    "/investigacion/index.json",
  ]) {
    expect(rewritesToShell(p)).toBe(false);
  }
});

test("/investigacion is a noindex SPA route; its data files stay files", () => {
  expect(rewritesToShell("/investigacion")).toBe(true);
  expect(rewritesToShell("/investigacion/biblioteca")).toBe(true);
  expect(rewritesToShell("/investigacion/index.json")).toBe(false);
  const robots = (p: string) =>
    vercel.headers
      .filter((r) => new RegExp(`^${r.source}$`).test(p))
      .flatMap((r) => r.headers)
      .filter((h) => h.key === "X-Robots-Tag")
      .map((h) => h.value);
  expect(robots("/investigacion")).toEqual(["noindex, nofollow"]);
  expect(robots("/investigacion/")).toEqual(["noindex, nofollow"]);
});

test("outreach hop /o/:token rewrites to the server function, not the SPA", () => {
  const rule = vercel.rewrites.find((r) => r.source === "/o/:token");
  expect(rule).toEqual({ source: "/o/:token", destination: "/api/o?token=:token" });
  // Neighboring product routes still reach the shell (`/ontologia` must not
  // be swallowed by the `/o` exclusion).
  expect(rewritesToShell("/ontologia")).toBe(true);
});

// ── Cache-Control: the shell is never an immutable asset ───────────────────
//
// The regression this pins is the one described at the top of the file: an
// asset cache rule that also matched an app route, so the SPA shell for
// `/atlas/<ISO3>` was served `immutable` for 24h and a stale one could not be
// refreshed away.

test.each(APP_ROUTES)("app route %s is not cached as an immutable asset", (route) => {
  // Sanity: these are the routes that get the shell, so this test and the
  // rewrite test above are talking about the same URLs.
  expect(rewritesToShell(route)).toBe(true);
  const cc = cacheControlFor(route) ?? "";
  expect(cc).not.toContain("immutable");
  expect(cc).not.toMatch(/max-age=(?!0\b)\d+/);
});

test.each(["atlas", "geo"])("every real file under public/%s stays immutably cached", (dir) => {
  const paths = servedPaths(dir);
  expect(paths.length).toBeGreaterThan(0);
  const uncached = paths.filter((p) => !(cacheControlFor(p) ?? "").includes("immutable"));
  expect(uncached).toEqual([]);
});

// The exact production pairing that broke: same shell, two cache policies.
test("/atlas/PAN and /atlas share a cache policy; /atlas/shapes.js does not", () => {
  expect(cacheControlFor("/atlas/PAN")).toBe(cacheControlFor("/atlas"));
  expect(cacheControlFor("/atlas/shapes.js")).toContain("immutable");
  expect(cacheControlFor("/atlas/adm1-shapes/PAN.json")).toContain("immutable");
});

// ---------------------------------------------------------------------------
// The same contract, on the OTHER edge config.
//
// `Caddyfile` is the sovereign-mirror deploy, and `docs/dev/self-hosting.md`
// parity-locks the two ("edit one of the two files and you edit the other") —
// but nothing enforced that, so the atlas bug shipped in BOTH. Caddy's `path`
// matcher treats a trailing `*` as a prefix match that crosses `/`, so
// `path /atlas/*` also caught the `/spa.html` shell that `try_files` serves for
// `/atlas/<ISO3>`, marking the app shell `immutable` for a self-hoster exactly
// as `/atlas/(.*)` did on Vercel. Fixing only the Vercel side would have left
// the mirror broken and made the parity claim in the docs false.

const caddyfile = readFileSync(join(ROOT, "Caddyfile"), "utf8");

/** Caddy's `path` matcher, for the subset this Caddyfile uses: a trailing `*`
 *  is a prefix match that DOES cross `/`; anything else is an exact,
 *  case-insensitive compare. A mid-pattern `*` does not cross `/` (so
 *  `/atlas/*.json` would miss `/atlas/adm1-shapes/MEX.json`) — that asymmetry
 *  is why the atlas rule uses `path_regexp` instead, and rather than model it
 *  wrongly here we refuse to guess. */
function caddyPathGlob(glob: string, pathname: string): boolean {
  const g = glob.toLowerCase();
  const p = pathname.toLowerCase();
  if (g.slice(0, -1).includes("*")) {
    throw new Error(`Caddyfile: mid-pattern '*' in "${glob}" is not modelled by this test`);
  }
  return g.endsWith("*") ? p.startsWith(g.slice(0, -1)) : p === g;
}

/** The Cache-Control a path ends up with under the Caddyfile. Parses the named
 *  matchers (`@x path …` / `@x path_regexp …`) and the `header @x Cache-Control`
 *  lines that reference them; later rules win, as in `cacheControlFor`. */
function caddyCacheControlFor(pathname: string): string | undefined {
  const lines = caddyfile.split("\n").map((l) => l.trim()).filter((l) => !l.startsWith("#"));
  const matchers = new Map<string, (p: string) => boolean>();
  for (const line of lines) {
    const glob = /^@(\w+)\s+path\s+(.+)$/.exec(line);
    if (glob) {
      const globs = glob[2].trim().split(/\s+/);
      matchers.set(glob[1], (p) => globs.some((g) => caddyPathGlob(g, p)));
      continue;
    }
    const rx = /^@(\w+)\s+path_regexp\s+(\S+)$/.exec(line);
    if (rx) matchers.set(rx[1], (p) => new RegExp(rx[2]).test(p));
  }
  let value: string | undefined;
  for (const line of lines) {
    const h = /^header\s+@(\w+)\s+Cache-Control\s+"([^"]+)"$/.exec(line);
    if (!h) continue;
    const match = matchers.get(h[1]);
    if (!match) throw new Error(`Caddyfile: header references undefined matcher @${h[1]}`);
    if (match(pathname)) value = h[2];
  }
  return value;
}

test("the Caddyfile actually declares a cache policy this test can read", () => {
  // Guards the parser: if the Caddyfile is restructured so nothing parses, the
  // assertions below would all pass vacuously on `undefined`.
  expect(caddyCacheControlFor("/assets/index-abc123.js")).toContain("immutable");
  expect(caddyCacheControlFor("/atlas/shapes.js")).toContain("immutable");
});

test.each(APP_ROUTES)("self-host: app route %s is not cached as an immutable asset", (route) => {
  const cc = caddyCacheControlFor(route) ?? "";
  expect(cc).not.toContain("immutable");
  expect(cc).not.toMatch(/max-age=(?!0\b)\d+/);
});

test.each(["atlas", "geo"])("self-host: every real file under public/%s stays immutably cached", (dir) => {
  const paths = servedPaths(dir);
  expect(paths.length).toBeGreaterThan(0);
  const uncached = paths.filter((p) => !(caddyCacheControlFor(p) ?? "").includes("immutable"));
  expect(uncached).toEqual([]);
});

// The parity the docs promise, asserted rather than asserted-about: for every
// atlas/geo URL and every app route, both edge configs must agree on whether it
// is an immutable asset. This is what fails if someone fixes one file only.
test("Vercel and the self-host agree on what is an immutable asset", () => {
  const paths = [...APP_ROUTES, ...servedPaths("atlas"), ...servedPaths("geo")];
  const disagree = paths.filter(
    (p) =>
      (cacheControlFor(p) ?? "").includes("immutable") !==
      (caddyCacheControlFor(p) ?? "").includes("immutable"),
  );
  expect(disagree).toEqual([]);
});
