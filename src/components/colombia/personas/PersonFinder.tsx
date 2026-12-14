import { useMemo, useState } from "react";
import type { MissingPersonCase } from "@/types/colombia";
import { useT } from "@/i18n/I18nProvider";
import { Traced } from "@/components/Traced";
import { Sparkline } from "@/components/charts/Sparkline";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import { RevealGroup } from "@/components/colombia/shared/motion";
import {
  EMPTY_FILTERS,
  caseStats,
  facets,
  filterCases,
  medianHoursToResolution,
  resolutionTrend,
  type CaseFilters,
} from "./cases";
import { FilterPill, StatTile } from "./atoms";

/**
 * The public half of the Person Finder: what a family sees.
 *
 * Two design constraints drive everything below, and both are the opposite of
 * what a dashboard instinct would produce.
 *
 * **Dignity over density.** A case is a person their family cannot find. So the
 * status colors are muted and never celebratory (`--warn` open, `--good`
 * located alive, `--ink-2` confirmed dead — a death is not rendered in alarm
 * red for visual punch), the copy states facts without adjectives, and there
 * are no photographs, ever.
 *
 * **Privacy by design, visibly.** Result cards show initials and a case id.
 * That is not a limitation of the demo data — it is the posture a real
 * deployment should ship with, and showing it working is part of the argument.
 */

/** The three case states, in the order the search filter offers them. */
const STATUSES: MissingPersonCase["status"][] = [
  "desaparecido",
  "localizado_vivo",
  "confirmado_fallecido",
];

/** Muted by intent — see the dignity note above. */
export function statusColor(status: MissingPersonCase["status"]): string {
  if (status === "desaparecido") return "var(--warn)";
  if (status === "localizado_vivo") return "var(--good)";
  return "var(--ink-2)";
}

export function StatusPill({ status }: { status: MissingPersonCase["status"] }) {
  const t = useT();
  return (
    <span
      className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em]"
      style={{ color: statusColor(status) }}
    >
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: statusColor(status) }} aria-hidden />
      {t(`colombia.d.status.${status}`)}
    </span>
  );
}

function CaseCard({ c }: { c: MissingPersonCase }) {
  const t = useT();
  return (
    <article className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 bg-[var(--paper)] hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] transition-colors">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-[13px] text-[var(--ink)]">{c.initials ?? "—"}</span>
        <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">{c.case_id}</span>
      </div>
      <div className="mt-1">
        <StatusPill status={c.status} />
      </div>
      <div className="kicker mt-1 text-[var(--ink-3)] truncate">
        {c.municipality} · {c.age_range} · {t(`colombia.d.sex.${c.sex}`)}
      </div>
      {c.last_seen_md && (
        <p className="text-xs text-[var(--ink-2)] mt-1.5 leading-relaxed">{c.last_seen_md}</p>
      )}
      <div className="font-mono text-[9px] text-[var(--ink-3)] mt-1.5">
        {t("colombia.d.des.card.reported")} {c.reported_at.slice(0, 10)}
        {c.resolved_at && ` · ${t("colombia.d.des.card.resolved")} ${c.resolved_at.slice(0, 10)}`}
      </div>
    </article>
  );
}

