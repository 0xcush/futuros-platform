import { describe, expect, test } from "bun:test";
import {
  GAUGE_LABEL_R,
  TAU,
  arcPath,
  boxesOverlap,
  flywheelNodes,
  gaugeAngle,
  gaugeLabelAngles,
  gaugeTicks,
  monoLabelBox,
  monthOrdinal,
  onAxis,
  polar,
  ringCoverage,
  ringSpans,
  roundtableDots,
  spanTicks,
  timelineX,
  toRad,
} from "./geometry";

describe("ring", () => {
  test("ten arcs cover a full turn minus the gaps", () => {
    const spans = ringSpans(10, 3);
    expect(spans).toHaveLength(10);
    expect(ringCoverage(spans)).toBeCloseTo(TAU - 10 * toRad(3), 9);
    for (let i = 1; i < spans.length; i++) {
      expect(spans[i]!.start - spans[i - 1]!.end).toBeCloseTo(toRad(3), 9);
    }
    // wraps: last arc ends one gap before the first begins (+ a turn)
    expect(spans[0]!.start + TAU - spans[9]!.end).toBeCloseTo(toRad(3), 9);
  });

  test("is deterministic", () => {
    expect(ringSpans(10, 3)).toEqual(ringSpans(10, 3));
    const a = ringSpans(10, 3).map((s) => arcPath(s, 150, 170));
    const b = ringSpans(10, 3).map((s) => arcPath(s, 150, 170));
    expect(a).toEqual(b);
    expect(a.every((d) => d.startsWith("M"))).toBe(true);
  });

  test("flywheel nodes start at the top and go clockwise", () => {
    const n = flywheelNodes(5, 100);
    expect(n).toHaveLength(5);
    expect(n[0]!.x).toBeCloseTo(0, 6);
    expect(n[0]!.y).toBeCloseTo(-100, 6);
    expect(n[1]!.x).toBeGreaterThan(0);
    expect(roundtableDots(18, 40)).toHaveLength(18);
  });
});

describe("gauge", () => {
  test("maps 0..max across the sweep and clamps", () => {
    expect(gaugeAngle(0)).toBeCloseTo(-toRad(120), 9);
    expect(gaugeAngle(100)).toBeCloseTo(toRad(120), 9);
    expect(gaugeAngle(50)).toBeCloseTo(0, 9);
    expect(gaugeAngle(150)).toBeCloseTo(toRad(120), 9);
    expect(gaugeAngle(-5)).toBeCloseTo(-toRad(120), 9);
    expect(gaugeAngle(71.4)).toBeGreaterThan(gaugeAngle(60));
  });

  test("ticks are evenly spaced", () => {
    const t = gaugeTicks(100, 10);
    expect(t).toHaveLength(11);
    expect(t[6]!.value).toBe(60);
    expect(t[6]!.major).toBe(true);
  });
});

describe("gauge leader labels", () => {
  // The geometry GapGauge draws: leaders r 104-132 (dot r 3 at 132), band r 108+,
  // threshold line r 96-152, big count y -52..-6 and its caption around y 22.
  const sets: Record<string, { country: string; value: number }[]> = {
    shipped: [
      { country: "CL", value: 71.4 },
      { country: "BR", value: 68.4 },
      { country: "UY", value: 67.0 },
    ],
    fixture: [
      { country: "AA", value: 70.5 },
      { country: "BB", value: 65.0 },
      { country: "CC", value: 61.2 },
    ],
    clustered: [
      { country: "AA", value: 61 },
      { country: "BB", value: 61 },
      { country: "CC", value: 61 },
    ],
    spread: [
      { country: "AA", value: 95 },
      { country: "BB", value: 80 },
      { country: "CC", value: 62 },
    ],
  };
  const th = gaugeAngle(60, 100);
  const segmentHits = (box: ReturnType<typeof monoLabelBox>, angle: number, r0: number, r1: number, pad: number) => {
    for (let r = r0; r <= r1; r += 0.5) {
      const p = polar(angle, r);
      if (p.x > box.x0 - pad && p.x < box.x1 + pad && p.y > box.y0 - pad && p.y < box.y1 + pad) return true;
    }
    return false;
  };

  for (const [name, leaders] of Object.entries(sets)) {
    test(`${name}: labels clear each other, the leaders, the band and the threshold`, () => {
      const angles = leaders.map((l) => gaugeAngle(l.value, 100));
      const labels = gaugeLabelAngles(angles, th);
      const boxes = labels.map((a, i) => monoLabelBox(polar(a, GAUGE_LABEL_R), leaders[i]!.country));
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) expect(boxesOverlap(boxes[i]!, boxes[j]!, 2)).toBe(false);
        const b = boxes[i]!;
        // inside the leaders' inner end, so clear of the band, the ticks and the dots
        for (const [x, y] of [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]] as const) {
          expect(Math.hypot(x, y)).toBeLessThan(104);
        }
        expect(segmentHits(b, th, 96, 152, 4)).toBe(false);
        for (const a of angles) expect(segmentHits(b, a, 104, 135, 2)).toBe(false);
        expect(boxesOverlap(b, { x0: -24, y0: -52, x1: 24, y1: -6 }, 2)).toBe(false);
        // the caption ("sobre 60" / "acima de 60", 10px mono, 0.16em tracking) is at most ~84 wide
        expect(boxesOverlap(b, { x0: -46, y0: 14, x1: 46, y1: 30 }, 2)).toBe(false);
      }
      // the order of the labels follows the order of the values (ties in any order)
      const byValue = leaders.map((l, i) => ({ v: l.value, a: labels[i]! })).sort((x, y) => x.v - y.v);
      for (let k = 1; k < byValue.length; k++) {
        if (byValue[k]!.v > byValue[k - 1]!.v) expect(byValue[k]!.a).toBeGreaterThan(byValue[k - 1]!.a);
      }
    });
  }

  test("uncrowded labels below the threshold keep their own angles", () => {
    const angles = [gaugeAngle(20, 100), gaugeAngle(45, 100)];
    expect(gaugeLabelAngles(angles, th)).toEqual(angles);
  });
});

describe("timeline", () => {
  const start = "2026-11";
  const end = "2027-11";

  test("x is monotonic in the date", () => {
    const dates = ["2026-11", "2026-11-15", "2026-12", "2027-03", "2027-05-03", "2027-05-04", "2027-06", "2027-11"];
    const xs = dates.map((d) => timelineX(d, start, end, 1000, 20));
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeGreaterThan(xs[i - 1]!);
    expect(xs[0]).toBe(20);
    expect(timelineX("2030-01", start, end, 1000, 20)).toBe(980);
  });

  test("parses months and days", () => {
    expect(monthOrdinal("2027-01")).toBe(2027 * 12);
    expect(monthOrdinal("2027-01-01")).toBe(2027 * 12);
    expect(Number.isNaN(monthOrdinal("nope"))).toBe(true);
    expect(onAxis("2027-02-10", start, end)).toBe(true);
    expect(onAxis("2028-01-01", start, end)).toBe(false);
  });

  test("ten ticks across a span", () => {
    const ticks = spanTicks(100, 300, 10);
    expect(ticks).toHaveLength(10);
    expect(ticks[0]).toBe(110);
    expect(ticks[9]).toBe(290);
  });
});
