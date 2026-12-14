// Full-screen flipbook layout, lifted from the v1 component
// (`AtlasOnboarding.tsx`, ~lines 280-398) with three changes:
//   - the footer dot strip becomes <ChapterRail>;
//   - `mustComplete` is gone, so the skip button always renders;
//   - copy keys moved from `atlas.tour.*` to `components-tour.*`.
//
// Presentational only. It never reads a store, never navigates, and never
// decides what a beat does; the orchestrator hands it everything.

import type { ReactNode, Ref } from "react";
import { useT } from "@/i18n/I18nProvider";
import { ChapterRail } from "@/components/tour/ChapterRail";
import { copyKey } from "@/tour/steps";
import type { ChapterId, TourStep } from "@/tour/types";

export interface TourCardProps {
  step: TourStep;
  /** Index of this beat within the viewport's step list. */
  idx: number;
  /** Length of that list: 8 on desktop, 7 on mobile. */
  total: number;
  onPrev: () => void;
  onNext: () => void;
  onSkip: () => void;
  onJump: (id: ChapterId) => void;
  /**
   * Beat-specific body the orchestrator fills in. The chat beat uses it for the
   * waiting / fallback / existing-thread / already-asked copy, which depends on
   * live state the card must not know about.
   */
  slot?: ReactNode;
  /** Alias for `slot`, for callers that prefer to nest the node. */
  children?: ReactNode;
  /**
   * Which of the two keyboard hints is true on this beat, as a copy key. Handed
   * in rather than derived here: the answer depends on the RESOLVED layout and
   * on whether the chat panel is up (see `composerReachable`), and a
   * presentational card knows neither.
   */
  hintKey: string;
  /**
   * Handed to the `role="dialog"` element itself, never to a wrapper around it.
   * Under `aria-modal="true"` assistive tech hides everything OUTSIDE the dialog
   * subtree, so focusing an ancestor lands focus on a node the screen reader
   * treats as hidden and announces nothing. The orchestrator needs this exact
   * node twice over: to reclaim focus into the tour after it dismisses the chat
   * panel, and to derive the Tab cycle from on every keypress.
   *
   * A plain `ref` prop rather than `forwardRef`: React 19 passes it through like
   * any other prop, and nothing else in this repo uses `forwardRef`.
   */
  ref?: Ref<HTMLDivElement>;
}

