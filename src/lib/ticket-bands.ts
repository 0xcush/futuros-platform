// Capex ticket bands — the single money vocabulary of the pilot catalogue.
//
// The same axis (capex in USD) used to be cut FOUR incompatible ways:
//
//   · /enviar-piloto form   < 250k · 250k–1M · 1–5M · 5–20M · > 20M   (local array)
//   · /pilotos ticket filter  < 10M · 10–50M · > 50M                 (three inline ifs)
//   · `capital_tier` $/$$/$$$ cut at 8M / 30M                        (generator)
//   · the card printed capex as a figure AND again as $/$$/$$$
//
// So four of the five bands a proposer could pick collapsed into a single search
// bucket, and "$" + "US$10–50M" was a combination the catalog could
// not satisfy: `low` means capex < 8M, which never reaches 10M. (Exactly one
// hand-authored record slips through that contradiction today — a data defect,
// not a filter the reader can use.)
//
// One ladder now serves both ends. The intake form renders every band, so a
// US$300k proposal is still expressible; the catalog filter renders only the
// bands the loaded index actually populates, so no pill is dead on arrival. The
// $/$$/$$$ re-encoding is retired from the UI — capex is shown once, filtered
// once. Bounds are half-open: [min, max).
//
// Labels are deliberately NOT dictionary keys. A band label is money notation
// ("US$10–25M"), and the three shipped dictionaries already carried byte-identical
// strings for it in es/en/pt. `formatBand` derives the label from the bounds, so a
// band cannot be given a label that disagrees with the range it filters on, and the
// "US$ first, comparator before the figure" convention holds for every band by
// construction (the audit found `US$ 5 M – 20 M` next to `> US$50M`).

/** Canonical band ids. These travel to the intake queue — treat as stable. */
export type TicketBandId =
  | "lt-250k"
  | "250k-1m"
  | "1m-5m"
  | "5m-10m"
  | "10m-25m"
  | "25m-50m"
  | "gt-50m";

export interface TicketBand {
  id: TicketBandId;
  /** Inclusive lower bound, USD. */
  min: number;
  /** Exclusive upper bound, USD. `Infinity` on the open top band. */
  max: number;
}

/**
 * The ladder, ascending and contiguous — every non-negative capex falls in
 * exactly one band. Cut points are chosen so no band swallows the catalog:
 * against the 337-pilot index the populated bands are 1 / 76 / 83 / 116 / 40 / 21.
 */
export const TICKET_BANDS: readonly TicketBand[] = [
  { id: "lt-250k", min: 0, max: 250_000 },
  { id: "250k-1m", min: 250_000, max: 1_000_000 },
  { id: "1m-5m", min: 1_000_000, max: 5_000_000 },
  { id: "5m-10m", min: 5_000_000, max: 10_000_000 },
  { id: "10m-25m", min: 10_000_000, max: 25_000_000 },
  { id: "25m-50m", min: 25_000_000, max: 50_000_000 },
  { id: "gt-50m", min: 50_000_000, max: Infinity },
];

export const TICKET_BAND_IDS: readonly TicketBandId[] = TICKET_BANDS.map((b) => b.id);

/** The band a capex falls in, or null when the figure is absent/not finite. */
export function bandOf(capexUsd: number | null | undefined): TicketBandId | null {
  if (capexUsd == null || !Number.isFinite(capexUsd) || capexUsd < 0) return null;
  const hit = TICKET_BANDS.find((b) => capexUsd >= b.min && capexUsd < b.max);
  return hit ? hit.id : null;
}

/** Filter predicate — the one place a capex is compared against a band. */
export function inBand(capexUsd: number | null | undefined, id: TicketBandId): boolean {
  return bandOf(capexUsd) === id;
}

/** Compact USD magnitude: 250_000 → "250k", 1_000_000 → "1M", 25_000_000 → "25M". */
function magnitude(n: number): string {
  if (n >= 1_000_000) return `${trim(n / 1_000_000)}M`;
  if (n >= 1_000) return `${trim(n / 1_000)}k`;
  return trim(n);
}

/** Unit suffix only — used to collapse "US$1M–5M" into "US$1–5M". */
function unit(n: number): string {
  return n >= 1_000_000 ? "M" : n >= 1_000 ? "k" : "";
}

function trim(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function scaled(n: number): string {
  return n >= 1_000_000 ? trim(n / 1_000_000) : n >= 1_000 ? trim(n / 1_000) : trim(n);
}

/**
 * Locale-independent label for a band: "< US$250k" · "US$250k–1M" · "US$10–25M"
 * · "≥ US$50M". The comparator always precedes the figure and the figure always
 * carries the US$ prefix; when both bounds share a magnitude suffix the range
 * carries it once.
 */
export function formatBand(id: TicketBandId): string {
  const b = TICKET_BANDS.find((x) => x.id === id);
  if (!b) return id;
  if (b.min <= 0) return `< US$${magnitude(b.max)}`;
  if (!Number.isFinite(b.max)) return `≥ US$${magnitude(b.min)}`;
  return unit(b.min) === unit(b.max)
    ? `US$${scaled(b.min)}–${scaled(b.max)}${unit(b.max)}`
    : `US$${magnitude(b.min)}–${magnitude(b.max)}`;
}

/** Minimal shape the catalog index and the pilot templates both satisfy. */
export interface CapexLike {
  capex_base_usd?: number | null;
}

/**
 * Pilots per band. The filter renders only the bands with a non-zero count, so
 * the pill row describes the corpus in front of the reader rather than a fixed
 * ladder that may have gone empty.
 */
export function ticketBandCounts<T extends CapexLike>(
  entries: readonly T[],
): Record<TicketBandId, number> {
  const out = Object.fromEntries(TICKET_BAND_IDS.map((id) => [id, 0])) as Record<TicketBandId, number>;
  for (const e of entries) {
    const id = bandOf(e.capex_base_usd);
    if (id) out[id]++;
  }
  return out;
}
