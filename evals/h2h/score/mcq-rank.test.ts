import { expect, test } from "bun:test";
import { rankMcq, type TopLogprob } from "./mcq-rank.js";

function top(pairs: Array<[string, number]>): TopLogprob[] {
  return pairs.map(([token, logprob]) => ({ token, logprob }));
}

test("argmax prefers the highest option letter, using the better of bare and leading-space", () => {
  const r = rankMcq(
    top([
      ["B", -0.4],
      [" B", -0.1],
      ["A", -0.2],
      ["C", -1.5],
    ]),
    4,
  );
  expect(r).toEqual({ unscorable: false, letter: "B", logprob: -0.1, tied: false });
});

test("a letter absent from the top-20 is −∞ and cannot win against a finite rival", () => {
  const r = rankMcq(top([["C", -2.0], ["the", -0.01]]), 4);
  expect(r).toEqual({ unscorable: false, letter: "C", logprob: -2.0, tied: false });
});

test("an exact finite tie resolves to the earliest letter and is flagged", () => {
  const r = rankMcq(top([["C", -0.3], ["A", -0.3], ["B", -1.0]]), 3);
  expect(r).toEqual({ unscorable: false, letter: "A", logprob: -0.3, tied: true });
});

test("every letter missing is unscorable — not a free award to A", () => {
  const r = rankMcq(top([["the", -0.01], ["\n", -0.4], ["I", -1.2]]), 4);
  expect(r).toEqual({ unscorable: true, reason: "no option letter in top-20 logprobs" });
});

test("an empty top-20 is unscorable, not letter A", () => {
  const r = rankMcq([], 4);
  expect(r.unscorable).toBe(true);
});

test("choiceCount outside 2..10 is refused rather than inventing letters", () => {
  expect(() => rankMcq([], 1)).toThrow(/2\.\.10/);
  expect(() => rankMcq([], 11)).toThrow(/2\.\.10/);
});

test("MMLU-Pro 10-way items can rank letter J", () => {
  const r = rankMcq(
    [
      { token: "J", logprob: -0.2 },
      { token: "A", logprob: -1 },
    ],
    10,
  );
  expect(r).toEqual({ unscorable: false, letter: "J", logprob: -0.2, tied: false });
});
