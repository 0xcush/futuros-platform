// Tests for the deep seismic layer. Run with `bun test`.
//
// Like sala-model.test.ts, these read the actual baked files rather than
// stubs: what most needs protecting is that the catalogue really carries the
// mainshock and that the ShakeMap simplification stayed inside its contract
// (all levels kept, size bounded). If a re-ingest breaks either, this fails.

import { test, expect } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  buildTimeline,
  depthToken,
  formatHoursAfter,
  mmiRoman,
  mmiToken,
  modalBin,
  TIMELINE_MAG_FLOOR,
  type CatalogEvent,
  type PagerEstimatesFile,
  type SeismicCatalogFile,
  type ShakemapDepartmentsFile,
  type ShakemapIntensityFile,
} from "./seismic-deep-model";

const REAL = join(import.meta.dir, "../../../../../public/data/colombia/real");
const load = <T>(name: string): T => JSON.parse(readFileSync(join(REAL, name), "utf8")) as T;

const catalogFile = load<SeismicCatalogFile>("seismic-catalog.json");
const intensityFile = load<ShakemapIntensityFile>("shakemap-intensity.json");
const departmentsFile = load<ShakemapDepartmentsFile>("shakemap-departments.json");
const pagerFile = load<PagerEstimatesFile>("pager-estimates.json");

/* ─── Catalogue integrity ────────────────────────────────────────────────── */

test("every catalogue event carries the full field set", () => {
  expect(catalogFile.synthetic).toBe(false);
  expect(catalogFile.count).toBe(catalogFile.events.length);
  for (const e of catalogFile.events) {
    expect(e.event_id.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(e.time))).toBe(false);
    expect(e.magnitude).toBeGreaterThanOrEqual(2.5);
    expect(e.magnitude).toBeLessThanOrEqual(10);
    expect(e.depth_km).toBeGreaterThanOrEqual(0);
    expect(e.lat).toBeGreaterThanOrEqual(2.5);
    expect(e.lat).toBeLessThanOrEqual(7.5);
    expect(e.lng).toBeGreaterThanOrEqual(-78.5);
    expect(e.lng).toBeLessThanOrEqual(-74);
    expect(typeof e.place).toBe("string");
    expect(e.magnitude_type.length).toBeGreaterThan(0);
  }
});

test("the mainshock is present, unique, and is the M7.4 mww at hour zero", () => {
  const mains = catalogFile.events.filter((e) => e.is_mainshock);
  expect(mains).toHaveLength(1);
  const main = mains[0];
  expect(main.event_id).toBe("us6000tjl2");
  expect(main.magnitude).toBe(7.4);
  expect(main.magnitude_type).toBe("mww");
  expect(main.hours_after_mainshock).toBe(0);
  // No event in the window outranks it, and none precedes the window's logic.
  expect(Math.max(...catalogFile.events.map((e) => e.magnitude))).toBe(main.magnitude);
});

test("the catalogue states its teleseismic floor rather than posing as complete", () => {
  expect(catalogFile.ingest.status).toBe("live");
  expect(catalogFile.ingest.note).toMatch(/piso/i);
  expect(catalogFile.source_note).toMatch(/SGC/);
});

/* ─── ShakeMap simplification bounds ─────────────────────────────────────── */

test("the baked contour file stays under the 300 KB overlay budget", () => {
  const bytes = statSync(join(REAL, "shakemap-intensity.json")).size;
  expect(bytes).toBeLessThan(300 * 1024);
  expect(bytes).toBeGreaterThan(0);
});

test("contours carry valid MMI levels in half-degree steps, ascending", () => {
  expect(intensityFile.contours.length).toBeGreaterThan(0);
  let prev = 0;
  for (const c of intensityFile.contours) {
    expect(c.mmi).toBeGreaterThanOrEqual(1);
    expect(c.mmi).toBeLessThanOrEqual(12);
    expect((c.mmi * 2) % 1).toBe(0); // USGS publishes isolines at 0.5 MMI
    expect(c.mmi).toBeGreaterThan(prev);
    prev = c.mmi;
    for (const ring of c.rings) {
      expect(ring.length).toBeGreaterThanOrEqual(2);
      for (const [lng, lat] of ring) {
        expect(lng).toBeGreaterThanOrEqual(-180);
        expect(lng).toBeLessThanOrEqual(180);
        expect(lat).toBeGreaterThanOrEqual(-90);
        expect(lat).toBeLessThanOrEqual(90);
      }
    }
  }
});

test("per-department intensity covers the five departments with sane MMI", () => {
  expect(new Set(departmentsFile.departments.map((d) => d.dept_code))).toEqual(
    new Set(["27", "66", "63", "17", "76"]),
  );
  for (const d of departmentsFile.departments) {
    expect(d.max_mmi).toBeGreaterThanOrEqual(1);
    expect(d.max_mmi).toBeLessThanOrEqual(12);
    expect(d.at_municipality.length).toBeGreaterThan(0);
    expect(d.municipalities_sampled).toBeGreaterThan(0);
  }
});

