import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AffectedZone, DamnificadoHousehold, Shelter } from "@/types/colombia";
import {
  OCCUPANCY_CRITICAL_PCT,
  byDepartment,
  capacityGaps,
  householdsByShelter,
  networkStats,
  occupancyTone,
} from "./capacity";

/**
 * The capacity planner tells a government where to open the next shelter. Two
 * things therefore have to hold and stay held: the arithmetic must reconcile
 * with the fixtures it reads, and the ranking must be reproducible, because a
 * recommendation that reorders between two viewings of the same data is not a
 * recommendation.
 */

const ROOT = join(import.meta.dir, "../../../..");
const read = <T,>(file: string, key: string): T[] =>
  JSON.parse(readFileSync(join(ROOT, "public/data/colombia/fixtures", file), "utf8"))[key];

const shelters = read<Shelter>("shelters.json", "shelters");
const zones = read<AffectedZone>("affected-zones.json", "zones");
const households = read<DamnificadoHousehold>("households.json", "households");

describe("network stats", () => {
  test("reconcile with the shelter fixture", () => {
    const s = networkStats(shelters);
    expect(s.shelters).toBe(42);
    expect(s.capacity).toBe(8950);
    expect(s.occupancy).toBe(8255);
    expect(s.occupancy_pct).toBeCloseTo(92.23, 2);
  });

  test("free places ignore the overflow of shelters that are already over capacity", () => {
    const s = networkStats(shelters);
    // A naive capacity − occupancy would report 695 network-wide free places by
    // letting the 13 over-full shelters lend their negative slack to the rest.
    expect(s.capacity - s.occupancy).toBe(695);
    expect(s.free_places).toBe(961);
    expect(s.over_capacity).toBe(13);
    expect(s.crowded).toBe(15);
  });

  test("tone thresholds match the ones the legend publishes", () => {
    expect(occupancyTone(60)).toBe("ok");
    expect(occupancyTone(84.9)).toBe("ok");
    expect(occupancyTone(85)).toBe("warn");
    expect(occupancyTone(OCCUPANCY_CRITICAL_PCT)).toBe("warn");
    expect(occupancyTone(100.1)).toBe("bad");
  });

  test("departments roll up by people sheltered, Risaralda first", () => {
    const rows = byDepartment(shelters, zones);
    expect(rows.map((r) => r.dept_code)).toEqual(["66", "63", "27", "17", "76"]);
    expect(rows[0].dept_name).toBe("Risaralda");
    expect(rows.reduce((s, r) => s + r.occupancy, 0)).toBe(networkStats(shelters).occupancy);
  });
});

describe("capacity planner", () => {
  const gaps = capacityGaps(zones, shelters);

  test("covers every municipality with destroyed homes and no department rows", () => {
    expect(gaps).toHaveLength(32);
    expect(gaps.every((g) => g.municipality_code.length === 5)).toBe(true);
  });

  test("ranks the five worst shortfalls deterministically", () => {
    expect(gaps.slice(0, 5).map((g) => g.municipality)).toEqual([
      "Armenia",
      "Pereira",
      "Pueblo Rico",
      "Tadó",
      "Mistrató",
    ]);
    expect(gaps[0].deficit).toBe(1548);
    expect(gaps[0].demand).toBe(1559);
    expect(gaps[0].free_places).toBe(11);
  });

  test("flags the municipalities with destroyed homes and no shelter at all", () => {
    const none = gaps.filter((g) => g.no_shelters);
    expect(none.map((g) => g.municipality).sort()).toEqual(["Buenaventura", "Cali"]);
    expect(none.every((g) => g.installed_capacity === 0 && g.coverage_pct === 0)).toBe(true);
  });

  test("the published formula holds on every row", () => {
    for (const g of gaps) {
      expect(g.deficit).toBe(g.demand - g.free_places);
      expect(g.demand).toBe(Math.round(g.homes_destroyed * g.people_per_home));
      expect(g.coverage_pct).toBeLessThanOrEqual(100);
      expect(g.free_places).toBeGreaterThanOrEqual(0);
    }
  });

  test("is stable across runs", () => {
    expect(capacityGaps(zones, shelters).map((g) => g.municipality_code)).toEqual(
      gaps.map((g) => g.municipality_code),
    );
  });
});

describe("household linkage", () => {
  test("counts the synthetic registry against the shelters it points at", () => {
    const linked = householdsByShelter(households);
    expect(linked.size).toBe(25);
    const totalHouseholds = [...linked.values()].reduce((s, v) => s + v.households, 0);
    expect(totalHouseholds).toBe(households.filter((h) => h.shelter_id).length);
    const ids = new Set(shelters.map((s) => s.shelter_id));
    expect([...linked.keys()].every((id) => ids.has(id))).toBe(true);
  });
});
