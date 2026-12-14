import { useEffect, useMemo, useRef, useState } from "react";
import { StateOutlineLayer } from "./StateOutlineLayer";
import { useLang, useT } from "@/i18n/I18nProvider";
import { useAtlasStore } from "@/store/atlasStore";
import { paramBySlug } from "@/data/parameters";
import { countryName, paramName } from "@/lib/localize-geo";
import { latestScore } from "@/lib/parameter-scores";
import { compositeScore } from "@/lib/composite-score";
import {
  LATAM_LAND,
  MIN_BAND_PX,
  containToAspect,
  expandToPane,
  type ViewBox,
} from "@/components/atlas-ui/map-frame";

// SVG map ported from v1's atlas-prototype.
// Uses pre-projected country paths from /atlas/shapes.js (window.ATLAS_SHAPES).
// No Mapbox, no Maplibre, no token, no tiles. Pure offline SVG.

interface ShapeCountry {
  iso3: string;
  name: string;
  subregion: string;
  capital?: { name: string; lon: number; lat: number };
  path: string;
}

interface AtlasShapes {
  width: number;
  height: number;
  projection: { type: string; center: [number, number]; scale: number; translate: [number, number] };
  graticule: string;
  countries: Record<string, ShapeCountry>;
  // optional helper from shapes.js — projected lon,lat → [x,y]
  project?: (lon: number, lat: number) => [number, number];
}

declare global {
  interface Window {
    ATLAS_SHAPES?: AtlasShapes;
  }
}

interface MapPaneProps {
  className?: string;
  /** Active country ISO3 — drives focus styling and zoom. */
  focusedIso?: string | null;
  /** Click handler when a country is selected. */
  onSelectCountry?: (iso3: string) => void;
  /** Optional: fade map (visual de-emphasis when right pane engaged). */
  dimmed?: boolean;
  /**
   * countries to paint as a set, e.g. the `scope.countries_iso3` of the
   * pilot the reader has open. Purely additive: it tints and outlines the listed
   * countries and does NOT move the camera. Framing stays the caller's job via
   * `focusedIso`, so a multi-country highlight never fights the viewBox tween.
   *
   * `focusedIso` styling wins where the two overlap.
   */
  highlightIsos?: readonly string[] | null;
  /** Accessible name for the highlighted set (read out on each member). */
  highlightLabel?: string;
  /**
   * Pixels of the pane, top and bottom, that something opaque covers (the
   * mobile TopNav above, the bottom sheet + tab bar below). The map still
   * paints the whole pane, so dragging the sheet reveals more map, but the
   * FRAMING — LATAM, or the focused country — is fitted into the band between
   * the two insets instead of the pane centre. Omitted (desktop): zero insets,
   * and the framing is exactly the pane-centred one.
   */
  frameInsets?: { top: number; bottom: number } | null;
}


/**
 * Map render strategy (v3 — context-aware framing):
 *
 * - The viewBox is computed dynamically per (focusedIso, paneSize) so it
 *   always matches the pane's aspect ratio AND frames the focused country
 *   together with surrounding context (neighbors + Caribbean + ocean margin).
 *   No more empty bottom strips, no more cropped islands.
 * - preserveAspectRatio="xMidYMid meet" — viewBox aspect equals pane aspect,
 *   so "meet" and "slice" are equivalent and the pane is always fully filled.
 * - Animation: viewBox values are JS-tweened with requestAnimationFrame
 *   (CSS transitions on the viewBox attribute aren't reliably cross-browser).
 *   Animations chain through transient values — no flicker on pane resize.
 * - Stroke widths use vector-effect="non-scaling-stroke" so lines stay crisp.
 */
