/**
 * ingest-guard.ts: optional pre/post ingest loss guard (env INGEST_GUARD=1).
 *
 * The multisource runner prunes+rewrites exactly the indicator ids a run
 * produced; an adapter that silently returns fewer countries (throttle,
 * transport drop, auth change) DELETES the missing cells. That is the
 * "fetch failed written as nothing there" defect class the freshness audit
 * confirmed 78 times. scripts/freshness-guard.py is the manual, repair-capable
 * sibling; this module is the small TS subset ingest-all can run inline:
 *
 *   snapshotPerSourceCounts  -> {source: indicator-instance count} from the
 *                               parameter-cache cells on disk
 *   compareSnapshots         -> per-source before/after deltas, flagging any
 *                               source that lost more than the threshold
 *   formatDeltaTable         -> printable table of those deltas
 *
 * Inert by default: ingest-all only calls into this module when INGEST_GUARD=1
 * is set, so the no-flag path is byte-identical to the pre-guard behavior.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");

/** A source loses the run when it sheds more than this share of its records. */
export const GUARD_LOSS_THRESHOLD_PCT = 30;

export interface GuardDeltaRow {
  source: string;
  before: number;
  after: number;
  delta: number;
  /** Share of records lost, 0..100; 0 when the source held steady or grew. */
  lostPct: number;
  breached: boolean;
}

/**
 * Count indicator instances per `source` label across every parameter-cache
 * cell. Grouping by the payload's own `source` field (not adapter source_key)
 * means the same grouping applies before and after a run, World Bank rows
 * included; WB counts are constant across a multisource run, so they can
 * never breach, but a multisource source that vanishes shows up immediately.
 */
export async function snapshotPerSourceCounts(pcacheDir = PCACHE): Promise<Record<string, number>> {
  const counts = new Map<string, number>();
  const files = (await fs.readdir(pcacheDir)).filter((f) => f.endsWith(".json")).sort();
  for (const f of files) {
    let cell: any;
    try {
      cell = JSON.parse(await fs.readFile(path.join(pcacheDir, f), "utf8"));
    } catch {
      continue;
    }
    const indicators = cell?.payload?.indicators;
    if (!Array.isArray(indicators)) continue;
    for (const ind of indicators) {
      const src = typeof ind?.source === "string" && ind.source ? ind.source : "(sin fuente)";
      counts.set(src, (counts.get(src) ?? 0) + 1);
    }
  }
  return Object.fromEntries([...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])));
}

/**
 * Diff two snapshots. A row breaches when the source existed before and lost
 * strictly more than `thresholdPct` of its records, including dropping to
 * zero (a source absent from `after` counts as 0). Sources that are new in
 * `after` never breach; neither do sources that only grew.
 */
export function compareSnapshots(
  before: Record<string, number>,
  after: Record<string, number>,
  thresholdPct = GUARD_LOSS_THRESHOLD_PCT,
): GuardDeltaRow[] {
  const sources = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort((a, b) =>
    a.localeCompare(b),
  );
  return sources.map((source) => {
    const b = before[source] ?? 0;
    const a = after[source] ?? 0;
    const delta = a - b;
    const lostPct = b > 0 && delta < 0 ? (-delta / b) * 100 : 0;
    return { source, before: b, after: a, delta, lostPct, breached: lostPct > thresholdPct };
  });
}

/** Render the delta rows as a fixed-width table (one line per source). */
export function formatDeltaTable(rows: GuardDeltaRow[], thresholdPct = GUARD_LOSS_THRESHOLD_PCT): string {
  const w = Math.max(6, ...rows.map((r) => r.source.length));
  const line = (s: string, b: string, a: string, d: string, note: string) =>
    `${s.padEnd(w)}  ${b.padStart(6)}  ${a.padStart(6)}  ${d.padStart(6)}  ${note}`;
  const out = [line("source", "before", "after", "delta", "")];
  for (const r of rows) {
    const note = r.breached
      ? `LOST ${r.lostPct.toFixed(1)}% (> ${thresholdPct}%)`
      : r.lostPct > 0
        ? `lost ${r.lostPct.toFixed(1)}%`
        : "";
    out.push(line(r.source, String(r.before), String(r.after), (r.delta >= 0 ? "+" : "") + r.delta, note));
  }
  return out.join("\n");
}
