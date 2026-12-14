// Pure-logic tests for the completeness module — provenance classification,
// substantive gating, ingredient statuses, pilots fence parse/synthesis,
// corrective-instruction builder and delta validation. No network, no API key.
// Run with `bun test server/chat/completeness.test.ts`.

import { expect, test } from "bun:test";
import {
  assessCompleteness,
  buildCompletenessInstruction,
  citedIdsIn,
  createTracker,
  DATA_CORE_DATASETS,
  DATASET_PILLAR,
  duplicatesBase,
  extractPilotsFence,
  isAckLike,
  recordToolOutcome,
  synthesizePilotsBlock,
  type IngredientClass,
  type ProvenanceTracker,
} from "./completeness.js";

const cite = (id: string) => ({ id, source: "s", title: "t", url: "" });

/** Tracker for a canonical substantive answer flow: core tool + dominant
 *  pillar/country votes. */
function baseTracker(): ProvenanceTracker {
  const t = createTracker();
  recordToolOutcome(t, "get_parameter_data", { parameter: "educacion", country: "PRY" }, { indicators: [{ label: "Tasa neta", citation_id: "edu-1" }] }, [cite("edu-1")]);
  return t;
}

const OK_FLAGS = { refused: false, truncated: false };

/* ── classifier: tool/dataset of origin ─────────────────────────────────── */

test("classifier maps every tool/dataset key to its ingredient class", () => {
  const cases: Array<[string, unknown, IngredientClass]> = [
    ["get_dataset", { dataset_id: "regulation" }, "regulation"],
    ["get_dataset", { dataset_id: "regulation-observatory" }, "regulation"],
    ["get_dataset", { dataset_id: "regulation-icr" }, "regulation"],
    ["get_dataset", { dataset_id: "ai-governance" }, "regulation"],
    ["get_dataset", { dataset_id: "ai-governance-country" }, "regulation"],
    ["get_dataset", { dataset_id: "markets-screener" }, "investment"],
    ["get_dataset", { dataset_id: "cases" }, "cases"],
    ["get_dataset", { dataset_id: "case" }, "cases"],
    ["get_dataset", { dataset_id: "personas" }, "personas"],
    ["get_dataset", { dataset_id: "persona" }, "personas"],
    ["get_dataset", { dataset_id: "personas-readiness" }, "personas"],
    ["get_dataset", { dataset_id: "elections" }, "elections"],
    ["get_dataset", { dataset_id: "constitutional" }, "elections"],
    ["get_dataset", { dataset_id: "state-history" }, "subnational"],
    ["get_dataset", { dataset_id: "country-history" }, "history"],
    ["get_data_health", {}, "data_health"],
    ["find_pilots", {}, "pilots"],
    ["get_pilot", {}, "pilots"],
    ["recommend_action", {}, "pilots"],
    ["get_dataset", { dataset_id: "pilots" }, "pilots"],
    ["get_dataset", { dataset_id: "pilot" }, "pilots"],
  ];
  for (const [tool, input, cls] of cases) {
    const t = createTracker();
    recordToolOutcome(t, tool, input, { records: [{ x: 1 }] }, [cite("id-1")]);
    expect(t.idClasses.get("id-1")?.has(cls)).toBe(true);
  }
});

test("get_dataset keys toolsCalled as get_dataset:<dataset_id>", () => {
  const t = createTracker();
  recordToolOutcome(t, "get_dataset", { dataset_id: "regulation", parameter: "salud", country: "PRY" }, {}, []);
  expect(t.toolsCalled.has("get_dataset:regulation")).toBe(true);
  expect(t.toolsCalled.has("get_dataset")).toBe(false);
});

test("financing is dual-classed: financing AND investment", () => {
  const t = createTracker();
  recordToolOutcome(t, "get_dataset", { dataset_id: "financing" }, { records: [{ slug: "idb-loan" }] }, [cite("fin-1")]);
  expect(t.idClasses.get("fin-1")?.has("financing")).toBe(true);
  expect(t.idClasses.get("fin-1")?.has("investment")).toBe(true);
});

test("ids from unclassified tools go to other", () => {
  const t = createTracker();
  recordToolOutcome(t, "get_news", { parameter: "salud", country: "PRY" }, { items: [{}] }, [cite("news-1")]);
  expect(t.idClasses.get("news-1")?.has("other")).toBe(true);
  expect(t.idClasses.get("news-1")?.size).toBe(1);
});

/* ── slug harvesting ────────────────────────────────────────────────────── */

test("pilots tools harvest every nested slug field into returnedPilotSlugs", () => {
  const t = createTracker();
  recordToolOutcome(
    t,
    "recommend_action",
    { country: "PRY", pillar: "educacion" },
    {
      pilot: { slug: "ai-tutor-pry", name: "AI tutor" },
      alternatives: [{ slug: "solar-mesh-pry" }, { slug: "agua-sensores" }],
      financing: { instruments: [{ slug: "idb-grant-x" }] },
    },
    [],
  );
  for (const s of ["ai-tutor-pry", "solar-mesh-pry", "agua-sensores", "idb-grant-x"])
    expect(t.returnedPilotSlugs.has(s)).toBe(true);
});

