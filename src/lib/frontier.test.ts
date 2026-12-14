// The honesty contract of `/frontera`, asserted against the REAL baked corpus.
// Run with `bun test src/lib/frontier.test.ts`.
//
// `scripts/check-frontier-provenance.ts` guards the DATA. This guards the
// RENDERER's reading of it, which is where the same defects come back:
//
//   · a fetch failure drawn as a zero (or a fetched zero greyed out as an
//     absence) — the two states must stay distinguishable end to end;
//   · a figure rendered without the citation the ingest wrote beside it;
//   · a country that never loaded silently counted as a country that answered.
//
// The expected numbers below are read off the corpus, not hard-coded, EXCEPT
// the four headline findings, which are pinned on purpose: if the region ever
// does host a frontier AI data centre or a named quantum computer, this test
// must fail and force the copy to be rewritten rather than quietly going stale.

import { test, expect } from "bun:test";
import { join } from "node:path";
import {
  absenceFindings,
  corpusTotals,
  frontierDisplay,
  frontierNumber,
  frontierUnit,
  readingsFor,
  tally,
  type FrontierCorpus,
  type FrontierCountryFile,
  type FrontierIndex,
} from "./frontier";
import type { Lang } from "../i18n/I18nProvider";

const ROOT = join(import.meta.dir, "..", "..");
const DIR = join(ROOT, "public", "data", "frontier-indicators");

const index: FrontierIndex = await Bun.file(join(DIR, "_index.json")).json();

const corpus: FrontierCorpus = new Map();
for (const c of index.countries_by_sourced_values_desc) {
  const file: FrontierCountryFile = await Bun.file(join(DIR, `${c.iso3}.json`)).json();
  corpus.set(file.iso3, file);
}

/** The renderer never localizes country names in these assertions. */
const nameOf = (iso3: string, _lang: Lang) => iso3;

/* ─────────────────────────────────────────────── the three states hold ──── */

test("every row is exactly one of: fetched value, fetched zero, no source", () => {
  for (const file of corpus.values()) {
    for (const ind of file.indicators) {
      if (ind.status === "no-source") {
        // An absence carries nothing: not a zero, not a citation, not a vintage.
        expect(ind.value).toBeNull();
        expect(ind.citation_id).toBeNull();
      } else {
        expect(typeof ind.value).toBe("number");
        expect(ind.citation_id).toBeTruthy();
        if (ind.status === "sourced-zero") expect(ind.value).toBe(0);
        else expect(ind.value).not.toBe(0);
      }
    }
  }
});

test("every rendered figure resolves to a citation record in its own file", () => {
  for (const file of corpus.values()) {
    const ids = new Set(file.citations.map((c) => c.id));
    for (const ind of file.indicators) {
      if (ind.status === "no-source") continue;
      expect(ids.has(ind.citation_id as string)).toBe(true);
    }
  }
});

/* ─────────────────────────────────────────────────────── the derivations ── */

test("tally counts countries, and the three counts partition the corpus", () => {
  const ids = new Set([...corpus.values()][0].indicators.map((i) => i.id));
  for (const id of ids) {
    const t = tally(readingsFor(corpus, id, "es", nameOf));
    expect(t.nonZero + t.zero + t.noSource).toBe(corpus.size);
    expect(t.withValue).toBe(t.nonZero + t.zero);
  }
});

test("a country absent from the corpus contributes no row, never a zero", () => {
  const partial: FrontierCorpus = new Map([["BRA", corpus.get("BRA") as FrontierCountryFile]]);
  const rows = readingsFor(partial, "iaea_cnpp_operable_power_reactors", "es", nameOf);
  expect(rows).toHaveLength(1);
  expect(tally(rows)).toEqual({ withValue: 1, nonZero: 1, zero: 0, noSource: 0 });
});

test("corpus totals match the sum of the per-country summaries", () => {
  const totals = corpusTotals(index);
  expect(totals.indicators).toBe(index.countries * index.indicators_per_country);
  let sourced = 0;
  let zeros = 0;
  let none = 0;
  for (const f of corpus.values()) {
    sourced += f.indicators.filter((i) => i.status === "sourced").length;
    zeros += f.indicators.filter((i) => i.status === "sourced-zero").length;
    none += f.indicators.filter((i) => i.status === "no-source").length;
  }
  expect(totals.sourced).toBe(sourced);
  expect(totals.sourced_zero).toBe(zeros);
  expect(totals.no_source).toBe(none);
});

