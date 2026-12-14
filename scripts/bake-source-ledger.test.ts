// The freshness ledger's cadence used to be observed-only: the median spacing
// of the annual-grain series we hold. For monthly publishers (IBGE's IPCA,
// DANE's IPC, BCB's SGS) that read as "expect new data yearly", so
// next_refresh_due sat a year out for sources that publish every month. These
// tests pin the stated-cadence contract — the seven calendar-audited sources,
// their basis value, and the prebuild ordering that lets the stated rows reach
// /api/v1/freshness.json. Run with `bun test`.

import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const src = readFileSync(join(ROOT, "scripts", "bake-source-ledger.ts"), "utf8");

test("stated cadence covers the seven calendar-audited sources", () => {
  // Audited against each institution's official release calendar 2026-09-01.
  // Monthly = the fastest regularly-published family we actually pull;
  // BANXICO/ECLAC stay annual because we only hold their annual-close series.
  const expected: Record<string, number> = {
    IBGE: 1, INEGI: 1, DANE: 1, INDEC: 1, BCB: 1, BANXICO: 12, ECLAC: 12,
  };
  for (const [key, months] of Object.entries(expected)) {
    // Each entry must carry its own official calendar link — the one it was
    // audited against — not merely coexist with a URL elsewhere in the file.
    const m = src.match(
      new RegExp(`${key}:\\s*\\{\\s*months:\\s*(\\d+),\\s*calendar_url:\\s*"https:\\/\\/[^"]+"`),
    );
    expect(m, `STATED_CADENCE entry for ${key} with months + calendar_url`).not.toBeNull();
    expect(Number(m![1])).toBe(months);
  }
  // Exactly seven: an eighth stated source must arrive with its own audit and update this pin.
  expect((src.match(/calendar_url: "https:\/\//g) ?? []).length).toBe(Object.keys(expected).length);
});

test("stated basis is a first-class cadence_basis value", () => {
  expect(src).toContain(`"stated" | "observed" | "unavailable"`);
  // The observed spacing must survive next to the stated override — the row
  // says both what the publisher promises and what our series show.
  expect(src).toContain("cadence_observed_months");
});

test("prebuild bakes the source ledger before the API copy that publishes it", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const prebuild: string = pkg.scripts["prebuild:full"] ?? pkg.scripts.prebuild;
  expect(prebuild).toContain("scripts/bake-source-ledger.ts");
  // bake-api.ts copies refresh-meta.json to /api/v1/freshness.json verbatim, so
  // the ledger bake must run first or the published ledger lags one deploy.
  expect(prebuild.indexOf("scripts/bake-source-ledger.ts")).toBeLessThan(prebuild.indexOf("scripts/bake-api.ts"));
});

test("the /confianza ledger caption does not claim every cadence is corpus-derived", () => {
  // The caption used to read "Ledger derived from the corpus, covering {count}
  // series", which reads as "every cadence was measured from our own data". It
  // is not: the seven sources pinned above take their cadence from the
  // publisher's official calendar instead. The copy must name both bases, or it
  // overclaims the ledger's provenance in the one surface built to disclose it.
  for (const locale of ["es", "en", "pt"]) {
    const dict = JSON.parse(
      readFileSync(join(ROOT, "src", "i18n", locale, "routes-confianza.json"), "utf8"),
    );
    const caption: string = dict["routes-confianza.ledgerBaked"];
    expect(caption, `${locale} ledgerBaked`).toBeString();
    // The live series count stays interpolated; no count may be hard-coded into
    // the sentence, since both totals drift with every bake.
    expect(caption).toContain("{count}");
    expect(caption).toMatch(/observ|espaç/i); // observed spacing
    expect(caption).toMatch(/calendar|calendár/i); // official release calendar
  }
});
