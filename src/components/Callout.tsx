import type { ReactNode } from "react";

interface CalloutProps {
  kind?: "info" | "warn" | "ok";
  label?: string;
  children: ReactNode;
}

export function Callout({ kind = "info", label, children }: CalloutProps) {
  const accent =
    kind === "warn"
      ? "border-l-[var(--warn)] text-[var(--warn)]"
      : kind === "ok"
        ? "border-l-[var(--accent)] text-[var(--accent)]"
        : "border-l-[var(--ink-2)] text-[var(--ink-2)]";
  return (
    <div className={`border-l-2 ${accent} pl-3 py-2 bg-[var(--paper-2)]/40`}>
      {label && <div className="kicker mb-1">{label}</div>}
      <div className="text-[var(--ink)] text-sm leading-relaxed">{children}</div>
    </div>
  );
}
