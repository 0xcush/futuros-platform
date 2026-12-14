// Pure geometry for the /investigacion landing. Indices and numbers in,
// numbers and SVG path strings out: no DOM, no program text, deterministic.
//
// Angle convention follows d3-shape: radians, 0 at 12 o'clock, clockwise.
// Every ring is drawn in a box centred on (0, 0); components translate it.

import { arc } from "d3-shape";

export const TAU = Math.PI * 2;

export const toRad = (deg: number): number => (deg * Math.PI) / 180;

export interface Point {
  x: number;
  y: number;
}

/** A point at `angle` (d3 convention) and radius `r` around (cx, cy). */
export function polar(angle: number, r: number, cx = 0, cy = 0): Point {
  return { x: cx + r * Math.sin(angle), y: cy - r * Math.cos(angle) };
}

export interface ArcSpan {
  index: number;
  start: number;
  end: number;
  mid: number;
}

/**
 * `count` equal arcs around a full turn, each centred in its slot with `gapDeg`
 * of air between neighbours. Arc 0 is centred on 12 o'clock.
 */
export function ringSpans(count = 10, gapDeg = 3): ArcSpan[] {
  if (count < 1) return [];
  const slot = TAU / count;
  const gap = Math.min(toRad(gapDeg), slot * 0.9);
  const out: ArcSpan[] = [];
  for (let i = 0; i < count; i++) {
    const mid = i * slot;
    out.push({ index: i, start: mid - slot / 2 + gap / 2, end: mid + slot / 2 - gap / 2, mid });
  }
  return out;
}

/** Total angle the spans cover (radians). */
export function ringCoverage(spans: readonly ArcSpan[]): number {
  return spans.reduce((sum, s) => sum + (s.end - s.start), 0);
}

const arcGen = arc<{ innerRadius: number; outerRadius: number; startAngle: number; endAngle: number }>();

/** Annular sector path for one span, centred on (0, 0). */
export function arcPath(span: Pick<ArcSpan, "start" | "end">, inner: number, outer: number): string {
  return arcGen({ innerRadius: inner, outerRadius: outer, startAngle: span.start, endAngle: span.end }) ?? "";
}

/** Thin stroked arc (a circle segment) as a path, for dash animations. */
export function strokeArc(start: number, end: number, r: number): string {
  const a = polar(start, r);
  const b = polar(end, r);
  const large = Math.abs(end - start) > Math.PI ? 1 : 0;
  const sweep = end >= start ? 1 : 0;
  return `M${round(a.x)} ${round(a.y)}A${r} ${r} 0 ${large} ${sweep} ${round(b.x)} ${round(b.y)}`;
}

export interface RingPoint extends Point {
  index: number;
  angle: number;
}

/** `count` evenly spaced points on a circle, the first at 12 o'clock. */
export function ringPoints(count: number, r: number, offset = 0): RingPoint[] {
  const out: RingPoint[] = [];
  for (let i = 0; i < count; i++) {
    const angle = offset + (i * TAU) / count;
    out.push({ index: i, angle, ...roundPoint(polar(angle, r)) });
  }
  return out;
}

/** The five flywheel nodes (or any `count`), clockwise from the top. */
export function flywheelNodes(count = 5, r = 120): RingPoint[] {
  return ringPoints(count, r);
}

/** The roundtable: 16 to 20 seats drawn as `count` dots. */
export function roundtableDots(count = 18, r = 40): RingPoint[] {
  return ringPoints(count, r);
}

/** Gauge sweep in degrees: a 240° dial open at the bottom. */
export const GAUGE_SWEEP = 240;

/** Angle on the gauge dial for `value` out of `max`, clamped to the dial. */
export function gaugeAngle(value: number, max = 100, sweepDeg = GAUGE_SWEEP): number {
  const half = toRad(sweepDeg) / 2;
  const t = max > 0 && Number.isFinite(value) ? Math.max(0, Math.min(1, value / max)) : 0;
  return -half + t * 2 * half;
}

/** Radius of the gauge's leader labels: inside the band, clear of the leaders (r 104+). */
export const GAUGE_LABEL_R = 88;
/** Minimum angle between two leader labels. */
export const GAUGE_LABEL_SEP = toRad(15);
/** Minimum angle between the threshold line and the lowest leader label. */
export const GAUGE_LABEL_FLOOR = toRad(12);

/**
 * Label angles for the gauge leaders, same order as `angles`. Crowded labels
 * (closer than `minSep`) are fanned evenly around their mean; when every
 * leader sits above the threshold, the fan is then shifted clockwise so the
 * lowest label stays `floor` past the threshold line.
 */
