// Scrape / AI-copy observation — Vercel Routing Middleware (repo root).
//
// WHY A MIDDLEWARE: the harvestable surface of futuros.xyz is overwhelmingly
// static — /api/v1 (800 baked files incl. the 90 MB observations.csv), /data
// (~11.7k corpus files), /feeds — all served straight from the CDN without ever
// touching a serverless function, so the per-function guards in api/*.ts cannot
// see a scrape. Routing Middleware is the one Vercel hook that runs BEFORE the
// CDN cache on every matched request, static files included
// (https://vercel.com/docs/routing-middleware — works with any framework; this
// project is Vite, file convention: middleware.ts at repo root). Runtime is
// Node (`config.runtime = "nodejs"`): the wall imports server/access/keys via
// machine-credentials, which needs `node:crypto` — unsupported on the deprecated
// Edge middleware runtime.
//
// WHAT IT DOES: observe and flag, NOTHING else. It never blocks, never slows a
// response (all stateful work runs in context.waitUntil, after the routing
// decision), and fails open: any unhandled error in middleware would 500 the
// whole site (MIDDLEWARE_INVOCATION_FAILED), so every path out of this function
// is wrapped and returns `undefined` (= continue to the route) on trouble. The
// single behavioral exception: the robots.txt trap path returns a plain 404,
// which is also the correct response for a path that does not exist (the SPA
// rewrite would otherwise 200 the app shell for it).
//
// Detection logic lives in server/scrape/* (pure, unit-tested); this file is
// only the wiring. Operator guide: server/scrape/README.md. Kill switch:
// SCRAPE_OBS_DISABLED=1.
//
// This file has a SECOND responsibility with the OPPOSITE
// posture — the login wall (server/auth/wall.ts). Observation stays
// fail-open; the wall is fail-closed. They are sequenced, not merged: observation
// runs first (its waitUntil work is scheduled synchronously, its tripwire 404 still
// wins), then the wall decides 302 / 401 / continue. SCRAPE_OBS_DISABLED=1 turns
// off only observation; AUTH_WALL_DISABLED=1 turns off only the wall.

import { clientIp } from "./server/http/client-ip.js";
import { classifyUa, isNotableUaClass } from "./server/scrape/known-agents.js";
import { classifyPath, headerFingerprint, type PathClass } from "./server/scrape/classify.js";
import { isInternalFetch } from "./server/scrape/internal.js";
import { scrapeStore, type RecordInput, type CounterKind } from "./server/scrape/store.js";
import { evaluateFlags, readThresholds } from "./server/scrape/signals.js";
import {
  alertFlag,
  captureFlag,
  hashIp,
  shouldDeliver,
  takeAlertBudget,
  type ScrapeEvent,
} from "./server/scrape/emit.js";
import { authWall } from "./server/auth/wall.js";

/** Structural subset of @vercel/functions' RequestContext — a dependency-free
 *  type for the documented second middleware parameter. */
interface MiddlewareContext {
  waitUntil?: (promise: Promise<unknown>) => void;
}

export const config = {
  // Node runtime (Fluid Compute): required so the wall can import
  // server/access/keys → node:crypto. Edge middleware rejects that module.
  runtime: "nodejs",
  // Explicit entries for the machine surfaces, every /api function (the wall must
  // see them all; /api/auth/* is allowlisted inside the wall), the corpus trees
  // (including extension-bearing static data that the catch-all would otherwise
  // skip), plus one page-route catch-all that excludes shell asset prefixes and
  // any remaining path with a file extension. classifyPath() re-checks all of
  // this for observation (defense vs matcher drift) and isWallPublicPath() does
  // so for the wall. /atlas/ stays matchable: /atlas/$iso country pages are real
  // app routes and the atlas asset files are covered by the explicit /atlas entry.
  matcher: [
    "/api/v1/:path*",
    "/api/mcp",
    "/api/:path*",
    "/data/:path*",
    "/data.json",
    "/feeds/:path*",
    "/research/:path*",
    "/investigacion/:path*",
    "/geo/:path*",
    "/personas/:path*",
    "/atlas/:path*",
    "/presentation.html",
    "/datos-internos/:path*",
    "/((?!api/|assets/|fonts/|icons/|og/|vendor/|.*\\..*).*)",
  ],
};

const WINDOW_MS_DEFAULT = 10 * 60 * 1000;

function windowMs(env: Record<string, string | undefined>): number {
  const n = Number.parseInt(env.SCRAPE_WINDOW_MS ?? "", 10);
  return Number.isFinite(n) && n >= 1000 ? n : WINDOW_MS_DEFAULT;
}