/* ───────────────────────────────────────────── the headline absences hold ── */

test("the region hosts no frontier AI data centre, and that is a fetched zero", () => {
  const rows = readingsFor(corpus, "epoch_frontier_ai_datacenters", "es", nameOf);
  const t = tally(rows);
  expect(t.noSource).toBe(0);
  expect(t.nonZero).toBe(0);
  expect(t.zero).toBe(25);
  expect(rows.every((r) => r.ind.status === "sourced-zero" && r.ind.citation_id)).toBe(true);
});

test("no country hosts a named quantum computer, and every 0 is cited", () => {
  const rows = readingsFor(corpus, "wdquantum_named_quantum_computers", "es", nameOf);
  expect(tally(rows)).toEqual({ withValue: 25, nonZero: 0, zero: 25, noSource: 0 });
});

test("three countries run operable power reactors; the other 22 report zero", () => {
  const rows = readingsFor(corpus, "iaea_cnpp_operable_power_reactors", "es", nameOf);
  const t = tally(rows);
  expect(t.nonZero).toBe(3);
  expect(t.zero).toBe(22);
  expect(t.noSource).toBe(0);
  expect(rows.filter((r) => r.ind.value).map((r) => r.iso3).sort()).toEqual(["ARG", "BRA", "MEX"]);
});

test("absence findings lead with the total absences, and name the holders", () => {
  const found = absenceFindings(corpus, "es", nameOf);
  expect(found.length).toBeGreaterThan(3);
  // Most zeros first; a finding with no holders outranks one with holders.
  expect(found[0].zero).toBe(25);
  expect(found[0].holders).toHaveLength(0);
  for (let i = 1; i < found.length; i += 1) expect(found[i - 1].zero).toBeGreaterThanOrEqual(found[i].zero);

  const reactors = found.find((f) => f.id === "iaea_cnpp_operable_power_reactors");
  expect(reactors?.zero).toBe(22);
  expect(reactors?.holders.map((h) => h.iso3).sort()).toEqual(["ARG", "BRA", "MEX"]);
  // Every holder's figure is citable, so the card can link each one.
  expect(reactors?.holders.every((h) => h.ind.citation_id)).toBe(true);
});

test("an indicator only one country reports is not framed as a regional finding", () => {
  const found = absenceFindings(corpus, "es", nameOf);
  // GEM's nuclear-capacity-added column answers for 5 countries: real zeros,
  // but too thin a base to headline as "the region reports zero".
  expect(found.some((f) => f.id === "gem_nuclear_capacity_added_mw")).toBe(false);
});

/* ─────────────────────────────────────────────────────────── formatting ──── */

test("ES and EN figures reproduce the bake's own display strings", () => {
  let checked = 0;
  for (const file of corpus.values()) {
    for (const ind of file.indicators) {
      if (ind.value === null) continue;
      expect(frontierDisplay(ind, "es")).toBe(ind.value_display as string);
      expect(frontierDisplay(ind, "en")).toBe(ind.value_display_en as string);
      checked += 1;
    }
  }
  expect(checked).toBeGreaterThan(1000);
});

test("PT gets Portuguese units and Spanish-style grouping, not an ES fallback", () => {
  const bra = corpus.get("BRA") as FrontierCountryFile;
  const reactors = bra.indicators.find((i) => i.id === "iaea_cnpp_installed_nuclear_capacity_mwe");
  expect(frontierNumber(reactors!, "pt")).toBe("1.884");
  expect(frontierNumber(reactors!, "en")).toBe("1,884");
  const clinical = bra.indicators.find((i) => i.id === "ctgov_trials_started");
  expect(frontierUnit(clinical!, "pt")).toBe(clinical!.unit_pt as string);
  expect(frontierUnit(clinical!, "pt")).not.toBe(clinical!.unit_en);
});

test("an absent value formats to nothing at all, never to a zero", () => {
  const absent = [...corpus.values()]
    .flatMap((f) => f.indicators)
    .find((i) => i.status === "no-source");
  expect(frontierDisplay(absent!, "es")).toBe("");
  expect(frontierNumber(absent!, "pt")).toBe("");
});
