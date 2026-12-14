import { Traced } from "@/components/Traced";
import { CiteRef } from "@/components/citations/CiteRef";
import type { PilotOutcomeLink } from "./PilotCard";

/**
 * Outcome-impact line — the indicator a pilot moves, from a cited baseline to a
 * horizon value, anchored on a named peer benchmark.
 *
 * Lives in its own module because BOTH the /pilotos catalogue card (PilotCard)
 * and the per-parameter micro-cards (PilotsForParam) render it. It previously
 * sat as a private function inside PilotsForParam, which is why PilotCard could
 * declare and document `outcome_link` while never rendering it.
 */
export function OutcomeImpactBlock({
  link,
  lang,
  t,
}: {
  link: PilotOutcomeLink;
  lang: "es" | "en" | "pt";
  t: (k: string, p?: Record<string, string | number>) => string;
}) {
  const indicatorLabel =
    (lang === "en" && link.indicator_label_en) ||
    (lang === "pt" && link.indicator_label_pt) ||
    link.indicator_label;
  const coverageCondition =
    (lang === "en" && link.coverage_condition_en) ||
    (lang === "pt" && link.coverage_condition_pt) ||
    link.coverage_condition;

  // Sign of delta_pct vs. desired direction → green/red.
  const isImprovement =
    (link.direction === "lower-is-better" && link.delta_pct < 0) ||
    (link.direction === "higher-is-better" && link.delta_pct > 0);
  const deltaClass = isImprovement ? "text-[var(--accent)]" : "text-bad";
  const deltaSign = link.delta_pct > 0 ? "+" : "";

  return (
    <div className="mt-2 mb-2.5 space-y-1">
      {/* MUEVE — indicator baseline → horizon */}
      <div className="text-[11px] leading-snug">
        <span className="kicker text-[var(--ink-3)] mr-1">
          {t("pilots.parampanel.outcome.moves")}
        </span>
        <span className="text-[var(--ink-2)]">{indicatorLabel}</span>{" "}
        <Traced
          cite={link.baseline_cite}
          display={
            <span className="text-[var(--ink)] font-mono">
              {fmtIndicatorValue(link.baseline_value, lang)}
            </span>
          }
        />
        <span className="text-[var(--ink-3)] mx-1">→</span>
        <span className={`font-mono ${deltaClass}`}>
          {fmtIndicatorValue(link.horizon_value, lang)}
        </span>{" "}
        <span className="text-[var(--ink-3)] font-mono text-[10px]">
          {link.baseline_unit}
        </span>{" "}
        <span className={`font-mono text-[10px] ${deltaClass}`}>
          ({deltaSign}
          {link.delta_pct.toFixed(1)}%)
        </span>
      </div>

      {/* HORIZONTE — year + coverage precondition */}
      <div className="text-[10px] leading-snug">
        <span className="kicker text-[var(--ink-3)] mr-1">
          {t("pilots.parampanel.outcome.horizon")}
        </span>
        <span className="text-[var(--ink)] font-mono">{link.horizon_year}</span>{" "}
        <span className="text-[var(--ink-3)]">·</span>{" "}
        <span className="text-[var(--ink-2)]">
          {t("pilots.parampanel.outcome.if")} {coverageCondition}
        </span>
      </div>

      {/* ANCLA — peer benchmark with cite chip */}
      <div className="text-[10px] leading-snug flex items-center gap-1.5 flex-wrap">
        <span className="kicker text-[var(--ink-3)]">
          {t("pilots.parampanel.outcome.anchor")}
        </span>
        <span className="text-[var(--ink-2)]" onClick={(e) => e.stopPropagation()}>
          <CiteRef id={link.benchmark_cite}>{link.benchmark_label}</CiteRef>
        </span>
      </div>
    </div>
  );
}

/**
 * Format an indicator value in the reader's language (es 12.1 → "12,1",
 * en → "12.1", pt → "12,1").
 */
function fmtIndicatorValue(n: number, lang: "es" | "en" | "pt"): string {
  if (!Number.isFinite(n)) return "—";
  // @traced-axis values come paired with their cite via <Traced/>
  return n.toLocaleString(lang, { maximumFractionDigits: 2 });
}
