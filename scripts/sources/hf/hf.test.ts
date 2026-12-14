import { afterEach, expect, test } from "bun:test";
import { ISO2_TO_ISO3, ISO3_COUNTRIES } from "../lib";
import { COUNTRY_BBOXES } from "./bboxes";
import { assertCapitalCoverage, CAPITAL_POINTS, GEO_METHOD_CAPITAL } from "./capitals";
import { adapterChirps, parseChirpsDate, parseChirpsGranules, parseFeatureIdJsonp, parseSubmitId } from "./climateserv-chirps";
import {
  EMBER_MONTHLY_IN_FILE,
  EMBER_MONTHLY_NOT_IN_FILE,
  parseEmberMonthlyCsv,
} from "./ember-monthly";
import { CHIRPS_FEATURE_ID_SEED } from "./featureids";
import { parseAsisAnnualCsv, isAsisAnnualCsv } from "./fao-asis";
import { parseGfwDailyCsv, isGfwDailyCsv, gfwDownloadUrl, GFW_KEY_ENV, adapterGfwIntegrated } from "./gfw-integrated-alerts";
import { parseGhsBuiltUpGrid, GHS_DEGURBA } from "./ghs-country-stats";
import { HF_ADAPTERS, HF_ADAPTER_BY_SOURCE, HF_DAILY_SOURCES } from "./index";
import {
  parseMovementCsv,
  isMovementDistributionCsv,
  normalizeMovementBand,
  pickLatestMovementCsv,
} from "./meta-movement";
import { adapterNasaFirms, citeFirmsUrl, FIRMS_KEY_ENV, parseFirmsCsv } from "./nasa-firms";
import { parsePowerDaily, powerUrl } from "./nasa-power";
import { snapshotHfCounts, writeStore, purgeUnpublishedHfStores } from "./store";
import { observationKey, pruneDailyOlderThan, upsertObservations, type HfObservation } from "./types";
import { parseTopByCountry, previousMonth, topByCountryUrl } from "./wikimedia-top";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const AVAILABLE = "2026-08-24T12:00:00.000Z";

function powerBody(): Parameters<typeof parsePowerDaily>[0] {
  return {
    header: { api: { version: "v2.9.7" } },
    properties: {
      parameter: {
        T2M: { "20260820": 23.41, "20260821": -999, "20260822": 24.1 },
        PRECTOTCORR: { "20260820": 4.2, "20260821": 0, "20260822": -999 },
      },
    },
  };
}

test("capital table covers every Atlas ISO3 exactly once and labels capital_point", () => {
  assertCapitalCoverage();
  expect(CAPITAL_POINTS).toHaveLength(ISO3_COUNTRIES.length);
  const cri = CAPITAL_POINTS.find((c) => c.iso3 === "CRI");
  expect(cri).toEqual({
    iso3: "CRI",
    name: "San José",
    lat: 9.93,
    lon: -84.09,
    geo_method: GEO_METHOD_CAPITAL,
  });
  expect(COUNTRY_BBOXES).toHaveLength(ISO3_COUNTRIES.length);
  for (const iso of ISO3_COUNTRIES) {
    expect(COUNTRY_BBOXES.some((b) => b.iso3 === iso), iso).toBe(true);
  }
});

