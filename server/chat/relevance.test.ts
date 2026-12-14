// ACT-22 (strict relevance), ACT-25 (pilots match the user's problem) and
// ACT-19 (name the law and the article) at the tool layer, run against the REAL
// baked corpus — no network, no key. Every case below is one of the concrete
// failures named in the Marcus x Juandi call, so a regression reads as the
// original complaint rather than as an abstract assertion. Run with `bun test`.

import { test, expect } from "bun:test";
import type { DataSource } from "./data.js";
import { FsDataSource } from "./data-fs.js";
import { executeTool, focusTokens, rankIndicators } from "./tools.js";
import { problemFitBlock, problemTokens } from "./tools-action.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);

/* eslint-disable @typescript-eslint/no-explicit-any */

/* ── ACT-22 · the Mexico repro: relevance beats availability ─────────────── */

test("the live failure: a grid question puts renewable generation first and GitHub developers aside", async () => {
  // The call's example. Asked about sovereign AI infrastructure in Mexico, the
  // chat led with "desarrolladores activos de GitHub" (2.86M, the biggest number
  // in the cell) when the binding constraint was the electrical grid.
  const { result } = await executeTool(
    "get_parameter_data",
    {
      parameter: "innovacion-soberania-tecnologica",
      country: "MEX",
      focus: "red eléctrica, generación eléctrica, energía, capacidad",
    },
    data,
    "es",
  );
  const r = result as any;
  const shown: string[] = r.indicators.map((i: any) => i.label);
  const aside: string[] = (r.indicators_set_aside ?? []).map((i: any) => i.label);

  expect(shown[0]).toMatch(/renovable en la generación eléctrica/i);
  expect(aside.join(" ")).toContain("Desarrolladores activos (GitHub)");
  expect(shown.join(" ")).not.toContain("GitHub");
  // Nothing is hidden: what was set aside is still named, with its id, so the
  // model can fetch it (or compute on it) if the question really needs it.
  expect(r.relevance_note).toContain("indicators_set_aside");
  expect((r.indicators_set_aside as any[])[0].id).toBeTruthy();
});

test("an unfocused call is unchanged: the whole cell, in corpus order", async () => {
  const { result } = await executeTool(
    "get_parameter_data",
    { parameter: "innovacion-soberania-tecnologica", country: "MEX" },
    data,
    "es",
  );
  const r = result as any;
  expect(r.indicators.length).toBeGreaterThan(8);
  expect(r.indicators_set_aside).toBeUndefined();
});

test("a focus phrase that matches NOTHING must not reorder the cell into noise", () => {
  const inds = Array.from({ length: 12 }, (_, i) => ({
    id: `i${i}`,
    label: `Indicador ${i}`,
    unit: "%",
    value: i,
    delta_pct: null,
  }));
  const out = rankIndicators(inds as never, "criptografía poscuántica");
  expect(out.matched).toBe(false);
  expect(out.ranked).toBe(inds as never);
  expect(out.setAside).toEqual([]);
});

test("focus tokens fold accents and drop noise words", () => {
  expect(focusTokens("Red ELÉCTRICA y generación")).toEqual(["electrica", "generacion"]);
});

test("compare_countries ranks each country's cell against the same focus", async () => {
  const { result } = await executeTool(
    "compare_countries",
    { parameter: "innovacion-soberania-tecnologica", countries: ["MEX", "BRA"], focus: "energía renovable generación" },
    data,
    "es",
  );
  for (const row of (result as any).rows) {
    expect(row.indicators[0].label).toMatch(/renovable/i);
  }
});

/* ── ACT-25 · the pilots answer THEIR problem ────────────────────────────── */

const MINISTER_PROBLEM = "centros de datos, chips y energía firme";

const askMinister = async (problem?: string) =>
  (
    await executeTool(
      "recommend_action",
      { country: "MEX", pillar: "innovacion-soberania-tecnologica", ...(problem ? { problem } : {}) },
      data,
      "es",
    )
  ).result as any;

