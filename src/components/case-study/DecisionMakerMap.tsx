import type { DecisionMakerNode } from "@/types/case-study";
import { useT } from "@/i18n/I18nProvider";

const LEVERAGE_TONE: Record<DecisionMakerNode["leverage"], string> = {
  high: "border-[var(--accent)] text-[var(--accent)]",
  medium: "border-[var(--warn)] text-[var(--warn)]",
  low: "border-[var(--hairline)] text-[var(--ink-3)]",
};

export function DecisionMakerMap({ nodes }: { nodes: DecisionMakerNode[] }) {
  const t = useT();
  if (!nodes.length) return null;
  const leverageLabel: Record<DecisionMakerNode["leverage"], string> = {
    high: t("components-case-study-DecisionMakerMap.leverage_high"),
    medium: t("components-case-study-DecisionMakerMap.leverage_medium"),
    low: t("components-case-study-DecisionMakerMap.leverage_low"),
  };
  return (
    <div className="border border-[var(--hairline)] bg-[var(--paper)] p-4">
      <div className="kicker text-[var(--ink-3)] mb-3">{t("components-case-study-DecisionMakerMap.kicker")}</div>
      <ul className="space-y-2">
        {nodes.map((n, i) => (
          <li key={i} className="flex items-baseline gap-3 text-sm">
            <span className={`font-mono text-[10px] px-1.5 py-0.5 border ${LEVERAGE_TONE[n.leverage]}`}>
              {leverageLabel[n.leverage]}
            </span>
            <div className="flex-1">
              <div className="text-[var(--ink)]">
                {n.role}
                {n.who ? <span className="text-[var(--ink-3)]"> · {n.who}</span> : null}
              </div>
              {n.note && <div className="text-xs text-[var(--ink-2)] mt-0.5">{n.note}</div>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
