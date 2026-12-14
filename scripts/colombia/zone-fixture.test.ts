/**
 * Zone-fixture integrity for the 14-department expansion (second expansion).
 *
 * The suite launched covering the five hardest-hit departments; UNGRD reports
 * 14 departments / 403 municipalities and Decreto 1171 names 12 «y otros».
 * This file pins the expansion invariants: all 14 present, DIVIPOLA discipline,
 * severities in range, the core five bit-identical to their pre-expansion
 * values (the demo split must not drift), and every new fact-bearing row
 * carrying a citation id that resolves in citations-colombia.json.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COLOMBIA_EPICENTER } from "../../src/types/colombia";

const DIR = join(import.meta.dir, "../../public/data/colombia/fixtures");
const load = (f: string) => JSON.parse(readFileSync(join(DIR, f), "utf8"));

const file = load("affected-zones.json");
const zones = file.zones as any[];
const depts = zones.filter((z) => !z.municipality_code);
const munis = zones.filter((z) => z.municipality_code);

const CORE = ["27", "66", "63", "17", "76"];
const SECONDARY = ["05", "19", "23", "25", "41", "52", "54", "73", "86"];

/** The five department rows exactly as they shipped before the expansion. */
const CORE_PRIOR: Record<string, { severity: number; stats: Record<string, number> }> = {
  "66": { severity: 5, stats: { dead: 92, injured: 1198, missing: 186, families_affected: 8796, people_affected: 18298, homes_destroyed: 3858, homes_damaged: 18199, buildings_collapsed: 48, schools_damaged: 618, community_centers: 215, health_centers: 61, ped_bridges: 1, road_bridges: 6, roads_affected: 58, aqueducts: 12, airports: 1 } },
  "63": { severity: 4, stats: { dead: 58, injured: 762, missing: 84, families_affected: 5691, people_affected: 11840, homes_destroyed: 2496, homes_damaged: 11776, buildings_collapsed: 31, schools_damaged: 400, community_centers: 139, health_centers: 39, ped_bridges: 0, road_bridges: 4, roads_affected: 34, aqueducts: 8, airports: 1 } },
  "27": { severity: 4, stats: { dead: 48, injured: 615, missing: 129, families_affected: 4657, people_affected: 9687, homes_destroyed: 2042, homes_damaged: 9635, buildings_collapsed: 25, schools_damaged: 328, community_centers: 114, health_centers: 32, ped_bridges: 0, road_bridges: 5, roads_affected: 62, aqueducts: 14, airports: 1 } },
  "17": { severity: 3, stats: { dead: 42, injured: 561, missing: 62, families_affected: 4139, people_affected: 8610, homes_destroyed: 1816, homes_damaged: 8564, buildings_collapsed: 22, schools_damaged: 291, community_centers: 100, health_centers: 29, ped_bridges: 0, road_bridges: 3, roads_affected: 30, aqueducts: 6, airports: 1 } },
  "76": { severity: 2, stats: { dead: 25, injured: 358, missing: 35, families_affected: 2589, people_affected: 5381, homes_destroyed: 1135, homes_damaged: 5352, buildings_collapsed: 14, schools_damaged: 182, community_centers: 63, health_centers: 18, ped_bridges: 0, road_bridges: 2, roads_affected: 19, aqueducts: 4, airports: 1 } },
};

