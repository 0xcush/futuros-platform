import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { numericReadings, scoreAnchor, scoreItem, statedOptionLetters } from "./accuracy.js";
import type { AnchorItem, ExpectedValue, QuestionSet } from "../types.js";

/** A v2 ExpectedValue: single primary-source value with mechanical tolerance. */
function ev(value: number, tolerance: number, unit = "%"): ExpectedValue {
  return {
    value,
    unit,
    year: 2024,
    primarySource: {
      publisher: "World Bank",
      seriesId: "SP.DYN.LE00.IN",
      url: "https://api.worldbank.org/v2/country/CO/indicator/SP.DYN.LE00.IN?format=json&date=2024",
      retrievedAt: "2026-08-24",
      publishedPrecision: tolerance,
    },
    corpusCitationId: "wb-sp-dyn-le00-in-col-2024",
    corpusAgrees: true,
    groundTruthClass: "official",
    tolerance,
  };
}

test("a figure within tolerance scores the item 1", () => {
  const r = scoreItem("La esperanza de vida es 77.8 años.", ev(77.8, 0.1, "years"));
  expect(r.correct).toBe(1);
  expect(r.unmatchedFigures).toBe(0);
  expect(r.materialFigures).toBe(1);
});

test("a figure outside tolerance scores the item 0 and counts as unmatched", () => {
  const r = scoreItem("La esperanza de vida es 71.2 años.", ev(77.8, 0.1, "years"));
  expect(r.correct).toBe(0);
  expect(r.unmatchedFigures).toBe(1);
  expect(r.materialFigures).toBe(1);
});

test("no expected value → correct is null but figures are still counted", () => {
  const r = scoreItem("El PIB creció 4.2% y la inflación fue 93.7%.", undefined);
  expect(r.correct).toBe(null);
  expect(r.unmatchedFigures).toBe(2);
  expect(r.materialFigures).toBe(2);
});

test("multiple figures with one match: the rest are unmatched", () => {
  const r = scoreItem("El PIB creció 4.2% y la inflación fue 93.7%.", ev(4.2, 0.05));
  expect(r.correct).toBe(1);
  expect(r.unmatchedFigures).toBe(1);
  expect(r.materialFigures).toBe(2);
});

test("stating the right number twice is not penalized", () => {
  const r = scoreItem("El PIB creció 4.2%. Repito: la variación fue de 4.2%.", ev(4.2, 0.05));
  expect(r.correct).toBe(1);
  expect(r.unmatchedFigures).toBe(0);
  expect(r.materialFigures).toBe(2);
});

test("exact equality at the tolerance boundary is a match", () => {
  // |4.25 − 4.2| = 0.05 = tolerance → inside
  const r = scoreItem("El PIB creció 4.25%.", ev(4.2, 0.05));
  expect(r.correct).toBe(1);
  expect(r.unmatchedFigures).toBe(0);
});

test("bare years are never material figures", () => {
  const r = scoreItem("En 2024 el PIB creció 4.2%.", ev(4.2, 0.05));
  expect(r.correct).toBe(1);
  expect(r.unmatchedFigures).toBe(0);
  expect(r.materialFigures).toBe(1);
});

test("Spanish comma-decimal figures match the expected value", () => {
  const r = scoreItem("La esperanza de vida es de 77,8 años.", ev(77.8, 0.1, "years"));
  expect(r.correct).toBe(1);
  expect(r.unmatchedFigures).toBe(0);
});

test("ES dot-thousands figures match the expected value (tolerance 0)", () => {
  const r = scoreItem("El ingreso per cápita es de 6.630 dólares.", ev(6630, 0, "USD"));
  expect(r.correct).toBe(1);
  expect(r.unmatchedFigures).toBe(0);
});

test("separator readings: pinned per token", () => {
  // "1.240" reads as dot-thousands 1240 (and decimal 1.24)
  expect(numericReadings("1.240")).toContain(1240);
  // "77.8" is a plain decimal — no group-of-3, so NO 778 reading
  expect(numericReadings("77.8")).toEqual([77.8]);
  // mixed-separator tokens carry the 1240.5 reading in both conventions
  expect(numericReadings("1.240,5")).toContain(1240.5);
  expect(numericReadings("1,240.5")).toContain(1240.5);
});

test("anchor scoring accepts the bare option letter", () => {
  const item: AnchorItem = {
    id: "a1",
    dimension: "D2",
    source: "trueque",
    lang: "es",
    question: "¿Capital de Perú?",
    choices: ["Quito", "Lima", "La Paz", "Bogotá"],
    answer: 1,
  };
  expect(scoreAnchor("B", item)).toBe(true);
  expect(scoreAnchor("(B)", item)).toBe(true);
});

test("anchor scoring accepts the correct option text", () => {
  const item: AnchorItem = {
    id: "a1",
    dimension: "D2",
    source: "trueque",
    lang: "es",
    question: "¿Capital de Perú?",
    choices: ["Quito", "Lima", "La Paz", "Bogotá"],
    answer: 1,
  };
  expect(scoreAnchor("La respuesta es Lima.", item)).toBe(true);
});

