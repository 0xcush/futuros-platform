import type { InstitutoContent } from "@/lib/instituto-content";
import { roundtableDots } from "./geometry";

type Cycle = InstitutoContent["cycle"];

/** "6-10" → {lo: 6, hi: 10}; "3" → {lo: 3, hi: 3}; anything else → null. */
export function parseQty(qty: string): { lo: number; hi: number } | null {
  const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(qty);
  if (!m) return null;
  const lo = Number(m[1]);
  const hi = m[2] ? Number(m[2]) : lo;
  return hi >= lo ? { lo, hi } : null;
}

/** The cell whose quantity is largest gets the roundtable ring. */
function ringIndex(items: Cycle["items"]): number {
  let best = -1;
  let top = 0;
  items.forEach((it, i) => {
    const q = parseQty(it.qty);
    if (q && q.hi > top && q.hi >= 12) {
      top = q.hi;
      best = i;
    }
  });
  return best;
}

/** A ring of seats: the midpoint of the range, so 16-20 draws 18. */
function Roundtable({ lo, hi }: { lo: number; hi: number }) {
  const dots = roundtableDots(Math.round((lo + hi) / 2), 34);
  return (
    <svg viewBox="-48 -48 96 96" className="inst-cycle-ring" aria-hidden focusable="false">
      <circle r={22} className="inst-hair" />
      {dots.map((d) => (
        <circle key={d.index} cx={d.x} cy={d.y} r={3.2} className="inst-seat" />
      ))}
    </svg>
  );
}

/** Small count marks: `lo` solid squares, up to `hi` outlined. Capped at 10. */
function Marks({ lo, hi }: { lo: number; hi: number }) {
  const total = Math.min(10, hi);
  return (
    <svg viewBox={`0 0 ${total * 12} 10`} className="inst-cycle-marks" aria-hidden focusable="false">
      {Array.from({ length: total }, (_, i) => (
        <rect key={i} x={i * 12 + 1} y={1} width={8} height={8} className={i < lo ? "is-solid" : "is-open"} />
      ))}
    </svg>
  );
}

/** V · Cada ciclo: five cells, the roundtable as a ring of dots, the online callout. */
export function CycleStrip({ cycle }: { cycle: Cycle }) {
  const ring = ringIndex(cycle.items);
  return (
    <div>
      <ol className="inst-cycle">
        {cycle.items.map((it, i) => {
          const q = parseQty(it.qty);
          return (
            <li key={`${it.qty}-${it.label}`} className="inst-cycle-cell">
              <div className="inst-cycle-visual">
                {q && i === ring ? <Roundtable {...q} /> : q ? <Marks {...q} /> : null}
              </div>
              <div className="inst-cycle-qty">{it.qty}</div>
              <div className="inst-cycle-label">{it.label}</div>
              <p className="inst-body inst-small">{it.body}</p>
            </li>
          );
        })}
      </ol>
      <p className="inst-callout">
        <span aria-hidden className="inst-callout-mark">◌</span>
        {cycle.online}
      </p>
    </div>
  );
}
