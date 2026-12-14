import { expect, test } from "bun:test";
import fixture from "./fixtures/dpa-latest-events.json";
import { ISO3_COUNTRIES } from "../../lib";
import * as Meta from "./dpa-digital-policy.meta";
import {
  adapterDpaDigitalPolicy,
  countsFromDpaEvents,
  DPA_ISO3_TO_SLUG,
  dpaCountryUrl,
  dpaEventsPageUrl,
  fetchAllDpaEvents,
  parseDpaEventPage,
} from "./dpa-digital-policy";

// Fixture = 13 verbatim records from /dpa/event/latest_events/ (2026-09-30),
// trimmed to one page with next=null. `count` is the live server total.

test("adapter exports a named Adapter", () => {
  expect(adapterDpaDigitalPolicy.name).toBe("Digital Policy Alert events (keyless)");
  expect(typeof adapterDpaDigitalPolicy.run).toBe("function");
});

test("DPALERT metadata is complete and prefixes cover the citation prefix", () => {
  const m = Meta.SOURCES.DPALERT;
  expect(m).toBeDefined();
  expect(m.key).toBe("DPALERT");
  expect(m.url_root.length).toBeGreaterThan(20);
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en!.length).toBeGreaterThan(80);
  expect(m.methodology_pt!.length).toBeGreaterThan(80);
  expect(m.license).toBe("non-commercial");
  expect(Meta.PREFIXES.some(([p, k]) => p === "dpalert-events-" && k === "DPALERT")).toBe(true);
  for (const s of [m.methodology, m.methodology_en!, m.methodology_pt!]) expect(s).not.toContain("—");
});

test("per-country URL is more specific than url_root for every ISO3", () => {
  const root = Meta.SOURCES.DPALERT.url_root;
  for (const iso of ISO3_COUNTRIES) {
    expect(DPA_ISO3_TO_SLUG[iso], iso).toBeDefined();
    const u = dpaCountryUrl(iso);
    expect(u).not.toBe(root);
    expect(u.replace(/\/$/, "")).not.toBe(root.replace(/\/$/, ""));
    expect(u.startsWith("https://digitalpolicyalert.org/countries/")).toBe(true);
  }
  expect(dpaCountryUrl("TTO")).toBe("https://digitalpolicyalert.org/countries/trinidad-tobago");
  expect(dpaEventsPageUrl(5000)).toBe(
    "https://api.globaltradealert.org/dpa/event/latest_events/?limit=5000&offset=5000",
  );
});

test("schema guard parses the recorded page", () => {
  const p = parseDpaEventPage(fixture);
  expect(p.count).toBe(26735);
  expect(p.next).toBeNull();
  expect(p.events.length).toBe(13);
  expect(p.events[0]).toEqual({ id: 25522, date: "2024-12-19", implementerIds: [76] });
});

test("schema guard fails loudly on drift", () => {
  expect(() => parseDpaEventPage(null)).toThrow();
  expect(() => parseDpaEventPage({ results: [] })).toThrow(/count/);
  expect(() => parseDpaEventPage({ count: 1, next: null, data: [] })).toThrow(/results/);
  expect(() =>
    parseDpaEventPage({ count: 1, next: null, results: [{ id: 1, date: "30/09/2026", implementers: [] }] }),
  ).toThrow(/date/);
  expect(() =>
    parseDpaEventPage({ count: 1, next: null, results: [{ id: 1, date: "2026-09-30", implementer: [] }] }),
  ).toThrow(/implementers/);
  expect(() =>
    parseDpaEventPage({ count: 1, next: null, results: [{ id: 1, date: "2026-09-30", implementers: [{ slug: "x" }] }] }),
  ).toThrow(/implementers\[0\]/);
});

test("counts: window, dedup, groups and non-LAC dropped, zeros only for kept countries", () => {
  const { events } = parseDpaEventPage(fixture);
  const dup = [...events, events[0]]; // duplicate id must not double-count
  const out = countsFromDpaEvents(dup, { firstYear: 2021, lastYear: 2025, minEvents: 1 });
  // BRA: 2020 and 2026 are outside the window; 2023 joint statement counts.
  expect(out.get("BRA")).toEqual([
    { year: 2021, value: 0 },
    { year: 2022, value: 0 },
    { year: 2023, value: 1 },
    { year: 2024, value: 3 },
    { year: 2025, value: 2 },
  ]);
  expect(out.get("MEX")!.find((p) => p.year === 2023)!.value).toBe(3);
  expect(out.get("CHL")!.map((p) => p.value)).toEqual([0, 1, 1, 0, 0]);
  // M49 20 (Andorra), 620, 678, 724 and group 1013 (LAC region), 826 (UK) never appear.
  for (const k of out.keys()) expect(ISO3_COUNTRIES as readonly string[]).toContain(k);
  // Countries with no event are absent, not zero-filled.
  expect(out.has("JAM")).toBe(false);
});

test("coverage threshold drops thinly monitored countries (no zero-imputation)", () => {
  const { events } = parseDpaEventPage(fixture);
  const out = countsFromDpaEvents(events, { firstYear: 2021, lastYear: 2025, minEvents: 3 });
  expect([...out.keys()].sort()).toEqual(["BRA", "MEX"]);
});

test("enumeration throws on fetch failure and on an incomplete dump", async () => {
  await expect(fetchAllDpaEvents(async () => null)).rejects.toThrow(/fetch failed/);
  await expect(fetchAllDpaEvents(async () => fixture)).rejects.toThrow(/incomplete/);
  const full = { ...fixture, count: 13 };
  const evs = await fetchAllDpaEvents(async () => full);
  expect(evs.length).toBe(13);
});
