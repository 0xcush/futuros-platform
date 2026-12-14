// Pure framing helpers for MapPane's inset ("band") framing on phones. Kept out
// of the component so the arithmetic is testable without a DOM.

export interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The land extent of every shape in /atlas/shapes.js, in projected units,
 * measured off the path coordinates (Baja California x≈49, northern Mexico
 * y≈125, eastern Brazil x≈661, Tierra del Fuego y≈875) plus a ~2% margin. The
 * 880×980 frame the desktop pane uses carries a lot of open ocean; a phone band
 * has no room for it, so the inset framing fits this box instead.
 */
export const LATAM_LAND: ViewBox = { x: 36, y: 110, w: 638, h: 780 };

/** Shortest visible band (px) the inset framing will fit a frame into. */
export const MIN_BAND_PX = 120;

/**
 * The smallest box of aspect `aspect` (w/h), centred on `inner`, that contains
 * all of it. Never caps, so nothing in `inner` is cropped.
 */
export function containToAspect(inner: ViewBox, aspect: number): ViewBox {
  const w = Math.max(inner.w, inner.h * aspect);
  const h = w / aspect;
  return { x: inner.x + inner.w / 2 - w / 2, y: inner.y + inner.h / 2 - h / 2, w, h };
}

/**
 * Grow a frame meant for the visible band (`bandH` px tall, starting `top` px
 * down a `paneW` × `paneH` pane) into a viewBox for the WHOLE pane, so the
 * frame lands centred in the band. The result always has the pane's exact
 * aspect: MapPane's country branch caps its off-axis size, so a frame can be
 * narrower or wider than the band, and handing `preserveAspectRatio="meet"` a
 * viewBox of another aspect would letterbox it back to the pane centre, which
 * on a phone is behind the sheet. The scale is whichever axis is tighter, so
 * the whole frame still fits inside the band.
 */
export function expandToPane(
  frame: ViewBox,
  paneW: number,
  paneH: number,
  top: number,
  bandH: number,
): ViewBox {
  const perPx = Math.max(frame.h / bandH, frame.w / paneW);
  const w = paneW * perPx;
  const h = paneH * perPx;
  const cx = frame.x + frame.w / 2;
  const cy = frame.y + frame.h / 2;
  return { x: cx - w / 2, y: cy - (top + bandH / 2) * perPx, w, h };
}
