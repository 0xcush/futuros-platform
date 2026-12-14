import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useT } from "@/i18n/I18nProvider";
import type { InstitutoContent } from "@/lib/instituto-content";
import { arcPath, polar, ringSpans, round } from "./geometry";

type Themes = InstitutoContent["themes"];

const SPANS = ringSpans(10, 4);
const pad2 = (n: number) => String(n).padStart(2, "0");

/** The ten themes as a ring: marked arcs take the accent, the hovered one is outlined. */
export function ThemeRing({
  themes,
  selected,
  active,
}: {
  themes: Themes;
  selected: readonly number[];
  active: number | null;
}) {
  const sel = new Set(selected);
  return (
    <div className="inst-theme-ring">
      <svg viewBox="-200 -200 400 400" aria-hidden focusable="false">
        <circle r={186} className="inst-hair" />
        {SPANS.map((s) => {
          const n = s.index + 1;
          const on = sel.has(n);
          const lab = polar(s.mid, 172);
          return (
            <g key={n} className={`inst-tarc${on ? " is-sel" : ""}${active === n ? " is-active" : ""}`}>
              <path
                d={arcPath(s, 116, 152)}
                style={{ "--arc": on ? "var(--accent)" : `var(${s.index % 2 ? "--ox-200" : "--ox-150"})` } as CSSProperties}
              />
              <text x={round(lab.x)} y={round(lab.y)} textAnchor="middle" dominantBaseline="middle">
                {pad2(n)}
              </text>
            </g>
          );
        })}
        <circle r={104} className="inst-hair" />
      </svg>
      <div className="inst-theme-core">
        <div className="kicker">{themes.crossCutting.title}</div>
        <div className="inst-theme-core-body">{themes.crossCutting.body}</div>
      </div>
    </div>
  );
}

/**
 * The theme list: one aria-pressed toggle per theme, a single tab stop with
 * arrow keys between toggles (roving tabindex), and a live counter.
 */
export function ThemeList({
  themes,
  selected,
  onToggle,
  onActive,
}: {
  themes: Themes;
  selected: readonly number[];
  onToggle: (n: number) => void;
  onActive: (n: number | null) => void;
}) {
  const t = useT();
  const id = useId();
  const [focus, setFocus] = useState(0);
  const btns = useRef<Array<HTMLButtonElement | null>>([]);
  const items = themes.items;
  const sel = new Set(selected);

  const move = (i: number) => {
    const next = (i + items.length) % items.length;
    setFocus(next);
    btns.current[next]?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      move(i + 1);
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      move(i - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      move(0);
    } else if (e.key === "End") {
      e.preventDefault();
      move(items.length - 1);
    }
  };

  return (
    <div>
      <ol className="inst-theme-list" onMouseLeave={() => onActive(null)}>
        {items.map((it, i) => {
          const on = sel.has(it.n);
          return (
            <li
              key={it.n}
              className={`inst-theme-item${on ? " is-sel" : ""}`}
              onMouseEnter={() => onActive(it.n)}
            >
              <span className="inst-theme-n" aria-hidden>
                {pad2(it.n)}
              </span>
              <div className="inst-theme-text">
                <h3 id={`${id}-t${it.n}`} className="inst-h3">
                  {it.title}
                </h3>
                <p className="inst-body">{it.blurb}</p>
                {it.questions.length > 0 && (
                  <ul className="inst-questions">
                    {it.questions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                ref={(el) => {
                  btns.current[i] = el;
                }}
                type="button"
                aria-pressed={on}
                aria-describedby={`${id}-t${it.n}`}
                tabIndex={i === focus ? 0 : -1}
                onFocus={() => {
                  setFocus(i);
                  onActive(it.n);
                }}
                onBlur={() => onActive(null)}
                onKeyDown={(e) => onKey(e, i)}
                onClick={() => onToggle(it.n)}
                className={`inst-toggle tap-target${on ? " is-on" : ""}`}
              >
                {on ? t("instituto.ui.marked") : t("instituto.ui.mark")}
              </button>
            </li>
          );
        })}
      </ol>
      <p className="inst-counter" aria-live="polite">
        {t("instituto.ui.counter", { n: sel.size })}
      </p>
    </div>
  );
}
