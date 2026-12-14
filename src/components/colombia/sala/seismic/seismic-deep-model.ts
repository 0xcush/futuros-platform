/**
 * seismic-deep-model.ts — types and pure transforms for the deep seismic layer.
 *
 * Row shapes for the four baked files `scripts/colombia/ingest-seismic-deep.ts`
 * writes under `public/data/colombia/real/`, plus the chart math for the
 * aftershock timeline and the intensity table. Pure TypeScript on purpose:
 * bun test loads this file directly, no React and no Vite-only APIs.
 */

import type { RealFile } from "@/lib/colombia-real-data";

/* ─── Row shapes (must match the ingest script) ──────────────────────────── */

/** One catalogued event of the 2026-08-10 sequence (USGS FDSN, M2.5+). */
export interface CatalogEvent {
  event_id: string;
  /** ISO-8601 origin time, UTC. */
  time: string;
  magnitude: number;
  /** `mww` for the mainshock, `mb` for teleseismic aftershocks. Not comparable. */
  magnitude_type: string;
  depth_km: number;
  lat: number;
  lng: number;
  place: string;
  url: string;
  is_mainshock: boolean;
  /** Hours after the mainshock origin. Negative would mean a foreshock. */
  hours_after_mainshock: number;
}

/** One ShakeMap MMI isoline, vertex-decimated for SVG. */
export interface IntensityContour {
  /** MMI level of the isoline (steps of 0.5 as USGS publishes them). */
  mmi: number;
  /** Poly-lines of [lng, lat] pairs, rounded to 3 decimals. */
  rings: [number, number][][];
}

/** Max instrumental intensity per department, sampled at municipal seats. */
export interface DeptIntensity {
  dept_code: string;
  dept_name: string;
  max_mmi: number;
  /** The municipal seat where the department's max was sampled. */
  at_municipality: string;
  municipalities_sampled: number;
}

export interface PagerBin {
  min: number;
  max: number;
  probability: number;
  /** PAGER's own bin color name (green|yellow|orange|red) — data, not styling. */
  color: string;
}

/** One PAGER loss metric: alert level plus its probability distribution. */
export interface PagerEstimate {
  metric: "fatality" | "economic";
  alert_level: string;
  /** True for the metric that sets the event's overall alert color. */
  drives_overall_alert: boolean;
  /** Human units of the bins ("muertes estimadas" | "millones de USD"). */
  units: string;
  bins: PagerBin[];
  /** PAGER's empirical-model point total (economic: millions USD). */
  model_point_estimate: number | null;
}

/** Did-You-Feel-It totals for the mainshock. */
export interface DyfiSummary {
  event_id: string;
  responses: number | null;
  /** Max Community Decimal Intensity — perceived, not instrumental. */
  max_cdi: number | null;
  url: string;
}

export type SeismicCatalogFile = RealFile<"events", CatalogEvent>;
export type ShakemapIntensityFile = RealFile<"contours", IntensityContour>;
export type ShakemapDepartmentsFile = RealFile<"departments", DeptIntensity>;
export type PagerEstimatesFile = RealFile<"estimates", PagerEstimate>;
export type DyfiFile = RealFile<"summary", DyfiSummary>;

/** Public paths of the deep-layer bakes. */
export const SEISMIC_DEEP_PATHS = {
  catalog: "/data/colombia/real/seismic-catalog.json",
  intensity: "/data/colombia/real/shakemap-intensity.json",
  departments: "/data/colombia/real/shakemap-departments.json",
  pager: "/data/colombia/real/pager-estimates.json",
  dyfi: "/data/colombia/real/dyfi.json",
} as const;

/* ─── Aftershock timeline ────────────────────────────────────────────────── */

export interface TimelinePoint {
  event: CatalogEvent;
  /** X position, 0..1 across the time domain. */
  x: number;
  /** Y position, 0..1 from the magnitude floor (0 = floor, 1 = top). */
  y: number;
}

export interface TimelineLayout {
  points: TimelinePoint[];
  /** Domain in hours after the mainshock, [start, end]. */
  hoursDomain: [number, number];
  /** Magnitude domain [floor, ceil] used for the y scale. */
  magDomain: [number, number];
  /** Tick positions in hours, at the returned interval. */
  hourTicks: number[];
  /** Integer magnitude ticks inside the domain. */
  magTicks: number[];
}

/** Magnitude floor of the y scale — the catalogue's own M2.5 query floor. */
export const TIMELINE_MAG_FLOOR = 2.5;

