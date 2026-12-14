// Tests for the clarify-back spec parser. Run with `bun test`.

import { test, expect, mock } from "bun:test";

// Importing ChatMarkdown pulls in ChatViz, which imports I18nProvider for real,
// and that module builds its namespace map with Vite's `import.meta.glob` —
// undefined under bun, so evaluating it THROWS. The throw lands in the middle of
// ChatMarkdown's own initialization and leaves its module scope half-built; any
// later file in the same process then renders against those uninitialized
// bindings and dies with "Cannot access 'INLINE_RE' before initialization".
// Which file pays depends purely on load order, which is why this reproduced on
// CI while passing locally. Stubbing the hooks BEFORE the import (hence the
// dynamic import) keeps the chain evaluable whichever file bun loads first — the
// same guard markdown.test.ts already installs.
mock.module("@/i18n/I18nProvider", () => ({
  useLang: () => ({ lang: "es", setLang: () => {}, t: (k: string) => k }),
  useT: () => (k: string) => k,
}));
const { parseClarify } = await import("./ChatMarkdown");

test("parses a valid clarify spec with question + options", () => {
  const spec = parseClarify('{"question":"¿Sobre qué país?","options":["Brasil","México","Toda la región"]}');
  expect(spec).not.toBeNull();
  expect(spec!.question).toBe("¿Sobre qué país?");
  expect(spec!.options).toEqual(["Brasil", "México", "Toda la región"]);
});

test("question is optional", () => {
  const spec = parseClarify('{"options":["2020","2024"]}');
  expect(spec).not.toBeNull();
  expect(spec!.question).toBeUndefined();
  expect(spec!.options).toEqual(["2020", "2024"]);
});

test("rejects a non-choice (<2 options)", () => {
  expect(parseClarify('{"options":["Brasil"]}')).toBeNull();
  expect(parseClarify('{"options":[]}')).toBeNull();
  expect(parseClarify('{"question":"x"}')).toBeNull();
});

test("trims, drops blanks, and caps at 4 options", () => {
  const spec = parseClarify('{"options":["  a  ","","b","c","d","e"]}');
  expect(spec!.options).toEqual(["a", "b", "c", "d"]);
});

test("malformed JSON → null (never throws)", () => {
  expect(parseClarify("not json")).toBeNull();
  expect(parseClarify("")).toBeNull();
  expect(parseClarify('{"options": "brasil"}')).toBeNull();
});

/* ── up to three questions, and free-text specifying questions ──── */

test("parses the full questions[] list, in order, capped at 3", () => {
  const spec = parseClarify(
    JSON.stringify({
      questions: [
        { question: "¿Qué país?", options: ["Brasil", "México"] },
        { question: "¿Qué alcance geográfico?" },
        { question: "¿Qué período?", options: ["2020-2024", "desde 2000"] },
        { question: "sobrante", options: ["a", "b"] },
      ],
    }),
  );
  expect(spec!.questions.map((q) => q.question)).toEqual(["¿Qué país?", "¿Qué alcance geográfico?", "¿Qué período?"]);
});

test("a specifying question legitimately carries NO options and still renders", () => {
  // The whole point of "solo la frontera norte" is not a choice from a
  // menu. Before this, an option-less question could not reach the client at all.
  const spec = parseClarify('{"questions":[{"question":"¿Qué alcance?"}]}');
  expect(spec).not.toBeNull();
  expect(spec!.questions).toEqual([{ question: "¿Qué alcance?" }]);
  expect(spec!.options).toEqual([]);
});

test("a single option inside questions[] is not a choice: the question stays free-text", () => {
  const spec = parseClarify('{"questions":[{"question":"¿Qué país?","options":["Brasil"]}]}');
  expect(spec!.questions[0].options).toBeUndefined();
});

test("the legacy mirror is preserved and points at the first option-bearing question", () => {
  const spec = parseClarify(
    JSON.stringify({
      question: "¿Qué país?",
      options: ["Brasil", "México"],
      questions: [{ question: "¿Qué alcance?" }, { question: "¿Qué país?", options: ["Brasil", "México"] }],
    }),
  );
  expect(spec!.question).toBe("¿Qué país?");
  expect(spec!.options).toEqual(["Brasil", "México"]);
  expect(spec!.questions).toHaveLength(2);
});

test("a legacy-only fence keeps its original single-question shape", () => {
  const spec = parseClarify('{"question":"¿Sobre qué país?","options":["Brasil","México"]}');
  expect(spec!.questions).toEqual([{ question: "¿Sobre qué país?", options: ["Brasil", "México"] }]);
});

test("malformed question entries are dropped, never rendered as empty rows", () => {
  const spec = parseClarify('{"questions":[{"question":"  "},"junk",{"options":["a","b"]},{"question":"ok"}]}');
  expect(spec!.questions).toEqual([{ question: "ok" }]);
});
