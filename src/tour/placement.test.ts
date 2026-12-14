// The reserved column, asserted without a DOM.
//
// The fixtures are rects MEASURED in Chromium against the running app at each
// width (h=900, non-isMobile, deviceScaleFactor 1), with the design applied.
// The end-to-end check is `scripts/tour-cover.mjs`, which walks the real tour in
// a browser; what lives here is the arithmetic that script would otherwise be
// the only guard on, plus the static guard that a `vacate` value cannot ship
// without the surface that consumes it.

import { test, expect } from "bun:test";
import { STEPS, stepsFor, effectiveLayout } from "./steps";
import { dockWidth, placeCard, intersectsColumn, type AnchorRect } from "./placement";
import type { TourStep } from "./types";

const WIDTHS = [768, 1024, 1280, 1440, 1600] as const;
const H = 900;

function beat(id: TourStep["id"]): TourStep {
  const s = STEPS.find((x) => x.id === id);
  if (!s) throw new Error(`no such beat: ${id}`);
  return s;
}

/**
 * Anchor rects as they measure ONCE THE COLUMN IS RESERVED, per width. The
 * vacating beats (`country`, `chat`) are recorded post-dock, because that is the
 * geometry the card is placed against; the beats with no `vacate` (`map`,
 * `pilots`) are unaffected by the tour and measure the same either way.
 */
const RECTS: Record<TourStep["id"], Partial<Record<number, AnchorRect>>> = {
  welcome: {},
  pillars: {},
  // The map pane: `flex-basis: 55%` in regional view, full height under the nav.
  map: {
    768: { top: 51, bottom: 900, left: 0, right: 422 },
    1024: { top: 51, bottom: 900, left: 0, right: 563 },
    1280: { top: 51, bottom: 900, left: 0, right: 704 },
    1440: { top: 51, bottom: 900, left: 0, right: 792 },
    1600: { top: 51, bottom: 900, left: 0, right: 880 },
  },
  // `parameter-block`, with the map pane widened to the column. 10,700-19,500px
  // tall, which is why the raw overlap percentage is meaningless on this beat
  // and `scripts/tour-cover.mjs` clips to the viewport before dividing. At 1600
  // the pane's own 30% (480px) already exceeds the 476px column, so `max()`
  // leaves the atlas alone there.
  country: {
    768: { top: 51, bottom: 19495, left: 336, right: 768 },
    1024: { top: 50, bottom: 17146, left: 348, right: 1024 },
    1280: { top: 51, bottom: 12575, left: 435, right: 1280 },
    1440: { top: 51, bottom: 11006, left: 476, right: 1440 },
    1600: { top: 51, bottom: 10715, left: 480, right: 1600 },
  },
  // The docked chat panel. Its `<aside>` is over-constrained on the inline axis
  // at every desktop breakpoint, so overriding `left` shrinks it: 1152 -> 820 at
  // 1440, 901 -> 615 at 1024, 734 -> 415 at 768.
  chat: {
    768: { top: 17, bottom: 883, left: 336, right: 751 },
    1024: { top: 26, bottom: 875, left: 348, right: 963 },
    1280: { top: 26, bottom: 875, left: 435, right: 1152 },
    1440: { top: 26, bottom: 875, left: 476, right: 1296 },
    1600: { top: 26, bottom: 875, left: 476, right: 1440 },
  },
  sovereign: {
    768: { top: 17, bottom: 883, left: 336, right: 751 },
    1024: { top: 26, bottom: 875, left: 348, right: 963 },
    1280: { top: 26, bottom: 875, left: 435, right: 1152 },
    1440: { top: 26, bottom: 875, left: 476, right: 1296 },
    1600: { top: 26, bottom: 875, left: 476, right: 1440 },
  },
  // `pilot-hero`: full width, bounded height, at the top of the pilot page.
  pilots: {
    768: { top: 51, bottom: 301, left: 0, right: 768 },
    1024: { top: 51, bottom: 245, left: 0, right: 1024 },
    1280: { top: 51, bottom: 226, left: 0, right: 1280 },
    1440: { top: 51, bottom: 226, left: 0, right: 1440 },
    1600: { top: 51, bottom: 226, left: 0, right: 1600 },
  },
  finish: {},
};

const overlaps = (
  card: { left: number; top: number; width: number; maxHeight: number },
  r: AnchorRect,
) =>
  Math.max(0, Math.min(card.left + card.width, r.right) - Math.max(card.left, r.left)) *
  Math.max(0, Math.min(card.top + card.maxHeight, r.bottom) - Math.max(card.top, r.top));

test("dockWidth is clamp(336, 34vw, 476) at every shipped width", () => {
  expect(WIDTHS.map(dockWidth)).toEqual([336, 348, 435, 476, 476]);
  // The card is the column minus its two 18px margins. 300 is the measured
  // floor at which the footer still renders every control.
  expect(WIDTHS.map((w) => dockWidth(w) - 36)).toEqual([300, 312, 399, 440, 440]);
});

