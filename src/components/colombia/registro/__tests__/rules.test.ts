// The eligibility engine of /colombia/alivios, pinned against the real fixture.
// Run with `bun test src/components/colombia/registro/__tests__/rules.test.ts`.
//
// The engine's whole claim is that a citizen can be told WHY. That claim only
// survives if the answer is stable: the same household must get the same verdict
// on every machine, on every run, and the per-program counts printed on the page
// must be reproducible by anyone with the fixture. So the counts are asserted as
// literals here — if a rule changes, this file is where the change is declared.

import { test, expect } from "bun:test";
import { join } from "node:path";
import type { DamnificadoHousehold, ReliefProgramId } from "../../../../types/colombia";
import {
  APPLICATION_STAGES,
  applicationTimeline,
  evaluateHousehold,
  evaluateProgram,
  PROGRAM_RULES,
  RULES_BY_PROGRAM,
  stageIndexFor,
  tallyPrograms,
} from "../rules";

const ROOT = join(import.meta.dir, "..", "..", "..", "..", "..");
const HOUSEHOLDS = join(ROOT, "public", "data", "colombia", "fixtures", "households.json");

const file = await Bun.file(HOUSEHOLDS).json();
const households: DamnificadoHousehold[] = file.households;

const byId = (id: string): DamnificadoHousehold => {
  const h = households.find((x) => x.household_id === id);
  if (!h) throw new Error(`fixture is missing ${id}`);
  return h;
};

// --- The fixture is what we think it is ------------------------------------

test("fixture is the synthetic 205-household registry", () => {
  expect(file.synthetic).toBe(true);
  expect(households.length).toBe(205);
  expect(households.every((h) => h.synthetic === true)).toBe(true);
});

// --- Rule set shape ---------------------------------------------------------

test("every announced program has a rule set and every rule set is reachable", () => {
  const ids: ReliefProgramId[] = [
    "servicios_publicos",
    "arriendo",
    "tributario",
    "apoyo_familias",
    "apoyo_comerciantes",
  ];
  expect(PROGRAM_RULES.map((r) => r.program).sort()).toEqual([...ids].sort());
  for (const id of ids) expect(RULES_BY_PROGRAM[id].program).toBe(id);
  // A rule with no i18n key renders a raw key to the citizen it is explaining
  // itself to, which is worse than showing nothing.
  for (const set of PROGRAM_RULES) {
    expect(set.rationale_key.startsWith("colombia.c.")).toBe(true);
    expect(set.rules.length).toBeGreaterThan(0);
    for (const rule of set.rules) expect(rule.label_key.startsWith("colombia.c.rule")).toBe(true);
  }
});

// --- Per-program counts, deterministic --------------------------------------

test("program tallies over the fixture are exactly reproducible", () => {
  const tally = Object.fromEntries(tallyPrograms(households).map((t) => [t.program, t]));

  expect(tally.servicios_publicos.eligible).toBe(173);
  expect(tally.arriendo.eligible).toBe(76);
  expect(tally.tributario.eligible).toBe(112);
  expect(tally.apoyo_familias.eligible).toBe(136);
  expect(tally.apoyo_comerciantes.eligible).toBe(65);

  for (const t of Object.values(tally)) {
    expect(t.eligible + t.not_eligible).toBe(households.length);
  }

  // Rule hit counts back the "¿por qué?" panel — pin the discriminating ones.
  expect(tally.arriendo.by_rule.vivienda_destruida).toBe(76);
  expect(tally.apoyo_comerciantes.by_rule.negocio_afectado).toBe(65);
  expect(tally.servicios_publicos.by_rule.albergado).toBe(49);
});

test("tallying twice yields identical objects", () => {
  expect(tallyPrograms(households)).toEqual(tallyPrograms(households));
});

// --- The rules mean what the page says they mean ----------------------------

test("arriendo requires a destroyed dwelling and nothing else", () => {
  const set = RULES_BY_PROGRAM.arriendo;
  for (const h of households) {
    expect(evaluateProgram(h, set).eligible).toBe(h.dwelling_status === "destruida");
  }
});

test("apoyo_comerciantes requires the negocio_afectado need tag", () => {
  const set = RULES_BY_PROGRAM.apoyo_comerciantes;
  for (const h of households) {
    expect(evaluateProgram(h, set).eligible).toBe(h.needs.includes("negocio_afectado"));
  }
});

test("an `alguna` verdict names the conditions that passed, a `todas` verdict the ones that failed", () => {
  const sheltered = households.find((h) => h.shelter_id && h.dwelling_status === "destruida")!;
  const servicios = evaluateProgram(sheltered, RULES_BY_PROGRAM.servicios_publicos);
  expect(servicios.eligible).toBe(true);
  expect(servicios.decisive).toContain("vivienda_afectada");
  expect(servicios.decisive).toContain("albergado");

  const habitable = households.find(
    (h) => h.dwelling_status === "habitable" && !h.needs.includes("negocio_afectado"),
  )!;
  const comerciantes = evaluateProgram(habitable, RULES_BY_PROGRAM.apoyo_comerciantes);
  expect(comerciantes.eligible).toBe(false);
  expect(comerciantes.decisive).toEqual(["negocio_afectado"]);
});

test("evaluateHousehold answers for all five programs", () => {
  const verdicts = evaluateHousehold(households[0]);
  expect(verdicts.length).toBe(5);
  expect(new Set(verdicts.map((v) => v.program)).size).toBe(5);
});

// --- Status checker timeline ------------------------------------------------

test("stage index maps the registry status onto the four-stage track", () => {
  expect(stageIndexFor("no_elegible")).toBe(-1);
  expect(stageIndexFor("elegible")).toBe(0);
  expect(stageIndexFor("en_revision")).toBe(1);
  expect(stageIndexFor("aprobado")).toBe(2);
  expect(stageIndexFor("pagado")).toBe(3);
});

test("a known fixture household resolves end to end in the status checker", () => {
  // HOG-2026-00003: arriendo "pagado", apoyo_comerciantes "no_elegible".
  const h = byId("HOG-2026-00003");
  expect(h.eligibility.arriendo).toBe("pagado");

  const paid = applicationTimeline(h, "arriendo");
  expect(paid.length).toBe(APPLICATION_STAGES.length);
  expect(paid.every((s) => s.reached)).toBe(true);
  expect(paid.map((s) => s.stage)).toEqual([...APPLICATION_STAGES]);
  // Stages are dated forward from the registration, never before it.
  const dates = paid.map((s) => Date.parse(s.at!));
  expect(dates[0]).toBe(Date.parse(h.registered_at));
  for (let i = 1; i < dates.length; i++) expect(dates[i]).toBeGreaterThan(dates[i - 1]);

  const none = applicationTimeline(h, "apoyo_comerciantes");
  expect(none.some((s) => s.reached)).toBe(false);
});

test("timelines are stable across calls — a screenshot keeps matching the screen", () => {
  const h = byId("HOG-2026-00001");
  expect(applicationTimeline(h, "servicios_publicos")).toEqual(
    applicationTimeline(h, "servicios_publicos"),
  );
});
