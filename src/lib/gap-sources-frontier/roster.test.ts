/**
 * Frontier corpus membership is an explicit roster, not "whatever the github-
 * / openalex- prefix happens to catch from another module".
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  FRONTIER_INDICATOR_COUNT,
  FRONTIER_INDICATOR_IDS,
} from "../../../scripts/sources/frontier/roster";

const ROOT = join(import.meta.dir, "../../..");
const FI_DIR = join(ROOT, "public/data/frontier-indicators");
const CHAT_DIR = join(ROOT, "server/chat");

const BATCH_GITHUB_IDS = [
  "github_collab_intra_latam_share",
  "github_collab_us_share",
  "github_mit_license_pushers",
  "github_organizations",
  "github_python_pushers",
] as const;

describe("frontier indicator roster", () => {
  test("roster is exactly 97 ids and includes USGS silicon minerals", () => {
    expect(FRONTIER_INDICATOR_COUNT).toBe(97);
    expect(FRONTIER_INDICATOR_IDS.size).toBe(97);
    expect(FRONTIER_INDICATOR_IDS.has("usgs_silicon_metal_production_kt")).toBe(true);
    expect(FRONTIER_INDICATOR_IDS.has("usgs_ferrosilicon_production_kt")).toBe(true);
    for (const id of BATCH_GITHUB_IDS) {
      expect(FRONTIER_INDICATOR_IDS.has(id)).toBe(false);
    }
  });

  test("_index.json indicators_per_country equals roster length", () => {
    const idx = JSON.parse(readFileSync(join(FI_DIR, "_index.json"), "utf8")) as {
      indicators_per_country?: number;
    };
    expect(idx.indicators_per_country).toBe(FRONTIER_INDICATOR_COUNT);
  });

  test("BRA.json has exactly the roster (usgs in, batch github out)", () => {
    const bra = JSON.parse(readFileSync(join(FI_DIR, "BRA.json"), "utf8")) as {
      indicators: Array<{ id: string }>;
    };
    const ids = bra.indicators.map((i) => i.id);
    expect(ids.length).toBe(97);
    expect(ids).toContain("usgs_silicon_metal_production_kt");
    expect(ids).toContain("usgs_ferrosilicon_production_kt");
    for (const id of BATCH_GITHUB_IDS) {
      expect(ids).not.toContain(id);
    }
    expect(new Set(ids)).toEqual(new Set(FRONTIER_INDICATOR_IDS));
  });

  test("server/chat/*.ts does not quote a frontier indicator count other than 97", () => {
    // Matches "97 indicators" / "100 indicators" / "102 indicadores" style claims
    // about the frontier corpus — not random figures like "97.1%".
    const re =
      /\b(\d{2,3})\s+indicadores?\b|\b(\d{2,3})\s+indicators?\b/gi;
    const offenders: string[] = [];
    for (const f of readdirSync(CHAT_DIR).filter((x) => x.endsWith(".ts"))) {
      const text = readFileSync(join(CHAT_DIR, f), "utf8");
      // Only lines that also mention frontier / corpus / per country.
      for (const line of text.split("\n")) {
        if (!/frontier|corpus|per country|por país|por pais/i.test(line)) continue;
        for (const m of line.matchAll(re)) {
          const n = Number(m[1] ?? m[2]);
          if (n === FRONTIER_INDICATOR_COUNT) continue;
          // Ignore obvious non-count uses (e.g. "10 indicators" as a filter tip).
          if (n < 50) continue;
          offenders.push(`${f}: ${line.trim().slice(0, 140)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
