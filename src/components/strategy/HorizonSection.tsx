import { Link } from "@tanstack/react-router";
import { useT, useLang } from "@/i18n/I18nProvider";
import type { StrategyHorizon } from "@/lib/strategy";
import { pilotName, usd, bankabilityColor, ParamChip, Dot, CiteChips } from "./shared";

/**
 * HorizonSection — one delivery horizon (H1 2026–27 / H2 2028–30 / H3 2031–35).
 *
 * Lists the matched pilots bucketed into this horizon as canonical list-rows,
 * each linking to its pilot detail, with a localized name, a primary-parameter
 * chip, capex (mono), readiness, and a bankability status dot. The horizon's
 * aggregate capex/opex sums the pilot figures the lib already returned.
 *
 * EVIDENCE DISCIPLINE: the horizon framing is a SEQUENCING of existing cited
 * pilots by their own time_to_first_impact / readiness — not a forecast. The
 * capex/opex aggregates are pure sums of each pilot's own cited economics; the
 * pilot citation_ids are surfaced as chips so the figures stay traceable.
 */

const HORIZON_KEY: Record<string, string> = {
  H1: "estrategia.horizon.h1",
  H2: "estrategia.horizon.h2",
  H3: "estrategia.horizon.h3",
};

export function HorizonSection({ horizon }: { horizon: StrategyHorizon }) {
  const t = useT();
  const { lang } = useLang();

  const allCitations = horizon.pilots.flatMap((p) => p.citations);

  return (
    <section>
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="kicker text-[var(--accent)]">{horizon.id}</span>
          <span className="kicker text-[var(--ink-3)] truncate">
            {t(HORIZON_KEY[horizon.id] ?? "")} · {horizon.label}
          </span>
        </div>
        <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">
          {t("estrategia.horizon.count", { n: horizon.pilots.length })}
        </span>
      </div>

      {horizon.pilots.length === 0 ? (
        <p className="text-[12px] text-[var(--ink-3)] border border-dashed border-[var(--hairline)] rounded-[2px] px-2.5 py-2">
          {t("estrategia.horizon.empty")}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-1.5">
          {horizon.pilots.map((p) => (
            <Link
              key={p.slug}
              to="/pilotos/$slug"
              params={{ slug: p.slug }}
              className="text-left border border-[var(--hairline)] hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors px-2.5 py-2 rounded-[2px] group"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors truncate">
                  {pilotName(p, lang)}
                </span>
                <span className="font-mono text-[11px] text-[var(--ink-2)] shrink-0">{usd(p.capexUsd)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 mt-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  {p.parameter_primary && <ParamChip slug={p.parameter_primary} lang={lang} />}
                  {p.readiness && (
                    <span className="font-mono text-[10px] text-[var(--ink-3)]">{p.readiness}</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Dot
                    color={bankabilityColor(p.bankabilityGreen, p.bankabilityTotal)}
                    title={t("estrategia.horizon.bankability_title", {
                      green: p.bankabilityGreen,
                      total: p.bankabilityTotal,
                    })}
                  />
                  <span className="font-mono text-[10px] text-[var(--ink-3)]">
                    {p.bankabilityGreen}/{p.bankabilityTotal}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--ink-3)] group-hover:text-[var(--accent)] transition-colors">→</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* Horizon aggregate — pure sum of the pilot economics above. */}
      {horizon.pilots.length > 0 && (
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 mt-2 px-0.5">
          <span className="font-mono text-[10px] text-[var(--ink-3)]">
            {t("estrategia.horizon.capex")}{" "}
            <span className="text-[var(--ink-2)]">{usd(horizon.capexUsd)}</span>
          </span>
          <span className="font-mono text-[10px] text-[var(--ink-3)]">
            {t("estrategia.horizon.opex")}{" "}
            <span className="text-[var(--ink-2)]">{usd(horizon.opexUsdYr)}/yr</span>
          </span>
        </div>
      )}

      {allCitations.length > 0 && (
        <div className="mt-1.5 px-0.5">
          <CiteChips ids={allCitations} label={t("estrategia.sources")} />
        </div>
      )}
    </section>
  );
}