/* ─── Timeline transform ─────────────────────────────────────────────────── */

const ev = (over: Partial<CatalogEvent>): CatalogEvent => ({
  event_id: "x",
  time: "2026-08-10T12:34:28.125Z",
  magnitude: 4,
  magnitude_type: "mb",
  depth_km: 100,
  lat: 4.8,
  lng: -76.2,
  place: "test",
  url: "https://example.org",
  is_mainshock: false,
  hours_after_mainshock: 0,
  ...over,
});

test("the timeline pins the mainshock at x=0 and scales magnitudes to unit space", () => {
  const layout = buildTimeline([
    ev({ event_id: "m", magnitude: 7.4, magnitude_type: "mww", is_mainshock: true }),
    ev({ event_id: "a", magnitude: 5, hours_after_mainshock: 0.73 }),
    ev({ event_id: "b", magnitude: 4.2, hours_after_mainshock: 27.15 }),
  ]);
  expect(layout.points[0].x).toBe(0);
  expect(layout.hoursDomain[0]).toBe(0);
  // Domain end rounds up to the next 12 h, so 27.15 h → 36 h.
  expect(layout.hoursDomain[1]).toBe(36);
  expect(layout.magDomain).toEqual([TIMELINE_MAG_FLOOR, 8]);
  // The mainshock tops the scale; every y stays inside the unit box.
  const main = layout.points.find((p) => p.event.is_mainshock)!;
  expect(main.y).toBeCloseTo((7.4 - 2.5) / 5.5, 5);
  for (const p of layout.points) {
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThanOrEqual(1);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeLessThanOrEqual(1);
  }
});

test("the timeline orders events by time and ticks every 12 h on short spans", () => {
  const layout = buildTimeline([
    ev({ event_id: "b", hours_after_mainshock: 27.15 }),
    ev({ event_id: "m", magnitude: 7.4, is_mainshock: true }),
  ]);
  expect(layout.points.map((p) => p.event.event_id)).toEqual(["m", "b"]);
  expect(layout.hourTicks).toEqual([0, 12, 24, 36]);
});

test("an empty catalogue still yields a drawable 24 h domain", () => {
  const layout = buildTimeline([]);
  expect(layout.points).toHaveLength(0);
  expect(layout.hoursDomain).toEqual([0, 24]);
});

test("the real catalogue lays out without leaving the unit box", () => {
  const layout = buildTimeline(catalogFile.events);
  expect(layout.points).toHaveLength(catalogFile.events.length);
  for (const p of layout.points) {
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThanOrEqual(1);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeLessThanOrEqual(1);
  }
});

/* ─── Encoding helpers ───────────────────────────────────────────────────── */

test("depth maps onto the sequential ramp, deeper darker", () => {
  expect(depthToken(10)).toBe("var(--seq-3)");
  expect(depthToken(50)).toBe("var(--seq-5)");
  expect(depthToken(98.5)).toBe("var(--seq-8)");
  expect(depthToken(110.3)).toBe("var(--seq-11)");
  expect(depthToken(600)).toBe("var(--seq-13)");
});

test("MMI helpers produce conventional roman degrees and ramp tokens", () => {
  expect(mmiRoman(7.9)).toBe("VIII");
  expect(mmiRoman(5.4)).toBe("V");
  expect(mmiRoman(13)).toBe("XII");
  expect(mmiToken(3.5)).toBe("var(--seq-2)");
  expect(mmiToken(7.9)).toBe("var(--seq-11)");
});

test("hours-after labels read as offsets from T0", () => {
  expect(formatHoursAfter(0)).toBe("T0");
  expect(formatHoursAfter(27.15)).toBe("+27h");
  expect(formatHoursAfter(72)).toBe("+3d");
  expect(formatHoursAfter(75)).toBe("+3d 3h");
  expect(formatHoursAfter(-12)).toBe("−12h");
});

/* ─── PAGER honesty ──────────────────────────────────────────────────────── */

test("PAGER bakes as ranges with probabilities, and the modal bin is findable", () => {
  expect(pagerFile.estimates.length).toBeGreaterThan(0);
  for (const e of pagerFile.estimates) {
    expect(["fatality", "economic"]).toContain(e.metric);
    expect(e.bins.length).toBeGreaterThan(0);
    const total = e.bins.reduce((s, b) => s + b.probability, 0);
    expect(total).toBeGreaterThan(0.95); // a probability distribution, not decoration
    expect(total).toBeLessThan(1.05);
    const modal = modalBin(e.bins)!;
    expect(Math.max(...e.bins.map((b) => b.probability))).toBe(modal.probability);
  }
  expect(pagerFile.source_note).toMatch(/modelo/i);
  expect(modalBin([])).toBeUndefined();
});
