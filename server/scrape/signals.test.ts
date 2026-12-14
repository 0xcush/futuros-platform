// Flag evaluation: edge-triggered crossings, the ai_copy compound condition,
// and the search-engine severity downgrade.

import { test, expect } from "bun:test";
import { evaluateFlags, readThresholds, type Thresholds } from "./signals.js";
import { ZERO_COUNTS, type WindowCounts } from "./store.js";

const T: Thresholds = readThresholds({}); // documented defaults

function counts(partial: Partial<WindowCounts>): WindowCounts {
  return { ...ZERO_COUNTS, ...partial };
}

test("page_harvest fires exactly on the crossing request, once per window", () => {
  const below = evaluateFlags({
    prev: counts({ pages: T.pageHarvest - 2 }),
    now: counts({ pages: T.pageHarvest - 1 }),
    uaCls: "tool",
    pathCls: "page",
    thresholds: T,
  });
  expect(below).toEqual([]);

  const crossing = evaluateFlags({
    prev: counts({ pages: T.pageHarvest - 1 }),
    now: counts({ pages: T.pageHarvest }),
    uaCls: "tool",
    pathCls: "page",
    thresholds: T,
  });
  expect(crossing.map((f) => f.flag)).toEqual(["page_harvest"]);
  expect(crossing[0]!.severity).toBe("alert");

  const after = evaluateFlags({
    prev: counts({ pages: T.pageHarvest }),
    now: counts({ pages: T.pageHarvest + 1 }),
    uaCls: "tool",
    pathCls: "page",
    thresholds: T,
  });
  expect(after).toEqual([]);
});

test("harvest volume from a claimed search engine downgrades to info (still recorded)", () => {
  const flags = evaluateFlags({
    prev: counts({ pages: T.pageHarvest - 1 }),
    now: counts({ pages: T.pageHarvest }),
    uaCls: "search",
    pathCls: "page",
    thresholds: T,
  });
  expect(flags).toHaveLength(1);
  expect(flags[0]!.severity).toBe("info");
});

test("agent_seen fires once on the first notable-UA request of the window", () => {
  const first = evaluateFlags({
    prev: counts({}),
    now: counts({ notable: 1 }),
    uaCls: "ai_training",
    pathCls: "page",
    thresholds: T,
  });
  expect(first.map((f) => f.flag)).toEqual(["agent_seen"]);
  expect(first[0]!.severity).toBe("info");

  const second = evaluateFlags({
    prev: counts({ notable: 1 }),
    now: counts({ notable: 2 }),
    uaCls: "ai_training",
    pathCls: "page",
    thresholds: T,
  });
  expect(second).toEqual([]);
});

test("ai_volume alerts when a notable UA sustains crawl volume", () => {
  const flags = evaluateFlags({
    prev: counts({ notable: T.aiVolume - 1, pages: 5 }),
    now: counts({ notable: T.aiVolume, pages: 5 }),
    uaCls: "ai_training",
    pathCls: "page",
    thresholds: T,
  });
  expect(flags.map((f) => f.flag)).toEqual(["ai_volume"]);
  expect(flags[0]!.severity).toBe("alert");
});

test("bulk_dump is info for non-browser clients, silent for browsers", () => {
  const tool = evaluateFlags({
    prev: counts({}),
    now: counts({ bulk: 1, apiFiles: 1 }),
    uaCls: "tool",
    pathCls: "bulk",
    thresholds: T,
  });
  expect(tool.map((f) => f.flag)).toEqual(["bulk_dump"]);
  expect(tool[0]!.severity).toBe("info");

  const browser = evaluateFlags({
    prev: counts({}),
    now: counts({ bulk: 1, apiFiles: 1 }),
    uaCls: "browser",
    pathCls: "bulk",
    thresholds: T,
  });
  expect(browser).toEqual([]);
});

test("ai_copy: page sweep + MCP dump in one window, fired on the condition flip", () => {
  // Pages already swept; the MCP count reaches its bar on this request.
  const flags = evaluateFlags({
    prev: counts({ pages: T.copyPages, mcp: T.copyMcp - 1 }),
    now: counts({ pages: T.copyPages, mcp: T.copyMcp }),
    uaCls: "tool",
    pathCls: "mcp",
    thresholds: T,
  });
  expect(flags.map((f) => f.flag)).toEqual(["ai_copy"]);
  expect(flags[0]!.severity).toBe("alert");

  // Already true before this request → no re-fire.
  const again = evaluateFlags({
    prev: counts({ pages: T.copyPages, mcp: T.copyMcp }),
    now: counts({ pages: T.copyPages, mcp: T.copyMcp + 1 }),
    uaCls: "tool",
    pathCls: "mcp",
    thresholds: T,
  });
  expect(again).toEqual([]);
});

