import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import {
  GEM_ECONOMY_CODES,
  GEM_KEY_APS_PAGE,
  GEM_PICKS,
  GemShapeError,
  adapterGemKeyAps,
  assertGemKeyApsShape,
  gemCountryUrl,
  gemCsrfToken,
  gemExportBody,
  gemIndicatorsFromCsv,
  gemSeriesByCountry,
  gemValue,
} from "./gem-key-aps";
import { PREFIXES, SOURCES } from "./gem-key-aps.meta";

// Verbatim POST /data/key-aps/export response for the 19 mapped LAC economy
// codes x 15 indicators x 2001-2025, fetched 2026-09-30 (zero network here).
const CSV = readFileSync(join(import.meta.dir, "fixtures/gem-key-aps-latam-2026-09-30.csv"), "utf8");
const quiet = () => {};

const VALID_SLUGS = new Set([
  "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
  "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
  "cohesion-social-inclusion", "gobernanza-democratica",
]);

test("adapter + specs are well-formed", () => {
  expect(adapterGemKeyAps.name).toContain("GEM");
  const ids = new Set<string>();
  const prefixes = new Set<string>();
  for (const p of GEM_PICKS) {
    ids.add(p.spec.id);
    prefixes.add(p.spec.citation_prefix);
    expect(p.spec.source_key).toBe("GEMAPS");
    expect(p.spec.citation_prefix.startsWith("gemaps-")).toBe(true);
    for (const s of p.spec.pillars) expect(VALID_SLUGS.has(s), s).toBe(true);
    for (const f of [p.spec.source_name, p.spec.label_es, p.spec.label_en, p.spec.unit]) {
      expect(f).not.toContain("—");
    }
  }
  expect(ids.size).toBe(GEM_PICKS.length);
  expect(prefixes.size).toBe(GEM_PICKS.length);
});

test("GEMAPS meta is complete and never collides with Global Energy Monitor (gem-)", () => {
  const meta = SOURCES.GEMAPS;
  expect(meta.key).toBe("GEMAPS");
  expect(meta.license).toBe("cite-only");
  expect(meta.url_root).toBe(GEM_KEY_APS_PAGE);
  for (const m of [meta.methodology, meta.methodology_en ?? "", meta.methodology_pt ?? ""]) {
    expect(m.length).toBeGreaterThan(80);
    expect(m).not.toContain("—");
  }
  for (const p of GEM_PICKS) {
    const cid = `${p.spec.citation_prefix}-bra-2025`;
    expect(PREFIXES.some(([pre, key]) => cid.startsWith(pre) && key === "GEMAPS"), cid).toBe(true);
    // The built-in `gem-` rule (Global Energy Monitor) must not match our ids.
    expect(cid.startsWith("gem-")).toBe(false);
  }
  for (const [pre] of PREFIXES) expect(pre).toBe(pre.toLowerCase());
});

test("per-country URL is a deep link, never url_root", () => {
  const root = SOURCES.GEMAPS.url_root;
  for (const iso of ISO3_COUNTRIES) {
    const u = gemCountryUrl(iso);
    expect(u).not.toBe(root);
    expect(u).not.toBe(`${root}/`);
  }
  expect(gemCountryUrl("BRA")).toBe("https://www.gemconsortium.org/economy-profiles/brazil-2");
  expect(gemCountryUrl("VEN")).toBe("https://www.gemconsortium.org/economy-profiles/venezuela");
  expect(gemCountryUrl("DOM")).toBe("https://www.gemconsortium.org/data/key-aps?economy=809");
});

