import { haptic } from "@/lib/haptics";
import { useT } from "@/i18n/I18nProvider";
import { useCivic } from "@/auth/useCivic";
import type { Vote } from "./types";

interface VoteAffordanceProps {
  proposalId: string;
}

const OPTIONS: { v: Vote; labelKey: string; tone: string; bg: string; border: string }[] = [
  { v: "support", labelKey: "option_support", tone: "text-[var(--accent-2)]", bg: "bg-[var(--accent-soft)]", border: "border-[var(--accent)]/40" },
  { v: "concern", labelKey: "option_concern", tone: "text-[var(--warn)]", bg: "bg-[var(--warn-soft)]", border: "border-[var(--warn)]/40" },
  { v: "oppose", labelKey: "option_oppose", tone: "text-[var(--bad)]", bg: "bg-[var(--bad-soft)]", border: "border-[var(--bad)]/40" },
];

export function VoteAffordance({ proposalId }: VoteAffordanceProps) {
  const t = useT();
  const { data, write, revoke } = useCivic("vote", `proposal:${proposalId}`);
  const current = (data?.mine?.payload.value as Vote | undefined) ?? null;
  const counts = data?.counts ?? { support: 0, concern: 0, oppose: 0 };

  function pick(v: Vote) {
    if (current === v) {
      haptic.tick();
      if (data?.mine) void revoke(data.mine.id);
      return;
    }
    haptic.bump();
    void write({ value: v });
  }

  return (
    <section
      className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4"
      aria-label={t("components-governance-VoteAffordance.section_aria_label")}
    >
      <header className="flex items-center justify-between mb-3">
        <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
          {t("components-governance-VoteAffordance.heading")}
        </h3>
        <span className="font-mono text-[10px] tracking-wider text-[var(--ink-3)]">
          {t("components-governance-VoteAffordance.identified_note")}
        </span>
      </header>
      <div className="grid grid-cols-3 gap-2">
        {OPTIONS.map((o) => {
          const active = current === o.v;
          return (
            <button
              key={o.v}
              onClick={() => pick(o.v)}
              aria-pressed={active}
              className={`tap-bounce min-h-[44px] px-3 py-2 rounded-[2px] font-mono text-[11px] uppercase tracking-wider transition-colors border ${
                active
                  ? `${o.bg} ${o.border} ${o.tone}`
                  : "bg-transparent border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink)] hover:border-[var(--ink-3)]/40"
              }`}
            >
              {active ? "● " : ""}
              {t(`components-governance-VoteAffordance.${o.labelKey}`)}
              <span className="ml-1 opacity-70">{counts[o.v]}</span>
            </button>
          );
        })}
      </div>
      <p className="font-mono text-[10px] tracking-wider text-[var(--ink-3)] mt-3">
        {t("components-governance-VoteAffordance.retract_hint")}
      </p>
      <p className="text-[12px] text-[var(--ink-2)] leading-relaxed mt-2">
        {t("components-governance-VoteAffordance.non_binding_note")}
      </p>
    </section>
  );
}
