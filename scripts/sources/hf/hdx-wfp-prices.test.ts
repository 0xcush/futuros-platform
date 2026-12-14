import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../lib";
import {
  adapterHdxWfpPrices,
  isWfpPricesCsv,
  parseWfpPricesCsv,
  pickPricesResourceUrl,
  shiftMonth,
  WFP_HDX_SLUGS,
  WFP_PRICES_SOURCE,
  WFP_PRICES_VERSION,
  wfpDatasetUrl,
  wfpPackageShowUrl,
} from "./hdx-wfp-prices";

// Verbatim rows from the HDX WFP CSVs, fetched 2026-09-30.
const FIX = path.join(import.meta.dir, "fixtures");
const BOL = fs.readFileSync(path.join(FIX, "hdx-wfp-prices-bol.csv"), "utf8");
const EDGE = fs.readFileSync(path.join(FIX, "hdx-wfp-prices-edge.csv"), "utf8");
const NOW = new Date("2026-09-30T00:00:00Z");
const HEADER =
  "date,admin1,admin2,market,market_id,latitude,longitude,category,commodity,commodity_id,unit,priceflag,pricetype,currency,price,usdprice";

const opts = (iso3: string) => ({
  iso3,
  sourceUrl: `https://example.test/wfp_food_prices_${iso3.toLowerCase()}.csv`,
  datasetUrl: wfpDatasetUrl(iso3) ?? "",
  availableTs: "2026-09-30T00:00:00.000Z",
  now: NOW,
});

test("wfp: slug map covers only the 16 LAC geos with a WFP package, all in the Atlas", () => {
  const isos = Object.keys(WFP_HDX_SLUGS);
  expect(isos.length).toBe(16);
  for (const iso of isos) expect((ISO3_COUNTRIES as readonly string[]).includes(iso)).toBe(true);
  for (const missing of ["BRA", "CHL", "URY", "CUB", "JAM", "TTO", "GUY", "SUR", "BLZ"]) {
    expect(WFP_HDX_SLUGS[missing]).toBeUndefined();
    expect(wfpPackageShowUrl(missing)).toBeNull();
  }
});

test("wfp: URLs are per-country deep links, not the HDX landing", () => {
  const seen = new Set<string>();
  for (const iso of Object.keys(WFP_HDX_SLUGS)) {
    const d = wfpDatasetUrl(iso)!;
    expect(d.startsWith("https://data.humdata.org/dataset/wfp-food-prices-for-")).toBe(true);
    expect(d).not.toBe("https://data.humdata.org/");
    seen.add(d);
    expect(wfpPackageShowUrl(iso)).toContain("package_show?id=wfp-food-prices-for-");
  }
  expect(seen.size).toBe(Object.keys(WFP_HDX_SLUGS).length);
});

test("wfp: picks the prices CSV, never the markets CSV", () => {
  const pkg = {
    result: {
      resources: [
        { url: "https://data.humdata.org/dataset/x/resource/b/download/wfp_markets_hti.csv" },
        { url: "https://data.humdata.org/dataset/x/resource/a/download/wfp_food_prices_hti.csv" },
      ],
    },
  };
  expect(pickPricesResourceUrl(pkg, "HTI")).toBe(
    "https://data.humdata.org/dataset/x/resource/a/download/wfp_food_prices_hti.csv",
  );
  expect(pickPricesResourceUrl({ result: { resources: [] } }, "HTI")).toBeNull();
  expect(pickPricesResourceUrl(null, "HTI")).toBeNull();
});

test("wfp: rejects HTML / non-CSV payloads", () => {
  expect(isWfpPricesCsv("<!DOCTYPE html><html>WAF</html>")).toBe(false);
  expect(isWfpPricesCsv("")).toBe(false);
  expect(isWfpPricesCsv(null)).toBe(false);
  expect(isWfpPricesCsv(BOL)).toBe(true);
  expect(parseWfpPricesCsv("<html></html>", opts("BOL")).observations).toEqual([]);
});

test("wfp: BOL fixture → per-commodity market medians with like-for-like YoY", () => {
  const { observations, latest_period, stale } = parseWfpPricesCsv(BOL, opts("BOL"));
  expect(stale).toBeUndefined();
  expect(latest_period).toBe("2026-08");
  expect(observations.map((o) => o.period)).toEqual(["2025-08", "2026-08"]);
  const aug26 = observations[1];
  expect(aug26.source).toBe(WFP_PRICES_SOURCE);
  expect(aug26.version).toBe(WFP_PRICES_VERSION);
  expect(aug26.dataset_url).toBe("https://data.humdata.org/dataset/wfp-food-prices-for-bolivia-plurinational-state-of");
  expect(aug26.observation_ts).toBe("2026-08-01T00:00:00.000Z");

  const long = aug26.wfp_prices.find((c) => c.commodity === "Rice (long grain)")!;
  // Trinidad 10.25, Sucre 15.75, Tarija 9.13 → median 10.25; Aug 2025: 15.63, 16, 12.19 → 15.63
  expect(long).toMatchObject({ unit: "KG", pricetype: "Retail", currency: "BOB", basis: "market-median" });
  expect(long.median_price).toBe(10.25);
  expect(long.median_usd).toBe(0.88);
  expect(long.n_markets).toBe(3);
  expect(long.yoy_pct).toBe(-34.42);

  const car = aug26.wfp_prices.find((c) => c.commodity === "Rice (carolina 2da)")!;
  expect(car.median_price).toBe(9.02);
  expect(car.yoy_pct).toBe(-26.25);

  // Varieties are separate series, never pooled into one "rice" number.
  expect(aug26.wfp_prices.length).toBe(2);
  // No prior year in the fixture → no YoY invented.
  expect(observations[0].wfp_prices.every((c) => c.yoy_pct === undefined)).toBe(true);
});

