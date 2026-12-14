import { useMemo, useState } from "react";
import { Traced } from "@/components/Traced";
import { severityColor } from "@/components/colombia/shared/SeverityDot";
import {
  COLOMBIA_EASE,
  COLOMBIA_MOTION,
  useReducedMotionSafe,
} from "@/components/colombia/shared/motion";
import {
  COLOMBIA_CONTEXT_SHAPES,
  COLOMBIA_DEPT_SHAPES,
  COLOMBIA_MAP_VIEWBOX,
  projectColombia,
} from "@/data/colombia-shapes";
import { useLang, useT } from "@/i18n/I18nProvider";
import {
  COLOMBIA_EPICENTER,
  type AffectedZone,
  type ColombiaAffectedDeptCode,
} from "@/types/colombia";
import { splitZones } from "./zone-model";

/**
 * The department drill-down map.
 *
 * Pure SVG over pre-projected paths, same approach as MapPane on /atlas: no
 * tiles, no token, no runtime projection library. The choropleth is bound to
 * `AffectedZone.severity` through the shared `--seq-*` ramp, so the dot in a
 * table row and the fill on the map can never drift apart.
 *
 * All 14 affected departments render and drill down; the severity ramp itself
 * de-emphasizes the periphery (severity 1–2 reads near-white). Non-affected
 * departments are drawn first, in the quietest ink available, and clipped by
 * the viewBox — without them the affected block reads as floating shapes with
 * no country around them.
 */
/** Ceiling on the drill-down zoom: past this the simplified outlines show. */
const MAX_ZOOM = 2.4;
/** Breathing room around the selected department, as a multiple of its bbox. */
const ZOOM_PAD = 1.45;

/** Five decimals: enough that rounding the scale cannot drift the centre. */
const round = (n: number) => Math.round(n * 1e5) / 1e5;

/**
 * The CSS transform that centres one department in the map viewport.
 *
 * A CSS transform on an SVG group (`transform-box: view-box`,
 * `transform-origin: 0 0`) scales about the viewBox corner `O`, so it maps
 * `p ↦ T + O + k(p − O)`. We want `p ↦ k(p − c) + m` — the department's centre
 * `c` landing on the viewport centre `m` — which fixes `T = m − k·c − O(1 − k)`.
 * Exported for `dept-zoom.test.ts`, which checks that arithmetic rather than
 * trusting it.
 */
export function deptZoomTransform(
  bbox: readonly [number, number, number, number] | null,
  viewBox: string = COLOMBIA_MAP_VIEWBOX,
): string {
  if (!bbox) return "none";
  const [vx, vy, vw, vh] = viewBox.split(" ").map(Number);
  const [x, y, w, h] = bbox;
  const k = Math.max(1, Math.min(MAX_ZOOM, Math.min(vw / (w * ZOOM_PAD), vh / (h * ZOOM_PAD))));
  const cx = x + w / 2;
  const cy = y + h / 2;
  const tx = vx + vw / 2 - k * cx - vx * (1 - k);
  const ty = vy + vh / 2 - k * cy - vy * (1 - k);
  return `translate(${round(tx)}px, ${round(ty)}px) scale(${round(k)})`;
}

