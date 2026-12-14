// Pure-logic tests for the viz half of the grounding verifier: futuros:viz
// datapoints (cite-id membership + value-vs-source), the gated ×/÷100 scale
// alternates, and the ES/PT sentence-boundary fixes. No network, no API key.
// Run with `bun test`.

import { test, expect } from "bun:test";
import {
  confirmValues,
  countContradictions,
  extractClaims,
  extractVizClaims,
  verifyGrounding,
} from "./faithfulness.js";

const fence = (json: string) => "```futuros:viz\n" + json + "\n```";

/* ── extractVizClaims ─────────────────────────────────────────────────── */

test("extractVizClaims collects cited bar points with parsed figures", () => {
  const answer =
    "Brasil lidera [[cite:wb-a]].\n" +
    fence('{"kind":"bar","unit":"%","points":[{"label":"Brasil","value":75.9,"cite":"wb-a"},{"label":"Chile","value":88.4,"cite":"wb-b"}]}');
  const viz = extractVizClaims(answer);
  expect(viz.cited.length).toBe(2);
  expect(viz.cited[0]).toEqual({
    id: "wb-a",
    figure: { value: 75.9, decimals: 1, percent: true },
    text: "Brasil: 75.9",
  });
  expect(viz.uncitedFigures).toEqual([]);
});

test("extractVizClaims flags uncited numeric datapoints but not bare-year values", () => {
  const answer = fence(
    '{"kind":"bar","points":[{"label":"Brasil","value":75.9},{"label":"Adopción","value":2018}]}',
  );
  const viz = extractVizClaims(answer);
  expect(viz.cited).toEqual([]);
  expect(viz.uncitedFigures).toEqual(["75.9"]);
});

test("extractVizClaims skips malformed viz JSON (nothing renders, nothing to verify)", () => {
  const answer = fence('{"kind":"bar","points":[{"label":"Brasil","value":75.9,');
  // an unclosed fence never matches the paired-fence scan either
  expect(extractVizClaims(answer)).toEqual({ cited: [], uncitedFigures: [] });
  expect(extractVizClaims(fence("{not json}"))).toEqual({ cited: [], uncitedFigures: [] });
});

test("extractVizClaims reads line-series y values and ignores x axis positions", () => {
  const answer = fence(
    '{"kind":"line","unit":"%","series":[{"label":"Brasil","points":[{"x":2020,"y":74.1,"cite":"wb-a"},{"x":2024,"y":75.9}]}]}',
  );
  const viz = extractVizClaims(answer);
  expect(viz.cited.length).toBe(1);
  expect(viz.cited[0].figure).toEqual({ value: 74.1, decimals: 1, percent: true });
  // the uncited point flags its y — never its x (2024 is an axis year)
  expect(viz.uncitedFigures).toEqual(["75.9"]);
});

test("extractVizClaims parses matrix string cells and per-stat percent units", () => {
  const answer =
    fence('{"kind":"matrix","cols":["Cuba"],"rows":[{"label":"Esperanza","cells":[{"value":"78,3","cite":"a"}]}]}') +
    "\n" +
    fence('{"kind":"stat","stats":[{"label":"Gasto","value":4.1,"unit":"%","cite":"b"},{"label":"Camas","value":5.2,"unit":"/1k","cite":"c"}]}');
  const viz = extractVizClaims(answer);
  expect(viz.cited.length).toBe(3);
  expect(viz.cited[0].figure).toEqual({ value: 78.3, decimals: 1, percent: false });
  expect(viz.cited[1].figure).toEqual({ value: 4.1, decimals: 1, percent: true });
  expect(viz.cited[2].figure).toEqual({ value: 5.2, decimals: 1, percent: false });
});

test("extractVizClaims counts contradiction claim cites as datapoints without figures", () => {
  const answer = fence(
    '{"kind":"contradiction","claim_a":{"text":"Sube","source":"WB","cite":"a"},"claim_b":{"text":"Baja","source":"CEPAL","cite":"b"},"resolution":"metodologías distintas"}',
  );
  const viz = extractVizClaims(answer);
  expect(viz.cited.map((d) => d.id)).toEqual(["a", "b"]);
  expect(viz.cited[0].figure).toBeNull();
});

/* ── verifyGrounding over viz ─────────────────────────────────────────── */

test("verifyGrounding: a viz datapoint citing an id no tool returned is unverified", () => {
  const answer =
    "Brasil lidera la cobertura [[cite:wb-a]].\n" +
    fence('{"kind":"bar","points":[{"label":"Brasil","value":75.9,"cite":"wb-a"},{"label":"Chile","value":88.4,"cite":"made-up"}]}');
  const v = verifyGrounding(answer, new Set(["wb-a"]));
  expect(v.claims).toBe(3); // 1 prose + 2 viz datapoints
  expect(v.traceable).toBe(2);
  expect(v.unverified_ids).toEqual(["made-up"]);
  expect(v.sources).toBe(1);
});

