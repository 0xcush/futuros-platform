import { useT } from "@/i18n/I18nProvider";

interface PositionPairProps {
  position: string;
  counter: string;
}

export function PositionPair({ position, counter }: PositionPairProps) {
  const t = useT();
  return (
    <section
      className="grid md:grid-cols-2 gap-4"
      aria-label={t("components-governance-PositionPair.section_aria")}
    >
      <article className="bg-[var(--paper)] border border-[var(--accent)]/30 rounded-[2px] p-5">
        <header className="flex items-center justify-between mb-3 pb-2 border-b border-[var(--hairline)]">
          <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
            ▶ {t("components-governance-PositionPair.position_heading")}
          </h3>
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">{t("components-governance-PositionPair.position_tag")}</span>
        </header>
        <p className="text-[14px] leading-7 text-[var(--ink)]">{position}</p>
      </article>
      <article className="bg-[var(--paper)] border border-[var(--warn)]/30 rounded-[2px] p-5">
        <header className="flex items-center justify-between mb-3 pb-2 border-b border-[var(--hairline)]">
          <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--warn)]">
            ◀ {t("components-governance-PositionPair.counter_heading")}
          </h3>
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">{t("components-governance-PositionPair.counter_tag")}</span>
        </header>
        <p className="text-[14px] leading-7 text-[var(--ink)]">{counter}</p>
      </article>
    </section>
  );
}
