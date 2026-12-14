import { expect, test } from "bun:test";
import {
  hasClarifyFence,
  isSubstantiveAssistantAnswer,
  shouldShowAnswerFollowups,
  SUBSTANTIVE_ANSWER_MIN_CHARS,
} from "./answer-substance";

const LONG = "x".repeat(SUBSTANTIVE_ANSWER_MIN_CHARS);

test("clarify fence is not substantive and hides follow-ups", () => {
  const body = `${LONG}\n\`\`\`futuros:clarify\n{"question":"¿Cuál?","options":["A","B"]}\n\`\`\``;
  expect(hasClarifyFence(body)).toBe(true);
  expect(shouldShowAnswerFollowups(body, 0)).toBe(false);
});

test("first long answer shows follow-ups", () => {
  expect(shouldShowAnswerFollowups(LONG, 0)).toBe(true);
});

test("short answer hides follow-ups until a prior substantive turn", () => {
  expect(shouldShowAnswerFollowups("Breve.", 0)).toBe(false);
  expect(shouldShowAnswerFollowups("Breve.", 1)).toBe(true);
});
