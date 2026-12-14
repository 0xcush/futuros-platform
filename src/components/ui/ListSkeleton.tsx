type Props = {
  rows?: number;
};

/**
 * ListSkeleton — N placeholders shaped like the canonical list-row
 * (STYLE_GUIDE §2): a label + mono code on the top line and a kicker sublabel
 * beneath, at the list-row `px-2.5 py-2` rhythm. Reuses the global `.skeleton`
 * shimmer (see global.css §skeleton).
 */
export function ListSkeleton({ rows = 8 }: Props) {
  return (
    <div aria-hidden aria-busy="true" role="presentation">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="px-2.5 py-2 border-b border-[var(--hairline-2)] last:border-b-0"
        >
          {/* label (left) + mono code (right) */}
          <div className="flex items-center justify-between gap-2">
            <div className="skeleton h-3.5 flex-1 max-w-[55%]" />
            <div className="skeleton h-2.5 w-10 shrink-0" />
          </div>
          {/* kicker sublabel */}
          <div className="skeleton h-2 w-1/3 mt-1.5" />
        </div>
      ))}
    </div>
  );
}

export default ListSkeleton;
