import type { ReactNode } from "react";

type Props = {
  /** Mono terminal-voice glyph rendered above the kicker. e.g. "◌", "◯", "▣". */
  glyph?: string;
  /** Mono uppercase kicker (the "headline" of the empty state). */
  kicker: string;
  /** Sentence or two of guidance. Optional. */
  body?: ReactNode;
  /** Primary action — a single CTA, usually a button or Link styled as the canonical pill. */
  cta?: ReactNode;
  className?: string;
};

/**
 * Canonical empty state — glyph + kicker + body + CTA.
 *
 * Used wherever a list / grid / drawer renders zero rows after a fetch
 * succeeds. Reads as guidance, not as a broken page.
 *
 * Style-guide notes:
 * - Single accent (the CTA only); chrome stays monochrome.
 * - Sharp 2px corners, no shadows.
 * - The glyph is large but quiet (`--ink-3`) so it doesn't shout.
 */
export function EmptyState({ glyph = "◌", kicker, body, cta, className = "" }: Props) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center px-4 py-12 ${className}`}
      role="status"
    >
      <div className="empty-glyph" aria-hidden>
        {glyph}
      </div>
      <div className="kicker text-[var(--ink-2)] mb-1.5">{kicker}</div>
      {body && (
        <p className="text-[13px] leading-6 text-[var(--ink-3)] max-w-[42ch] mb-4">{body}</p>
      )}
      {cta && <div className="mt-1">{cta}</div>}
    </div>
  );
}

export default EmptyState;