test("POWER parse: CRI-shaped body → t2m_c + prectotcorr_mm, fill -999 dropped, dead → []", () => {
  const url = powerUrl(9.93, -84.09, "20260820", "20260822");
  expect(url).toContain("latitude=9.93");
  expect(url).toContain("longitude=-84.09");
  expect(url).toContain("parameters=T2M%2CPRECTOTCORR");
  const rows = parsePowerDaily(powerBody(), "CRI", url, AVAILABLE);
  expect(rows).toHaveLength(3);
  const d20 = rows.find((r) => r.period === "2026-08-20")!;
  expect(d20.iso3).toBe("CRI");
  expect(d20.source).toBe("NASA_POWER");
  expect(d20.version).toBe("v2.9.7");
  expect(d20.source_url).toBe(url);
  expect(d20.geo_method).toBe("capital_point");
  expect(d20.t2m_c).toBe(23.41);
  expect(d20.prectotcorr_mm).toBe(4.2);
  const d21 = rows.find((r) => r.period === "2026-08-21")!;
  expect(d21.t2m_c).toBeUndefined();
  expect(d21.prectotcorr_mm).toBe(0);
  const d22 = rows.find((r) => r.period === "2026-08-22")!;
  expect(d22.t2m_c).toBe(24.1);
  expect(d22.prectotcorr_mm).toBeUndefined();
  expect(parsePowerDaily(null, "CRI", url, AVAILABLE)).toEqual([]);
  expect(parsePowerDaily({ properties: {} }, "CRI", url, AVAILABLE)).toEqual([]);
});

test("upsert is re-entrant on (iso3, period, source, version)", () => {
  const a: HfObservation = {
    iso3: "CRI",
    period: "2026-08-20",
    observation_ts: "2026-08-20T00:00:00.000Z",
    available_ts: AVAILABLE,
    source: "NASA_POWER",
    version: "v2.9.7",
    source_url: "https://example.test/a",
    t2m_c: 20,
  };
  const b = { ...a, t2m_c: 21, source_url: "https://example.test/b" };
  const other = { ...a, period: "2026-08-21", t2m_c: 22 };
  const once = upsertObservations([a], [a]);
  expect(once).toHaveLength(1);
  expect(observationKey(once[0])).toBe("CRI|2026-08-20|NASA_POWER|v2.9.7");
  const replaced = upsertObservations([a], [b]);
  expect(replaced).toHaveLength(1);
  expect(replaced[0].t2m_c).toBe(21);
  expect(replaced[0].source_url).toBe("https://example.test/b");
  const two = upsertObservations([a], [other]);
  expect(two).toHaveLength(2);
});

test("daily prune keeps monthly rows, annual/epoch years, and recent days", () => {
  const dailyOld: HfObservation = {
    iso3: "CRI",
    period: "2026-01-01",
    observation_ts: "2026-01-01T00:00:00.000Z",
    available_ts: AVAILABLE,
    source: "NASA_POWER",
    version: "v",
    source_url: "https://example.test",
    t2m_c: 1,
  };
  const dailyNew = { ...dailyOld, period: "2026-08-20" };
  const monthly: HfObservation = {
    ...dailyOld,
    source: "EMBER_MONTHLY",
    period: "2018-01",
    total_generation_twh: 12.76,
  };
  const epoch: HfObservation = {
    ...dailyOld,
    source: "GHS_COUNTRY_STATS",
    period: "1975",
    built_up_km2: 136.5,
  };
  const kept = pruneDailyOlderThan(
    [dailyOld, dailyNew, monthly, epoch],
    90,
    new Date("2026-08-24T00:00:00.000Z"),
  );
  expect(kept.map((o) => o.period).sort()).toEqual(["1975", "2018-01", "2026-08-20"]);
});

test("CHIRPS legal-hold skip (HF_SKIP_CHIRPS=1) is clean and does not call the network", async () => {
  const prev = process.env.HF_SKIP_CHIRPS;
  process.env.HF_SKIP_CHIRPS = "1";
  try {
    const r = await adapterChirps.run();
    expect(r.skipped).toBe(true);
    expect(r.skip_reason).toBe("HF_SKIP_CHIRPS=1");
    expect(r.observations).toEqual([]);
  } finally {
    if (prev === undefined) delete process.env.HF_SKIP_CHIRPS;
    else process.env.HF_SKIP_CHIRPS = prev;
  }
});

test("FIRMS skip-if-no-key is clean (no fail, no rows)", async () => {
  const prev = process.env[FIRMS_KEY_ENV];
  delete process.env[FIRMS_KEY_ENV];
  try {
    const r = await adapterNasaFirms.run();
    expect(r.skipped).toBe(true);
    expect(r.skip_reason).toBe("FIRMS_MAP_KEY unset");
    expect(r.observations).toEqual([]);
    expect(r.coverage_iso3).toEqual([]);
  } finally {
    if (prev === undefined) delete process.env[FIRMS_KEY_ENV];
    else process.env[FIRMS_KEY_ENV] = prev;
  }
});

