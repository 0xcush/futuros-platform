// Pure-function tests for the answer-confidence rollup. Run with `bun test`.

import { test, expect } from "bun:test";
import type { SseVerifyEvent } from "@server/chat/types";
import { confidenceEligible, scoreConfidence } from "./confidence";
import { CHAT_STRINGS } from "./strings";

function v(partial: Partial<SseVerifyEvent>): SseVerifyEvent {
  return {
    claims: 0,
    traceable: 0,
    sources: 0,
    unverified_ids: [],
    uncited_figures: 0,
    cited_figures: 0,
    contradictions: 0,
    values_confirmed: 0,
    values_checked: 0,
    ...partial,
  };
}

test("returns null when there is nothing quantitative to assess", () => {
  expect(scoreConfidence({ verification: null, corpusCiteCount: 0, maxYear: 0, nowYear: 2026 })).toBeNull();
  expect(
    scoreConfidence({ verification: v({ claims: 0 }), corpusCiteCount: 0, maxYear: 0, nowYear: 2026 }),
  ).toBeNull();
});

test("fully-traceable, multi-source, recent → Alta", () => {
  const r = scoreConfidence({
    verification: v({ claims: 4, traceable: 4, sources: 3, values_checked: 2, values_confirmed: 2 }),
    corpusCiteCount: 3,
    maxYear: 2025,
    nowYear: 2026,
  });
  expect(r?.level).toBe("alta");
  expect(r?.factors.some((f) => f.code === "all-traceable" && f.good)).toBe(true);
  expect(r?.factors.some((f) => f.code === "multi-source")).toBe(true);
});

test("a single unverified (hallucinated) citation forces Baja", () => {
  const r = scoreConfidence({
    verification: v({ claims: 3, traceable: 2, sources: 2, unverified_ids: ["wb-fake-2020"] }),
    corpusCiteCount: 2,
    maxYear: 2024,
    nowYear: 2026,
  });
  expect(r?.level).toBe("baja");
  expect(r?.factors.some((f) => f.code === "unverified-citations")).toBe(true);
});

test("uncited material figures drop an otherwise-clean answer below Alta", () => {
  const r = scoreConfidence({
    verification: v({ claims: 3, traceable: 3, sources: 2, uncited_figures: 2, values_checked: 1, values_confirmed: 1 }),
    corpusCiteCount: 2,
    maxYear: 2025,
    nowYear: 2026,
  });
  expect(r?.level).toBe("media");
  expect(r?.factors.some((f) => f.code === "uncited-figures" && !f.good)).toBe(true);
});

test("a real value mismatch (with a ≥3 sample) → Baja", () => {
  const r = scoreConfidence({
    verification: v({ claims: 3, traceable: 3, sources: 2, values_checked: 4, values_confirmed: 1 }),
    corpusCiteCount: 2,
    maxYear: 2025,
    nowYear: 2026,
  });
  expect(r?.level).toBe("baja");
  expect(r?.factors.some((f) => f.code === "values-mismatch")).toBe(true);
});

test("a noisy value signal (sample < 3) does NOT force Baja", () => {
  // 0-of-2 'confirmed' is nearest-cite/locale noise, not a real contradiction — a
  // fully-traceable, multi-source, recent answer must not be downgraded to Baja.
  const r = scoreConfidence({
    verification: v({ claims: 6, traceable: 6, sources: 4, values_checked: 2, values_confirmed: 0 }),
    corpusCiteCount: 4,
    maxYear: 2024,
    nowYear: 2026,
  });
  expect(r?.level).not.toBe("baja");
  expect(r?.level).toBe("media"); // held below Alta by the value ratio…
  expect(r?.factors.some((f) => f.code === "values-mismatch")).toBe(false);
  expect(r?.factors.some((f) => f.code === "values-unconfirmed" && !f.good)).toBe(true); // …but EXPLAINED, not silent
});

test("a heavily-cited table answer is not wrongly Baja (the Cuba case)", () => {
  // Whole table sourced to WB: many traceable claims + confirmed values, a few
  // uncited prose figures. Must NOT read Baja — Media (the uncited figures) at worst.
  const r = scoreConfidence({
    verification: v({ claims: 45, traceable: 45, sources: 12, uncited_figures: 3, values_checked: 40, values_confirmed: 38 }),
    corpusCiteCount: 12,
    maxYear: 2024,
    nowYear: 2026,
  });
  expect(r?.level).not.toBe("baja");
  expect(r?.level).toBe("media"); // the 3 uncited figures honestly keep it below Alta
});