export function gaugeLabelAngles(
  angles: readonly number[],
  threshold: number,
  minSep = GAUGE_LABEL_SEP,
  floor = GAUGE_LABEL_FLOOR,
): number[] {
  if (!angles.length) return [];
  const order = angles.map((a, i) => ({ a, i })).sort((x, y) => y.a - x.a);
  const crowded = order.some((o, k) => k > 0 && order[k - 1]!.a - o.a < minSep);
  const out = [...angles];
  if (crowded) {
    const mean = angles.reduce((s, a) => s + a, 0) / angles.length;
    const start = mean + (minSep * (order.length - 1)) / 2;
    order.forEach((o, k) => {
      out[o.i] = start - k * minSep;
    });
  }
  if (angles.every((a) => a > threshold)) {
    const shift = threshold + floor - Math.min(...out);
    if (shift > 0) return out.map((a) => a + shift);
  }
  return out;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Conservative box of a mono SVG label centred on `p` (text-anchor middle,
 * dominant-baseline middle): 0.6em per glyph plus tracking, 1.2em tall.
 */
export function monoLabelBox(p: Point, text: string, fontSize = 11, trackingEm = 0.08): Box {
  const w = text.length * (0.6 + trackingEm) * fontSize;
  const h = 1.2 * fontSize;
  return { x0: p.x - w / 2, y0: p.y - h / 2, x1: p.x + w / 2, y1: p.y + h / 2 };
}

export function boxesOverlap(a: Box, b: Box, pad = 0): boolean {
  return a.x0 - pad < b.x1 && b.x0 - pad < a.x1 && a.y0 - pad < b.y1 && b.y0 - pad < a.y1;
}

export interface GaugeTick {
  value: number;
  angle: number;
  major: boolean;
}

/** Ticks every `step` from 0 to `max`; every `majorEvery`-th is major. */
export function gaugeTicks(max = 100, step = 10, majorEvery = 2, sweepDeg = GAUGE_SWEEP): GaugeTick[] {
  const out: GaugeTick[] = [];
  const n = Math.floor(max / step);
  for (let i = 0; i <= n; i++) {
    const value = i * step;
    out.push({ value, angle: gaugeAngle(value, max, sweepDeg), major: i % majorEvery === 0 });
  }
  return out;
}

const DATE_RE = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/;

/**
 * Months since year 0 for "YYYY-MM" (start of that month) or "YYYY-MM-DD"
 * (fraction of the month elapsed). NaN for anything else.
 */
export function monthOrdinal(date: string): number {
  const m = DATE_RE.exec(date);
  if (!m) return Number.NaN;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return Number.NaN;
  const base = y * 12 + (mo - 1);
  if (!m[3]) return base;
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const d = Math.max(1, Math.min(days, Number(m[3])));
  return base + (d - 1) / days;
}

/** Ordinal for the END of a "YYYY-MM" month (the first instant of the next). */
export function monthEndOrdinal(date: string): number {
  const m = DATE_RE.exec(date);
  if (!m) return Number.NaN;
  return m[3] ? monthOrdinal(date) + 1 / 31 : monthOrdinal(date) + 1;
}

/** "YYYY-MM-DD" for a Date, in UTC. */
export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * x position of `date` on an axis from the start of `start` to the end of `end`,
 * across `width` units with `pad` on each side. Monotonic; clamped to the axis.
 */
export function timelineX(date: string, start: string, end: string, width: number, pad = 0): number {
  const a = monthOrdinal(start);
  const b = monthEndOrdinal(end);
  const v = monthOrdinal(date);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(v) || b <= a) return pad;
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return round(pad + t * (width - 2 * pad));
}

/** x of the end of a "YYYY-MM" month on the same axis. */
export function timelineEndX(date: string, start: string, end: string, width: number, pad = 0): number {
  const a = monthOrdinal(start);
  const b = monthEndOrdinal(end);
  const v = monthEndOrdinal(date);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(v) || b <= a) return width - pad;
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return round(pad + t * (width - 2 * pad));
}

/** `count` evenly spaced x positions between x0 and x1, inset half a step. */
export function spanTicks(x0: number, x1: number, count = 10): number[] {
  if (count < 1) return [];
  const step = (x1 - x0) / count;
  return Array.from({ length: count }, (_, i) => round(x0 + step * (i + 0.5)));
}

/** Whether `today` falls on the axis. */
export function onAxis(today: string, start: string, end: string): boolean {
  const v = monthOrdinal(today);
  return v >= monthOrdinal(start) && v < monthEndOrdinal(end);
}

export function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function roundPoint(p: Point): Point {
  return { x: round(p.x), y: round(p.y) };
}
