import { useState } from "react";
import { CiteRef } from "@/components/citations/CiteRef";
import { useLang, useT } from "@/i18n/I18nProvider";
import {
  CLOCK_MILESTONES,
  daysRemaining,
  effectiveStatus,
  sortByDueDate,
  statusColorVar,
} from "./clock";
import { countdownLabel, fmtDate } from "./HeaderStrip";
import type { PromiseStatus, TechPromise } from "./types";

/**
 * The vertical timeline: one row per published commitment, ordered by the
 * government's own due dates, undated ones last. Every row expands to the
 * verbatim quote, the cited status note and the source markers — nothing on
 * this surface editorializes beyond those cited facts.
 */
export function Timeline({ promises, now }: { promises: TechPromise[]; now: Date }) {
  const t = useT();
  const sorted = sortByDueDate(promises);
  const milestoneByDate = new Map(CLOCK_MILESTONES.map((m) => [m.date, m.day]));

  const rows: Array<{ marker?: string; promise?: TechPromise }> = [];
  let seenUndated = false;
  const seenDates = new Set<string>();
  for (const p of sorted) {
    if (p.due_date === null && !seenUndated) {
      seenUndated = true;
      rows.push({ marker: t("colombia-k.timeline.no_date_group") });
    } else if (p.due_date !== null && !seenDates.has(p.due_date)) {
      seenDates.add(p.due_date);
      const day = milestoneByDate.get(p.due_date);
      if (day !== undefined) rows.push({ marker: t("colombia-k.clock.day", { n: day }) });
    }
    rows.push({ promise: p });
  }

  return (
    <ol className="border-l border-[var(--hairline)] ml-1 pl-4 flex flex-col gap-2">
      {rows.map((row, i) =>
        row.marker !== undefined ? (
          <li key={`m-${i}`} className="kicker mt-2 first:mt-0 relative">
            <span
              aria-hidden
              className="absolute -left-[21px] top-[3px] w-2 h-2 rounded-full bg-[var(--bg)] border border-[var(--ink-3)]"
            />
            {row.marker}
          </li>
        ) : (
          <TimelineEntry key={row.promise!.id} promise={row.promise!} now={now} />
        ),
      )}
    </ol>
  );
}

function StatusPill({ status }: { status: PromiseStatus }) {
  const t = useT();
  const color = statusColorVar(status);
  const labels: Record<PromiseStatus, string> = {
    cumplido: t("colombia-k.status.cumplido"),
    en_curso: t("colombia-k.status.en_curso"),
    sin_instrumento: t("colombia-k.status.sin_instrumento"),
    sin_fecha: t("colombia-k.status.sin_fecha"),
    vencido: t("colombia-k.status.vencido"),
  };
  return (
    <span
      className="inline-flex items-center px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] border rounded-[2px] shrink-0 transition-colors duration-[240ms] ease-[cubic-bezier(0.4,0,0.2,1)]"
      style={{ color, borderColor: "color-mix(in oklab, currentColor 40%, transparent)" }}
    >
      {labels[status]}
    </span>
  );
}

function TimelineEntry({ promise, now }: { promise: TechPromise; now: Date }) {
  const t = useT();
  const { lang } = useLang();
  const [open, setOpen] = useState(false);

  const status = effectiveStatus(promise, now);
  const color = statusColorVar(status);
  const days = promise.due_date !== null ? daysRemaining(promise.due_date, now) : null;

  return (
    <li className="relative">
      <span
        aria-hidden
        className="absolute -left-[20px] top-[13px] w-1.5 h-1.5 rounded-full"
        style={{ background: color }}
      />
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full text-left border border-[var(--hairline)] hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] transition-colors px-2.5 py-2 rounded-[2px] group"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors truncate">
            {promise.title_es}
          </span>
          <span className="flex items-center gap-2 shrink-0">
            <StatusPill status={status} />
            <span aria-hidden className="font-mono text-[10px] text-[var(--ink-3)]">
              {open ? "−" : "+"}
            </span>
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 mt-0.5">
          <span className="kicker truncate">{promise.owner}</span>
          <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0 tabular-nums">
            {promise.due_date !== null ? (
              <>
                {fmtDate(promise.due_date, lang)}
                <span aria-hidden> · </span>
                <span style={days !== null && days < 0 ? { color: "var(--bad)" } : undefined}>
                  {countdownLabel(t, days!)}
                </span>
              </>
            ) : (
              t("colombia-k.countdown.no_date")
            )}
          </span>
        </div>
      </button>

      {open && (
        <div className="border border-t-0 border-[var(--hairline)] rounded-[2px] px-3 py-2.5 text-xs leading-relaxed">
          {promise.quote_es !== null && (
            <blockquote className="border-l-2 border-[var(--hairline)] pl-2.5 text-[var(--ink)]">
              «{promise.quote_es}»
            </blockquote>
          )}
          <p className={`text-[var(--ink-2)] ${promise.quote_es !== null ? "mt-2" : ""}`}>
            {promise.status_note_es}
          </p>
          <div className="border-t border-[var(--hairline-2)] mt-2 pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] text-[var(--ink-3)]">
            <span>
              {t("colombia-k.entry.announced")}: {fmtDate(promise.announced_at, lang)}
            </span>
            <span>
              {t("colombia-k.entry.due")}:{" "}
              {promise.due_date !== null
                ? fmtDate(promise.due_date, lang)
                : t("colombia-k.entry.no_due")}
            </span>
            <span className="inline-flex items-center gap-0.5">
              {promise.citations.length ? (
                <CiteRef id={promise.citations[0]} ids={promise.citations}>
                  {t("colombia-k.entry.sources")}
                </CiteRef>
              ) : (
                t("colombia-k.entry.sources")
              )}
            </span>
          </div>
        </div>
      )}
    </li>
  );
}
