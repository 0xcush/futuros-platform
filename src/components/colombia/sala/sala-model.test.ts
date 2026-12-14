// Model tests for the Colombia command center. Run with `bun test`.
//
// These read the real fixtures rather than hand-written stubs, because the
// thing most worth protecting is that the wall shows the balance the President
// actually read: if someone edits situation-reports.json, this file fails.

import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  AffectedZonesFile,
  AidShipmentsFile,
  PromisesFile,
  SheltersFile,
  SituationReportsFile,
} from "@/types/colombia";
import {
  KPI_SPECS,
  hourlyRate,
  newestReport,
  readKpi,
  readWall,
  reportBefore,
  sortReports,
} from "./kpi-model";
import {
  buildResponseRows,
  municipalitiesOf,
  municipalityKey,
  splitZones,
  sumStat,
  occupancyTone,
} from "./zone-model";
import { daysSince, metricProgress, sortPromises, statusProgress } from "./promise-model";

const FIXTURES = join(import.meta.dir, "../../../../public/data/colombia/fixtures");
const load = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURES, name), "utf8")) as T;

const reportsFile = load<SituationReportsFile>("situation-reports.json");
const zonesFile = load<AffectedZonesFile>("affected-zones.json");
const shipmentsFile = load<AidShipmentsFile>("aid-shipments.json");
const sheltersFile = load<SheltersFile>("shelters.json");
const promisesFile = load<PromisesFile>("promises.json");

/* ─── The balance itself ─────────────────────────────────────────────────── */

test("the newest report is the Aug-12 balance, transcribed exactly", () => {
  const latest = newestReport(reportsFile.reports)!;
  expect(latest.report_id).toBe("ungrd-2026-08-12-alocucion");
  expect(latest.provenance).toBe("oficial_transcrito");
  expect(latest.citation_id).toBeTruthy();
  expect(latest.figures).toEqual({
    dead: 265,
    injured: 3494,
    missing: 496,
    families_affected: 25872,
    people_affected: 53816,
    homes_destroyed: 11347,
    homes_damaged: 53526,
    buildings_collapsed: 140,
    schools_damaged: 1819,
    community_centers: 631,
    health_centers: 179,
    ped_bridges: 1,
    road_bridges: 20,
    roads_affected: 203,
    aqueducts: 44,
    airports: 5,
  });
});

test("the wall covers all sixteen counters exactly once", () => {
  const latest = newestReport(reportsFile.reports)!;
  const keys = KPI_SPECS.map((s) => s.key);
  expect(new Set(keys).size).toBe(16);
  expect(new Set(keys)).toEqual(new Set(Object.keys(latest.figures)));
  expect(KPI_SPECS.filter((s) => s.primary).map((s) => s.key)).toEqual(["missing"]);
});

/* ─── Deltas and time travel ─────────────────────────────────────────────── */

test("a report is compared to the one before it, not to the newest", () => {
  const sorted = sortReports(reportsFile.reports);
  expect(sorted.map((r) => r.report_id)).toEqual([
    "ungrd-2026-08-10-2200",
    "ungrd-2026-08-11-2000",
    "ungrd-2026-08-12-alocucion",
  ]);
  expect(reportBefore(reportsFile.reports, sorted[0].report_id)).toBeUndefined();
  expect(reportBefore(reportsFile.reports, sorted[2].report_id)?.report_id).toBe(sorted[1].report_id);
});

test("the first report shows values with no delta rather than a delta of zero", () => {
  const first = sortReports(reportsFile.reports)[0];
  const wall = readWall(first, undefined);
  expect(wall.every((r) => r.delta === null && r.tone === null)).toBe(true);
  expect(wall.find((r) => r.spec.key === "dead")!.value).toBe(87);
});

test("a rising casualty counter is bad and a falling one is good", () => {
  const sorted = sortReports(reportsFile.reports);
  const spec = KPI_SPECS.find((s) => s.key === "dead")!;
  const rising = readKpi(spec, sorted[2], sorted[1]);
  expect(rising.delta).toBe(265 - 198);
  expect(rising.direction).toBe("up");
  expect(rising.tone).toBe("bad");

  const falling = readKpi(spec, sorted[1], sorted[2]);
  expect(falling.direction).toBe("down");
  expect(falling.tone).toBe("good");
});

test("the missing-persons rate keeps its real sign", () => {
  const sorted = sortReports(reportsFile.reports);
  // 401 -> 496 over 21h: still rising, so the subline must read positive.
  const rate = hourlyRate("missing", sorted[2], sorted[1])!;
  expect(rate).toBeGreaterThan(0);
  expect(rate).toBeCloseTo((496 - 401) / 21, 4);
  expect(hourlyRate("missing", sorted[0], undefined)).toBeNull();
});

/* ─── Geography ──────────────────────────────────────────────────────────── */

test("zones split into the 14 affected departments and their municipalities", () => {
  const { departments, municipalities } = splitZones(zonesFile.zones);
  expect(departments).toHaveLength(14);
  expect(municipalities.length).toBeGreaterThanOrEqual(25);
  expect(new Set(departments.map((d) => d.dept_code))).toEqual(
    new Set(["27", "66", "63", "17", "76", "05", "19", "23", "25", "41", "52", "54", "73", "86"]),
  );
  expect(municipalities.every((m) => Boolean(m.municipality_code && m.municipality))).toBe(true);
});

