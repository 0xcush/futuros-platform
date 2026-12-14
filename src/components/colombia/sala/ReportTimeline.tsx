import { useMemo } from "react";
import { useLang, useT } from "@/i18n/I18nProvider";
import type { SituationReport } from "@/types/colombia";
import { sortReports } from "./kpi-model";

/**
 * The report timeline — the wall's time machine.
 *
 * Ticks are positioned by real elapsed time, not evenly spaced, so the reader
 * sees that the first two balances were eight and thirty hours after the quake.
 * An evenly-spaced rail would quietly claim a reporting cadence that did not
 * exist.
 *
 * The quake itself is placed from the first report's own note (that snapshot was
 * taken eight hours after the event); the address is pinned to the timestamp of
 * the balance read in it. The emergency decree has no date yet, so it is a
 * pending marker off the end of the rail rather than a guessed position.
 */
const QUAKE_AT = "2026-08-10T19:00:00Z";

export function ReportTimeline({
  reports,
  selectedId,
  onSelect,
}: {
  reports: readonly SituationReport[];
  selectedId: string;
  onSelect: (reportId: string) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const sorted = useMemo(() => sortReports(reports), [reports]);

  const timeFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(lang, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Bogota",
      }),
    [lang],
  );

  if (sorted.length === 0) return null;

  const start = Date.parse(QUAKE_AT);
  const end = Date.parse(sorted[sorted.length - 1].published_at);
  const span = Math.max(1, end - start);
  const pct = (iso: string) =>
    Math.min(100, Math.max(0, ((Date.parse(iso) - start) / span) * 100));

  return (
    <section aria-labelledby="sala-timeline-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="sala-timeline-title" className="kicker text-[var(--accent)]">
          {t("colombia-a.timeline.title")}
        </h2>
        <span className="font-mono text-[10px] text-[var(--ink-3)]">
          {t("colombia-a.timeline.hint")}
        </span>
      </div>

      <div className="mt-3 border border-[var(--hairline)] rounded-[2px] px-6 py-3 bg-[var(--paper)]">
        <div className="relative h-[74px]" role="group" aria-label={t("colombia-a.timeline.aria")}>
          {/* Rail */}
          <div className="absolute left-0 right-0 top-[34px] h-px bg-[var(--hairline)]" />

          {/* Quake — the origin of the rail, not a snapshot. */}
          <Marker left={0} label={t("colombia-a.timeline.event_quake")} sub={timeFmt.format(new Date(QUAKE_AT))} />

          {/* The address sits on the same instant as the balance read in it. */}
          <Marker
            left={100}
            label={t("colombia-a.timeline.event_address")}
            sub={timeFmt.format(new Date(sorted[sorted.length - 1].published_at))}
            align="end"
          />

          {sorted.map((r) => {
            const isSelected = r.report_id === selectedId;
            const official = r.provenance === "oficial_transcrito";
            const left = pct(r.published_at);
            return (
              <button
                key={r.report_id}
                type="button"
                onClick={() => onSelect(r.report_id)}
                aria-pressed={isSelected}
                className="absolute top-[26px] -translate-x-1/2 flex flex-col items-center gap-1 group"
                style={{ left: `${left}%` }}
              >
                <span
                  className="w-2.5 h-2.5 rotate-45 border transition-colors"
                  style={{
                    borderColor: isSelected ? "var(--accent)" : "var(--ink-3)",
                    backgroundColor: isSelected
                      ? "var(--accent)"
                      : official
                        ? "var(--ink-3)"
                        : "var(--bg)",
                  }}
                  aria-hidden
                />
                <span
                  className={`font-mono text-[9px] whitespace-nowrap transition-colors ${
                    isSelected
                      ? "text-[var(--accent)]"
                      : "text-[var(--ink-3)] group-hover:text-[var(--ink)]"
                  }`}
                >
                  {timeFmt.format(new Date(r.published_at))}
                </span>
                <span
                  className={`font-mono text-[9px] uppercase tracking-[0.14em] whitespace-nowrap ${
                    official ? "text-[var(--ink-3)]" : "text-[var(--warn)]"
                  }`}
                >
                  {official ? t("colombia-a.timeline.report") : t("colombia-a.wall.provenance_demo")}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-1 flex justify-end border-t border-[var(--hairline-2)] pt-2">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--warn)] border border-[var(--warn)]/40 px-2 py-1 rounded-[2px]">
            {t("colombia-a.timeline.event_decree")} · {t("colombia-a.timeline.pending")}
          </span>
        </div>
      </div>
    </section>
  );
}

function Marker({
  left,
  label,
  sub,
  align = "start",
}: {
  left: number;
  label: string;
  sub: string;
  align?: "start" | "end";
}) {
  return (
    <div
      className="absolute top-0 flex flex-col"
      style={{
        left: `${left}%`,
        transform: align === "end" ? "translateX(-100%)" : undefined,
        alignItems: align === "end" ? "flex-end" : "flex-start",
      }}
    >
      <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--ink-2)] whitespace-nowrap">
        {label}
      </span>
      <span className="font-mono text-[9px] text-[var(--ink-3)] whitespace-nowrap">{sub}</span>
      <span className="mt-1 w-px h-[14px] bg-[var(--hairline)]" aria-hidden />
    </div>
  );
}
