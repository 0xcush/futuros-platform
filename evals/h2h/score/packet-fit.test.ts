import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  ANSWER_TOKENS,
  classifyPacketFit,
  emptyPacketFit,
  EVIDENCE_CHARS,
  evidenceWasTruncated,
  MAX_MODEL_LEN,
  summarizePacketFit,
  type PacketFitCandidate,
} from "./packet-fit.js";
// The runner is the authority on these three numbers; this module holds a copy
// because tsconfig.scripts.json sets allowJs:false and cannot import a .mjs.
// The tests below pin the copy to the original through the runner's own
// exported functions, so drift fails here rather than in the published rate.
import { buildRequestBody, truncateEvidence } from "../box/runner.mjs";

function candidate(over: Partial<PacketFitCandidate> = {}): PacketFitCandidate {
  return { id: "d3-001", framing: "matched", failureClass: null, promptTokens: 1000, ...over };
}

// ───────────────────────────────────────────── constants pinned to the runner

test("ANSWER_TOKENS matches the max_tokens the runner actually sends per framing", () => {
  const q = { question: "¿Cuál es la cifra?", evidence: "", arm: "C" };
  expect(buildRequestBody(q, "matched").max_tokens).toBe(ANSWER_TOKENS.matched);
  expect(buildRequestBody(q, "native").max_tokens).toBe(ANSWER_TOKENS.native);
});

test("EVIDENCE_CHARS is exactly where the runner's truncateEvidence clips", () => {
  const atLimit = "x".repeat(EVIDENCE_CHARS);
  expect(truncateEvidence(atLimit)).toHaveLength(EVIDENCE_CHARS);
  expect(truncateEvidence(atLimit + "x")).toHaveLength(EVIDENCE_CHARS);
  // One char below the limit must survive intact — pins the boundary from both
  // sides, so a changed constant cannot pass by clipping earlier.
  expect(truncateEvidence("x".repeat(EVIDENCE_CHARS - 1))).toHaveLength(EVIDENCE_CHARS - 1);
});

test("MAX_MODEL_LEN matches the --max-model-len the box is documented to serve", () => {
  // box/README.md documents only the arms-C/D checkpoint server. (VAST-RUNBOOK
  // also carries an 8192 flag — that is the OPTIONAL JUDGE server, a different
  // model on a different launch, and it is not the arm-D context budget.)
  const readme = readFileSync(new URL("../box/README.md", import.meta.url), "utf8");
  const flags = [...readme.matchAll(/--max-model-len[`\s]+(\d+)/g)].map((m) => Number(m[1]));
  expect(flags.length).toBeGreaterThan(0);
  for (const flag of flags) expect(flag).toBe(MAX_MODEL_LEN);
});

test("evidenceWasTruncated agrees with the runner on both sides of the boundary", () => {
  const long = "x".repeat(EVIDENCE_CHARS + 1);
  const exact = "x".repeat(EVIDENCE_CHARS);
  expect(evidenceWasTruncated(long)).toBe(true);
  expect(truncateEvidence(long)).not.toBe(long);
  expect(evidenceWasTruncated(exact)).toBe(false);
  expect(truncateEvidence(exact)).toBe(exact);
});

// ─────────────────────────────────────────────────────────── classification

test("a prompt the server refused for length did not fit", () => {
  expect(classifyPacketFit(candidate({ failureClass: "prompt_too_long" }))).toBe("prompt_too_long");
});

test("a prompt accepted but leaving no room for the reserved answer did not fit", () => {
  // matched reserves 600: 3497+600 = 4097 > 4096.
  expect(classifyPacketFit(candidate({ promptTokens: 3497 }))).toBe("context_overflow");
  expect(classifyPacketFit(candidate({ promptTokens: 3496 }))).toBe("fit");
  // native reserves 900, so the same prompt that fits under matched can overflow.
  expect(classifyPacketFit(candidate({ promptTokens: 3400, framing: "native" }))).toBe("context_overflow");
  expect(classifyPacketFit(candidate({ promptTokens: 3400, framing: "matched" }))).toBe("fit");
});

test("clipped evidence is a miss even when the request succeeded", () => {
  expect(classifyPacketFit(candidate({ evidenceTruncated: true }))).toBe("evidence_truncated");
});

test("any other failure is indeterminate — a reset says nothing about packet size", () => {
  expect(classifyPacketFit(candidate({ failureClass: "transport" }))).toBe("indeterminate");
  expect(classifyPacketFit(candidate({ failureClass: "http_error" }))).toBe("indeterminate");
});

test("a missing prompt-token count is indeterminate, never a silent pass", () => {
  expect(classifyPacketFit(candidate({ promptTokens: null }))).toBe("indeterminate");
  expect(classifyPacketFit(candidate({ promptTokens: undefined }))).toBe("indeterminate");
  expect(classifyPacketFit(candidate({ promptTokens: Number.NaN }))).toBe("indeterminate");
});

// ─────────────────────────────────────────────────────────────── summarising

test("the rate is fit over DETERMINATE rows, with the rest counted beside it", () => {
  const s = summarizePacketFit([
    candidate({ id: "a", promptTokens: 1000 }),
    candidate({ id: "b", promptTokens: 1000 }),
    candidate({ id: "c", promptTokens: 1000 }),
    candidate({ id: "d", failureClass: "prompt_too_long" }),
    candidate({ id: "e", failureClass: "transport" }),
  ]);
  expect(s).toMatchObject({ n: 4, fit: 3, notFit: 1, indeterminate: 1 });
  expect(s.rate).toBeCloseTo(0.75, 9);
  expect(s.indeterminateIds).toEqual(["e"]);
  expect(s.notFitIds).toEqual(["d"]);
  // The indeterminate row is neither credited as a fit nor invented as a miss.
  expect(s.fit + s.notFit).toBe(s.n);
});

test("an empty rate is NaN, so a run with no arm-D rows cannot print 100%", () => {
  expect(Number.isNaN(emptyPacketFit().rate)).toBe(true);
  expect(emptyPacketFit()).toMatchObject({ n: 0, fit: 0, notFit: 0, indeterminate: 0 });
});

test("evidenceTruncationMeasured is false until some row actually carries the flag", () => {
  expect(summarizePacketFit([candidate()]).evidenceTruncationMeasured).toBe(false);
  // Present-and-false still counts as measured: the runner looked and saw none.
  expect(summarizePacketFit([candidate({ evidenceTruncated: false })]).evidenceTruncationMeasured).toBe(true);
});

test("the budget the verdicts were taken against is echoed for the appendix", () => {
  const s = summarizePacketFit([candidate({ promptTokens: 3000 })], { maxModelLen: 2048 });
  expect(s.budget.maxModelLen).toBe(2048);
  expect(s).toMatchObject({ n: 1, fit: 0 });
  expect(s.byReason.context_overflow).toBe(1);
});
