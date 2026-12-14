/**
 * denue-establishments.test.ts · zero-network tests for the INEGI DENUE module.
 *
 * Fixture: fixtures/denue-synthetic.zip, a hand-built zip with DENUE's real
 * layout (conjunto_de_datos/, metadatos/) and header, holding fictitious rows
 * that exercise quoting (embedded comma, doubled quote, embedded newline),
 * latin1 "más", an unpadded cve_ent, a 5-digit SCIAN code, an out-of-range
 * entidad and a row from another state.
 */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CVE_ENTS,
  CVE_ENT_TO_ISO,
  DENUE_BAKED_INDICATOR,
  DENUE_CURRENT,
  DENUE_EDITIONS,
  DENUE_INDICATORS,
  DENUE_LANDING,
  aggregateDenueCsv,
  assertCurrentEdition,
  denueZipUrl,
  editionFromMetadata,
  emptyAgg,
  isDenueDataCsv,
  isDenueMetadata,
  isCompleteZip,
  isZip,
  nationalAgg,
  normalizePerOcu,
  unzipMembers,
  type DenueStateAgg,
} from "./denue-establishments";
import { SOURCES, PREFIXES } from "./denue-establishments.meta";
import { mexUnitFor, slugifyState } from "../../adm1/bake-denue";
import { slugifyState as uiSlugify } from "../../../../src/lib/state-adm1";
import { ADM1_BY_ISO3 } from "../../../../src/data/adm1-units";

const FIXTURE = readFileSync(resolve(import.meta.dir, "fixtures/denue-synthetic.zip"));

test("fixture unzips: data CSV + metadata edition label", () => {
  expect(isZip(FIXTURE)).toBe(true);
  expect(isZip(Buffer.from("<html>stub</html>"))).toBe(false);
  // A transfer INEGI cut mid-body keeps the magic but loses the central directory.
  expect(isCompleteZip(FIXTURE)).toBe(true);
  const truncated = FIXTURE.subarray(0, Math.floor(FIXTURE.length / 2));
  expect(isZip(truncated)).toBe(true);
  expect(isCompleteZip(truncated)).toBe(false);
  expect(unzipMembers(truncated, isDenueDataCsv)).toEqual([]);
  const csv = unzipMembers(FIXTURE, isDenueDataCsv);
  expect(csv.length).toBe(1);
  const meta = unzipMembers(FIXTURE, isDenueMetadata)[0]!;
  expect(editionFromMetadata(meta.data.toString("utf8"))).toBe("05_2026");
  expect(editionFromMetadata("Title: something else")).toBeNull();
});

test("aggregateDenueCsv counts by state x SCIAN-2 x size band, rejects bad rows", () => {
  const text = unzipMembers(FIXTURE, isDenueDataCsv)[0]!.data.toString("latin1");
  const { byEnt, rejected } = aggregateDenueCsv(text);
  // 5-digit SCIAN code and entidad 99 are rejected, never counted.
  expect(rejected).toBe(2);
  const col = byEnt.get("06")!;
  // Unpadded "6" is Colima; quoted comma / doubled quote / embedded newline rows all count once.
  expect(col.total).toBe(6);
  expect(col.by_scian2).toEqual({ "31": 1, "46": 1, "51": 1, "54": 1, "62": 1, "72": 1 });
  expect(col.by_per_ocu).toEqual({ "0-5": 3, "6-10": 1, "11-30": 1, "251+": 1 });
  // A row for Campeche in Colima's file is kept under 04 (the fetch step then rejects it).
  expect(byEnt.get("04")!.total).toBe(1);
  // Aggregates only: no row-level field (names, addresses) survives.
  expect(JSON.stringify([...byEnt.values()])).not.toContain("NEGOCIO");
});

test("aggregateDenueCsv throws on a CSV missing required columns", () => {
  expect(() => aggregateDenueCsv("id,nom_estab\n1,x\n")).toThrow(/missing required column/);
});

test("aggregateDenueCsv accepts uppercase headers and defaultEnt when cve_ent is absent", () => {
  const csv = "ID,CODIGO_ACT,PER_OCU\n1,511110,0 a 5 personas\n2,541110,6 a 10 personas\n";
  const { byEnt, rejected } = aggregateDenueCsv(csv, "09");
  expect(rejected).toBe(0);
  expect(byEnt.get("09")!.total).toBe(2);
  expect(byEnt.get("09")!.by_scian2["51"]).toBe(1);
  expect(byEnt.get("09")!.by_scian2["54"]).toBe(1);
});

test("normalizePerOcu maps DENUE labels in both encodings", () => {
  expect(normalizePerOcu("0 a 5 personas")).toBe("0-5");
  expect(normalizePerOcu("101 a 250 personas")).toBe("101-250");
  expect(normalizePerOcu("251 y más personas")).toBe("251+");
  expect(normalizePerOcu("251 y mÃ¡s personas")).toBe("251+");
  expect(normalizePerOcu("7 a 9 personas")).toBe("unknown");
  expect(normalizePerOcu("")).toBe("unknown");
});

