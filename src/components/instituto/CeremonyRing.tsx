import { useId, useMemo, type CSSProperties } from "react";
import { arcPath, polar, ringSpans, round, toRad } from "./geometry";
import type { CeremonyMode, RingPhase } from "./state";

const SPANS = ringSpans(10, 4);
const TICKS = Array.from({ length: 72 }, (_, i) => {
  const a = toRad(i * 5);
  const long = i % 6 === 0;
  const p1 = polar(a, 190);
  const p2 = polar(a, long ? 180 : 185);
  return { x1: round(p1.x), y1: round(p1.y), x2: round(p2.x), y2: round(p2.y), long };
});

/**
 * The ten-arc ring that carries the page: closed behind the gate, opened by the
 * ceremony, settled in the hero, one piece short in VII, whole after a join.
 * Purely decorative (aria-hidden); every state it shows is also said in text.
 * Motion is CSS keyed on the phase class, so reduced motion is one class away.
 */
export function CeremonyRing({
  phase,
  mode = "full",
  tone = "dark",
  selected = [],
  missing,
  youLabel,
  className = "",
}: {
  phase: RingPhase;
  mode?: CeremonyMode;
  tone?: "dark" | "light";
  /** Theme numbers (1..10) to fill with the accent. */
  selected?: readonly number[];
  /** Arc index left out until the ring is whole. */
  missing?: number;
  /** Label of the point that closes the ring ("TÚ"). */
  youLabel?: string;
  className?: string;
}) {
  const gid = useId().replace(/:/g, "");
  const sel = useMemo(() => new Set(selected), [selected]);
  const base = tone === "light" ? ["--ox-150", "--ox-200"] : sel.size ? ["--ox-650", "--ox-600"] : ["--ox-450", "--ox-400"];
  const gap = missing !== undefined ? SPANS[missing] : undefined;
  const you = gap ? polar(gap.mid, 128) : null;
  const youDot = gap ? polar(gap.mid, 158) : null;

  return (
    <svg
      viewBox="-200 -200 400 400"
      aria-hidden
      focusable="false"
      className={`inst-ring is-${phase} ${mode === "short" ? "is-short" : ""} ${mode === "reduced" ? "is-still" : ""} ${className}`}
    >
      <defs>
        <radialGradient id={`bloom-${gid}`}>
          <stop offset="0%" style={{ stopColor: "var(--accent)" }} stopOpacity={0.55} />
          <stop offset="55%" style={{ stopColor: "var(--accent)" }} stopOpacity={0.12} />
          <stop offset="100%" style={{ stopColor: "var(--accent)" }} stopOpacity={0} />
        </radialGradient>
      </defs>
      <circle className="inst-bloom" r={198} fill={`url(#bloom-${gid})`} />
      <g className="inst-reticle">
        <circle r={190} />
        {TICKS.map((t, i) => (
          <line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} className={t.long ? "is-long" : undefined} />
        ))}
      </g>
      <circle className="inst-track" r={158} />
      <circle className="inst-track-lit" r={158} pathLength={1} transform="rotate(-90)" />
      <g>
        {SPANS.map((s) => {
          const isSel = sel.has(s.index + 1);
          const isMissing = s.index === missing;
          return (
            <path
              key={s.index}
              d={arcPath(s, 146, 170)}
              className={`inst-arc${isSel ? " is-sel" : ""}${isMissing ? " is-missing" : ""}`}
              style={{ "--i": s.index, "--arc": isSel ? "var(--accent)" : `var(${base[s.index % 2]})` } as CSSProperties}
            />
          );
        })}
      </g>
      <circle className="inst-inner" r={118} />
      <circle className="inst-core" r={2.5} />
      {you && youDot && (
        <g className="inst-you">
          <line x1={0} y1={0} x2={round(youDot.x)} y2={round(youDot.y)} pathLength={1} className="inst-you-line" />
          <circle cx={round(youDot.x)} cy={round(youDot.y)} r={5} className="inst-you-dot" />
          {youLabel && (
            <text x={round(you.x)} y={round(you.y)} textAnchor="middle" dominantBaseline="middle" className="inst-you-label">
              {youLabel}
            </text>
          )}
        </g>
      )}
    </svg>
  );
}