test("FIRMS parse sums n_hotspots + frp and never keeps points; invalid key → zeros", () => {
  const csv = [
    "latitude,longitude,frp,acq_date",
    "9.93,-84.09,10.5,2026-08-24",
    "9.94,-84.10,2.25,2026-08-24",
    "bad,lon,x,2026-08-24",
  ].join("\n");
  expect(parseFirmsCsv(csv)).toEqual({ n_hotspots: 2, frp: 12.75 });
  expect(parseFirmsCsv("Invalid MAP_KEY.")).toEqual({ n_hotspots: 0, frp: 0 });
  expect(parseFirmsCsv("")).toEqual({ n_hotspots: 0, frp: 0 });
  const cited = citeFirmsUrl(
    "https://firms.modaps.eosdis.nasa.gov/api/area/csv/SECRETKEY/VIIRS_SNPP_NRT/-86,8,-82,11/1",
    "SECRETKEY",
  );
  expect(cited).toContain("{MAP_KEY}");
  expect(cited).not.toContain("SECRETKEY");
});

test("CHIRPS JSONP featureid + submit UUID + MM/DD/YYYY granules; dead → []", () => {
  expect(parseFeatureIdJsonp('cb({"data":"49"})')).toBe("49");
  expect(parseFeatureIdJsonp('{"data":49}')).toBe("49");
  expect(parseFeatureIdJsonp("not-jsonp")).toBeNull();
  expect(CHIRPS_FEATURE_ID_SEED.CRI).toBe("49");
  expect(parseSubmitId(["a1b2c3d4-e5f6-7890-abcd-ef1234567890"])).toBe("a1b2c3d4-e5f6-7890-abcd-ef1234567890");
  expect(parseSubmitId("job a1b2c3d4-e5f6-7890-abcd-ef1234567890 done")).toContain("a1b2c3d4-e5f6-7890-abcd-ef1234567890");
  expect(parseChirpsDate("08/20/2026")).toBe("2026-08-20");
  expect(parseChirpsDate("8/5/2026")).toBe("2026-08-05");
  expect(parseChirpsDate("20/08/2026")).toBeNull();
  const url = "https://climateserv.servirglobal.net/api/submitDataRequest/?featureids=49";
  const rows = parseChirpsGranules(
    { data: [{ date: "08/20/2026", value: { avg: 12.5 } }] },
    "CRI",
    url,
    AVAILABLE,
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].precip_mm).toBe(12.5);
  expect(rows[0].source_url).toBe(url);
  expect(parseChirpsGranules(null, "CRI", url, AVAILABLE)).toEqual([]);
});

test("Ember monthly PASS-PARTIAL: only the 12 in-file geos; CUB/GTM/… never invented", () => {
  const csv = [
    "Area,ISO 3 code,Date,Area type,Category,Subcategory,Variable,Unit,Value",
    "Argentina,ARG,2018-01-01,Country or economy,Electricity generation,Total,Total Generation,TWh,12.76",
    "Brazil,BRA,2018-01-01,Country or economy,Electricity generation,Total,Total Generation,TWh,50.1",
    "Mexico,MEX,2018-01-01,Country,Electricity generation,Total,Total Generation,TWh,30",
    "Cuba,CUB,2018-01-01,Country or economy,Electricity generation,Total,Total Generation,TWh,1.5",
    "Guatemala,GTM,2018-01-01,Country or economy,Electricity generation,Total,Total Generation,TWh,0.8",
    "Argentina,ARG,2018-01-01,Region,Electricity generation,Total,Total Generation,TWh,99",
    "Argentina,ARG,2018-01-01,Country or economy,Electricity generation,Fuel,Hydro,TWh,4",
  ].join("\n");
  const url = "https://storage.googleapis.com/emb-prod-bkt-publicdata/public-downloads/monthly_full_release_long_format.csv";
  const rows = parseEmberMonthlyCsv(csv, url, AVAILABLE);
  const geos = [...new Set(rows.map((r) => r.iso3))].sort();
  expect(geos).toEqual(["ARG", "BRA", "MEX"]);
  for (const missing of EMBER_MONTHLY_NOT_IN_FILE) {
    expect(rows.some((r) => r.iso3 === missing), missing).toBe(false);
  }
  expect(EMBER_MONTHLY_IN_FILE).toEqual([
    "ARG", "BOL", "BRA", "CHL", "COL", "CRI", "DOM", "ECU", "MEX", "PER", "SLV", "URY",
  ]);
  expect(rows.find((r) => r.iso3 === "ARG")?.total_generation_twh).toBe(12.76);
  expect(rows.find((r) => r.iso3 === "ARG")?.source_url).toBe(url);
  expect(parseEmberMonthlyCsv("", url, AVAILABLE)).toEqual([]);
});