function alertTtlSec(env: Record<string, string | undefined>): number {
  const n = Number.parseInt(env.SCRAPE_ALERT_TTL_SEC ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : 6 * 60 * 60;
}

/** Which method is worth counting for a given path class? Preflights and
 *  write-method probes are noise for a read-only harvest detector. */
function countableMethod(method: string, pathCls: PathClass): boolean {
  if (pathCls === "mcp") return method === "POST";
  return method === "GET" || method === "HEAD";
}

export default async function middleware(
  request: Request,
  context?: MiddlewareContext,
): Promise<Response | undefined> {
  const env = process.env as Record<string, string | undefined>;
  const observed = observeScrape(request, context, env);
  if (observed) return observed; // the tripwire 404
  const shell = investigacionShellRewrite(request);
  if (shell) return shell;
  return authWall(request, env);
}

/** /investigacion is the public Institute landing (an SPA route), but
 *  public/investigacion/index.json makes Vercel's filesystem serve that file as
 *  the directory index before the spa.html rewrite runs, which skipped the page
 *  and exposed the walled library index. Routing middleware runs first, so it
 *  rewrites exactly that path to the shell. Every other /investigacion/* path
 *  still goes through the wall. The target is the Institute's own copy of the
 *  shell (scripts/prerender-instituto.mjs), so link previews show its card. */
export function investigacionShellRewrite(request: Request): Response | undefined {
  let pathname: string;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return undefined;
  }
  if (pathname !== "/investigacion" && pathname !== "/investigacion/") return undefined;
  if (request.method !== "GET" && request.method !== "HEAD") return undefined;
  return new Response(null, {
    headers: {
      "x-middleware-rewrite": new URL("/shells/investigacion.html", request.url).toString(),
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

/** The pre-PR-B middleware body, verbatim: observe and flag, fail open. */
function observeScrape(
  request: Request,
  context: MiddlewareContext | undefined,
  env: Record<string, string | undefined>,
): Response | undefined {
  try {
    if (env.SCRAPE_OBS_DISABLED === "1") return undefined;

    const pathname = new URL(request.url).pathname;
    const pathCls = classifyPath(pathname);
    if (pathCls === "skip") return undefined;
    // The tripwire bypasses both filters: ANY method probing the trap path is
    // the signal (a POST must not fall through to the 200 SPA shell), and a
    // spoofed internal header must not be able to suppress it.
    if (pathCls !== "tripwire") {
      if (!countableMethod(request.method, pathCls)) return undefined;
      if (isInternalFetch(request.headers, env)) return undefined;
    }

    // All state + delivery off the response path; observe() never rejects.
    const work = observe(request, pathname, pathCls, env);
    if (context?.waitUntil) context.waitUntil(work);

    if (pathCls === "tripwire") {
      // Synthesized here, so it bypasses Vercel's vercel.json header block — set the
      // response-hardening headers that matter for a bare text/plain body directly.
      return new Response("Not found", {
        status: 404,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "x-content-type-options": "nosniff",
          "referrer-policy": "strict-origin-when-cross-origin",
        },
      });
    }
    return undefined;
  } catch {
    return undefined; // observation must never take the site down
  }
}

async function observe(
  request: Request,
  path: string,
  pathCls: PathClass,
  env: Record<string, string | undefined>,
): Promise<void> {
  try {
    const ua = request.headers.get("user-agent") ?? "";
    const verdict = classifyUa(ua);
    const fingerprint = headerFingerprint(request.headers, verdict.cls, ua);
    const ip = clientIp(request);
    const now = Date.now();

    const input: RecordInput = { ip, windowMs: windowMs(env), now };
    const counters: CounterKind[] = [];
    switch (pathCls) {
      case "page":
        input.set = { kind: "pages", member: path };
        break;
      case "api_v1":
      case "feeds":
        input.set = { kind: "api", member: path };
        break;
      case "bulk":
        input.set = { kind: "api", member: path };
        // A browser clicking the datos-abiertos download link is the file's
        // intended use; the bulk counter (and the copy leg it feeds) means
        // "a machine pulled a monolithic dump".
        if (verdict.cls !== "browser") counters.push("bulk");
        break;
      case "data":
        // The SPA itself fans out /data GETs (the trends bundle alone is ~242
        // distinct files from one view) and every modern browser stamps them
        // with Sec-Fetch-*. Skipping that shape keeps humans out of the
        // counters AND drops the dominant term of the Redis command volume.
        // Non-browser mirrors, and browser-suited HTTP stacks without
        // Sec-Fetch, still count.
        if (verdict.cls !== "browser" || !request.headers.get("sec-fetch-mode")) {
          input.set = { kind: "data", member: path };
        }
        break;
      case "mcp":
        counters.push("mcp");
        break;
      case "tripwire":
        counters.push("tripwire"); // edge-triggers the flag once per window
        break;
    }
    if (isNotableUaClass(verdict.cls)) counters.push("notable");
    if (counters.length) input.counters = counters;
    if (!input.set && !counters.length) return; // nothing to observe

    const store = scrapeStore(env);
    const rec = await store.record(input);

    const flags = evaluateFlags({
      prev: rec.prev, // race-robust pre-request counts (store.ts contract)
      now: rec.counts,
      uaCls: verdict.cls,
      pathCls,
      thresholds: readThresholds(env),
    });
    if (!flags.length) return;

    const ipHash = await hashIp(ip, env);
    const deliver = shouldDeliver(env);
    for (const flag of flags) {
      const ev: ScrapeEvent = {
        flag,
        ip,
        ipHash,
        uaCls: verdict.cls,
        agent: verdict.agent,
        ua,
        pathCls,
        path,
        counts: rec.counts,
        fingerprint,
        windowStart: rec.windowStart,
      };
      if (!deliver) {
        // Preview/dev: visible in Vercel function logs, nothing leaves the box.
        console.log(
          `[scrape] ${flag.severity} ${flag.flag} ip=${ip} ua=${verdict.agent ?? verdict.cls} path=${path} ` +
            `counts=${JSON.stringify(rec.counts)}`,
        );
        continue;
      }
      await captureFlag(ev, env); // record ALWAYS; only the push leg is shed
      if (flag.severity === "alert") {
        const fresh = await store.markOnce(`${flag.flag}:${ip}`, alertTtlSec(env), now);
        // The per-IP mark bounds one scraper; the hourly budget bounds a crowd.
        // Budget AFTER the mark on purpose: checking it first would let a single
        // hammering IP burn the global allowance on alerts markOnce was about to
        // dedup away. The cost is that a shed alert also consumes its IP's mark,
        // so that IP stays quiet for the TTL — acceptable, because the flag is
        // already in PostHog and the alternative is an inbox no one reads.
        if (fresh && (await takeAlertBudget(env))) await alertFlag(ev, env);
      }
    }
  } catch {
    /* never let observation surface as an error */
  }
}
