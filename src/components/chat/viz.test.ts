// Tests for the viz-spec sanitizer + the render-phase error boundary around
// ChatViz. The sanitizer is what stands between "valid JSON" and "valid spec":
// the model can emit points as an object, a label that is an array, cols as a
// string — shapes that throw inside the component bodies during React's render
// phase, past any try/catch around JSX construction. Plain .ts (createElement,
// no JSX) because the app tsconfig only excludes *.test.ts from the production
// typecheck. Run with `bun test`.

import { test, expect, mock } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { VizSpec } from "./ChatViz";

// I18nProvider's namespace auto-loader uses Vite's import.meta.glob, which does
// not exist under bun; stub the two hooks the chat components call. The mock
// must land before the component module evaluates, hence the dynamic import.
mock.module("@/i18n/I18nProvider", () => ({
  useLang: () => ({ lang: "es", setLang: () => {}, t: (k: string) => k }),
  useT: () => (k: string) => k,
}));
const { ChatViz, VizErrorBoundary, sanitizeVizSpec, safeSeriesColor } = await import("./ChatViz");

/* ── sanitizeVizSpec ──────────────────────────────────────────────────── */

test("rejects non-objects and unknown kinds", () => {
  expect(sanitizeVizSpec(null)).toBeNull();
  expect(sanitizeVizSpec("bar")).toBeNull();
  expect(sanitizeVizSpec(42)).toBeNull();
  expect(sanitizeVizSpec([])).toBeNull();
  expect(sanitizeVizSpec({})).toBeNull();
  expect(sanitizeVizSpec({ kind: "pie" })).toBeNull();
  expect(sanitizeVizSpec({ kind: 3 })).toBeNull();
});

test("bar: a non-array points value becomes an empty list, never a crash shape", () => {
  const spec = sanitizeVizSpec({ kind: "bar", points: { label: "BRA", value: 7 } });
  expect(spec).not.toBeNull();
  expect(spec!.points).toEqual([]);
});

test("bar: keeps valid points, coerces junk fields away", () => {
  const spec = sanitizeVizSpec({
    kind: "bar",
    title: "Homicidios",
    unit: "por 100k",
    good: "down",
    points: [
      { label: "BRA", value: 21.3, cite: "wb-1" },
      { label: ["not", "a", "string"], value: "7", cite: 9 },
      "garbage",
      null,
    ],
  })!;
  expect(spec.title).toBe("Homicidios");
  expect(spec.good).toBe("down");
  expect(spec.points).toHaveLength(2);
  expect(spec.points![0]).toEqual({ label: "BRA", value: 21.3, cite: "wb-1", iso: undefined });
  // The junk entry survives as an object but with every unusable field dropped —
  // BarViz's typeof-number filter then excludes it.
  expect(spec.points![1].label).toBeUndefined();
  expect(spec.points![1].value).toBeUndefined();
});

test("bar: non-string title/unit/note are dropped (objects as React children throw)", () => {
  const spec = sanitizeVizSpec({ kind: "bar", title: { t: "x" }, unit: 5, note: ["n"], points: [] })!;
  expect(spec.title).toBeUndefined();
  expect(spec.unit).toBeUndefined();
  expect(spec.note).toBeUndefined();
});

test("line: series with non-array points are dropped; NaN/non-number y filtered", () => {
  const spec = sanitizeVizSpec({
    kind: "line",
    series: [
      { label: "PIB", points: [{ x: 2020, y: 1.2 }, { x: 2021, y: "no" }, { x: {}, y: 3 }] },
      { label: "rota", points: "2020,2021" },
    ],
  })!;
  expect(spec.series).toHaveLength(1);
  expect(spec.series![0].points).toEqual([{ x: 2020, y: 1.2, cite: undefined }]);
});

test("line: bare top-level {x,y} points still become a single series", () => {
  const spec = sanitizeVizSpec({ kind: "line", points: [{ x: 2020, y: 5 }, { x: 2021, y: 6 }] })!;
  expect(spec.series).toHaveLength(1);
  expect(spec.series![0].points).toHaveLength(2);
});

