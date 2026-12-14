/**
 * Merge parsed official points into scripts/sources/nso/<ISO3>.json
 * without inventing values — only overwrite/append matching years.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { OfficialPoint } from "./types";

const NSO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../nso");

interface NsoSeriesPoint {
  year: number;
  value: number;
}
interface NsoIndicator {
  id: string;
  source_url?: string;
  note?: string;
  series: NsoSeriesPoint[];
  [k: string]: unknown;
}
interface NsoDoc {
  iso3: string;
  _note?: string;
  indicators: NsoIndicator[];
  [k: string]: unknown;
}

export interface MergePlan {
  iso3: string;
  indicator_id: string;
  path: string;
  before: NsoSeriesPoint[];
  after: NsoSeriesPoint[];
  changed: boolean;
  added_years: number[];
  updated_years: number[];
}

export function nsoPath(iso3: string): string {
  return path.join(NSO_DIR, `${iso3.toUpperCase()}.json`);
}

export function planMerge(
  iso3: string,
  indicatorId: string,
  points: OfficialPoint[],
  opts: { citation_url?: string; refresh_note?: string } = {},
): MergePlan {
  const p = nsoPath(iso3);
  if (!existsSync(p)) {
    throw new Error(`missing NSO file ${p}`);
  }
  const doc = JSON.parse(readFileSync(p, "utf8")) as NsoDoc;
  const ind = doc.indicators.find((i) => i.id === indicatorId);
  if (!ind) {
    throw new Error(`${iso3}: indicator ${indicatorId} not found`);
  }
  const before = [...(ind.series ?? [])].map((s) => ({ year: s.year, value: s.value }));
  const byYear = new Map(before.map((s) => [s.year, s.value]));
  const added_years: number[] = [];
  const updated_years: number[] = [];
  for (const pt of points) {
    if (!Number.isFinite(pt.year) || !Number.isFinite(pt.value)) continue;
    const prev = byYear.get(pt.year);
    if (prev === undefined) {
      byYear.set(pt.year, pt.value);
      added_years.push(pt.year);
    } else if (prev !== pt.value) {
      byYear.set(pt.year, pt.value);
      updated_years.push(pt.year);
    }
  }
  const after = [...byYear.entries()]
    .map(([year, value]) => ({ year, value }))
    .sort((a, b) => a.year - b.year);
  return {
    iso3: iso3.toUpperCase(),
    indicator_id: indicatorId,
    path: p,
    before,
    after,
    changed: added_years.length > 0 || updated_years.length > 0 || (opts.citation_url != null && opts.citation_url !== ind.source_url),
    added_years,
    updated_years,
  };
}

export function applyMerge(
  plan: MergePlan,
  opts: { citation_url?: string; refresh_note?: string } = {},
): void {
  const doc = JSON.parse(readFileSync(plan.path, "utf8")) as NsoDoc;
  const ind = doc.indicators.find((i) => i.id === plan.indicator_id);
  if (!ind) throw new Error("indicator vanished");
  ind.series = plan.after;
  if (opts.citation_url) ind.source_url = opts.citation_url;
  if (opts.refresh_note) {
    const stamp = new Date().toISOString().slice(0, 10);
    ind.note = `${ind.note ?? ""}\n[refresh ${stamp}] ${opts.refresh_note}`.trim();
  }
  writeFileSync(plan.path, `${JSON.stringify(doc, null, 2)}\n`);
}
