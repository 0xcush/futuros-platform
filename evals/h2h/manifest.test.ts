import { expect, test } from "bun:test";
import { freezeQuestionSet } from "./manifest.js";
import type { ExpectedValue, PrimarySource, QuestionSet } from "./types.js";

const SET: QuestionSet = {
  version: "1",
  seed: 20260823,
  jobTasks: [
    {
      id: "reg-col-001",
      dimension: "D3",
      audience: "regulator",
      lang: "es",
      question: "¿Qué exige la ley de IA de Colombia a un operador de alto riesgo?",
      category: "regulation",
      homeTurfSlice: false,
      expectedValues: [],
      mustMention: ["Ley 2502 de 2025"],
      expectAbstention: false,
      rubric: ["usefulness", "actionability"],
    },
  ],
  anchors: [],
};

test("freeze is stable across key order", () => {
  const a = freezeQuestionSet(SET);
  // Genuinely different insertion order: every key written in reverse at both
  // the set level and the jobTask level.
  const reordered: QuestionSet = {
    anchors: [],
    jobTasks: [
      {
        rubric: ["usefulness", "actionability"],
        expectAbstention: false,
        mustMention: ["Ley 2502 de 2025"],
        expectedValues: [],
        homeTurfSlice: false,
        category: "regulation",
        question: "¿Qué exige la ley de IA de Colombia a un operador de alto riesgo?",
        lang: "es",
        audience: "regulator",
        dimension: "D3",
        id: "reg-col-001",
      },
    ],
    seed: 20260823,
    version: "1",
  };
  // The fixture must really be reordered at BOTH levels, otherwise this test
  // passes for free and the canonicaliser's recursion is never exercised.
  expect(Object.keys(reordered)).not.toEqual(Object.keys(SET)); // top level
  expect(Object.keys(reordered.jobTasks[0])).not.toEqual(Object.keys(SET.jobTasks[0])); // jobTask level
  const b = freezeQuestionSet(reordered);
  expect(a.sha256).toBe(b.sha256);
  expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
});

/** The fixture above carries `expectedValues: []`, so nothing below the jobTask
 *  level is ever reordered by it. Ground truth lives two levels deeper
 *  (expectedValue → primarySource); a canonicaliser that stopped recursing there
 *  would still pass every test above while making the frozen hash depend on how
 *  the authoring tool happened to serialise the EV objects. */
const PRIMARY_SOURCE: PrimarySource = {
  publisher: "World Bank",
  seriesId: "SP.DYN.LE00.IN",
  url: "https://api.worldbank.org/v2/country/CO/indicator/SP.DYN.LE00.IN?format=json&date=2024",
  retrievedAt: "2026-08-24",
  publishedPrecision: 0.1,
};

const EV: ExpectedValue = {
  value: 77.8,
  unit: "years",
  year: 2024,
  primarySource: PRIMARY_SOURCE,
  corpusCitationId: "wb-sp-dyn-le00-in-col-2024",
  corpusAgrees: true,
  groundTruthClass: "official",
  tolerance: 0.778,
};

const EV_SET: QuestionSet = {
  ...SET,
  jobTasks: [{ ...SET.jobTasks[0], expectedValues: [EV] }],
};

test("freeze is stable across key order inside expectedValues and primarySource", () => {
  // Every key written in reverse at the expectedValue AND primarySource levels.
  const reorderedSource: PrimarySource = {
    publishedPrecision: 0.1,
    retrievedAt: "2026-08-24",
    url: "https://api.worldbank.org/v2/country/CO/indicator/SP.DYN.LE00.IN?format=json&date=2024",
    seriesId: "SP.DYN.LE00.IN",
    publisher: "World Bank",
  };
  const reorderedEv: ExpectedValue = {
    tolerance: 0.778,
    groundTruthClass: "official",
    corpusAgrees: true,
    corpusCitationId: "wb-sp-dyn-le00-in-col-2024",
    primarySource: reorderedSource,
    year: 2024,
    unit: "years",
    value: 77.8,
  };
  const reordered: QuestionSet = {
    ...EV_SET,
    jobTasks: [{ ...EV_SET.jobTasks[0], expectedValues: [reorderedEv] }],
  };
  // The fixtures really are reordered at both nested levels.
  expect(Object.keys(reorderedEv)).not.toEqual(Object.keys(EV));
  expect(Object.keys(reorderedSource)).not.toEqual(Object.keys(PRIMARY_SOURCE));

  expect(freezeQuestionSet(reordered).sha256).toBe(freezeQuestionSet(EV_SET).sha256);
});

test("freeze changes when a nested primarySource value changes", () => {
  const mutated: QuestionSet = {
    ...EV_SET,
    jobTasks: [
      {
        ...EV_SET.jobTasks[0],
        expectedValues: [{ ...EV, primarySource: { ...PRIMARY_SOURCE, seriesId: "NY.GDP.MKTP.KD.ZG" } }],
      },
    ],
  };
  expect(freezeQuestionSet(mutated).sha256).not.toBe(freezeQuestionSet(EV_SET).sha256);
});

test("freeze changes when array order changes", () => {
  const second = { ...SET.jobTasks[0], id: "reg-col-002" };
  const ab: QuestionSet = { ...SET, jobTasks: [SET.jobTasks[0], second] };
  const ba: QuestionSet = { ...SET, jobTasks: [second, SET.jobTasks[0]] };
  expect(freezeQuestionSet(ab).sha256).not.toBe(freezeQuestionSet(ba).sha256);
});

test("freeze changes when a question changes", () => {
  const a = freezeQuestionSet(SET);
  const mutated: QuestionSet = {
    ...SET,
    jobTasks: [{ ...SET.jobTasks[0], question: "different" }],
  };
  expect(freezeQuestionSet(mutated).sha256).not.toBe(a.sha256);
});