test("dockWidth is a function of its argument and nothing else", () => {
  // The no-oscillation property, stated as a test. A dock width derived from a
  // MEASURED surface loops on the first frame: measure -> dock -> the surface
  // shrinks -> a free band appears -> un-dock -> the surface re-expands. So the
  // one input is the number passed in; nothing ambient may reach it.
  const g = globalThis as Record<string, unknown>;
  const saved = g.innerWidth;
  const first = dockWidth(1024);
  for (let i = 0; i < 100; i++) {
    g.innerWidth = 300 + i * 37;
    expect(dockWidth(1024)).toBe(first);
  }
  if (saved === undefined) delete g.innerWidth;
  else g.innerWidth = saved;
  // Monotonic and clamped on both ends, so no viewport produces a card that is
  // narrower than the 300px floor or wider than the 440px design width.
  for (let w = 320; w <= 2560; w += 7) {
    expect(dockWidth(w)).toBeGreaterThanOrEqual(336);
    expect(dockWidth(w)).toBeLessThanOrEqual(476);
    expect(dockWidth(w)).toBeGreaterThanOrEqual(dockWidth(w - 7));
  }
});

test("no anchored beat's card overlaps its own anchor, at any shipped width", () => {
  for (const s of STEPS) {
    if (s.layout !== "anchored") continue;
    for (const w of WIDTHS) {
      const r = RECTS[s.id][w];
      expect(r).toBeDefined();
      const p = placeCard(s, r!, { w, h: H });
      expect(p.mode).toBe("column");
      if (p.mode !== "column") continue;
      expect(overlaps(p, r!)).toBe(0);
    }
  }
});

test("the horizontal placement does not depend on the anchor's rect", () => {
  // The no-jump property: on a beat that opens a panel or navigates, `useAnchor`
  // returns null for the first frames. The card must already be in its final
  // column then, and must not move when the rect lands.
  //
  // There is exactly one exception, and it is asserted separately below: a
  // bounded anchor whose free band is too short for the column card widens it.
  // That branch cannot fire at any shipped width on a 900px-tall viewport, so
  // this loop covers every beat unconditionally at H.
  for (const s of STEPS) {
    if (!s.dock) continue;
    for (const w of WIDTHS) {
      const withoutRect = placeCard(s, null, { w, h: H });
      const withRect = placeCard(s, RECTS[s.id][w]!, { w, h: H });
      expect(withoutRect.mode).toBe("column");
      expect(withRect.mode).toBe("column");
      if (withoutRect.mode !== "column" || withRect.mode !== "column") continue;
      expect(withRect.left).toBe(withoutRect.left);
      expect(withRect.width).toBe(withoutRect.width);
    }
  }
});

test("a vacating beat is never pushed below its anchor", () => {
  // The rect clause is for BOUNDED anchors only. `chat-panel` and
  // `parameter-block` are cleared by the surface giving the column up, so their
  // cards stay at the top of the column whatever the rect says.
  for (const id of ["country", "chat", "sovereign"] as const) {
    const s = beat(id);
    expect(s.vacate).toBeDefined();
    for (const w of WIDTHS) {
      const p = placeCard(s, RECTS[id][w]!, { w, h: H });
      if (p.mode !== "column") throw new Error("expected a column placement");
      expect(p.top).toBe(60);
    }
  }
});

test("the pilots card clears its bounded anchor vertically instead of reflowing the page", () => {
  const pilots = beat("pilots");
  expect(pilots.vacate).toBeUndefined();
  for (const w of WIDTHS) {
    const r = RECTS.pilots[w]!;
    const p = placeCard(pilots, r, { w, h: H });
    if (p.mode !== "column") throw new Error("expected a column placement");
    expect(p.top).toBe(r.bottom + 18);
    // And it still fits: the card keeps at least its 300px usable height.
    expect(p.maxHeight).toBeGreaterThanOrEqual(300);
  }
});

test("the map beat needs no clause at all: the pane never reaches the column", () => {
  const map = beat("map");
  for (const w of WIDTHS) {
    const r = RECTS.map[w]!;
    expect(intersectsColumn(r, "right", dockWidth(w), w)).toBe(false);
    const p = placeCard(map, r, { w, h: H });
    if (p.mode !== "column") throw new Error("expected a column placement");
    expect(p.top).toBe(60);
  }
});

