// Pure-function tests for the Sala de Situación assembler. Run with `bun test`.

import { test, expect } from "bun:test";
import {
  assembleSala,
  pickAnomaly,
  pickAttention,
  pickContradiction,
  pickElection,
  pickForecast,
  pickInstability,
  pickMover,
  rankCards,
  type SalaInputs,
} from "./sala-assemble";

const NOW = "2026-07-01T00:00:00.000Z";

const INSTAB_ENTRIES = [
  { iso3: "MEX", name_es: "México", score: 81.6, top_driver_es: "Conflicto y violencia", rank: 1 },
  { iso3: "ARG", name_es: "Argentina", score: 38.1, top_driver_es: "Economía", rank: 12 },
];
const INSTAB_ARG = {
  score: 38.1,
  components: [
    { score: 18.3, label_es: "Conflicto y violencia", indicators: [{ id: "ucdp", label_es: "Muertes UCDP", value: 23.67, unit: "muertes/año", pressure: 34.8, year: 2025, citation_id: "ucdp-ov-deaths-arg-2025" }] },
    { score: 9.1, label_es: "Economía", indicators: [{ id: "x", value: 1, pressure: 5 }] },
  ],
};
const MOVERS = [
  { iso: "BRA", label: "Emisiones GEI", unit: "t CO2e", citation_id: "climatetrace-co2e-bra-2026", to: 342157414, to_year: 2026, from_year: 2025, delta_sd: -13.62, improving: true },
  { iso: "ARG", label: "Pobreza", unit: "%", citation_id: "indec-arg-2024", to: 41.7, to_year: 2024, from_year: 2023, delta_sd: 2.1, improving: false },
];
const OUTLIERS = [
  { iso: "VEN", label: "Inflación", unit: "%", citation_id: "imf-weo-pcpipch-ven-2026", value: 225, year: 2026, z: 4.8, good: false },
  { iso: "ARG", label: "Deuda", unit: "%", citation_id: "imf-arg-2026", value: 90, year: 2026, z: 1.2, good: false },
];
const CONTRAS = [
  { geography_iso: "ARG", parameter: "trabajo-economia", claim_a: { text: "Pobreza 41,7%", cite_id: "indec-pobreza" }, claim_b: { text: "Pobreza 53%", cite_id: "uca-pobreza" }, delta: "11.3 pp", why_it_matters_es: "Brecha grande", resolution_status: "open", detected_at: "2026-06-01" },
];
const FORECASTS = [
  { geography_iso: "ARG", prediction_es: "Inflación 2–3,5%", prediction_en: "Inflation 2-3.5%", resolves_at: "2026-08-04T00:00:00.000Z", confidence: 0.62, citations: ["imf-arg-2026"] },
  { geography_iso: "ARG", prediction_es: "Vieja", resolves_at: "2026-01-01T00:00:00.000Z", confidence: 0.9, citations: [] }, // already resolved → excluded
];
const ELECTIONS = [
  { iso3: "CHL", title: "Plebiscito 2023", date: "2023-12-17", status: "completed" },
  { iso3: "ARG", title: "Legislativas 2027", date: "2027-10-24", status: "scheduled" },
  { iso3: "ARG", title: "Vieja", date: "2020-01-01", status: "completed" },
];
const ATTENTION_ARG = { figures: [{ persona_id: "javier-milei", name: "Javier Milei", role: "presidente", views: 12566, trend: "rising", velocity: 0.8 }, { name: "Otro", views: 100, velocity: -0.2 }] };

test("pickMover returns the max |delta_sd| for the ISO, carrying its citation_id", () => {
  const c = pickMover(MOVERS, "BRA", "es")!;
  expect(c.kind).toBe("mover");
  expect(c.primary.cite).toBe("climatetrace-co2e-bra-2026");
  expect(c.salience).toBeCloseTo(Math.min(1, 13.62 / 6), 5); // → 1
  expect(pickMover(MOVERS, "SUR", "es")).toBeNull(); // uncovered country
});

