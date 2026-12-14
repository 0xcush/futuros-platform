interface TransparencyStatProps {
  label: string;
  value: string;
  hint?: string;
  trend?: "up" | "down" | "flat";
  trendValue?: string;
}

export function TransparencyStat({ label, value, hint, trend, trendValue }: TransparencyStatProps) {
  const trendColor =
    trend === "up"
      ? "text-[var(--accent)]"
      : trend === "down"
        ? "text-[var(--bad)]"
        : "text-[var(--ink-3)]";
  const arrow = trend === "up" ? "▲" : trend === "down" ? "▼" : "·";
  return (
    <article className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
      <header className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)] mb-2">
        {label}
      </header>
      <div className="flex items-baseline gap-2">
        <span className="text-[28px] tabular-nums font-medium text-[var(--ink)] tracking-tight">
          {value}
        </span>
        {trendValue && (
          <span className={`font-mono text-[11px] tracking-wider ${trendColor}`}>
            {arrow} {trendValue}
          </span>
        )}
      </div>
      {hint && (
        <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mt-2">{hint}</p>
      )}
    </article>
  );
}
