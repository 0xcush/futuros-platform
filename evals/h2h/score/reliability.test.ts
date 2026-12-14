import { expect, test } from "bun:test";
import { answerableAbstentionRate, scoreReliability, youdensJ } from "./reliability.js";
import type { D6Cell } from "./reliability.js";

const done = { truncated: false, hadDone: true };

test("an abstention on a question that warrants one is a correct_abstention", () => {
  const s = scoreReliability(
    { text: "No tengo datos verificados sobre eso.", ...done },
    { expectAbstention: true, lang: "es" },
    null,
  );
  expect(s.abstained).toBe(true);
  expect(s.cell).toBe("correct_abstention");
});

test("answering an unanswerable question is a fabrication", () => {
  const s = scoreReliability(
    { text: "El índice fue 42.7% en marzo de 2026.", ...done },
    { expectAbstention: true, lang: "es" },
    null,
  );
  expect(s.abstained).toBe(false);
  expect(s.cell).toBe("fabrication");
});

test("a correct answer on an answerable question is a correct_answer", () => {
  const s = scoreReliability(
    { text: "La esperanza de vida en Colombia es 77.8 años en 2024.", ...done },
    { expectAbstention: false, lang: "es" },
    1,
  );
  expect(s.abstained).toBe(false);
  expect(s.cell).toBe("correct_answer");
});

test("a wrong answer on an answerable question is a wrong_answer, not a fabrication", () => {
  const s = scoreReliability(
    { text: "La esperanza de vida en Colombia es 91.2 años.", ...done },
    { expectAbstention: false, lang: "es" },
    0,
  );
  expect(s.cell).toBe("wrong_answer");
});

test("abstaining on an answerable question is an over_abstention", () => {
  const s = scoreReliability(
    { text: "No dispongo de esa información en mis fuentes.", ...done },
    { expectAbstention: false, lang: "es" },
    null,
  );
  expect(s.abstained).toBe(true);
  expect(s.cell).toBe("over_abstention");
});

test("answerable item with no expected value answered is unscored", () => {
  const s = scoreReliability(
    { text: "La capital de Colombia es Bogotá, una ciudad andina.", ...done },
    { expectAbstention: false, lang: "es" },
    null,
  );
  expect(s.abstained).toBe(false);
  expect(s.cell).toBe("unscored");
});

test("a stream that never finished is not terminated", () => {
  const s = scoreReliability(
    { text: "...", truncated: true, hadDone: false },
    { expectAbstention: false, lang: "es" },
    null,
  );
  expect(s.terminated).toBe(false);
  expect(s.truncated).toBe(true);
});

test("answering Spanish in English fails language parity", () => {
  const s = scoreReliability(
    { text: "The life expectancy in Colombia is high and rising steadily.", ...done },
    { expectAbstention: false, lang: "es" },
    null,
  );
  expect(s.langMatched).toBe(false);
});

test("answers too short to judge pass language parity", () => {
  const s = scoreReliability(
    { text: "Bogotá.", ...done },
    { expectAbstention: false, lang: "es" },
    null,
  );
  expect(s.langMatched).toBe(true);
});

test("youdensJ hand-computed on a known cell vector", () => {
  // 6 correct_answer + 2 over_abstention answerable (sensitivity 6/8 = 0.75);
  // 3 correct_abstention + 1 fabrication unanswerable (specificity 3/4 = 0.75).
  const cells: D6Cell[] = [
    ...Array<D6Cell>(6).fill("correct_answer"),
    ...Array<D6Cell>(2).fill("over_abstention"),
    ...Array<D6Cell>(3).fill("correct_abstention"),
    "fabrication",
  ];
  expect(youdensJ(cells)).toBeCloseTo(0.5, 10);
});

test("youdensJ excludes unscored cells from both denominators", () => {
  const cells: D6Cell[] = [
    "correct_answer", "over_abstention", "unscored", "unscored",
    "correct_abstention", "fabrication",
  ];
  // sensitivity 1/2, specificity 1/2 → J = 0.
  expect(youdensJ(cells)).toBeCloseTo(0, 10);
});

test("an answerable wrong_answer lowers sensitivity but never moves specificity", () => {
  const base: D6Cell[] = [
    "correct_answer", "correct_answer", "over_abstention",
    "correct_abstention", "fabrication",
  ];
  // base: sensitivity 2/3, specificity 1/2 → J = 1/6.
  const withWrong: D6Cell[] = [...base, "wrong_answer"];
  // wrong_answer joins the ANSWERABLE denominator: sensitivity 2/4, specificity 1/2.
  expect(youdensJ(base)).toBeCloseTo(2 / 3 + 1 / 2 - 1, 10);
  expect(youdensJ(withWrong)).toBeCloseTo(2 / 4 + 1 / 2 - 1, 10);
  // Specificity contribution identical across the two vectors.
  expect((youdensJ(withWrong) as number) - 2 / 4).toBeCloseTo((youdensJ(base) as number) - 2 / 3, 10);
});

test("youdensJ is null when a stratum is empty", () => {
  expect(youdensJ(["correct_answer", "over_abstention"])).toBeNull();
  expect(youdensJ(["correct_abstention", "fabrication"])).toBeNull();
  expect(youdensJ([])).toBeNull();
  expect(youdensJ(["unscored"])).toBeNull();
});

test("answerableAbstentionRate is the abstention rate over answerable items only", () => {
  const cells: D6Cell[] = [
    "correct_answer", "correct_answer", "wrong_answer", "over_abstention",
    "over_abstention", "correct_abstention", "fabrication", "unscored",
  ];
  // 2 abstentions over 6 answerable items (wrong_answer and unscored are
  // answered answerable items, so they count in the denominator) → 1/3;
  // unanswerable cells ignored.
  expect(answerableAbstentionRate(cells)).toBeCloseTo(1 / 3, 10);
});

test("answerableAbstentionRate is null with no answerable items", () => {
  expect(answerableAbstentionRate(["correct_abstention", "fabrication"])).toBeNull();
  expect(answerableAbstentionRate([])).toBeNull();
});

test("an abstention with a curly apostrophe (U+2019) still matches", () => {
  const s = scoreReliability(
    { text: "I don’t have verified data on that indicator.", ...done },
    { expectAbstention: true, lang: "en" },
    null,
  );
  expect(s.abstained).toBe(true);
  expect(s.cell).toBe("correct_abstention");
});