export function OverlayCard({
  step,
  idx,
  total,
  visual,
  onPrev,
  onNext,
  onSkip,
  onJump,
  slot,
  children,
  hintKey,
  ref,
}: TourCardProps & { visual?: ReactNode }) {
  const t = useT();
  const isLast = idx >= total - 1;
  const body = slot ?? children;
  // Four of the eight beats ship a visual: welcome / pillars / finish, which are
  // the beats `step.layout` declares as overlays, plus `sovereign`, which is
  // anchored on the chat panel but keeps its `AnchorVisual` for every path that
  // has no panel to anchor on — a phone, or a walk backward out of `pilots`.
  // Of the four with no visual, `map` is `mobile: false` and `stepsFor` drops
  // it, so it never reaches this card at all; the other three (country / chat /
  // pilots) are anchored on desktop and degrade to overlays on mobile, where a
  // reserved-but-empty 220px panel read as a broken image slot above the copy.
  // So the panel is not "empty", it is absent: no grid column, no min-height,
  // no divider, and the card collapses to the height of its own copy.
  const hasVisual = Boolean(visual);
  const bulletKeys = Array.from({ length: step.bullets }, (_, i) =>
    copyKey(step.id, `bullet.${i + 1}`),
  );

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={t("components-tour.aria_label")}
      // tabIndex={-1} makes the dialog programmatically focusable without adding
      // a tab stop, which is what lets the orchestrator put focus here.
      tabIndex={-1}
      // The global rule in global.css is `outline: 1px solid var(--accent);
      // outline-offset: 2px`. A positive offset on a `fixed inset-0` box draws
      // the ring 2px OUTSIDE the viewport, where it is clipped and invisible, so
      // `[data-tour-card]:focus-visible` there pulls the offset inside. It has to
      // be a rule in that stylesheet rather than a utility here: utilities are
      // emitted into `@layer utilities` and lose to the unlayered global rule.
      // Everything else - the 1px, the accent, and :focus-visible itself - is
      // inherited, so a mouse click gets no ring and a keyboard user gets the
      // same ring as everywhere else.
      data-tour-card=""
      className="fixed inset-0 z-[60] flex flex-col"
    >
      <div aria-hidden="true" className="absolute inset-0 bg-black/82 backdrop-blur-sm" />

      <header className="relative z-10 h-12 flex items-center px-5 border-b border-[var(--hairline)] bg-[var(--bg)] gap-4 shrink-0">
        <div className="flex items-center gap-3 shrink-0">
          <span className="font-mono text-[var(--accent)] text-[13px] tracking-[0.22em] uppercase leading-none">
            Futuros
          </span>
          <span aria-hidden="true" className="w-px h-4 bg-[var(--hairline)]" />
          <span className="kicker text-[var(--ink-2)]">{t("components-tour.brand_kicker")}</span>
        </div>
        <div className="flex-1" />
        <button
          type="button"
          onClick={onSkip}
          className="tap-target font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors leading-none"
        >
          {t("components-tour.skip")} →
        </button>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-6 sm:px-8 sm:py-8 min-h-0">
        <article
          className={[
            // Column on phones, two-up on desktop. It has to be FLEX on the
            // narrow axis, not a grid: as `grid grid-cols-1` the copy column was
            // a grid item at `min-height: auto`, which refuses to shrink below
            // its content, so `max-h-full` + `overflow-hidden` clipped the card
            // instead of letting the copy scroll. Measured at 390x844 before the
            // change: on five of the seven mobile beats the "seguir" / "atrás"
            // row sat 100-400px BELOW the viewport, unreachable, with body
            // scroll locked. Flex + `min-h-0` on the copy column is what makes
            // the scroll region real.
            "flex flex-col w-full max-h-full bg-[var(--bg)] border border-[var(--accent)] overflow-hidden",
            // The 620px measure is the `hasVisual === false` branch, and it IS
            // reachable on desktop: `placeCard` can find no box clear of a
            // bounded anchor on a very short window and hand the beat back as an
            // overlay, and the one beat that can happen to — `pilots` — has no
            // VISUALS entry. Measured: 768x560 is such a viewport. A copy-only
            // card left on the two-column 1100px measure would run the lede far
            // past a readable line length, which is what this cap is for.
            //
            // The branch IS taken on mobile, for the three degraded beats, but
            // there the cap almost never bites. <main> is `px-4 sm:px-8`; the
            // `sm` media query resolves at 640px (media-query rem is the 16px
            // initial font size, not the 17px this app sets on <html>), while
            // the padding utilities are rem and DO scale with it: 1rem = 17px a
            // side below 640px, 2rem = 34px a side at or above it. So the
            // padded content box only exceeds 620px past ~688px of viewport,
            // and `effectiveLayout` stops degrading beats to overlays at 768px
            // (useIsMobile ≤767). The cap therefore bites in a ~80px window and
            // nowhere else; below it `w-full` is the narrower constraint and
            // decides.
            hasVisual ? "md:grid md:grid-cols-2 max-w-[1100px]" : "max-w-[620px]",
          ].join(" ")}
          style={{ borderRadius: 2 }}
          key={step.id}
        >
          {hasVisual && (
            // `shrink-0` + a viewport cap on phones: in the flex column the
            // visual would otherwise take its full 220px out of a viewport the
            // copy also has to fit in. On desktop the grid takes over and both
            // constraints are inert.
            <div className="relative flex items-center justify-center p-6 sm:p-8 border-b md:border-b-0 md:border-r border-[var(--hairline)] bg-[var(--bg)] overflow-hidden shrink-0 min-h-[220px] max-h-[32svh] md:max-h-none md:min-h-[440px]">
              {visual}
              <div className="absolute top-3 left-4 kicker">
                {t("components-tour.page_indicator", { n: idx + 1, total })}
              </div>
              <div className="absolute bottom-3 left-4 kicker text-[var(--ink-3)]">
                {t("components-tour.brand_kicker")}
              </div>
            </div>
          )}

          {/* `min-h-0` is load-bearing: without it this column keeps its content
              height, the article's `overflow-hidden` clips whatever does not fit,
              and the nav row below leaves the viewport. */}
          <div className="relative flex flex-col flex-1 min-h-0 p-6 sm:p-9">
            {/* Only the prose scrolls. The nav row is a sibling, so "seguir" is
                on screen on every beat and viewport regardless of copy length. */}
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
            {/* The page counter lives in the visual panel's corner. With no panel
                it would vanish, so it rides the kicker line instead — same mb-3
                rhythm, no extra row, and "3 / 7" stays visible on every beat. */}
            <div className="flex items-baseline justify-between gap-3 mb-3">
              <div className="kicker text-[var(--accent)]">
                {t(copyKey(step.id, "kicker"))}
              </div>
              {!hasVisual && (
                <div className="kicker text-[var(--ink-3)] shrink-0">
                  {t("components-tour.page_indicator", { n: idx + 1, total })}
                </div>
              )}
            </div>
            <h2 className="text-[22px] sm:text-[26px] text-[var(--ink)] tracking-tight mb-4 leading-tight">
              {t(copyKey(step.id, "title"))}
            </h2>
            <p className="text-[14px] sm:text-[15px] text-[var(--ink-2)] leading-relaxed mb-4">
              {t(copyKey(step.id, "lede"))}
            </p>
            {body && (
              <div className="mb-4 border-l-2 border-[var(--accent)] pl-3 text-[13px] text-[var(--ink-2)] leading-relaxed">
                {body}
              </div>
            )}
            {step.bullets > 0 && (
              <ul className="grid gap-2 text-[13.5px] sm:text-[14px] flex-1">
                {bulletKeys.map((key) => (
                  <li key={key} className="flex items-start gap-2.5 text-[var(--ink-2)]">
                    <span className="text-[var(--accent)] font-mono pt-[2px]">→</span>
                    <span className="leading-relaxed">{t(key)}</span>
                  </li>
                ))}
              </ul>
            )}
            </div>

            <div className="mt-7 shrink-0 flex items-center justify-between">
              <button
                type="button"
                onClick={onPrev}
                disabled={idx === 0}
                className="tap-target font-mono text-[10.5px] tracking-[0.18em] uppercase text-[var(--ink-2)] hover:text-[var(--accent)] disabled:opacity-25 disabled:hover:text-[var(--ink-2)] transition-colors"
              >
                ← {t("components-tour.prev")}
              </button>
              {/* One button, two labels — deliberately NOT an `isLast` ternary
                  over two different treatments any more. The filled block used
                  to render on the LAST beat alone; every other beat advertised
                  "seguir" as a bare 10.5px mono link, the same weight and nearly
                  the same size as "← anterior" beside it and "saltar" below,
                  which left a visitor on beat 2 of 8 with three equal-looking
                  bits of small caps and no visible primary action. The advance
                  control is the only thing the card asks for on every beat, so
                  it carries the accent fill on every beat and the copy alone
                  says which beat it is. */}
              <button
                type="button"
                onClick={onNext}
                className="inline-flex items-center gap-2 px-5 py-3 bg-[var(--accent)] text-[var(--bg)] font-mono text-[12px] tracking-[0.18em] uppercase hover:bg-[var(--accent-2)] transition-colors"
              >
                {isLast ? t("components-tour.finish") : t("components-tour.next")} →
              </button>
            </div>
          </div>
        </article>
      </main>

      <footer className="relative z-10 px-6 py-4 border-t border-[var(--hairline)] bg-[var(--bg)] flex items-center justify-between gap-3 shrink-0">
        <ChapterRail current={step.chapter} onJump={onJump} />
        {/* Which line is true here depends on where the beat leaves focus; the
            orchestrator decides it and hands down `hintKey`. Deliberately NOT
            gated behind `sm:` any more: the chat beat degrades to this card on
            phones, its composer is autofocused there too, and a phone with a
            bluetooth keyboard is exactly the case that needs the hint. Measured
            in a browser at 390x844: the gate was resolving to `display: none`,
            so that beat carried no hint at all. */}
        <div className="kicker text-[var(--ink-3)]">{t(hintKey)}</div>
      </footer>
    </div>
  );
}
