import { expect, test } from "bun:test";
import type { JobTask } from "../types.js";
import {
  CONFIRMATORY_SEED,
  REGULATOR_TYPES,
  auditConfirmatoryPool,
  overlapWithV1,
  sampleConfirmatory,
  v1Index,
  type ConfirmatoryCandidate,
} from "./confirmatory-sample.js";

function v1Task(id: string, seriesId: string): JobTask {
  return {
    id,
    dimension: "D3",
    audience: "regulator",
    lang: "es",
    question: "x",
    category: "test",
    homeTurfSlice: false,
    expectedValues: [{
      value: 1,
      unit: "%",
      year: 2024,
      primarySource: {
        publisher: "World Bank",
        seriesId,
        url: "https://example.invalid",
        retrievedAt: "2026-08-24T00:00:00.000Z",
        publishedPrecision: 0.1,
      },
      corpusCitationId: `cit-${id}`,
      corpusAgrees: true,
      groundTruthClass: "official",
      tolerance: 0.1,
    }],
    mustMention: [],
    expectAbstention: false,
    rubric: [],
  };
}

const COUNTRIES = [
  "ARG", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU", "GTM",
  "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY", "SLV", "URY",
  "VEN", "TTO", "BLZ", "GUY",
];

function pool(): ConfirmatoryCandidate[] {
  const out: ConfirmatoryCandidate[] = [];
  // es/es/pt cycle → ≥60% ES, ≥15% PT across 100 rows; round-robin country so
  // no ISO exceeds the ≤4 EV cap (80 EV / 24 countries).
  const langs = ["es", "es", "pt"] as const;
  let i = 0;
  for (const dim of ["D3", "D4"] as const) {
    const n = dim === "D3" ? 50 : 30;
    for (let k = 0; k < n; k++) {
      const country = COUNTRIES[i % COUNTRIES.length]!;
      out.push({
        id: `v2-${dim.toLowerCase()}-${country}-${String(k).padStart(3, "0")}`,
        dimension: dim,
        lang: langs[i % langs.length]!,
        country,
        seriesId: `SERIES-${dim}-${k}`,
        expectAbstention: false,
        regulatorType: dim === "D3" ? REGULATOR_TYPES[k % REGULATOR_TYPES.length] : undefined,
      });
      i++;
    }
  }
  for (let k = 0; k < 20; k++) {
    out.push({
      id: `v2-abs-${String(k).padStart(3, "0")}`,
      dimension: k % 2 === 0 ? "D3" : "D4",
      lang: langs[i % langs.length]!,
      country: COUNTRIES[(k + 8) % COUNTRIES.length]!,
      seriesId: `ABS-${k}`,
      expectAbstention: true,
    });
    i++;
  }
  return out;
}

test("sampler is seed-locked and does not take a residual field", () => {
  const p = pool();
  const a = sampleConfirmatory(p, 10, CONFIRMATORY_SEED);
  const b = sampleConfirmatory(p, 10, CONFIRMATORY_SEED);
  expect(a.map((c) => c.id)).toEqual(b.map((c) => c.id));
  expect(a[0]).not.toHaveProperty("accuracy");
  expect(a[0]).not.toHaveProperty("residual");
});

test("V1 id or series overlap is refused", () => {
  const v1 = v1Index([v1Task("d3-hos-ury-005", "GB.XPD.RSDV.GD.ZS")]);
  const bad: ConfirmatoryCandidate[] = [{
    id: "d3-hos-ury-005",
    dimension: "D3",
    lang: "es",
    country: "URY",
    seriesId: "OTHER",
    expectAbstention: false,
  }];
  expect(overlapWithV1(bad, v1)).toHaveLength(1);
  const seriesHit: ConfirmatoryCandidate[] = [{
    id: "v2-new",
    dimension: "D3",
    lang: "es",
    country: "URY",
    seriesId: "GB.XPD.RSDV.GD.ZS",
    expectAbstention: false,
  }];
  expect(overlapWithV1(seriesHit, v1).map((c) => c.id)).toEqual(["v2-new"]);
});

test("a quota-satisfying pool has zero violations against an empty V1 index", () => {
  const v = auditConfirmatoryPool(pool(), { ids: new Set(), seriesIds: new Set() });
  expect(v).toEqual([]);
});

test("country cap and regulator gaps fire", () => {
  const skinny: ConfirmatoryCandidate[] = Array.from({ length: 10 }, (_, k) => ({
    id: `x-${k}`,
    dimension: "D3" as const,
    lang: "en" as const,
    country: "BRA",
    seriesId: `S-${k}`,
    expectAbstention: false,
  }));
  const codes = auditConfirmatoryPool(skinny, { ids: new Set(), seriesIds: new Set() }).map((v) => v.code);
  expect(codes).toContain("country-cap");
  expect(codes).toContain("regulator-gap");
  expect(codes).toContain("es-short");
});