test("indicators compute shares on counts, null instead of a fabricated zero-denominator", () => {
  const a: DenueStateAgg = {
    cve_ent: "06",
    total: 200,
    by_scian2: { "31": 10, "32": 5, "33": 5, "51": 4, "54": 6, "62": 8 },
    by_per_ocu: { "0-5": 150, "6-10": 50 },
  };
  const byId = Object.fromEntries(DENUE_INDICATORS.map((d) => [d.id, d.compute(a)]));
  expect(byId.denue_establishments_total).toBe(200);
  expect(byId.denue_micro_share).toBe(75);
  expect(byId.denue_manufacturing_share).toBe(10);
  expect(byId.denue_info_prof_services_share).toBe(5);
  expect(byId.denue_health_establishments).toBe(8);
  for (const d of DENUE_INDICATORS) expect(d.compute(emptyAgg("06"))).toBeNull();
  const slugs = ["trabajo-economia", "innovacion-soberania-tecnologica", "salud"];
  for (const d of DENUE_INDICATORS) {
    expect(slugs).toContain(d.parameter);
    expect(d.label_es + d.label_en).not.toContain("—");
  }
  expect(DENUE_BAKED_INDICATOR.parameter).toBe("innovacion-soberania-tecnologica");
});

test("nationalAgg = sum of all 32 states, null when any state is missing (no partial national)", () => {
  const states = CVE_ENTS.map((c) => ({
    cve_ent: c,
    total: 10,
    by_scian2: { "51": 1 },
    by_per_ocu: { "0-5": 10 },
  }));
  const nat = nationalAgg(states)!;
  expect(nat.total).toBe(320);
  expect(nat.by_scian2["51"]).toBe(32);
  expect(DENUE_BAKED_INDICATOR.compute(nat)).toBe(10);
  expect(nationalAgg(states.slice(1))).toBeNull();
});

test("zip URLs: current at the root, archived editions in dated folders, split parts", () => {
  expect(denueZipUrl(DENUE_CURRENT, "06")).toBe(
    "https://www.inegi.org.mx/contenidos/masiva/denue/denue_06_csv.zip",
  );
  expect(denueZipUrl(DENUE_CURRENT, "15", 2)).toBe(
    "https://www.inegi.org.mx/contenidos/masiva/denue/denue_15_2_csv.zip",
  );
  const e2024 = DENUE_EDITIONS.find((e) => e.label === "11_2024")!;
  expect(denueZipUrl(e2024, "15", 1)).toBe(
    "https://www.inegi.org.mx/contenidos/masiva/denue/2024_11/denue_15_1_1124_csv.zip",
  );
  // Every per-state URL is more specific than the source's url_root (check-source-links).
  for (const ed of DENUE_EDITIONS) for (const c of CVE_ENTS) {
    expect(denueZipUrl(ed, c)).not.toBe(SOURCES.DENUE!.url_root);
  }
  // One edition per year, ascending, current last.
  const years = DENUE_EDITIONS.map((e) => e.year);
  expect([...years].sort((x, y) => x - y)).toEqual(years);
  expect(new Set(years).size).toBe(years.length);
  expect(DENUE_CURRENT.folder).toBeNull();
});

test("assertCurrentEdition refuses a moved-on or unreadable current edition", () => {
  expect(() => assertCurrentEdition(DENUE_CURRENT.label)).not.toThrow();
  expect(() => assertCurrentEdition("11_2026")).toThrow(/pins/);
  expect(() => assertCurrentEdition(null)).toThrow(/unreadable/);
});

test("all 32 cve_ent resolve to distinct canonical MEX ADM1 slugs", () => {
  expect(CVE_ENTS.length).toBe(32);
  const slugs = new Set<string>();
  const mexUnits = (ADM1_BY_ISO3 as Record<string, Array<{ code: string; name: string }>>).MEX!;
  for (const c of CVE_ENTS) {
    const u = mexUnitFor(c);
    expect(u).not.toBeNull();
    expect(u!.slug).toBe(uiSlugify(u!.name));
    expect(mexUnits.some((m) => m.code === CVE_ENT_TO_ISO[c])).toBe(true);
    slugs.add(u!.slug);
  }
  expect(slugs.size).toBe(32);
  expect(slugifyState("Ciudad de México")).toBe(uiSlugify("Ciudad de México"));
});

test("DENUE registry module: open license, trilingual methodology, prefixes", () => {
  const m = SOURCES.DENUE!;
  expect(m.key).toBe("DENUE");
  expect(m.license).toBe("open");
  expect(m.url_root).toBe(DENUE_LANDING);
  for (const t of [m.methodology, m.methodology_en!, m.methodology_pt!]) {
    expect(t.length).toBeGreaterThan(80);
    expect(t).not.toContain("—");
  }
  const prefixes = PREFIXES.map(([p]) => p);
  for (const d of DENUE_INDICATORS) expect(prefixes).toContain(`denue-${d.stem}-`);
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("DENUE");
  }
});
