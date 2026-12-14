import type { ZoneSeverity } from "@/types/colombia";
import { useT } from "@/i18n/I18nProvider";

/**
 * Five steps of the sequential ramp — severity is magnitude, not polarity, so
 * it rides `--seq-*` and never `--good`/`--bad` (STYLE_GUIDE §5). Spaced across
 * the 13-step scale so adjacent bins stay distinguishable at 6px.
 */
const SEQ: Record<ZoneSeverity, string> = {
  1: "var(--seq-3)",
  2: "var(--seq-5)",
  3: "var(--seq-8)",
  4: "var(--seq-11)",
  5: "var(--seq-13)",
};

/** Same ramp for map fills and legend swatches — one source of truth. */
export function severityColor(severity: ZoneSeverity): string {
  return SEQ[severity];
}

/**
 * SeverityDot — the 1-5 affectation level of a zone as a single dot.
 *
 * Color alone never carries meaning here: the dot always ships an accessible
 * label, and `withLabel` prints the level next to it for dense tables.
 */
export function SeverityDot({
  severity,
  withLabel = false,
  className,
}: {
  severity: ZoneSeverity;
  withLabel?: boolean;
  className?: string;
}) {
  const t = useT();
  const label = t(`colombia.severity.${severity}`);
  return (
    <span className={`inline-flex items-center gap-1.5 ${className ?? ""}`}>
      <span
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{ backgroundColor: SEQ[severity] }}
        role="img"
        aria-label={label}
      />
      {withLabel && (
        <span className="font-mono text-[10px] text-[var(--ink-2)]">{label}</span>
      )}
    </span>
  );
}
