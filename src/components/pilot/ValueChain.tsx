import { useT, useLang } from "@/i18n/I18nProvider";
import type { ValueChainStep } from "@/types/pilot";
import { highlightFacts } from "./_highlight";

/**
 * Linear value-chain diagram. Each step gets a numbered badge, a connector
 * line through the row, and a prominent delta chip — the quantified payoff is
 * usually the most important thing on the row, so we promote it visually.
 *
 * The row is a wrapping flex: the delta sits to the right of the label when
 * both fit, and drops to a line of its own when they don't. The chip itself
 * wraps rather than scrolling — see the note at the chip below.
 */
export function ValueChain({ steps }: { steps?: ValueChainStep[] }) {
  const t = useT();
  const { lang } = useLang();
  if (!steps || steps.length === 0) return null;

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <header className="mb-4">
        <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
          {t("pilots.section.value_chain")}
        </h3>
        <p className="text-[11px] text-[var(--ink-3)] mt-1 font-mono">
          {t("pilots.value_chain.subtitle")}
        </p>
      </header>

      <ol className="relative">
        {/* Vertical connector line (mobile + tablet); horizontal handled per-row on desktop */}
        <div
          aria-hidden
          className="absolute left-[15px] top-3 bottom-3 w-px bg-[var(--hairline)] md:hidden"
        />
        {steps.map((s, i) => {
          const isLast = i === steps.length - 1;
          return (
            <li key={i} className="relative pl-10 pb-3 last:pb-0">
              {/* Step badge */}
              <div className="absolute left-0 top-0 flex items-center justify-center w-8 h-8 rounded-full border border-[var(--hairline)] bg-[var(--bg)]">
                <span className="font-mono text-[11px] text-[var(--accent-2)] tabular-nums">
                  {String(i + 1).padStart(2, "0")}
                </span>
              </div>
              {/* Continuing line into next step on mobile */}
              {!isLast && (
                <div
                  aria-hidden
                  className="absolute left-[15px] top-8 bottom-0 w-px bg-[var(--hairline)]"
                />
              )}

              <div className="border border-[var(--hairline)] bg-[var(--bg)] rounded-[2px] p-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex-1 min-w-[200px]">
                    <div className="text-[14px] text-[var(--ink)] leading-relaxed">
                      {highlightFacts(pickLocalized(s, lang))}
                    </div>
                    {pickNote(s, lang) && (
                      <p className="text-[13px] text-[var(--ink-2)] leading-relaxed mt-2">
                        {highlightFacts(pickNote(s, lang) as string)}
                      </p>
                    )}
                  </div>
                  {s.delta && (
                    // The delta is prose-with-figures, not a compact numeric badge: the
                    // longest one in the archetype corpus (migration-services, step 03) is
                    // 126 characters and lays out 1022px wide on one line. `shrink-0` held
                    // it at that intrinsic width, so it spilled past the right edge of its
                    // row at all four viewports measured (360/390/768/1440) — at 390px the
                    // row is only 242px wide. min-w-0 + max-w-full let the chip shrink to
                    // the row and the text wrap instead. Deltas that already fit are
                    // untouched: at 1440px on migration-services, the four chips that shared
                    // the label's line still do, at their exact previous widths.
                    //
                    // break-words matters for the two deltas in the corpus carrying a token
                    // of 29+ characters. Drop it and step 06's "nacionalidad/idioma/
                    // territorio" measures scrollWidth 245 against a 240px content box at
                    // 390px — it spills again.
                    <div className="min-w-0 max-w-full">
                      <div
                        className="font-mono text-[13px] tabular-nums px-2.5 py-1 rounded-[2px] border break-words"
                        style={{
                          color: "var(--accent-2)",
                          borderColor: "var(--accent-soft)",
                          background: "var(--accent-soft)",
                        }}
                      >
                        Δ {s.delta}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function pickLocalized(s: ValueChainStep, lang: string): string {
  if (lang === "en" && s.label_en) return s.label_en;
  if (lang === "pt" && s.label_pt) return s.label_pt;
  return s.label_es;
}

function pickNote(s: ValueChainStep, lang: string): string | undefined {
  if (lang === "en" && s.note_en) return s.note_en;
  if (lang === "pt" && s.note_pt) return s.note_pt;
  return s.note_es;
}
