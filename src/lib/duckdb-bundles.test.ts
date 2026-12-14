// Pure-function tests for the DuckDB-WASM bundle resolution (SqlView's
// self-hosted-first, jsDelivr-fallback boot order).
// Run with `bun test src/lib/duckdb-bundles.test.ts`.

import { test, expect } from "bun:test";
import {
  DUCKDB_VENDOR_PATH,
  duckDbBundleCandidates,
  duckDbWorkerScript,
  selfHostedDuckDbBundles,
} from "./duckdb-bundles";

// ---------------------------------------------------------------------------
// selfHostedDuckDbBundles: absolute same-origin URLs under /vendor/duckdb/
// ---------------------------------------------------------------------------

test("self-hosted bundles are absolute URLs under the vendor path", () => {
  const b = selfHostedDuckDbBundles("https://futuros.xyz");
  const urls = [b.mvp.mainModule, b.mvp.mainWorker, b.eh!.mainModule, b.eh!.mainWorker];
  for (const u of urls) {
    // Absolute: blob workers have no usable base URL, relative paths cannot resolve.
    expect(u.startsWith(`https://futuros.xyz${DUCKDB_VENDOR_PATH}/`)).toBe(true);
  }
  expect(b.mvp.mainModule).toBe("https://futuros.xyz/vendor/duckdb/duckdb-mvp.wasm");
  expect(b.mvp.mainWorker).toBe("https://futuros.xyz/vendor/duckdb/duckdb-browser-mvp.worker.js");
  expect(b.eh!.mainModule).toBe("https://futuros.xyz/vendor/duckdb/duckdb-eh.wasm");
  expect(b.eh!.mainWorker).toBe("https://futuros.xyz/vendor/duckdb/duckdb-browser-eh.worker.js");
});

test("a trailing slash on the origin never doubles the separator", () => {
  const b = selfHostedDuckDbBundles("http://localhost:5173/");
  expect(b.eh!.mainModule).toBe("http://localhost:5173/vendor/duckdb/duckdb-eh.wasm");
  expect(b.eh!.mainModule.includes("//vendor")).toBe(false);
});

// ---------------------------------------------------------------------------
// duckDbBundleCandidates: self-hosted boots first, CDN is the explicit fallback
// ---------------------------------------------------------------------------

test("candidate order is self-hosted then jsdelivr, CDN bundles passed through", () => {
  const cdn = {
    mvp: { mainModule: "https://cdn.jsdelivr.net/x/duckdb-mvp.wasm", mainWorker: "https://cdn.jsdelivr.net/x/w.js" },
  };
  const cands = duckDbBundleCandidates("https://futuros.xyz", cdn);
  expect(cands.map((c) => c.label)).toEqual(["self-hosted", "jsdelivr"]);
  expect(cands[0].bundles.mvp.mainModule.startsWith("https://futuros.xyz/")).toBe(true);
  expect(cands[1].bundles).toBe(cdn); // untouched reference, no rewriting
});

// ---------------------------------------------------------------------------
// duckDbWorkerScript: the Blob shim source
// ---------------------------------------------------------------------------

test("worker shim importScripts the exact URL, quote-safely", () => {
  expect(duckDbWorkerScript("https://futuros.xyz/vendor/duckdb/duckdb-browser-eh.worker.js")).toBe(
    'importScripts("https://futuros.xyz/vendor/duckdb/duckdb-browser-eh.worker.js");',
  );
  // A hostile URL cannot break out of the string literal.
  expect(duckDbWorkerScript('https://x/a".js;evil()//')).toBe(
    'importScripts("https://x/a\\".js;evil()//");',
  );
});
