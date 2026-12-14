import { expect, test } from "bun:test";
import { WAVE_G_ADAPTERS } from "./index";
import { GAP_G_SOURCE_REGISTRY, GAP_G_PREFIX_RULES } from "../../../../src/lib/gap-sources-g";
import { GAP_SOURCE_REGISTRY, GAP_PREFIX_RULES } from "../../../../src/lib/gap-sources";
import { ISO3_COUNTRIES } from "../../lib";
import {
  GDB_ISO3_TO_EN,
  gdbCountrySurveyFile,
  gdbCountryUrl,
  scoresFromGdbRows,
} from "./global-data-barometer";
import { seriesFromWbRows, wdiIndicatorUrl } from "./wdi-se4all-refresh";

const PRODUCING = new Set([
  "Global Data Barometer 2024",
  "OGDILAC indices (DGI, GCI, NRI, enablers, sub-scores)",
  "WDI SE4ALL refresh (Tracking SDG7)",
  "CEPALSTAT time use and unpaid care (OIG)",
  "UN Comtrade HS export composition (keyless preview)",
  "Digital Policy Alert events (keyless)",
  "GEM Adult Population Survey key indicators",
  "HRMI Rights Tracker ESR (keyless GitHub mirror)",
  "IUCN Red List Index (UN SDG 15.5.1)",
  "LAPOP AmericasBarometer (HF playground mirror)",
  "Latinobarometro democracy opinion (open bulk microdata)",
  "Media Cloud Wayback AI news attention",
  "Overture Maps Places (country counts)",
  "UCDP GED by violence type",
  "WDPA protected areas (UNEP-WCMC via WDI)",
  "FRED mirror (IMF IFS via DBnomics)",
]);

test("wave G registers producing adapters", () => {
  const names = WAVE_G_ADAPTERS.map((a) => a.name);
  expect(names.length).toBe(16);
  for (const n of PRODUCING) expect(names).toContain(n);
});

test("GDBAROMETER registry entry and prefixes land in the merged GAP table", () => {
  expect(GAP_G_SOURCE_REGISTRY.GDBAROMETER).toBeDefined();
  expect(GAP_SOURCE_REGISTRY.GDBAROMETER).toBeDefined();
  expect(GAP_G_SOURCE_REGISTRY.GDBAROMETER.url_root).toBe(
    "https://globaldatabarometer.org/open-data/",
  );
  expect(GAP_G_SOURCE_REGISTRY.GDBAROMETER.methodology.length).toBeGreaterThan(80);
  // Must NOT collide with Oxford Insights honest-gap key.
  expect(GAP_SOURCE_REGISTRY.GDBAROMETER.key).toBe("GDBAROMETER");
  expect(GAP_SOURCE_REGISTRY.GDB?.key).toBe("GDB");

  const requiredPrefixes = [
    "gdbarometer-overall-",
    "gdbarometer-gov-",
    "gdbarometer-cap-",
    "gdbarometer-avail-",
    "wdi-elecrur-",
    "wdi-cleancook-",
    "wdi-elecurb-",
    "ogdilac-dgi-",
    "ogdilac-gci-",
    "ogdilac-nri-",
    "ogdilac-hab-inst-",
    "ogdilac-hab-norma-",
    "ogdilac-hab-talento-",
    "ogdilac-hab-infra-",
    "ogdilac-hab-serv-",
    "ogdilac-evid-",
  ];
  const pfx = new Set(GAP_PREFIX_RULES.map(([p]) => p));
  for (const p of requiredPrefixes) {
    expect(pfx.has(p) || GAP_G_PREFIX_RULES.some(([q]) => q === p), p).toBe(true);
  }
});

