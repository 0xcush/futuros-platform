// The provenance PARTITION behind the three evidence blocks (laws, press/social
// signal, people) and the label→ISO3 resolution behind the chat map.
//
// All four predicates decide what an answer's citations MEAN — is this id a law,
// a person, a press signal, a country? — so each is a pure function, tested here
// against the real id shapes the server mints. Run with `bun test`.

import { test, expect } from "bun:test";
import { isoForLabel } from "./ChatMap";
import { isSignalCitationId } from "./ChatNews";
import { personaIdsFromCites } from "./ChatPersonas";
import { lawCitationIds, lawIsoFromCitationId } from "./ChatLaws";

/* ── people ───────────────────────────────────────────────────── */

test("persona ids survive hyphens in the profile slug", () => {
  expect(personaIdsFromCites(["persona-min-ciencia-arg-src-0"])).toEqual(["min-ciencia-arg"]);
  expect(personaIdsFromCites(["persona-mia-mottley-src-11"])).toEqual(["mia-mottley"]);
});

test("one profile cited through several of its sources yields ONE person", () => {
  expect(personaIdsFromCites(["persona-x-y-src-0", "persona-x-y-src-3", "persona-x-y-src-1"])).toEqual(["x-y"]);
});

test("non-persona ids are never mistaken for people", () => {
  expect(personaIdsFromCites(["wb-gini-pry", "web-1", "news-bra-salud-0", "personas-index"])).toEqual([]);
  // The `-src-<n>` tail is mandatory: a bare "persona-…" is not a source cite.
  expect(personaIdsFromCites(["persona-mia-mottley"])).toEqual([]);
});

/* ── press / social signal ────────────────────────────────────── */

test("signal prefixes are exactly the four the signal tools mint", () => {
  for (const id of ["news-bra-salud-0", "pulse-educacion-MEX-2", "attn-COL-1", "civic-PER-4"]) {
    expect(isSignalCitationId(id)).toBe(true);
  }
});

test("a corpus indicator is never marked as unverified news", () => {
  for (const id of ["wb-sp-dyn-le00-in-latam-2024", "icr-BRA", "unsdg_homicide-ECU-2024", "web-3"]) {
    expect(isSignalCitationId(id)).toBe(false);
  }
});

/* ── laws ─────────────────────────────────────────────────────── */

test("a regulation citation id is recognized by its uppercase ISO3 prefix", () => {
  expect(lawIsoFromCitationId("ARG-cur-cohesion-identidad-genero-26743")).toBe("ARG");
  expect(lawIsoFromCitationId("BRA-gobernanza-democratica-constitucion")).toBe("BRA");
});

test("only real ISO3 codes qualify, and no other citation family collides", () => {
  expect(lawIsoFromCitationId("XXX-some-law")).toBeUndefined();
  expect(lawIsoFromCitationId("wb-gini-pry")).toBeUndefined();
  expect(lawIsoFromCitationId("web-1")).toBeUndefined();
  // Lowercase ISO tails appear on ordinary corpus ids and must NOT match.
  expect(lawIsoFromCitationId("arg-cur-something")).toBeUndefined();
});

test("law ids are deduped in first-cited order", () => {
  expect(lawCitationIds(["ARG-a", "wb-x", "ARG-a", "CHL-b"])).toEqual(["ARG-a", "CHL-b"]);
});

/* ── label → ISO3 for the map ─────────────────────────────────── */

test("country labels resolve in all three UI languages", () => {
  expect(isoForLabel("Brasil")).toBe("BRA");
  expect(isoForLabel("Brazil")).toBe("BRA");
  expect(isoForLabel("México")).toBe("MEX");
  expect(isoForLabel("Mexico")).toBe("MEX");
  expect(isoForLabel("República Dominicana")).toBe("DOM");
  expect(isoForLabel("Dominican Republic")).toBe("DOM");
});

test("accents, case and ISO codes all resolve to the same country", () => {
  expect(isoForLabel("mexico")).toBe("MEX");
  expect(isoForLabel("MEX")).toBe("MEX");
  expect(isoForLabel("MX")).toBe("MEX");
});

test("an annotated label falls back to its head", () => {
  expect(isoForLabel("Brasil (2024)")).toBe("BRA");
  expect(isoForLabel("Chile · educación")).toBe("CHL");
});

test("a non-country label maps to nothing, so it is never drawn on the map", () => {
  expect(isoForLabel("América Latina")).toBeUndefined();
  expect(isoForLabel("Promedio regional")).toBeUndefined();
  expect(isoForLabel("")).toBeUndefined();
  expect(isoForLabel(undefined)).toBeUndefined();
});
