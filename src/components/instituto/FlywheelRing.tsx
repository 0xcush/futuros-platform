import { useRef } from "react";
import { useT } from "@/i18n/I18nProvider";
import type { InstitutoContent } from "@/lib/instituto-content";
import { flywheelNodes, polar, round, strokeArc, TAU } from "./geometry";
import { useInView, useMedia, usePageVisible, useScrollStep } from "./useScrollStep";

type Flywheel = InstitutoContent["flywheel"];

/** The five ordinal stage tokens, in order. The flywheel is the only place they appear. */
export const TOC = ["--toc-input", "--toc-activity", "--toc-output", "--toc-outcome", "--toc-impact"] as const;
const R = 110;
const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * The flywheel ring. The marching dash on the track is the page's one
 * continuous loop: it runs only while the ring is on screen, the tab is
 * visible and motion is allowed.
 */
export function FlywheelRing({
  count,
  active,
  verb,
  reduced,
}: {
  count: number;
  active: number;
  verb: string;
  reduced: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref);
  const visible = usePageVisible();
  const running = !reduced && inView && visible;
  const nodes = flywheelNodes(count, R);
  const seg = TAU / Math.max(1, count);

  return (
    <div ref={ref} className={`inst-fly-ring${running ? " is-running" : ""}`}>
      <svg viewBox="-160 -160 320 320" aria-hidden focusable="false">
        <circle r={R} className="inst-fly-track" />
        <circle r={R} className="inst-fly-dash" />
        {nodes.map((n, i) => (
          <path
            key={`s${i}`}
            d={strokeArc(n.angle + 0.16, n.angle + seg - 0.16, R)}
            className={`inst-fly-seg${i === active ? " is-active" : ""}`}
            style={{ stroke: `var(${TOC[i % TOC.length]})` }}
          />
        ))}
        {nodes.map((n, i) => {
          const lab = polar(n.angle, R + 30);
          return (
            <g key={`n${i}`} className={`inst-fly-node${i === active ? " is-active" : ""}`}>
              <circle cx={n.x} cy={n.y} r={i === active ? 13 : 8} style={{ fill: `var(${TOC[i % TOC.length]})` }} />
              <text x={round(lab.x)} y={round(lab.y)} textAnchor="middle" dominantBaseline="middle">
                {pad2(i + 1)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="inst-fly-core">
        <div className="kicker">
          {pad2(active + 1)} / {pad2(count)}
        </div>
        <div className="inst-fly-verb">{verb}</div>
      </div>
    </div>
  );
}

/**
 * IV · El volante. md and up: the ring stays sticky while the steps scroll
 * past it, with step buttons to jump. Below md: a vertical stepper.
 */
export function Flywheel({ flywheel, reduced }: { flywheel: Flywheel; reduced: boolean }) {
  const t = useT();
  const md = useMedia("(min-width: 768px)");
  const steps = flywheel.steps;
  const { active, register, jump } = useScrollStep(steps.length, md, reduced);
  const current = steps[active] ?? steps[0];

  if (!md) {
    return (
      <ol className="inst-stepper">
        {steps.map((s, i) => (
          <li key={s.n} className="inst-stepper-item">
            <span className="inst-stepper-dot" style={{ background: `var(${TOC[i % TOC.length]})` }} aria-hidden />
            <div>
              <div className="kicker">{t("instituto.ui.step", { n: s.n })}</div>
              <h3 className="inst-h3">{s.verb}</h3>
              <p className="inst-body">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
    );
  }

  return (
    <div className="inst-fly">
      <div className="inst-fly-sticky">
        <FlywheelRing count={steps.length} active={active} verb={current?.verb ?? ""} reduced={reduced} />
        <div className="inst-fly-buttons" role="group" aria-label={t("instituto.ui.steps")}>
          {steps.map((s, i) => (
            <button
              key={s.n}
              type="button"
              aria-current={i === active ? "step" : undefined}
              aria-label={`${t("instituto.ui.step", { n: s.n })}: ${s.verb}`}
              onClick={() => jump(i)}
              className={`inst-step-btn tap-target${i === active ? " is-active" : ""}`}
            >
              {pad2(s.n)}
            </button>
          ))}
        </div>
      </div>
      <ol className="inst-fly-steps">
        {steps.map((s, i) => (
          <li key={s.n} ref={register(i)} data-step={i} className={`inst-fly-step${i === active ? " is-active" : ""}`}>
            <div className="kicker">{t("instituto.ui.step", { n: s.n })}</div>
            <h3 className="inst-h3 inst-fly-step-verb">{s.verb}</h3>
            <p className="inst-body">{s.body}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
