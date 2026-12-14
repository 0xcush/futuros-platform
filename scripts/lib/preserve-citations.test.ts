import { expect, test } from "bun:test";
import { GAP_PREFIX_RULES } from "../../src/lib/gap-sources";
import { shouldPreserveCitation } from "./preserve-citations";

test("legacy curated and first-wave prefixes stay preserved", () => {
  expect(shouldPreserveCitation("gov-per-salud-capture")).toBe(true);
  expect(shouldPreserveCitation("event-bra-protests-2024")).toBe(true);
  expect(shouldPreserveCitation("corr-mex-pemex-2023")).toBe(true);
  expect(shouldPreserveCitation("frontier-subsea-bra-2025")).toBe(true);
  expect(shouldPreserveCitation("who-uhc-index-bra-2023")).toBe(true);
  expect(shouldPreserveCitation("uis-xgdp-fsgov-chl-2022")).toBe(true);
  expect(shouldPreserveCitation("imf-weo-gdp-arg-2024")).toBe(true);
});

test("World Bank citations are NOT preserved (the refresher owns them)", () => {
  expect(shouldPreserveCitation("wb-sp-dyn-le00-in-per-2024")).toBe(false);
  expect(shouldPreserveCitation("wb-ny-gdp-pcap-arg-2023")).toBe(false);
});

test("every GAP_PREFIX_RULES prefix is preserved (the citation-drop bug)", () => {
  expect(GAP_PREFIX_RULES.length).toBeGreaterThan(10);
  for (const [pfx] of GAP_PREFIX_RULES) {
    expect(shouldPreserveCitation(`${pfx}bra-2024`)).toBe(true);
  }
});

test("empty / missing ids are not preserved", () => {
  expect(shouldPreserveCitation("")).toBe(false);
  expect(shouldPreserveCitation(undefined)).toBe(false);
  expect(shouldPreserveCitation(null)).toBe(false);
});
