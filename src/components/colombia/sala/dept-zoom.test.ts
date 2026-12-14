// The drill-down zoom is arithmetic, and arithmetic done by eye in a transform
// string is arithmetic nobody checks. These assert the one property the map
// depends on: the selected department's centre lands on the viewport centre,
// at a scale that never goes below 1 (never zooms out) or past the ceiling.

import { expect, test } from "bun:test";
import { COLOMBIA_DEPT_SHAPES, COLOMBIA_MAP_VIEWBOX } from "@/data/colombia-shapes";
import { deptZoomTransform } from "./DeptMap";

/** Reads back `translate(Xpx, Ypx) scale(K)` as numbers. */
function parse(transform: string): { tx: number; ty: number; k: number } {
  const m = transform.match(
    /^translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\((-?[\d.]+)\)$/,
  );
  if (!m) throw new Error(`unparsable transform: ${transform}`);
  return { tx: Number(m[1]), ty: Number(m[2]), k: Number(m[3]) };
}

const [vx, vy, vw, vh] = COLOMBIA_MAP_VIEWBOX.split(" ").map(Number);

test("no selection means no transform at all", () => {
  expect(deptZoomTransform(null)).toBe("none");
});

test("every department centres itself in the viewport", () => {
  for (const shape of COLOMBIA_DEPT_SHAPES) {
    const { tx, ty, k } = parse(deptZoomTransform(shape.bbox));
    const [x, y, w, h] = shape.bbox;
    // The CSS transform maps p ↦ T + O + k(p − O) with O the viewBox corner.
    const mapX = tx + vx + k * (x + w / 2 - vx);
    const mapY = ty + vy + k * (y + h / 2 - vy);
    // Within half a viewBox unit — the transform string is rounded to 3dp so
    // the markup stays stable, and 1040 units render at ~500px on screen.
    expect(Math.abs(mapX - (vx + vw / 2))).toBeLessThan(0.5);
    expect(Math.abs(mapY - (vy + vh / 2))).toBeLessThan(0.5);
  }
});

test("the zoom never shrinks the map and never exceeds the ceiling", () => {
  for (const shape of COLOMBIA_DEPT_SHAPES) {
    const { k } = parse(deptZoomTransform(shape.bbox));
    expect(k).toBeGreaterThanOrEqual(1);
    expect(k).toBeLessThanOrEqual(2.4);
  }
});

test("a small department zooms further than a large one", () => {
  const risaralda = COLOMBIA_DEPT_SHAPES.find((s) => s.dept_code === "66")!;
  const antioquia = COLOMBIA_DEPT_SHAPES.find((s) => s.dept_code === "05")!;
  expect(parse(deptZoomTransform(risaralda.bbox)).k).toBeGreaterThan(
    parse(deptZoomTransform(antioquia.bbox)).k,
  );
});
