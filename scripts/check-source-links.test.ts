// Unit tests for the retired-URL gate extensions registered by
// check-source-links.ts (Wayback wildcard calendar pages).
// Run with `bun test scripts/check-source-links.test.ts`.
//
// Offline by design - never hits the network (AGENTS.md: no unbudgeted
// network in tests that gate prebuild).

import { test, expect } from "bun:test";
import { findDeadUrls } from "./lib/dead-links";
import {
  WAYBACK_WILDCARD,
  ensureRetiredUrlPatterns,
} from "./check-source-links";

ensureRetiredUrlPatterns();

test("wildcard Wayback calendar URL is flagged", () => {
  const hits = findDeadUrls(
    "https://web.archive.org/web/*/https://example.org/x",
  );
  expect(hits).toHaveLength(1);
  expect(hits[0].pattern.id).toBe("wayback-wildcard");
  expect(hits[0].matches[0]).toContain("web.archive.org/web/*");
});

test("http and bare /web/* wildcard forms are flagged", () => {
  expect(
    findDeadUrls("http://web.archive.org/web/*/https://example.org/x"),
  ).toHaveLength(1);
  expect(findDeadUrls("https://web.archive.org/web/*")).toHaveLength(1);
});

test("timestamped Wayback snapshot URL is not flagged", () => {
  expect(
    findDeadUrls(
      "https://web.archive.org/web/20250101000000/https://example.org/x",
    ),
  ).toEqual([]);
});

test("wayback-wildcard fix message names the calendar-page failure", () => {
  expect(WAYBACK_WILDCARD.fix).toContain(
    "wildcard Wayback URL (calendar page, not a record)",
  );
  expect(WAYBACK_WILDCARD.fix).toContain(
    "https://archive.org/wayback/available?url=<url>&timestamp=<date>",
  );
  expect(WAYBACK_WILDCARD.pattern.flags).toContain("g");
});
