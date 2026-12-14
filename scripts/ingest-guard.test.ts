// INGEST_GUARD=1 makes ingest-all abort when a source loses >30% of its
// parameter-cache records in one run (the fetch-failed-written-as-nothing-there
// defect class, 78 confirmed instances in the 2026-07 freshness audit). These
// tests pin the compare/threshold semantics, the snapshot reader, and the
// wiring: flag unset must leave ingest-all's behavior identical to before.
// Run with `bun test scripts/ingest-guard.test.ts`.

import { test, expect } from "bun:test";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GUARD_LOSS_THRESHOLD_PCT,
  compareSnapshots,
  formatDeltaTable,
  snapshotPerSourceCounts,
} from "./ingest-guard";

const ROOT = new URL("..", import.meta.url).pathname;

test("compareSnapshots flags only sources that lost strictly more than 30%", () => {
  const before = { WHO: 100, UNSD: 100, OWID: 100, GDELT: 100 };
  const after = { WHO: 69, UNSD: 70, OWID: 130, GDELT: 100 };
  const rows = compareSnapshots(before, after);
  const by = Object.fromEntries(rows.map((r) => [r.source, r]));

  // 100 -> 69 is a 31% loss: breach.
  expect(by.WHO.breached).toBe(true);
  expect(by.WHO.lostPct).toBeCloseTo(31);
  // 100 -> 70 is exactly 30%: at the threshold, not over it. No breach.
  expect(by.UNSD.breached).toBe(false);
  // Growth and no-change never breach and report zero loss.
  expect(by.OWID.breached).toBe(false);
  expect(by.OWID.lostPct).toBe(0);
  expect(by.GDELT.breached).toBe(false);
  expect(by.GDELT.delta).toBe(0);
});

test("compareSnapshots: a source that disappears entirely is a 100% loss", () => {
  const rows = compareSnapshots({ FAOSTAT: 50 }, {});
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ source: "FAOSTAT", before: 50, after: 0, delta: -50, breached: true });
  expect(rows[0].lostPct).toBe(100);
});

test("compareSnapshots: a brand-new source never breaches", () => {
  const rows = compareSnapshots({}, { EIA: 40 });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ source: "EIA", before: 0, after: 40, delta: 40, lostPct: 0, breached: false });
});

test("compareSnapshots honors a custom threshold", () => {
  // 100 -> 90 is a 10% loss: breaches at 5%, passes at the default 30%.
  const [strict] = compareSnapshots({ UIS: 100 }, { UIS: 90 }, 5);
  const [lax] = compareSnapshots({ UIS: 100 }, { UIS: 90 });
  expect(strict.breached).toBe(true);
  expect(lax.breached).toBe(false);
  expect(GUARD_LOSS_THRESHOLD_PCT).toBe(30);
});

test("snapshotPerSourceCounts counts indicator instances per source label", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ingest-guard-"));
  const cell = (indicators: unknown[]) => JSON.stringify({ payload: { indicators } });
  writeFileSync(join(dir, "educacion__MEX.json"), cell([
    { id: "a", source: "World Bank Open Data" },
    { id: "b", source: "World Bank Open Data" },
    { id: "c", source: "UNESCO UIS" },
    { id: "d" }, // no source field: bucketed, never dropped
  ]));
  writeFileSync(join(dir, "educacion__BRA.json"), cell([{ id: "a", source: "World Bank Open Data" }]));
  writeFileSync(join(dir, "broken.json"), "{not json"); // unreadable cells are skipped
  writeFileSync(join(dir, "no-payload.json"), JSON.stringify({ key: "x" }));
  writeFileSync(join(dir, "notes.txt"), "ignored: not a .json cell");

  const counts = await snapshotPerSourceCounts(dir);
  expect(counts["World Bank Open Data"]).toBe(3);
  expect(counts["UNESCO UIS"]).toBe(1);
  expect(counts["(sin fuente)"]).toBe(1);
  expect(Object.keys(counts)).toHaveLength(3);
});

test("formatDeltaTable renders one line per source and marks breaches", () => {
  const rows = compareSnapshots({ WHO: 100, OWID: 100 }, { WHO: 60, OWID: 110 });
  const table = formatDeltaTable(rows);
  const lines = table.split("\n");
  expect(lines).toHaveLength(3); // header + 2 sources
  expect(lines[0]).toContain("before");
  expect(table).toContain("LOST 40.0% (> 30%)");
  expect(table).toContain("+10");
});

test("ingest-all wires the guard around the series stage, gated on INGEST_GUARD=1", () => {
  const src = readFileSync(join(ROOT, "scripts", "ingest-all.ts"), "utf8");
  // The flag is the only thing that arms the guard: unset means no snapshot,
  // no compare, no new exit path. That is the degrade-to-current-behavior
  // contract, and this pin fails if someone makes the guard unconditional.
  expect(src).toContain('process.env.INGEST_GUARD === "1"');
  expect(src).toContain("guardOn ? await snapshotPerSourceCounts() : null");
  // The compare runs after runMultisource and can abort the process.
  expect(src.indexOf("compareSnapshots(guardBefore")).toBeGreaterThan(src.indexOf("await runMultisource()"));
  expect(src).toContain("process.exit(1)");
});
