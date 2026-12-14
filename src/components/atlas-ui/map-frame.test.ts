import { describe, expect, test } from "bun:test";
import { LATAM_LAND, containToAspect, expandToPane, type ViewBox } from "./map-frame";

/** Screen px of a viewBox point, for a pane drawn with preserveAspectRatio="meet". */
function toScreen(vb: ViewBox, paneW: number, paneH: number, x: number, y: number) {
  const s = Math.min(paneW / vb.w, paneH / vb.h);
  const offX = (paneW - vb.w * s) / 2;
  const offY = (paneH - vb.h * s) / 2;
  return { x: offX + (x - vb.x) * s, y: offY + (y - vb.y) * s };
}

// 390×844 phone, rem 17px: TopNav 51px + 8px gap above; tab bar 51px, half
// sheet 58% of 844, 8px gap below. These are the numbers the atlas measures.
const PANE_W = 390;
const PANE_H = 844;
const TOP = 59;
const BOTTOM = 51 + 0.58 * 844 + 8;
const BAND_H = PANE_H - TOP - BOTTOM;

describe("containToAspect", () => {
  test("contains the whole box at the requested aspect", () => {
    for (const aspect of [0.3, 0.82, 1, 1.65, 3]) {
      const out = containToAspect(LATAM_LAND, aspect);
      expect(out.w / out.h).toBeCloseTo(aspect, 6);
      expect(out.x).toBeLessThanOrEqual(LATAM_LAND.x + 1e-9);
      expect(out.y).toBeLessThanOrEqual(LATAM_LAND.y + 1e-9);
      expect(out.x + out.w).toBeGreaterThanOrEqual(LATAM_LAND.x + LATAM_LAND.w - 1e-9);
      expect(out.y + out.h).toBeGreaterThanOrEqual(LATAM_LAND.y + LATAM_LAND.h - 1e-9);
    }
  });
});

describe("expandToPane", () => {
  test("puts the whole LATAM land box inside the band above a half sheet", () => {
    const band = containToAspect(LATAM_LAND, PANE_W / BAND_H);
    const vb = expandToPane(band, PANE_W, PANE_H, TOP, BAND_H);
    // The pane viewBox has the pane's own aspect, so `meet` never letterboxes.
    expect(vb.w / vb.h).toBeCloseTo(PANE_W / PANE_H, 6);
    const tl = toScreen(vb, PANE_W, PANE_H, LATAM_LAND.x, LATAM_LAND.y);
    const br = toScreen(vb, PANE_W, PANE_H, LATAM_LAND.x + LATAM_LAND.w, LATAM_LAND.y + LATAM_LAND.h);
    expect(tl.y).toBeGreaterThanOrEqual(TOP - 0.5);
    expect(br.y).toBeLessThanOrEqual(TOP + BAND_H + 0.5);
    expect(tl.x).toBeGreaterThanOrEqual(-0.5);
    expect(br.x).toBeLessThanOrEqual(PANE_W + 0.5);
  });

  test("a frame narrower or wider than the band still lands centred in it", () => {
    const narrow: ViewBox = { x: 400, y: 500, w: 60, h: 300 }; // Chile-like
    const wide: ViewBox = { x: 50, y: 120, w: 240, h: 40 }; // capped-height frame
    for (const f of [narrow, wide]) {
      const vb = expandToPane(f, PANE_W, PANE_H, TOP, BAND_H);
      expect(vb.w / vb.h).toBeCloseTo(PANE_W / PANE_H, 6);
      const c = toScreen(vb, PANE_W, PANE_H, f.x + f.w / 2, f.y + f.h / 2);
      expect(c.x).toBeCloseTo(PANE_W / 2, 3);
      expect(c.y).toBeCloseTo(TOP + BAND_H / 2, 3);
      const tl = toScreen(vb, PANE_W, PANE_H, f.x, f.y);
      const br = toScreen(vb, PANE_W, PANE_H, f.x + f.w, f.y + f.h);
      expect(tl.y).toBeGreaterThanOrEqual(TOP - 0.5);
      expect(br.y).toBeLessThanOrEqual(TOP + BAND_H + 0.5);
    }
  });

  test("zero insets are the identity for a pane-aspect frame", () => {
    const f: ViewBox = { x: 10, y: 20, w: 390, h: 844 };
    const vb = expandToPane(f, PANE_W, PANE_H, 0, PANE_H);
    expect(vb.x).toBeCloseTo(f.x, 6);
    expect(vb.y).toBeCloseTo(f.y, 6);
    expect(vb.w).toBeCloseTo(f.w, 6);
    expect(vb.h).toBeCloseTo(f.h, 6);
  });
});
