// Country eligibility over the free-text `countries_eligible` field — and the
// regression net for the class of bug that made it exist: the six
// membership-scoped catalog strings ("Países cliente BM/IFC/MIGA",
// "Mesoamérica + Belize") name no country, so the name/ISO fallbacks matched
// NOTHING — both guarantee instruments in the catalog were invisible to every
// country and reported as a real absence. No network. Run with `bun test`.

import { test, expect } from "bun:test";
import { FsDataSource } from "./data-fs.js";
import { instrumentEligibleFor } from "./instrument-eligibility.js";

/** The 25 corpus countries (same set as COUNTRY_TOKENS in the module). */
const ISO3S = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU", "GTM", "GUY", "HND",
  "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY", "SLV", "SUR", "TTO", "URY", "VEN",
];

test("WBG client scopes match every corpus country except Cuba", () => {
  // The four real catalog spellings, verbatim.
  for (const ce of ["Países cliente MIGA", "Países cliente IFC", "Países cliente BM"]) {
    expect(instrumentEligibleFor({ countries_eligible: ce }, "MEX")).toBe(true);
    expect(instrumentEligibleFor({ countries_eligible: ce }, "PER")).toBe(true);
    expect(instrumentEligibleFor({ countries_eligible: ce }, "COL")).toBe(true);
    // Cuba never joined IBRD/IFC/MIGA.
    expect(instrumentEligibleFor({ countries_eligible: ce }, "CUB")).toBe(false);
    // Non-corpus countries stay out (conservative predicate).
    expect(instrumentEligibleFor({ countries_eligible: ce }, "USA")).toBe(false);
  }
  expect(instrumentEligibleFor({ countries_eligible: "Banco Mundial" }, "URY")).toBe(true);
});

test("WBG acronyms only match as delimited tokens", () => {
  // "miga"/"ifc" embedded inside a word must not fire.
  expect(instrumentEligibleFor({ countries_eligible: "Amigable sin scope" }, "MEX")).toBe(false);
  expect(instrumentEligibleFor({ countries_eligible: "unifcx" }, "MEX")).toBe(false);
});

test("Mesoamérica + Belize covers the Salud Mesoamérica footprint only", () => {
  for (const iso of ["BLZ", "CRI", "GTM", "HND", "MEX", "NIC", "PAN", "SLV"]) {
    expect(instrumentEligibleFor({ countries_eligible: "Mesoamérica + Belize" }, iso)).toBe(true);
  }
  // Not Proyecto Mesoamérica's wider roster — the initiative doesn't operate there.
  for (const iso of ["ARG", "COL", "DOM", "BRA"]) {
    expect(instrumentEligibleFor({ countries_eligible: "Mesoamérica + Belize" }, iso)).toBe(false);
  }
});

test("existing behavior pinned: regional signals, names, delimited ISO2", () => {
  expect(instrumentEligibleFor({ countries_eligible: "all-LAC" }, "BOL")).toBe(true);
  expect(instrumentEligibleFor({ countries_eligible: "Chile" }, "CHL")).toBe(true);
  expect(instrumentEligibleFor({ countries_eligible: "Chile" }, "ARG")).toBe(false);
  expect(instrumentEligibleFor({ countries_eligible: "Cuenca del Plata (AR/BO/BR/PY/UY)" }, "PRY")).toBe(true);
  expect(instrumentEligibleFor({ countries_eligible: "Cuenca del Plata (AR/BO/BR/PY/UY)" }, "MEX")).toBe(false);
  expect(instrumentEligibleFor({ countries_eligible: "" }, "BOL")).toBe(false);
});

// ── real catalog: no instrument may be invisible to the whole region ──

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);

// "Negociado bilateralmente" names no scope at all, so the conservative
// predicate cannot place it anywhere — a documented, pre-existing gap. Any NEW
// value landing here means a curator added an instrument nobody can see:
// widen the predicate (or fix the string), don't grow this list.
const KNOWN_UNPLACEABLE = new Set(["Negociado bilateralmente"]);

test("every catalog instrument is eligible for at least one corpus country", async () => {
  const insts = await data.readJson<Record<string, unknown>[]>("financing-instruments/_index.json");
  expect(Array.isArray(insts)).toBe(true);
  const dead = insts!
    .filter((i) => !KNOWN_UNPLACEABLE.has(String(i.countries_eligible ?? "")))
    .filter((i) => !ISO3S.some((iso) => instrumentEligibleFor(i, iso)))
    .map((i) => `${i.slug}: "${i.countries_eligible}"`);
  expect(dead).toEqual([]);
});

test("guarantee instruments are visible again (the blocker repro)", async () => {
  const insts = await data.readJson<Record<string, unknown>[]>("financing-instruments/_index.json");
  const guarantees = insts!.filter((i) => i.type === "guarantee");
  // The catalog's guarantee window is exactly the MIGA/IFC pair today; if that
  // changes this stays valid — every guarantee must reach a WBG member.
  expect(guarantees.length).toBeGreaterThan(0);
  for (const g of guarantees) {
    expect(instrumentEligibleFor(g, "MEX")).toBe(true);
  }
});