test("fixture passes the shape guard and matches published values", () => {
  const rows = assertGemKeyApsShape(CSV);
  expect(rows.length).toBe(222);
  const tea = gemSeriesByCountry(rows, "Total early-stage Entrepreneurial Activity (TEA)");
  const at = (iso: string, y: number) => tea.get(iso)?.find((p) => p.year === y)?.value;
  // Values quoted in the GEM_ACCESS mirror record (fetched 2026-09-30).
  expect(at("BRA", 2023)).toBe(18.6);
  expect(at("CHL", 2023)).toBe(31.1);
  expect(at("VEN", 2023)).toBe(22.7);
  expect(at("BRA", 2022)).toBe(20);
  expect(at("BRA", 2025)).toBe(19.4);
  // Venezuela merges code 582 (2003-2011) with code 58 (2022+).
  const ven = tea.get("VEN")!.map((p) => p.year);
  expect(ven).toContain(2003);
  expect(ven).toContain(2025);
  // Countries not in GEM never appear.
  for (const iso of ["CUB", "GUY", "HND", "HTI", "NIC", "PRY"]) expect(tea.has(iso)).toBe(false);
});

test("series are ascending, finite and never imputed", () => {
  const rows = assertGemKeyApsShape(CSV);
  for (const p of GEM_PICKS) {
    for (const [, s] of gemSeriesByCountry(rows, p.column)) {
      for (let i = 1; i < s.length; i++) expect(s[i].year).toBeGreaterThan(s[i - 1].year);
      for (const pt of s) expect(Number.isFinite(pt.value)).toBe(true);
    }
  }
  expect(gemValue("")).toBeNull();
  expect(gemValue(" - ")).toBeNull();
  expect(gemValue("18.60")).toBe(18.6);
});

test("freshness floor drops stale countries; coverage floor keeps >= 8", () => {
  const out = gemIndicatorsFromCsv(CSV, { minLatestYear: 2024, log: quiet });
  expect(out.length).toBe(GEM_PICKS.length);
  for (const d of out) {
    expect(d.byCountry.size).toBeGreaterThanOrEqual(8);
    for (const [iso, s] of d.byCountry) {
      expect(s[s.length - 1].year, `${d.spec.id} ${iso}`).toBeGreaterThanOrEqual(2024);
      expect(s.length).toBeGreaterThanOrEqual(2);
    }
    // Last surveyed 2023 or earlier: must not ship.
    for (const iso of ["COL", "PAN", "URY", "DOM", "BOL", "JAM", "TTO", "SUR", "BLZ"]) {
      expect(d.byCountry.has(iso), `${d.spec.id} ${iso}`).toBe(false);
    }
    expect(d.spec.source_url("MEX")).toContain("mexico-2");
  }
  const tea = out.find((d) => d.spec.id === "gem_aps_tea_rate")!;
  expect([...tea.byCountry.keys()].sort()).toEqual(
    ["ARG", "BRA", "CHL", "CRI", "ECU", "GTM", "MEX", "PER", "SLV", "VEN"],
  );
  // A floor above available coverage skips every indicator rather than shipping thin data.
  expect(gemIndicatorsFromCsv(CSV, { minLatestYear: 2024, floor: 11, log: quiet })).toEqual([]);
});

test("parser guard fails loudly on shape drift", () => {
  expect(() => assertGemKeyApsShape("<!DOCTYPE html><html>419</html>")).toThrow(GemShapeError);
  expect(() => assertGemKeyApsShape("country,year,TEA\nBrazil,2025,19.4\n")).toThrow(/code,economy,year/);
  const renamedCol = CSV.replace("Total early-stage Entrepreneurial Activity (TEA)", "TEA rate");
  expect(() => assertGemKeyApsShape(renamedCol)).toThrow(/missing indicator column/);
  const remapped = CSV.replace("55,Brazil,2025", "55,Portugal,2025");
  expect(() => assertGemKeyApsShape(remapped)).toThrow(/expected "Brazil"/);
});

test("request helpers build the measured form contract", () => {
  const html = '<form id="form-key"><input name="_token" type="hidden" value="abc123"></form>';
  expect(gemCsrfToken(html)).toBe("abc123");
  expect(() => gemCsrfToken("<form></form>")).toThrow(GemShapeError);
  const body = gemExportBody("tok", 2024, 2025);
  expect(body.get("_token")).toBe("tok");
  expect(body.getAll("year[]")).toEqual(["2024", "2025"]);
  expect(body.getAll("indicator[]").length).toBe(GEM_PICKS.length);
  const codes = Object.values(GEM_ECONOMY_CODES).flat().map(String);
  expect(body.getAll("economy[]")).toEqual(codes);
});
