/**
 * Invariants of the situational-feed layer.
 *
 * The baked files are real API output, so the tests assert the *contract*, not
 * the numbers: every feed entry names its source/org/date/URL, URLs are unique
 * (the dedupe promise), the citizen-tracker snapshot is internally coherent
 * and labelled as unofficial, and the pure helpers behave the same way the
 * ingest used them.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  dedupeByUrl,
  FEED_SOURCES,
  feedEntryProblems,
  groupBySource,
  sortFeed,
  type FeedEntry,
} from "./feeds";

const REAL = join(import.meta.dir, "../../../../public/data/colombia/real");
const load = (f: string) => JSON.parse(readFileSync(join(REAL, f), "utf8"));

const entry = (over: Partial<FeedEntry>): FeedEntry => ({
  id: "x",
  source: "ifrc",
  kind: "sitrep",
  title: "t",
  org: "o",
  date: "2026-08-11",
  url: "https://example.org/a",
  ...over,
});

describe("feeds.json — normalization", () => {
  const file = load("feeds.json");

  test("envelope is the real data's", () => {
    expect(file.synthetic).toBe(false);
    expect(file.count).toBe(file.entries.length);
    expect(file.citations.length).toBeGreaterThan(0);
    expect(["live", "live_empty", "unavailable"]).toContain(file.ingest.status);
    expect(Number.isNaN(Date.parse(file.ingest.retrieved_at))).toBe(false);
  });

  test("every entry has source, title, org, date and url", () => {
    for (const e of file.entries as FeedEntry[]) {
      expect(feedEntryProblems(e)).toEqual([]);
      expect(FEED_SOURCES).toContain(e.source);
    }
  });

  test("no URL appears twice (the dedupe promise)", () => {
    const urls = (file.entries as FeedEntry[]).map((e) => e.url);
    expect(new Set(urls).size).toBe(urls.length);
  });

  test("an empty ReliefWeb contribution is recorded, never invented", () => {
    const rw = (file.entries as FeedEntry[]).filter((e) => e.source === "reliefweb");
    if (rw.length === 0) {
      // The gap must be measured in the note, not silent.
      expect(file.ingest.note).toMatch(/reliefweb/i);
    }
  });
});

describe("external-trackers.json — snapshot integrity", () => {
  const file = load("external-trackers.json");
  const tracker = file.trackers[0];

  test("exactly the colombiatebusca snapshot, labelled citizen and unofficial", () => {
    expect(tracker.id).toBe("colombiatebusca");
    expect(tracker.official).toBe(false);
    expect(tracker.label_es.toLowerCase()).toContain("no oficial");
    expect(tracker.label_es.toLowerCase()).toContain("ciudadana");
    expect(["html_scrape", "research_snapshot"]).toContain(tracker.method);
  });

  test("counters are non-negative integers and internally coherent", () => {
    for (const key of ["registered", "missing", "located"] as const) {
      expect(Number.isInteger(tracker[key])).toBe(true);
      expect(tracker[key]).toBeGreaterThanOrEqual(0);
    }
    // The site's categories can not exceed its own register. Note: they may
    // legitimately not SUM to it — the bake transcribes, never reconciles.
    expect(tracker.missing).toBeLessThanOrEqual(tracker.registered);
    expect(tracker.located).toBeLessThanOrEqual(tracker.registered);
  });

  test("the envelope explains how the counters were obtained", () => {
    expect(file.citations).toContain("col-colombiatebusca");
    expect(file.ingest.note.length).toBeGreaterThan(0);
  });
});

describe("ifrc-appeal.json and gdacs.json — headline figures", () => {
  test("appeal amounts are CHF and non-negative", () => {
    const file = load("ifrc-appeal.json");
    for (const a of file.appeals) {
      expect(a.code).toMatch(/^MDR/);
      expect(a.currency).toBe("CHF");
      expect(a.event_id).toBe(8055);
      for (const f of ["amount_requested", "amount_funded", "people_targeted"] as const) {
        if (a[f] !== null) expect(a[f]).toBeGreaterThanOrEqual(0);
      }
    }
  });

  test("gdacs rows carry an alert level and modelled exposure fields", () => {
    const file = load("gdacs.json");
    for (const e of file.events) {
      expect(["Green", "Orange", "Red"]).toContain(e.alert_level);
      expect(e.event_type).toBe("EQ");
      for (const f of ["exposed_population_shakemap", "exposed_population_rapid"] as const) {
        if (e[f] !== null) expect(e[f]).toBeGreaterThan(0);
      }
    }
  });
});

describe("pure helpers", () => {
  test("feedEntryProblems names each failing field", () => {
    expect(feedEntryProblems(entry({}))).toEqual([]);
    expect(feedEntryProblems(entry({ url: "" }))).toEqual(["url"]);
    expect(feedEntryProblems(entry({ url: "ftp://x" }))).toEqual(["url"]);
    expect(feedEntryProblems(entry({ date: "not-a-date" }))).toEqual(["date"]);
    expect(feedEntryProblems({ ...entry({}), source: "twitter" as FeedEntry["source"] })).toEqual(["source"]);
    expect(feedEntryProblems(entry({ title: "  ", org: "" }))).toEqual(["title", "org"]);
  });

  test("dedupeByUrl keeps the first occurrence of a URL", () => {
    const a = entry({ id: "a", url: "https://example.org/dup" });
    const b = entry({ id: "b", url: "https://example.org/dup" });
    const c = entry({ id: "c", url: "https://example.org/other" });
    expect(dedupeByUrl([a, b, c]).map((e) => e.id)).toEqual(["a", "c"]);
  });

  test("sortFeed is newest-first with a stable tiebreak", () => {
    const rows = [
      entry({ id: "b", date: "2026-08-11", url: "https://e.org/1" }),
      entry({ id: "a", date: "2026-08-11", url: "https://e.org/2" }),
      entry({ id: "z", date: "2026-08-12", url: "https://e.org/3" }),
    ];
    expect(sortFeed(rows).map((e) => e.id)).toEqual(["z", "a", "b"]);
  });

  test("groupBySource follows the fixed source order and drops empty groups", () => {
    const rows = [
      entry({ id: "g", source: "gdacs", url: "https://e.org/g" }),
      entry({ id: "i", source: "ifrc", url: "https://e.org/i" }),
    ];
    expect(groupBySource(rows).map((g) => g.source)).toEqual(["ifrc", "gdacs"]);
  });
});
