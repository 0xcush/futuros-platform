import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { animate } from "framer-motion";
import { useLang } from "@/i18n/I18nProvider";

/**
 * The Colombia crisis suite's motion kit.
 *
 * One file so the suite has one vocabulary of movement instead of fifteen
 * hand-rolled transitions. Everything here obeys three rules:
 *
 *  1. **House timing only.** 120ms for a hover, 240ms for a state change,
 *     600–800ms for a layout pane or an entry reveal, always on
 *     `cubic-bezier(0.4, 0, 0.2, 1)` (STYLE_GUIDE §1 Motion).
 *  2. **Reduced motion is honored through {@link useReducedMotionSafe} and
 *     nowhere else.** Every helper below asks it first and returns the static
 *     result when the reader has asked for stillness — no ad-hoc `matchMedia`
 *     calls scattered through the suite, no animation that only the global CSS
 *     kill-switch catches.
 *  3. **Motion never withholds a number.** Counters keep the real value in the
 *     accessibility tree and in print while the tween runs, and bars carry their
 *     target width as a custom property so a printed page shows the bar, not an
 *     empty track. A disaster-response surface that prints a zero because a rAF
 *     never fired would be worse than one that never animated.
 *
 * The classes referenced here (`col-reveal`, `col-fade`, `col-draw`,
 * `col-count*`, `col-bar-grow`) live in `src/styles/global.css` under
 * "Colombia crisis suite — motion".
 */

/** The one curve. Matches `.pane-transition` and the atlas map zoom. */
export const COLOMBIA_EASE = "cubic-bezier(0.4, 0, 0.2, 1)";

/** Bezier control points of {@link COLOMBIA_EASE}, for JS-driven tweens. */
const EASE_POINTS: [number, number, number, number] = [0.4, 0, 0.2, 1];

/** House durations, in ms. Nothing in the suite invents a fourth number. */
export const COLOMBIA_MOTION = {
  /** Hover / press feedback. */
  interaction: 120,
  /** A state change the reader caused: status color, verdict, confirmation. */
  state: 240,
  /** Layout panes, map zoom, entry reveals, counters. */
  pane: 700,
} as const;

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";

function hasMatchMedia(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function";
}

