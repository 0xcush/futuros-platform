/**
 * Disk store for HF observations. One JSON file per source under
 * public/data/hf-observations/. Re-entrant upsert; never writes raw dumps.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type HfObservation,
  type HfSource,
  type HfStoreFile,
  isPublishedHfSource,
  pruneDailyOlderThan,
  upsertObservations,
} from "./types";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const HF_DIR = path.resolve(__dirname, "..", "..", "..", "public", "data", "hf-observations");

const DAILY_RETENTION_DAYS = 90;

export function storePath(source: HfSource, dir = HF_DIR): string {
  return path.join(dir, `${source.toLowerCase().replace(/_/g, "-")}.json`);
}

export async function loadStore(source: HfSource, dir = HF_DIR): Promise<HfStoreFile> {
  try {
    const raw = JSON.parse(await fs.readFile(storePath(source, dir), "utf8")) as HfStoreFile;
    return {
      source,
      version: raw.version ?? "",
      updated_at: raw.updated_at ?? "",
      geo_method: raw.geo_method,
      observations: Array.isArray(raw.observations) ? raw.observations : [],
    };
  } catch {
    return { source, version: "", updated_at: "", observations: [] };
  }
}

function isPublicHfDir(dir: string): boolean {
  return path.resolve(dir) === path.resolve(HF_DIR);
}

/**
 * Remove unpublished / empty HF JSON from a directory so auditors cannot
 * open a 200 with `observations: []`. Public tree: NASA POWER only.
 */
export async function purgeUnpublishedHfStores(dir = HF_DIR): Promise<string[]> {
  const removed: string[] = [];
  let files: string[] = [];
  try {
    files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json"));
  } catch {
    return removed;
  }
  for (const f of files) {
    const full = path.join(dir, f);
    let raw: HfStoreFile | null = null;
    try {
      raw = JSON.parse(await fs.readFile(full, "utf8")) as HfStoreFile;
    } catch {
      await fs.unlink(full);
      removed.push(f);
      continue;
    }
    const src = (raw.source ?? "") as HfSource;
    const empty = !Array.isArray(raw.observations) || raw.observations.length === 0;
    const keep =
      f === "nasa-power.json" &&
      !empty &&
      isPublishedHfSource(src);
    if (!keep) {
      await fs.unlink(full);
      removed.push(f);
    }
  }
  return removed;
}

export async function writeStore(
  source: HfSource,
  incoming: HfObservation[],
  opts: { version?: string; geo_method?: string; dir?: string; now?: Date } = {},
): Promise<HfStoreFile> {
  const dir = opts.dir ?? HF_DIR;
  const existing = await loadStore(source, dir);
  const kept = upsertObservations(existing.observations, incoming);
  // PAHO dengue periods are epi-week Saturdays (YYYY-MM-DD) that can sit
  // outside a 90-day daily window; do not prune that feed as daily.
  const merged =
    source === "PAHO_DENGUE"
      ? kept
      : pruneDailyOlderThan(kept, DAILY_RETENTION_DAYS, opts.now);
  const file: HfStoreFile = {
    source,
    version: opts.version ?? incoming[0]?.version ?? existing.version,
    updated_at: (opts.now ?? new Date()).toISOString(),
    geo_method: opts.geo_method ?? existing.geo_method,
    observations: merged,
  };
  // Public tree: never write empty shells or unpublished feeds.
  if (isPublicHfDir(dir)) {
    if (!isPublishedHfSource(source) || merged.length === 0) {
      return file;
    }
  }
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(storePath(source, dir), JSON.stringify(file, null, 0) + "\n");
  return file;
}

export async function snapshotHfCounts(dir = HF_DIR): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  let files: string[] = [];
  try {
    files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json"));
  } catch {
    return counts;
  }
  for (const f of files) {
    try {
      const raw = JSON.parse(await fs.readFile(path.join(dir, f), "utf8")) as HfStoreFile;
      const src = raw.source ?? f.replace(/\.json$/, "");
      counts[src] = Array.isArray(raw.observations) ? raw.observations.length : 0;
    } catch {
      // skip malformed
    }
  }
  return counts;
}
