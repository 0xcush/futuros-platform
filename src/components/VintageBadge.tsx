import { useT } from "@/i18n/I18nProvider";
import { STALE_AFTER_YEARS, isStale, vintageOf, type DatedCell } from "@/lib/vintage";

/**
 * VintageBadge — the as-of year of a published figure.
 *
 * The 2026-08 review found headline figures published with no date at all: the
 * atlas strip showed Ecuador's R&D intensity (a 2014 observation) beside 2025
 * GDP, and the reader had no way to tell them apart. Every surface that prints
 * a number now prints the year that number belongs to, amber past the platform
 * rule of `STALE_AFTER_YEARS` (see src/lib/vintage.ts).
 *
 * A cell with no resolvable year renders nothing: "undated" is a different
 * defect from "old", and claiming staleness we cannot substantiate would be as
 * dishonest as hiding it.
 */
export function VintageBadge({
  cell,
  className = "",
}: {
  cell: DatedCell | null | undefined;
  className?: string;
}) {
  const t = useT();
  const year = vintageOf(cell);
  if (year == null) return null;

  const stale = isStale(year);
  return (
    <span
      className={`font-mono tabular-nums leading-none ${className}`}
      style={stale ? { color: "var(--amber)" } : undefined}
      title={
        stale
          ? t("atlas_ui.headline.as_of_stale", { year, years: STALE_AFTER_YEARS })
          : t("atlas_ui.headline.as_of", { year })
      }
    >
      {year}
    </span>
  );
}