test("ai_copy also triggers via api-file enumeration and via bulk downloads", () => {
  const viaApi = evaluateFlags({
    prev: counts({ pages: T.copyPages - 1, apiFiles: T.copyApi }),
    now: counts({ pages: T.copyPages, apiFiles: T.copyApi }),
    uaCls: "headless",
    pathCls: "page",
    thresholds: T,
  });
  expect(viaApi.map((f) => f.flag)).toContain("ai_copy");

  const viaBulk = evaluateFlags({
    prev: counts({ pages: T.copyPages, bulk: T.copyBulk - 1, apiFiles: 3 }),
    now: counts({ pages: T.copyPages, bulk: T.copyBulk, apiFiles: 3 }),
    uaCls: "tool",
    pathCls: "bulk",
    thresholds: T,
  });
  expect(viaBulk.map((f) => f.flag)).toContain("ai_copy");
});

test("a page sweep alone (no machine extraction) is page_harvest, not ai_copy", () => {
  const flags = evaluateFlags({
    prev: counts({ pages: T.pageHarvest - 1 }),
    now: counts({ pages: T.pageHarvest }),
    uaCls: "headless",
    pathCls: "page",
    thresholds: T,
  });
  expect(flags.map((f) => f.flag)).toEqual(["page_harvest"]);
});

test("tripwire is edge-triggered: alerts on the first trap hit, once per window", () => {
  // The 404 answers every hit, but the flag fires only on the counter crossing
  // 1 — even for a browser-claiming UA, regardless of other counts.
  const first = evaluateFlags({
    prev: counts({}),
    now: counts({ tripwire: 1 }),
    uaCls: "browser",
    pathCls: "tripwire",
    thresholds: T,
  });
  expect(first.map((f) => f.flag)).toEqual(["tripwire"]);
  expect(first[0]!.severity).toBe("alert");

  // A second trap hit in the same window fires nothing.
  const second = evaluateFlags({
    prev: counts({ tripwire: 1 }),
    now: counts({ tripwire: 2 }),
    uaCls: "browser",
    pathCls: "tripwire",
    thresholds: T,
  });
  expect(second).toEqual([]);
});

test("mcp_harvest fires exactly on the crossing call, once per window", () => {
  const crossing = evaluateFlags({
    prev: counts({ mcp: T.mcpHarvest - 1 }),
    now: counts({ mcp: T.mcpHarvest }),
    uaCls: "tool",
    pathCls: "mcp",
    thresholds: T,
  });
  expect(crossing.map((f) => f.flag)).toEqual(["mcp_harvest"]);
  expect(crossing[0]!.severity).toBe("alert");

  const after = evaluateFlags({
    prev: counts({ mcp: T.mcpHarvest }),
    now: counts({ mcp: T.mcpHarvest + 1 }),
    uaCls: "tool",
    pathCls: "mcp",
    thresholds: T,
  });
  expect(after).toEqual([]);
});

test("ai_volume from an on-demand AI fetcher downgrades to info (shared egress IPs)", () => {
  // Contrast with the ai_training alert test above: many humans' assistants
  // aggregate under one provider IP, so volume alone never pages ops.
  const flags = evaluateFlags({
    prev: counts({ notable: T.aiVolume - 1, pages: 5 }),
    now: counts({ notable: T.aiVolume, pages: 5 }),
    uaCls: "ai_ondemand",
    pathCls: "page",
    thresholds: T,
  });
  expect(flags.map((f) => f.flag)).toEqual(["ai_volume"]);
  expect(flags[0]!.severity).toBe("info");
});

test("ai_copy ignores the data leg for browser UAs (SPA fan-out shape), not for tools", () => {
  // A browser-claiming session's /data fan-out is the SPA's own traffic shape,
  // so pages + dataFiles alone never fires for a browser…
  const browser = evaluateFlags({
    prev: counts({ pages: T.copyPages - 1, dataFiles: T.copyData }),
    now: counts({ pages: T.copyPages, dataFiles: T.copyData }),
    uaCls: "browser",
    pathCls: "page",
    thresholds: T,
  });
  expect(browser.map((f) => f.flag)).not.toContain("ai_copy");

  // …but the identical counts from a tool UA are the copy signature.
  const tool = evaluateFlags({
    prev: counts({ pages: T.copyPages - 1, dataFiles: T.copyData }),
    now: counts({ pages: T.copyPages, dataFiles: T.copyData }),
    uaCls: "tool",
    pathCls: "page",
    thresholds: T,
  });
  expect(tool.map((f) => f.flag)).toContain("ai_copy");

  // A browser-suited copier is still caught via a genuinely machine leg (mcp).
  const browserViaMcp = evaluateFlags({
    prev: counts({ pages: T.copyPages, mcp: T.copyMcp - 1 }),
    now: counts({ pages: T.copyPages, mcp: T.copyMcp }),
    uaCls: "browser",
    pathCls: "mcp",
    thresholds: T,
  });
  expect(browserViaMcp.map((f) => f.flag)).toContain("ai_copy");
});

test("thresholds read from env with sane fallbacks", () => {
  const t = readThresholds({ SCRAPE_PAGE_HARVEST: "50", SCRAPE_COPY_MCP: "junk", SCRAPE_API_HARVEST: "-3" });
  expect(t.pageHarvest).toBe(50);
  expect(t.copyMcp).toBe(T.copyMcp); // junk → default
  expect(t.apiHarvest).toBe(T.apiHarvest); // non-positive → default
});