describe("zone fixture · 14-department expansion", () => {
  test("all 14 affected departments are present, once each", () => {
    const codes = depts.map((d) => d.dept_code);
    expect(new Set(codes)).toEqual(new Set([...CORE, ...SECONDARY]));
    expect(codes).toHaveLength(14);
  });

  test("DIVIPOLA discipline: dept codes 2-digit, muni codes 5-digit under a listed department", () => {
    const deptCodes = new Set(depts.map((d) => d.dept_code));
    for (const d of depts) expect([d.dept_name, d.dept_code]).toEqual([d.dept_name, expect.stringMatching(/^\d{2}$/)]);
    for (const m of munis) {
      expect(m.municipality_code).toMatch(/^\d{5}$/);
      expect([m.municipality, m.municipality_code.slice(0, 2)]).toEqual([m.municipality, m.dept_code]);
      expect([m.municipality, deptCodes.has(m.dept_code)]).toEqual([m.municipality, true]);
    }
  });

  test("severities are in range; the periphery reads 1–2", () => {
    for (const z of zones) {
      expect([z.dept_name, z.municipality ?? null, [1, 2, 3, 4, 5].includes(z.severity)]).toEqual([z.dept_name, z.municipality ?? null, true]);
    }
    for (const code of SECONDARY) {
      const d = depts.find((x) => x.dept_code === code)!;
      expect([code, d.severity <= 2]).toEqual([code, true]);
    }
  });

  test("the core five departments are unchanged against their pre-expansion values", () => {
    for (const [code, prior] of Object.entries(CORE_PRIOR)) {
      const d = depts.find((x) => x.dept_code === code)!;
      expect([code, d.severity]).toEqual([code, prior.severity]);
      expect([code, d.stats]).toEqual([code, prior.stats]);
    }
  });

  test("secondary departments carry no stats — the national demo split stays exact", () => {
    for (const code of SECONDARY) {
      const d = depts.find((x) => x.dept_code === code)!;
      expect([code, d.stats]).toEqual([code, undefined]);
    }
  });

  test("every new fact-bearing entry has citation ids that resolve", () => {
    const records = new Set(load("citations-colombia.json").citations.map((c: any) => c.id));
    const NEW_ROWS = [
      ...SECONDARY.map((code) => depts.find((d) => d.dept_code === code)!),
      ...["76246", "76126", "27745", "27660", "05789", "19001"].map(
        (mc) => munis.find((m) => m.municipality_code === mc)!,
      ),
    ];
    for (const z of NEW_ROWS) {
      expect([z.dept_name, z.municipality ?? null, (z.citation_ids ?? []).length > 0]).toEqual([z.dept_name, z.municipality ?? null, true]);
    }
    for (const z of zones) {
      for (const id of z.citation_ids ?? []) {
        expect([z.dept_name, z.municipality ?? null, id, records.has(id)]).toEqual([z.dept_name, z.municipality ?? null, id, true]);
      }
    }
    // the envelope's citation list resolves too
    for (const id of file.citations) expect([id, records.has(id)]).toEqual([id, true]);
  });

  test("the enrichment municipalities are present with their real facts", () => {
    const byCode = new Map(munis.map((m) => [m.municipality_code, m]));
    expect(byCode.get("76246")?.municipality).toBe("El Cairo"); // ~80% of homes destroyed — severity 5
    expect(byCode.get("76246")?.severity).toBe(5);
    expect(byCode.get("27745")?.municipality).toBe("Sipí"); // 4–5 of 65 homes intact
    expect(byCode.get("27745")?.severity).toBe(5);
    expect(byCode.get("76126")?.municipality).toBe("Calima (El Darién)"); // school collapse
    // Antioquia's single UNGRD death is a department-level figure with no
    // municipality in the record; Támesis is a representative Antioquia row
    // [ASSUMPTION] and must carry no stats.
    expect(byCode.get("05789")?.municipality).toBe("Támesis");
    expect(byCode.get("05789")?.stats).toBeUndefined();
    expect(byCode.get("19001")?.municipality).toBe("Popayán");
    // the epicentre municipality registered ZERO deaths
    const sjp = byCode.get("27660")!;
    expect(sjp.municipality).toBe("San José del Palmar");
    expect(sjp.stats?.dead).toBe(0);
    expect(sjp.epicentro_km).toBeLessThan(10);
  });

  // SGC publishes San José del Palmar + ~103 km depth; the point coordinates
  // (4°50'N 76°14'O) are an [ASSUMPTION] placing the epicentre inside that
  // municipality, ~1.1 km from the USGS point (4.8436, -76.2422).
  test("the epicentre is San José del Palmar (SGC) at ~103 km; point coords are the repo's [ASSUMPTION]", () => {
    expect(COLOMBIA_EPICENTER.lat).toBeCloseTo(4.8333, 3);
    expect(COLOMBIA_EPICENTER.lng).toBeCloseTo(-76.2333, 3);
    expect(COLOMBIA_EPICENTER.depth_km).toBe(103);
    expect(COLOMBIA_EPICENTER.magnitude).toBe(7.4);
    // and every zone's distance agrees with its own coordinates (±2 km)
    const R = 6371;
    const rad = (d: number) => (d * Math.PI) / 180;
    for (const z of zones) {
      if (z.lat == null || z.lng == null || z.epicentro_km == null) continue;
      const dLat = rad(z.lat - COLOMBIA_EPICENTER.lat);
      const dLng = rad(z.lng - COLOMBIA_EPICENTER.lng);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(COLOMBIA_EPICENTER.lat)) * Math.cos(rad(z.lat)) * Math.sin(dLng / 2) ** 2;
      const km = 2 * R * Math.asin(Math.sqrt(a));
      expect([z.dept_name, z.municipality ?? null, Math.abs(km - z.epicentro_km) < 2]).toEqual([z.dept_name, z.municipality ?? null, true]);
    }
  });

  test("the envelope stays honest: count matches and the file stays synthetic-labelled", () => {
    expect(file.count).toBe(zones.length);
    expect(file.synthetic).toBe(true);
    expect(file.source_note).toContain("14 departamentos");
  });
});
