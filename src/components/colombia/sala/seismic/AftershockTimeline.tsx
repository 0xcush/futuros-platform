import { useMemo } from "react";
import { Traced } from "@/components/Traced";
import { useCalmEntry, useDrawIn } from "@/components/colombia/shared/motion";
import { useLang, useT } from "@/i18n/I18nProvider";
import {
  buildTimeline,
  depthToken,
  formatHoursAfter,
  type CatalogEvent,
} from "./seismic-deep-model";

/** Chart box in SVG units. Rendered at 100% width, so these are proportions. */
const W = 560;
const H = 168;
const PAD = { top: 16, right: 10, bottom: 24, left: 26 };

const DEPTH_BANDS: ReadonlyArray<{ token: string; labelKey: string }> = [
  { token: "var(--seq-3)", labelKey: "colombia-l.depth.b1" },
  { token: "var(--seq-5)", labelKey: "colombia-l.depth.b2" },
  { token: "var(--seq-8)", labelKey: "colombia-l.depth.b3" },
  { token: "var(--seq-11)", labelKey: "colombia-l.depth.b4" },
  { token: "var(--seq-13)", labelKey: "colombia-l.depth.b5" },
];

/**
 * Magnitude-vs-time stem chart of the catalogued sequence.
 *
 * Every stem is one USGS-catalogued event; fill encodes hypocentral depth on
 * the sequential ramp (deeper = darker — this sequence is intraslab, ~100 km,
 * which is why an M7.4 was survivable). The catalogue is teleseismic and
 * therefore a floor on the aftershock count; the note below the chart says so
 * every time the chart renders, because a sparse stem plot would otherwise
 * read as "only two aftershocks".
 */
export function AftershockTimeline({ events }: { events: readonly CatalogEvent[] | undefined }) {
  const t = useT();
  const { lang } = useLang();
  const layout = useMemo(() => buildTimeline(events ?? []), [events]);
  // The sequence draws itself once, in catalogue order — the stems rise, the
  // marks fade with them. It never replays: an aftershock plot that re-animated
  // on every re-render would read as new seismicity.
  const drawIn = useDrawIn();
  const entry = useCalmEntry();

  const fmtMag = useMemo(
    () => new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    [lang],
  );
  const fmtInt = useMemo(() => new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }), [lang]);

  const x = (u: number) => PAD.left + u * (W - PAD.left - PAD.right);
  const y = (u: number) => H - PAD.bottom - u * (H - PAD.top - PAD.bottom);
  const baseline = y(0);

  const usedTokens = new Set(layout.points.map((p) => depthToken(p.event.depth_km)));
  const span = layout.hoursDomain[1] - layout.hoursDomain[0] || 1;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="kicker">{t("colombia-l.timeline.title")}</h3>
        <span className="font-mono text-[10px] text-[var(--ink-2)]">
          <Traced
            display={t("colombia-l.timeline.count", { count: layout.points.length })}
            cite="col-usgs-aftershock-catalog-2026"
          />
        </span>
      </div>

      {layout.points.length === 0 ? (
        <div className="mt-2 border border-[var(--hairline)] rounded-[2px] px-3 py-2 kicker text-[var(--ink-3)]">
          {t("colombia-l.timeline.empty")}
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="mt-2 w-full h-auto"
          role="img"
          aria-label={t("colombia-l.timeline.aria")}
        >
          {/* Integer-magnitude gridlines. */}
          {layout.magTicks.map((m) => {
            const gy = y((m - layout.magDomain[0]) / (layout.magDomain[1] - layout.magDomain[0]));
            return (
              <g key={m}>
                <line x1={PAD.left} x2={W - PAD.right} y1={gy} y2={gy} stroke="var(--hairline-2)" strokeWidth={1} />
                <text x={PAD.left - 4} y={gy + 3} textAnchor="end" fontSize={9} fill="var(--ink-3)" fontFamily="var(--font-mono, monospace)">
                  {m}
                </text>
              </g>
            );
          })}

          {/* Baseline + hour ticks. */}
          <line x1={PAD.left} x2={W - PAD.right} y1={baseline} y2={baseline} stroke="var(--hairline)" strokeWidth={1} />
          {layout.hourTicks.map((h) => {
            const tx = x((h - layout.hoursDomain[0]) / span);
            return (
              <g key={h}>
                <line x1={tx} x2={tx} y1={baseline} y2={baseline + 3} stroke="var(--hairline)" strokeWidth={1} />
                <text x={tx} y={baseline + 13} textAnchor="middle" fontSize={9} fill="var(--ink-3)" fontFamily="var(--font-mono, monospace)">
                  {formatHoursAfter(h)}
                </text>
              </g>
            );
          })}

          {/* One stem per catalogued event. */}
          {layout.points.map((p, i) => {
            const px = x(p.x);
            const py = y(p.y);
            const isMain = p.event.is_mainshock;
            return (
              <g key={p.event.event_id} className={entry}>
                <title>
                  {`M${fmtMag.format(p.event.magnitude)} ${p.event.magnitude_type} · ${fmtInt.format(p.event.depth_km)} km · ${formatHoursAfter(p.event.hours_after_mainshock)} · ${p.event.place}`}
                </title>
                <line
                  x1={px}
                  x2={px}
                  y1={baseline}
                  y2={py}
                  stroke={depthToken(p.event.depth_km)}
                  strokeWidth={isMain ? 2 : 1.5}
                  {...drawIn(i)}
                />
                <circle cx={px} cy={py} r={isMain ? 5 : 3.5} fill={depthToken(p.event.depth_km)} stroke="var(--bg)" strokeWidth={1} />
                {layout.points.length <= 12 && (
                  <text
                    x={px}
                    y={py - (isMain ? 9 : 7)}
                    textAnchor={p.x > 0.92 ? "end" : "middle"}
                    fontSize={9}
                    fill={isMain ? "var(--ink)" : "var(--ink-2)"}
                    fontFamily="var(--font-mono, monospace)"
                  >
                    {`M${fmtMag.format(p.event.magnitude)}${isMain ? ` ${p.event.magnitude_type}` : ""}` /* @traced-axis — chart mark label; the catalog is cited at the section header */}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}

      {layout.points.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="kicker text-[var(--ink-3)]">{t("colombia-l.timeline.depth_legend")}</span>
          {DEPTH_BANDS.filter((b) => usedTokens.has(b.token)).map((b) => (
            <span key={b.labelKey} className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 border border-[var(--hairline)]" style={{ backgroundColor: b.token }} aria-hidden />
              <span className="font-mono text-[9px] text-[var(--ink-3)]">{t(b.labelKey)}</span>
            </span>
          ))}
        </div>
      )}

      <p className="mt-2 text-[10px] leading-relaxed text-[var(--ink-3)]">
        {t("colombia-l.timeline.floor_note")}
      </p>
    </div>
  );
}