test("wfp: drops non-food, aggregate rows; uses a reported national average only as fallback", () => {
  const { observations } = parseWfpPricesCsv(EDGE, opts("NIC"));
  const all = observations.flatMap((o) => o.wfp_prices.map((c) => ({ period: o.period, ...c })));
  expect(all.some((c) => c.category === "non-food")).toBe(false);
  expect(all.some((c) => c.commodity === "Maize (white)")).toBe(false); // priceflag aggregate
  const rice = all.filter((c) => c.commodity === "Rice (milled 80-20)");
  expect(rice.map((c) => c.period)).toEqual(["2025-05", "2026-05"]);
  expect(rice[1]).toMatchObject({ basis: "reported-national-average", n_markets: 0, median_price: 0.6, yoy_pct: 0 });
});

test("wfp: a National Average row never enters a market median; units and price types never pool", () => {
  const body = [
    HEADER,
    "2026-08-15,A,A,M1,1,0,0,cereals and tubers,Maize,1,KG,actual,Retail,HTG,100,1",
    "2026-08-15,B,B,M2,2,0,0,cereals and tubers,Maize,1,KG,actual,Retail,HTG,200,2",
    "2026-08-15,,,National Average,9,,,cereals and tubers,Maize,1,KG,actual,Retail,HTG,9999,99",
    "2026-08-15,A,A,M1,1,0,0,cereals and tubers,Maize,1,Marmite,actual,Retail,HTG,300,3",
    "2026-08-15,A,A,M1,1,0,0,cereals and tubers,Maize,1,KG,actual,Wholesale,HTG,50,0.5",
    '2026-08-15,A,A,M1,1,0,0,"meat, fish and eggs",Eggs,2,30 pcs,actual,Retail,HTG,600,',
    "2026-08-15,A,A,M1,1,0,0,cereals and tubers,Maize,1,KG,forecast,Retail,HTG,7777,7",
    "2026-08-15,A,A,M1,1,0,0,cereals and tubers,Sorghum,3,KG,actual,Retail,HTG,,",
    "#date,#adm1,#adm2,#loc,,,,,#item,,#item+unit,,,#currency,#value,#value+usd",
  ].join("\n");
  const [obs] = parseWfpPricesCsv(body, opts("HTI")).observations;
  const cells = obs.wfp_prices;
  const kgRetail = cells.find((c) => c.commodity === "Maize" && c.unit === "KG" && c.pricetype === "Retail")!;
  expect(kgRetail).toMatchObject({ median_price: 150, median_usd: 1.5, n_markets: 2, basis: "market-median" });
  expect(cells.find((c) => c.unit === "Marmite")!.median_price).toBe(300);
  expect(cells.find((c) => c.pricetype === "Wholesale")!.median_price).toBe(50);
  const eggs = cells.find((c) => c.commodity === "Eggs")!;
  expect(eggs.category).toBe("meat, fish and eggs");
  expect(eggs.median_usd).toBeUndefined(); // blank usdprice is not invented
  expect(cells.some((c) => c.commodity === "Sorghum")).toBe(false); // blank price dropped
  expect(cells.length).toBe(4);
});

test("wfp: frozen country (newest actual month > 24 months old) is skipped, never shipped as current", () => {
  const body = [HEADER, "2022-06-15,A,A,M1,1,0,0,cereals and tubers,Maize,1,KG,actual,Retail,ARS,100,1"].join("\n");
  const r = parseWfpPricesCsv(body, opts("ARG"));
  expect(r.stale).toBe(true);
  expect(r.latest_period).toBe("2022-06");
  expect(r.observations).toEqual([]);
});

test("wfp: window keeps only the last N months ending at the country's newest month", () => {
  const rows = [HEADER];
  for (let i = 0; i < 50; i++) {
    const p = shiftMonth("2026-08", -i);
    rows.push(`${p}-15,A,A,M1,1,0,0,cereals and tubers,Maize,1,KG,actual,Retail,BOB,${10 + i},1`);
  }
  const { observations } = parseWfpPricesCsv(rows.join("\n"), { ...opts("BOL"), windowMonths: 36 });
  expect(observations.length).toBe(36);
  expect(observations[0].period).toBe("2023-09");
  // YoY for the first windowed month still uses the real month 12 earlier (outside the window).
  expect(observations[0].wfp_prices[0].yoy_pct).toBeDefined();
});

test("wfp: shiftMonth crosses year boundaries", () => {
  expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  expect(shiftMonth("2025-12", 1)).toBe("2026-01");
  expect(shiftMonth("2026-08", -12)).toBe("2025-08");
});

test("wfp: adapter shape", () => {
  expect(adapterHdxWfpPrices.source).toBe("WFP_PRICES");
  expect(adapterHdxWfpPrices.name).toBe("HDX WFP food prices");
  expect(typeof adapterHdxWfpPrices.run).toBe("function");
});
