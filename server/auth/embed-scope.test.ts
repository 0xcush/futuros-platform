import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EMBED_DATA_PATTERNS, expandScope, isEmbedDataPath, normalizeScope, scopeAllows } from "./embed-scope.js";

const ROOT = join(import.meta.dir, "..", "..");

describe("scope", () => {
  test("normalizeScope keeps only known routes, dedups, rejects empty and junk", () => {
    expect(normalizeScope(["/embed/stat", "/embed/stat", "/embed/chart"])).toEqual(["/embed/stat", "/embed/chart"]);
    expect(normalizeScope(["/embed/evil"])).toBeNull();
    expect(normalizeScope(["/atlas"])).toBeNull();
    expect(normalizeScope(undefined)).toEqual(["/embed/stat", "/embed/chart", "/embed/board"]);
    expect(normalizeScope([])).toBeNull();
    expect(normalizeScope("x")).toBeNull();
  });
  test("a board scope implies stat and chart (its children), not the reverse", () => {
    expect(expandScope(["/embed/board"]).sort()).toEqual(["/embed/board", "/embed/chart", "/embed/stat"]);
    expect(scopeAllows(["/embed/board"], "/embed/stat")).toBe(true);
    expect(scopeAllows(["/embed/stat"], "/embed/board")).toBe(false);
  });
  test("routes match on a boundary, not a prefix", () => {
    expect(scopeAllows(["/embed/stat"], "/embed/stat/")).toBe(true);
    expect(scopeAllows(["/embed/stat"], "/embed/stats")).toBe(false);
    expect(scopeAllows(["/embed/stat"], "/atlas")).toBe(false);
  });
});

describe("data allowlist", () => {
  test("only parameter-cache cells and the metrics registry", () => {
    for (const ok of ["/data/parameter-cache/salud__MEX.json", "/data/parameter-cache/tecnologia-frontera__BRA-SP.json", "/data/metrics/registry.json"]) {
      expect(isEmbedDataPath(ok)).toBe(true);
    }
    for (const bad of [
      "/data/observations.csv",
      "/data/parameter-cache/index.json",
      "/data/parameter-cache/../catalog.json",
      "/data/parameter-cache/a__b.json.map",
      "/data/parameter-cache/sub/a__b.json",
      "/data/metrics/other.json",
      "/data/",
      "/data",
      "/datos-internos/x.json",
    ]) {
      expect(isEmbedDataPath(bad)).toBe(false);
    }
    // any valid token may read the allowlisted files, regardless of its route scope
    expect(scopeAllows(["/embed/stat"], "/data/metrics/registry.json")).toBe(true);
    expect(scopeAllows(["/embed/stat"], "/data/geo/world.json")).toBe(false);
  });

  test("stays in sync with what the embedded views actually fetch", () => {
    const api = readFileSync(join(ROOT, "src/lib/api.ts"), "utf8");
    const metrics = readFileSync(join(ROOT, "src/lib/metrics.ts"), "utf8");
    // fetchParameter() → /data/parameter-cache/<slug>__<geo>.json
    expect(api).toContain("/data/parameter-cache/${encodeURIComponent(slug)}__${encodeURIComponent(key)}.json");
    // loadMetricsRegistry() → /data/metrics/registry.json
    expect(metrics).toContain('fetch("/data/metrics/registry.json")');
    expect(EMBED_DATA_PATTERNS).toHaveLength(2);
  });

  test("the embed routes fetch nothing else (no raw fetch/data reads outside those two helpers)", () => {
    for (const f of ["src/routes/embed.stat.tsx", "src/routes/embed.chart.tsx", "src/routes/embed.board.tsx", "src/routes/_embed-shared.tsx"]) {
      const src = readFileSync(join(ROOT, f), "utf8");
      expect(src.match(/fetch\(/g) ?? []).toHaveLength(0);
      expect(src.match(/"\/data\//g) ?? []).toHaveLength(0);
    }
  });
});
