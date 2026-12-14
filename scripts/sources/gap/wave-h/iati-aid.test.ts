import { expect, test } from "bun:test";
import { ISO3_COUNTRIES } from "../../lib";
import { SOURCES, PREFIXES } from "../../../../src/lib/gap-sources-h/iati-aid";
import {
  IATI_PICKS,
  MDB_REPORTERS,
  adapterIatiAid,
  dportalYearUrl,
  iatiCountryUrl,
  seriesFromYearTotals,
  totalsFromDportalRows,
} from "./iati-aid";
import fixture from "./fixtures/iati-aid-2025-D.json";

test("IATI adapter shape and indicator specs", () => {
  expect(adapterIatiAid.name).toBe("IATI aid disbursements (d-portal)");
  const ids = IATI_PICKS.map((p) => p.spec.id);
  expect(ids).toEqual([
    "iati_disbursements_usd",
    "iati_disbursements_excl_mdb_usd",
    "iati_commitments_usd",
  ]);
  const valid = new Set([
    "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
    "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
    "cohesion-social-inclusion", "gobernanza-democratica",
  ]);
  for (const p of IATI_PICKS) {
    expect(p.spec.good_direction).toBe("neutral");
    expect(p.spec.source_key).toBe("IATI");
    for (const s of p.spec.pillars) expect(valid.has(s), s).toBe(true);
    for (const s of [p.spec.label_es, p.spec.label_en, p.spec.source_name]) {
      expect(s.includes("—")).toBe(false);
    }
  }
});

test("IATI registry entry and every citation prefix resolves to IATI", () => {
  const meta = SOURCES.IATI;
  expect(meta).toBeDefined();
  expect(meta.url_root).toBe("https://d-portal.org/");
  expect(meta.methodology.length).toBeGreaterThan(80);
  expect(meta.methodology_en.length).toBeGreaterThan(80);
  expect(meta.methodology_pt.length).toBeGreaterThan(80);
  const rules = new Map(PREFIXES);
  for (const p of IATI_PICKS) {
    const prefix = `${p.spec.citation_prefix}-`;
    expect(rules.get(prefix), prefix).toBe("IATI");
    expect(prefix.startsWith("iati-aid-")).toBe(true);
  }
  // No prefix is a leading segment of another pick's id namespace.
  const pfx = IATI_PICKS.map((p) => `${p.spec.citation_prefix}-`);
  for (const a of pfx) for (const b of pfx) if (a !== b) expect(b.startsWith(a)).toBe(false);
});

test("per-country deep link is more specific than url_root for every geo", () => {
  for (const iso of ISO3_COUNTRIES) {
    const u = iatiCountryUrl(iso);
    expect(u).not.toBe(SOURCES.IATI.url_root);
    expect(u).not.toBe("https://d-portal.org");
    expect(u).toMatch(/^https:\/\/d-portal\.org\/ctrack\.html\?country=[A-Z]{2}#view=main$/);
  }
  expect(iatiCountryUrl("HND")).toBe("https://d-portal.org/ctrack.html?country=HN#view=main");
});

test("d-portal year URL encodes one full calendar year for all 25 geos", () => {
  const u = dportalYearUrl("D", 2025);
  expect(u).toContain("trans_code=D");
  expect(u).toContain("trans_day_gteq=2025-01-01");
  expect(u).toContain("trans_day_lt=2026-01-01");
  expect(u).toContain("groupby=country_code,reporting_ref");
  expect(u).toContain("sum_of_percent_of_trans_usd");
  const codes = new URL(u).searchParams.get("country_code")!.split("|");
  expect(codes.length).toBe(25);
  expect(dportalYearUrl("C", 2024)).toContain("trans_code=C");
});

test("recorded d-portal fixture sums to the live 2025 totals", () => {
  const rows = (fixture as { rows: unknown[] }).rows as Parameters<typeof totalsFromDportalRows>[0];
  const all = totalsFromDportalRows(rows);
  expect([...all.keys()].sort()).toEqual(["BLZ", "HND", "PAN"]);
  expect(all.get("HND")).toBe(625020752);
  expect(all.get("PAN")).toBe(9363574069);
  expect(all.get("BLZ")).toBe(78598358);

  const noMdb = totalsFromDportalRows(rows, MDB_REPORTERS);
  expect(noMdb.get("HND")).toBe(268225577);
  expect(noMdb.get("PAN")).toBe(1182942959); // IFC USD 7.0B removed
  expect(noMdb.get("BLZ")).toBe(43772726);
});

test("parser drops non-LAC codes, bad amounts, and non-positive totals (no imputation)", () => {
  const rows = [
    { country_code: "HN", reporting_ref: "US-GOV-1", sum_of_percent_of_trans_usd: 100 },
    { country_code: "HN", reporting_ref: "XM-DAC-903", sum_of_percent_of_trans_usd: 900 },
    { country_code: "US", reporting_ref: "X", sum_of_percent_of_trans_usd: 5000 },
    { country_code: "BO", reporting_ref: "X", sum_of_percent_of_trans_usd: null },
    { country_code: "CU", reporting_ref: "X", sum_of_percent_of_trans_usd: "40.4" },
    { country_code: "HT", reporting_ref: "X", sum_of_percent_of_trans_usd: -10 },
    { country_code: null, reporting_ref: "X", sum_of_percent_of_trans_usd: 7 },
  ];
  const all = totalsFromDportalRows(rows);
  expect([...all.keys()].sort()).toEqual(["CUB", "HND"]);
  expect(all.get("HND")).toBe(1000);
  expect(all.get("CUB")).toBe(40);
  expect(totalsFromDportalRows(rows, MDB_REPORTERS).get("HND")).toBe(100);
});

test("series fold keeps gaps as gaps and enforces minPoints", () => {
  const byYear = new Map<number, Map<string, number>>([
    [2023, new Map([["HND", 10], ["PAN", 5]])],
    [2025, new Map([["HND", 30]])],
    [2024, new Map([["HND", 20]])],
  ]);
  const s2 = seriesFromYearTotals(byYear, 2);
  expect([...s2.keys()]).toEqual(["HND"]);
  expect(s2.get("HND")!.map((p) => p.year)).toEqual([2023, 2024, 2025]);
  const s1 = seriesFromYearTotals(byYear, 1);
  expect(s1.get("PAN")).toEqual([{ year: 2023, value: 5 }]);
});
