// Pins the honesty contract for refresh-meta.json: social must not bump
// top-level generated_at (that field means last non-social ingest), docs /
// corpus / signals must, and mergeSources never drops a sibling row. The
// 2-hourly social bot used to overwrite generated_at and make a 25-day-stale
// news corpus look current. Run with `bun test scripts/lib/refresh-meta.test.ts`.

import { test, expect, beforeEach, afterEach } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  GENERATED_AT_NOTE,
  LANE_BUMPS_GENERATED_AT,
  hoursFromNow,
  loadRefreshMeta,
  mergeSources,
  saveRefreshMeta,
  stampLane,
  type RefreshMetaFile,
} from "./refresh-meta";

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "refresh-meta-"));
  file = path.join(dir, "refresh-meta.json");
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

function seed(overrides: Partial<RefreshMetaFile> = {}): RefreshMetaFile {
  return {
    generated_at: "2026-08-13T20:00:00.000Z",
    sources: {
      "doc:rss": { kind: "document", last_refreshed: "2026-07-01T00:00:00.000Z", docs: 15 },
      "social:gdelt": { kind: "social", last_refreshed: "2026-08-22T22:00:00.000Z", posts: 100 },
    },
    ...overrides,
  };
}

test("social stamp does not bump generated_at (monitors stay honest)", () => {
  const meta = seed();
  stampLane(meta, "social", "ingest-social", "2026-08-22T23:00:00.000Z");
  expect(meta.generated_at).toBe("2026-08-13T20:00:00.000Z");
  expect(meta.lanes?.social).toEqual({
    last_refreshed: "2026-08-22T23:00:00.000Z",
    writer: "ingest-social",
  });
  expect(LANE_BUMPS_GENERATED_AT.social).toBe(false);
});

test("docs / corpus / signals stamps do bump generated_at", () => {
  for (const lane of ["docs", "corpus", "signals"] as const) {
    const meta = seed();
    stampLane(meta, lane, `writer-${lane}`, "2026-08-22T23:30:00.000Z");
    expect(meta.generated_at).toBe("2026-08-22T23:30:00.000Z");
    expect(meta.lanes?.[lane]?.writer).toBe(`writer-${lane}`);
    expect(LANE_BUMPS_GENERATED_AT[lane]).toBe(true);
  }
});

test("hf stamp (daily/monthly compact JSON) does not bump generated_at", () => {
  const meta = seed();
  stampLane(meta, "hf", "ingest-hf", "2026-08-24T06:17:00.000Z");
  expect(meta.generated_at).toBe("2026-08-13T20:00:00.000Z");
  expect(meta.lanes?.hf).toEqual({
    last_refreshed: "2026-08-24T06:17:00.000Z",
    writer: "ingest-hf",
  });
  expect(LANE_BUMPS_GENERATED_AT.hf).toBe(false);
});

test("derived stamp (WB frontier probe / local re-bake) does not bump generated_at", () => {
  const meta = seed();
  stampLane(meta, "derived", "recheck-wb-freshness", "2026-08-22T23:40:00.000Z");
  expect(meta.generated_at).toBe("2026-08-13T20:00:00.000Z");
  expect(meta.lanes?.derived?.writer).toBe("recheck-wb-freshness");
});

test("mergeSources updates owned rows and keeps siblings", () => {
  const meta = seed();
  mergeSources(meta, {
    "doc:rss": { kind: "document", last_refreshed: "2026-08-22T23:00:00.000Z", docs: 40 },
    "doc:gdelt": { kind: "document", last_refreshed: "2026-08-22T23:00:00.000Z", docs: 80 },
  });
  expect((meta.sources?.["doc:rss"] as { docs: number }).docs).toBe(40);
  expect((meta.sources?.["doc:gdelt"] as { docs: number }).docs).toBe(80);
  expect((meta.sources?.["social:gdelt"] as { posts: number }).posts).toBe(100);
});

test("round-trip write persists lanes + generated_at_note and never invents a social bump", async () => {
  const meta = seed();
  stampLane(meta, "social", "ingest-social", "2026-08-22T23:00:00.000Z");
  await saveRefreshMeta(meta, file);
  const loaded = await loadRefreshMeta(file);
  expect(loaded.generated_at).toBe("2026-08-13T20:00:00.000Z");
  expect(loaded.generated_at_note).toBe(GENERATED_AT_NOTE);
  expect(loaded.lanes?.social?.writer).toBe("ingest-social");
  expect(Object.keys(loaded.sources ?? {})).toEqual(["doc:rss", "social:gdelt"]);
});

test("loadRefreshMeta on a missing file returns an empty shell, not a throw", async () => {
  const loaded = await loadRefreshMeta(path.join(dir, "nope.json"));
  expect(loaded.sources).toEqual({});
  expect(Date.parse(loaded.generated_at)).toBe(0);
});

test("hoursFromNow is a pure offset", () => {
  const at = new Date("2026-08-22T00:00:00.000Z");
  expect(hoursFromNow(24, at)).toBe("2026-08-23T00:00:00.000Z");
});
