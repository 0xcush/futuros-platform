/**
 * DuckDB-WASM bundle resolution for SqlView (sovereignty hardening).
 *
 * The SQL console used to boot DuckDB straight from the jsDelivr CDN, which
 * contradicted the self-hosting posture of the rest of the platform. The wasm
 * and worker bundles now ship same-origin under /vendor/duckdb/ (mirrored out
 * of node_modules by scripts/vendor-duckdb.ts at vite config load), and
 * jsDelivr remains only as an explicit last-resort candidate when the
 * same-origin boot fails (e.g. a deploy that somehow lacks the vendor dir).
 *
 * Pure functions on purpose: no duckdb import here, so the heavy engine stays
 * behind SqlView's dynamic import and this logic is unit-testable in bun.
 */

export interface DuckDbBundleVariant {
  mainModule: string;
  mainWorker: string;
}

/** Mirrors duckdb's DuckDBBundles shape: mvp is the required legacy floor,
 *  eh is what selectBundle() picks on every modern browser. */
export interface DuckDbBundleSet {
  mvp: DuckDbBundleVariant;
  eh?: DuckDbBundleVariant;
}

export interface DuckDbBundleCandidate {
  label: "self-hosted" | "jsdelivr";
  bundles: DuckDbBundleSet;
}

/** Where scripts/vendor-duckdb.ts mirrors the bundles to (under public/). */
export const DUCKDB_VENDOR_PATH = "/vendor/duckdb";

/** Same-origin bundle URLs. Absolute on purpose: the worker boots from a
 *  blob: URL, and blob workers have no usable base URL, so both the
 *  importScripts target and the wasm URL the worker fetches must be absolute. */
export function selfHostedDuckDbBundles(origin: string): DuckDbBundleSet {
  const base = `${origin.replace(/\/+$/, "")}${DUCKDB_VENDOR_PATH}`;
  return {
    mvp: {
      mainModule: `${base}/duckdb-mvp.wasm`,
      mainWorker: `${base}/duckdb-browser-mvp.worker.js`,
    },
    eh: {
      mainModule: `${base}/duckdb-eh.wasm`,
      mainWorker: `${base}/duckdb-browser-eh.worker.js`,
    },
  };
}

/** Boot order: same-origin first, CDN as the explicit fallback. */
export function duckDbBundleCandidates(
  origin: string,
  cdnBundles: DuckDbBundleSet,
): DuckDbBundleCandidate[] {
  return [
    { label: "self-hosted", bundles: selfHostedDuckDbBundles(origin) },
    { label: "jsdelivr", bundles: cdnBundles },
  ];
}

/** Source of the Blob shim both candidates boot their worker through (the
 *  canonical duckdb-wasm pattern). JSON.stringify guards the URL embedding. */
export function duckDbWorkerScript(workerUrl: string): string {
  return `importScripts(${JSON.stringify(workerUrl)});`;
}