test("GDB country URL is more specific than the open-data landing", () => {
  const root = "https://globaldatabarometer.org/open-data/";
  expect(gdbCountryUrl("ARG")).not.toBe(root);
  expect(gdbCountryUrl("ARG")).toContain("gdb-2024-Argentina-country-survey-data.csv");
  expect(gdbCountrySurveyFile("Bolivia (Plurinational State of)")).toBe(
    "gdb-2024-Bolivia_(Plurinational_State_of)-country-survey-data.csv",
  );
  expect(gdbCountryUrl("CRI")).toContain("Costa_Rica");
  expect(gdbCountryUrl("TTO")).toContain("Trinidad_and_Tobago");
  expect(gdbCountryUrl("SLV")).toContain("El_Salvador");
  // Every Futuros ISO3 has an English name mapping (missing geos simply have
  // no score row — the URL helper still resolves for citation plumbing).
  for (const iso of ISO3_COUNTRIES) {
    expect(GDB_ISO3_TO_EN[iso], iso).toBeDefined();
    expect(gdbCountryUrl(iso).startsWith("https://storage.googleapis.com/")).toBe(true);
  }
});

test("GDB parser emits only hierarchy_level 0/1 scores present in rows (no imputation)", () => {
  const rows = [
    { iso3: "ARG", hierarchy_level: "0", pillar: "", score: "58.23" },
    { iso3: "ARG", hierarchy_level: "1", pillar: "Governance", score: "69.33" },
    { iso3: "ARG", hierarchy_level: "1", pillar: "Capability", score: "43.06" },
    { iso3: "ARG", hierarchy_level: "2", pillar: "Governance", score: "99" }, // ignored
    { iso3: "CUB", hierarchy_level: "0", pillar: "", score: "" }, // non-finite — omit
    { iso3: "USA", hierarchy_level: "0", pillar: "", score: "80" }, // out of LAC — omit
    { iso3: "BRA", hierarchy_level: "0", pillar: "", score: "55.1" },
  ];
  const overall = scoresFromGdbRows(rows, "0");
  expect([...overall.keys()].sort()).toEqual(["ARG", "BRA"]);
  expect(overall.get("ARG")).toBe(58.23);
  expect(overall.has("CUB")).toBe(false);

  const gov = scoresFromGdbRows(rows, "1", "Governance");
  expect([...gov.keys()]).toEqual(["ARG"]);
  expect(gov.get("ARG")).toBe(69.33);
});

test("GDB pillar score is the wib-weighted rollup, not the last row", () => {
  const rows = [
    { iso3: "CHL", hierarchy_level: "1", pillar: "Governance", score: "80", wib: "1" },
    { iso3: "CHL", hierarchy_level: "1", pillar: "Governance", score: "20", wib: "3" },
  ];
  const gov = scoresFromGdbRows(rows, "1", "Governance");
  expect(gov.get("CHL")).toBe(35);
});

test("WDI URL uses ISO2 locations and is more specific than WB url_root", () => {
  expect(wdiIndicatorUrl("EG.ELC.ACCS.RU.ZS", "BRA")).toBe(
    "https://data.worldbank.org/indicator/EG.ELC.ACCS.RU.ZS?locations=BR",
  );
  expect(wdiIndicatorUrl("EG.CFT.ACCS.ZS", "HTI")).toBe(
    "https://data.worldbank.org/indicator/EG.CFT.ACCS.ZS?locations=HT",
  );
  expect(wdiIndicatorUrl("EG.ELC.ACCS.UR.ZS", "MEX")).not.toBe(
    "https://data.worldbank.org/indicator",
  );
});

test("WDI seriesFromWbRows drops nulls, aggregates, and enforces minPoints", () => {
  const rows = [
    { countryiso3code: "BRA", date: "2023", value: 99.1 },
    { countryiso3code: "BRA", date: "2024", value: 99.5 },
    { countryiso3code: "HTI", date: "2024", value: 12.3 }, // single point
    { countryiso3code: "CUB", date: "2024", value: null },
    { countryiso3code: "XXX", date: "2024", value: 50 },
  ];
  const by2 = seriesFromWbRows(rows, 2);
  expect([...by2.keys()]).toEqual(["BRA"]);
  expect(by2.get("BRA")?.map((p) => p.year)).toEqual([2023, 2024]);

  const by1 = seriesFromWbRows(rows, 1);
  expect(by1.has("HTI")).toBe(true);
  expect(by1.has("CUB")).toBe(false);
});
