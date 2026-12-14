import { useT } from "@/i18n/I18nProvider";
import { useSourceTrace } from "./SourceTrace";
import { sourceFor, extractYear } from "../lib/source-registry";
import { isStale, vintageStatus } from "../lib/vintage";
import type { Coverage } from "../lib/state-adm1";

/**
 * Provenance chips for the subnational (ADM1) sections.
 *
 * The whole point of this file is that a reader can tell, at a glance and
 * without opening anything, which of the three things they are looking at:
 *
 *   CitedChip           — a real measurement. Blue (`--cite`), the same token
 *                         the citation layer uses for in-corpus figures. Shows
 *                         the publisher and the AS-OF YEAR; the year turns
 *                         amber past the platform's two-year rule
 *                         (src/lib/vintage.ts). `·reg` marks a measurement
 *                         published at a coarser geography and shared across
 *                         its units.
 *   ModeledEstimateChip — a number derived from the national value, not
 *                         observed here. Gold (`--gold`), the token P13 shipped
 *                         for "unverified", so the state view and the chat
 *                         legend say the same thing with the same colour.
 *   NoDataChip          — no subnational figure exists at all. Neutral and
 *                         dashed. A declared gap is worth more than an invented
 *                         number, and it must not look like an estimate.
 */

/** As-of year pill. Amber past the two-year rule; a dash when undated. */
function VintageYear({ year }: { year: number | null }) {
  const t = useT();
  const status = vintageStatus(year);
  const stale = isStale(year);
  return (
    <span
      className="px-1 rounded-[2px] border tabular-nums"
      style={{
        color: stale ? "var(--warn)" : "inherit",
        borderColor: stale ? "color-mix(in srgb, var(--warn) 45%, transparent)" : "color-mix(in srgb, currentColor 28%, transparent)",
        background: stale ? "color-mix(in srgb, var(--warn) 10%, transparent)" : "transparent",
      }}
      title={
        status === "unknown"
          ? t("components-StateScoreChips.vintage_unknown")
          : stale
            ? t("components-StateScoreChips.vintage_stale")
            : undefined
      }
    >
      {year ?? "s/f"}
    </span>
  );
}

export function CitedChip({
  cite,
  valueText,
  unit,
  geography,
  label,
  tooltip,
  coverage,
  vintageYear,
}: {
  cite: string;
  valueText: string;
  unit?: string;
  geography?: string;
  label?: string;
  tooltip?: string;
  coverage?: Coverage;
  /** Explicit as-of year from the cell. Falls back to the year in the id. */
  vintageYear?: number | null;
}) {
  const t = useT();
  const trace = useSourceTrace();
  const meta = sourceFor(cite);
  const idYear = extractYear(cite);
  const year = vintageYear ?? idYear ?? null;
  // "partial" = a real measurement at a coarser geography (a GDL macro-region
  // shared across its departments). Surface it as "·reg" so a shared regional
  // value is never read as a unit-specific one.
  const isRegional = coverage === "partial";
  const regionalSuffix = isRegional ? ` · ${t("components-StateScoreChips.regional_value")}` : "";
  const staleSuffix = isStale(year) ? ` · ${t("components-StateScoreChips.vintage_stale")}` : "";
  return (
    <button
      type="button"
      title={tooltip || `${meta.full}${year ? ` · ${year}` : ""}${regionalSuffix}${staleSuffix}`}
      aria-label={`${t("components-StateScoreChips.source")}: ${meta.full}${year ? ` (${year})` : ""}${regionalSuffix}${staleSuffix}`}
      onClick={(e) => {
        e.stopPropagation();
        trace.open({ value: valueText, unit, geography, citationId: cite, year: year ?? idYear, label });
      }}
      className="inline-flex items-center self-start gap-1 font-mono text-[9px] tracking-[0.08em] uppercase rounded-[2px] px-1.5 py-[1px] whitespace-nowrap cursor-pointer hover:underline focus:outline-none"
      style={{
        color: "var(--cite)",
        background: "color-mix(in srgb, var(--cite) 10%, transparent)",
        border: "1px solid color-mix(in srgb, var(--cite) 30%, transparent)",
      }}
    >
      {meta.acronym}
      {isRegional ? <span className="opacity-70">·reg</span> : null}
      <VintageYear year={year} />
    </button>
  );
}

/**
 * A figure derived from the national anchor. Gold = unverified, matching the
 * citation layer's in-corpus/out-of-corpus key. `anchorYear` is the vintage of
 * the NATIONAL figure it was derived from, not of any subnational observation,
 * and the chip says as much in its tooltip.
 */
export function ModeledEstimateChip({
  label,
  tooltip,
  anchorYear,
}: {
  label: string;
  tooltip: string;
  anchorYear?: number | null;
}) {
  const t = useT();
  return (
    <span
      title={anchorYear ? `${tooltip} · ${t("components-StateScoreChips.anchor_year", { year: String(anchorYear) })}` : tooltip}
      aria-label={anchorYear ? `${tooltip} · ${t("components-StateScoreChips.anchor_year", { year: String(anchorYear) })}` : tooltip}
      className="inline-flex items-center self-start gap-1 font-mono text-[9px] tracking-[0.08em] uppercase rounded-[2px] px-1.5 py-[1px] whitespace-nowrap cursor-help"
      style={{
        color: "var(--gold)",
        background: "var(--gold-soft)",
        border: "1px solid color-mix(in srgb, var(--gold-line) 45%, transparent)",
      }}
    >
      {label}
      {anchorYear ? <span className="opacity-70 tabular-nums">·{anchorYear}</span> : null}
    </span>
  );
}

/** No subnational figure exists for this eje. Declared, not estimated. */
export function NoDataChip({ label, tooltip }: { label: string; tooltip: string }) {
  return (
    <span
      title={tooltip}
      aria-label={tooltip}
      className="inline-flex items-center self-start font-mono text-[9px] tracking-[0.08em] uppercase rounded-[2px] px-1.5 py-[1px] whitespace-nowrap cursor-help"
      style={{
        color: "var(--ink-3)",
        background: "transparent",
        border: "1px dashed var(--hairline)",
      }}
    >
      {label}
    </span>
  );
}
