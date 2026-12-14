import { expect, test } from "bun:test";
import { scoreProvenance } from "./provenance.js";

const base = {
  returnedIds: new Set(["wb-le-col-2024"]),
  sourceValues: new Map([["wb-le-col-2024", [77.8]]]),
  evidence: "", tools: [], truncated: false, hadDone: true,
};

test("arm B: a cited claim whose number matches the source is confirmed", () => {
  const s = scoreProvenance(
    { ...base, text: "La esperanza de vida es 77.8 años [[cite:wb-le-col-2024]]." },
    "B",
  );
  expect(s.applicable).toBe(true);
  expect(s.traceable).toBe(1);
  expect(s.valuesConfirmed).toBe(1);
  expect(s.unverifiedIds).toEqual([]);
});

test("arm B: an id no tool returned is flagged as fabricated provenance", () => {
  const s = scoreProvenance(
    { ...base, text: "El PIB creció 9.9% [[cite:invented-id]]." },
    "B",
  );
  expect(s.unverifiedIds).toEqual(["invented-id"]);
});

test("arms without a citation mechanism are marked inapplicable, not zero", () => {
  for (const arm of ["A", "C", "D"] as const) {
    const s = scoreProvenance({ ...base, text: "La esperanza de vida es 77.8 años." }, arm);
    expect(s.applicable).toBe(false);
  }
});