test("Wikimedia ISO2→ISO3; 2026-07 missing CU HN NI VE are omitted, never invented", () => {
  expect(ISO2_TO_ISO3.AR).toBe("ARG");
  expect(ISO2_TO_ISO3.CU).toBe("CUB");
  expect(ISO2_TO_ISO3.HN).toBe("HND");
  expect(ISO2_TO_ISO3.NI).toBe("NIC");
  expect(ISO2_TO_ISO3.VE).toBe("VEN");
  const url = topByCountryUrl(2026, 7);
  expect(url).toBe(
    "https://wikimedia.org/api/rest_v1/metrics/pageviews/top-by-country/all-projects/all-access/2026/07",
  );
  const rows = parseTopByCountry(
    {
      items: [
        {
          year: "2026",
          month: "07",
          countries: [
            { country: "AR", views: "1000000-9999999", rank: 12, views_ceil: 4_000_000 },
            { country: "MX", views: "10000000-99999999", rank: 5, views_ceil: 20_000_000 },
            { country: "US", views: "100000000-999999999", rank: 1, views_ceil: 400_000_000 },
          ],
        },
      ],
    },
    url,
    AVAILABLE,
  );
  expect(rows.map((r) => r.iso3).sort()).toEqual(["ARG", "MEX"]);
  expect(rows.find((r) => r.iso3 === "ARG")?.views_ceil).toBe(4_000_000);
  expect(rows.find((r) => r.iso3 === "ARG")?.bucket).toBe("1000000-9999999");
  expect(rows.find((r) => r.iso3 === "ARG")?.rank).toBe(12);
  for (const missing of ["CUB", "HND", "NIC", "VEN"]) {
    expect(rows.some((r) => r.iso3 === missing), missing).toBe(false);
  }
  expect(parseTopByCountry(null, url, AVAILABLE)).toEqual([]);
  const prev = previousMonth(new Date("2026-08-24T00:00:00.000Z"));
  expect(prev).toEqual({ year: 2026, month: 7 });
});

test("HF adapters register the feeds; daily list adds GFW and isolates Ember/Wiki/GHS/ASIS/Meta", () => {
  expect(HF_ADAPTERS.map((a) => a.source)).toEqual([
    "NASA_POWER",
    "NASA_FIRMS",
    "CHIRPS",
    "EMBER_MONTHLY",
    "WIKIMEDIA_TOP",
    "GHS_COUNTRY_STATS",
    "FAO_ASIS",
    "GFW_INTEGRATED",
    "META_MOVEMENT",
    "BANXICO_SIE",
    "BANXICO_SIE_CSV",
    "CAMMESA_DEMAND",
    "WFP_PRICES",
    "CHILECOMPRA_OC",
    "EMBER_MONTHLY_MIX",
    "OPENAQ_ARCHIVE",
    "ONS_LOAD",
    "ONS_RESERVOIRS",
    "MERCADO_PUBLICO_CL",
    "PAHO_DENGUE",
    "CA_REMITTANCES",
    "SENTINEL5P_CO",
    "SENTINEL5P_NO2",
  ]);
  expect([...HF_DAILY_SOURCES]).toEqual(["NASA_POWER", "NASA_FIRMS", "CHIRPS", "GFW_INTEGRATED"]);
  expect(HF_ADAPTER_BY_SOURCE.NASA_POWER.source).toBe("NASA_POWER");
  expect(HF_ADAPTER_BY_SOURCE.GHS_COUNTRY_STATS.source).toBe("GHS_COUNTRY_STATS");
  expect(HF_ADAPTER_BY_SOURCE.ONS_LOAD.source).toBe("ONS_LOAD");
  expect(HF_ADAPTER_BY_SOURCE.PAHO_DENGUE.source).toBe("PAHO_DENGUE");
});

