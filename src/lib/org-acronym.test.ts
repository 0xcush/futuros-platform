// The institution named in the reader's language. The /governance
// recommendation block and — once P8 lands — the baked pilot titles both read
// this roster, so the three-language forms and the text rewriter are pinned here.
// Run with `bun test src/lib/org-acronym.test.ts`.

import { test, expect } from "bun:test";
import {
  ORGS,
  isOrgKey,
  localizeAcronym,
  localizeAcronyms,
  orgAcronym,
  orgByToken,
  orgName,
} from "./org-acronym";

// ---------------------------------------------------------------------------
// The finding: the English build said BID and CEPAL
// ---------------------------------------------------------------------------

test("the two bodies the audit caught render their English acronym in English", () => {
  expect(orgAcronym("idb", "en")).toBe("IDB");
  expect(orgAcronym("eclac", "en")).toBe("ECLAC");
  expect(orgAcronym("idb", "es")).toBe("BID");
  expect(orgAcronym("eclac", "es")).toBe("CEPAL");
  // Portuguese keeps BID/CEPAL — they are the Portuguese forms too, not a fallback.
  expect(orgAcronym("idb", "pt")).toBe("BID");
  expect(orgAcronym("eclac", "pt")).toBe("CEPAL");
});

test("a body whose acronym is language-invariant returns the same string everywhere", () => {
  for (const lang of ["es", "en", "pt"] as const) {
    expect(orgAcronym("caf", lang)).toBe("CAF");
    expect(orgAcronym("celac", lang)).toBe("CELAC");
  }
});

test("the acronyms that really do differ in Portuguese", () => {
  expect(orgAcronym("paho", "es")).toBe("OPS");
  expect(orgAcronym("paho", "en")).toBe("PAHO");
  expect(orgAcronym("paho", "pt")).toBe("OPAS");
  expect(orgAcronym("mercosur", "pt")).toBe("Mercosul");
  expect(orgAcronym("unasur", "pt")).toBe("UNASUL");
});

test("orgName gives the expansion in the reader's language", () => {
  expect(orgName("eclac", "en")).toBe("Economic Commission for Latin America and the Caribbean");
  expect(orgName("oas", "es")).toBe("Organización de los Estados Americanos");
  expect(orgName("undp", "pt")).toBe("Programa das Nações Unidas para o Desenvolvimento");
});

// ---------------------------------------------------------------------------
// Roster integrity — a wrong row here would silently rewrite shipped text
// ---------------------------------------------------------------------------

test("every row carries all three acronyms and all three names", () => {
  for (const o of ORGS) {
    for (const field of ["acronym", "acronym_en", "acronym_pt", "name", "name_en", "name_pt"] as const) {
      expect(o[field].trim().length).toBeGreaterThan(0);
    }
  }
});

test("no two rows claim the same spelling", () => {
  const seen = new Map<string, string>();
  for (const o of ORGS) {
    for (const token of [o.acronym, o.acronym_en, o.acronym_pt, ...(o.aliases ?? [])]) {
      const owner = seen.get(token);
      expect(owner === undefined || owner === o.key).toBe(true);
      seen.set(token, o.key);
    }
  }
});

test("acronyms are plain word tokens — the rewriter builds a regex out of them", () => {
  for (const o of ORGS) {
    for (const token of [o.acronym, o.acronym_en, o.acronym_pt, ...(o.aliases ?? [])]) {
      expect(token).toMatch(/^[A-Za-z0-9]+$/);
    }
  }
});

test("isOrgKey narrows a template placeholder", () => {
  expect(isOrgKey("idb")).toBe(true);
  expect(isOrgKey("IDB")).toBe(false);
  expect(isOrgKey("worldbank")).toBe(false);
});

// ---------------------------------------------------------------------------
// Reverse lookup and single-token restatement
// ---------------------------------------------------------------------------

test("any language's spelling resolves to the same institution", () => {
  expect(orgByToken("BID")?.key).toBe("idb");
  expect(orgByToken("IDB")?.key).toBe("idb");
  expect(orgByToken("ECLAC")?.key).toBe("eclac");
  expect(orgByToken("MERCOSUR")?.key).toBe("mercosur"); // casing variant via aliases
  expect(orgByToken("CEPALSTAT")).toBeUndefined();
});

test("localizeAcronym restates a known token and passes anything else through", () => {
  expect(localizeAcronym("ECLAC", "es")).toBe("CEPAL");
  expect(localizeAcronym("CEPAL", "en")).toBe("ECLAC");
  expect(localizeAcronym("Banco Mundial", "en")).toBe("Banco Mundial");
});

// ---------------------------------------------------------------------------
// Text rewriting — the P8 case (acronym baked into a title)
// ---------------------------------------------------------------------------

test("the mirror defect: an English acronym inside a Spanish title", () => {
  expect(localizeAcronyms("Red ECLAC · 12 puertos", "es")).toBe("Red CEPAL · 12 puertos");
  expect(localizeAcronyms("Red CEPAL · 12 puertos", "en")).toBe("Red ECLAC · 12 puertos");
});

test("several acronyms in one sentence, each in its own language form", () => {
  expect(localizeAcronyms("BID y CAF financian; CEPAL analiza", "en")).toBe(
    "IDB y CAF financian; ECLAC analiza",
  );
});

test("a longer word that merely contains an acronym is left alone", () => {
  // CEPALSTAT is a source key that appears all over the corpus; rewriting it
  // would break citations, not just prose.
  expect(localizeAcronyms("Serie CEPALSTAT 2024", "en")).toBe("Serie CEPALSTAT 2024");
  expect(localizeAcronyms("BIDLab", "en")).toBe("BIDLab");
  expect(localizeAcronyms("caf", "en")).toBe("caf"); // lower case is not the acronym
});

test("hyphenated and punctuated neighbours still resolve", () => {
  expect(localizeAcronyms("OTCA-Brasil (2025)", "en")).toBe("ACTO-Brasil (2025)");
  expect(localizeAcronyms("acuerdo OEA/OPS", "en")).toBe("acuerdo OAS/PAHO");
});

test("an acronym that collides with an ordinary word is never read out of prose", () => {
  // "ACTO" is the Spanish word in upper case; only the unambiguous OTCA/OTCA
  // forms drive the rewrite.
  expect(localizeAcronyms("ACTO PÚBLICO", "es")).toBe("ACTO PÚBLICO");
  expect(localizeAcronyms("OTCA", "en")).toBe("ACTO");
});

test("empty and acronym-free strings come back untouched", () => {
  expect(localizeAcronyms("", "en")).toBe("");
  expect(localizeAcronyms("un texto cualquiera sin siglas", "en")).toBe(
    "un texto cualquiera sin siglas",
  );
});