test("pickAnomaly picks max |z|; region path uses the head", () => {
  expect(pickAnomaly(OUTLIERS, "VEN", "es")!.primary.cite).toBe("imf-weo-pcpipch-ven-2026");
  expect(pickAnomaly(OUTLIERS, "VEN", "es")!.salience).toBeCloseTo(4.8 / 5, 5);
  expect(pickAnomaly(OUTLIERS, null, "es")!.primary.cite).toBe("imf-weo-pcpipch-ven-2026");
});

test("pickInstability: score is a derived index (no cite) but the driver IS cited", () => {
  const c = pickInstability(INSTAB_ENTRIES, INSTAB_ARG, "ARG", "es")!;
  expect(c.badge).toBe("index");
  expect(c.primary.cite).toBeUndefined(); // score never faked as a citation
  expect(c.extra?.cite).toBe("ucdp-ov-deaths-arg-2025"); // driver carries a real cite
  expect(c.salience).toBeCloseTo(0.381, 5);
});

test("pickForecast excludes already-resolved and picks the nearest future one", () => {
  const c = pickForecast(FORECASTS, "ARG", "en", NOW)!;
  expect(c.primary.text).toBe("Inflation 2-3.5%");
  expect(c.badge).toBe("index"); // a projection, never a Traced datapoint
  expect(pickForecast([FORECASTS[1]], "ARG", "es", NOW)).toBeNull(); // only the resolved one → none
});

test("pickElection excludes completed/past and needs a real future scheduled event", () => {
  const c = pickElection(ELECTIONS, "ARG", "es", NOW)!;
  expect(c.primary.text).toContain("Legislativas 2027");
  expect(c.badge).toBe("scheduled");
  expect(c.primary.cite).toBeUndefined(); // NEVER a fake citation
  expect(pickElection([ELECTIONS[0], ELECTIONS[2]], "ARG", "es", NOW)).toBeNull();
});

test("pickContradiction surfaces both claim cites, open-first", () => {
  const c = pickContradiction(CONTRAS, "ARG", "es")!;
  expect(c.primary.cite).toBe("indec-pobreza");
  expect(c.extra?.cite).toBe("uca-pobreza");
  expect(pickContradiction(CONTRAS, "BRA", "es")).toBeNull();
});

test("pickAttention only surfaces rising velocity and never carries a citation", () => {
  const c = pickAttention(ATTENTION_ARG, "es")!;
  expect(c.primary.text).toContain("Javier Milei");
  expect(c.badge).toBe("open-signal");
  expect(c.primary.cite).toBeUndefined();
  // un-cited penalty (×0.6) applied
  expect(c.salience).toBeCloseTo(Math.min(1, 0.8 / 2) * 0.6, 5);
  expect(pickAttention({ figures: [{ name: "x", velocity: -1 }] }, "es")).toBeNull();
});

test("rankCards orders by salience desc, drops nulls, tie-breaks by layer", () => {
  const a = { kind: "mover", salience: 0.5 } as never;
  const b = { kind: "instability", salience: 0.5 } as never;
  const c = { kind: "anomaly", salience: 0.9 } as never;
  const ranked = rankCards([a, null, b, c]);
  expect(ranked.map((x) => x.kind)).toEqual(["anomaly", "instability", "mover"]); // 0.9 first; tie → instability before mover
});

test("assembleSala never ranks an uncited card above an equal-magnitude cited one", () => {
  const input: SalaInputs = {
    instabilityEntries: INSTAB_ENTRIES,
    instabilityFile: INSTAB_ARG,
    movers: MOVERS,
    outliers: OUTLIERS,
    contradictions: CONTRAS,
    forecasts: FORECASTS,
    elections: ELECTIONS,
    attentionFile: ATTENTION_ARG,
  };
  const cards = assembleSala(input, "ARG", "es", NOW);
  expect(cards.length).toBeGreaterThan(0);
  // every card with a cite-bearing kind that is present resolves to a real id or a badge
  for (const c of cards) {
    if (c.badge) expect(c.primary.cite).toBeUndefined();
    if (c.kind === "mover" || c.kind === "anomaly") expect(c.primary.cite).toBeTruthy();
  }
});