test("aging sources nudge Alta down to Media", () => {
  const fresh = scoreConfidence({
    verification: v({ claims: 3, traceable: 3, sources: 2, values_checked: 1, values_confirmed: 1 }),
    corpusCiteCount: 2,
    maxYear: 2025,
    nowYear: 2026,
  });
  expect(fresh?.level).toBe("alta");
  const stale = scoreConfidence({
    verification: v({ claims: 3, traceable: 3, sources: 2, values_checked: 1, values_confirmed: 1 }),
    corpusCiteCount: 2,
    maxYear: 2016,
    nowYear: 2026,
  });
  expect(stale?.level).toBe("media");
  expect(stale?.factors.some((f) => f.code === "aging-sources")).toBe(true);
});

test("no verify event → never Alta (absence of verification is not high confidence)", () => {
  // Without a verify event every signal defaults to its perfect value; a stopped
  // or severed answer with 2+ cite tokens used to read Alta on those defaults.
  const r = scoreConfidence({ verification: null, corpusCiteCount: 3, maxYear: 2025, nowYear: 2026 });
  expect(r?.level).toBe("media");
  expect(r?.factors.some((f) => f.code === "not-verified" && !f.good)).toBe(true);
});

test("no verify event still allows Baja-independent scoring below Alta", () => {
  // A single-source unverified answer stays Media with both caveats visible.
  const r = scoreConfidence({ verification: undefined, corpusCiteCount: 1, maxYear: 2025, nowYear: 2026 });
  expect(r?.level).toBe("media");
  expect(r?.factors.some((f) => f.code === "not-verified")).toBe(true);
  expect(r?.factors.some((f) => f.code === "single-source")).toBe(true);
});

test("a real verify event does not carry the not-verified caveat", () => {
  const r = scoreConfidence({
    verification: v({ claims: 4, traceable: 4, sources: 3, values_checked: 2, values_confirmed: 2 }),
    corpusCiteCount: 3,
    maxYear: 2025,
    nowYear: 2026,
  });
  expect(r?.level).toBe("alta");
  expect(r?.factors.some((f) => f.code === "not-verified")).toBe(false);
});

test("confidenceEligible: interrupted turns never carry the chip", () => {
  expect(confidenceEligible({})).toBe(true);
  expect(confidenceEligible({ stopped: true })).toBe(false);
  expect(confidenceEligible({ truncated: true })).toBe(false);
  expect(confidenceEligible({ stopped: true, truncated: true })).toBe(false);
});

test("rationale wording: about cited claims, and mismatches read plural", () => {
  // "all-traceable" describes CITED claims, not every figure in the answer —
  // uncited figures are counted separately — and "values-mismatch" can fire
  // for many mismatches, so its phrasing must not assert exactly one.
  expect(CHAT_STRINGS.es.confidenceFactors["all-traceable"]).toBe("todas las afirmaciones citadas trazan a su fuente");
  expect(CHAT_STRINGS.en.confidenceFactors["all-traceable"]).toBe("every cited claim traces to its source");
  expect(CHAT_STRINGS.pt.confidenceFactors["all-traceable"]).toBe("todas as afirmações citadas remetem à sua fonte");
  expect(CHAT_STRINGS.es.confidenceFactors["values-mismatch"]).not.toMatch(/^un /);
  expect(CHAT_STRINGS.en.confidenceFactors["values-mismatch"]).not.toMatch(/^a /);
  expect(CHAT_STRINGS.pt.confidenceFactors["values-mismatch"]).not.toMatch(/^um /);
});

test("no user-visible chat string carries an em/en dash", () => {
  const sweep = (value: unknown, path: string) => {
    if (typeof value === "string") {
      expect(value.includes("—") || value.includes("–"), `dash in ${path}: ${value}`).toBe(false);
      return;
    }
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) sweep(v, `${path}.${k}`);
  };
  sweep(CHAT_STRINGS, "CHAT_STRINGS");
});

test("single-source but clean → Media, not Alta", () => {
  const r = scoreConfidence({
    verification: v({ claims: 2, traceable: 2, sources: 1, values_checked: 1, values_confirmed: 1 }),
    corpusCiteCount: 1,
    maxYear: 2025,
    nowYear: 2026,
  });
  expect(r?.level).toBe("media");
  expect(r?.factors.some((f) => f.code === "single-source")).toBe(true);
});
