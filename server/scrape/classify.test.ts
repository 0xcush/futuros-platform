// Path taxonomy: pages vs machine surfaces vs assets, tripwire, fingerprints.

import { test, expect } from "bun:test";
import { classifyPath, headerFingerprint, TRIPWIRE_PREFIX } from "./classify.js";

test("app routes are pages; assets and other api functions are skipped", () => {
  expect(classifyPath("/atlas")).toBe("page");
  expect(classifyPath("/governance/observatorio")).toBe("page");
  expect(classifyPath("/roles/cto")).toBe("page");
  expect(classifyPath("/")).toBe("page");
  expect(classifyPath("/assets/index-abc123.js")).toBe("skip");
  expect(classifyPath("/atlas/shapes.js")).toBe("skip");
  expect(classifyPath("/sw.js")).toBe("skip");
  expect(classifyPath("/spa.html")).toBe("skip");
  expect(classifyPath("/robots.txt")).toBe("skip");
  expect(classifyPath("/api/chat")).toBe("skip");
  expect(classifyPath("/api/alerts-digest")).toBe("skip");
});

test("machine surfaces: api_v1, bulk, data, feeds, mcp", () => {
  expect(classifyPath("/api/v1/index.json")).toBe("api_v1");
  expect(classifyPath("/api/v1/observations/salud__CRI.csv")).toBe("api_v1");
  expect(classifyPath("/data.json")).toBe("api_v1");
  expect(classifyPath("/api/v1/observations.csv")).toBe("bulk");
  expect(classifyPath("/api/v1/observations.sdmx.csv")).toBe("bulk");
  expect(classifyPath("/api/v1/futuros-data.xlsx")).toBe("bulk");
  expect(classifyPath("/api/v1/citations.json")).toBe("bulk");
  expect(classifyPath("/data/atlas/col.json")).toBe("data");
  expect(classifyPath("/feeds/futuros.xml")).toBe("feeds");
  expect(classifyPath("/api/mcp")).toBe("mcp");
});

test("the tripwire prefix classifies as tripwire", () => {
  expect(classifyPath(`${TRIPWIRE_PREFIX}/export.csv`)).toBe("tripwire");
  expect(classifyPath(`${TRIPWIRE_PREFIX}/sub`)).toBe("tripwire");
  expect(classifyPath(TRIPWIRE_PREFIX)).toBe("tripwire");
});

test("a same-prefix sibling route is NOT the tripwire", () => {
  // The tripwire is answered with a hard 404, so prefix bleed would take a real
  // route offline. Only the trap path and paths under it may match.
  expect(classifyPath(`${TRIPWIRE_PREFIX}-abiertos`)).toBe("page");
  expect(classifyPath("/datos-internacionales")).toBe("page");
  expect(classifyPath("/datos-internacionales/cepal")).toBe("page");
});

function headers(map: Record<string, string>): { get(name: string): string | null } {
  const low: Record<string, string> = {};
  for (const [k, v] of Object.entries(map)) low[k.toLowerCase()] = v;
  return { get: (name) => low[name.toLowerCase()] ?? null };
}

test("fingerprint reasons only apply to browser-claiming UAs", () => {
  const chromeUa = "Mozilla/5.0 Chrome/126.0 Safari/537.36";
  expect(headerFingerprint(headers({}), "browser", chromeUa)).toEqual(["no_accept_language", "no_sec_fetch"]);
  expect(
    headerFingerprint(headers({ "accept-language": "es-CO", "sec-fetch-mode": "navigate" }), "browser", chromeUa),
  ).toEqual([]);
  // Non-Chromium browser UA: sec-fetch absence proves nothing.
  expect(headerFingerprint(headers({ "accept-language": "es" }), "browser", "Mozilla/5.0 Firefox/128.0")).toEqual([]);
  // Tools aren't pretending to be browsers — no fingerprint game to play.
  expect(headerFingerprint(headers({}), "tool", "curl/8.6.0")).toEqual([]);
});
