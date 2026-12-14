import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import * as Meta from "./mediacloud-ai-attention.meta";
import {
  MIN_DENOMINATOR, MediacloudShapeError, START_YEAR, adapterMediacloudAiAttention,
  aiQuery, ccTldFor, mediacloudAiUrl, parseOverview, shareSeries, totalQuery,
} from "./mediacloud-ai-attention";

type Recorded = { query: string; total: number; dailycounts: Record<string, number> };
const FIX = JSON.parse(
  readFileSync(path.join(import.meta.dir, "fixtures", "mediacloud-ai-attention.uy.json"), "utf8"),
) as { total: Recorded; ai: Recorded };

test("adapter is exported with a stable name", () => {
  expect(adapterMediacloudAiAttention.name).toBe("Media Cloud Wayback AI news attention");
});

test("registry meta: key, url_root, trilingual methodology, prefixes", () => {
  const m = Meta.SOURCES.MEDIACLOUD_WAYBACK;
  expect(m).toBeDefined();
  expect(m.url_root.length).toBeGreaterThan(20);
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en?.length ?? 0).toBeGreaterThan(80);
  expect(m.methodology_pt?.length ?? 0).toBeGreaterThan(80);
  const pfx = new Set(Meta.PREFIXES.map(([p]) => p));
  expect(pfx.has("mcwayback-ainews-")).toBe(true);
  for (const [p, k] of Meta.PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("MEDIACLOUD_WAYBACK");
  }
});

test("every ISO3 has a ccTLD and a deep link more specific than url_root", () => {
  const root = Meta.SOURCES.MEDIACLOUD_WAYBACK.url_root;
  const now = new Date("2026-09-30T00:00:00Z");
  for (const iso of ISO3_COUNTRIES) {
    const cc = ccTldFor(iso);
    expect(cc, iso).toMatch(/^[a-z]{2}$/);
    const url = mediacloudAiUrl(iso, now);
    expect(url.startsWith(root)).toBe(true);
    expect(url).not.toBe(root);
    expect(decodeURIComponent(url)).toContain(`tld:*.${cc}`);
    expect(decodeURIComponent(url)).toContain("2025-12-31");
  }
});

test("recorded URY fixture parses, sums match, queries match the builders", () => {
  expect(FIX.total.query).toBe(totalQuery("uy", START_YEAR, 2025));
  expect(FIX.ai.query).toBe(aiQuery("uy", START_YEAR, 2025));
  const tot = parseOverview(FIX.total, FIX.total.query);
  const ai = parseOverview(FIX.ai, FIX.ai.query);
  expect(tot.total).toBe(FIX.total.total);
  expect(ai.total).toBe(FIX.ai.total);
  const series = shareSeries(tot, ai, START_YEAR, 2025);
  expect(series.length).toBeGreaterThanOrEqual(2);
  for (let i = 1; i < series.length; i++) expect(series[i].year).toBeGreaterThan(series[i - 1].year);
  for (const p of series) {
    expect(tot.byYear.get(p.year)!).toBeGreaterThanOrEqual(MIN_DENOMINATOR);
    const expected = Math.round(((ai.byYear.get(p.year) ?? 0) / tot.byYear.get(p.year)!) * 100_000) / 10;
    expect(p.value).toBe(expected);
    expect(p.value).toBeGreaterThanOrEqual(0);
    expect(p.value).toBeLessThanOrEqual(10_000);
  }
  // thin crawl years are dropped, not imputed
  for (const [y, n] of tot.byYear) {
    if (n < MIN_DENOMINATOR) expect(series.some((p) => p.year === y)).toBe(false);
  }
});

test("shareSeries drops thin, out-of-window and impossible years", () => {
  const tot = { total: 0, byYear: new Map([[2018, 90_000], [2021, 100], [2023, 20_000], [2024, 10_000], [2026, 50_000]]) };
  const ai = { total: 0, byYear: new Map([[2021, 5], [2023, 200], [2024, 20_000], [2026, 10]]) };
  expect(shareSeries(tot, ai, 2019, 2025)).toEqual([{ year: 2023, value: 100 }]);
});

test("a failed per-year AI query is unknown, never a zero", () => {
  const tot = { total: 0, byYear: new Map([[2023, 20_000], [2024, 20_000]]) };
  const ai = { total: 0, byYear: new Map([[2024, 40]]), missing: new Set([2023]) };
  expect(shareSeries(tot, ai, 2019, 2025)).toEqual([{ year: 2024, value: 20 }]);
});

test("parseOverview fails loudly on shape drift", () => {
  const q = "x";
  const ok = { query: q, total: 3, dailycounts: { "2025-01-01": 1, "2025-01-02": 2 } };
  expect(parseOverview(ok, q).byYear.get(2025)).toBe(3);
  expect(() => parseOverview(null, q)).toThrow(MediacloudShapeError);
  expect(() => parseOverview({ ...ok, query: "y" }, q)).toThrow(MediacloudShapeError);
  expect(() => parseOverview({ ...ok, total: "3" }, q)).toThrow(MediacloudShapeError);
  expect(() => parseOverview({ ...ok, dailycounts: undefined }, q)).toThrow(MediacloudShapeError);
  expect(() => parseOverview({ ...ok, dailycounts: { "2025-01": 3 } }, q)).toThrow(MediacloudShapeError);
  expect(() => parseOverview({ ...ok, dailycounts: { "2025-01-01": -1 } }, q)).toThrow(MediacloudShapeError);
  expect(() => parseOverview({ ...ok, total: 4 }, q)).toThrow(MediacloudShapeError);
});
