// The dead-link gate: the retired-url registry and the data it guards.
// Run with `bun test scripts/lib/dead-links.test.ts`.
//
// Offline by design — the network probe lives behind
// `bun run scripts/check-source-links.ts --live`, never in `bun test`, which
// gates `prebuild` and therefore every scheduled data refresh (AGENTS.md §4).

import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEAD_URL_PATTERNS, findDeadUrls } from "./dead-links";
import { liveWbIndicatorCode, WGI_ARCHIVED_CODES } from "../../src/lib/source-registry";

const ROOT = join(import.meta.dir, "..", "..");

// ---------------------------------------------------------------------------
// The retired-shape registry
// ---------------------------------------------------------------------------

test("every archived WGI code is caught by the gate, in both url forms", () => {
  for (const code of WGI_ARCHIVED_CODES) {
    // Per-country deep-link (citations.json, parameter-cache, shards).
    expect(findDeadUrls(`https://data.worldbank.org/indicator/${code}?locations=BR`)).toHaveLength(1);
    // Bare indicator url (refresh-meta source_url) — just as dead.
    expect(findDeadUrls(`https://data.worldbank.org/indicator/${code}`)).toHaveLength(1);
  }
});

test("the live GOV_WGI_ replacement is not flagged", () => {
  for (const code of WGI_ARCHIVED_CODES) {
    expect(findDeadUrls(`https://data.worldbank.org/indicator/GOV_WGI_${code}?locations=BR`)).toEqual([]);
  }
});

test("unrelated World Bank indicators are not flagged", () => {
  for (const code of ["SI.POV.GINI", "NY.GDP.PCAP.CD", "SP.DYN.LE00.IN", "VC.IHR.PSRC.P5"]) {
    expect(findDeadUrls(`https://data.worldbank.org/indicator/${code}?locations=AR`)).toEqual([]);
  }
});

test("repeated calls on the same input are stable", () => {
  // DEAD_URL_PATTERNS holds SHARED global regexes. String.match() ignores
  // lastIndex, so reuse is safe today — this pins that invariant so a refactor
  // to .exec()/.test() (which does carry lastIndex) fails here instead of
  // silently skipping every second file the build gate scans.
  const url = "https://data.worldbank.org/indicator/CC.EST?locations=BR";
  for (let i = 0; i < 3; i++) expect(findDeadUrls(url)).toHaveLength(1);
});

test("a longer code that merely starts with an archived stem is not flagged", () => {
  // Guards the alternation's trailing boundary: CC.EST must not match CC.ESTIMA.
  expect(findDeadUrls("https://data.worldbank.org/indicator/CC.ESTIMA?locations=BR")).toEqual([]);
  expect(findDeadUrls("https://data.worldbank.org/indicator/VA.EST2?locations=BR")).toEqual([]);
  expect(findDeadUrls("https://data.worldbank.org/indicator/RL.EST.ZS?locations=BR")).toEqual([]);
  // …while the real archived codes still are, in every terminator they appear with.
  expect(findDeadUrls("https://data.worldbank.org/indicator/CC.EST?locations=BR")).toHaveLength(1);
  expect(findDeadUrls("https://data.worldbank.org/indicator/CC.EST")).toHaveLength(1);
  expect(findDeadUrls('"https://data.worldbank.org/indicator/CC.EST"')).toHaveLength(1);
});

test("every pattern counts all occurrences in one blob", () => {
  const blob = WGI_ARCHIVED_CODES.map((c) => `https://data.worldbank.org/indicator/${c}?locations=BR`).join(" ");
  const [hit] = findDeadUrls(blob);
  expect(hit.matches).toHaveLength(WGI_ARCHIVED_CODES.length);
});

test("each registered pattern documents why it is dead and how to fix it", () => {
  expect(DEAD_URL_PATTERNS.length).toBeGreaterThan(0);
  for (const p of DEAD_URL_PATTERNS) {
    expect(p.id).toMatch(/^[a-z0-9-]+$/);
    expect(p.pattern.flags).toContain("g");
    expect(p.why.length).toBeGreaterThan(20);
    expect(p.fix.length).toBeGreaterThan(20);
  }
});

// ---------------------------------------------------------------------------
// The url builder — citation ids keep the legacy stem, urls do not
// ---------------------------------------------------------------------------

test("liveWbIndicatorCode remaps the archived WGI codes and nothing else", () => {
  expect(liveWbIndicatorCode("CC.EST")).toBe("GOV_WGI_CC.EST");
  expect(liveWbIndicatorCode("VA.EST")).toBe("GOV_WGI_VA.EST");
  expect(liveWbIndicatorCode("SI.POV.GINI")).toBe("SI.POV.GINI");
  // Idempotent: remapping an already-live code must not double-prefix.
  expect(liveWbIndicatorCode("GOV_WGI_CC.EST")).toBe("GOV_WGI_CC.EST");
});

// ---------------------------------------------------------------------------
// The shipped data (the regression itself)
// ---------------------------------------------------------------------------

test("citations.json carries no archived WGI deep-link, and still cites the WGI", () => {
  const citations: Array<{ id: string; url?: string }> = JSON.parse(
    readFileSync(join(ROOT, "public", "data", "citations.json"), "utf8"),
  );
  const wgi = citations.filter((c) => /^wb-(cc|ge|pv|rl|rq|va)-est-/.test(c.id));
  // Guard the guard: if the WGI rows ever disappear this test must fail loudly
  // rather than pass vacuously.
  expect(wgi.length).toBeGreaterThan(200);
  for (const c of wgi) {
    expect(c.url).toContain("data.worldbank.org/indicator/GOV_WGI_");
    expect(findDeadUrls(c.url ?? "")).toEqual([]);
  }
});
