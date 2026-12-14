import { useT, useLang } from "@/i18n/I18nProvider";
import type { TheoryOfChangeColumn } from "@/types/pilot";
import { highlightFacts } from "./_highlight";

/**
 * Theory-of-change flow: inputs → activities → outputs → outcomes → impact.
 *
 * Rendered as a vertical sequence of stage *bands* rather than five side-by-side
 * columns. The old 5-column layout forced 5–6 long bullets into thin vertical
 * strips — tall, ragged, and hard to read. Here each stage owns a full-width
 * row with a colored header and its bullets spread across a responsive grid of
 * compact cards, so the eye reads the narrative top-to-bottom and each bullet
 * gets a comfortable line length. A left rail connects the stage markers so the
 * cool→warm progression still reads as a single pipeline.
 */
export function TheoryOfChange({ columns }: { columns?: TheoryOfChangeColumn[] }) {
  const t = useT();
  const { lang } = useLang();
  if (!columns || columns.length === 0) return null;

  const KIND_LABEL: Record<TheoryOfChangeColumn["kind"], string> = {
    inputs: t("pilots.toc.inputs"),
    activities: t("pilots.toc.activities"),
    outputs: t("pilots.toc.outputs"),
    outcomes: t("pilots.toc.outcomes"),
    impact: t("pilots.toc.impact"),
  };

  const KIND_TONE: Record<TheoryOfChangeColumn["kind"], { color: string; tint: string; glyph: string }> = {
    inputs:     { color: "var(--toc-input)",    tint: "color-mix(in srgb, var(--toc-input) 10%, transparent)",    glyph: "◆" },
    activities: { color: "var(--toc-activity)", tint: "color-mix(in srgb, var(--toc-activity) 10%, transparent)", glyph: "◇" },
    outputs:    { color: "var(--toc-output)",   tint: "color-mix(in srgb, var(--toc-output) 10%, transparent)",   glyph: "▢" },
    outcomes:   { color: "var(--toc-outcome)",  tint: "color-mix(in srgb, var(--toc-outcome) 10%, transparent)",  glyph: "▲" },
    impact:     { color: "var(--toc-impact)",   tint: "color-mix(in srgb, var(--toc-impact) 12%, transparent)",   glyph: "★" },
  };

  const ordered = (["inputs", "activities", "outputs", "outcomes", "impact"] as const)
    .map((kind) => columns.find((c) => c.kind === kind))
    .filter((c): c is TheoryOfChangeColumn => !!c);

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <header className="mb-5 flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
            {t("pilots.section.theory_of_change")}
          </h3>
          <p className="text-[11px] text-[var(--ink-3)] mt-1 font-mono">
            {t("pilots.toc.subtitle")}
          </p>
        </div>
        {/* Compact stage legend — gradient chip row mirrors the cool→warm flow. */}
        <div className="hidden sm:flex items-center gap-1.5">
          {ordered.map((col, i) => {
            const tone = KIND_TONE[col.kind] ?? KIND_TONE.outputs;
            return (
              <span key={col.kind} className="flex items-center gap-1.5">
                {i > 0 && <span className="text-[var(--ink-3)] text-[10px]">→</span>}
                <span
                  className="font-mono uppercase tracking-wider text-[9px] px-1.5 py-0.5 rounded-[2px]"
                  style={{ color: tone.color, background: tone.tint }}
                >
                  {KIND_LABEL[col.kind]}
                </span>
              </span>
            );
          })}
        </div>
      </header>

      <ol className="relative space-y-3">
        {ordered.map((col, i) => {
          const tone = KIND_TONE[col.kind] ?? KIND_TONE.outputs;
          const bullets = pickBullets(col, lang);
          const isLast = i === ordered.length - 1;
          return (
            <li key={col.kind} className="relative grid grid-cols-[28px_1fr] gap-3 sm:gap-4">
              {/* Left rail: stage marker + connector to next stage */}
              <div className="relative flex flex-col items-center">
                <span
                  className="z-10 grid place-items-center w-7 h-7 rounded-full font-mono text-[11px] shrink-0"
                  style={{ color: tone.color, background: tone.tint, boxShadow: `inset 0 0 0 1px ${tone.color}` }}
                  aria-hidden
                >
                  {tone.glyph}
                </span>
                {!isLast && (
                  <span
                    className="flex-1 w-px mt-1 mb-1"
                    style={{ background: `linear-gradient(${tone.color}, var(--hairline))`, opacity: 0.5 }}
                    aria-hidden
                  />
                )}
              </div>

              {/* Stage content */}
              <div className="pb-1">
                <div className="flex items-baseline gap-2 mb-2">
                  <span
                    className="font-mono uppercase tracking-wider text-[12px]"
                    style={{ color: tone.color }}
                  >
                    {KIND_LABEL[col.kind]}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
                    {String(i + 1).padStart(2, "0")} / {String(ordered.length).padStart(2, "0")}
                  </span>
                  <span className="flex-1 h-px bg-[var(--hairline)]" />
                  <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
                    {bullets.length}
                  </span>
                </div>
                <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {bullets.map((b, j) => (
                    <li
                      key={j}
                      className="border rounded-[2px] p-2.5 text-[13px] leading-[1.45] text-[var(--ink)] flex gap-2"
                      style={{ borderColor: "var(--hairline)", background: tone.tint }}
                    >
                      <span
                        aria-hidden
                        className="shrink-0 mt-[6px] w-1.5 h-1.5 rounded-full"
                        style={{ background: tone.color }}
                      />
                      <span>{highlightFacts(b)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function pickBullets(col: TheoryOfChangeColumn, lang: string): string[] {
  if (lang === "en" && col.bullets_en?.length) return col.bullets_en;
  if (lang === "pt" && col.bullets_pt?.length) return col.bullets_pt;
  return col.bullets_es;
}
