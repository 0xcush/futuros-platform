/**
 * Integrity gate for the baked EMSR916 activation file.
 *
 * The file is real-data data: what these tests pin is not the shape of some
 * fixture we control but the honesty contract of the ingest — every product
 * carries an identity and a link, every published damage figure carries a
 * citation that actually exists in citations-real.json, and the Copernicus
 * attribution string is present because rendering it is a licence obligation.
 * The tests also accept the honest-empty shape: if the upstream API was down,
 * the file must say so in ingest.note rather than carry rows.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CitationsRealFile, SatelliteDamageFile } from "./satellite-data";
import { CIT_COPERNICUS, PRODUCT_TYPE_LABELS } from "./satellite-data";

const ROOT = join(import.meta.dir, "../../../../..");
const file = JSON.parse(
  readFileSync(join(ROOT, "public/data/colombia/real/satellite-damage.json"), "utf8"),
) as SatelliteDamageFile;
const registry = JSON.parse(
  readFileSync(join(ROOT, "public/data/colombia/citations-real.json"), "utf8"),
) as CitationsRealFile;
const registeredIds = new Set(registry.citations.map((c) => c.id));

const VALID_STATUSES = new Set(["live", "live_empty", "fallback_window", "manual_cited", "unavailable"]);

describe("satellite-damage.json envelope", () => {
  test("declares itself real and consistent", () => {
    expect(file.synthetic).toBe(false);
    expect(file.count).toBe(file.aois.length);
    expect(Number.isNaN(Date.parse(file.generated_at))).toBe(false);
    expect(VALID_STATUSES.has(file.ingest.status)).toBe(true);
    expect(file.ingest.note.length).toBeGreaterThan(0);
    expect(file.ingest.endpoints.length).toBeGreaterThan(0);
    expect(Date.parse(file.ingest.retrieved_at)).toBeLessThanOrEqual(Date.now() + 60 * 60 * 1000);
  });

  test("carries the mandatory Copernicus attribution", () => {
    expect(file.attribution).toContain("Unión Europea");
    expect(file.attribution).toContain("Copernicus Emergency Management Service");
  });

  test("every declared citation exists in citations-real.json", () => {
    expect(file.citations.length).toBeGreaterThan(0);
    for (const id of file.citations) expect(registeredIds.has(id)).toBe(true);
  });

  test("honest emptiness: no AOIs means the note explains why", () => {
    if (file.aois.length === 0) {
      expect(["live_empty", "unavailable"]).toContain(file.ingest.status);
      expect(file.activation).toBeNull();
    } else {
      expect(file.ingest.status).toBe("live");
      expect(file.activation).not.toBeNull();
    }
  });
});

// The remaining suites assert the live shape; they self-skip on an honest-empty bake.
const live = file.aois.length > 0 && file.activation !== null;

describe.if(live)("activation surface", () => {
  test("activation meta is complete", () => {
    const act = file.activation!;
    expect(act.code).toBe("EMSR916");
    expect(act.authority.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(act.activated_at))).toBe(false);
    expect(act.activation_url).toStartWith("https://");
  });

  test("AOIs are present, named, and uniquely numbered", () => {
    const numbers = file.aois.map((a) => a.aoi_number);
    expect(new Set(numbers).size).toBe(numbers.length);
    for (const aoi of file.aois) {
      expect(aoi.aoi.length).toBeGreaterThan(0);
      expect(aoi.products.length).toBeGreaterThan(0);
    }
  });

  test("every product has a name, a known type, and a URL", () => {
    const names = new Set<string>();
    for (const aoi of file.aois) {
      for (const p of aoi.products) {
        expect(p.name.length).toBeGreaterThan(0);
        expect(names.has(p.name)).toBe(false);
        names.add(p.name);
        expect(Object.keys(PRODUCT_TYPE_LABELS)).toContain(p.type);
        expect(p.url).toStartWith("https://");
        expect(["completed", "in_progress", "planned", "not_produced"]).toContain(p.status);
        if (p.status === "completed") {
          expect(p.published_at).not.toBeNull();
          expect(Number.isNaN(Date.parse(p.published_at as string))).toBe(false);
        }
      }
    }
  });

  test("every grading count carries a real citation and a real number", () => {
    for (const aoi of file.aois) {
      for (const row of aoi.grading_counts ?? []) {
        expect(row.citation.length).toBeGreaterThan(0);
        expect(registeredIds.has(row.citation)).toBe(true);
        // "NA" upstream must be null here, never 0 — and a row with neither
        // total nor affected carries no information and must not be baked.
        expect(row.total !== null || row.affected !== null).toBe(true);
        if (row.total !== null) expect(Number.isFinite(row.total)).toBe(true);
        if (row.affected !== null) expect(Number.isFinite(row.affected)).toBe(true);
      }
    }
  });

  test("the Copernicus citation backs the file and links the activation", () => {
    const cit = registry.citations.find((c) => c.id === CIT_COPERNICUS);
    expect(cit).toBeDefined();
    expect(cit!.url).toContain("EMSR916");
  });

  test("related records, when present, carry citations that resolve", () => {
    for (const rel of [file.related.gdacs, file.related.unosat]) {
      if (!rel) continue;
      expect(registeredIds.has(rel.citation)).toBe(true);
      expect(rel.url).toStartWith("https://");
    }
  });
});
