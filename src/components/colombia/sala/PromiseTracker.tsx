import { useMemo, useState } from "react";
import { CiteRef } from "@/components/citations/CiteRef";
import { Traced } from "@/components/Traced";
import { useLang, useT } from "@/i18n/I18nProvider";
import type { PromiseCategory, PromiseItem } from "@/types/colombia";
import {
  PROMISE_STATUSES,
  daysSince,
  metricProgress,
  sortPromises,
  statusCounts,
  statusProgress,
} from "./promise-model";

/**
 * «Lo prometido» — the accountability spine.
 *
 * Every row is a verbatim commitment from the address plus the one fact that
 * matters about it: how far it has actually travelled. Rows are ordered
 * least-advanced first, so the page opens on what has not moved.
 *
 * The five-step rail is drawn from the data's own status, which means moving a
 * promise forward is a one-line edit in promises.json and no code change. That
 * is deliberate: an accountability tracker nobody can update stops being true
 * within a week.
 */
export function PromiseTracker({
  promises,
  now = new Date(),
}: {
  promises: readonly PromiseItem[];
  /** Injected so the day counter is testable and stable inside one render. */
  now?: Date;
}) {
  const t = useT();
  const { lang } = useLang();
  const [category, setCategory] = useState<PromiseCategory | null>(null);

  const sorted = useMemo(() => sortPromises(promises), [promises]);
  const categories = useMemo(
    () => [...new Set(sorted.map((p) => p.category))],
    [sorted],
  );
  const shown = category ? sorted.filter((p) => p.category === category) : sorted;
  const counts = statusCounts(sorted);
  const open = counts.anunciado + counts.en_diseno;

  return (
    <section aria-labelledby="sala-promises-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="sala-promises-title" className="kicker text-[var(--accent)]">
          {t("colombia-a.promises.title")}
        </h2>
        <span className="font-mono text-[10px] text-[var(--ink-2)] tabular-nums">
          {t("colombia-a.promises.count", { total: sorted.length, open })}
        </span>
      </div>
      <p className="mt-1 text-xs text-[var(--ink-3)] leading-relaxed max-w-[68ch]">
        {t("colombia-a.promises.lede")}
      </p>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <FilterPill active={category === null} onClick={() => setCategory(null)}>
          {t("colombia-a.promises.filter_all")}
        </FilterPill>
        {categories.map((c) => (
          <FilterPill key={c} active={category === c} onClick={() => setCategory(c)}>
            {t(`colombia-a.promises.cat_${c}`)}
          </FilterPill>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-1.5">
        {shown.map((p) => (
          <PromiseRow key={p.promise_id} promise={p} now={now} lang={lang} t={t} />
        ))}
      </div>
    </section>
  );
}

type T = (k: string, p?: Record<string, string | number>) => string;

function PromiseRow({
  promise,
  now,
  lang,
  t,
}: {
  promise: PromiseItem;
  now: Date;
  lang: string;
  t: T;
}) {
  const days = daysSince(promise.announced_at, now);
  const rail = statusProgress(promise.status);
  const quote = promise.quote_es;

  return (
    <article className="border border-[var(--hairline)] hover:border-[var(--accent)]/60 transition-colors rounded-[2px] px-4 py-3 bg-[var(--paper)]">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="kicker text-[var(--ink-3)]">
          {t(`colombia-a.promises.cat_${promise.category}`)}
          {promise.speaker ? ` · ${promise.speaker}` : ""}
        </span>
        <StatusPill status={promise.status} t={t} />
      </div>

      <blockquote className="mt-1.5 text-sm text-[var(--ink)] leading-relaxed max-w-[72ch]">
        {promise.citation_id ? (
          <CiteRef id={promise.citation_id}>«{quote}»</CiteRef>
        ) : (
          <>«{quote}»</>
        )}
      </blockquote>

      {promise.quote_source === "reconstruida_de_traduccion" && (
        <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
          {t("colombia-a.promises.quote_reconstructed")}
        </p>
      )}

      <div className="mt-2 border-t border-[var(--hairline-2)] pt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-1" aria-hidden>
          {PROMISE_STATUSES.map((s, i) => (
            <span
              key={s}
              className="h-1 w-6 rounded-[1px]"
              style={{
                backgroundColor:
                  (i + 1) / PROMISE_STATUSES.length <= rail
                    ? "var(--accent)"
                    : "var(--hairline)",
                opacity: (i + 1) / PROMISE_STATUSES.length <= rail ? 0.6 : 1,
              }}
            />
          ))}
        </div>
        <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
          {days === 0
            ? t("colombia-a.promises.days_zero")
            : days === 1
              ? t("colombia-a.promises.days_one")
              : t("colombia-a.promises.days", { n: days })}
        </span>
        {promise.evidence_url && (
          <a
            href={promise.evidence_url}
            target="_blank"
            rel="noopener noreferrer"
            className="kicker text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors"
          >
            {t("colombia-a.promises.evidence")} ↗
          </a>
        )}
      </div>

      {promise.metric && (
        <div className="mt-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)] truncate">
              {promise.metric.label_es}
            </span>
            <span className="font-mono text-[10px] text-[var(--ink)] tabular-nums shrink-0">
              {promise.citation_id ? (
                <Traced
                  display={`${new Intl.NumberFormat(lang).format(promise.metric.current)} / ${new Intl.NumberFormat(lang).format(promise.metric.target)} ${promise.metric.unit}`}
                  cite={promise.citation_id}
                />
              ) : (
                <>
                  {new Intl.NumberFormat(lang).format(promise.metric.current) /* @traced-sim — uncited fixture metric renders bare: the gap stays visible */} /{" "}
                  {new Intl.NumberFormat(lang).format(promise.metric.target) /* @traced-sim — uncited fixture metric renders bare: the gap stays visible */}{" "}
                  {promise.metric.unit}
                </>
              )}
            </span>
          </div>
          <div className="mt-1 h-1 bg-[var(--hairline)] rounded-[1px] overflow-hidden">
            <div
              className="h-full bg-[var(--accent)] opacity-60"
              style={{ width: `${Math.round(metricProgress(promise.metric) * 100)}%` }}
            />
          </div>
        </div>
      )}
    </article>
  );
}

function StatusPill({ status, t }: { status: PromiseItem["status"]; t: T }) {
  const done = status === "cumplido";
  return (
    <span
      className={`px-2 py-0.5 text-[11px] font-mono rounded-[2px] border ${
        done
          ? "border-[var(--good)]/50 text-[var(--good)]"
          : "border-[var(--hairline)] text-[var(--ink-2)]"
      }`}
    >
      {t(`colombia-a.promises.status_${status}`)}
    </span>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`px-2 py-0.5 text-[11px] font-mono rounded-[2px] border transition-colors ${
        active
          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]"
          : "border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)]"
      }`}
    >
      {children}
    </button>
  );
}
