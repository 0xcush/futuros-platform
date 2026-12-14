import type { ReactNode } from "react";

/**
 * SectionHeader — consistent section divider used across the country pane.
 *
 * Layout: kicker (mono 10px, accent) + title (base, ink) + optional right slot
 * + bottom hairline. Spacing below the hairline is controlled by the parent
 * (sections themselves stack with 1.5× rhythm in the overview shell).
 */
export function SectionHeader({
  kicker,
  title,
  right,
  id,
}: {
  kicker: string;
  title: string;
  right?: ReactNode;
  id?: string;
}) {
  return (
    <header
      id={id}
      className="flex items-baseline justify-between gap-3 pb-2 mb-3 border-b border-[var(--hairline)]"
    >
      <div className="flex items-baseline gap-3 min-w-0">
        <span
          className="font-mono text-[10px] leading-none tracking-[0.22em] uppercase text-[var(--accent)] shrink-0"
        >
          {kicker}
        </span>
        <h3 className="text-base text-[var(--ink)] tracking-tight font-medium truncate">
          {title}
        </h3>
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </header>
  );
}
