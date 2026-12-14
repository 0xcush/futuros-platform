import { useT } from "@/i18n/I18nProvider";

interface ReplicabilityScoreProps {
  score: 1 | 2 | 3 | 4 | 5;
  rationale: string;
  compact?: boolean;
}

export function ReplicabilityScore({ score, rationale, compact = false }: ReplicabilityScoreProps) {
  const t = useT();
  const dots = [1, 2, 3, 4, 5];
  return (
    <div className="border border-[var(--hairline)] bg-[var(--paper-2)] p-3">
      <div className="flex items-baseline justify-between gap-3">
        <div className="kicker text-[var(--ink-3)]">
          {t("components-case-study.replicability_kicker")}
        </div>
        <div
          className="flex items-center gap-1"
          aria-label={t("components-case-study.replicability_aria", { score })}
        >
          {dots.map((d) => (
            <span
              key={d}
              className={`inline-block w-2 h-2 rounded-full ${
                d <= score ? "bg-[var(--accent)]" : "bg-[var(--hairline)]"
              }`}
            />
          ))}
          <span className="font-mono text-xs text-[var(--ink-2)] ml-1">{score}/5</span>
        </div>
      </div>
      {!compact && (
        <p className="mt-2 text-sm leading-relaxed text-[var(--ink-2)]">{rationale}</p>
      )}
    </div>
  );
}
