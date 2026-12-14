import { expect, test } from "bun:test";
import { OWM_MODELS } from "../models/manifest.js";
import type { ItemScoreRow } from "../types.js";
import { compositeForModel, corpusLiftEv, rankModels } from "./composite.js";

const base = (overrides: Partial<ItemScoreRow>): ItemScoreRow => ({
  modelId: "llama-3.3-70b",
  arm: "corpus",
  itemId: "x",
  dimension: "D3",
  correct: 1,
  unmatchedFigures: 0,
  materialFigures: 1,
  ...overrides,
});

test("corpus lift is corpus minus bare on EV items", () => {
  const rows: ItemScoreRow[] = [
    base({ arm: "bare", itemId: "a", correct: 0 }),
    base({ arm: "corpus", itemId: "a", correct: 1 }),
    base({ arm: "bare", itemId: "b", correct: 1 }),
    base({ arm: "corpus", itemId: "b", correct: 1 }),
  ];
  expect(corpusLiftEv(rows, "llama-3.3-70b")).toBeCloseTo(0.5);
});

test("composite ranks higher corpus accuracy first", () => {
  const good: ItemScoreRow[] = [
    base({ modelId: "llama-3.3-70b", arm: "bare", itemId: "1", correct: 0 }),
    base({ modelId: "llama-3.3-70b", arm: "corpus", itemId: "1", correct: 1, provenance: { claims: 2, traceable: 2, valuesConfirmed: 1, valuesChecked: 1 } }),
    base({ modelId: "qwen-2.5-72b", arm: "bare", itemId: "1", correct: 0 }),
    base({ modelId: "qwen-2.5-72b", arm: "corpus", itemId: "1", correct: 0, provenance: { claims: 1, traceable: 0, valuesConfirmed: 0, valuesChecked: 0 } }),
  ];
  const ranked = rankModels(good, OWM_MODELS.filter((m) => m.id === "llama-3.3-70b" || m.id === "qwen-2.5-72b"));
  expect(ranked[0].modelId).toBe("llama-3.3-70b");
  expect(ranked[0].rank).toBe(1);
});

test("static rubric pulls kimi below llama when corpus tied", () => {
  const tie = (id: string): ItemScoreRow[] => [
    base({ modelId: id, arm: "corpus", itemId: "1", correct: 1, provenance: { claims: 1, traceable: 1, valuesConfirmed: 1, valuesChecked: 1 } }),
  ];
  const llama = compositeForModel(tie("llama-3.3-70b"), OWM_MODELS[0]);
  const kimi = compositeForModel(tie("kimi-k3"), OWM_MODELS[2]);
  expect(llama.composite).toBeGreaterThan(kimi.composite);
});