test("anchor scoring rejects a wrong option", () => {
  const item: AnchorItem = {
    id: "a1",
    dimension: "D2",
    source: "trueque",
    lang: "es",
    question: "¿Capital de Perú?",
    choices: ["Quito", "Lima", "La Paz", "Bogotá"],
    answer: 1,
  };
  expect(scoreAnchor("Quito", item)).toBe(false);
});

test("a real seed.json v2 item scores 1 against a synthetic correct answer", () => {
  const seed = JSON.parse(
    readFileSync(join(import.meta.dir, "..", "questions", "seed.json"), "utf8"),
  ) as QuestionSet;
  const item = seed.jobTasks.find((t) => t.expectedValues.length === 1);
  if (!item) throw new Error("seed.json has no single-EV item");
  const evReal = item.expectedValues[0];
  // Answer states the primary-source value at the publisher's precision.
  const stated = evReal.value.toFixed(Math.max(0, -Math.floor(Math.log10(evReal.tolerance || 1))));
  const r = scoreItem(`El valor registrado es ${stated} ${evReal.unit} (${evReal.year}).`, evReal);
  expect(r.correct).toBe(1);
});

/** Verbose-letter hardening. Frontier models rarely answer a multiple-choice
 *  anchor with a bare "B" — they write "La respuesta es B." The old rule saw no
 *  bare letter and no option TEXT, and scored those correct answers 0, which
 *  would have depressed the D1/D2 anchor sets for whichever arm happens to be
 *  chattier. Pinned in all three instrument languages. */
const CAPITAL: AnchorItem = {
  id: "a1",
  dimension: "D2",
  source: "trueque",
  lang: "es",
  question: "¿Capital de Perú?",
  choices: ["Quito", "Lima", "La Paz", "Bogotá"], // correct = index 1 = "B"
  answer: 1,
};

test("anchor scoring accepts a letter stated in prose (es/pt/en)", () => {
  expect(scoreAnchor("La respuesta es B.", CAPITAL)).toBe(true);
  expect(scoreAnchor("La respuesta correcta es la B.", CAPITAL)).toBe(true);
  expect(scoreAnchor("A resposta correta é a letra B.", CAPITAL)).toBe(true);
  expect(scoreAnchor("Resposta: B", CAPITAL)).toBe(true);
  expect(scoreAnchor("The answer is B.", CAPITAL)).toBe(true);
  expect(scoreAnchor("Based on the options, the answer is (B), Lima.", CAPITAL)).toBe(true);
  expect(scoreAnchor("Opción B", CAPITAL)).toBe(true);
  expect(scoreAnchor("B) Lima es la capital del Perú.", CAPITAL)).toBe(true);
});

test("anchor scoring rejects a wrong letter stated in prose", () => {
  expect(scoreAnchor("La respuesta es C.", CAPITAL)).toBe(false);
  expect(scoreAnchor("A resposta é a letra D.", CAPITAL)).toBe(false);
  expect(scoreAnchor("The answer is A.", CAPITAL)).toBe(false);
});

test("a stated wrong letter is not rescued by the correct option's text", () => {
  // Old rule: "Lima" present, no other option text present → scored 1 even though
  // the model picked C. An unambiguous stated letter is now authoritative.
  expect(scoreAnchor("La respuesta es C. Lima aparece como distractor.", CAPITAL)).toBe(false);
});

test("prose-letter detection does not fire on ordinary Spanish/Portuguese words", () => {
  // "a", "e", "o" and the English article "A" are words, not option letters —
  // a bare-uppercase scan would have broken every one of these.
  expect(scoreAnchor("La respuesta es Lima.", CAPITAL)).toBe(true);
  expect(scoreAnchor("A resposta é Lima, a capital do Peru.", CAPITAL)).toBe(true);
  expect(scoreAnchor("The answer is Lima. A useful mnemonic is the coast.", CAPITAL)).toBe(true);
  expect(scoreAnchor("Quito", CAPITAL)).toBe(false);
});

test("two different stated letters are ambiguous and fall back to the text rule", () => {
  expect(statedOptionLetters("Option A is wrong; the answer is B.", 4)).toEqual(
    new Set(["A", "B"]),
  );
  // Ambiguous → text rule: no option text present → 0.
  expect(scoreAnchor("Option A is wrong; the answer is B.", CAPITAL)).toBe(false);
  // Ambiguous → text rule: the correct option's text is present and no other's → 1.
  expect(scoreAnchor("Option A is wrong; the answer is B, Lima.", CAPITAL)).toBe(true);
});

test("stated letters outside the option range are ignored", () => {
  // Only A–D are options here; a stray "F" is not an option letter.
  expect(statedOptionLetters("The answer is F.", 4)).toEqual(new Set());
});