test("department figures reconcile with the national balance", () => {
  const { departments } = splitZones(zonesFile.zones);
  const latest = newestReport(reportsFile.reports)!;
  for (const key of ["dead", "missing", "homes_destroyed", "people_affected"] as const) {
    expect(sumStat(departments, key)).toBe(latest.figures[key]);
  }
});

test("a department drill-down lists its municipalities worst-first", () => {
  const risaralda = municipalitiesOf(zonesFile.zones, "66");
  expect(risaralda.length).toBeGreaterThan(0);
  expect(risaralda.every((m) => m.dept_code === "66")).toBe(true);
  expect(risaralda.map((m) => m.municipality)).toContain("Pereira");
  for (let i = 1; i < risaralda.length; i++) {
    expect(risaralda[i - 1].severity).toBeGreaterThanOrEqual(risaralda[i].severity);
  }
  expect(municipalitiesOf(zonesFile.zones, null)).toHaveLength(0);
});

test("municipality keys ignore accents and case", () => {
  expect(municipalityKey("Quibdó")).toBe(municipalityKey("QUIBDO"));
  expect(municipalityKey(" Belén de Umbría ")).toBe("belen de umbria");
});

/* ─── Response vs needs ──────────────────────────────────────────────────── */

test("the response strip joins aid and shelters onto every affected municipality", () => {
  const rows = buildResponseRows({
    zones: zonesFile.zones,
    shipments: shipmentsFile.shipments,
    shelters: sheltersFile.shelters,
  });
  expect(rows).toHaveLength(splitZones(zonesFile.zones).municipalities.length);
  for (let i = 1; i < rows.length; i++) {
    expect(rows[i - 1].severity).toBeGreaterThanOrEqual(rows[i].severity);
  }
  const pereira = rows.find((r) => r.municipality === "Pereira")!;
  expect(pereira.tons_delivered).toBeGreaterThan(0);
  expect(pereira.capacity).toBeGreaterThan(0);
  expect(pereira.occupancy_pct).toBeGreaterThan(0);
});

test("a municipality with no shipment reads null, never zero tons", () => {
  const rows = buildResponseRows({
    zones: zonesFile.zones,
    shipments: shipmentsFile.shipments,
    shelters: sheltersFile.shelters,
  });
  // Cali is in the fixture's affected set but is served by neither domain: it is
  // the exact case the "sin datos" cell exists for.
  const cali = rows.find((r) => r.municipality === "Cali")!;
  expect(cali.tons_delivered).toBeNull();
  expect(cali.capacity).toBeNull();
  expect(cali.occupancy_pct).toBeNull();
  expect(cali.shelters).toBe(0);
  // and its damage figures are still present, so the row is not empty
  expect(cali.people_affected).toBeGreaterThan(0);
});

test("the department filter narrows the strip", () => {
  const rows = buildResponseRows({
    zones: zonesFile.zones,
    shipments: shipmentsFile.shipments,
    shelters: sheltersFile.shelters,
    deptCode: "27",
  });
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every((r) => r.dept_code === "27")).toBe(true);
});

test("occupancy bands only fire above 85 percent", () => {
  expect(occupancyTone(null)).toBeNull();
  expect(occupancyTone(0.5)).toBeNull();
  expect(occupancyTone(0.9)).toBe("warn");
  expect(occupancyTone(1.4)).toBe("bad");
});

/* ─── Promises ───────────────────────────────────────────────────────────── */

test("every promise carries a verbatim quote and a citation", () => {
  expect(promisesFile.promises.length).toBeGreaterThanOrEqual(14);
  for (const p of promisesFile.promises) {
    expect(p.quote_es.length).toBeGreaterThan(20);
    expect(p.citation_id).toBeTruthy();
    expect(p.announced_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  }
});

test("the tracker surfaces the least-advanced promises first", () => {
  const mixed = [
    { ...promisesFile.promises[0], promise_id: "b", status: "cumplido" as const },
    { ...promisesFile.promises[0], promise_id: "a", status: "anunciado" as const },
  ];
  expect(sortPromises(mixed).map((p) => p.promise_id)).toEqual(["a", "b"]);
  expect(statusProgress("anunciado")).toBeCloseTo(0.2, 5);
  expect(statusProgress("cumplido")).toBe(1);
});

test("days since an announcement is measured from a caller-supplied clock", () => {
  expect(daysSince("2026-08-12", new Date("2026-08-13T12:00:00Z"))).toBe(1);
  expect(daysSince("2026-08-12", new Date("2026-08-11T00:00:00Z"))).toBe(0);
});

test("a countdown-to-zero metric reads as progress in the right direction", () => {
  expect(metricProgress({ label_es: "x", current: 496, target: 0, unit: "personas" })).toBe(0);
  expect(metricProgress({ label_es: "x", current: 0, target: 0, unit: "personas" })).toBe(1);
  expect(metricProgress({ label_es: "x", current: 50, target: 200, unit: "u" })).toBeCloseTo(0.25, 5);
});