export function MapPane({
  className = "",
  focusedIso = null,
  onSelectCountry,
  dimmed = false,
  highlightIsos = null,
  highlightLabel,
  frameInsets = null,
}: MapPaneProps) {
  const [shapes, setShapes] = useState<AtlasShapes | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [paneSize, setPaneSize] = useState<{ w: number; h: number }>({ w: 1, h: 1 });
  const reduced = useReducedMotion();
  const t = useT();
  const { lang } = useLang();

  /**
   * the highlighted country set, normalized once. Memoized on the
   * joined key rather than on the array identity so a caller passing a fresh
   * literal (`scope.countries_iso3`) on every render does not re-render all 25
   * country paths.
   */
  const highlightKey = (highlightIsos ?? []).join(",");
  const scopeSet = useMemo(
    () => new Set(highlightKey ? highlightKey.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean) : []),
    [highlightKey],
  );

  // Active parameter drives which score the hover tooltip reports. When no
  // parameter is open we show the composite Índice Futuros — the same scoring
  // the right pane uses for the sticky country bar.
  const openParameter = useAtlasStore((s) => s.openParameter);
  // Subnational selection lives in the store (round-trips to ?state= and drives
  // the right-pane StateOverviewSection — full parity with country selection).
  const stateCode = useAtlasStore((s) => s.stateCode);
  const selectState = useAtlasStore((s) => s.selectState);

  // Precompute every country's score ONCE per active-parameter change. The
  // underlying `compositeSeries` rebuilds a PRNG + year loop on every call and
  // is unmemoized, so resolving scores inline in the country map would recompute
  // ~280 series per render — and `setHover` re-renders on every pointermove.
  // This memo keeps hover at O(1) lookups instead.
  const scoreByIso = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    const param = openParameter ? paramBySlug(openParameter) : null;
    const isos = shapes ? Object.keys(shapes.countries) : [];
    for (const iso of isos) {
      map[iso] = param ? latestScore(iso, param.slug) : compositeScore(iso);
    }
    return map;
  }, [openParameter, shapes]);

  // Hover tooltip — pointer devices only (coarse-pointer / touch skip it).
  const finePointer = useFinePointer();
  const [hover, setHover] = useState<{ iso3: string; x: number; y: number } | null>(null);

  // User zoom — a multiplier (1×–4×) composed on top of the focus-framed
  // viewBox, plus a pan offset (in viewBox units) so a pinch can keep its
  // focal point under the fingers. Reset whenever the focused country changes
  // so each country starts from its own clean framing.
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  useEffect(() => {
    setZoom(1);
    setPan({ dx: 0, dy: 0 });
  }, [focusedIso]);

  // True once the ADM1 layer's shapes for the focused country are mounted —
  // used to suppress the country's own coastline stroke (otherwise the
  // perimeter draws twice: once by the country path, again by the union of
  // outer state edges).
  const [admLoaded, setAdmLoaded] = useState(false);
  useEffect(() => { setAdmLoaded(false); }, [focusedIso]);

  // Track actual pane dimensions so we can size the dynamic viewBox to match
  // (and re-fit when the right pane slides open / closed).
  //
  // Keyed on `shapes`, not run once: until /atlas/shapes.js has populated
  // window.ATLAS_SHAPES this component renders the loading placeholder, which
  // carries no ref, so a mount-only effect found `containerRef.current` null,
  // returned, and never observed anything. `paneSize` then sat at its {1,1}
  // seed for the life of the page and every frame was fitted to a SQUARE pane:
  // on a 390×844 phone that drew LATAM as a 390px square centred at mid-screen,
  // i.e. behind the sheet, with only Mexico showing above it.
  const hasShapes = !!shapes;
  useEffect(() => {
    if (!containerRef.current) return;
    const el = containerRef.current;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const cr = e.contentRect;
        if (cr.width > 0 && cr.height > 0) {
          setPaneSize((prev) =>
            Math.abs(prev.w - cr.width) < 1 && Math.abs(prev.h - cr.height) < 1
              ? prev
              : { w: cr.width, h: cr.height },
          );
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasShapes]);

  // Wait for /atlas/shapes.js to populate window.ATLAS_SHAPES.
  useEffect(() => {
    if (window.ATLAS_SHAPES) {
      setShapes(window.ATLAS_SHAPES);
      return;
    }
    let cancelled = false;
    const timer = setInterval(() => {
      if (window.ATLAS_SHAPES && !cancelled) {
        setShapes(window.ATLAS_SHAPES);
        clearInterval(timer);
      }
    }, 60);
    const fail = setTimeout(() => {
      cancelled = true;
      clearInterval(timer);
    }, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearTimeout(fail);
    };
  }, []);

  // Target viewBox — when no country is focused, frame the full LATAM region
  // to the pane aspect. When a country IS focused, frame the country bbox
  // with a margin (showing surrounding context) and CENTER it in the pane.
  //
  // Critical invariants:
  //   1. viewBox aspect EXACTLY equals pane aspect → preserveAspectRatio=meet
  //      causes ZERO letterboxing → pane is always 100% filled.
  //   2. The bbox center lands at the pane center — no drift-to-edge clamp.
  //      That means the visible window may extend outside the original
  //      LATAM frame (we'll see ocean / page bg there); that's the
  //      acceptable cost of perfect centering.
  //
  // With `frameInsets`, every frame below is computed for the visible BAND
  // (pane minus the covered top and bottom) and then grown back to the full
  // pane by `expandToPane`, so what was framed lands inside the band.
  const insetTop = frameInsets?.top ?? 0;
  const insetBottom = frameInsets?.bottom ?? 0;
  const bandH = Math.max(1, paneSize.h - insetTop - insetBottom);
  // A band too short to hold a readable frame (a landscape phone with the
  // sheet at half) falls back to framing the whole pane. The floor is ~170px
  // at 390×844 with a country open (chip + back button above, half sheet
  // below), which must still frame; ~50px in landscape must not.
  const banded =
    (insetTop > 0 || insetBottom > 0) &&
    paneSize.h > 1 &&
    bandH >= Math.max(MIN_BAND_PX, paneSize.h * 0.15);
  const targetVB = useMemo<ViewBox>(() => {
    if (!shapes) return { x: 0, y: 0, w: 880, h: 980 };
    const W = shapes.width;
    const H = shapes.height;
    const frameH = banded ? bandH : paneSize.h;
    const paneAspect = paneSize.w > 0 && frameH > 0 ? paneSize.w / frameH : W / H;
    const toPane = (vb: ViewBox) =>
      banded ? expandToPane(vb, paneSize.w, paneSize.h, insetTop, bandH) : vb;

    // Default — full LATAM aspect-fitted to pane. In a band, the land box is
    // CONTAINED (never cropped): the whole region has to read above the sheet.
    if (!focusedIso) {
      if (banded) return toPane(containToAspect(LATAM_LAND, paneAspect));
      return frameToAspect({ x: 0, y: 0, w: W, h: H }, paneAspect, W, H);
    }
    // Collect all path bounds belonging to this country (mainland + any
    // aliased territories — e.g. ARG includes Malvinas).
    const clip = MAINLAND_CLIP[focusedIso];
    let bb: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
    for (const cc of Object.values(shapes.countries)) {
      if (effectiveIso(cc.iso3) !== focusedIso) continue;
      const sb = pathBounds(cc.path, clip);
      if (!sb) continue;
      if (!bb) bb = { ...sb };
      else {
        bb.minX = Math.min(bb.minX, sb.minX);
        bb.minY = Math.min(bb.minY, sb.minY);
        bb.maxX = Math.max(bb.maxX, sb.maxX);
        bb.maxY = Math.max(bb.maxY, sb.maxY);
      }
    }
    if (!bb) return toPane(frameToAspect({ x: 0, y: 0, w: W, h: H }, paneAspect, W, H));

    const cx = (bb.minX + bb.maxX) / 2;
    const cy = (bb.minY + bb.maxY) / 2;
    const bw = bb.maxX - bb.minX;
    const bh = bb.maxY - bb.minY;

    // Country fills ~88% of the driving viewBox dimension; remaining ~12% is
    // margin. After aspect-matching to the pane, the off-axis can balloon for
    // very-skinny countries (e.g. Chile, ~70 wide × ~440 tall in a pane that
    // is roughly half as wide as it is tall) — leaving the country looking
    // small relative to the pane. `minOffAxisFill` caps the off-axis expansion
    // so the country always fills at least this fraction of the off-axis
    // viewBox; the pane letterboxes with `bg-[var(--bg)]` on the side(s)
    // where the cap kicks in. Net effect: every country, skinny or stocky,
    // reads as equally zoomed-in.
    const fillRatio = 0.88;
    const minOffAxisFill = 0.55;
    const wantW = bw / fillRatio;
    const wantH = bh / fillRatio;
    const offAxisCap = fillRatio / minOffAxisFill; // viewBox off-axis ≤ bbox * cap

    let vbW: number;
    let vbH: number;
    if (wantW / wantH > paneAspect) {
      // Country wider than pane → width drives, height aspect-matched but capped.
      vbW = wantW;
      vbH = Math.min(vbW / paneAspect, bh * offAxisCap);
    } else {
      // Country taller than pane → height drives, width aspect-matched but capped.
      vbH = wantH;
      vbW = Math.min(vbH * paneAspect, bw * offAxisCap);
    }

    // Center on country bbox center. NO drift clamp — country stays centered
    // even if the viewBox extends past the LATAM frame (we accept ocean at
    // the edges as the price of perfect centering and zero letterbox).
    return toPane({ x: cx - vbW / 2, y: cy - vbH / 2, w: vbW, h: vbH });
  }, [shapes, focusedIso, paneSize.w, paneSize.h, banded, insetTop, bandH]);

  // Where on screen the zoom anchors, as a fraction of the pane height: the
  // band's centre, so +/− and pinch zoom into what the reader can see rather
  // than into the middle of the pane, which on a phone sits behind the sheet.
  const anchorFy =
    banded && paneSize.h > 0 ? (insetTop + bandH / 2) / paneSize.h : 0.5;

  // Animated viewBox — JS-tweened toward target. Initialise to target so the
  // first paint is already framed correctly.
  const [vb, setVb] = useState<ViewBox>(() => targetVB);
  const animRef = useRef<{ raf?: number; from?: ViewBox; to?: ViewBox; start?: number }>({});

  // Live snapshot of zoom/pan/vb for the imperative pinch + double-tap gesture
  // handlers (which read current values without re-subscribing each render).
  const gestureRef = useRef<{ vb: ViewBox; zoom: number; pan: { dx: number; dy: number }; fy: number }>({
    vb: targetVB,
    zoom: 1,
    pan: { dx: 0, dy: 0 },
    fy: 0.5,
  });

  useEffect(() => {
    // If reduced motion, jump straight to target.
    if (reduced) {
      setVb(targetVB);
      return;
    }
    cancelAnimationFrame(animRef.current.raf ?? 0);
    const from = vb;
    const to = targetVB;
    if (Math.abs(from.x - to.x) < 0.5 && Math.abs(from.y - to.y) < 0.5 && Math.abs(from.w - to.w) < 0.5 && Math.abs(from.h - to.h) < 0.5) {
      setVb(to);
      return;
    }
    const start = performance.now();
    const dur = 800;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      const e = easeOutCubic(t);
      setVb({
        x: from.x + (to.x - from.x) * e,
        y: from.y + (to.y - from.y) * e,
        w: from.w + (to.w - from.w) * e,
        h: from.h + (to.h - from.h) * e,
      });
      if (t < 1) {
        animRef.current.raf = requestAnimationFrame(tick);
      }
    };
    animRef.current.raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animRef.current.raf ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetVB.x, targetVB.y, targetVB.w, targetVB.h, reduced]);

  // Pinch-to-zoom + double-tap-to-reset on touch. Attached imperatively (native
  // touch events) so we can call preventDefault to stop the page from scrolling
  // mid-pinch. Reads/writes zoom + pan via setState; the gestureRef snapshot
  // gives the handlers the current frame without re-binding every render.
  useEffect(() => {
    const el = svgRef.current;
    if (!el || !shapes) return;

    let pinchStart: { dist: number; zoom: number; cx: number; cy: number; pan: { dx: number; dy: number } } | null = null;
    let lastTap = 0;

    const dist = (t0: Touch, t1: Touch) =>
      Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
    const mid = (t0: Touch, t1: Touch) => ({
      x: (t0.clientX + t1.clientX) / 2,
      y: (t0.clientY + t1.clientY) / 2,
    });

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const m = mid(e.touches[0], e.touches[1]);
        const g = gestureRef.current;
        pinchStart = {
          dist: dist(e.touches[0], e.touches[1]),
          zoom: g.zoom,
          cx: m.x,
          cy: m.y,
          pan: { ...g.pan },
        };
        e.preventDefault();
      } else if (e.touches.length === 1) {
        const now = performance.now();
        if (now - lastTap < 300) {
          // Double-tap → reset to the focus frame.
          setZoom(1);
          setPan({ dx: 0, dy: 0 });
          lastTap = 0;
        } else {
          lastTap = now;
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pinchStart || e.touches.length !== 2) return;
      e.preventDefault();
      const d = dist(e.touches[0], e.touches[1]);
      const ratio = d / (pinchStart.dist || 1);
      const nextZoom = Math.max(1, Math.min(4, pinchStart.zoom * ratio));
      const g = gestureRef.current;
      const box = el.getBoundingClientRect();
      // Convert the pinch midpoint travel (px) into viewBox units at the new
      // zoom so the map tracks the fingers.
      const m = mid(e.touches[0], e.touches[1]);
      const perPxX = (g.vb.w / nextZoom) / (box.width || 1);
      const perPxY = (g.vb.h / nextZoom) / (box.height || 1);
      const dx = pinchStart.pan.dx - (m.x - pinchStart.cx) * perPxX;
      const dy = pinchStart.pan.dy - (m.y - pinchStart.cy) * perPxY;
      const maxDx = (g.vb.w - g.vb.w / nextZoom) / 2;
      const spareH = g.vb.h - g.vb.h / nextZoom;
      setZoom(nextZoom);
      setPan({
        dx: Math.max(-maxDx, Math.min(maxDx, dx)),
        dy: Math.max(-g.fy * spareH, Math.min((1 - g.fy) * spareH, dy)),
      });
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinchStart = null;
    };

    el.addEventListener("touchstart", onTouchStart, { passive: false });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [shapes]);

  if (!shapes) {
    return (
      <div className={`relative w-full h-full grid place-items-center bg-[var(--bg)] ${className}`}>
        <span className="kicker text-[var(--ink-3)]">{t("components-MapPane.loading_map")}</span>
      </div>
    );
  }

  const { countries, graticule } = shapes;

  // Compose the user zoom + pan onto the focus-framed viewBox. zoom=1, pan=0
  // is exactly the original tweened frame, so the focus-country zoom is
  // untouched when the user hasn't interacted. Higher zoom shrinks the visible
  // window around the (panned) anchor — the pane centre, or with frameInsets
  // the centre of the visible band (`anchorFy`), which stays put on screen.
  const dispW = vb.w / zoom;
  const dispH = vb.h / zoom;
  const centerX = vb.x + vb.w / 2 + pan.dx;
  const anchorY = vb.y + vb.h * anchorFy + pan.dy;
  const dispX = centerX - dispW / 2;
  const dispY = anchorY - dispH * anchorFy;
  const viewBoxStr = `${dispX.toFixed(2)} ${dispY.toFixed(2)} ${dispW.toFixed(2)} ${dispH.toFixed(2)}`;

  // Keep the imperative-gesture snapshot current.
  gestureRef.current = { vb, zoom, pan, fy: anchorFy };

  // Active-parameter label + per-country score lookup. Mirrors the choropleth /
  // selection scoring: a parameter's latest 0–100 score when one is open,
  // otherwise the composite Índice Futuros.
  const activeParam = openParameter ? paramBySlug(openParameter) : null;
  const scoreLabel = activeParam ? paramName(activeParam.slug, lang) : t("atlas_ui.tooltip.composite");
  // O(1) lookup into the memoized map (falls back to a live compute only for an
  // iso missing from the precomputed set, which shouldn't happen in practice).
  const scoreFor = (iso3: string): number =>
    scoreByIso[iso3] ?? (activeParam ? latestScore(iso3, activeParam.slug) : compositeScore(iso3));

  // Build the cheap aria-label / tooltip line for one country.
  const countryLine = (iso3: string, name: string) =>
    t("atlas_ui.aria.country_score", {
      country: name,
      iso: iso3,
      label: scoreLabel,
      value: scoreFor(iso3),
    });

  // ── Zoom controls ──────────────────────────────────────────────────────
  const ZOOM_MIN = 1;
  const ZOOM_MAX = 4;
  const ZOOM_STEP = 1.6;

  // Keep the pan within bounds so the focus frame can't be dragged entirely
  // off-screen. At zoom z, the visible window is vb/z; max pan keeps the window
  // inside the original frame extent.
  const clampPan = (dx: number, dy: number, z: number) => {
    const maxDx = (vb.w - vb.w / z) / 2;
    const spareH = vb.h - vb.h / z;
    return {
      dx: Math.max(-maxDx, Math.min(maxDx, dx)),
      dy: Math.max(-anchorFy * spareH, Math.min((1 - anchorFy) * spareH, dy)),
    };
  };

  const applyZoom = (nextZoomRaw: number) => {
    const next = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, nextZoomRaw));
    setZoom(next);
    setPan((p) => (next <= ZOOM_MIN ? { dx: 0, dy: 0 } : clampPan(p.dx, p.dy, next)));
  };

  const zoomIn = () => applyZoom(zoom * ZOOM_STEP);
  const zoomOut = () => applyZoom(zoom / ZOOM_STEP);
  const resetZoom = () => {
    setZoom(1);
    setPan({ dx: 0, dy: 0 });
  };

  // Tooltip box geometry — clamped to the container so it never spills offscreen.
  const TT_W = 180;
  const TT_H = 64;
  const hoverCountry = hover ? countries[hover.iso3] : null;
  let ttLeft = 0;
  let ttTop = 0;
  if (hover) {
    const cw = paneSize.w;
    const ch = paneSize.h;
    ttLeft = Math.min(Math.max(8, hover.x + 14), Math.max(8, cw - TT_W - 8));
    ttTop = Math.min(Math.max(8, hover.y + 14), Math.max(8, ch - TT_H - 8));
  }

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full bg-[var(--bg)] overflow-hidden ${className}`}
      style={{
        opacity: dimmed ? 0.85 : 1,
        transition: "opacity 240ms ease",
        // Pure-SVG map with no internal pan/zoom — `manipulation` lets
        // touch taps register without the 300ms delay while still allowing
        // vertical page scroll to bubble up from the map area.
        touchAction: "manipulation",
      }}
    >
      <svg
        ref={svgRef}
        viewBox={viewBoxStr}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={t("components-MapPane.map_aria")}
        className="w-full h-full block"
      >
        <g id="zoom-root">
          {/* Subtle graticule */}
          <g id="graticule">
            <path d={graticule} className="latam-graticule" vectorEffect="non-scaling-stroke" />
          </g>

          {/* Countries */}
          <g id="countries">
            {Object.values(countries).map((c) => {
              const eff = effectiveIso(c.iso3);
              const isFocused = focusedIso === eff;
              const isOther = !!focusedIso && !isFocused;
              const focusedAdmLoaded = isFocused && admLoaded;
              // a highlighted set paints its members and recedes the
              // rest. It never touches focusedIso or the viewBox tween — focus
              // styling still wins where the two overlap.
              const inScope = scopeSet.has(eff);
              const outOfScope = scopeSet.size > 0 && !inScope && !isFocused;
              const base = countryName(eff, lang) || countries[eff]?.name || c.name;
              return (
                <path
                  key={c.iso3}
                  d={c.path}
                  className={`latam-country ${isFocused ? "is-focused" : ""} ${focusedAdmLoaded ? "adm-loaded" : ""} ${isOther ? "is-other" : ""} ${inScope && !isFocused ? "is-scope" : ""} ${outOfScope ? "is-outside-scope" : ""}`}
                  data-iso3={eff}
                  data-in-scope={inScope || undefined}
                  role="button"
                  tabIndex={0}
                  aria-label={
                    inScope && highlightLabel
                      ? `${countryLine(eff, base)} — ${highlightLabel}`
                      : countryLine(eff, base)
                  }
                  vectorEffect="non-scaling-stroke"
                  onClick={() => onSelectCountry?.(eff)}
                  onPointerMove={
                    finePointer
                      ? (e) => {
                          const box = containerRef.current?.getBoundingClientRect();
                          if (!box) return;
                          setHover({
                            iso3: eff,
                            x: e.clientX - box.left,
                            y: e.clientY - box.top,
                          });
                        }
                      : undefined
                  }
                  onPointerLeave={
                    finePointer
                      ? () => setHover((cur) => (cur?.iso3 === eff ? null : cur))
                      : undefined
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectCountry?.(eff);
                    }
                  }}
                />
              );
            })}
          </g>

          {/* ADM1 outlines for the focused country (lazy-loaded). Sits
              between countries and capitals so the outline overlay is
              above the country fill but below the capital markers. */}
          <StateOutlineLayer
            iso3={focusedIso ?? null}
            selectedCode={stateCode}
            onSelectState={(sel) => selectState(sel.code)}
            reducedMotion={reduced}
            onLoadedChange={setAdmLoaded}
          />

          {/* Capital dots */}
          <g id="capitals">
            {Object.values(countries).map((c) => {
              if (!c.capital) return null;
              const p = projectLonLat(shapes, c.capital.lon, c.capital.lat);
              if (!p) return null;
              const isFocused = focusedIso === c.iso3;
              return (
                <g
                  key={`cap-${c.iso3}`}
                  transform={`translate(${p[0]} ${p[1]})`}
                  pointerEvents="none"
                >
                  <circle
                    r={isFocused ? 3 : 1.6}
                    className="latam-capital"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            })}
          </g>
        </g>
      </svg>

      {/* Hover tooltip — quiet, mono, pointer-devices only. Instant show, fades
          out only when reduced-motion is off (handled by the CSS class). */}
      {finePointer && hover && hoverCountry && (
        <div
          className="map-tooltip pointer-events-none absolute z-20 bg-[var(--bg-3)] border border-[var(--hairline)] rounded-[2px] px-2.5 py-1.5"
          style={{ left: ttLeft, top: ttTop, width: TT_W }}
          aria-hidden="true"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[12px] text-[var(--ink)] truncate">{countryName(hover.iso3, lang) || hoverCountry.name}</span>
            <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">{hover.iso3}</span>
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono truncate">
              {scoreLabel}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--accent)] shrink-0">
              {scoreFor(hover.iso3)}
            </span>
          </div>
        </div>
      )}

      {/* Zoom controls — bottom-right. On mobile, lifted above the sheet peek
          (18svh) + bottom nav (3rem); on desktop a modest bottom inset. Quiet
          styling: bg/hairline, mono glyphs, 2px corners. */}
      <div className="map-zoom-controls absolute right-3 z-20 flex flex-col bottom-[calc(18svh+3rem+env(safe-area-inset-bottom,0px)+0.75rem)] md:bottom-4">
        <button
          type="button"
          onClick={zoomIn}
          disabled={zoom >= ZOOM_MAX - 1e-6}
          aria-label={t("atlas_ui.zoom.in")}
          className="w-11 h-11 grid place-items-center bg-[var(--bg)]/85 border border-[var(--hairline)] rounded-t-[2px] font-mono text-[var(--ink)] text-base leading-none hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-30 disabled:hover:border-[var(--hairline)] disabled:hover:text-[var(--ink)] transition-colors backdrop-blur-sm"
        >
          +
        </button>
        <button
          type="button"
          onClick={zoomOut}
          disabled={zoom <= ZOOM_MIN + 1e-6}
          aria-label={t("atlas_ui.zoom.out")}
          className="w-11 h-11 grid place-items-center bg-[var(--bg)]/85 border border-t-0 border-[var(--hairline)] font-mono text-[var(--ink)] text-base leading-none hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-30 disabled:hover:border-[var(--hairline)] disabled:hover:text-[var(--ink)] transition-colors backdrop-blur-sm"
        >
          −
        </button>
        {zoom > ZOOM_MIN + 1e-6 && (
          <button
            type="button"
            onClick={resetZoom}
            aria-label={t("atlas_ui.zoom.reset")}
            className="w-11 h-11 grid place-items-center bg-[var(--bg)]/85 border border-t-0 border-[var(--hairline)] rounded-b-[2px] font-mono text-[var(--ink-2)] text-xs leading-none hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors backdrop-blur-sm"
          >
            ◌
          </button>
        )}
      </div>

      <style>{`
        .map-tooltip {
          opacity: 1;
        }
        @media (prefers-reduced-motion: no-preference) {
          .map-tooltip {
            animation: map-tooltip-in 120ms ease both;
          }
        }
        @keyframes map-tooltip-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .latam-graticule {
          fill: none;
          stroke: var(--hairline);
          stroke-width: 0.6;
          opacity: 0.35;
        }
        .latam-country {
          fill: var(--paper-2);
          stroke: var(--accent);
          stroke-width: 0.7;
          stroke-opacity: 0.55;
          cursor: pointer;
          transition: fill 180ms ease, stroke-opacity 180ms ease, opacity 180ms ease;
          outline: none;
        }
        .latam-country:hover, .latam-country:focus-visible {
          fill: var(--bg-3);
          stroke-opacity: 1;
        }
        .latam-country.is-focused {
          fill: rgba(17, 69, 126, 0.28);
          stroke: var(--accent);
          stroke-width: 1.6;
          stroke-opacity: 1;
          filter: drop-shadow(0 0 6px rgba(17, 69, 126, 0.55));
          transition: fill 180ms ease, stroke-width 220ms ease, stroke-opacity 220ms ease, filter 220ms ease, opacity 180ms ease;
        }
        /* Once the ADM1 state polygons are painted, they form the coastline.
           Drop the country's own stroke to nothing so we don't double-line
           the perimeter, AND calm the green fill so each state polygon's own
           tint reads clearly (selected state's brighter fill needs a darker
           canvas to stand against). */
        .latam-country.is-focused.adm-loaded {
          fill: rgba(17, 69, 126, 0.10);
          stroke-width: 0;
          stroke-opacity: 0;
          filter: drop-shadow(0 0 8px rgba(17, 69, 126, 0.35));
        }
        .latam-country.is-other {
          opacity: 0.32;
        }
        /* the countries a pilot covers, painted as a set. Deliberately
           a different treatment from .is-focused: focus is "you are here" (one
           country, camera moved), scope is "this proposal reaches these"
           (several countries, camera untouched). */
        .latam-country.is-scope {
          fill: rgba(17, 69, 126, 0.20);
          stroke: var(--accent-2);
          stroke-width: 1.3;
          stroke-opacity: 1;
        }
        .latam-country.is-outside-scope {
          opacity: 0.28;
        }
        @media (prefers-reduced-motion: reduce) {
          .latam-country { transition: none; }
        }
        .latam-capital {
          fill: var(--accent);
          opacity: 0.7;
        }
      `}</style>

    </div>
  );
}

/* ---------- helpers ---------- */

/**
 * Expand `inner` to match `paneAspect` while staying centred. Used to frame
 * the full LATAM viewBox into a window that fills the pane without letterbox.
 */
function frameToAspect(inner: ViewBox, paneAspect: number, maxW: number, maxH: number): ViewBox {
  const innerAspect = inner.w / inner.h;
  let w: number;
  let h: number;
  if (paneAspect > innerAspect) {
    // Pane is wider — expand width
    h = inner.h;
    w = h * paneAspect;
  } else {
    // Pane is taller — expand height
    w = inner.w;
    h = w / paneAspect;
  }
  // Allow up to 15% overshoot beyond shapes' native frame so we don't crop coastlines.
  const cap = 1.15;
  if (w > maxW * cap) {
    w = maxW * cap;
    h = w / paneAspect;
  }
  if (h > maxH * cap) {
    h = maxH * cap;
    w = h * paneAspect;
  }
  const cx = inner.x + inner.w / 2;
  const cy = inner.y + inner.h / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

function projectLonLat(shapes: AtlasShapes, lon: number, lat: number): [number, number] | null {
  if (typeof shapes.project === "function") {
    return shapes.project(lon, lat);
  }
  const { center, scale, translate } = shapes.projection;
  const merc = (lonD: number, latD: number) => {
    const lambda = (lonD * Math.PI) / 180;
    const phi = (latD * Math.PI) / 180;
    return [lambda, Math.log(Math.tan(Math.PI / 4 + phi / 2))];
  };
  const c = merc(center[0], center[1]);
  const p = merc(lon, lat);
  return [translate[0] + (p[0] - c[0]) * scale, translate[1] - (p[1] - c[1]) * scale];
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Mainland-only clip rectangles in projected SVG coordinates. Used by
 * pathBounds() so the country focus zoom frames the mainland and ignores
 * far-flung island territories. shapes.js is mercator-projected with
 * center=[-65,-15] scale=420 size=880x980; for Chile the path includes
 * Easter Island (sub-path at x≈115), Sala y Gómez, and Juan Fernández /
 * Desventuradas (x≈338–345); mainland Chile sits at x≥400.
 */
type ClipRect = { minX?: number; maxX?: number; minY?: number; maxY?: number };
const MAINLAND_CLIP: Record<string, ClipRect> = {
  CHL: { minX: 360 },
};

/**
 * Country aliasing — rendered as a separate path in shapes.js but treated as
 * part of its parent country for focus, click, and bbox-fit purposes. Argentina
 * claims sovereignty over the Malvinas (Islas Malvinas / Falklands), and the
 * dataset already labels FLK as "Malvinas" — here we unify the interaction
 * model so clicking the islands selects ARG and ARG's focus zoom frames both
 * mainland and the islands together.
 */
const COUNTRY_ALIAS: Record<string, string> = {
  FLK: "ARG",
};
const effectiveIso = (iso3: string) => COUNTRY_ALIAS[iso3] ?? iso3;

const _bboxCache = new Map<string, { minX: number; minY: number; maxX: number; maxY: number }>();
function pathBounds(d: string, clip?: ClipRect) {
  if (!clip) {
    const cached = _bboxCache.get(d);
    if (cached) return cached;
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const re = /-?\d+(?:\.\d+)?/g;
  const nums = d.match(re);
  if (!nums) return null;
  const cMinX = clip?.minX ?? -Infinity;
  const cMaxX = clip?.maxX ?? Infinity;
  const cMinY = clip?.minY ?? -Infinity;
  const cMaxY = clip?.maxY ?? Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = parseFloat(nums[i] ?? "");
    const y = parseFloat(nums[i + 1] ?? "");
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < cMinX || x > cMaxX || y < cMinY || y > cMaxY) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX)) return null;
  const out = { minX, minY, maxX, maxY };
  if (!clip) _bboxCache.set(d, out);
  return out;
}

function useReducedMotion() {
  const ref = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    ref.current = mq.matches;
    const handler = (e: MediaQueryListEvent) => (ref.current = e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return ref.current;
}

/**
 * True when the primary pointer is fine (mouse / trackpad). Touch + coarse
 * pointers return false so the hover tooltip is suppressed on phones/tablets.
 * Reactive to changes (e.g. plugging in a mouse on a 2-in-1).
 */
function useFinePointer(): boolean {
  const [fine, setFine] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    setFine(mq.matches);
    const handler = (e: MediaQueryListEvent) => setFine(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return fine;
}