test("non-pilots tools do NOT harvest slugs", () => {
  const t = createTracker();
  recordToolOutcome(t, "get_dataset", { dataset_id: "cases" }, { records: [{ slug: "caso-x" }] }, []);
  expect(t.returnedPilotSlugs.size).toBe(0);
});

/* ── spend-label harvesting ─────────────────────────────────────────────── */

test("spend regex classifies ES and EN labeled ids as investment from any tool", () => {
  const t = createTracker();
  recordToolOutcome(
    t,
    "get_parameter_data",
    { parameter: "educacion", country: "PRY" },
    {
      indicators: [
        { label: "Gasto público en educación (% del PIB)", citation_id: "sp-es" },
        { label: "Government education expenditure", citation_id: "sp-en" },
        { name: "Investment in R&D (% of GDP)", c: "sp-c" },
        { label: "Tasa neta de matrícula", citation_id: "not-spend" },
      ],
    },
    [cite("sp-es"), cite("sp-en"), cite("not-spend")],
  );
  expect(t.idClasses.get("sp-es")?.has("investment")).toBe(true);
  expect(t.idClasses.get("sp-en")?.has("investment")).toBe(true);
  expect(t.idClasses.get("sp-c")?.has("investment")).toBe(true); // {name, c} pair
  expect(t.idClasses.get("not-spend")?.has("investment") ?? false).toBe(false);
});

/* ── votes + dominant pillar ────────────────────────────────────────────── */

test("country/pillar votes accumulate from inputs, normalized", () => {
  const t = createTracker();
  recordToolOutcome(t, "get_parameter_data", { parameter: "Educacion", country: "pry" }, {}, []);
  recordToolOutcome(t, "compare_countries", { parameter: "educacion", countries: ["PRY", "bol"] }, {}, []);
  recordToolOutcome(t, "recommend_action", { pillar: "educacion", country: "PRY" }, {}, []);
  expect(t.countryVotes.get("PRY")).toBe(3);
  expect(t.countryVotes.get("BOL")).toBe(1);
  expect(t.pillarVotes.get("educacion")).toBe(3);
});

test("pillar-vote tie means no dominant pillar → not substantive", () => {
  const t = createTracker();
  recordToolOutcome(t, "get_parameter_data", { parameter: "educacion", country: "PRY" }, {}, [cite("a")]);
  recordToolOutcome(t, "get_parameter_data", { parameter: "salud", country: "PRY" }, {}, [cite("b")]);
  const r = assessCompleteness("Cifra 41,2% [[cite:a]] y 12,3% [[cite:b]].", t, OK_FLAGS);
  expect(r.substantive).toBe(false);
  expect(r.target.pillar).toBeUndefined();
  expect(r.missing).toEqual([]);
});

/* ── substantive gates ──────────────────────────────────────────────────── */

test("substantive requires ≥2 distinct cite ids", () => {
  const t = baseTracker();
  const one = assessCompleteness("Solo una cifra [[cite:edu-1]] y otra vez [[cite:edu-1]].", t, OK_FLAGS);
  expect(one.substantive).toBe(false);
  const two = assessCompleteness("Cifra [[cite:edu-1]] y otra [[cite:edu-2]].", t, OK_FLAGS);
  expect(two.substantive).toBe(true);
});

test("a futuros:clarify fence blocks substantive", () => {
  const t = baseTracker();
  const answer = "Dos [[cite:a]] [[cite:b]].\n```futuros:clarify\n{\"options\":[]}\n```";
  expect(assessCompleteness(answer, t, OK_FLAGS).substantive).toBe(false);
});

test("refused blocks substantive", () => {
  const t = baseTracker();
  const r = assessCompleteness("Dos [[cite:a]] [[cite:b]].", t, { refused: true, truncated: false });
  expect(r.substantive).toBe(false);
});

test("core tools or DATA_CORE datasets make an answer substantive; lookup tools never do", () => {
  const t = createTracker();
  recordToolOutcome(t, "search_corpus", { query: "x", parameter: "educacion" }, { hits: [{}] }, []);
  expect(assessCompleteness("Dos [[cite:a]] [[cite:b]].", t, OK_FLAGS).substantive).toBe(false);
  recordToolOutcome(t, "get_dataset", { dataset_id: "cases", parameter: "educacion" }, { records: [{}] }, []);
  expect(assessCompleteness("Dos [[cite:a]] [[cite:b]].", t, OK_FLAGS).substantive).toBe(false);
  recordToolOutcome(t, "compute", { parameter: "educacion", country: "PRY" }, { result: 1 }, []);
  expect(assessCompleteness("Dos [[cite:a]] [[cite:b]].", t, OK_FLAGS).substantive).toBe(true);
});

