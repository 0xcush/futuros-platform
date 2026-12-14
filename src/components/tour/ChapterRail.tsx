// The chapter rail. It replaces v1's per-beat dot strip, which is the structural
// answer to the failure mode that got the tour cut from 7 beats to 3: eight dots
// read as "eight things left to sit through", four named chapters read as a
// table of contents you can jump around in.
//
// Tab semantics and tap-target sizing follow the dot strip it replaces
// (`AtlasOnboarding.tsx`, ~lines 495-513) so touch targets stay legal on phones.

import { useT } from "@/i18n/I18nProvider";
import { CHAPTERS } from "@/tour/steps";
import type { ChapterId } from "@/tour/types";

export function ChapterRail({
  current,
  onJump,
  className = "",
}: {
  current: ChapterId;
  onJump: (id: ChapterId) => void;
  className?: string;
}) {
  const t = useT();

  return (
    <div
      role="tablist"
      aria-label={t("components-tour.aria_label")}
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}
    >
      {CHAPTERS.map((c) => {
        const isCurrent = c.id === current;
        return (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={isCurrent}
            onClick={() => onJump(c.id)}
            className="tap-target relative flex flex-col items-start gap-1 px-0.5"
          >
            <span
              className={`font-mono text-[9.5px] tracking-[0.18em] uppercase leading-none transition-colors ${
                isCurrent
                  ? "text-[var(--accent)]"
                  : "text-[var(--ink-3)] hover:text-[var(--ink)]"
              }`}
            >
              {t(`components-tour.chapter.${c.id}`)}
            </span>
            <span
              aria-hidden="true"
              className={`block h-[2px] w-full transition-all ${
                isCurrent ? "bg-[var(--accent)]" : "bg-[var(--hairline)]"
              }`}
            />
          </button>
        );
      })}
    </div>
  );
}
