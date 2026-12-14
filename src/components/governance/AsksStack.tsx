/**
 * Pila de asks concretos al cierre del spine institucional.
 * 4 asks (heads of state / multilaterales / labs+funders / público).
 */

import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useT } from "@/i18n/I18nProvider";
import type { AsksBundle, Ask } from "./types";

const ASK_ACCENT: Record<Ask["id"], string> = {
  "head-of-state": "var(--accent)",
  multilateral: "var(--accent)",
  "lab-funder": "var(--accent)",
  public: "var(--ink-2)",
};

interface AsksStackProps {
  className?: string;
}

export function AsksStack({ className = "" }: AsksStackProps) {
  const t = useT();
  const [bundle, setBundle] = useState<AsksBundle | null>(null);
  const [open, setOpen] = useState<Ask["id"] | null>("head-of-state");

  useEffect(() => {
    void fetch("/data/governance/asks.json")
      .then((r) => r.json())
      .then(setBundle)
      .catch(() => setBundle(null));
  }, []);

  if (!bundle) {
    return (
      <div
        className={`bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6 ${className}`}
      >
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {t("components-governance-AsksStack.loading")}
        </p>
      </div>
    );
  }

  return (
    <section
      className={`bg-[var(--paper)] border border-[var(--accent)]/40 rounded-[2px] p-6 ${className}`}
    >
      <header className="flex items-baseline justify-between mb-4 flex-wrap gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--accent)]">
          {t("components-governance-AsksStack.eyebrow")}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {t("components-governance-AsksStack.stacks_count", { count: bundle.asks.length })}
        </span>
      </header>

      <h3 className="text-[20px] leading-tight text-[var(--ink)] mb-2">
        {t("components-governance-AsksStack.title")}
      </h3>
      <p className="text-[13px] leading-6 text-[var(--ink-2)] mb-5 max-w-3xl">
        {t("components-governance-AsksStack.intro")}
      </p>

      <div className="space-y-2">
        {bundle.asks.map((ask) => (
          <AskAccordion
            key={ask.id}
            ask={ask}
            open={open === ask.id}
            onToggle={() => setOpen(open === ask.id ? null : ask.id)}
            accent={ASK_ACCENT[ask.id]}
          />
        ))}
      </div>
    </section>
  );
}

function AskAccordion({
  ask,
  open,
  onToggle,
  accent,
}: {
  ask: Ask;
  open: boolean;
  onToggle: () => void;
  accent: string;
}) {
  const t = useT();
  const deadline = new Date(ask.deadline);
  const today = new Date();
  const daysLeft = Math.round((deadline.getTime() - today.getTime()) / 86400000);

  return (
    <article className="border border-[var(--hairline)] rounded-[2px] bg-[var(--bg)]">
      <button
        type="button"
        onClick={onToggle}
        className="tap-bounce w-full text-left px-4 py-3 flex items-start justify-between gap-4 hover:bg-[var(--paper-2)]/40 transition-colors"
      >
        <div className="flex-1">
          <div className="flex items-baseline gap-3 mb-1.5 flex-wrap">
            <span
              className="font-mono text-[10px] uppercase tracking-[0.18em]"
              style={{ color: accent }}
            >
              {ask.id}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
              {t("components-governance-AsksStack.audience_label", { audience: ask.audience })}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--warn)]">
              {t("components-governance-AsksStack.deadline_prefix", { date: ask.deadline })} ·{" "}
              {daysLeft > 0
                ? t("components-governance-AsksStack.days_remaining", { days: daysLeft })
                : t("components-governance-AsksStack.expired")}
            </span>
          </div>
          <h4 className="text-[15px] leading-snug text-[var(--ink)]">{ask.headline}</h4>
        </div>
        <span className="font-mono text-[12px] text-[var(--ink-3)] flex-shrink-0 mt-1">
          {open ? "−" : "+"}
        </span>
      </button>

      {open && (
        <div className="px-4 pb-4 pt-1 border-t border-[var(--hairline)] space-y-3">
          <p className="text-[13px] leading-6 text-[var(--ink-2)]">{ask.ask_text}</p>

          {ask.downstream_unlocks?.length > 0 && (
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)] mb-1">
                {t("components-governance-AsksStack.unlocks_label")}
              </div>
              <ul className="text-[12px] leading-6 text-[var(--ink-2)] space-y-0.5">
                {ask.downstream_unlocks.map((u, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="text-[var(--accent)] font-mono">→</span>
                    <span>{u}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {ask.named_targets && ask.named_targets.length > 0 && (
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)] mb-1">
                {t("components-governance-AsksStack.named_targets_label")}
              </div>
              <ul className="text-[12px] leading-6 text-[var(--ink-2)] space-y-0.5">
                {ask.named_targets.map((t, i) => (
                  <li key={i} className="flex gap-3 flex-wrap">
                    {t.persona_id ? (
                      <Link
                        to="/personas/$id"
                        params={{ id: t.persona_id }}
                        className="text-[var(--ink)] hover:text-[var(--accent)] underline decoration-[var(--ink-3)]"
                      >
                        {t.persona_id}
                      </Link>
                    ) : (
                      <span className="text-[var(--ink)]">{t.agency}</span>
                    )}
                    {t.iso3 && (
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                        {t.iso3}
                      </span>
                    )}
                    {t.ventana && <span className="text-[var(--ink-3)]">· {t.ventana}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {ask.objection_anticipated && (
            <div className="grid sm:grid-cols-2 gap-3 border-t border-[var(--hairline)] pt-3">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--bad)] mb-1">
                  {t("components-governance-AsksStack.objection_label")}
                </div>
                <p className="text-[12px] leading-6 text-[var(--ink-2)] italic">
                  {ask.objection_anticipated}
                </p>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)] mb-1">
                  {t("components-governance-AsksStack.rebuttal_label")}
                </div>
                <p className="text-[12px] leading-6 text-[var(--ink-2)]">{ask.rebuttal}</p>
              </div>
            </div>
          )}

          {ask.next_step_artifact && (
            <p className="text-[11px] text-[var(--ink-3)] font-mono">
              {t("components-governance-AsksStack.next_artifact_label")}{" "}
              <code className="text-[var(--ink-2)]">{ask.next_step_artifact}</code>
            </p>
          )}

          {ask.moderation_note && (
            <p className="text-[11px] text-[var(--ink-3)] italic">{ask.moderation_note}</p>
          )}
        </div>
      )}
    </article>
  );
}
