import type { ReactNode } from "react";

/** Four accent corner ticks around a block (the landing's reticle frame). */
export function CornerFrame({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`inst-frame ${className}`}>
      <span aria-hidden className="inst-corner inst-corner--tl" />
      <span aria-hidden className="inst-corner inst-corner--tr" />
      <span aria-hidden className="inst-corner inst-corner--bl" />
      <span aria-hidden className="inst-corner inst-corner--br" />
      {children}
    </div>
  );
}
