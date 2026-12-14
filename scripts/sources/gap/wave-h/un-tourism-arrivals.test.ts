import { expect, test } from "bun:test";
import fixture from "./fixtures/un-tourism-arrivals.json";
import { ISO3_COUNTRIES } from "../../lib";
import { SOURCES, PREFIXES } from "../../../../src/lib/gap-sources-h/un-tourism-arrivals";
import {
  adapterUnTourismInbound,
  freshFloor,
  seriesFromUntourismGrid,
  untourismHrefsFromHtml,
  untourismRecordUrl,
  UNTOURISM_FALLBACK,
  UNTOURISM_LANDING,
  UNTOURISM_PICKS,
} from "./un-tourism-arrivals";

const arrivals = fixture.arrivals as string[][];
const expenditure = fixture.expenditure as string[][];

test("adapter is exported with a stable name", () => {
  expect(adapterUnTourismInbound.name).toBe("UN Tourism inbound arrivals and receipts");
  expect(typeof adapterUnTourismInbound.run).toBe("function");
});

test("UNTOURISM registry entry is complete and prefixes cover every pick", () => {
  const m = SOURCES.UNTOURISM;
  expect(m).toBeDefined();
  expect(m.key).toBe("UNTOURISM");
  expect(m.url_root).toBe(UNTOURISM_LANDING);
  expect(m.url_root.length).toBeGreaterThan(40);
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en.length).toBeGreaterThan(80);
  expect(m.methodology_pt.length).toBeGreaterThan(80);
  expect(m.license).toBe("cite-only");
  const pfx = new Set(PREFIXES.map(([p]) => p));
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("UNTOURISM");
  }
  for (const pick of UNTOURISM_PICKS) {
    expect(pfx.has(`${pick.spec.citation_prefix}-`)).toBe(true);
    expect(pick.spec.source_key).toBe("UNTOURISM");
    expect(pick.spec.good_direction).toBe("neutral");
    for (const s of pick.spec.pillars) expect(s).toBe("trabajo-economia");
  }
  // ids and prefixes unique
  expect(new Set(UNTOURISM_PICKS.map((p) => p.spec.id)).size).toBe(UNTOURISM_PICKS.length);
  expect(new Set(UNTOURISM_PICKS.map((p) => p.spec.citation_prefix)).size).toBe(UNTOURISM_PICKS.length);
});

test("no em-dash in user-facing strings", () => {
  for (const pick of UNTOURISM_PICKS) {
    for (const s of [pick.spec.label_es, pick.spec.label_en, pick.spec.source_name, pick.spec.unit]) {
      expect(s.includes("—")).toBe(false);
    }
  }
  const m = SOURCES.UNTOURISM;
  for (const s of [m.full, m.methodology, m.methodology_en, m.methodology_pt, m.cadence]) {
    expect(s.includes("—")).toBe(false);
  }
});

test("record URL is more specific than url_root for every ISO3", () => {
  for (const iso of ISO3_COUNTRIES) {
    const u = untourismRecordUrl(UNTOURISM_FALLBACK.arrivals, iso, "INBD_TRIP_TOTL_TOTL_TOUR");
    expect(u).not.toBe(UNTOURISM_LANDING);
    expect(u).not.toBe(`${UNTOURISM_LANDING}/`);
    expect(u.startsWith(UNTOURISM_FALLBACK.arrivals)).toBe(true);
    expect(u).toContain("indicator_code=INBD_TRIP_TOTL_TOTL_TOUR");
    expect(u).toMatch(/reporter_area_code=\d+/);
  }
  expect(untourismRecordUrl(UNTOURISM_FALLBACK.arrivals, "MEX", "X")).toContain("reporter_area_code=484");
});

test("landing-page href resolution picks the exact files, not the _by_ siblings", () => {
  const got = untourismHrefsFromHtml(fixture.landing_hrefs_html);
  expect(got.arrivals).toBe(UNTOURISM_FALLBACK.arrivals);
  expect(got.expenditure).toBe(UNTOURISM_FALLBACK.expenditure);
  expect(untourismHrefsFromHtml("<html>nothing</html>")).toEqual({});
  const bySibling = untourismHrefsFromHtml(
    '<a href="https://x.s3.amazonaws.com/s3fs-public/2025-12/UN_Tourism_inbound_arrivals_by_region_12_2025.xlsx">r</a>',
  );
  expect(bySibling.arrivals).toBeUndefined();
});

