import type { ReactNode } from "react";
import { useLang } from "@/i18n/I18nProvider";
import { useBarGrow } from "@/components/colombia/shared/motion";

/**
 * The four presentational atoms the logistics surfaces share. Deliberately
 * local to the logistics surfaces: they are thin wrappers over the style-guide primitives
 * (kicker, hairline card, 9px stat label) and exist only so six panels on one
 * page stay literally identical rather than approximately identical.
 */

/** Locale-aware number. Never pin a locale — check-i18n fails the build over it. */
export function useNum() {
  const { lang } = useLang();
  return (value: number, digits = 0) =>
    new Intl.NumberFormat(lang, { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(value);
}

export function Section({
  kicker,
  title,
  note,
  children,
  id,
}: {
  kicker: string;
  title: string;
  note?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className="mt-10 border-t border-[var(--hairline)] pt-5">
      <div className="kicker text-[var(--ink-3)]">{kicker}</div>
      <h2 className="text-lg font-medium tracking-[-0.02em] text-[var(--ink)] mt-1">{title}</h2>
      {note && <p className="text-xs text-[var(--ink-2)] mt-1.5 max-w-[78ch] leading-relaxed">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Label / value pair, mono on both lines (STYLE_GUIDE §2 "Stat"). */
export function StatTile({
  label,
  value,
  sub,
  tone = "ink",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "ink" | "good" | "warn" | "bad";
}) {
  const color =
    tone === "good"
      ? "text-[var(--good)]"
      : tone === "warn"
        ? "text-[var(--warn)]"
        : tone === "bad"
          ? "text-[var(--bad)]"
          : "text-[var(--ink)]";
  return (
    <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-2.5 py-2">
      <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)] truncate">{label}</div>
      <div className={`font-mono text-sm tabular-nums mt-0.5 ${color}`}>{value}</div>
      {sub && <div className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums mt-0.5 truncate">{sub}</div>}
    </div>
  );
}

export function Pill({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={
        active
          ? "px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]"
          : "px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors"
      }
    >
      {children}
    </button>
  );
}

/** Magnitude bar — a value's share of a maximum, on the sequential ramp. */
export function MiniBar({ pct, tone = "seq" }: { pct: number; tone?: "seq" | "good" | "warn" | "bad" }) {
  const grow = useBarGrow(pct);
  const color =
    tone === "good"
      ? "var(--good)"
      : tone === "warn"
        ? "var(--warn)"
        : tone === "bad"
          ? "var(--bad)"
          : "var(--seq-9)";
  return (
    <div className="h-1 bg-[var(--hairline)] rounded-[2px] overflow-hidden" aria-hidden ref={grow.ref}>
      <div className={`h-full ${grow.className}`} style={{ ...grow.style, backgroundColor: color }} />
    </div>
  );
}