// Reversal of the F5 overshoot, on purpose: an answer BUILT on the regulation
// OBSERVATORY (the analytic dataset) is a data diagnosis, so the depth
// contract applies — the money read and the pilots closing are enforced, while
// the regulation ingredient itself is already settled by the cited ids.
test("an observatory-grounded answer with 2 cites IS substantive; investment+pilots enforced", () => {
  const t = createTracker();
  recordToolOutcome(
    t,
    "get_dataset",
    { dataset_id: "regulation-observatory", parameter: "educacion", country: "PRY" },
    { record: { instruments: [{ citation_id: "reg-1" }, { citation_id: "reg-2" }] } },
    [cite("reg-1"), cite("reg-2")],
  );
  const r = assessCompleteness("La Ley [[cite:reg-1]] y el decreto [[cite:reg-2]].", t, OK_FLAGS);
  expect(r.substantive).toBe(true);
  expect(r.regulation).toBe("cited");
  expect(r.target).toEqual({ country: "PRY", pillar: "educacion" });
  expect(r.missing).toEqual(["investment", "pilots"]);
});

// The prompt lists "regulation lookups" as NOT full-picture ("answer exactly
// what was asked, at its natural size"): the per-cell instrument catalog and
// the per-country AI-law status must never trigger the money-read continuation
// or a synthesized pilots fence on a pure lookup answer.
test("per-cell regulation / ai-governance-country lookups stay non-substantive", () => {
  for (const dataset_id of ["regulation", "ai-governance-country"]) {
    const t = createTracker();
    recordToolOutcome(
      t,
      "get_dataset",
      { dataset_id, parameter: "educacion", country: "BRA" },
      { record: { instruments: [{ citation_id: "reg-1" }, { citation_id: "reg-2" }] } },
      [cite("reg-1"), cite("reg-2")],
    );
    const r = assessCompleteness("La Ley [[cite:reg-1]] y el decreto [[cite:reg-2]].", t, OK_FLAGS);
    expect(r.substantive).toBe(false);
    expect(r.missing).toEqual([]);
  }
});

// THE F5 regression pin: a persona lookup must never be graded substantive —
// fencing "who is the minister" answers with pilots is exactly what F5 fixed.
test("persona/entity lookups stay non-substantive: no DATA_CORE membership, no enforcement", () => {
  for (const dataset_id of ["personas", "persona", "cases", "elections", "documents"]) {
    const t = createTracker();
    recordToolOutcome(
      t,
      "get_dataset",
      { dataset_id, parameter: "educacion", country: "PRY" },
      { records: [{ name: "X" }, { name: "Y" }] },
      [cite("look-1"), cite("look-2")],
    );
    const r = assessCompleteness("Dos [[cite:look-1]] [[cite:look-2]].", t, OK_FLAGS);
    expect(r.substantive).toBe(false);
    expect(r.missing).toEqual([]);
  }
});

/* ── DATA_CORE datasets + pillar fallback ───────────────────────────────── */

// The production repro: "¿Quién lidera la región en cómputo e IA?" answered
// from the frontier stack alone — must now be substantive, with the pillar
// derived from DATASET_PILLAR (the ranking's input names no pillar/country),
// and the pilots closing enforced.
test("frontier-stack-only transcript is substantive with the tech-sovereignty pillar; pilots enforced", () => {
  const t = createTracker();
  recordToolOutcome(
    t,
    "get_dataset",
    { dataset_id: "frontier-ranking" },
    { records: [{ iso3: "BRA", compute_pflops: 100 }, { iso3: "CHL", compute_pflops: 40 }] },
    [cite("fr-1"), cite("fr-2")],
  );
  const r = assessCompleteness("Brasil lidera con 100 PFLOPS [[cite:fr-1]]; Chile suma 40 [[cite:fr-2]].", t, OK_FLAGS, () => false);
  expect(r.substantive).toBe(true);
  expect(r.target.pillar).toBe("innovacion-soberania-tecnologica");
  expect(r.target.country).toBeUndefined(); // no input named a country
  expect(r.missing).toContain("pilots");
  expect(r.missing).toContain("regulation"); // never asked → still enforced
  expect(r.investment).toBe("n/a"); // no country, no spend metric → no path
});

test("an input pillar vote beats the DATASET_PILLAR fallback", () => {
  const t = createTracker();
  recordToolOutcome(t, "get_dataset", { dataset_id: "frontier-country", country: "PRY" }, { indicators: [{}] }, [cite("fr-1")]);
  recordToolOutcome(t, "get_dataset", { dataset_id: "regulation", parameter: "educacion", country: "PRY" }, { record: { instruments: [{ citation_id: "reg-1" }] } }, [cite("reg-1")]);
  const r = assessCompleteness("Dos [[cite:fr-1]] [[cite:reg-1]].", t, OK_FLAGS);
  expect(r.target.pillar).toBe("educacion");
});