test("parser: real values, LAC-only, partner World, no imputation", () => {
  const trvl = seriesFromUntourismGrid(expenditure, "INBD_EXPD_BPAY_TRVL_VSTR");
  // Albania (M49 8) is out of scope.
  expect([...trvl.keys()].sort()).toEqual(["ARG", "CUB", "MEX", "URY", "VEN"]);
  const mex = trvl.get("MEX")!;
  const last = mex[mex.length - 1];
  expect(last.year).toBe(2024);
  expect(last.value).toBeCloseTo(32956.2757, 3);
  // ascending, integer years, finite values
  for (const s of trvl.values()) {
    for (let i = 1; i < s.length; i++) expect(s[i].year).toBeGreaterThan(s[i - 1].year);
    for (const p of s) expect(Number.isFinite(p.value)).toBe(true);
  }
  // VEN stops at 2016 upstream: its series must end there, never extended.
  const ven = trvl.get("VEN")!;
  expect(ven[ven.length - 1].year).toBe(2016);

  const tour = seriesFromUntourismGrid(arrivals, "INBD_TRIP_TOTL_TOTL_TOUR");
  const arg = tour.get("ARG")!;
  expect(arg[arg.length - 1]).toEqual({ year: 2024, value: 6603.877 });
  // URY tourist series ends 2019 upstream.
  expect(tour.get("URY")!.at(-1)!.year).toBe(2019);
});

test("parser: vintage floor drops stale countries instead of back-filling", () => {
  const floor = freshFloor(new Date("2026-09-30T00:00:00Z"));
  expect(floor).toBe(2024);
  const trvl = seriesFromUntourismGrid(expenditure, "INBD_EXPD_BPAY_TRVL_VSTR", { minLatestYear: floor });
  expect(trvl.has("VEN")).toBe(false); // 2016
  expect(trvl.has("CUB")).toBe(false); // 2022
  expect(trvl.has("MEX")).toBe(true);
  const tour = seriesFromUntourismGrid(arrivals, "INBD_TRIP_TOTL_TOTL_TOUR", { minLatestYear: floor });
  expect(tour.has("URY")).toBe(false); // 2019
  expect(tour.has("ARG")).toBe(true);
});

test("parser: drops nulls, other partners, conflicting duplicates; enforces minPoints", () => {
  const h = expenditure[0];
  const row = (m49: string, partner: string, year: string, value: string) => {
    const r = h.map(() => "");
    r[h.indexOf("indicator_code")] = "T";
    r[h.indexOf("reporter_area_code")] = m49;
    r[h.indexOf("partner_area_code")] = partner;
    r[h.indexOf("year")] = year;
    r[h.indexOf("value")] = value;
    return r;
  };
  const grid = [
    h,
    row("32", "999", "2022", "10"),
    row("32", "999", "2023", ""), // null value dropped
    row("32", "999", "2024", "12"),
    row("32", "76", "2024", "999"), // non-World partner ignored
    row("484", "999", "2023", "5"),
    row("484", "999", "2023", "6"), // conflicting duplicate -> year dropped
    row("484", "999", "2024", "7"),
    row("68", "999", "2024", "1"), // single point < minPoints
    row("419", "999", "2024", "100"), // aggregate / non-country M49
    row("32", "999", "1999", "3"), // before series window
  ];
  const s = seriesFromUntourismGrid(grid, "T");
  expect(s.get("ARG")).toEqual([{ year: 2022, value: 10 }, { year: 2024, value: 12 }]);
  expect(s.has("MEX")).toBe(false); // only 2024 left after dropping the conflicting 2023
  expect(s.has("BOL")).toBe(false);
  expect(s.size).toBe(1);
  expect(seriesFromUntourismGrid([], "T").size).toBe(0);
  expect(seriesFromUntourismGrid([["foo", "bar"]], "T").size).toBe(0);
});
