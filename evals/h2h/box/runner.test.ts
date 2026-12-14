// Tests for the zero-dependency box runner. This file MAY import from the
// repo (it never travels to the box); runner.mjs itself may not.
import { expect, test } from "bun:test";
import {
  buildMcqRankBody,
  buildMessages,
  buildRequestBody,
  classifyFailure,
  questionForFraming,
  rankMcq,
  shouldRetry,
  top20FromChoice,
  truncateEvidence,
  CONFIGURATION,
} from "./runner.mjs";
import { rankMcq as rankMcqTs } from "../score/mcq-rank.js";

test("arm C gets no evidence", () => {
  const msgs = buildMessages({ question: "¿Capital de Perú?", evidence: "", arm: "C" });
  expect(msgs).toHaveLength(1);
  expect(msgs[0].content).toBe("¿Capital de Perú?");
});

test("arm D prepends the evidence packet", () => {
  const msgs = buildMessages({ question: "q", evidence: "FACT: x=1", arm: "D" });
  expect(msgs[0].content).toContain("FACT: x=1");
  expect(msgs[0].content).toContain("q");
});

test("evidence is truncated to the arm-D budget on a character boundary", () => {
  const long = "x".repeat(50_000);
  const out = truncateEvidence(long);
  // ~2500 tokens at ~4 chars/token.
  expect(out.length).toBeLessThanOrEqual(10_000);
  expect(out.length).toBeGreaterThan(9_000);
});

test("request body carries the complete sampling block (SF4)", () => {
  const body = buildRequestBody({ question: "q", evidence: "", arm: "C" }, "matched");
  expect(body.model).toBeString();
  expect(body.messages).toHaveLength(1);
  expect(body.max_tokens).toBe(600);
  expect(body.temperature).toBe(0.0);
  expect(body.seed).toBe(20260823);
  expect(body.top_p).toBe(1.0);
  expect(body.top_k).toBe(-1);
  expect(body.repetition_penalty).toBe(1.0);
  // Llama-3.1 end tokens — mandatory given the checkpoint's end-of-turn defect.
  expect(body.stop).toEqual(["<|eot_id|>", "<|end_of_text|>"]);
});

test("native framing gets the larger answer budget", () => {
  const body = buildRequestBody({ question: "q", evidence: "", arm: "C" }, "native");
  expect(body.max_tokens).toBe(900);
});

test("unknown framing throws instead of silently dropping max_tokens", () => {
  expect(() => buildRequestBody({ question: "q", evidence: "", arm: "C" }, "typo")).toThrow(
    "unknown framing",
  );
});

test("failure classification covers the three classes", () => {
  // fetch threw → transport
  expect(classifyFailure(0, "", true)).toBe("transport");
  // 5xx is a transport error per MF9 (retried); the server, not the request, failed
  expect(classifyFailure(503, "upstream worker died", false)).toBe("transport");
  expect(classifyFailure(500, "", false)).toBe("transport");
  // 400 with a context-length phrasing → our packing overflowed the window
  expect(
    classifyFailure(400, "This model's maximum context length is 4096 tokens.", false),
  ).toBe("prompt_too_long");
  expect(classifyFailure(400, "prompt exceeds max_model_len", false)).toBe("prompt_too_long");
  // other 4xx → http_error, never retried — including 400s that merely
  // mention "token" without being about context length
  expect(classifyFailure(400, "invalid stop token", false)).toBe("http_error");
  expect(classifyFailure(400, "invalid role in messages", false)).toBe("http_error");
  expect(classifyFailure(404, "not found", false)).toBe("http_error");
  expect(classifyFailure(429, "rate limited", false)).toBe("http_error");
});

test("retry policy: up to 2 retries on transport only (MF9)", () => {
  expect(shouldRetry("transport", 0)).toBe(true);
  expect(shouldRetry("transport", 1)).toBe(true);
  expect(shouldRetry("transport", 2)).toBe(false);
  expect(shouldRetry("http_error", 0)).toBe(false);
  expect(shouldRetry("prompt_too_long", 0)).toBe(false);
  expect(shouldRetry(null, 0)).toBe(false);
});

test("MCQ ranking request is §P.5.1, not the 600-token generation body", () => {
  const body = buildMcqRankBody({ question: "q", evidence: "", arm: "C" });
  expect(body.max_tokens).toBe(1);
  expect(body.logprobs).toBe(true);
  expect(body.top_logprobs).toBe(20);
  expect(body.temperature).toBe(0.0);
  expect(body.seed).toBe(20260823);
  expect(body.top_p).toBe(1.0);
  expect(body.stop).toBeUndefined();
});

test("an all-missing top-20 is unscorable in the box copy, not letter A", () => {
  const top = [{ token: "the", logprob: -0.01 }];
  expect(rankMcq(top, 4)).toEqual({ unscorable: true, reason: "no option letter in top-20 logprobs" });
  expect(rankMcqTs(top, 4)).toEqual(rankMcq(top, 4));
});

test("top20FromChoice reads the OpenAI content[] form and the legacy map form", () => {
  const content = top20FromChoice({
    logprobs: { content: [{ top_logprobs: [{ token: "B", logprob: -0.2 }] }] },
  });
  expect(content).toEqual([{ token: "B", logprob: -0.2 }]);
  const legacy = top20FromChoice({ logprobs: { top_logprobs: [{ A: -0.4, B: -0.1 }] } });
  expect(legacy).toEqual([
    { token: "A", logprob: -0.4 },
    { token: "B", logprob: -0.1 },
  ]);
  expect(top20FromChoice({})).toEqual([]);
});

test("questionForFraming prefers the per-framing render over the leftover default", () => {
  const q = {
    question: "MATCHED PROMPT with 600 tokens",
    questionByFraming: {
      matched: "MATCHED PROMPT with 600 tokens",
      native: "NATIVE PROMPT without the cap",
    },
  };
  expect(questionForFraming(q, "native")).toBe("NATIVE PROMPT without the cap");
  expect(questionForFraming(q, "matched")).toBe("MATCHED PROMPT with 600 tokens");
  expect(questionForFraming({ question: "only" }, "native")).toBe("only");
});

test("BOX_CONFIGURATION defaults to as-shipped — repaired is a labelled sensitivity", () => {
  expect(CONFIGURATION).toBe("as-shipped");
});
