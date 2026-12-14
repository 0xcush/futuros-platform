// The numbers behind /comparar, and the one definition of how they are formatted.
//
// Two problems meet here. **Units**: the table showed raw values in
// incommensurable units (años, USD, /100k, Gini, z-score), so a reader could
// compare one eje across countries but never one country across ejes — the one
// thing readers need. **Method**: the LATAM figure was labelled "med." with no
// method and no sample size, next to an /atlas regional figure computed a
// different way, so moving between views looked like a contradiction.
//
// Hence two scales, both declared on screen:
//   · `value` — the latest primary observation, in its own unit, with its own
//     vintage year. The cited figure; not comparable across rows.
//   · `index` — the platform's own goalpost-normalized 0–100 score
//     (`public/data/scores.json`, direction-aware, so higher is always better).
//     Comparable across rows and against the regional median.
//
// The regional column is the **unweighted median of the countries that have a
// figure in that row**, and it carries its `n`. That is deliberately NOT the
// World Bank's population-weighted LAC aggregate published on /atlas: both are
// correct, they answer different questions, and the fix is to say which
// is which — not to overwrite one with the other and orphan its citation.

export type CompareScale = "index" | "value";

/** One (eje, country) figure with the year it refers to. */
export interface CompareCell {
  value: number | null;
  year: number | null;
}

/** grid[ejeSlug][iso3] */
export type CompareGrid = Record<string, Record<string, CompareCell>>;

/** A country's standing in one eje across the whole 25-economy roster. */
export interface RankCell {
  /** 1 = best in the region, direction-aware. */
  rank: number;
  /** Countries with a figure in this row — the honest denominator. */
  of: number;
}

export type RankGrid = Record<string, Record<string, RankCell | null>>;

/** The regional row: an unweighted median plus the sample it was taken over. */
export interface MedianCell {
  value: number | null;
  n: number;
}

export type Direction = "up" | "down" | "neutral";

/** Unweighted median. Null when nothing in the sample is finite. */
export function median(values: (number | null | undefined)[]): number | null {
  const xs = values.filter((v): v is number => v != null && Number.isFinite(v)).sort((a, b) => a - b);
  if (xs.length === 0) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 === 1 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

/** The regional median of one row, with its sample size. */
export function medianOf(row: Record<string, CompareCell> | undefined, isoRoster: string[]): MedianCell {
  const xs = isoRoster
    .map((iso) => row?.[iso]?.value)
    .filter((v): v is number => v != null && Number.isFinite(v));
  return { value: median(xs), n: xs.length };
}

/**
 * Direction-aware ranking across the full roster, 1 = best. Countries without a
 * figure are excluded from both the ranking and its denominator, so `#7/19`
 * reads honestly on the two ejes where the region has real coverage gaps.
 */
export function rankRow(
  row: Record<string, CompareCell> | undefined,
  isoRoster: string[],
  direction: Direction,
): Record<string, RankCell | null> {
  const present = isoRoster
    .map((iso) => ({ iso, v: row?.[iso]?.value }))
    .filter((x): x is { iso: string; v: number } => x.v != null && Number.isFinite(x.v));
  // "down" means a lower figure is better (homicides, Gini, emissions).
  const sorted = [...present].sort((a, b) => (direction === "down" ? a.v - b.v : b.v - a.v));
  const out: Record<string, RankCell | null> = {};
  for (const iso of isoRoster) out[iso] = null;
  sorted.forEach((x, i) => {
    out[x.iso] = { rank: i + 1, of: present.length };
  });
  return out;
}

/** Format a figure in its own unit. Shared by the table, the radar and the export. */
export function fmtValue(v: number | null | undefined, unit: string): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (unit === "USD") return v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v.toFixed(0)}`;
  if (unit === "%") return `${v.toFixed(1)}%`;
  if (Math.abs(v) >= 1000) return v.toFixed(0);
  return v.toFixed(2);
}

/** The 0–100 index is an integer scale; a decimal would imply precision it lacks. */
export function fmtIndex(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toFixed(0);
}

/** Format whichever scale is on screen. */
export function fmtCell(v: number | null | undefined, scale: CompareScale, unit: string): string {
  return scale === "index" ? fmtIndex(v) : fmtValue(v, unit);
}

/** Signed gap to the regional median, in the units of the active scale. */
export function fmtDelta(v: number | null | undefined, med: number | null, scale: CompareScale, unit: string): string {
  if (v == null || med == null || !Number.isFinite(v) || !Number.isFinite(med)) return "";
  const d = v - med;
  const body = scale === "index" ? Math.abs(d).toFixed(0) : fmtValue(Math.abs(d), unit);
  return `${d >= 0 ? "+" : "−"}${body}`;
}

/**
 * Row tone: is this figure on the good half of the row's spread?
 *
 * In `index` mode the goalpost normalization has already absorbed the direction
 * (higher is always better), so the direction argument is ignored there.
 */
export function toneOf(
  v: number | null | undefined,
  rowValues: (number | null | undefined)[],
  scale: CompareScale,
  direction: Direction,
): "good" | "bad" | "" {
  if (v == null || !Number.isFinite(v)) return "";
  const xs = rowValues.filter((x): x is number => x != null && Number.isFinite(x));
  if (!xs.length) return "";
  const min = Math.min(...xs);
  const max = Math.max(...xs);
  if (min === max) return "";
  const isHigh = v >= (min + max) / 2;
  const isGood = scale === "index" ? isHigh : direction === "down" ? !isHigh : isHigh;
  return isGood ? "good" : "bad";
}