test("conflicting dataset-fallback pillars tie away — no guess, not substantive", () => {
  const t = createTracker();
  recordToolOutcome(t, "get_dataset", { dataset_id: "frontier-ranking" }, { records: [{}] }, [cite("fr-1")]);
  recordToolOutcome(t, "get_dataset", { dataset_id: "democracy-resilience" }, { data: {} }, [cite("dr-1")]);
  const r = assessCompleteness("Dos [[cite:fr-1]] [[cite:dr-1]].", t, OK_FLAGS);
  expect(r.target.pillar).toBeUndefined();
  expect(r.substantive).toBe(false);
  expect(r.missing).toEqual([]);
});

test("regulation-icr alone falls back to gobernanza-democratica and is substantive", () => {
  const t = createTracker();
  recordToolOutcome(t, "get_dataset", { dataset_id: "regulation-icr", country: "PRY" }, { records: [{ icr: 61, citation_id: "icr-pry" }] }, [cite("icr-pry")]);
  const r = assessCompleteness("El ICR es 61 [[cite:icr-pry]] frente a 70 [[cite:x]].", t, OK_FLAGS, () => false);
  expect(r.substantive).toBe(true);
  expect(r.target).toEqual({ country: "PRY", pillar: "gobernanza-democratica" });
  expect(r.regulation).toBe("cited");
  expect(r.missing).toEqual(["investment", "pilots"]);
});

// Membership pins: the analytic set in, the entity/lookup set out. A drive-by
// addition of a lookup dataset here is the F5 regression — fail loudly.
test("DATA_CORE_DATASETS membership pins", () => {
  const core = [
    "parameter-data",
    "frontier-ranking",
    "frontier-country",
    "ai-governance",
    "markets-screener",
    "financing",
    "regulation-observatory",
    "regulation-icr",
    "democracy-resilience",
  ];
  for (const id of core) expect(DATA_CORE_DATASETS.has(id)).toBe(true);
  expect(DATA_CORE_DATASETS.size).toBe(core.length);
  const lookup = [
    "personas", "persona", "personas-readiness", "cases", "case", "pilots", "pilot",
    "elections", "constitutional", "documents", "country-history", "state-history",
    "signals", "social-trends", "civic-pulse", "civic-ranking", "civic-attention", "positions",
    // per-cell lookup forms the prompt excludes from the full-picture contract
    "regulation", "ai-governance-country",
  ];
  for (const id of lookup) expect(DATA_CORE_DATASETS.has(id)).toBe(false);
});

test("DATASET_PILLAR pins: mapped defaults + deliberately unmapped panels", () => {
  expect(DATASET_PILLAR["frontier-ranking"]).toBe("innovacion-soberania-tecnologica");
  expect(DATASET_PILLAR["frontier-country"]).toBe("innovacion-soberania-tecnologica");
  expect(DATASET_PILLAR["ai-governance"]).toBe("innovacion-soberania-tecnologica");
  expect(DATASET_PILLAR["democracy-resilience"]).toBe("gobernanza-democratica");
  expect(DATASET_PILLAR["regulation-observatory"]).toBe("gobernanza-democratica");
  expect(DATASET_PILLAR["regulation-icr"]).toBe("gobernanza-democratica");
  // Cross-pillar panels must never steer the correction round to a guessed pillar.
  for (const id of ["markets-screener", "financing", "parameter-data"]) expect(DATASET_PILLAR[id]).toBeUndefined();
  // Non-core lookups cast no fallback vote (a ride-along lookup must not
  // outvote or tie away the dataset that anchors the answer).
  for (const id of ["regulation", "ai-governance-country"]) expect(DATASET_PILLAR[id]).toBeUndefined();
  // Every mapped dataset is itself core — a mapping for a non-core dataset is dead code.
  for (const id of Object.keys(DATASET_PILLAR)) expect(DATA_CORE_DATASETS.has(id)).toBe(true);
});

test("truncated answers are never enforced (missing stays empty)", () => {
  const t = baseTracker();
  const r = assessCompleteness("Dos [[cite:a]] [[cite:b]].", t, { refused: false, truncated: true });
  expect(r.substantive).toBe(true);
  expect(r.missing).toEqual([]);
});

/* ── regulation statuses ────────────────────────────────────────────────── */

function withRegulation(t: ProvenanceTracker, ids: string[]): ProvenanceTracker {
  recordToolOutcome(
    t,
    "get_dataset",
    { dataset_id: "regulation", parameter: "educacion", country: "PRY" },
    { record: { instruments: ids.map((id) => ({ citation_id: id, title: "Ley X" })) } },
    ids.map(cite),
  );
  return t;
}

test("regulation missing when get_dataset:regulation never called", () => {
  const r = assessCompleteness("Dos [[cite:a]] [[cite:b]].", baseTracker(), OK_FLAGS);
  expect(r.regulation).toBe("missing");
  expect(r.missing).toContain("regulation");
});

