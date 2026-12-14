import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import {
  ITU_V3_CODES, ITU_V3_KEY, ITU_V3_LANDING, PREFIXES, SOURCES, ituRecordUrl, ituV3UrlForId,
} from "./itu-datahub-v3.meta";
import {
  adapterItuDatahubV3, buildItuV3Indicators, freshOnly, ITU_V3_FETCH_CODES, ITU_V3_SPECS,
  parseItuRows, perHundred, POPULATION_CODE_ID, type ItuTable,
} from "./itu-datahub-v3";

// Verbatim rows from GET https://api.datahub.itu.int/v3/data/bycode/{28027,33436,11632,260}
// (fetched 2026-09-30), filtered to ARG BRA CHL COL CUB GTM HTI MEX PER URY + ZAF, years >= 2018.
const FIXTURE: Record<string, unknown[]> = JSON.parse(
  readFileSync(path.join(import.meta.dir, "fixtures/itu-datahub-v3-sample.json"), "utf8"),
);
const NOW = 2026;
const tables = () => {
  const m = new Map<number, ItuTable>();
  for (const code of ITU_V3_FETCH_CODES) m.set(code, parseItuRows(FIXTURE[String(code)], code));
  return m;
};

test("adapter is exported with a stable name", () => {
  expect(adapterItuDatahubV3.name).toBe("ITU DataHub v3 (mobile ownership, IMT spectrum, mobile broadband)");
  expect(typeof adapterItuDatahubV3.run).toBe("function");
});

test("ITU_DH_V3 registry entry is complete and every citation prefix is registered", () => {
  const m = SOURCES[ITU_V3_KEY];
  expect(m).toBeDefined();
  expect(m.url_root).toBe(ITU_V3_LANDING);
  for (const s of [m.methodology, m.methodology_en!, m.methodology_pt!]) expect(s.length).toBeGreaterThan(80);
  expect(m.license).toBe("non-commercial");
  const pfx = new Set(PREFIXES.map(([p]) => p));
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe(ITU_V3_KEY);
  }
  for (const spec of Object.values(ITU_V3_SPECS)) {
    expect(pfx.has(`${spec.citation_prefix}-`)).toBe(true);
    expect(spec.source_key).toBe(ITU_V3_KEY);
    // must not be a leading segment of wave-D ITU_DH ids or legacy itu-* ids
    for (const other of ["itud-cov3g-bra-2024", "itu-ff24-rural-urban", "itu-gci-bra"]) {
      expect(other.startsWith(spec.citation_prefix)).toBe(false);
    }
    for (const s of spec.pillars) {
      expect([
        "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
        "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
        "cohesion-social-inclusion", "gobernanza-democratica",
      ]).toContain(s);
    }
  }
});

test("no em-dash in user-facing strings", () => {
  const m = SOURCES[ITU_V3_KEY];
  for (const s of [m.full, m.methodology, m.methodology_en!, m.methodology_pt!, m.cadence]) {
    expect(s.includes("—")).toBe(false);
  }
  for (const spec of Object.values(ITU_V3_SPECS)) {
    for (const s of [spec.label_es, spec.label_en, spec.unit, spec.source_name]) expect(s.includes("—")).toBe(false);
  }
});

test("source_url and url_template deep-link the per-country ITU record", () => {
  for (const spec of Object.values(ITU_V3_SPECS)) {
    for (const iso of ISO3_COUNTRIES) {
      const u = spec.source_url(iso);
      expect(u).not.toBe(ITU_V3_LANDING);
      expect(u.endsWith(`/byiso/${iso}`)).toBe(true);
    }
  }
  expect(ituV3UrlForId("itu3-mobown-bra-2025")).toBe(ituRecordUrl(28027, "BRA"));
  expect(ituV3UrlForId("itu3-imtspec-col-2025")).toBe("https://api.datahub.itu.int/v3/data/bycode/33436/byiso/COL");
  expect(ituV3UrlForId("itu3-mbb100-latam-2025")).toBe("https://api.datahub.itu.int/v3/data/bycode/11632");
  expect(ituV3UrlForId("other-x")).toBe(ITU_V3_LANDING);
  expect(Object.keys(ITU_V3_CODES).length).toBe(PREFIXES.length);
});