/**
 * Lay out the magnitude-vs-time stem chart in unit space.
 *
 * Unit coordinates (0..1) keep the math testable and the component free to
 * map them onto any pixel box. The domain always starts at the mainshock
 * (hour 0) and ends at the last event rounded up to the next 12 h, so a
 * sparse catalogue still reads as a span of days rather than three dots.
 */
export function buildTimeline(events: readonly CatalogEvent[]): TimelineLayout {
  const shown = [...events].sort((a, b) => a.hours_after_mainshock - b.hours_after_mainshock);
  const lastHour = shown.length ? shown[shown.length - 1].hours_after_mainshock : 0;
  const firstHour = Math.min(0, shown.length ? shown[0].hours_after_mainshock : 0);
  const end = Math.max(24, Math.ceil(lastHour / 12) * 12);
  const hoursDomain: [number, number] = [firstHour, end];

  const maxMag = shown.reduce((m, e) => Math.max(m, e.magnitude), TIMELINE_MAG_FLOOR);
  const magDomain: [number, number] = [TIMELINE_MAG_FLOOR, Math.max(Math.ceil(maxMag), TIMELINE_MAG_FLOOR + 1)];

  const span = hoursDomain[1] - hoursDomain[0] || 1;
  const magSpan = magDomain[1] - magDomain[0] || 1;
  const points: TimelinePoint[] = shown.map((event) => ({
    event,
    x: (event.hours_after_mainshock - hoursDomain[0]) / span,
    y: Math.max(0, (event.magnitude - magDomain[0]) / magSpan),
  }));

  const tickEvery = end - firstHour <= 48 ? 12 : 24;
  const hourTicks: number[] = [];
  for (let h = Math.ceil(hoursDomain[0] / tickEvery) * tickEvery; h <= end; h += tickEvery) hourTicks.push(h);

  const magTicks: number[] = [];
  for (let m = Math.ceil(magDomain[0]); m <= magDomain[1]; m++) magTicks.push(m);

  return { points, hoursDomain, magDomain, hourTicks, magTicks };
}

/**
 * Depth → sequential ramp token. Depth is a magnitude-like quantity here
 * (STYLE_GUIDE §5: sequential scale, never invented hexes) — deeper is darker.
 * Bands follow the seismological convention: shallow (<70), intermediate
 * (70–300), deep (>300); this sequence is intraslab, ~100 km.
 */
export function depthToken(depthKm: number): string {
  if (depthKm < 35) return "var(--seq-3)";
  if (depthKm < 70) return "var(--seq-5)";
  if (depthKm < 100) return "var(--seq-8)";
  if (depthKm < 300) return "var(--seq-11)";
  return "var(--seq-13)";
}

/* ─── Intensity helpers ──────────────────────────────────────────────────── */

/**
 * MMI → sequential ramp token, spanning the felt range this event produced
 * (MMI 3.5–8). One hue, monotone: intensity is magnitude, not category.
 */
export function mmiToken(mmi: number): string {
  if (mmi < 4) return "var(--seq-2)";
  if (mmi < 5) return "var(--seq-4)";
  if (mmi < 6) return "var(--seq-6)";
  if (mmi < 7) return "var(--seq-9)";
  if (mmi < 8) return "var(--seq-11)";
  return "var(--seq-13)";
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

/** MMI as its conventional roman numeral, rounded to the nearest degree. */
export function mmiRoman(mmi: number): string {
  const idx = Math.min(Math.max(Math.round(mmi), 1), 12) - 1;
  return ROMAN[idx];
}

/** The most probable PAGER bin — the range a surface should lead with. */
export function modalBin(bins: readonly PagerBin[]): PagerBin | undefined {
  return bins.reduce<PagerBin | undefined>(
    (best, bin) => (best === undefined || bin.probability > best.probability ? bin : best),
    undefined,
  );
}

/** Format an "hours after" value as `+Nh` / `+Nd Nh` for stem labels. */
export function formatHoursAfter(hours: number): string {
  if (hours === 0) return "T0";
  const sign = hours < 0 ? "−" : "+";
  const abs = Math.abs(hours);
  if (abs < 48) return `${sign}${Math.round(abs)}h`;
  const days = Math.floor(abs / 24);
  const rest = Math.round(abs - days * 24);
  return rest === 0 ? `${sign}${days}d` : `${sign}${days}d ${rest}h`;
}
