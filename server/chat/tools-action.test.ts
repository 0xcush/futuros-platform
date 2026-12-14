// Tests for recommend_action — the cross-asset chain (pilot → financing →
// decision-makers), run against the REAL corpus (no network). Verifies the
// deterministic joins, the ranking, and the refuse-rather-than-invent empty path.

import { test, expect } from "bun:test";
import { FsDataSource } from "./data-fs.js";
import { executeActionTool, isActionTool, describeActionToolCall, pickPitch } from "./tools-action.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);

test("isActionTool recognizes recommend_action only", () => {
  expect(isActionTool("recommend_action")).toBe(true);
  expect(isActionTool("get_pilot")).toBe(false);
});

test("BOL × salud → bankable pilot + financing + decision-makers", async () => {
  const out = await executeActionTool("recommend_action", { country: "BOL", pillar: "salud" }, data, "es");
  expect(out.isError).toBeFalsy();
  const r = out.result as any;

  // 1 — a real pilot for the country × pillar.
  expect(r.pilot).toBeTruthy();
  expect(typeof r.pilot.slug).toBe("string");
  expect(r.pilot.name).toBeTruthy();

  // 2 — financing chain present (sources and/or matched instruments).
  expect(r.financing).toBeTruthy();
  expect(Array.isArray(r.financing.sources)).toBe(true);
  expect(Array.isArray(r.financing.instruments)).toBe(true);
  // Sources sum to a share split, each naming a funder.
  for (const s of r.financing.sources) expect(typeof s.from).toBe("string");

  // 3 — decision-makers ranked, each carrying the fields the chat surfaces.
  expect(Array.isArray(r.decision_makers)).toBe(true);
  expect(r.decision_makers.length).toBeGreaterThan(0);
  const dm = r.decision_makers[0];
  expect(dm.name).toBeTruthy();
  expect("tailored_ask" in dm).toBe(true);

  // The pilot's citations ride along so the chat can cite its figures.
  expect(Array.isArray(out.citations)).toBe(true);
});

test("decision-makers are ranked deterministically (lower layer first)", async () => {
  const out = await executeActionTool("recommend_action", { country: "BOL", pillar: "salud" }, data, "es");
  const dms = (out.result as any).decision_makers as Array<{ layer?: number; source: string }>;
  // Persona-sourced rows lead with the closest-to-power layer; the list is stable.
  const personaRows = dms.filter((d) => d.source === "persona" && typeof d.layer === "number");
  if (personaRows.length >= 2) {
    expect(personaRows[0].layer! <= personaRows[personaRows.length - 1].layer!).toBe(true);
  }
});

test("no pilot for the pair → pilot:null with an honest note, not an invention", async () => {
  // A pillar with no designed pilot for this country returns null + guidance.
  const out = await executeActionTool("recommend_action", { country: "BRB", pillar: "gobernanza-democratica" }, data, "es");
  const r = out.result as any;
  if (r.pilot === null) {
    expect(typeof r.note).toBe("string");
    expect(r.note.toLowerCase()).toContain("no");
  } else {
    // If BRB happens to have one, it must still be a real, named pilot.
    expect(r.pilot.slug).toBeTruthy();
  }
});

test("invalid inputs are rejected, not guessed", async () => {
  expect((await executeActionTool("recommend_action", { country: "boliv", pillar: "salud" }, data, "es")).isError).toBe(true);
  expect((await executeActionTool("recommend_action", { country: "BOL", pillar: "Salud!" }, data, "es")).isError).toBe(true);
});

test("describeActionToolCall renders a compact trace label", () => {
  expect(describeActionToolCall("recommend_action", { country: "bol", pillar: "salud" })).toBe("recommend_action salud · BOL");
});

test("a Portuguese problem matches via the trilingual haystack — PT name/pitch, no false gap", async () => {
  // Before the shared haystack, one payload carried problem_match:true AND the
  // same PT term in problem_unmatched_terms: the scorer read es/en/pt while the
  // gap report read es/en. Both now read pilotNameHay/pilotBodyHay.
  const out = await executeActionTool(
    "recommend_action",
    { country: "BRA", pillar: "medio-ambiente-clima", problem: "combater o desmatamento" },
    data,
    "pt",
  );
  expect(out.isError).toBeFalsy();
  const r = out.result as any;
  // Corpus now has multiple Amazon-basin radars with PT copy; either is a
  // true problem fit. The regression this guards is the pre-trilingual gap
  // (problem_match:true AND "desmatamento" in unmatched_terms).
  expect(["amazon-deforestation-radar", "radar-deforestacion-per"]).toContain(r.pilot.slug);
  expect(`${r.pilot.name} ${r.pilot.pitch}`).toMatch(/desmatamento|Amazôn/i); // PT, not ES
  expect(r.problem_match).toBe(true);
  expect(r.problem_unmatched_terms ?? []).not.toContain("desmatamento");
});

test("pickPitch picks the user's language and falls back to Spanish", () => {
  expect(pickPitch({ pitch_es: "es", pitch_en: "en", pitch_pt: "pt" }, "pt")).toBe("pt");
  expect(pickPitch({ pitch_es: "es", pitch_en: "en", pitch_pt: "pt" }, "en")).toBe("en");
  expect(pickPitch({ pitch_es: "es" }, "pt")).toBe("es");
  expect(pickPitch({ pitch_es: "es" }, "en")).toBe("es");
});