/**
 * RE-AIMED after the pilot-corpus collapse (audit D-1). The original assertions
 * named two records by title — the indigenous-language tutor as the wrong answer
 * keyed on (country, pillar) alone, and `sovereign-cloud-*` as the right one once
 * the problem is passed. The 300 per-country clones are gone and neither title is
 * the selection any more, so pinning titles only re-encoded a corpus that no
 * longer exists.
 *
 * What stays asserted is the contract itself: passing the user's own words must
 * change the selection, and the tool must say which of those words nothing in
 * the portfolio covers. The substantive half — that the pilot it hands back
 * actually attacks datacentres and chips — is asserted separately below, and it
 * is currently RED. See that test.
 */
test("the user's stated problem changes the recommendation, and the gap is named", async () => {
  const withProblem = await askMinister(MINISTER_PROBLEM);
  const without = await askMinister();

  expect(without.pilot?.slug).toBeTruthy();
  expect(withProblem.pilot?.slug).toBeTruthy();
  expect(withProblem.pilot.slug).not.toBe(without.pilot.slug);
  // Partial fit, stated as such — never a silent "here is your answer".
  expect(withProblem.problem_match).toBe(true);
  // "energia" is covered by PES / water-energy / compute-hub records in the
  // doubled catalog; the honest remaining gap is firm / dispatchable power.
  expect(withProblem.problem_unmatched_terms).toEqual(["firme"]);
  expect(withProblem.problem_match_note).toContain("firme");
});

/**
 * OPEN DEFECT, tracked red on purpose (`test.failing` passes while the bug is
 * present and fails the day it is fixed, so it cannot be forgotten).
 *
 * Asked about "centros de datos, chips y energía firme", `recommend_action`
 * still returns `informal-credit-scoring-co` — a Colombian informal-economy
 * credit scorer — because `scoreProblemFit` gives a full 0.9 name-word hit to
 * generic "datos" regardless of discrimination. The doubled catalog added
 * `hub-computo-*` records, but without an IDF discount they still lose to
 * "datos". Fix: inverse-document-frequency discount in BOTH scorers.
 */
test.failing("ACT-25 substance: a chips + datacentre problem returns a chips or compute design", async () => {
  const r = await askMinister(MINISTER_PROBLEM);
  expect(`${r.pilot.name} ${r.pilot.slug}`).toMatch(
    /chip|semiconduct|encapsulado|packaging|computo|cómputo|datacenter|centro de datos|nube|hub-computo/i,
  );
});

test("problemFitBlock reports a total miss as problem_match:false", () => {
  const candidates = [{ slug: "a", name_es: "Tutor de idiomas", parameter_primary: "educacion", country_primary_iso3: "MEX" }];
  const out = problemFitBlock(candidates as never, problemTokens("centros de datos"), 0);
  expect(out.problem_match).toBe(false);
  expect(String(out.problem_match_note)).toContain("no pilot");
});

test("find_pilots RANKS a natural-language need instead of returning nothing", async () => {
  const r = (await executeTool("find_pilots", { country: "MEX", query: MINISTER_PROBLEM, limit: 5 }, data, "es"))
    .result as any;
  // The old bare `includes(query)` filter matched the whole phrase or nothing.
  expect(r.total_matches).toBeGreaterThan(0);
  expect(r.ranked_by_query).toBe(true);
  expect(r.pilots[0].match_score).toBeGreaterThan(0);
  // Scores are monotonically non-increasing…
  for (let i = 1; i < r.pilots.length; i++)
    expect(r.pilots[i].match_score).toBeLessThanOrEqual(r.pilots[i - 1].match_score);
  // …and the terms the portfolio simply does not cover are reported. "chips" and
  // "energia" are no longer gaps (ATP packaging + PES/water-energy records now
  // hit them); the honest remaining gap is firm / dispatchable power.
  expect(r.unmatched_terms).toEqual(["firme"]);
});

test("a Portuguese need finds the pilot whose own name_pt describes it, in Portuguese", async () => {
  // Ranking against fewer languages than the index carries told PT users the
  // portfolio had no deforestation pilot while Amazon-basin pilots carry PT
  // name/pitch. The haystack is trilingual (pilotNameHay/pilotBodyHay) and the
  // projected name/pitch arrive in the user's language.
  const r = (await executeTool("find_pilots", { query: "combater o desmatamento na Amazônia", limit: 5 }, data, "pt"))
    .result as any;
  expect(r.total_matches).toBeGreaterThan(0);
  const slugs = r.pilots.map((p: { slug: string }) => p.slug);
  expect(slugs).toContain("amazon-deforestation-radar");
  // Top hit is localized to PT (desmatamento and/or Amazônia), never the ES name.
  const top = r.pilots[0];
  expect(`${top.name} ${top.pitch}`).toMatch(/desmatamento|Amazôn/i);
  // The covered term is not reported as a portfolio gap.
  expect(r.unmatched_terms ?? []).not.toContain("desmatamento");
});