function subscribeToReduceQuery(onChange: () => void): () => void {
  if (!hasMatchMedia()) return () => {};
  const mq = window.matchMedia(REDUCE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/**
 * `true` when the reader asked the OS for reduced motion — and on the server,
 * where the honest answer is "do not animate": static markup is what a crawler,
 * a print job and the render tests should see.
 *
 * This is the suite's single source of truth for motion consent. Read it here,
 * never from `matchMedia` at a call site.
 */
export function useReducedMotionSafe(): boolean {
  return useSyncExternalStore(
    subscribeToReduceQuery,
    () => (hasMatchMedia() ? window.matchMedia(REDUCE_QUERY).matches : true),
    () => true,
  );
}

/**
 * Fires once, the first time the element reaches the viewport.
 *
 * `active` is the motion consent: when it is false the hook reports "already
 * seen" so callers render their final state immediately and never observe.
 */
export function useInViewOnce<T extends Element>(active: boolean) {
  const ref = useRef<T | null>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    if (!active || seen) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -6% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [active, seen]);

  return { ref, seen: active ? seen : true } as const;
}

/** Is the element inside the viewport right now? Synchronous, no observer. */
function isOnScreen(el: Element): boolean {
  if (typeof window === "undefined") return false;
  const r = el.getBoundingClientRect();
  return (
    r.bottom > 0 &&
    r.top < (window.innerHeight || 0) &&
    r.right > 0 &&
    r.left < (window.innerWidth || 0)
  );
}

/**
 * A figure that counts up when the surface opens on it, and re-counts from the
 * old figure to the new one when the surface time-travels.
 *
 * `children` is the real, already-formatted node — a plain string, a
 * `<CopAmount/>`, a `<Traced/>` chip. It stays mounted the whole time and sets
 * the box, so the tween cannot shift a single pixel of layout, and it stays in
 * the accessibility tree and in print, so the true figure is never withheld.
 * The tweening digits ride an `aria-hidden` overlay on top.
 *
 * **Only figures on screen when the surface opens animate.** A counter's
 * pending state is a *printed number*, and a tile forty rows down the page
 * reading "0 puentes vehiculares" until someone scrolls to it is a false
 * figure — the one thing this platform exists not to publish. So what the
 * reader can see on arrival counts up; everything below the fold is already
 * true and stays that way. Nothing here fires on scroll.
 */
export function CountUp({
  value,
  format,
  children,
  duration = COLOMBIA_MOTION.pane,
  className,
}: {
  value: number;
  /** Formats a tween frame. Defaults to the reader's locale, no decimals. */
  format?: (n: number) => string;
  children: ReactNode;
  duration?: number;
  className?: string;
}) {
  const { lang } = useLang();
  const reduced = useReducedMotionSafe();
  const active = !reduced && Number.isFinite(value);
  const ref = useRef<HTMLSpanElement>(null);

  const nf = useMemo(() => new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }), [lang]);
  const overlay = useRef<HTMLSpanElement>(null);
  /** The figure the overlay is currently showing — the next tween starts here. */
  const shown = useRef(0);
  /** Has this counter ever animated? After the first run, value changes re-run it. */
  const started = useRef(false);
  const [running, setRunning] = useState(false);

  // A tween frame is the cited figure mid-flight, never a claim of its own: the
  // real value renders underneath it and carries the citation chip.
  const paint = (n: number) => (format ? format(n) : nf.format(n)); // @traced-axis

  // A layout effect, not an effect: React flushes the switch into the tween
  // before the browser paints, so the reader never sees the final figure flash
  // and reset to zero.
  useLayoutEffect(() => {
    if (!active) {
      setRunning(false);
      return;
    }
    if (!started.current) {
      started.current = true;
      if (!ref.current || !isOnScreen(ref.current)) {
        // Below the fold on arrival: no tween, ever. The figure is simply true.
        shown.current = value;
        return;
      }
    }
    const start = shown.current;
    if (start === value) {
      setRunning(false);
      return;
    }
    setRunning(true);
    const controls = animate(start, value, {
      duration: duration / 1000,
      ease: EASE_POINTS,
      onUpdate: (n) => {
        shown.current = n;
        if (overlay.current) overlay.current.textContent = paint(n);
      },
      onComplete: () => {
        shown.current = value;
        setRunning(false);
      },
    });
    return () => controls.stop();
    // `paint` is rebuilt every render by design; the tween reads the closure it
    // captured when it started, which is the formatter of that same render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, value, duration]);

  if (!active) return <>{children}</>;

  return (
    <span ref={ref} className={`col-count tabular-nums ${className ?? ""}`}>
      <span className={running ? "col-count-value" : undefined}>{children}</span>
      {running && (
        <span ref={overlay} className="col-count-overlay" aria-hidden>
          {paint(shown.current)}
        </span>
      )}
    </span>
  );
}

/**
 * Entry reveal for a group of cards or rows.
 *
 * `stagger` — the default — fades each direct child in over 240ms with a 4px
 * rise, 40ms apart. `group` fades the container as one, with no movement: that
 * is the form for virtualized lists (a per-row transform would fight the
 * absolute positioning) and for the sober surfaces, where a staggered cascade
 * of missing-person results would be exactly the wrong register.
 *
 * Passing `trigger` re-runs the reveal when the value changes — a filter
 * change, a new result set — by remounting the container.
 */
export function RevealGroup({
  children,
  className,
  mode = "stagger",
  trigger,
  as: Tag = "div",
  style,
  role,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  mode?: "stagger" | "group";
  trigger?: string | number;
  as?: "div" | "ul" | "ol" | "section";
  style?: CSSProperties;
  role?: string;
  "aria-label"?: string;
}) {
  const reduced = useReducedMotionSafe();
  const animation = reduced ? "" : mode === "group" ? "col-fade" : "col-reveal";
  return (
    <Tag
      key={trigger}
      className={[className, animation].filter(Boolean).join(" ")}
      style={style}
      role={role}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/** Props for one stroked SVG element that should draw itself in. */
export interface DrawInProps {
  pathLength?: number;
  strokeDasharray?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * Draw-in for SVG strokes, via `stroke-dashoffset`.
 *
 * `pathLength={1}` normalizes every path to a unit length, so one dash pattern
 * covers a sankey band, a stem and a rule alike without measuring geometry at
 * runtime. Returns nothing at all under reduced motion — the stroke is simply
 * there.
 */
export function useDrawIn(): (index?: number) => DrawInProps {
  const reduced = useReducedMotionSafe();
  return useMemo(() => {
    if (reduced) return () => ({});
    return (index = 0) => ({
      pathLength: 1,
      strokeDasharray: 1,
      className: "col-draw",
      style: { animationDelay: `${Math.min(index, 12) * 30}ms` },
    });
  }, [reduced]);
}

/**
 * A progress / occupancy bar that grows to its width once, when it is first
 * read. The target rides `--col-bar-target` so print and reduced motion both
 * render the full bar without waiting for a frame that may never come.
 */
export function useBarGrow(pct: number, duration = COLOMBIA_MOTION.pane) {
  const reduced = useReducedMotionSafe();
  const { ref, seen } = useInViewOnce<HTMLDivElement>(!reduced);
  const target = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  const width = `${seen ? target : 0}%`;
  return {
    ref,
    className: "col-bar-grow",
    style: {
      "--col-bar-target": `${target}%`,
      width,
      transition: reduced ? undefined : `width ${duration}ms ${COLOMBIA_EASE}`,
    } as CSSProperties,
  } as const;
}

/**
 * The class for something that has just resolved — a verdict, a chain
 * confirmation, a result set. One 240ms fade, no movement, no pulse. Disaster
 * response does not celebrate.
 */
export function useCalmEntry(): string {
  return useReducedMotionSafe() ? "" : "col-fade";
}
