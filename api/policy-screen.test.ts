// POST /api/policy-screen input handling: `proposal` used to be coerced with
// String(), so an object or array was screened as a real policy text, and the only
// length ceiling was the 16 KB body limit. Now it is type-checked and capped — and
// when the cap bites the response SAYS SO, so a caller never mistakes a screen of
// the first 8k characters for a screen of their whole document.

import { test, expect } from "bun:test";
import { POST } from "./policy-screen.js";

const post = (body: unknown) =>
  POST(
    new Request("https://futuros.xyz/api/policy-screen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

test("a string proposal is screened and carries no truncated flag", async () => {
  const res = await post({ proposal: "Programa nacional de salud y educación con becas." });
  expect(res.status).toBe(200);
  const j = (await res.json()) as { proposal?: string; ejes?: unknown[]; truncated?: boolean };
  expect(j.proposal).toContain("salud");
  expect(Array.isArray(j.ejes)).toBe(true);
  expect(j.truncated).toBeUndefined();
});

test("a non-string proposal is rejected, never coerced into a screenable text", async () => {
  // String({salud:…}) === "[object Object]" and String(["salud"]) === "salud" — both
  // used to produce an authoritative-looking rubric verdict over a non-proposal.
  for (const proposal of [{ salud: true }, ["salud", "educación"], 42, true, null]) {
    const res = await post({ proposal });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error?: string }).error).toBe("proposal_required");
  }
});

test("a missing or blank proposal still fails closed with proposal_required", async () => {
  expect((await post({})).status).toBe(400);
  expect((await post({ proposal: "   \n\t " })).status).toBe(400);
});

test("an oversized proposal is capped at 8k chars and flagged truncated, not trimmed silently", async () => {
  // 9k characters: over the 8k proposal cap, under the 16 KB body ceiling.
  const res = await post({ proposal: "salud ".repeat(1_500) });
  expect(res.status).toBe(200);
  const j = (await res.json()) as { proposal: string; truncated?: boolean };
  expect(j.proposal.length).toBe(8_000);
  expect(j.truncated).toBe(true);
});

test("a proposal exactly at the cap is screened whole and is not flagged", async () => {
  const res = await post({ proposal: "a".repeat(7_990) + " salud" });
  expect(res.status).toBe(200);
  const j = (await res.json()) as { proposal: string; truncated?: boolean };
  expect(j.proposal.length).toBe(7_996);
  expect(j.truncated).toBeUndefined();
});

test("a body over the 16 KB ceiling is still rejected before any screening", async () => {
  const res = await post({ proposal: "x".repeat(20_000) });
  expect(res.status).toBe(413);
  expect(((await res.json()) as { error?: string }).error).toBe("body_too_large");
});