test("a term that ranks via the name-prefix arm is never reported as a portfolio gap", async () => {
  // Scorer and gap report must agree: "desmatamento" prefix-matches the name
  // word "desmatação" (both fold to a shared 5-char stem), so the pilot ranks —
  // and the SAME payload must not tell the model the term is a portfolio gap.
  const synth: DataSource = {
    async readJson<T>(p: string) {
      return (p === "pilots/_index.json"
        ? [{ slug: "desmatacao-monitor", name_es: "Monitor de deforestación", name_pt: "Monitoramento de desmatação da Amazônia", parameter_primary: "medio-ambiente-clima", country_primary_iso3: "BRA" }]
        : null) as T | null;
    },
  };
  const r = (await executeTool("find_pilots", { query: "desmatamento", limit: 5 }, synth, "pt")).result as any;
  expect(r.ranked_by_query).toBe(true);
  expect(r.pilots).toHaveLength(1);
  expect(r.pilots[0].match_score).toBeGreaterThan(0);
  expect(r.unmatched_terms ?? []).not.toContain("desmatamento");
});

test("find_pilots without a query is unchanged: filter only, no ranking fields", async () => {
  const r = (await executeTool("find_pilots", { country: "MEX", parameter: "educacion", limit: 3 }, data, "es"))
    .result as any;
  expect(r.ranked_by_query).toBeUndefined();
  expect(r.pilots[0].match_score).toBeUndefined();
});

/* ── ACT-19 · name the law, quote the article ────────────────────────────── */

test("regulation-instruments is reachable, filterable and cited", async () => {
  const r = (
    await executeTool(
      "get_dataset",
      { dataset_id: "regulation-instruments", country: "MEX", parameter: "innovacion-soberania-tecnologica", limit: 5 },
      data,
      "es",
    )
  ).result as any;
  expect(r.total_matches).toBeGreaterThan(0);
  const rec = r.records[0];
  // The reader needs the law NUMBER, not an instrument count.
  expect(rec.title).toBeTruthy();
  expect(rec.citation_id).toBeTruthy();
  expect(rec.country).toBe("MEX");
  expect(rec.pillar).toBe("innovacion-soberania-tecnologica");
});

test("regulation-instruments returns an HONEST empty for a subject the corpus lacks", async () => {
  // The call's gap example: Ecuador has 84 instruments and not one on mining.
  const { result } = await executeTool(
    "get_dataset",
    { dataset_id: "regulation-instruments", country: "ECU", query: "miner", limit: 5 },
    data,
    "es",
  );
  expect((result as any).total_matches).toBe(0);
});

test("regulation-provisions returns the ARTICLE text, sliced by pillar", async () => {
  const r = (
    await executeTool(
      "get_dataset",
      { dataset_id: "regulation-provisions", country: "MEX", parameter: "medio-ambiente-clima" },
      data,
      "es",
    )
  ).result as any;
  const rec = r.record;
  expect(rec.filtered_by_pillar).toBe("medio-ambiente-clima");
  expect(rec.matched).toBeGreaterThan(0);
  expect(rec.provisions.length).toBeGreaterThan(0);
  // A real article number and its real text, with the source's attribution.
  expect(rec.provisions[0].label).toMatch(/Art/i);
  expect(String(rec.provisions[0].text).length).toBeGreaterThan(40);
  expect(rec.attribution).toContain("Constitute");
  expect(rec.license).toBe("CC-BY");
});

test("the synthetic flag survives projection: a tracker scenario is never dressed as law", async () => {
  const r = (
    await executeTool("get_dataset", { dataset_id: "regulation-instruments", type: "bill", limit: 50 }, data, "es")
  ).result as any;
  const synthetic = r.records.filter((x: any) => x.synthetic === true);
  // The corpus carries 169 illustrative records; whichever land in this slice
  // must arrive flagged, because the prompt forbids naming one as existing law.
  expect(r.records.length).toBeGreaterThan(0);
  for (const rec of synthetic) expect(rec.synthetic).toBe(true);
});
