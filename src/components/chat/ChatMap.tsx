// The chat's map.
//
// "El mapa es lo que yo quería." Charts shipped a while ago; maps did not, and a
// competing tool showed a map for the same question. The blocker was never the
// payload: `MapPane` is a single-focus, atlas-store-coupled component that
// cannot be dropped into an answer bubble, so chat had no geography at all.
//
// This is a small, self-contained choropleth over the SAME pre-projected country
// paths the atlas uses (`/atlas/shapes.js` → `window.ATLAS_SHAPES`, loaded once
// from index.html). No tiles, no token, no store: it takes cited datapoints and
// draws them, and a click hands the country back to the conversation so
// narrowing the scope is an INTERACTION, not a re-typed question.
//
// Rules it keeps:
//  · It renders only values a tool returned; every datapoint keeps its citation.
//  · Countries with no value stay unfilled and are not clickable — an absent
//    value must never read as a low one.
//  · If the shapes file has not loaded, the caller falls back to the bar chart.
//    The figures are always in the prose and the bars; the map is an addition.

import { useEffect, useMemo, useState } from "react";
import { COUNTRIES, EXTRA_COUNTRY_NAMES } from "@/data/geographies";
import { countryName } from "@/lib/localize-geo";
import type { Lang } from "@/i18n/I18nProvider";

interface ShapeCountry {
  iso3: string;
  name: string;
  path: string;
}
interface AtlasShapes {
  width: number;
  height: number;
  countries: Record<string, ShapeCountry>;
}

/** One mapped datapoint: an ISO3 the corpus returned, its value and its cite. */
export interface MapDatum {
  iso: string;
  label: string;
  value: number;
  cite?: string;
}

/* ── label → ISO3 ─────────────────────────────────────────────────────────── */

const fold = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "");

/**
 * Country labels in an answer are written in the reader's language ("Brasil",
 * "Brazil", "México", "Mexico City"…), and the viz spec's `iso` field is
 * optional, so a bar chart usually arrives with names only. This resolves a
 * label to an ISO3 across all three UI languages plus the Natural Earth names
 * baked into the shapes file. Built once, module-scope.
 */
const LABEL_TO_ISO: Map<string, string> = (() => {
  const m = new Map<string, string>();
  const put = (name: string | undefined, iso: string) => {
    const k = name ? fold(name) : "";
    if (k && !m.has(k)) m.set(k, iso);
  };
  for (const c of COUNTRIES) {
    put(c.name, c.iso3);
    put(c.name_en, c.iso3);
    put(c.name_pt, c.iso3);
    put(c.shortName, c.iso3);
    put(c.shortName_en, c.iso3);
    put(c.shortName_pt, c.iso3);
    m.set(fold(c.iso3), c.iso3);
    m.set(fold(c.iso2), c.iso3);
  }
  for (const [iso, n] of Object.entries(EXTRA_COUNTRY_NAMES)) {
    put(n.name, iso);
    put(n.name_en, iso);
    put(n.name_pt, iso);
    m.set(fold(iso), iso);
  }
  return m;
})();

