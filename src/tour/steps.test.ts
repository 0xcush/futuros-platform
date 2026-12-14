// Invariants over the tour step table. These catch the failure modes that are
// invisible until a user walks the tour: a chapter with no beats, a demo target
// that no longer exists in the baked data, a step that renders a copy key
// nobody wrote.

import { test, expect } from "bun:test";
import {
  DEMO,
  STEPS,
  CHAPTERS,
  stepsFor,
  effectiveLayout,
  chapterOfIndex,
  firstIndexOfChapter,
  copyKey,
} from "./steps";
import { placeCard } from "./placement";
import { PARAMETERS } from "@/data/parameters";
import { COUNTRIES } from "@/data/geographies";

test("the tour is 8 beats across 4 chapters", () => {
  expect(STEPS).toHaveLength(8);
  expect(CHAPTERS).toHaveLength(4);
});

test("every chapter has at least one beat and every beat belongs to a declared chapter", () => {
  const chapterIds = new Set(CHAPTERS.map((c) => c.id));
  for (const c of CHAPTERS) expect(c.steps.length).toBeGreaterThan(0);
  for (const s of STEPS) expect(chapterIds.has(s.chapter)).toBe(true);
});

test("CHAPTERS and STEPS agree on order and membership", () => {
  expect(CHAPTERS.flatMap((c) => c.steps)).toEqual(STEPS.map((s) => s.id));
});

test("step ids are unique", () => {
  expect(new Set(STEPS.map((s) => s.id)).size).toBe(STEPS.length);
});

test("mobile drops only the map beat", () => {
  const mobile = stepsFor(true).map((s) => s.id);
  const desktop = stepsFor(false).map((s) => s.id);
  expect(desktop).toHaveLength(8);
  expect(mobile).toHaveLength(7);
  expect(mobile).not.toContain("map");
  expect(desktop.filter((id) => !mobile.includes(id))).toEqual(["map"]);
});

test("every chapter survives on mobile", () => {
  const mobileChapters = new Set(stepsFor(true).map((s) => s.chapter));
  for (const c of CHAPTERS) expect(mobileChapters.has(c.id)).toBe(true);
});

test("anchored steps declare a target, overlay steps do not", () => {
  for (const s of STEPS) {
    if (s.layout === "anchored") expect(typeof s.target).toBe("string");
    else expect(s.target).toBeUndefined();
  }
});

test("the demo country exists in the baked geographies", () => {
  expect(COUNTRIES.some((c) => c.iso3 === DEMO.iso)).toBe(true);
});

test("the demo parameter exists in the parameter table", () => {
  expect(PARAMETERS.some((p) => p.slug === DEMO.param)).toBe(true);
});

test("the demo pilot exists in the baked pilots index and belongs to the demo country", async () => {
  const raw = await Bun.file("public/data/pilots/_index.json").json();
  const items = Array.isArray(raw) ? raw : (raw.pilots ?? []);
  const hit = items.find((p: { slug: string }) => p.slug === DEMO.pilot);
  expect(hit).toBeDefined();
  expect(hit.country_primary_iso3).toBe(DEMO.iso);
});

test("the tour closes onto the regional atlas, not the pilot page it just visited", () => {
  // The pilots beat navigates to /pilotos/<slug>. If the finish beat declares no
  // route, "empezar a explorar" releases the visitor onto that pilot detail page
  // while the copy promises the atlas in regional view.
  const last = STEPS[STEPS.length - 1];
  expect(last.id).toBe("finish");
  expect(last.route).toBe("/atlas");
  expect(last.action).toBe("resetRegion");
});

test("the last beat on mobile also closes onto the atlas", () => {
  const mobile = stepsFor(true);
  expect(mobile[mobile.length - 1].route).toBe("/atlas");
});

test("every beat that names a route is preceded by a verb that gets it there", () => {
  // A route without an entry verb only works if the previous beat happened to
  // leave the app there - which is how the finish beat broke.
  for (const s of STEPS) {
    if (!s.route) continue;
    expect(typeof s.action).toBe("string");
  }
});

test("chapterOfIndex and firstIndexOfChapter round-trip on both viewports", () => {
  for (const isMobile of [false, true]) {
    for (const c of CHAPTERS) {
      const first = firstIndexOfChapter(c.id, isMobile);
      expect(first).toBeGreaterThanOrEqual(0);
      expect(chapterOfIndex(first, isMobile)).toBe(c.id);
    }
  }
});

test("chapterOfIndex clamps out-of-range indices instead of throwing", () => {
  expect(chapterOfIndex(-5, false)).toBe(CHAPTERS[0].id);
  expect(chapterOfIndex(999, false)).toBe(CHAPTERS[CHAPTERS.length - 1].id);
});

test("copyKey builds the namespaced key", () => {
  expect(copyKey("welcome", "title")).toBe("components-tour.step.welcome.title");
});

test("mobile resolves every beat to an overlay card", () => {
  // Spec §7: no spotlight geometry on phones, because the mobile atlas is a
  // bottom sheet with different anchors. `layout` stays the desktop intention;
  // `effectiveLayout` is what actually renders.
  for (const s of stepsFor(true)) {
    expect(effectiveLayout(s, true)).toBe("overlay");
  }
  expect(stepsFor(true).some((s) => s.layout === "anchored")).toBe(true);
});

test("desktop resolves to the beat's declared layout, unchanged", () => {
  for (const s of stepsFor(false)) {
    expect(effectiveLayout(s, false)).toBe(s.layout);
  }
});

test("effectiveLayout only ever returns a layout the cards know how to render", () => {
  for (const isMobile of [false, true]) {
    for (const s of STEPS) {
      expect(["overlay", "anchored"]).toContain(effectiveLayout(s, isMobile));
    }
  }
});

test("the pilots beat spotlights the hero band, not the full-height page root", async () => {
  // A `min-h-[100svh]` anchor measures as the whole viewport, and the
  // spotlight's 9999px dim then paints entirely off-screen: the beat renders
  // with no visible cutout at all. Pin the marker the route actually carries.
  const pilots = STEPS.find((s) => s.id === "pilots")!;
  expect(pilots.target).toBe("pilot-hero");
  const src = await Bun.file("src/routes/pilotos.$slug.tsx").text();
  expect(src).toContain(`data-tour="${pilots.target}"`);
  // The old marker is gone, so nothing can resurrect the full-viewport rect.
  expect(src).not.toContain('data-tour="pilot-detail"');
  // The anchor sits at the TOP of the page and spans the full width, so the
  // reserved column alone is not enough: the card has to clear the hero
  // vertically. This is the property `pin: "bottom-right"` used to proxy for,
  // now assertable without a DOM. Rect measured at 1440x900.
  const HERO = { top: 51, bottom: 226, left: 0, right: 1440 };
  const placed = placeCard(pilots, HERO, { w: 1440, h: 900 });
  expect(placed.mode).toBe("column");
  if (placed.mode !== "column") throw new Error("unreachable");
  expect(placed.top).toBeGreaterThanOrEqual(HERO.bottom + 18);
});
