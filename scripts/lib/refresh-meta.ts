/**
 * refresh-meta.ts — merge-safe freshness-ledger writes.
 *
 * `public/data/refresh-meta.json` is shared by ingest-all, ingest-social,
 * refresh-from-live-apis, bake-source-ledger, recheck-wb-freshness, and
 * bake-polymarket. Two honesty defects this helper closes:
 *
 *   1. Top-level `generated_at` was overwritten every 2h by the social bot, so
 *      monitors that watched that field were blind to a 25-day-stale docs
 *      corpus. `generated_at` now means "last non-social ingest" (series / docs
 *      / WB pull). Social freshness lives in `sources.social:*` and
 *      `lanes.social`.
 *   2. Writers that skipped the ledger left `doc:*` rows lying about
 *      `last_refreshed`. Every ingest path should go through `mergeSources` +
 *      `stampLane` so a successful run cannot forget to date the rows it owns.
 *
 * A bake that fetches nothing (bake-source-ledger) must not claim freshness —
 * it keeps using its own `source_ledger_baked_at` stamp and never calls
 * `stampLane`.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REFRESH_META_PATH = path.resolve(__dirname, "..", "..", "public", "data", "refresh-meta.json");

export const GENERATED_AT_NOTE =
  "Last non-social ingest (series / documents / World Bank pull). The 2-hourly social pulse stamps sources.social:* and lanes.social only — it does not move this field, so a current generated_at cannot hide a stale news corpus.";

export type RefreshLane = "social" | "docs" | "corpus" | "derived" | "signals" | "hf";

/** Lanes that fetch the numeric / document corpus bump generated_at. Social,
 *  derived (frontier probe, local re-bakes), and hf (daily/monthly compact
 *  JSON) do not — a current generated_at cannot hide a stale year-grained corpus. */
export const LANE_BUMPS_GENERATED_AT: Record<RefreshLane, boolean> = {
  social: false,
  docs: true,
  corpus: true,
  derived: false,
  signals: true,
  hf: false,
};

export interface RefreshLaneStamp {
  last_refreshed: string;
  writer: string;
}

export interface RefreshMetaFile {
  generated_at: string;
  generated_at_note?: string;
  lanes?: Partial<Record<RefreshLane, RefreshLaneStamp>>;
  sources?: Record<string, unknown>;
  [k: string]: unknown;
}

export function hoursFromNow(h: number, at: Date = new Date()): string {
  return new Date(at.getTime() + h * 3_600_000).toISOString();
}

export async function loadRefreshMeta(file = REFRESH_META_PATH): Promise<RefreshMetaFile> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as RefreshMetaFile;
  } catch {
    return { generated_at: new Date(0).toISOString(), sources: {} };
  }
}

export async function saveRefreshMeta(meta: RefreshMetaFile, file = REFRESH_META_PATH): Promise<void> {
  meta.generated_at_note ??= GENERATED_AT_NOTE;
  meta.sources ??= {};
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(meta, null, 2) + "\n");
}

/**
 * Stamp a refresh lane. Social / derived never overwrite top-level
 * `generated_at`. Other lanes do, because they are a real corpus ingest.
 */
export function stampLane(
  meta: RefreshMetaFile,
  lane: RefreshLane,
  writer: string,
  at: string = new Date().toISOString(),
): RefreshMetaFile {
  meta.lanes = { ...(meta.lanes ?? {}), [lane]: { last_refreshed: at, writer } };
  if (LANE_BUMPS_GENERATED_AT[lane]) {
    meta.generated_at = at;
  }
  meta.generated_at_note ??= GENERATED_AT_NOTE;
  return meta;
}

/** Merge source rows. Existing keys not in `rows` are preserved. */
export function mergeSources(
  meta: RefreshMetaFile,
  rows: Record<string, unknown>,
): RefreshMetaFile {
  meta.sources = { ...(meta.sources ?? {}), ...rows };
  return meta;
}
