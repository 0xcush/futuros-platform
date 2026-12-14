import { useMemo } from "react";
import { CountUp, useInViewOnce, useReducedMotionSafe } from "@/components/colombia/shared/motion";
import { useT } from "@/i18n/I18nProvider";
import type { InstitutoContent, InstitutoLang } from "@/lib/instituto-content";
import { GAUGE_LABEL_R, arcPath, gaugeAngle, gaugeLabelAngles, gaugeTicks, polar, round } from "./geometry";

type Gap = InstitutoContent["gap"];

/**
 * II · La brecha. A 240° dial out of `max`: the threshold, the three leaders
 * above it, and the band where the rest of the region sits. The SVG is
 * decorative; the same facts are a visually hidden list.
 */
export function GapGauge({ gap, lang }: { gap: Gap; lang: InstitutoLang }) {
  const t = useT();
  const reduced = useReducedMotionSafe();
  const { ref, seen } = useInViewOnce<HTMLDivElement>(!reduced);
  const nf = useMemo(() => new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), [lang]);
  const nInt = useMemo(() => new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }), [lang]);
  const max = gap.max || 100;
  const above = gap.leaders.filter((l) => l.value > gap.threshold);
  const ticks = gaugeTicks(max, max / 10);
  const lo = gaugeAngle(0, max);
  const th = gaugeAngle(gap.threshold, max);
  const hi = gaugeAngle(max, max);
  const leaderAngles = gap.leaders.map((l) => gaugeAngle(l.value, max));
  const labelAngles = gaugeLabelAngles(leaderAngles, th);
  const thLabel = polar(th, 158);
  const zero = polar(lo, 158);
  const full = polar(hi, 158);

  return (
    <div className="inst-gauge">
      <div className="inst-gauge-dial">
        <svg viewBox="-172 -172 344 262" aria-hidden focusable="false">
          <path d={arcPath({ start: lo, end: th }, 108, 124)} className="inst-gauge-rest" />
          <path d={arcPath({ start: th, end: hi }, 122, 124)} className="inst-gauge-above" />
          {ticks.map((k) => {
            const a = polar(k.angle, 134);
            const b = polar(k.angle, k.major ? 146 : 141);
            return <line key={k.value} x1={round(a.x)} y1={round(a.y)} x2={round(b.x)} y2={round(b.y)} className="inst-gauge-tick" />;
          })}
          <text x={round(zero.x)} y={round(zero.y)} textAnchor="middle" dominantBaseline="middle" className="inst-gauge-num">
            {nInt.format(0)}
          </text>
          <text x={round(full.x)} y={round(full.y)} textAnchor="middle" dominantBaseline="middle" className="inst-gauge-num">
            {nInt.format(max)}
          </text>
          {(() => {
            const a = polar(th, 96);
            const b = polar(th, 152);
            return <line x1={round(a.x)} y1={round(a.y)} x2={round(b.x)} y2={round(b.y)} className="inst-gauge-th" />;
          })()}
          <text x={round(thLabel.x)} y={round(thLabel.y)} textAnchor="middle" dominantBaseline="middle" className="inst-gauge-num is-th">
            {nInt.format(gap.threshold)}
          </text>
          {gap.leaders.map((l, i) => {
            const ang = leaderAngles[i]!;
            const a = polar(ang, 104);
            const b = polar(ang, 132);
            const lab = polar(labelAngles[i]!, GAUGE_LABEL_R);
            return (
              <g key={l.country} className="inst-gauge-leader">
                <line x1={round(a.x)} y1={round(a.y)} x2={round(b.x)} y2={round(b.y)} />
                <circle cx={round(b.x)} cy={round(b.y)} r={3} />
                <text x={round(lab.x)} y={round(lab.y)} textAnchor="middle" dominantBaseline="middle">
                  {l.country}
                </text>
              </g>
            );
          })}
          <text x={0} y={-6} textAnchor="middle" className="inst-gauge-big">
            {nInt.format(above.length)}
          </text>
          <text x={0} y={22} textAnchor="middle" className="inst-gauge-cap">
            {t("instituto.ui.above", { n: nInt.format(gap.threshold) })}
          </text>
        </svg>
      </div>

      <div ref={ref} className="inst-gauge-legend" aria-hidden>
        {gap.leaders.map((l) => {
          const text = nf.format(l.value);
          return (
            <div key={l.country} className="inst-gauge-row">
              <span className="inst-mono inst-accent">{l.country}</span>
              <span className="inst-gauge-label">{l.label}</span>
              <span className="inst-gauge-value">
                {seen ? (
                  <CountUp value={l.value} format={(n) => nf.format(n)}>
                    {text}
                  </CountUp>
                ) : (
                  <span className="inst-pending">{text}</span>
                )}
              </span>
            </div>
          );
        })}
        <div className="inst-gauge-row is-rest">
          <span className="inst-swatch" />
          <span className="inst-gauge-label">{gap.restLabel}</span>
          <span className="inst-gauge-value">{t("instituto.ui.below", { n: nInt.format(gap.threshold) })}</span>
        </div>
      </div>

      <ul className="sr-only">
        {gap.leaders.map((l) => (
          <li key={l.country}>
            {t("instituto.ui.score", { label: l.label, value: nf.format(l.value), max: nInt.format(max) })}
          </li>
        ))}
        <li>
          {gap.restLabel}: {t("instituto.ui.below", { n: nInt.format(gap.threshold) })}
        </li>
      </ul>

      {gap.source.url.trim() !== "" && (
        <a href={gap.source.url} target="_blank" rel="noopener noreferrer" className="inst-chip tap-target">
          <span className="kicker">{t("instituto.ui.source")}</span>
          <span>{gap.source.label}</span>
          <span aria-hidden>↗</span>
        </a>
      )}
    </div>
  );
}
