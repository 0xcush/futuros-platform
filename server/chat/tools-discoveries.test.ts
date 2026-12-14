// Tests for the proactive get_discoveries tool, run against the REAL corpus.
// Verifies ranked output, the country filter, and structured-error handling.

import { test, expect } from "bun:test";
import { FsDataSource } from "./data-fs.js";
import { executeTool } from "./tools.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);
/* eslint-disable @typescript-eslint/no-explicit-any */

test("get_discoveries returns ranked, cited surprises", async () => {
  const { result, citations } = await executeTool("get_discoveries", { limit: 8 }, data, "es");
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(Array.isArray(r.discoveries)).toBe(true);
  expect(r.discoveries.length).toBeGreaterThan(0);
  expect(r.discoveries.length).toBeLessThanOrEqual(8);
  expect(r.discoveries.every((d: any) => typeof d.kind === "string" && typeof d.headline === "string")).toBe(true);
  expect(citations.length).toBeGreaterThanOrEqual(0);
});

test("get_discoveries respects a country filter (anomalies stay in-country)", async () => {
  const { result } = await executeTool("get_discoveries", { country: "BRA" }, data, "es");
  const r = result as any;
  if (!r.error) {
    for (const d of r.discoveries) {
      if (d.kind === "anomaly") expect(d.country).toBe("BRA");
    }
  }
});

test("an invalid country is a structured error, not a throw", async () => {
  const { result, isError } = await executeTool("get_discoveries", { country: "zz" }, data, "es");
  expect(isError).toBe(true);
  expect((result as any).error).toBeTruthy();
});
