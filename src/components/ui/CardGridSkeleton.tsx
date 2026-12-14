type Columns = 1 | 2 | 3;
type Variant = "generic" | "pilot" | "case" | "persona";

type Props = {
  count?: number;
  columns?: Columns;
  variant?: Variant;
};

const COLS: Record<Columns, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 md:grid-cols-2",
  3: "grid-cols-1 md:grid-cols-2 xl:grid-cols-3",
};

/**
 * CardGridSkeleton — N card placeholders for grid loading states.
 *
 * Variants match the silhouette of the real card so the layout doesn't shift
 * on hydration: the eye starts parsing the page sooner.
 *
 * Reuses the global `.skeleton` shimmer (see global.css §skeleton).
 */
export function CardGridSkeleton({
  count = 6,
  columns = 3,
  variant = "generic",
}: Props) {
  return (
    <div
      className={`grid gap-3 ${COLS[columns]}`}
      aria-hidden
      aria-busy="true"
      role="presentation"
    >
      {Array.from({ length: count }, (_, i) => (
        <CardSkeleton key={i} variant={variant} />
      ))}
    </div>
  );
}

function CardSkeleton({ variant }: { variant: Variant }) {
  switch (variant) {
    // Mirrors PilotCard: p-3, kicker row (param · country), title (2 lines),
    // pitch (3 lines), a 4-column stat grid above a hairline, footer meta row.
    case "pilot":
      return (
        <div className="border border-[var(--hairline)] bg-[var(--paper)] rounded-[2px] p-3">
          {/* param kicker (left) + country code (right) */}
          <div className="flex items-center justify-between mb-2">
            <div className="skeleton h-2.5 w-16" />
            <div className="skeleton h-2.5 w-8" />
          </div>
          {/* title — 2 lines */}
          <div className="skeleton h-3.5 w-4/5 mb-1" />
          <div className="skeleton h-3.5 w-3/5 mb-2" />
          {/* pitch — 3 lines */}
          <div className="skeleton h-3 w-full mb-1" />
          <div className="skeleton h-3 w-full mb-1" />
          <div className="skeleton h-3 w-2/3 mb-3" />
          {/* 4-column stat grid above a hairline */}
          <div className="grid grid-cols-4 gap-1 pt-2 border-t border-[var(--hairline-2)]">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="space-y-1">
                <div className="skeleton h-2 w-3/4" />
                <div className="skeleton h-3 w-1/2" />
              </div>
            ))}
          </div>
          {/* footer meta row (decisores · tags) */}
          <div className="flex items-center justify-between mt-2">
            <div className="skeleton h-2.5 w-20" />
            <div className="skeleton h-2.5 w-12" />
          </div>
        </div>
      );
    // Mirrors CaseStudyCard: 16:9 image block, kicker row (geo·year · outcome),
    // title, one-liner (2 lines), metric chips, param chips, "leer caso →".
    case "case":
      return (
        <div className="border border-[var(--hairline)] bg-[var(--paper)] rounded-[2px] overflow-hidden">
          {/* image area (16:9) */}
          <div className="skeleton h-0 pb-[56.25%] rounded-none" />
          <div className="p-3 space-y-2">
            {/* geo·year (left) + outcome (right) */}
            <div className="flex items-center justify-between">
              <div className="skeleton h-2.5 w-20" />
              <div className="skeleton h-2.5 w-16" />
            </div>
            {/* title */}
            <div className="skeleton h-4 w-5/6" />
            {/* one-liner — 2 lines */}
            <div className="skeleton h-3 w-full" />
            <div className="skeleton h-3 w-2/3" />
            {/* metric chips */}
            <div className="flex gap-1.5 pt-1">
              <div className="skeleton h-4 w-12 rounded-[2px]" />
              <div className="skeleton h-4 w-10 rounded-[2px]" />
            </div>
            {/* param chips */}
            <div className="flex gap-1.5 pt-1">
              <div className="skeleton h-4 w-14 rounded-[2px]" />
              <div className="skeleton h-4 w-12 rounded-[2px]" />
            </div>
            {/* "leer caso →" */}
            <div className="skeleton h-3 w-16 mt-1" />
          </div>
        </div>
      );
    // Mirrors PersonaCard: p-4, left square avatar + right column (kicker row,
    // name, title 2 lines, agency mono), then a bottom param-chip row.
    case "persona":
      return (
        <div className="border border-[var(--hairline)] bg-[var(--paper)] rounded-[2px] p-4">
          <div className="flex items-start gap-3">
            {/* square avatar */}
            <div className="skeleton w-12 h-12 shrink-0 rounded-[2px]" />
            <div className="flex-1 min-w-0 space-y-1.5">
              {/* country · layer kicker (left) + engagement chip (right) */}
              <div className="flex items-center justify-between">
                <div className="skeleton h-2.5 w-24" />
                <div className="skeleton h-2.5 w-8" />
              </div>
              {/* name */}
              <div className="skeleton h-4 w-3/4" />
              {/* title — 2 lines */}
              <div className="skeleton h-3 w-full" />
              <div className="skeleton h-3 w-5/6" />
              {/* agency */}
              <div className="skeleton h-2.5 w-1/2" />
            </div>
          </div>
          {/* affinity chip row */}
          <div className="flex flex-wrap gap-1 mt-3">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="skeleton h-4 w-10 rounded-[2px]" />
            ))}
          </div>
        </div>
      );
    default:
      return (
        <div className="border border-[var(--hairline)] bg-[var(--paper)] rounded-[2px] p-3 space-y-2">
          <div className="skeleton h-3 w-1/3" />
          <div className="skeleton h-4 w-3/4" />
          <div className="skeleton h-3 w-full" />
          <div className="skeleton h-3 w-5/6" />
        </div>
      );
  }
}

export default CardGridSkeleton;
