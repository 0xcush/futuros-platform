import { useEffect, useMemo, useState } from "react";
import { useT } from "@/i18n/I18nProvider";
import type { InstitutoContent, InstitutoLang } from "@/lib/instituto-content";
import { isoDay, monthOrdinal, onAxis, round, spanTicks, timelineEndX, timelineX } from "./geometry";

type Timeline = InstitutoContent["timeline"];
type Phase = Timeline["phases"][number];

const W = 1000;
const PAD = 24;
const AXIS_Y = 132;
const PHASE_FILL = ["--ox-250", "--ox-400", "--ox-550", "--ox-700"] as const;

function toDate(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(s);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3]) : 1)) : null;
}

function months(start: string, end: string): string[] {
  const a = monthOrdinal(start);
  const b = monthOrdinal(end);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return [];
  const out: string[] = [];
  for (let o = a; o <= b; o++) out.push(`${Math.floor(o / 12)}-${String((o % 12) + 1).padStart(2, "0")}`);
  return out;
}

function useFormatters(lang: InstitutoLang) {
  return useMemo(() => {
    const month = new Intl.DateTimeFormat(lang, { month: "short", timeZone: "UTC" });
    const monthYear = new Intl.DateTimeFormat(lang, { month: "short", year: "numeric", timeZone: "UTC" });
    const day = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const range = (f: Intl.DateTimeFormat, a: string, b: string) => {
      const da = toDate(a);
      const db = toDate(b);
      if (!da || !db) return "";
      if (a === b) return f.format(da);
      try {
        return f.formatRange(da, db);
      } catch {
        return `${f.format(da)} · ${f.format(db)}`;
      }
    };
    return {
      month: (s: string) => {
        const d = toDate(s);
        return d ? month.format(d) : "";
      },
      year: (s: string) => s.slice(0, 4),
      phaseRange: (p: Phase) => range(monthYear, p.start, p.end),
      dayRange: (a: string, b: string) => range(day, a, b),
    };
  }, [lang]);
}

/** The phase that holds the paper drafting: `papers` by id, else the longest one. */
function papersPhase(phases: Phase[]): Phase | undefined {
  return (
    phases.find((p) => p.id === "papers") ??
    [...phases].sort((a, b) => monthOrdinal(b.end) - monthOrdinal(b.start) - (monthOrdinal(a.end) - monthOrdinal(a.start)))[0]
  );
}

/**
 * VI · Calendario. md and up: a horizontal axis (decorative SVG) with month
 * ticks, phase bands, ten ticks across the papers span, the double-ring
 * milestone and a client-side "hoy" marker. The <ol> below is the real
 * content: a grid under the axis on md+, a vertical timeline on mobile.
 */
export function TimelineAxis({ timeline, lang }: { timeline: Timeline; lang: InstitutoLang }) {
  const t = useT();
  const f = useFormatters(lang);
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(isoDay(new Date())), []);

  const { start, end, phases } = timeline;
  const x = (d: string) => timelineX(d, start, end, W, PAD);
  const xEnd = (d: string) => timelineEndX(d, start, end, W, PAD);
  const papers = papersPhase(phases);
  const paperTicks = papers ? spanTicks(x(papers.start), xEnd(papers.end), 10) : [];
  const milestonePhase = phases.find((p) => p.milestone);
  const ms = milestonePhase?.milestone;
  const msX = ms ? x(ms.start) : null;
  const todayX = today && onAxis(today, start, end) ? x(today) : null;
  const todayPhase = today
    ? phases.find((p) => monthOrdinal(today) >= monthOrdinal(p.start) && monthOrdinal(today) < monthOrdinal(p.end) + 1)
    : undefined;
  const pct = (v: number) => `${round((v / W) * 100)}%`;

  return (
    <div className="inst-timeline">
      <div className="inst-axis" aria-hidden>
        <svg viewBox={`0 0 ${W} 190`} focusable="false">
          <line x1={PAD} y1={AXIS_Y} x2={W - PAD} y2={AXIS_Y} className="inst-axis-line" />
          {months(start, end).map((m, i) => {
            const mx = x(m);
            return (
              <g key={m}>
                <line x1={mx} y1={AXIS_Y} x2={mx} y2={AXIS_Y + 6} className="inst-axis-tick" />
                <text x={mx} y={AXIS_Y + 22} textAnchor="middle" className="inst-axis-month">
                  {f.month(m)}
                </text>
                {(i === 0 || m.endsWith("-01")) && (
                  <text x={mx} y={AXIS_Y + 38} textAnchor="middle" className="inst-axis-year">
                    {f.year(m)}
                  </text>
                )}
              </g>
            );
          })}
          {phases.map((p, i) => {
            const x0 = x(p.start);
            const x1 = xEnd(p.end);
            return (
              <g key={p.id}>
                <rect
                  x={x0 + 1}
                  y={AXIS_Y - 14}
                  width={Math.max(2, x1 - x0 - 2)}
                  height={10}
                  style={{ fill: `var(${PHASE_FILL[i % PHASE_FILL.length]})` }}
                  className="inst-axis-band"
                />
                <text x={x0 + 2} y={AXIS_Y - 22} className="inst-axis-phase">
                  {String(i + 1).padStart(2, "0")}
                </text>
              </g>
            );
          })}
          {paperTicks.map((px, i) => (
            <rect key={i} x={px - 2} y={AXIS_Y - 50} width={4} height={14} className="inst-axis-paper" />
          ))}
          {msX !== null && (
            <g className="inst-axis-ms">
              <circle cx={msX} cy={AXIS_Y} r={11} />
              <circle cx={msX} cy={AXIS_Y} r={5} />
              <line x1={msX} y1={AXIS_Y - 11} x2={msX} y2={46} />
            </g>
          )}
          {todayX !== null && (
            <g className="inst-axis-today">
              <line x1={todayX} y1={34} x2={todayX} y2={AXIS_Y + 8} />
              <circle cx={todayX} cy={AXIS_Y} r={3} />
            </g>
          )}
        </svg>
        {ms && msX !== null && (
          <div className="inst-axis-mslabel" style={{ left: pct(msX) }}>
            <span className="inst-axis-mstext">{ms.label}</span>
            <span className="kicker">
              {ms.place} · {f.dayRange(ms.start, ms.end)}
            </span>
          </div>
        )}
        {todayX !== null && (
          <div className="inst-axis-todaylabel kicker" style={{ left: pct(todayX) }}>
            {t("instituto.ui.today")}
          </div>
        )}
      </div>

      <ol className="inst-phases">
        {phases.map((p, i) => (
          <li key={p.id} className={`inst-phase${todayPhase?.id === p.id ? " is-now" : ""}`}>
            <span className="inst-phase-dot" style={{ background: `var(${PHASE_FILL[i % PHASE_FILL.length]})` }} aria-hidden />
            <div className="kicker">
              {String(i + 1).padStart(2, "0")} · {f.phaseRange(p)}
              {todayPhase?.id === p.id && <span className="inst-now"> · {t("instituto.ui.today")}</span>}
            </div>
            <h3 className="inst-h3">{p.label}</h3>
            <p className="inst-body inst-small">{p.body}</p>
            {p === papers && <p className="kicker inst-accent">{t("instituto.ui.papers", { n: 10 })}</p>}
            {p.milestone && (
              <p className="inst-milestone">
                <span className="inst-ms-glyph" aria-hidden>◎</span>
                <span>
                  <span className="inst-ms-label">{p.milestone.label}</span>
                  <span className="kicker">
                    {p.milestone.place} · {f.dayRange(p.milestone.start, p.milestone.end)}
                  </span>
                </span>
              </p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