test("regulation cited when a regulation-class id is cited in the answer", () => {
  const t = withRegulation(baseTracker(), ["reg-1", "reg-2"]);
  const r = assessCompleteness("Cifras [[cite:edu-1]] [[cite:x]] y la Ley [[cite:reg-1]].", t, OK_FLAGS);
  expect(r.regulation).toBe("cited");
  expect(r.missing).not.toContain("regulation");
});

test("regulation retrieved_uncited when retrieved but never cited — still enforced", () => {
  const t = withRegulation(baseTracker(), ["reg-1"]);
  const r = assessCompleteness("Dos [[cite:edu-1]] [[cite:x]].", t, OK_FLAGS);
  expect(r.regulation).toBe("retrieved_uncited");
  expect(r.missing).toContain("regulation");
});

test("regulation n/a when the call returned an empty cell — never enforced", () => {
  const t = baseTracker();
  recordToolOutcome(
    t,
    "get_dataset",
    { dataset_id: "regulation", parameter: "educacion", country: "PRY" },
    { record: { instruments: [] } },
    [],
  );
  const r = assessCompleteness("Dos [[cite:edu-1]] [[cite:x]].", t, OK_FLAGS);
  expect(t.returnedEmpty.has("get_dataset:regulation")).toBe(true);
  expect(r.regulation).toBe("n/a");
  expect(r.missing).not.toContain("regulation");
});

// The observatory / ICR datasets are regulation too: a cited id from ANY of
// them settles the ingredient, whichever regulation dataset was called.
test("regulation cited from the observatory or the ICR, not only get_dataset:regulation", () => {
  for (const dataset_id of ["regulation-observatory", "regulation-icr"]) {
    const t = baseTracker();
    recordToolOutcome(t, "get_dataset", { dataset_id, parameter: "educacion", country: "PRY" }, { records: [{}] }, [
      cite("reg-alt"),
    ]);
    const r = assessCompleteness("Cobertura regulatoria [[cite:reg-alt]] y [[cite:edu-1]].", t, OK_FLAGS);
    expect(r.regulation).toBe("cited");
    expect(r.missing).not.toContain("regulation");
  }
});

// A call that returned instruments but no citable id is NOT "the corpus has
// nothing" — it grades missing so the correction round fetches instrument detail.
test("a non-empty regulation call that yielded no citable id grades missing, not n/a", () => {
  const t = baseTracker();
  recordToolOutcome(
    t,
    "get_dataset",
    { dataset_id: "regulation-observatory", parameter: "educacion", country: "PRY" },
    { records: [{ pillar: "educacion", instrument_count: 4 }] },
    [],
  );
  const r = assessCompleteness("Dos [[cite:edu-1]] [[cite:x]].", t, OK_FLAGS);
  expect(r.regulation).toBe("missing");
  expect(r.missing).toContain("regulation");
});

/* ── investment statuses ────────────────────────────────────────────────── */

// markets-screener covers all 25 countries, so a known country ALWAYS leaves a
// money-read path open — "no spend metric for this pillar" no longer excuses it.
test("investment missing when the country is known: the screener path is always available", () => {
  const t = baseTracker(); // edu-1 is "Tasa neta" — no spend label, no financing
  const r = assessCompleteness("Dos [[cite:edu-1]] [[cite:x]].", t, OK_FLAGS, () => false);
  expect(r.investment).toBe("missing");
  expect(r.missing).toContain("investment");
});

test("investment n/a only when screener came back empty, no financing, no spend metric", () => {
  const t = baseTracker();
  recordToolOutcome(
    t,
    "get_dataset",
    { dataset_id: "markets-screener", country: "PRY" },
    { dataset: "markets-screener", record: { country: "PRY", indicators: [] } },
    [],
  );
  expect(t.returnedEmpty.has("get_dataset:markets-screener")).toBe(true);
  const r = assessCompleteness("Dos [[cite:edu-1]] [[cite:x]].", t, OK_FLAGS, () => false);
  expect(r.investment).toBe("n/a");
  expect(r.missing).not.toContain("investment");
  // …but a pillar that DOES carry a governed spend metric is still enforceable.
  expect(assessCompleteness("Dos [[cite:edu-1]] [[cite:x]].", t, OK_FLAGS, () => true).investment).toBe("missing");
});

test("investment n/a when no country was ever resolved and no spend path exists", () => {
  const t = createTracker();
  recordToolOutcome(t, "get_regional_pulse", { parameter: "educacion" }, { records: [{}] }, [cite("reg-pulse-1")]);
  const r = assessCompleteness("Dos [[cite:reg-pulse-1]] [[cite:x]].", t, OK_FLAGS, () => false);
  expect(r.target.country).toBeUndefined();
  expect(r.investment).toBe("n/a");
});