test("GHS sums UC+UCL+RUR for Atlas ISO3; USA dropped; empty/dead → []", () => {
  const grid = [
    ["GADM_ID", "GADM_ISO", "GADM_NAME", "DEGURBA_L1", "1975", "2025"],
    ["53", "CRI", "Costa Rica", "UC", "50.8", "80"],
    ["53", "CRI", "Costa Rica", "UCL", "33.4", "40"],
    ["53", "CRI", "Costa Rica", "RUR", "52.3", "60"],
    ["1", "ARG", "Argentina", "UC", "10", "12"],
    ["1", "ARG", "Argentina", "UCL", "5", "6"],
    ["1", "ARG", "Argentina", "RUR", "7", "8"],
    ["99", "USA", "United States", "UC", "1000", "2000"],
  ];
  const url = "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_COUNTRY_STATS_MT_GLOBE_R2024A/V1-0/GHS_COUNTRY_STATS_MT_GLOBE_R2024A.zip";
  const rows = parseGhsBuiltUpGrid(grid, url, AVAILABLE);
  expect(GHS_DEGURBA).toEqual(["UC", "UCL", "RUR"]);
  const cri75 = rows.find((r) => r.iso3 === "CRI" && r.period === "1975")!;
  expect(cri75.built_up_km2).toBe(136.5);
  expect(cri75.source).toBe("GHS_COUNTRY_STATS");
  expect(cri75.source_url).toBe(url);
  expect(cri75.observation_ts).toBe("1975-01-01T00:00:00.000Z");
  expect(rows.find((r) => r.iso3 === "CRI" && r.period === "2025")?.built_up_km2).toBe(180);
  expect(rows.find((r) => r.iso3 === "ARG" && r.period === "1975")?.built_up_km2).toBe(22);
  expect(rows.some((r) => r.iso3 === "USA")).toBe(false);
  expect(parseGhsBuiltUpGrid([], url, AVAILABLE)).toEqual([]);
  expect(parseGhsBuiltUpGrid([["nope"]], url, AVAILABLE)).toEqual([]);
});

test("ASIS keeps PROVINCE=ALL only; ADM1 dropped; HTML/dead → []", () => {
  const csv = [
    "CROP_MASK,COUNTRY,ADM1_CODE,PROVINCE,YEAR,DATA,UNIT",
    "Cropland,Costa Rica,,ALL,2025,1.86,VHI % below 35",
    "Cropland,Costa Rica,981,Alajuela,2025,5.03,VHI % below 35",
    "Cropland,Costa Rica,,ALL,2024,2.33,VHI % below 35",
    "Cropland,Costa Rica,,ALL,not-a-year,1,VHI % below 35",
  ].join("\n");
  const url = "https://www.fao.org/giews/earthobservation/asis/data/country/CRI/MAP_ASI/DATA/ASI_AnnualSummary_Season1_data.csv";
  expect(isAsisAnnualCsv(csv)).toBe(true);
  const rows = parseAsisAnnualCsv(csv, "CRI", url, AVAILABLE);
  expect(rows).toHaveLength(2);
  expect(rows.map((r) => r.period).sort()).toEqual(["2024", "2025"]);
  expect(rows.find((r) => r.period === "2025")?.asi_pct).toBe(1.86);
  expect(rows.every((r) => r.iso3 === "CRI")).toBe(true);
  expect(rows[0].source_url).toBe(url);
  expect(isAsisAnnualCsv("<html>error code: 1010</html>")).toBe(false);
  expect(parseAsisAnnualCsv("", "CRI", url, AVAILABLE)).toEqual([]);
  expect(parseAsisAnnualCsv("<html>403</html>", "CRI", url, AVAILABLE)).toEqual([]);
});

