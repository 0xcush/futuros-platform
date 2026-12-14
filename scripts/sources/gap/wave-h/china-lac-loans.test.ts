import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES, parseCsv } from "../../lib";
import {
  CHINA_LAC_SPECS,
  adapterChinaLacLoans,
  chinaLacCountrySlug,
  chinaLacCountryUrl,
  cumulativeByCountry,
  findDataCsv,
  findMainChunk,
  parseChinaLacRows,
} from "./china-lac-loans";
import { PREFIXES, SOURCES } from "../../../../src/lib/gap-sources-h/china-lac-loans";

// Verbatim 2024-edition CSV fetched 2026-09-30 from
// https://thedialogue.org/MapLists/static/media/data2024.4da4abc3.csv
const FIXTURE = fs.readFileSync(
  path.join(import.meta.dir, "fixtures", "china-lac-loans.data2024.csv"),
  "utf8",
);

test("adapter exports a named Adapter", () => {
  expect(adapterChinaLacLoans.name).toBe("BU GDP Center China-LAC loans");
  expect(typeof adapterChinaLacLoans.run).toBe("function");
});

test("BU_CHINA_LAC metadata is complete and prefixes cover every citation_prefix", () => {
  const meta = SOURCES.BU_CHINA_LAC;
  expect(meta).toBeDefined();
  expect(meta.key).toBe("BU_CHINA_LAC");
  expect(meta.license).toBe("cite-only");
  expect(meta.url_root.startsWith("https://")).toBe(true);
  for (const m of [meta.methodology, meta.methodology_en, meta.methodology_pt]) {
    expect((m ?? "").length).toBeGreaterThan(80);
    expect(m).not.toContain("—");
  }
  const pfx = PREFIXES.map(([p]) => p);
  for (const p of pfx) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
  }
  for (const { spec } of CHINA_LAC_SPECS) {
    expect(pfx).toContain(`${spec.citation_prefix}-`);
    expect(spec.source_key).toBe("BU_CHINA_LAC");
    expect(spec.good_direction).toBe("neutral");
    for (const s of [spec.label_es, spec.label_en, spec.source_name]) expect(s).not.toContain("—");
  }
});

test("per-country URL is a deep link, never the landing page", () => {
  const root = SOURCES.BU_CHINA_LAC.url_root;
  for (const iso of ISO3_COUNTRIES) {
    const u = chinaLacCountryUrl(iso);
    expect(u).not.toBe(root);
    expect(u).not.toBe(root.replace(/\/$/, ""));
    expect(u).toContain("#/Policy/country/");
  }
  expect(chinaLacCountryUrl("TTO")).toBe(
    "https://thedialogue.org/MapLists/index.html#/Policy/country/trinidad-and-tobago",
  );
  expect(chinaLacCountrySlug("Costa Rica")).toBe("costa-rica");
});

test("hashed CSV is discovered from index.html and the main chunk", () => {
  const html =
    '<script src="./static/js/2.43f96419.chunk.js"></script><script src="./static/js/main.20b163e2.chunk.js"></script>';
  expect(findMainChunk(html)).toBe("static/js/main.20b163e2.chunk.js");
  expect(findMainChunk("<html></html>")).toBeNull();
  const js =
    'e.exports=n.p+"static/media/data2023.aaaa1111.csv"},function(e,a,n){e.exports=n.p+"static/media/data2024.4da4abc3.csv"}';
  expect(findDataCsv(js)).toEqual({ path: "static/media/data2024.4da4abc3.csv", edition: 2024 });
  expect(findDataCsv('n.p+"static/media/logo.64d7d14d.png"')).toBeNull();
});