// Every screener id counts — the panel's fiscal-balance / debt / FDI rows carry
// labels the spend regex would never match, and they are the affordability read.
test("all markets-screener ids class as investment, not just spend-labeled ones", () => {
  const t = baseTracker();
  recordToolOutcome(
    t,
    "get_dataset",
    { dataset_id: "markets-screener", country: "PRY" },
    {
      dataset: "markets-screener",
      record: {
        country: "PRY",
        indicators: [{ id: "fiscal_balance", label: "Balance fiscal (% del PIB)", citation_id: "scr-fisc" }],
      },
    },
    [cite("scr-fisc")],
  );
  expect(t.idClasses.get("scr-fisc")?.has("investment")).toBe(true);
  const r = assessCompleteness("El balance fiscal es -2,1% [[cite:scr-fisc]] y [[cite:edu-1]].", t, OK_FLAGS, () => false);
  expect(r.investment).toBe("cited");
  expect(r.missing).not.toContain("investment");
});

test("investment missing when a spend metric exists but none was retrieved", () => {
  const t = baseTracker();
  const r = assessCompleteness("Dos [[cite:edu-1]] [[cite:x]].", t, OK_FLAGS, () => true);
  expect(r.investment).toBe("missing");
  expect(r.missing).toContain("investment");
});

test("investment cited/retrieved_uncited over spend-labeled and financing ids", () => {
  const t = baseTracker();
  recordToolOutcome(
    t,
    "get_parameter_data",
    { parameter: "educacion", country: "PRY" },
    { indicators: [{ label: "Gasto público en educación (% del PIB)", citation_id: "spend-1" }] },
    [cite("spend-1")],
  );
  const uncited = assessCompleteness("Dos [[cite:edu-1]] [[cite:x]].", t, OK_FLAGS);
  expect(uncited.investment).toBe("retrieved_uncited");
  expect(uncited.missing).toContain("investment");
  const cited = assessCompleteness("Gasto 3,4% del PIB [[cite:spend-1]] y [[cite:edu-1]].", t, OK_FLAGS);
  expect(cited.investment).toBe("cited");
  expect(cited.missing).not.toContain("investment");
});

test("financing records returned for the country trump spendMetricExists=false", () => {
  const t = baseTracker();
  recordToolOutcome(t, "get_dataset", { dataset_id: "financing", country: "PRY" }, { records: [{}] }, [cite("fin-1")]);
  const r = assessCompleteness("Dos [[cite:edu-1]] [[cite:x]].", t, OK_FLAGS, () => false);
  expect(r.investment).toBe("retrieved_uncited");
});

/* ── pilots status ──────────────────────────────────────────────────────── */

function withPilots(t: ProvenanceTracker): ProvenanceTracker {
  recordToolOutcome(t, "find_pilots", { country: "PRY", parameter: "educacion" }, { pilots: [{ slug: "ai-tutor-pry" }] }, []);
  return t;
}

test("pilots model when the fence names a returned slug", () => {
  const t = withPilots(baseTracker());
  const answer = 'Dos [[cite:a]] [[cite:b]].\n```futuros:pilots\n{"pilots":[{"slug":"ai-tutor-pry"}]}\n```';
  const r = assessCompleteness(answer, t, OK_FLAGS);
  expect(r.pilots).toBe("model");
  expect(r.missing).not.toContain("pilots");
});

test("pilots missing when the fence names only invented slugs", () => {
  const t = withPilots(baseTracker());
  const answer = 'Dos [[cite:a]] [[cite:b]].\n```futuros:pilots\n{"pilots":[{"slug":"invented-pilot"}]}\n```';
  const r = assessCompleteness(answer, t, OK_FLAGS);
  expect(r.pilots).toBe("missing");
  expect(r.missing).toContain("pilots");
});

test("pilots missing when there is no fence at all", () => {
  const r = assessCompleteness("Dos [[cite:a]] [[cite:b]].", withPilots(baseTracker()), OK_FLAGS);
  expect(r.pilots).toBe("missing");
});

/* ── discretionary ingredients ──────────────────────────────────────────── */

test("ingredients report cited / retrieved / absent per discretionary class", () => {
  const t = baseTracker();
  recordToolOutcome(t, "get_dataset", { dataset_id: "cases", parameter: "educacion" }, { records: [{}] }, [cite("case-1")]);
  recordToolOutcome(t, "get_data_health", { parameter: "educacion", country: "PRY" }, { trust_score: 80 }, [cite("dh-1")]);
  const r = assessCompleteness("Caso [[cite:case-1]] y [[cite:edu-1]].", t, OK_FLAGS);
  expect(r.ingredients.cases).toBe("cited");
  expect(r.ingredients.data_health).toBe("retrieved");
  expect(r.ingredients.elections).toBe("absent");
  expect(r.ingredients.financing).toBe("absent");
});

/* ── pilots fence: parse + synthesize ───────────────────────────────────── */