export function DeptMap({
  zones,
  selected,
  onSelect,
}: {
  zones: readonly AffectedZone[] | undefined;
  selected: ColombiaAffectedDeptCode | null;
  onSelect: (code: ColombiaAffectedDeptCode | null) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const [hovered, setHovered] = useState<ColombiaAffectedDeptCode | null>(null);

  const { departments, municipalities } = useMemo(() => splitZones(zones), [zones]);
  const byCode = useMemo(
    () => new Map(departments.map((d) => [d.dept_code, d])),
    [departments],
  );

  const epicenter = projectColombia(COLOMBIA_EPICENTER.lng, COLOMBIA_EPICENTER.lat);
  const shown = hovered ?? selected;
  const shownZone = shown ? byCode.get(shown) : undefined;

  // Drill-down zoom, on the same curve and the same 600–800ms band as the atlas
  // pane transition — the map and the panes must read as one movement.
  const reduced = useReducedMotionSafe();
  const zoom = useMemo(() => {
    const shape = selected
      ? COLOMBIA_DEPT_SHAPES.find((s) => s.dept_code === selected)
      : undefined;
    return deptZoomTransform(shape?.bbox ?? null);
  }, [selected]);

  return (
    <div className="relative">
      <svg
        viewBox={COLOMBIA_MAP_VIEWBOX}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-auto max-h-[62svh]"
        role="img"
        aria-label={t("colombia-a.map.aria")}
      >
        <g
          style={{
            transform: zoom,
            transformBox: "view-box",
            transformOrigin: "0 0",
            transition: reduced ? undefined : `transform ${COLOMBIA_MOTION.pane}ms ${COLOMBIA_EASE}`,
          }}
        >
        <g aria-hidden>
          {COLOMBIA_CONTEXT_SHAPES.map((s) => (
            <path
              key={s.adm1}
              d={s.path}
              fill="var(--bg-soft)"
              stroke="var(--hairline-2)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </g>

        {COLOMBIA_DEPT_SHAPES.map((shape) => {
          const zone = byCode.get(shape.dept_code);
          const isSelected = selected === shape.dept_code;
          const isHovered = hovered === shape.dept_code;
          return (
            <path
              key={shape.dept_code}
              d={shape.path}
              fill={zone ? severityColor(zone.severity) : "var(--bg-soft)"}
              fillOpacity={selected && !isSelected ? 0.45 : 1}
              stroke={isSelected || isHovered ? "var(--accent)" : "var(--hairline)"}
              strokeWidth={isSelected ? 2 : 1}
              vectorEffect="non-scaling-stroke"
              // Hover reads as a stroke taking the accent and the fill settling,
              // in one interaction beat (120ms) — never a size or position change.
              className="cursor-pointer transition-[fill,fill-opacity,stroke,stroke-width] duration-[120ms] ease-[cubic-bezier(0.4,0,0.2,1)]"
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              aria-label={`${shape.name}${zone ? ` · ${t(`colombia.severity.${zone.severity}`)}` : ""}`}
              onMouseEnter={() => setHovered(shape.dept_code)}
              onMouseLeave={() => setHovered((h) => (h === shape.dept_code ? null : h))}
              onFocus={() => setHovered(shape.dept_code)}
              onBlur={() => setHovered((h) => (h === shape.dept_code ? null : h))}
              onClick={() => onSelect(isSelected ? null : shape.dept_code)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(isSelected ? null : shape.dept_code);
                }
              }}
            />
          );
        })}

        {/* Municipality centroids. Muted everywhere, lit for the open department. */}
        <g aria-hidden>
          {municipalities.map((m) => {
            if (m.lat == null || m.lng == null) return null;
            const [x, y] = projectColombia(m.lng, m.lat);
            const lit = !selected || m.dept_code === selected;
            return (
              <circle
                key={m.municipality_code}
                cx={x}
                cy={y}
                r={2 + m.severity * 0.9}
                fill="var(--ink)"
                fillOpacity={lit ? 0.55 : 0.15}
                stroke="var(--bg)"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </g>

        {/* Epicenter. A cross, not a pin: it marks a coordinate, not a place. */}
        <g aria-hidden transform={`translate(${epicenter[0]} ${epicenter[1]})`}>
          <circle r={9} fill="none" stroke="var(--ink)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <path
            d="M-14 0H14M0 -14V14"
            stroke="var(--ink)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        </g>
        </g>
      </svg>

      {/* Hover / selection readout, framed like the atlas geography chip. */}
      {shownZone && (
        <div className="pointer-events-none absolute top-2 left-2 bg-[var(--bg)]/90 border border-[var(--hairline)] px-3 py-2 backdrop-blur-sm max-w-[16rem]">
          <div className="kicker text-[var(--accent)]">{t("colombia-a.map.title")}</div>
          <div className="font-mono text-sm text-[var(--ink)] mt-0.5 truncate">
            {shownZone.dept_name}
          </div>
          <div className="font-mono text-[10px] text-[var(--ink-2)] mt-0.5">
            {t(`colombia.severity.${shownZone.severity}`)}
            {shownZone.epicentro_km != null &&
              ` · ${t("colombia-a.map.distance", { km: new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(shownZone.epicentro_km) })}` /* @traced-axis — geometric distance derived from coordinates, not a published claim */}
          </div>
          {shownZone.stats && (
            <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5">
              <MiniStat
                label={t("colombia-a.kpi.dead")}
                value={shownZone.stats.dead}
                lang={lang}
              />
              <MiniStat
                label={t("colombia-a.kpi.missing")}
                value={shownZone.stats.missing}
                lang={lang}
              />
              <MiniStat
                label={t("colombia-a.kpi.people_affected")}
                value={shownZone.stats.people_affected}
                lang={lang}
              />
              <MiniStat
                label={t("colombia-a.kpi.homes_destroyed")}
                value={shownZone.stats.homes_destroyed}
                lang={lang}
              />
            </dl>
          )}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex items-center gap-2">
          <span className="kicker text-[var(--ink-3)]">{t("colombia-a.map.legend")}</span>
          <span className="flex items-center gap-1">
            {([1, 2, 3, 4, 5] as const).map((s) => (
              <span key={s} className="flex items-center gap-1">
                <span
                  className="w-2.5 h-2.5 border border-[var(--hairline)]"
                  style={{ backgroundColor: severityColor(s) }}
                  aria-hidden
                />
                <span className="font-mono text-[9px] text-[var(--ink-3)]">{s}</span>
              </span>
            ))}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
            <span aria-hidden>✛</span> {t("colombia-a.map.epicenter")}{" "}
            <Traced
              display={t("colombia-a.map.epicenter_detail", {
                mag: new Intl.NumberFormat(lang, { minimumFractionDigits: 1 }).format(
                  COLOMBIA_EPICENTER.magnitude,
                ),
                depth: COLOMBIA_EPICENTER.depth_km,
              })}
              cite="col-sgc-epicentro-2026-08-10"
            />
          </span>
          {selected && (
            <button
              type="button"
              onClick={() => onSelect(null)}
              className="kicker border border-[var(--hairline)] px-2 py-1 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
            >
              ← {t("colombia-a.map.clear")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function MiniStat({
  label,
  value,
  lang,
}: {
  label: string;
  value: number | undefined;
  lang: string;
}) {
  if (value == null) return null;
  return (
    <div>
      <dt className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)] truncate">
        {label}
      </dt>
      <dd className="font-mono text-[11px] text-[var(--ink)] tabular-nums">
        {new Intl.NumberFormat(lang).format(value) /* @traced-sim — fixture zone stats (demo reparto) */}
      </dd>
    </div>
  );
}
