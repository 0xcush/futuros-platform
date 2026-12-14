import { useEffect, useState } from "react";

/**
 * Lazily-loaded ADM1 outline overlay for the focused country.
 *
 * Renders inside MapPane's SVG <g id="zoom-root"> tree, so it inherits the
 * viewBox transform automatically — paths are in projected px coords matching
 * shapes.js (Mercator center=[-65,-15] scale=420 size=880x980).
 *
 * - Animates a path-length dash on each ring on first mount per country
 *   (200ms ease-out staggered ≤120ms). Respects prefers-reduced-motion.
 * - Hairline stroke (1px non-scaling) in rgba(17, 69, 126,0.6); hover brightens.
 * - Click → forwards (code, name, centroid) to onSelectState.
 */
export interface AdmUnitShape {
  code: string;
  name: string;
  path: string;
  bbox: [number, number, number, number];
  centroid: [number, number];
}

export interface AdmShapeFile {
  iso3: string;
  generated_at: string;
  source: string;
  count: number;
  units: AdmUnitShape[];
}

interface Props {
  iso3: string | null;
  selectedCode?: string | null;
  onSelectState: (unit: { iso3: string; code: string; name: string; centroid: [number, number] }) => void;
  reducedMotion?: boolean;
  /** Notifies parent when shapes for `iso3` are loaded (or cleared). MapPane
   *  uses this to suppress the country's own stroke once states paint over
   *  the coast — otherwise the perimeter draws twice. */
  onLoadedChange?: (loaded: boolean) => void;
}

const cache = new Map<string, AdmShapeFile>();

async function loadShapes(iso3: string): Promise<AdmShapeFile | null> {
  if (cache.has(iso3)) return cache.get(iso3)!;
  try {
    const r = await fetch(`/atlas/adm1-shapes/${iso3}.json`);
    if (!r.ok) return null;
    const j = (await r.json()) as AdmShapeFile;
    cache.set(iso3, j);
    return j;
  } catch {
    return null;
  }
}

export function StateOutlineLayer({ iso3, selectedCode, onSelectState, reducedMotion = false, onLoadedChange }: Props) {
  const [shapes, setShapes] = useState<AdmShapeFile | null>(null);
  const [mountedAt, setMountedAt] = useState<number>(() => performance.now());

  useEffect(() => {
    if (!iso3) {
      setShapes(null);
      onLoadedChange?.(false);
      return;
    }
    let cancelled = false;
    onLoadedChange?.(false);
    loadShapes(iso3).then((s) => {
      if (cancelled) return;
      setShapes(s);
      setMountedAt(performance.now());
      onLoadedChange?.(!!s && s.iso3 === iso3);
    });
    return () => { cancelled = true; };
  }, [iso3, onLoadedChange]);

  if (!iso3 || !shapes) return null;

  return (
    <g id="adm1-outlines" data-iso3={iso3} data-has-selection={selectedCode ? "true" : "false"} aria-label={`ADM1 units of ${iso3}`}>
      <style>{`
        #adm1-outlines .adm1-unit {
          fill: rgba(17, 69, 126, 0.04);
          stroke: rgba(17, 69, 126, 0.55);
          stroke-width: 0.8;
          cursor: pointer;
          pointer-events: all;
          outline: none;
          -webkit-tap-highlight-color: transparent;
          transition: stroke 160ms ease, stroke-opacity 160ms ease, fill 160ms ease, opacity 200ms ease;
        }
        #adm1-outlines .adm1-unit:focus { outline: none; }
        #adm1-outlines .adm1-unit:hover,
        #adm1-outlines .adm1-unit:focus-visible {
          stroke: rgba(17, 69, 126, 1);
          fill: rgba(17, 69, 126, 0.12);
          outline: none;
        }
        #adm1-outlines .adm1-unit.is-selected {
          stroke: rgba(255, 255, 255, 1);
          stroke-width: 1.6;
          fill: rgba(17, 69, 126, 0.55);
          filter: drop-shadow(0 0 8px rgba(17, 69, 126, 0.85));
        }
        /* When any state is selected, siblings fade so the chosen one reads
           cleanly. Hover on a dimmed sibling restores it for affordance. */
        #adm1-outlines[data-has-selection="true"] .adm1-unit:not(.is-selected) {
          opacity: 0.3;
        }
        #adm1-outlines[data-has-selection="true"] .adm1-unit:not(.is-selected):hover {
          opacity: 0.85;
        }
        @keyframes adm1-fade-in {
          from { opacity: 0; transform: translateY(0.3px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @media (prefers-reduced-motion: reduce) {
          .adm1-unit { animation: none !important; }
        }
      `}</style>
      {shapes.units.map((u, idx) => {
        const delay = reducedMotion ? 0 : Math.min(120, idx * 6);
        const style: React.CSSProperties = reducedMotion
          ? { opacity: 1 }
          : {
              animation: `adm1-fade-in 200ms ease-out ${delay}ms both`,
            };
        const isSelected = selectedCode === u.code;
        return (
          <path
            key={`${shapes.iso3}-${u.code}-${idx}`}
            d={u.path}
            data-code={u.code}
            data-name={u.name}
            className={`adm1-unit ${isSelected ? "is-selected" : ""}`}
            vectorEffect="non-scaling-stroke"
            style={style}
            role="button"
            tabIndex={0}
            aria-label={u.name}
            onClick={(e) => {
              e.stopPropagation();
              onSelectState({ iso3: shapes.iso3, code: u.code, name: u.name, centroid: u.centroid });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                onSelectState({ iso3: shapes.iso3, code: u.code, name: u.name, centroid: u.centroid });
              }
            }}
          />
        );
      })}
      {/* mountedAt referenced to keep React from collapsing the effect on
          fast-fire re-focus into same country */}
      <desc data-mounted-at={mountedAt} />
    </g>
  );
}
