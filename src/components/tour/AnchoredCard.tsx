// Small card + spotlight, lifted from the v1 component (`AtlasOnboarding.tsx`,
// ~lines 402-549 for the layout) with three changes:
//   - the footer dot strip becomes <ChapterRail>;
//   - `mustComplete` is gone, so the skip button always renders;
//   - copy keys moved from `atlas.tour.*` to `components-tour.*`.
//
// The positioning math no longer lives here. `src/tour/placement.ts` owns it, is
// pure and DOM-free, and is unit-tested; this component reads no geometry at all
// and renders the box it is handed. The `placement` prop is passed in rather
// than computed here so the orchestrator can act on the same answer — an
// `overlay` placement has to change which CARD renders and how far the Tab
// cycle reaches, neither of which this component decides.

import { useT } from "@/i18n/I18nProvider";
import { ChapterRail } from "@/components/tour/ChapterRail";
import { Spotlight } from "@/components/tour/Spotlight";
import type { TourCardProps } from "@/components/tour/OverlayCard";
import { copyKey } from "@/tour/steps";
import type { Placement } from "@/tour/placement";

export function AnchoredCard({
  step,
  idx,
  total,
  rect,
  placement,
  onPrev,
  onNext,
  onSkip,
  onJump,
  slot,
  children,
  hintKey,
  ref,
}: TourCardProps & {
  rect: DOMRect | null;
  /**
   * Always a `column` placement here: the orchestrator renders an OverlayCard
   * instead whenever `placeCard` returns `overlay` or the beat's anchor is not
   * on screen at all, so this component never has to carry a second layout.
   *
   * "Column" is the mode, not a promise about the width: on a viewport too short
   * for the column card below a bounded anchor, `placeCard` hands back the free
   * band's full width instead. Everything here reads the four numbers and asks
   * no further questions.
   */
  placement: Extract<Placement, { mode: "column" }>;
}) {
  const t = useT();
  const isLast = idx >= total - 1;
  const body = slot ?? children;
  const bulletKeys = Array.from({ length: step.bullets }, (_, i) =>
    copyKey(step.id, `bullet.${i + 1}`),
  );

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={t("components-tour.aria_label")}
      // Same contract as OverlayCard: the ref and the focus target are the
      // `role="dialog"` node itself, because `aria-modal="true"` hides
      // everything outside this subtree from assistive tech. tabIndex={-1}
      // makes it focusable without adding a tab stop. `data-tour-card` is the
      // hook for the focus-ring rule in global.css — see the comment there for
      // why that cannot be a Tailwind utility on this element.
      tabIndex={-1}
      data-tour-card=""
      className="fixed inset-0 z-[60]"
    >
      {/* Spotlight cutout (or full dim if anchor missing) */}
      <Spotlight rect={rect} />

      {/* Card */}
      <div
        className="absolute bg-[var(--bg)] border border-[var(--accent)] shadow-2xl flex flex-col"
        style={{
          top: placement.top,
          left: placement.left,
          width: placement.width,
          maxHeight: placement.maxHeight,
          borderRadius: 2,
          transition: "top 240ms ease, left 240ms ease, right 240ms ease, bottom 240ms ease",
        }}
      >
        {/* Mini-header */}
        <div className="px-6 pt-5 pb-3 border-b border-[var(--hairline)] flex items-center justify-between gap-3">
          <span className="font-mono text-[10px] tracking-[0.22em] uppercase text-[var(--accent)]">
            {t(copyKey(step.id, "kicker"))}
          </span>
          <span className="kicker text-[var(--ink-3)]">
            {t("components-tour.page_indicator", { n: idx + 1, total })}
          </span>
        </div>

        {/* Body */}
        <div className="px-6 py-5 overflow-y-auto">
          <h2 className="text-[18px] text-[var(--ink)] tracking-tight mb-2.5 leading-snug">
            {t(copyKey(step.id, "title"))}
          </h2>
          <p className="text-[13px] text-[var(--ink-2)] leading-relaxed mb-3.5">
            {t(copyKey(step.id, "lede"))}
          </p>
          {body && (
            <div className="mb-3.5 border-l-2 border-[var(--accent)] pl-3 text-[12.5px] text-[var(--ink-2)] leading-relaxed">
              {body}
            </div>
          )}
          {step.bullets > 0 && (
            <ul className="grid gap-1.5 text-[12.5px]">
              {bulletKeys.map((key) => (
                <li key={key} className="flex items-start gap-2 text-[var(--ink-2)]">
                  <span className="text-[var(--accent)] font-mono pt-[1px]">→</span>
                  <span className="leading-relaxed">{t(key)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Footer — two rows so controls never overflow the 440px card */}
        <div className="px-6 pt-3 pb-3.5 border-t border-[var(--hairline)] flex flex-col gap-3 mt-auto">
          <ChapterRail current={step.chapter} onJump={onJump} className="justify-between" />
          <div className="flex items-center justify-between gap-2 whitespace-nowrap">
            <button
              type="button"
              onClick={onSkip}
              className="font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--ink-3)] hover:text-[var(--ink)] transition-colors"
            >
              {t("components-tour.skip")}
            </button>
            <div className="flex items-center gap-3">
              {idx > 0 && (
                <button
                  type="button"
                  onClick={onPrev}
                  className="font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors"
                >
                  ← {t("components-tour.prev")}
                </button>
              )}
              {/* Filled, like OverlayCard's — see the comment there. This card
                  is the tighter of the two, so the block is `px-4 py-2` at the
                  footer's own 10.5px rather than the overlay's `px-5 py-3` at
                  12px. Measured at the narrowest width `dockWidth` produces (a
                  300px card, so 252px between the `px-6` rails): "saltar" 47px +
                  "← atrás" 55px + a 97px block + the two gaps = 223px in the
                  widest language, so the row still does not wrap and the
                  `whitespace-nowrap` above is not doing the work alone. */}
              <button
                type="button"
                onClick={onNext}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--accent)] text-[var(--bg)] font-mono text-[10.5px] tracking-[0.18em] uppercase hover:bg-[var(--accent-2)] transition-colors"
              >
                {isLast ? t("components-tour.finish") : t("components-tour.next")} →
              </button>
            </div>
          </div>
          {/* The keyboard hint used to render on OverlayCard only, which left it
              off the `chat` beat: that beat is ANCHORED on desktop, and it is
              also a beat where focus sits in the chat composer, where the arrows
              the default line advertises do nothing. Which line is true here is
              the orchestrator's call, handed down as `hintKey`.

              Not gated on width. A narrow AnchoredCard is reachable, contrary to
              what an earlier draft of this comment claimed: `effectiveLayout`
              reads `isMobile` from the tour store, and the store takes that as a
              one-shot argument to `start()` with no resize listener, so a run
              opened on a desktop stays anchored however narrow the window then
              gets. The card is `dockWidth(vw) - 36` wide, which saturates at
              both ends: 440px from a 1399px viewport up, 300px at 989px and
              below. The hint is kept short enough to hold one line at 440px
              (measured); at 300px it wraps to two, as does ChapterRail, which is
              the right failure for a footer. The one placement that escapes
              those bounds is the short-viewport band, where the card takes the
              full viewport width and neither wraps. */}
          <div className="kicker text-[var(--ink-3)]">{t(hintKey)}</div>
        </div>
      </div>
    </div>
  );
}