test("parser keeps LAC rows only, drops empty values, keeps real figures", () => {
  const own = parseItuRows(FIXTURE["28027"], 28027);
  expect(own.has("ZAF")).toBe(false);
  expect(own.get("HTI")?.get(2024)).toBeCloseTo(60.30590057, 6);
  expect(own.get("BRA")?.get(2025)).toBeCloseTo(88.93, 1);
  const spec = parseItuRows(FIXTURE["33436"], 33436);
  // GTM 2023-2025 are "" upstream: dropped, not imputed
  expect(spec.get("GTM")?.has(2023)).toBe(false);
  expect(spec.get("GTM")?.get(2022)).toBe(355);
  expect(spec.get("CUB")?.get(2025)).toBe(306);
});

test("parser guard fails loudly on a changed shape", () => {
  expect(() => parseItuRows({ message: "Missing Authentication Token" }, 28027)).toThrow(/not an array/);
  expect(() => parseItuRows([], 28027)).toThrow(/0 rows/);
  expect(() => parseItuRows([{ year: 2024, iso: "BRA", v: 1 }], 28027)).toThrow(/shape changed/);
  expect(() => parseItuRows(FIXTURE["33436"], 28027)).toThrow(/row code/);
});

test("vintage floor drops stale countries; no back-fill", () => {
  expect(freshOnly([{ year: 2018, value: 1 }, { year: 2019, value: 2 }], NOW)).toEqual([]);
  expect(freshOnly([{ year: 2023, value: 1 }, { year: 2024, value: 2 }], NOW).length).toBe(2);
  const out = buildItuV3Indicators(tables(), NOW, 1);
  const spec = out.find((d) => d.spec.id === "itu3_imt_spectrum_licensed")!;
  expect(spec.byCountry.has("HTI")).toBe(false); // latest 2019
  expect(spec.byCountry.has("GTM")).toBe(false); // latest 2022
  expect(spec.byCountry.get("BRA")!.at(-1)).toEqual({ year: 2025, value: 3650 });
});

test("mobile broadband per 100 = ITU subscriptions / ITU population, same year", () => {
  const t = tables();
  const m = perHundred(t.get(11632)!, t.get(POPULATION_CODE_ID)!, NOW);
  const bra = m.get("BRA")!;
  const last = bra.at(-1)!;
  expect(last.year).toBe(2025);
  expect(last.value).toBeCloseTo((210621198 / 212812405) * 100, 1);
  // a year missing in either series yields no point
  const subs: ItuTable = new Map([["ARG", new Map([[2023, 10], [2024, 20], [2025, 30]])]]);
  const pop: ItuTable = new Map([["ARG", new Map([[2024, 100], [2025, 0]])]]);
  expect(perHundred(subs, pop, NOW).size).toBe(0); // only one valid point (2024) < 2
});

test("8-country floor enforced, full fixture passes it", () => {
  const out = buildItuV3Indicators(tables(), NOW);
  const ids = out.map((d) => d.spec.id).sort();
  expect(ids).toEqual(["itu3_imt_spectrum_licensed", "itu3_mobile_broadband_per100", "itu3_mobile_phone_ownership"]);
  for (const d of out) {
    expect(d.byCountry.size).toBeGreaterThanOrEqual(8);
    for (const [iso, s] of d.byCountry) {
      expect(ISO3_COUNTRIES as readonly string[]).toContain(iso);
      for (let i = 1; i < s.length; i++) expect(s[i].year).toBeGreaterThan(s[i - 1].year);
      expect(s.every((p) => Number.isFinite(p.value))).toBe(true);
    }
  }
  expect(buildItuV3Indicators(tables(), NOW, 99)).toEqual([]);
});
