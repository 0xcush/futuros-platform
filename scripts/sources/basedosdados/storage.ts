/**
 * storage.ts — the KEYLESS bulk path into Base dos Dados.
 *
 * BD mirrors every open table as a public object in the `basedosdados-public`
 * GCS bucket under `one-click-download/<dataset>/<table>/<table>.csv.gz`. Both
 * the JSON listing API and the object itself answer anonymously — verified live
 * 2026-09-04, e.g. `br_ibge_pib/municipio/municipio.csv.gz` → 2,932,249 bytes,
 * 111,400 rows, 5,570 municipalities, 2002-2021.
 *
 * This is why the integration needs NO GCP project: `bigquery.ts` exists for the
 * slices BD keeps BigQuery-only, and never runs without GCP_PROJECT_ID.
 *
 * BD publishes a `<table>_bdpro.csv.gz` twin next to Pro tables. We ignore it —
 * `isPro` marks it — because the open object is the one we are licensed to read.
 *
 * Parsing note: these files are large (IDEB municipio is 324k rows), so
 * `forEachCsvRow` streams row-by-row through a callback instead of materialising
 * an array of objects. It is RFC4180-correct (quoted fields, doubled quotes,
 * embedded newlines) because Brazilian place names contain commas.
 */

import { gunzipSync } from "node:zlib";
import type { BdStorageObject, BdTableRef } from "./types.ts";
import type { FetchLike } from "./graphql.ts";

export const BD_BUCKET = "basedosdados-public";
export const BD_STORAGE_PREFIX = "one-click-download";
const GCS_JSON_API = "https://storage.googleapis.com/storage/v1/b";
const GCS_MEDIA = "https://storage.googleapis.com";

/** Public, anonymous download URL for one open table. */
export function oneClickDownloadUrl(ref: BdTableRef): string {
  return `${GCS_MEDIA}/${BD_BUCKET}/${BD_STORAGE_PREFIX}/${ref.datasetId}/${ref.tableId}/${ref.tableId}.csv.gz`;
}

/** Anonymous object-listing URL for every table in one BD dataset. */
export function listingUrl(datasetId: string, maxResults = 500): string {
  return `${GCS_JSON_API}/${BD_BUCKET}/o?prefix=${encodeURIComponent(
    `${BD_STORAGE_PREFIX}/${datasetId}/`,
  )}&maxResults=${maxResults}`;
}

/** Pure: shape a GCS `objects: list` payload into typed rows. */
export function parseStorageListing(payload: unknown): BdStorageObject[] {
  const items = (payload as any)?.items;
  if (!Array.isArray(items)) return [];
  const out: BdStorageObject[] = [];
  for (const it of items) {
    const name = String(it?.name ?? "");
    // one-click-download/<dataset>/<table>/<file>.csv.gz
    const parts = name.split("/");
    if (parts.length < 4 || parts[0] !== BD_STORAGE_PREFIX) continue;
    const file = parts[parts.length - 1];
    if (!file.endsWith(".csv.gz")) continue;
    out.push({
      name,
      size: Number(it?.size ?? 0) || 0,
      datasetId: parts[1],
      tableId: parts[2],
      isPro: file.endsWith("_bdpro.csv.gz"),
    });
  }
  return out;
}

/** Only the openly-licensed objects — the `_bdpro` twins are filtered out. */
export function openObjects(objs: BdStorageObject[]): BdStorageObject[] {
  return objs.filter((o) => !o.isPro);
}

/**
 * List the open one-click-download objects BD publishes for a dataset.
 * Returns `[]` (never throws) so a retired dataset degrades to "skipped".
 */
export async function listDatasetObjects(
  datasetId: string,
  opts: { fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<BdStorageObject[]> {
  const f = opts.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  try {
    const res = await f(listingUrl(datasetId), {
      signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
    });
    if (!res.ok) return [];
    return openObjects(parseStorageListing(await res.json()));
  } catch {
    return [];
  }
}

// ── CSV ──────────────────────────────────────────────────────────────────────

/**
 * RFC4180 row splitter. Handles quoted fields, doubled quotes inside them,
 * embedded newlines and CRLF. Returns `null` at end of input.
 */
export function splitCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else { quoted = false; }
      } else field += c;
      continue;
    }
    if (c === '"') { quoted = true; continue; }
    if (c === ",") { row.push(field); field = ""; continue; }
    if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      // Skip the blank row a trailing newline produces.
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
      continue;
    }
    field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
  }
  return rows;
}

/**
 * Stream a BD CSV row-by-row as `{column: value}` without materialising the
 * whole table. Returns the number of data rows visited.
 */
export function forEachCsvRow(
  text: string,
  onRow: (row: Record<string, string>, index: number) => void,
): number {
  const rows = splitCsvRows(text);
  if (!rows.length) return 0;
  const header = rows[0];
  let n = 0;
  for (let r = 1; r < rows.length; r++) {
    const rec: Record<string, string> = {};
    for (let c = 0; c < header.length; c++) rec[header[c]] = rows[r][c] ?? "";
    onRow(rec, n++);
  }
  return n;
}

/** Header row only — used to assert a pinned column contract before ingesting. */
export function csvHeader(text: string): string[] {
  return splitCsvRows(text.slice(0, 64 * 1024))[0] ?? [];
}

/**
 * Download + gunzip one open BD table. Returns `null` on any failure, so the
 * caller skips the slice rather than emitting a stale or partial vintage.
 *
 * Retries twice with linear backoff, matching `scripts/sources/lib.ts`'s
 * `fetchBuffer` contract (these objects are up to ~13 MB and GCS occasionally
 * resets a long transfer). Backoff is skipped when `retries` is 0 so tests stay
 * instant.
 */
export async function downloadTableCsv(
  ref: BdTableRef,
  opts: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    retries?: number;
    onRetry?: (attempt: number, err: string) => void;
  } = {},
): Promise<string | null> {
  const f = opts.fetchImpl ?? globalThis.fetch;
  const url = oneClickDownloadUrl(ref);
  const retries = opts.retries ?? 0;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await f(url, { signal: AbortSignal.timeout(opts.timeoutMs ?? 180_000) });
      if (!res.ok) {
        // 404 means BD retired the object — retrying cannot help.
        if (res.status === 404) return null;
        throw new Error(`HTTP ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length) throw new Error("empty body");
      return gunzipSync(buf).toString("utf8");
    } catch (e) {
      const msg = (e as Error).message;
      if (attempt === retries) return null;
      opts.onRetry?.(attempt + 1, msg);
      await new Promise((r) => setTimeout(r, 1_500 * (attempt + 1)));
    }
  }
  return null;
}

/** Numeric coercion that treats BD's empty string as absent, never as zero. */
export function numOrNull(v: string | undefined | null): number | null {
  if (v === undefined || v === null) return null;
  const s = v.trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