test("extractPilotsFence mirrors parsePilots: slug regex, cap 3, dedupe, lead/why optional", () => {
  const fence = (json: string) => "```futuros:pilots\n" + json + "\n```";
  const spec = extractPilotsFence(
    fence('{"lead":"Cómo mejorar","pilots":[{"slug":"a-1","why":"w"},{"slug":"a-1"},{"slug":"Bad_Slug"},{"slug":"b-2"},{"slug":"c-3"},{"slug":"d-4"}]}'),
  );
  expect(spec).not.toBeNull();
  expect(spec!.lead).toBe("Cómo mejorar");
  expect(spec!.pilots.map((p) => p.slug)).toEqual(["a-1", "b-2", "c-3"]); // dedupe + invalid dropped + cap 3
  expect(spec!.pilots[0].why).toBe("w");
  // no plausible slug → null; malformed JSON → null; no fence → null
  expect(extractPilotsFence(fence('{"pilots":[{"slug":"NOPE!"}]}'))).toBeNull();
  expect(extractPilotsFence(fence("{not json"))).toBeNull();
  expect(extractPilotsFence("plain prose, no fence")).toBeNull();
});

test("synthesizePilotsBlock round-trips through extractPilotsFence, slugs-only", () => {
  const block = synthesizePilotsBlock(["ai-tutor-pry", "ai-tutor-pry", "Bad_Slug", "solar-mesh", "x-1", "y-2"]);
  const spec = extractPilotsFence(block);
  expect(spec).not.toBeNull();
  expect(spec!.pilots.map((p) => p.slug)).toEqual(["ai-tutor-pry", "solar-mesh", "x-1"]); // dedupe, invalid dropped, cap 3
  // NO lead, NO why — the server never writes user-language prose.
  expect(spec!.lead).toBeUndefined();
  expect(spec!.pilots.every((p) => p.why === undefined)).toBe(true);
  expect(block.includes('"lead"')).toBe(false);
  expect(block.includes('"why"')).toBe(false);
  expect(synthesizePilotsBlock(["Bad_Slug"])).toBe("");
  expect(synthesizePilotsBlock([])).toBe("");
});

/* ── instruction builder ────────────────────────────────────────────────── */

test("instruction names each missing piece with exact tool calls and the closing rule", () => {
  const t = withPilots(baseTracker());
  const r = assessCompleteness("Dos [[cite:edu-1]] [[cite:x]].", t, OK_FLAGS, () => true);
  expect(r.missing).toEqual(["regulation", "investment", "pilots"]);
  const instr = buildCompletenessInstruction(r);
  expect(instr).toContain("kept EXACTLY as written");
  expect(instr).toContain("get_dataset dataset_id=regulation parameter=educacion country=PRY");
  // The money read steers to the screener the prompt's retrieval floor teaches;
  // resolve_metric survives only as the pillar-spend fallback.
  expect(instr).toContain("get_dataset dataset_id=markets-screener country=PRY");
  expect(instr).toContain("resolve_metric");
  expect(instr).not.toContain("dataset_id=financing");
  expect(instr).toContain("recommend_action country=PRY pillar=educacion");
  expect(instr).toContain("futuros:pilots");
  expect(instr.endsWith("Respond with ONLY the additional sentences and block, in the same language as your answer — never an acknowledgment, never a restatement.")).toBe(true);
});

test("instruction uses the already-returned variant for retrieved_uncited pieces", () => {
  const t = withRegulation(baseTracker(), ["reg-1"]);
  recordToolOutcome(t, "get_dataset", { dataset_id: "financing", country: "PRY" }, { records: [{}] }, [cite("fin-1")]);
  const r = assessCompleteness("Dos [[cite:edu-1]] [[cite:x]].", t, OK_FLAGS);
  expect(r.regulation).toBe("retrieved_uncited");
  expect(r.investment).toBe("retrieved_uncited");
  const instr = buildCompletenessInstruction(r);
  const reCallCount = (instr.match(/do not re-call the tool/g) ?? []).length;
  expect(reCallCount).toBe(2);
  expect(instr).not.toContain("dataset_id=regulation parameter="); // no re-call instruction for regulation
});

test("instruction omits pieces that are not missing", () => {
  const t = withPilots(withRegulation(baseTracker(), ["reg-1"]));
  recordToolOutcome(
    t,
    "get_dataset",
    { dataset_id: "markets-screener", country: "PRY" },
    { dataset: "markets-screener", record: { country: "PRY", indicators: [] } },
    [],
  ); // screener empty + no spend metric → investment n/a
  const answer = 'Ley [[cite:reg-1]] y [[cite:edu-1]].\n```futuros:pilots\n{"pilots":[{"slug":"ai-tutor-pry"}]}\n```';
  const r = assessCompleteness(answer, t, OK_FLAGS, () => false); // investment n/a
  expect(r.missing).toEqual([]);
  const instr = buildCompletenessInstruction(r);
  expect(instr).not.toContain("1.");
});