/** Header counters: one real figure, cited, then the synthetic case pipeline. */
export function FinderStats({ cases }: { cases: MissingPersonCase[] }) {
  const t = useT();
  const stats = useMemo(() => caseStats(cases), [cases]);
  const trend = useMemo(() => resolutionTrend(cases), [cases]);
  const median = useMemo(() => medianHoursToResolution(cases), [cases]);

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
      <div className="col-span-2 border border-[var(--hairline)] rounded-[2px] px-4 py-3 bg-[var(--paper)]">
        <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">
          {t("colombia.d.des.stat.official")}
        </div>
        <div className="font-mono tabular-nums text-xl text-[var(--warn)] mt-1">
          <Traced cite="col-ungrd-balance-2026-08-12" display="496" strict />
        </div>
        <p className="text-xs text-[var(--ink-2)] mt-1.5 leading-relaxed">
          {t("colombia.d.des.official_note")}
        </p>
      </div>

      <StatTile label={t("colombia.d.des.stat.cases")} value={stats.total} sub={t("colombia.d.demo.inline")} />
      <StatTile label={t("colombia.d.des.stat.open")} value={stats.desaparecido} tone="warn" />
      <StatTile label={t("colombia.d.des.stat.found_alive")} value={stats.localizado_vivo} tone="good" />
      <StatTile
        label={t("colombia.d.des.stat.deceased")}
        value={stats.confirmado_fallecido}
        tone="muted"
      />

      <div className="col-span-2 md:col-span-1 xl:col-span-2 border border-[var(--hairline)] rounded-[2px] px-4 py-3 bg-[var(--paper)]">
        <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">
          {t("colombia.d.des.stat.trend")}
        </div>
        <div className="flex items-end justify-between gap-3 mt-1">
          <div>
            <div className="font-mono tabular-nums text-sm text-[var(--ink)]">
              {stats.resolution_pct.toFixed(1)}%
            </div>
            <div className="font-mono text-[10px] text-[var(--ink-3)] mt-0.5">
              {median != null
                ? t("colombia.d.des.stat.median_hours", { h: Math.round(median) })
                : "—"}
            </div>
          </div>
          {trend.length > 1 && (
            <Sparkline
              data={trend.map((p) => ({ year: p.x, value: p.resolved }))}
              width={120}
              height={32}
              color="var(--good)"
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** Instant client-side search over the whole case list. */
export function CaseSearch({ cases }: { cases: MissingPersonCase[] }) {
  const t = useT();
  const [filters, setFilters] = useState<CaseFilters>(EMPTY_FILTERS);
  const { municipalities, age_ranges } = useMemo(() => facets(cases), [cases]);
  const results = useMemo(() => filterCases(cases, filters), [cases, filters]);
  const set = (patch: Partial<CaseFilters>) => setFilters((f) => ({ ...f, ...patch }));

  const selectClass =
    "bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1 text-[11px] font-mono text-[var(--ink-2)] focus:border-[var(--accent)] outline-none";

  return (
    <section>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={filters.q}
          onChange={(e) => set({ q: e.target.value })}
          placeholder={t("colombia.d.des.search.placeholder")}
          aria-label={t("colombia.d.des.search.placeholder")}
          autoComplete="off"
          spellCheck={false}
          className="flex-1 min-w-[220px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)] outline-none"
        />
        <select
          value={filters.municipality}
          onChange={(e) => set({ municipality: e.target.value })}
          aria-label={t("colombia.d.des.filter.municipality")}
          className={selectClass}
        >
          <option value="todos">{t("colombia.d.des.filter.municipality")}</option>
          {municipalities.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          value={filters.age_range}
          onChange={(e) => set({ age_range: e.target.value })}
          aria-label={t("colombia.d.des.filter.age")}
          className={selectClass}
        >
          <option value="todos">{t("colombia.d.des.filter.age")}</option>
          {age_ranges.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <select
          value={filters.sex}
          onChange={(e) => set({ sex: e.target.value as CaseFilters["sex"] })}
          aria-label={t("colombia.d.des.filter.sex")}
          className={selectClass}
        >
          <option value="todos">{t("colombia.d.des.filter.sex")}</option>
          <option value="F">{t("colombia.d.sex.F")}</option>
          <option value="M">{t("colombia.d.sex.M")}</option>
          <option value="NR">{t("colombia.d.sex.NR")}</option>
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-2 mt-2">
        <FilterPill active={filters.status === "todos"} onClick={() => set({ status: "todos" })}>
          {t("colombia.d.des.filter.all_status")}
        </FilterPill>
        {STATUSES.map((s) => (
          <FilterPill key={s} active={filters.status === s} onClick={() => set({ status: s })}>
            {t(`colombia.d.status.${s}`)}
          </FilterPill>
        ))}
        <span className="kicker text-[var(--ink-3)] ml-auto">
          {t("colombia.d.des.search.results", { n: results.length, total: cases.length })}
        </span>
      </div>

      <p className="text-xs text-[var(--ink-2)] mt-3 max-w-[68ch] leading-relaxed">
        {t("colombia.d.des.search.privacy_note")}
      </p>

      {results.length === 0 ? (
        <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-8 mt-3 text-center">
          <div className="kicker text-[var(--ink-3)]">{t("colombia.d.des.search.empty_kicker")}</div>
          <p className="text-xs text-[var(--ink-3)] mt-1.5">{t("colombia.d.des.search.empty")}</p>
          <button
            type="button"
            onClick={() => setFilters(EMPTY_FILTERS)}
            className="mt-3 px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]"
          >
            {t("colombia.d.des.search.reset")}
          </button>
        </div>
      ) : (
        // The result set fades in as one, in 240ms, with no stagger and no
        // rise. A cascade of cards would animate a list of people their
        // families cannot find; this page states results, it does not present
        // them.
        <RevealGroup
          mode="group"
          trigger={`${filters.q}|${filters.municipality}|${filters.age_range}|${filters.sex}|${filters.status}`}
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 mt-3"
        >
          {results.map((c) => (
            <CaseCard key={c.case_id} c={c} />
          ))}
        </RevealGroup>
      )}
    </section>
  );
}

/** The demo banner text used on both surfaces that render people. */
export function PersonsDemoBanner() {
  const t = useT();
  return <DemoBanner detail={t("colombia.d.demo.persons")} />;
}