/** ISO3 for a chart label, or undefined when the label is not a country. */
export function isoForLabel(label: string | undefined): string | undefined {
  if (!label) return undefined;
  const direct = LABEL_TO_ISO.get(fold(label));
  if (direct) return direct;
  // "Brasil (2024)" / "México — norte": try the head of the label before any
  // parenthetical or separator, which is how the model usually annotates.
  const head = label.split(/[(,·—–\-|]/)[0];
  return head && head !== label ? LABEL_TO_ISO.get(fold(head)) : undefined;
}

/* ── geometry ─────────────────────────────────────────────────────────────── */

/** Bounds of a pre-projected M/L/Z path. The shapes file emits number PAIRS
 *  only (no curves, no arcs), so pairwise parsing is exact, not approximate. */
function pathBounds(d: string): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const nums = d.match(/-?\d+(?:\.\d+)?/g);
  if (!nums) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = parseFloat(nums[i]);
    const y = parseFloat(nums[i + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

// `window.ATLAS_SHAPES` is already declared globally by MapPane with its own
// (richer) type. Redeclaring it here would be a duplicate global augmentation
// with a different shape, so read it through a local cast instead.
const readShapes = (): AtlasShapes | null =>
  typeof window === "undefined"
    ? null
    : ((window as unknown as { ATLAS_SHAPES?: AtlasShapes }).ATLAS_SHAPES ?? null);

/** The shapes file is a plain `<script defer>` in index.html, so on a cold load
 *  it can land after the chat panel mounts. Poll briefly, then give up — the
 *  caller falls back to the bar view rather than showing an empty frame. */
export function useAtlasShapes(): AtlasShapes | null {
  const [shapes, setShapes] = useState<AtlasShapes | null>(readShapes);
  useEffect(() => {
    if (shapes || typeof window === "undefined") return;
    let cancelled = false;
    const timer = setInterval(() => {
      const s = readShapes();
      if (s && !cancelled) {
        setShapes(s);
        clearInterval(timer);
      }
    }, 80);
    const fail = setTimeout(() => {
      cancelled = true;
      clearInterval(timer);
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearTimeout(fail);
    };
  }, [shapes]);
  return shapes;
}

/* ── the map ──────────────────────────────────────────────────────────────── */

interface Props {
  data: MapDatum[];
  lang: Lang;
  /** Which direction is better — only used to mark the leader, never to recolor
   *  the ramp (intensity always means magnitude, so the key stays readable). */
  good?: "up" | "down";
  unit?: string;
  /** Number formatter shared with the bar view so both read identically. */
  format: (v: number) => string;
  /** A country was clicked: hand it back to the conversation. */
  onPick?: (iso: string, label: string) => void;
  /** Rendered under the map: the citation chips for the shown datapoints. */
  footer?: React.ReactNode;
  scaleLabel: string;
  hintLabel?: string;
}

export function ChatMap({ data, lang, good, unit, format, onPick, footer, scaleLabel, hintLabel }: Props) {
  const shapes = useAtlasShapes();
  const [hover, setHover] = useState<string | null>(null);

  const byIso = useMemo(() => {
    const m = new Map<string, MapDatum>();
    for (const d of data) if (!m.has(d.iso)) m.set(d.iso, d);
    return m;
  }, [data]);

  const view = useMemo(() => {
    if (!shapes) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const iso of byIso.keys()) {
      const c = shapes.countries?.[iso];
      if (!c?.path) continue;
      const b = pathBounds(c.path);
      if (!b) continue;
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    if (!Number.isFinite(minX)) return null;
    // Pad so the highlighted countries are read WITH their neighbours: a
    // choropleth of three islands floating in nothing is not a map.
    const w = Math.max(maxX - minX, 40);
    const h = Math.max(maxY - minY, 40);
    const padX = w * 0.22;
    const padY = h * 0.22;
    return { x: minX - padX, y: minY - padY, w: w + padX * 2, h: h + padY * 2 };
  }, [shapes, byIso]);

  if (!shapes || !view) return null;

  const values = data.map((d) => d.value);
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const best = good === "down" ? min : max;

  const intensity = (v: number) => 16 + Math.round(((v - min) / span) * 62); // 16-78%

  return (
    <div>
      <div className="relative overflow-hidden rounded-lg border border-[var(--hairline)] bg-[var(--paper-2)]">
        <svg
          viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
          preserveAspectRatio="xMidYMid meet"
          className="block h-[220px] w-full sm:h-[260px]"
          role="img"
          aria-label={scaleLabel}
        >
          {/* Context: every country the shapes file knows, drawn flat. A country
              with no datapoint is deliberately NOT filled — absence of data must
              never look like a low value. */}
          {Object.values(shapes.countries ?? {}).map((c) => {
            const datum = byIso.get(c.iso3);
            if (datum) return null;
            return (
              <path
                key={`ctx-${c.iso3}`}
                d={c.path}
                fill="var(--bg-3)"
                stroke="var(--hairline)"
                strokeWidth={0.5}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
          {[...byIso.entries()].map(([iso, d]) => {
            const c = shapes.countries?.[iso];
            if (!c?.path) return null;
            const isBest = d.value === best;
            const name = countryName(iso, lang) || d.label;
            return (
              <path
                key={iso}
                d={c.path}
                tabIndex={onPick ? 0 : -1}
                role={onPick ? "button" : undefined}
                aria-label={`${name}: ${format(d.value)}${unit ? ` ${unit}` : ""}`}
                onMouseEnter={() => setHover(iso)}
                onMouseLeave={() => setHover((h) => (h === iso ? null : h))}
                onFocus={() => setHover(iso)}
                onBlur={() => setHover((h) => (h === iso ? null : h))}
                onClick={onPick ? () => onPick(iso, name) : undefined}
                onKeyDown={
                  onPick
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onPick(iso, name);
                        }
                      }
                    : undefined
                }
                style={{
                  fill: `color-mix(in srgb, var(--color-accent) ${intensity(d.value)}%, transparent)`,
                  cursor: onPick ? "pointer" : "default",
                  outline: "none",
                }}
                stroke={hover === iso || isBest ? "var(--color-accent)" : "var(--hairline)"}
                strokeWidth={hover === iso ? 2 : isBest ? 1.4 : 0.6}
                vectorEffect="non-scaling-stroke"
              >
                <title>{`${name}: ${format(d.value)}${unit ? ` ${unit}` : ""}`}</title>
              </path>
            );
          })}
        </svg>
        {hover && byIso.has(hover) && (
          <div className="pointer-events-none absolute left-2 top-2 rounded-md border border-[var(--hairline)] bg-[var(--bg)] px-2 py-1 text-[11.5px] text-[var(--ink)] shadow-[var(--shadow-md)]">
            <span className="font-medium">{countryName(hover, lang) || byIso.get(hover)!.label}</span>{" "}
            <span className="font-mono tabular-nums">
              {format(byIso.get(hover)!.value)}
              {unit ? ` ${unit}` : ""}
            </span>
          </div>
        )}
      </div>

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
          <span
            aria-hidden
            className="inline-block h-2 w-14 rounded-sm"
            style={{
              background:
                "linear-gradient(to right, color-mix(in srgb, var(--color-accent) 16%, transparent), color-mix(in srgb, var(--color-accent) 78%, transparent))",
            }}
          />
          {scaleLabel}
        </span>
        {footer}
      </div>
      {hintLabel && onPick && (
        <p className="mt-1 text-[10.5px] text-[var(--ink-3)]">{hintLabel}</p>
      )}
    </div>
  );
}