test("parser drops out-of-set borrowers and bad rows, flags unknown names", () => {
  const rows = [
    { "BU ID": "BR.001", Year: "2009", Country: "Brazil", Type: "Energy", Lender: "CDB", "Amount ($m)": "10,000.00" },
    { "BU ID": "AG.001", Year: "2008", Country: "Antigua and Barbuda", Type: "Infrastructure", Lender: "CHEXIM", "Amount ($m)": "43.70" },
    { "BU ID": "XX.001", Year: "2010", Country: "Atlantis", Type: "Other", Lender: "CDB", "Amount ($m)": "5" },
    { "BU ID": "EC.001", Year: "2010", Country: "Ecuador", Type: "Other", Lender: "CDB", "Amount ($m)": "" },
    { "BU ID": "EC.002", Year: "n/a", Country: "Ecuador", Type: "Other", Lender: "CDB", "Amount ($m)": "5" },
  ];
  const { loans, unknownCountries } = parseChinaLacRows(rows);
  expect(loans).toHaveLength(1);
  expect(loans[0]).toMatchObject({ iso3: "BRA", year: 2009, amount_usd_m: 10000 });
  expect(unknownCountries).toEqual(["Atlantis"]);
});

test("cumulative series is a running sum from first loan to edition end, no zero for non-borrowers", () => {
  const loans = [
    { bu_id: "a", iso3: "PER", year: 2009, type: "Infrastructure", lender: "CDB", amount_usd_m: 50 },
    { bu_id: "b", iso3: "BRA", year: 2021, type: "Energy", lender: "CDB", amount_usd_m: 100 },
    { bu_id: "c", iso3: "BRA", year: 2023, type: "Other", lender: "CDB", amount_usd_m: 800 },
    { bu_id: "d", iso3: "BRA", year: 2023, type: "Other", lender: "CDB", amount_usd_m: 500 },
  ];
  const all = cumulativeByCountry(loans, 2023);
  expect(all.get("BRA")).toEqual([
    { year: 2021, value: 100 },
    { year: 2022, value: 100 },
    { year: 2023, value: 1400 },
  ]);
  expect(all.get("PER")?.at(-1)).toEqual({ year: 2023, value: 50 });
  expect(all.has("CHL")).toBe(false);
  const infra = cumulativeByCountry(loans, 2023, (l) => l.type === "Infrastructure");
  expect([...infra.keys()]).toEqual(["PER"]);
});

test("real 2024 edition fixture reproduces the published totals and clears the 8-geo floor", () => {
  const rows = parseCsv(FIXTURE);
  expect(rows.length).toBe(133);
  const { loans, unknownCountries } = parseChinaLacRows(rows);
  expect(unknownCountries).toEqual([]);
  expect(loans.length).toBe(123);
  const endYear = Math.max(...loans.map((l) => l.year));
  expect(endYear).toBe(2023);

  const cum = cumulativeByCountry(loans, endYear);
  expect([...cum.keys()].sort()).toEqual(
    ["ARG", "BOL", "BRA", "CRI", "CUB", "ECU", "GUY", "JAM", "MEX", "PER", "SUR", "TTO", "VEN"],
  );
  expect(cum.get("VEN")?.at(-1)).toEqual({ year: 2023, value: 59180 });
  expect(cum.get("VEN")?.[0].year).toBe(2007);
  expect(cum.get("BRA")?.at(-1)?.value).toBe(32391);
  expect(cum.get("ECU")?.at(-1)?.value).toBe(11793.21);
  expect(cum.get("ARG")?.at(-1)?.value).toBe(7682.41);

  const infra = cumulativeByCountry(loans, endYear, (l) => l.type === "Infrastructure");
  expect(infra.size).toBe(12);
  expect(infra.has("MEX")).toBe(false);
  expect(infra.get("ARG")?.at(-1)?.value).toBe(3657.97);

  // Every series is ascending, contiguous and non-decreasing (a running sum).
  for (const series of [...cum.values(), ...infra.values()]) {
    for (let i = 1; i < series.length; i++) {
      expect(series[i].year).toBe(series[i - 1].year + 1);
      expect(series[i].value).toBeGreaterThanOrEqual(series[i - 1].value);
    }
  }
});