test("a short viewport widens the card into the free band instead of covering the anchor", () => {
  // The regression this replaces: below 637px of viewport this beat returned an
  // overlay, and the OverlayCard's `bg-black/82` sheet covered 69.8% of the hero
  // the beat is about (measured at 768x640) - against the 26.3% the whole change
  // exists to fix. The band below the anchor is clear of it by construction, so
  // the card takes the band's full WIDTH rather than giving the band up.
  const pilots = beat("pilots");
  const hero = { top: 51, bottom: 301, left: 0, right: 768 };
  const at = (h: number) => placeCard(pilots, hero, { w: 768, h });

  // Card top is 301 + 18 = 319, and the band runs from there to h - 18, so the
  // band is h - 337. 679px of viewport leaves exactly the 342px the column card
  // needs to show its title and a line of its lede without scrolling.
  const roomy = at(679);
  if (roomy.mode !== "column") throw new Error("expected a column placement");
  expect(roomy.width).toBe(300);
  expect(roomy.left).toBe(768 - 336 + 18);

  // One pixel shorter and the column card no longer clears that bar, so it
  // gives up the column and takes the band's full width, where the same content
  // fits in 258px.
  for (const h of [678, 640, 600, 595]) {
    const p = at(h);
    if (p.mode !== "column") throw new Error(`expected a column placement at h=${h}`);
    expect(p.left).toBe(18);
    expect(p.width).toBe(768 - 36);
    expect(p.top).toBe(319);
    // Still entirely below the anchor, so it covers none of it.
    expect(overlaps(p, hero)).toBe(0);
    expect(p.maxHeight).toBeGreaterThanOrEqual(258);
  }

  // Below 258px of band even the wide card cannot hold its own chrome plus a
  // line of copy, and the beat gives up and takes the overlay. 595 is the last
  // viewport that holds; the branch is documented on MIN_BAND. Both bars moved
  // by the same +16 when the advance control became an accent block on every
  // beat rather than on the last one alone.
  expect(at(594).mode).toBe("overlay");
  expect(at(500).mode).toBe("overlay");
});

test("phones never render a column, and the arithmetic says they could not", () => {
  // Three gates keep phones untouched: `effectiveLayout` degrades every beat to
  // an overlay, only AnchoredCard calls placeCard, and `--tour-dock-w` is never
  // published because the vacate effect reads the RESOLVED layout. The first is
  // the one assertable here.
  for (const s of stepsFor(true)) {
    expect(effectiveLayout(s, true)).toBe("overlay");
  }
  // And it could not be otherwise: a 336px column beside a 300px card needs
  // 636px, against a 390px phone viewport. Fixing the phone means a different
  // surface (a peek sheet), not a narrower column.
  expect(dockWidth(390) + 300).toBeGreaterThan(390);
});

test("every declared vacate has the surface consumer that empties its column", async () => {
  // Without this, a forgotten consumer fails SILENTLY and identically to the bug
  // this whole change exists to fix: the card moves into a column nothing
  // vacated, and lands right back on top of the anchor.
  //
  // Both consumers live in `src/styles/tour.css`, which is also where the
  // attribute contract is documented. The orchestrator has to actually load it,
  // or every rule below is inert.
  const css = await Bun.file("src/styles/tour.css").text();
  const orchestrator = await Bun.file("src/components/AtlasOnboarding.tsx").text();
  expect(orchestrator).toContain('import "@/styles/tour.css"');
  const surfaceSources: Record<string, string> = {
    "chat-panel": await Bun.file("src/components/chat/ChatPanel.tsx").text(),
    map: await Bun.file("src/routes/atlas.tsx").text(),
  };
  let checked = 0;
  for (const s of STEPS) {
    if (!s.vacate) continue;
    expect(s.dock).toBeDefined();
    checked++;
    expect(css).toContain(`html[data-tour-vacate="${s.vacate}-${s.dock}"]`);
    if (s.vacate === "panel") {
      // The beat has to name a surface that actually carries the marker the CSS
      // rule selects.
      expect(s.target).toBeDefined();
      expect(css).toContain(`[data-tour="${s.target}"] {`);
      expect(surfaceSources[s.target!]).toContain(`data-tour="${s.target}"`);
    }
    if (s.vacate === "panes") {
      // The atlas pane split gives the column up through a `min-width` on the
      // MAP pane, which clamps the flex item's used size up to the column while
      // leaving the inline `flex-basis` the atlas computes untouched.
      expect(css).toContain('[data-tour="map"] { min-width: var(--tour-dock-w); }');
      expect(surfaceSources.map).toContain('data-tour="map"');
    }
  }
  expect(checked).toBeGreaterThan(0);
});

test("the card's box always stays inside the viewport", () => {
  for (const s of STEPS) {
    if (!s.dock) continue;
    for (const w of WIDTHS) {
      for (const h of [600, 640, 680, 700, 900]) {
        const p = placeCard(s, RECTS[s.id][w] ?? null, { w, h });
        if (p.mode !== "column") continue;
        expect(p.left).toBeGreaterThanOrEqual(18);
        expect(p.left + p.width).toBeLessThanOrEqual(w - 18);
        expect(p.top).toBeGreaterThanOrEqual(60);
        expect(p.top + p.maxHeight).toBeLessThanOrEqual(h);
      }
    }
  }
});
