import { useEffect, useState, type ReactNode } from "react";
import type { Lang } from "@/i18n/I18nProvider";
import { useBarGrow } from "@/components/colombia/shared/motion";

/**
 * The handful of shapes this surface repeats. Kept local to the fondo folder —
 * they are not platform primitives, they are this page's rhythm (STYLE_GUIDE §2:
 * hairline borders carry structure, 2px radius, kicker on every section head).
 */

/** UI language → BCP-47 locale for timestamps. Never a pinned literal at a call site. */
export const DATE_LOCALE: Record<Lang, string> = { es: "es", en: "en-US", pt: "pt-BR" };

export function Section({
  kicker,
  title,
  note,
  actions,
  children,
  id,
}: {
  kicker: string;
  title: string;
  note?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className="mt-10 border-t border-[var(--hairline)] pt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="kicker">{kicker}</div>
          <h2 className="mt-1 text-lg text-[var(--ink)] tracking-[-0.02em]">{title}</h2>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {note && <p className="mt-2 max-w-[68ch] text-xs leading-relaxed text-[var(--ink-2)]">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Label / value pair, both mono, label 9px ink-3 uppercase (STYLE_GUIDE §2 Stat). */
export function StatTile({
  label,
  children,
  note,
  primary = false,
}: {
  label: string;
  children: ReactNode;
  note?: ReactNode;
  primary?: boolean;
}) {
  return (
    <div
      className={`border border-[var(--hairline)] rounded-[2px] px-4 py-3 ${primary ? "bg-[var(--paper-2)]" : "bg-[var(--paper)]"}`}
    >
      <div className="font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]">{label}</div>
      <div className="mt-1.5">{children}</div>
      {note && <div className="mt-1 font-mono text-[9px] text-[var(--ink-3)]">{note}</div>}
    </div>
  );
}

export function Pill({
  active = false,
  onClick,
  title,
  children,
}: {
  active?: boolean;
  onClick?: () => void;
  title?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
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

/**
 * A quiet chip that states one fact. Not interactive.
 *
 * The tone is the only thing that moves: when the reader verifies the chain,
 * «pesos expuestos» goes from neutral to `--good` over one 240ms state beat.
 * No pulse, no flash — the claim is now checked, and that is all it says.
 */
export function Chip({ children, tone }: { children: ReactNode; tone?: "good" | "warn" | "bad" }) {
  const color =
    tone === "good"
      ? "text-[var(--good)] border-[var(--good)]/40"
      : tone === "warn"
        ? "text-[var(--warn)] border-[var(--warn)]/40"
        : tone === "bad"
          ? "text-[var(--bad)] border-[var(--bad)]/40"
          : "text-[var(--ink-2)] border-[var(--hairline)]";
  return (
    <span
      className={`inline-flex items-center gap-1.5 border ${color} rounded-[2px] px-2 py-0.5 font-mono text-[10px] transition-colors duration-[240ms] ease-[cubic-bezier(0.4,0,0.2,1)]`}
    >
      {children}
    </span>
  );
}

/**
 * Copy-to-clipboard with its own confirmation state.
 *
 * A hash the reader cannot lift off the screen is decoration, so every hash on
 * this page is one click from the clipboard.
 */
export function CopyButton({
  value,
  label,
  copiedLabel,
  className,
}: {
  value: string;
  label: string;
  copiedLabel: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(id);
  }, [copied]);
  return (
    <button
      type="button"
      onClick={async (event) => {
        event.stopPropagation();
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}
      className={`font-mono text-[10px] border border-[var(--hairline)] rounded-[2px] px-1.5 py-0.5 transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] ${copied ? "text-[var(--good)] border-[var(--good)]/40" : "text-[var(--ink-3)]"} ${className ?? ""}`}
    >
      {copied ? copiedLabel : label}
    </button>
  );
}

/** 4px magnitude bar. Value bars ride a --seq step; status bars pass an explicit tone. */
export function Bar({ pct, tone = "accent" }: { pct: number; tone?: "accent" | "good" | "warn" | "seq" }) {
  const grow = useBarGrow(pct);
  const fill =
    tone === "good"
      ? "var(--good)"
      : tone === "warn"
        ? "var(--warn)"
        : tone === "seq"
          ? "var(--seq-9)"
          : "var(--accent)";
  return (
    <div className="h-1 w-full bg-[var(--hairline)] rounded-[2px]" role="presentation" ref={grow.ref}>
      <div
        className={`h-1 rounded-[2px] ${grow.className}`}
        style={{ ...grow.style, backgroundColor: fill, opacity: tone === "accent" ? 0.6 : 1 }}
      />
    </div>
  );
}

/**
 * A link to a route owned by another Colombia surface.
 *
 * Deliberately a plain anchor rather than a router `<Link>`: those routes are
 * registered by their own aggregator, outside this module's typed route tree,
 * so a typed `to=` would not compile here and an `as never` cast would only
 * hide that. An href navigates correctly and degrades to the 404 screen if the
 * route is ever removed — which is the honest state.
 */
export function CrossStreamLink({
  to,
  className,
  children,
}: {
  to: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a href={to} className={className}>
      {children}
    </a>
  );
}

/** Series color for a categorical slot, folded at 8 (STYLE_GUIDE §5). */
export function seriesColor(index: number): string {
  return `var(--series-${(index % 8) + 1})`;
}
