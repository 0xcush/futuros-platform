// public/feeds/ sat frozen at its 2026-06-13 bake for two months because
// nothing in the build chain ever ran bake-feeds.ts: signals and documents
// kept refreshing while every published RSS item stayed stale. These tests pin
// the wiring (prebuild + bake-all both run the bake, in the right position)
// and exercise the bake itself against the real data layer, so the feeds can
// only go stale again if someone deliberately unplugs them. Run with `bun test`.

import { test, expect } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { bakeFeeds } from "./bake-feeds";

const ROOT = new URL("..", import.meta.url).pathname;

test("prebuild runs bake-feeds after the signals gate", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const prebuild: string = pkg.scripts["prebuild:full"] ?? pkg.scripts.prebuild;
  // The regression this guards against is exactly this entry going missing.
  expect(prebuild).toContain("scripts/bake-feeds.ts");
  // Feeds derive from signals/documents, so the bake must sit after the gate
  // that validates them — otherwise a red check could still publish bad feeds.
  expect(prebuild.indexOf("scripts/bake-feeds.ts")).toBeGreaterThan(prebuild.indexOf("scripts/check-signals.ts"));
});

test("bake-all runs the feeds stage after the citations refresh it reads", () => {
  const src = readFileSync(join(ROOT, "scripts", "bake-all.ts"), "utf8");
  // Position matters: futuros.xml links pulse forecasts through citations.json,
  // so feeds baked before the refresh would drop or mislink forecast items.
  expect(src.indexOf("bakeFeeds()")).toBeGreaterThan(src.indexOf("refreshCitations("));
});

test("bakeFeeds regenerates a consistent public/feeds/ from current data", () => {
  const { written } = bakeFeeds();
  const feedsDir = join(ROOT, "public", "feeds");
  const xmlFiles = readdirSync(feedsDir).filter((f) => f.endsWith(".xml"));

  // The regional master always exists and the corpus is far from empty.
  expect(existsSync(join(feedsDir, "futuros.xml"))).toBe(true);
  expect(written).toBe(xmlFiles.length);
  expect(written).toBeGreaterThan(50);

  // Manifest and directory must agree, and every manifest row must point at a
  // real file with at least one item (empty cells are skipped, never written).
  const index = JSON.parse(readFileSync(join(feedsDir, "index.json"), "utf8"));
  expect(index.total_feeds).toBe(xmlFiles.length);
  expect(index.feeds.length).toBe(xmlFiles.length);
  for (const f of index.feeds as { path: string; items: number }[]) {
    expect(existsSync(join(ROOT, "public", f.path))).toBe(true);
    expect(f.items).toBeGreaterThan(0);
  }
});

test("bakeFeeds is byte-stable: a re-run over unchanged data changes nothing", () => {
  // Idempotence is what makes running the bake inside prebuild (and inside
  // this test file) safe: no run timestamps, no churn, no dirty diffs.
  bakeFeeds();
  const feedsDir = join(ROOT, "public", "feeds");
  const before = new Map(
    readdirSync(feedsDir).map((f) => [f, readFileSync(join(feedsDir, f), "utf8")]),
  );
  bakeFeeds();
  const after = readdirSync(feedsDir);
  expect(after.length).toBe(before.size);
  for (const f of after) {
    expect(readFileSync(join(feedsDir, f), "utf8")).toBe(before.get(f)!);
  }
});