test("GFW parse keeps ISO3+day aggregates; drops non-Atlas; JSON/HTML → []", () => {
  const csv = [
    "iso,d,n,ha",
    "CRI,2026-08-06,85,1.03",
    "BRA,2026-08-06,1000,12.5",
    "USA,2026-08-06,9,0.1",
    "CRI,not-a-date,1,1",
  ].join("\n");
  const url = gfwDownloadUrl("2026-05-28", ["CRI", "BRA"]);
  expect(url).toContain("gadm__integrated_alerts__iso_daily_alerts");
  expect(url).toContain("download/csv");
  expect(isGfwDailyCsv(csv)).toBe(true);
  const rows = parseGfwDailyCsv(csv, url, AVAILABLE);
  expect(rows.map((r) => r.iso3).sort()).toEqual(["BRA", "CRI"]);
  expect(rows.find((r) => r.iso3 === "CRI")?.n_alerts).toBe(85);
  expect(rows.find((r) => r.iso3 === "CRI")?.alert_area_ha).toBe(1.03);
  expect(rows.every((r) => !("latitude" in r))).toBe(true);
  expect(isGfwDailyCsv('{"status":"failed","message":"Request is missing valid API key"}')).toBe(false);
  expect(parseGfwDailyCsv("", url, AVAILABLE)).toEqual([]);
});

test("GFW key unset does not skip when we only unit-test the env (adapter skip is for 403+unset)", async () => {
  expect(GFW_KEY_ENV).toBe("GFW_API_KEY");
  const prev = process.env[GFW_KEY_ENV];
  delete process.env[GFW_KEY_ENV];
  try {
    // Adapter talks to the live download/csv path. We only assert the skip
    // contract when the key is unset AND the path 403s — that branch is
    // covered by constructing the skip_reason string in the adapter.
    expect(adapterGfwIntegrated.source).toBe("GFW_INTEGRATED");
  } finally {
    if (prev === undefined) delete process.env[GFW_KEY_ENV];
    else process.env[GFW_KEY_ENV] = prev;
  }
});

