/**
 * Pins the timestamp-without-refetch fix: nowcast citations must carry the
 * input cell's own `retrieved_at`, never the bake clock (`generated_at`).
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  bakeInstabilityNowcast,
  resolveInputRetrievedAt,
} from "./bake-instability-nowcast";

describe("resolveInputRetrievedAt", () => {
  test("prefers the parameter-cache cell citation over the global registry", () => {
    const cell = new Map([["ucdp-ov-deaths-col-2025", { retrieved_at: "2026-01-01T00:00:00.000Z" }]]);
    const global = new Map([["ucdp-ov-deaths-col-2025", { retrieved_at: "2025-06-01T00:00:00.000Z" }]]);
    expect(resolveInputRetrievedAt("ucdp-ov-deaths-col-2025", cell, global)).toBe(
      "2026-01-01T00:00:00.000Z",
    );
  });

  test("falls back to the global registry when the cell has no slot", () => {
    const cell = new Map<string, { retrieved_at?: string }>();
    const global = new Map([["gdacs-severe-disasters-mex-2025", { retrieved_at: "2026-03-15T12:00:00.000Z" }]]);
    expect(resolveInputRetrievedAt("gdacs-severe-disasters-mex-2025", cell, global)).toBe(
      "2026-03-15T12:00:00.000Z",
    );
  });

  test("returns empty rather than inventing a bake-time date", () => {
    expect(resolveInputRetrievedAt("missing", new Map(), new Map())).toBe("");
  });
});

describe("bakeInstabilityNowcast retrieved_at propagation", () => {
  test("fixture-in: nowcast citation retrieved_at equals the input cell's, not generated_at", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "nowcast-ret-"));
    const pcDir = path.join(root, "parameter-cache");
    const outDir = path.join(root, "instability-nowcast");
    const citationsPath = path.join(root, "citations.json");
    mkdirSync(pcDir, { recursive: true });

    // Fixed retrieval older than any plausible bake clock for this test run.
    const INPUT_RETRIEVED = "2026-04-01T08:30:00.000Z";
    const citeId = "ucdp-ov-deaths-col-2025";

    // Two countries so min-max pressure has a range (bake skips subs with <2).
    for (const [iso, deaths] of [["COL", 100], ["MEX", 10]] as const) {
      const id = `ucdp-ov-deaths-${iso.toLowerCase()}-2025`;
      const cell = {
        parameter_slug: "seguridad",
        geography_iso: iso,
        payload: {
          indicators: [
            {
              id: "ucdp_organized_violence_deaths",
              label: "Muertes UCDP",
              unit: "muertes/año",
              citation_id: id,
              source: "UCDP · Georeferenced Event Dataset",
              source_url: `https://ucdp.uu.se/country/${iso === "COL" ? 100 : 70}`,
              series: [
                { year: 2023, value: deaths },
                { year: 2024, value: deaths },
                { year: 2025, value: deaths },
              ],
            },
            // Second sub so conflict_violence has enough signal; same retrieved_at.
            {
              id: "unsdg_homicide",
              label: "Homicidios",
              unit: "/100k",
              citation_id: `unsdg-vc-ihr-psrc-${iso.toLowerCase()}-2024`,
              source: "UNODC vía ONU · Base de datos ODS",
              source_url: `https://unstats.un.org/sdgs/dataportal/countryprofiles/${iso}`,
              series: [
                { year: 2022, value: iso === "COL" ? 25 : 5 },
                { year: 2023, value: iso === "COL" ? 26 : 5 },
                { year: 2024, value: iso === "COL" ? 27 : 5 },
              ],
            },
          ],
          citations: [
            { id, source: "UCDP", title: "UCDP", url: "https://ucdp.uu.se/", retrieved_at: INPUT_RETRIEVED, year: 2025 },
            {
              id: `unsdg-vc-ihr-psrc-${iso.toLowerCase()}-2024`,
              source: "UNSD", title: "Homicide", url: "https://unstats.un.org/",
              retrieved_at: INPUT_RETRIEVED, year: 2024,
            },
          ],
        },
      };
      writeFileSync(path.join(pcDir, `seguridad__${iso}.json`), JSON.stringify(cell));
    }
    writeFileSync(citationsPath, JSON.stringify([]));

    const { generated_at } = await bakeInstabilityNowcast({ pcDir, citationsPath, outDir });
    expect(generated_at).toBeTruthy();
    expect(generated_at).not.toBe(INPUT_RETRIEVED);

    const col = JSON.parse(readFileSync(path.join(outDir, "COL.json"), "utf8"));
    expect(col.generated_at).toBe(generated_at);
    expect(col.citations.length).toBeGreaterThan(0);
    for (const c of col.citations) {
      expect(c.retrieved_at).toBe(INPUT_RETRIEVED);
      expect(c.retrieved_at).not.toBe(col.generated_at);
    }
    // Sanity: the UCDP citation id we planted is present.
    expect(col.citations.some((c: { id: string }) => c.id === citeId)).toBe(true);

    rmSync(root, { recursive: true, force: true });
  });
});
