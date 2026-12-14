import { useMemo, type ReactNode } from "react";
import { useLang } from "@/i18n/I18nProvider";
import { useBarGrow } from "@/components/colombia/shared/motion";

/**
 * The three presentational atoms both person surfaces need.
 *
 * They live under `personas/` rather than a third directory because this
 * surface owns exactly two component folders and a shared one would sit outside
 * its folder; `albergues/` imports them from here. All three are pure
 * STYLE_GUIDE primitives — 9px mono uppercase label over a mono value, a tinted
 * filter pill, a 4px magnitude bar — and none of them decide anything.
 */

/**
 * Re-exported from the shared module, where it moved: seven Colombia
 * surfaces need it, not just the two here.
 */
export { useRegisterColombiaCitations } from "@/components/colombia/shared/useColombiaData";

/**
 * Thousands separators in the reader's language.
 *
 * A pinned locale is a build error here (`scripts/check-i18n.mjs`), and rightly:
 * "8.950" and "8,950" are different numbers to different readers, and this
 * platform ships all three languages on the same page.
 */
export function useNum(): (n: number) => string {
  const { lang } = useLang();
  return useMemo(() => {
    const fmt = new Intl.NumberFormat(lang);
    return (n: number) => fmt.format(n);
  }, [lang]);
}

/**
 * A stat tile.
 *
 * `tone` binds to the platform's status tokens, never to the accent: on these
 * two surfaces a colored number means a shelter is over capacity or a case is
 * still open, which is data status, not brand (STYLE_GUIDE §1). `primary`
 * enlarges the value for the one figure a surface is actually about.
 */
export function StatTile({
  label,
  value,
  sub,
  tone = "neutral",
  primary = false,
  children,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "neutral" | "good" | "warn" | "bad" | "muted";
  primary?: boolean;
  children?: ReactNode;
}) {
  const color =
    tone === "good"
      ? "text-[var(--good)]"
      : tone === "warn"
        ? "text-[var(--warn)]"
        : tone === "bad"
          ? "text-[var(--bad)]"
          : tone === "muted"
            ? "text-[var(--ink-3)]"
            : "text-[var(--ink)]";
  return (
    <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-3 bg-[var(--paper)]">
      <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">{label}</div>
      <div className={`font-mono tabular-nums mt-1 ${primary ? "text-xl" : "text-sm"} ${color}`}>
        {value}
      </div>
      {sub && <div className="font-mono text-[10px] text-[var(--ink-3)] mt-0.5">{sub}</div>}
      {children}
    </div>
  );
}

/** Filter chip — tinted when active, never filled (STYLE_GUIDE anti-pattern 2). */
export function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-2 py-0.5 text-[11px] font-mono rounded-[2px] border transition-colors ${
        active
          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]"
          : "border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)]"
      }`}
    >
      {children}
    </button>
  );
}

/**
 * A 4px magnitude bar.
 *
 * Clamps the fill at 100% but keeps the track visible underneath, so a shelter
 * at 112% reads as full-and-red rather than as a bar that silently overflows
 * its container and loses the overflow.
 */
export function Bar({
  pct,
  tone = "neutral",
  className,
}: {
  pct: number;
  tone?: "neutral" | "good" | "warn" | "bad";
  className?: string;
}) {
  const bg =
    tone === "good"
      ? "var(--good)"
      : tone === "warn"
        ? "var(--warn)"
        : tone === "bad"
          ? "var(--bad)"
          : "var(--seq-9)";
  // Fills to its level once, when first read. Occupancy is the one figure a
  // shelter coordinator scans for, and a bar that arrives at its width reads
  // as a level rather than as a decoration.
  const grow = useBarGrow(pct);
  return (
    <div
      className={`h-1 bg-[var(--hairline)] rounded-[2px] overflow-hidden ${className ?? ""}`}
      ref={grow.ref}
    >
      <div className={`h-full ${grow.className}`} style={{ ...grow.style, backgroundColor: bg }} />
    </div>
  );
}
