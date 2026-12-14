import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { compareSnapshots } from "./ingest-guard";
import { HF_SOURCE_RECORDS } from "./sources/registry/hf-sources";
import { validateRegistry } from "./sources/registry/schema";

test("HF source catalog is a valid standalone registry (not Fuentes)", () => {
  const issues = validateRegistry(HF_SOURCE_RECORDS);
  expect(issues.filter((i) => i.severity === "error")).toEqual([]);
  expect(HF_SOURCE_RECORDS.map((r) => r.key)).toEqual([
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
  expect(HF_SOURCE_RECORDS.find((r) => r.key === "NASA_FIRMS")?.auth.env).toBe("FIRMS_MAP_KEY");
  expect(HF_SOURCE_RECORDS.find((r) => r.key === "GFW_INTEGRATED")?.auth.env).toBe("GFW_API_KEY");
  const ember = HF_SOURCE_RECORDS.find((r) => r.key === "EMBER_MONTHLY")!;
  expect(ember.geos).toEqual([
    "ARG", "BOL", "BRA", "CHL", "COL", "CRI", "DOM", "ECU", "MEX", "PER", "SLV", "URY",
  ]);
});

test("INGEST_GUARD semantics apply to HF snapshots (skip-if-empty is not a breach)", () => {
  const rows = compareSnapshots({ NASA_POWER: 100, NASA_FIRMS: 25 }, { NASA_POWER: 100 });
  const by = Object.fromEntries(rows.map((r) => [r.source, r]));
  expect(by.NASA_POWER.breached).toBe(false);
  expect(by.NASA_FIRMS.breached).toBe(true);
  expect(compareSnapshots({}, { NASA_POWER: 175 }).every((r) => !r.breached)).toBe(true);
});

test("ingest-hf --feed=bogus exits 2 without touching disk", () => {
  const r = spawnSync("bun", ["run", "scripts/ingest-hf.ts", "--feed=bogus"], {
    cwd: path.resolve(import.meta.dir, ".."),
    env: { ...process.env, INGEST_GUARD: "0" },
    encoding: "utf8",
  });
  expect(r.status).toBe(2);
  expect(r.stderr + r.stdout).toContain("unknown --feed");
});