/* ── duplicatesBase / isAckLike ─────────────────────────────────────────── */

test("duplicatesBase true at ≥40% verbatim line overlap, false below", () => {
  const base = "Línea uno.\nLínea dos.\nLínea tres.\nLínea cuatro.";
  const dupDelta = "Línea uno.\nLínea dos.\nNueva línea A.\nNueva línea B.\nNueva línea C."; // 2/5 = 40%
  expect(duplicatesBase(dupDelta, base)).toBe(true);
  const freshDelta = "Línea uno.\nNueva A.\nNueva B.\nNueva C.\nNueva D.\nNueva E."; // 1/6 < 40%
  expect(duplicatesBase(freshDelta, base)).toBe(false);
  expect(duplicatesBase("", base)).toBe(false);
  expect(duplicatesBase("   \n  \n", base)).toBe(false);
});

test("duplicatesBase ignores fence DELIMITER lines but still counts fence bodies", () => {
  const base = 'La respuesta base.\n```futuros:pilots\n{"pilots":[{"slug":"viejo"}]}\n```';
  // The demanded corrected-fence delta: delimiters match the base by
  // construction (every closer is ``` and every pilots opener is identical) —
  // counting them as content discarded exactly the correction that was asked for.
  const corrected = '```futuros:pilots\n{"pilots":[{"slug":"nuevo-piloto"}]}\n```';
  expect(duplicatesBase(corrected, base)).toBe(false);
  // An identically re-emitted JSON body IS a re-answer: body lines still count.
  const reEmitted = '```futuros:pilots\n{"pilots":[{"slug":"viejo"}]}\n```';
  expect(duplicatesBase(reEmitted, base)).toBe(true);
  // A delimiter-only delta duplicates nothing; the caller handles emptiness.
  expect(duplicatesBase("```futuros:pilots\n```", base)).toBe(false);
});

test("isAckLike catches ack families and never a data answer", () => {
  expect(isAckLike("You're right — let me re-verify those figures.")).toBe(true);
  expect(isAckLike("Tienes razón, las cifras eran incorrectas.")).toBe(true);
  expect(isAckLike("I apologize — let me rewrite the answer with correct citations.")).toBe(true);
  expect(isAckLike("Entendido, voy a corregir las citas.")).toBe(true);
  expect(isAckLike("La Ley 4088/2010 establece la gratuidad [[cite:reg-1]].")).toBe(false);
  expect(isAckLike("Lo siento, esa cifra no está en el corpus.")).toBe(false); // abstention, no redo-intent
});

/* ── language independence (end-to-end pin) ─────────────────────────────── */

test("Dutch answer text assesses identically — no language-specific matching", () => {
  const t = withPilots(withRegulation(baseTracker(), ["reg-1"]));
  recordToolOutcome(
    t,
    "get_dataset",
    { dataset_id: "markets-screener", country: "PRY" },
    {
      dataset: "markets-screener",
      record: { country: "PRY", indicators: [{ id: "gg_debt", label: "Deuda pública (% del PIB)", citation_id: "scr-1" }] },
    },
    [cite("scr-1")],
  );
  const answer =
    "Suriname besteedt 7,1% van het bbp aan onderwijs [[cite:edu-1]], terwijl de netto-inschrijving 89,4% bedraagt [[cite:x2]]. " +
    "De overheidsschuld bedraagt 41,2% [[cite:scr-1]]. " +
    "De onderwijswet regelt de leerplicht [[cite:reg-1]].\n" +
    '```futuros:pilots\n{"pilots":[{"slug":"ai-tutor-pry"}]}\n```';
  const r = assessCompleteness(answer, t, OK_FLAGS, () => false);
  expect(r.substantive).toBe(true);
  expect(r.regulation).toBe("cited");
  expect(r.investment).toBe("cited");
  expect(r.pilots).toBe("model");
  expect(r.missing).toEqual([]);
  expect(r.target).toEqual({ country: "PRY", pillar: "educacion" });
});

/* ── misc ───────────────────────────────────────────────────────────────── */

test("citedIdsIn returns distinct ids", () => {
  expect([...citedIdsIn("a [[cite:x]] b [[cite:y]] c [[cite:x]]")].sort()).toEqual(["x", "y"]);
  expect(citedIdsIn("no cites").size).toBe(0);
});

test("recordToolOutcome tolerates malformed inputs and results", () => {
  const t = createTracker();
  recordToolOutcome(t, "get_dataset", null, null, []);
  recordToolOutcome(t, "find_pilots", undefined, "string result", [null, undefined, { id: "" } as never]);
  recordToolOutcome(t, "get_parameter_data", { country: 42, parameter: null }, 7, []);
  expect(t.toolsCalled.has("get_dataset:")).toBe(true);
  expect(t.idClasses.size).toBe(0);
  expect(t.countryVotes.size).toBe(0);
});
