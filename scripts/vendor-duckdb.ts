/**
 * Mirror the DuckDB-WASM browser bundles from node_modules into
 * public/vendor/duckdb/ so the /explorar SQL console (src/components/SqlView.tsx)
 * boots same-origin instead of from the jsDelivr CDN (sovereignty posture: no
 * third-party CDN on the primary path).
 *
 * Invoked from vite.config.ts at config-load time, so `vite dev`, local
 * `vite build`, and the Vercel CI build all serve a copy that matches the
 * installed @duckdb/duckdb-wasm version. The output dir is gitignored:
 * node_modules is the source of truth, never the repo (~78 MB of wasm would
 * otherwise sit in git history forever).
 */
import { copyFileSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";

/** The two browser bundles duckdb's selectBundle() can pick client-side: eh
 *  (wasm exception handling) for every modern browser, mvp as the legacy
 *  floor. Matches the pair getJsDelivrBundles() offers. coi (threads) is
 *  excluded on purpose: it needs cross-origin-isolation headers the app does
 *  not send. Keep in sync with src/lib/duckdb-bundles.ts (cross-checked by
 *  scripts/vendor-duckdb.test.ts). */
export const DUCKDB_VENDOR_FILES = [
  "duckdb-mvp.wasm",
  "duckdb-browser-mvp.worker.js",
  "duckdb-eh.wasm",
  "duckdb-browser-eh.worker.js",
] as const;

export interface VendoredFile {
  file: string;
  bytes: number;
  copied: boolean;
}

/** Copy the bundles into outDir (default public/vendor/duckdb/ under rootDir).
 *  Idempotent: an existing dest with the same byte size is left alone, so
 *  repeated dev-server starts cost four stat calls, not 78 MB of IO. Throws
 *  (ENOENT) if @duckdb/duckdb-wasm is not installed, which any build would
 *  hit immediately anyway. */
export function copyDuckDbVendor(
  rootDir: string,
  outDir: string = path.join(rootDir, "public", "vendor", "duckdb"),
): VendoredFile[] {
  const srcDir = path.join(rootDir, "node_modules", "@duckdb", "duckdb-wasm", "dist");
  mkdirSync(outDir, { recursive: true });
  const out: VendoredFile[] = [];
  for (const name of DUCKDB_VENDOR_FILES) {
    const src = path.join(srcDir, name);
    const dest = path.join(outDir, name);
    const srcBytes = statSync(src).size;
    let destBytes = -1;
    try {
      destBytes = statSync(dest).size;
    } catch {
      // not mirrored yet
    }
    const copied = destBytes !== srcBytes;
    if (copied) copyFileSync(src, dest);
    out.push({ file: dest, bytes: srcBytes, copied });
  }
  return out;
}
