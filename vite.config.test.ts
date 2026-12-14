// The service worker's runtime caches are the last hop between a corrected
// number and a reader's screen, and nothing in the build re-checks them: a
// deploy replaces the precache, but a runtime cache keeps whatever it holds.
// These tests pin the two decisions in vite.config.ts that keep that safe:
//
//  1. Cited dataset JSON (/data/**.json) is served NETWORK-FIRST. Under the
//     previous StaleWhileRevalidate, a figure we corrected — or retracted —
//     was rendered once more to every returning visitor before the background
//     revalidate landed, which is long enough to be read, quoted or screenshot.
//     A silent revert to a cache-first family (StaleWhileRevalidate/CacheFirst)
//     brings that back with no other visible symptom, so it is pinned here.
//  2. The cache names stay CONSTANT across deploys. Build-scoping them would
//     also force freshness, but Workbox only cleans up the precache — an
//     unknown runtime cache is never deleted, so every deploy a reader visited
//     would strand another cache on their disk. Run with `bun test`.

import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL(".", import.meta.url).pathname;

// Comments are stripped first so prose *about* a handler can never be mistaken
// for the handler itself.
const config = readFileSync(join(ROOT, "vite.config.ts"), "utf8").replace(
  /^\s*\/\/.*$/gm,
  "",
);

type Entry = { handler: string; cacheName: string; body: string; pattern: string };

/** Every runtimeCaching entry, keyed off its `handler:` line. */
function entries(): Entry[] {
  const parts = config.split(/handler:\s*/);
  return parts.slice(1).map((body, i) => ({
    handler: body.match(/^"([A-Za-z]+)"/)?.[1] ?? "",
    // Captured raw so a template literal or identifier fails the constancy
    // test below instead of silently reading as a name.
    cacheName: body.match(/cacheName:\s*([^,\n]+)/)?.[1]?.trim() ?? "",
    body,
    // urlPattern is written above `handler:`, so it sits at the tail of the
    // preceding segment.
    pattern: parts[i] ?? "",
  }));
}

function entryFor(cacheName: string): Entry {
  const entry = entries().find((e) => e.cacheName === `"${cacheName}"`);
  if (!entry) throw new Error(`runtimeCaching entry ${cacheName} missing`);
  return entry;
}

test("cited dataset JSON is served network-first, not from cache first", () => {
  const data = entryFor("futuros-data");
  expect(data.handler).toBe("NetworkFirst");
  expect(data.pattern).toMatch(/url\.pathname\.startsWith\("\/data\/"\)/);
});

test("the data cache still answers offline, with a bounded network wait", () => {
  const data = entryFor("futuros-data");
  // Without a timeout, network-first hangs on a captive portal instead of
  // falling back; without the maxAge budget the offline copy is unbounded.
  const timeout = Number(data.body.match(/networkTimeoutSeconds:\s*(\d+)/)?.[1]);
  expect(timeout).toBeGreaterThan(0);
  expect(timeout).toBeLessThanOrEqual(5);
  expect(data.body).toMatch(/maxAgeSeconds:\s*60 \* 60 \* 24 \* 14/);
});

test("immutable assets stay cache-first — they are not the correctness risk", () => {
  // Geo shapes and images are content-stable; forcing them through the network
  // would cost the offline map and the persona portraits for no freshness gain.
  expect(entryFor("futuros-geo").handler).toBe("CacheFirst");
  expect(entryFor("futuros-images").handler).toBe("CacheFirst");
});

test("runtime cache names are constant, so no deploy strands an orphan cache", () => {
  const names = entries().map((e) => e.cacheName);
  expect(names.length).toBeGreaterThanOrEqual(4);
  for (const name of names) {
    // A plain double-quoted literal: no BUILD_ID, no template literal, no
    // identifier that could vary per build.
    expect(name).toMatch(/^"[a-z0-9-]+"$/);
  }
  expect(names).toContain('"futuros-data"');
});
