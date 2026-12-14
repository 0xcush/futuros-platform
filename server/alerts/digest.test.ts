// Tests for the alerts digest builder, run against the REAL corpus (no network).

import { test, expect } from "bun:test";
import { FsDataSource } from "../chat/data-fs.js";
import { buildDigest } from "./digest.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);

test("buildDigest returns top anomalies ranked by |z|, with parameter+country", async () => {
  const items = await buildDigest(data, 10);
  expect(items.length).toBeGreaterThan(0);
  expect(items.length).toBeLessThanOrEqual(10);
  for (let i = 1; i < items.length; i++) {
    expect(Math.abs(items[i].z)).toBeLessThanOrEqual(Math.abs(items[i - 1].z));
  }
  expect(items[0].parameter).toBeTruthy();
  expect(items[0].country).toBeTruthy();
  expect(typeof items[0].label).toBe("string");
});

test("limit is respected and clamped", async () => {
  expect((await buildDigest(data, 3)).length).toBeLessThanOrEqual(3);
  expect((await buildDigest(data, 999)).length).toBeLessThanOrEqual(50);
});
