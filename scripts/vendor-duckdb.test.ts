// Tests for the DuckDB-WASM vendor mirror (self-hosted /vendor/duckdb/ bundles):
// the copy is complete, byte-identical in size, idempotent, and its file list
// stays in lockstep with the URLs src/lib/duckdb-bundles.ts hands the browser.
// Run with `bun test scripts/vendor-duckdb.test.ts`.

import { test, expect } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DUCKDB_VENDOR_FILES, copyDuckDbVendor } from "./vendor-duckdb.js";
import { selfHostedDuckDbBundles } from "../src/lib/duckdb-bundles.js";

const ROOT = path.resolve(import.meta.dir, "..");
const SRC_DIR = path.join(ROOT, "node_modules", "@duckdb", "duckdb-wasm", "dist");

test("mirrors all four bundles with byte-identical sizes, then no-ops", () => {
  const out = mkdtempSync(path.join(tmpdir(), "duckdb-vendor-"));
  try {
    const first = copyDuckDbVendor(ROOT, out);
    expect(first.map((f) => path.basename(f.file))).toEqual([...DUCKDB_VENDOR_FILES]);
    for (const f of first) {
      expect(f.copied).toBe(true);
      expect(statSync(f.file).size).toBe(f.bytes);
      expect(f.bytes).toBe(statSync(path.join(SRC_DIR, path.basename(f.file))).size);
    }
    // The wasm engines are real multi-MB binaries, not stubs or error pages.
    const wasm = first.filter((f) => f.file.endsWith(".wasm"));
    expect(wasm.length).toBe(2);
    for (const f of wasm) expect(f.bytes).toBeGreaterThan(10_000_000);
    // Second run: sizes match, so nothing is re-copied (cheap dev-server starts).
    const second = copyDuckDbVendor(ROOT, out);
    expect(second.every((f) => !f.copied)).toBe(true);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("copy list covers exactly the files the browser loader requests", () => {
  const b = selfHostedDuckDbBundles("https://futuros.xyz");
  const requested = [b.mvp.mainModule, b.mvp.mainWorker, b.eh!.mainModule, b.eh!.mainWorker]
    .map((u) => u.split("/").pop()!)
    .sort();
  expect(requested).toEqual([...DUCKDB_VENDOR_FILES].sort());
});