test("line: a series color is allowlisted, so a share link can't plant a CSS beacon", () => {
  // Legit forms keep working: hex from the model, palette tokens from our own code.
  expect(safeSeriesColor("#0a7")).toBe("#0a7");
  expect(safeSeriesColor("#0aa77f")).toBe("#0aa77f");
  expect(safeSeriesColor("#0aa77fcc")).toBe("#0aa77fcc");
  expect(safeSeriesColor(" var(--color-accent) ")).toBe("var(--color-accent)");
  // Anything that could FETCH is dropped (undefined → the default palette slot).
  expect(safeSeriesColor("url(https://tracker.example/x.png)")).toBeUndefined();
  expect(safeSeriesColor("var(--x, url(https://tracker.example/x.png))")).toBeUndefined();
  expect(safeSeriesColor("red;background:url(https://tracker.example/x.png)")).toBeUndefined();
  expect(safeSeriesColor("image-set('https://tracker.example/x.png')")).toBeUndefined();
  expect(safeSeriesColor(42)).toBeUndefined();
  expect(safeSeriesColor(undefined)).toBeUndefined();

  const spec = sanitizeVizSpec({
    kind: "line",
    series: [
      { label: "beacon", color: "url(https://tracker.example/x.png)", points: [{ x: 2020, y: 1 }] },
      { label: "ok", color: "#0aa77f", points: [{ x: 2020, y: 2 }] },
    ],
  })!;
  expect(spec.series![0].color).toBeUndefined();
  expect(spec.series![1].color).toBe("#0aa77f");
});

test("matrix: cols as a string becomes an empty list (MatrixViz then renders nothing)", () => {
  const spec = sanitizeVizSpec({ kind: "matrix", cols: "BRA,MEX", rows: [{ label: "PIB", cells: [] }] })!;
  expect(spec.cols).toEqual([]);
  const spec2 = sanitizeVizSpec({ kind: "matrix", cols: ["BRA", 7, "MEX"], rows: [{ label: "PIB", cells: { v: 1 } }] })!;
  expect(spec2.cols).toEqual(["BRA", "MEX"]);
  expect(spec2.rows![0].cells).toEqual([]);
});

test("stat: entries without a usable value are dropped; object labels coerced", () => {
  const spec = sanitizeVizSpec({
    kind: "stat",
    stats: [
      { label: "PIB per cápita", value: 8900, unit: "USD" },
      { label: { deep: true }, value: 12 },
      { label: "sin valor", value: { nested: 1 } },
    ],
  })!;
  expect(spec.stats).toHaveLength(2);
  expect(spec.stats![1].label).toBe("");
});

test("contradiction: claims without string text are dropped", () => {
  const spec = sanitizeVizSpec({
    kind: "contradiction",
    claim_a: { text: "Sube", source: "WB" },
    claim_b: { text: { not: "a string" } },
  })!;
  expect(spec.claim_a?.text).toBe("Sube");
  expect(spec.claim_b).toBeUndefined();
});

/* ── render safety ────────────────────────────────────────────────────── */

test("sanitized wrong-shape specs render without throwing (empty output ok)", () => {
  const shapes: unknown[] = [
    { kind: "bar", points: { label: "x", value: 1 } },
    { kind: "matrix", cols: "BRA", rows: "PIB" },
    { kind: "line", series: { points: [] } },
    { kind: "stat", stats: { value: 1 } },
    { kind: "contradiction", claim_a: "texto suelto" },
  ];
  for (const raw of shapes) {
    const spec = sanitizeVizSpec(raw);
    expect(spec).not.toBeNull();
    expect(() => renderToStaticMarkup(createElement(ChatViz, { spec: spec! }))).not.toThrow();
  }
});

test("a valid bar spec still renders its card, title and unit", () => {
  const spec = sanitizeVizSpec({
    kind: "bar",
    title: "Comparación",
    unit: "%",
    points: [
      { label: "BRA", value: 10 },
      { label: "MEX", value: 8 },
    ],
  })!;
  const html = renderToStaticMarkup(createElement(ChatViz, { spec }));
  expect(html).toContain("chat-viz");
  expect(html).toContain("Comparación");
  expect(html).toContain("%");
});

test("stat spec renders title/unit/note in card chrome instead of dropping them", () => {
  const spec: VizSpec = {
    kind: "stat",
    title: "Indicadores clave",
    unit: "USD",
    note: "Precios corrientes.",
    stats: [{ label: "PIB per cápita", value: 8900 }],
  };
  const html = renderToStaticMarkup(createElement(ChatViz, { spec }));
  expect(html).toContain("Indicadores clave");
  expect(html).toContain("Precios corrientes.");
});

test("error boundary trips into the failed state on a render error", () => {
  // renderToStaticMarkup cannot exercise boundaries (they are a client concept),
  // so assert the state transition React drives directly.
  expect(VizErrorBoundary.getDerivedStateFromError()).toEqual({ failed: true });
});