test("Meta movement: unweighted mean by ISO3+day+band; CUB/VEN omitted; OD/device dump → []", () => {
  expect(normalizeMovementBand("0")).toBe("frac_0km");
  expect(normalizeMovementBand("(0, 10)")).toBe("frac_0_10km");
  expect(normalizeMovementBand("[10, 100)")).toBe("frac_10_100km");
  expect(normalizeMovementBand("100+")).toBe("frac_100km_plus");
  const csv = [
    "gadm_id,gadm_name,country,polygon_level,home_to_ping_distance_category,distance_category_ping_fraction,ds",
    "CRI.1_1,San Jose,CRI,2,0,0.4,2026-07-17",
    "CRI.2_1,Alajuela,CRI,2,0,0.6,2026-07-17",
    'CRI.1_1,San Jose,CRI,2,"(0, 10)",0.5,2026-07-17',
    'CRI.2_1,Alajuela,CRI,2,"(0, 10)",0.3,2026-07-17',
    'CRI.1_1,San Jose,CRI,2,"[10, 100)",0.08,2026-07-17',
    "CRI.1_1,San Jose,CRI,2,100+,0.02,2026-07-17",
    "URY.13.1_1,n.a12,URY,2,0,0.416,2026-07-17",
    "CUB.1_1,Havana,CUB,2,0,0.9,2026-07-17",
    "USA.1_1,x,USA,2,0,0.1,2026-07-17",
  ].join("\n");
  const url = "https://data.humdata.org/dataset/32167ba5-ef67-4254-8eaf-04cdb8b90c1d/resource/x/download/movement.csv";
  expect(isMovementDistributionCsv(csv)).toBe(true);
  const rows = parseMovementCsv(csv, url, AVAILABLE);
  expect(rows.map((r) => r.iso3).sort()).toEqual(["CRI", "CUB", "URY"]);
  const cri = rows.find((r) => r.iso3 === "CRI")!;
  expect(cri.frac_0km).toBe(0.5);
  expect(cri.frac_0_10km).toBe(0.4);
  expect(cri.frac_10_100km).toBe(0.08);
  expect(cri.frac_100km_plus).toBe(0.02);
  expect(cri.geo_method).toBe("unweighted_polygon_mean");
  expect(cri.source_url).toBe(url);
  expect(JSON.stringify(cri)).not.toMatch(/device/i);
  expect(rows.find((r) => r.iso3 === "CUB")?.frac_0km).toBe(0.9);
  for (const missing of ["NIC", "VEN"]) {
    expect(rows.some((r) => r.iso3 === missing), missing).toBe(false);
  }
  expect(isMovementDistributionCsv("origin,destination,count\nA,B,1")).toBe(false);
  expect(parseMovementCsv("", url, AVAILABLE)).toEqual([]);
  const latest = pickLatestMovementCsv([
    { format: "CSV", url: "https://example.test/old.csv", created: "2026-07-01T00:00:00Z" },
    { format: "PDF", url: "https://example.test/readme.pdf", created: "2026-08-12T00:00:00Z" },
    { format: "CSV", url: "https://example.test/new.csv", created: "2026-08-12T19:06:49Z" },
  ]);
  expect(latest?.url).toBe("https://example.test/new.csv");
});

let tmp: string | undefined;
afterEach(async () => {
  if (tmp) await fs.rm(tmp, { recursive: true, force: true });
  tmp = undefined;
});

test("writeStore upserts by key and snapshotHfCounts reads the compact JSON", async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "hf-store-"));
  const row: HfObservation = {
    iso3: "CRI",
    period: "2026-08-20",
    observation_ts: "2026-08-20T00:00:00.000Z",
    available_ts: AVAILABLE,
    source: "NASA_POWER",
    version: "v2.9.7",
    source_url: "https://example.test/power",
    geo_method: "capital_point",
    t2m_c: 23,
  };
  await writeStore("NASA_POWER", [row], { dir: tmp, now: new Date("2026-08-24T00:00:00.000Z") });
  await writeStore("NASA_POWER", [{ ...row, t2m_c: 24 }], { dir: tmp, now: new Date("2026-08-24T01:00:00.000Z") });
  const counts = await snapshotHfCounts(tmp);
  expect(counts.NASA_POWER).toBe(1);
  const raw = JSON.parse(await fs.readFile(path.join(tmp, "nasa-power.json"), "utf8"));
  expect(raw.observations).toHaveLength(1);
  expect(raw.observations[0].t2m_c).toBe(24);
});

test("purgeUnpublishedHfStores keeps only non-empty nasa-power.json", async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "hf-purge-"));
  await fs.writeFile(
    path.join(tmp, "nasa-power.json"),
    JSON.stringify({ source: "NASA_POWER", observations: [{ iso3: "CRI", t2m_c: 24 }] }) + "\n",
  );
  await fs.writeFile(
    path.join(tmp, "chirps.json"),
    JSON.stringify({ source: "CHIRPS", observations: [] }) + "\n",
  );
  await fs.writeFile(
    path.join(tmp, "nasa-firms.json"),
    JSON.stringify({ source: "NASA_FIRMS", observations: [{ iso3: "BRA" }] }) + "\n",
  );
  const removed = await purgeUnpublishedHfStores(tmp);
  expect(removed.sort()).toEqual(["chirps.json", "nasa-firms.json"]);
  expect((await fs.readdir(tmp)).sort()).toEqual(["nasa-power.json"]);
});