test("verifyGrounding: uncited viz values raise uncited_figures", () => {
  const answer =
    "Resumen regional [[cite:wb-a]].\n" +
    fence('{"kind":"bar","points":[{"label":"Brasil","value":75.9},{"label":"Chile","value":88.4}]}');
  const v = verifyGrounding(answer, new Set(["wb-a"]));
  expect(v.uncited_figures).toBe(2);
  expect(v.claims).toBe(1); // the prose lead only
});

test("verifyGrounding: a fully cited, fully returned viz is fully traceable", () => {
  const answer =
    "Tendencia [[cite:wb-a]].\n" +
    fence('{"kind":"line","series":[{"points":[{"x":2020,"y":74.1,"cite":"wb-a"},{"x":2024,"y":75.9,"cite":"wb-b"}]}]}');
  const v = verifyGrounding(answer, new Set(["wb-a", "wb-b"]));
  expect(v.claims).toBe(3);
  expect(v.traceable).toBe(3);
  expect(v.unverified_ids).toEqual([]);
  expect(v.sources).toBe(2);
});

/* ── confirmValues over viz ───────────────────────────────────────────── */

test("confirmValues verifies viz values against the cited source values", () => {
  const answer =
    "Tendencia [[cite:wb-a]].\n" +
    fence('{"kind":"line","unit":"%","series":[{"points":[{"x":2020,"y":74.1,"cite":"wb-a"},{"x":2024,"y":75.9,"cite":"wb-b"}]}]}');
  // wb-a matches; wb-b is fabricated (source says 70.2, chart says 75.9)
  const r = confirmValues(answer, new Map([["wb-a", [74.1]], ["wb-b", [70.2]]]));
  expect(r.values_checked).toBe(2);
  expect(r.values_confirmed).toBe(1);
});

test("confirmValues confirms a percent-unit viz value against a fraction-stored source", () => {
  const answer = fence('{"kind":"bar","unit":"%","points":[{"label":"Gasto","value":4.1,"cite":"a"}]}');
  const r = confirmValues(answer, new Map([["a", [0.041]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(1);
});

test("a viz value is confirmed against ANY recorded value behind its id", () => {
  // one id can back several values (compute endpoints emit two per id)
  const answer = fence('{"kind":"bar","points":[{"label":"Brecha","value":12.4,"cite":"comp-x"}]}');
  const r = confirmValues(answer, new Map([["comp-x", [3.1, 12.4]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(1);
});

test("confirmValues confirms matrix string cells (ES decimal comma) against source", () => {
  const answer = fence(
    '{"kind":"matrix","cols":["Cuba"],"rows":[{"label":"Esperanza de vida","cells":[{"value":"78,3","cite":"a"}]}]}',
  );
  const r = confirmValues(answer, new Map([["a", [78.26]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(1);
});

/* ── gated ×/÷100 scale alternates ────────────────────────────────────── */

test("a non-percent figure 100x its source is NOT confirmed", () => {
  // "450" against source 4.5 — the old unconditional wildcard green-ticked this
  const r = confirmValues("llegó a 450 [[cite:a]]", new Map([["a", [4.5]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(0);
});

test("a fraction written where the source stores a percent is NOT confirmed", () => {
  // "0,62" against source 62 — likewise a 100x error, not a locale quirk
  const r = confirmValues("índice de 0,62 [[cite:a]]", new Map([["a", [62]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(0);
});

test("a percent-written figure still matches its fraction-stored source", () => {
  const r = confirmValues("el gasto es 4,5% [[cite:a]]", new Map([["a", [0.045]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(1);
});

test("a plain figure still matches a fraction-sized source (share stored 0-1)", () => {
  const r = confirmValues("una tasa de 62 [[cite:a]]", new Map([["a", [0.62]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(1);
});

/* ── sentence boundaries (ES digit-start, PT capitals) ────────────────── */

test("a digit-initial sentence splits off and its uncited figure is flagged", () => {
  const answer = "La cobertura es 80% [[cite:a]]. 45% de los hogares rurales carecen de acceso.";
  const ex = extractClaims(answer);
  expect(ex.cited.length).toBe(1);
  expect(ex.uncitedFigures).toContain("45%");
});

test("PT sentences opening with an accented capital (À) split correctly", () => {
  const answer = "O programa cresceu 12% [[cite:a]]. À frente, 23,4% dos lares seguem sem acesso.";
  const ex = extractClaims(answer);
  expect(ex.cited.length).toBe(1);
  expect(ex.uncitedFigures).toContain("23,4%");
});

/* ── contradiction counting keys ──────────────────────────────────────── */

test("countContradictions accepts the spec's kind key and the legacy type key", () => {
  const modern = fence('{"kind":"contradiction","claim_a":{"text":"A"},"claim_b":{"text":"B"}}');
  const legacy = fence('{"type":"contradiction","left":{}}');
  const bar = fence('{"kind":"bar","points":[]}');
  expect(countContradictions([modern, legacy, bar].join("\n"))).toBe(2);
});
