import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { Traced } from "@/components/Traced";
import { CopAmount } from "@/components/colombia/shared/CopAmount";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import { SeverityDot } from "@/components/colombia/shared/SeverityDot";
import { RevealGroup } from "@/components/colombia/shared/motion";
import {
  useAffectedZones,
  useAidShipments,
  useFondoLedger,
  useHouseholds,
  useMissingPersons,
  usePromises,
  useReconstructionProjects,
  useRegisterColombiaCitations,
  useShelters,
  useSituationReports,
} from "@/components/colombia/shared/useColombiaData";
import {
  composeBrief,
  defaultAsOf,
  sortedReports,
  toPlainText,
  type BriefSources,
  type DailyBrief,
  type PlainTextLabels,
} from "@/components/colombia/briefing/compose";
import "@/components/colombia/briefing/briefing-print.css";
import { FuentesEnVivo } from "@/components/colombia/fuentes/FuentesEnVivo";
import { useLang, useT } from "@/i18n/I18nProvider";
import { numLocale } from "./movimientos";
import type { ZoneSeverity } from "@/types/colombia";

/**
 * /colombia/briefing — el parte diario.
 *
 * The operating rhythm the dashboards exist to feed: one page, composed live
 * from the crisis corpus at a chosen cutoff, that answers what changed since the
 * last balance, where the response is furthest behind, what was promised and how
 * long ago, what money moved, and what the works portfolio is flagging.
 *
 * Two things make it an artifact rather than a screen. It prints to one clean
 * page (briefing-print.css), and it exports as plain text, because a Colombian
 * government brief actually travels by WhatsApp: it gets forwarded out of any
 * system that produced it, so the text version carries the demo notice in its
 * own second line rather than relying on a banner that does not survive a copy.
 *
 * Every composition rule lives in components/colombia/briefing/compose.ts and is
 * unit-tested there; this file is rendering and nothing else.
 */

const CITE_OFFICIAL = "col-ungrd-balance-2026-08-12";
const CITE_ADDRESS = "col-adle-alocucion-2026-08-12";

interface BriefingSearch {
  corte?: string;
}

export function ColombiaBriefingPage() {
  const t = useT();
  const { lang } = useLang();
  useRegisterColombiaCitations();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as BriefingSearch;
  const [copied, setCopied] = useState(false);

  const reports = useSituationReports();
  const zones = useAffectedZones();
  const shelters = useShelters();
  const shipments = useAidShipments();
  const households = useHouseholds();
  const cases = useMissingPersons();
  const promises = usePromises();
  const ledger = useFondoLedger();
  const projects = useReconstructionProjects();

  const loading =
    reports.isPending ||
    zones.isPending ||
    shelters.isPending ||
    shipments.isPending ||
    households.isPending ||
    cases.isPending ||
    promises.isPending ||
    ledger.isPending ||
    projects.isPending;

  const sources: BriefSources | null = useMemo(() => {
    if (
      !reports.data ||
      !zones.data ||
      !shelters.data ||
      !shipments.data ||
      !households.data ||
      !cases.data ||
      !promises.data ||
      !ledger.data ||
      !projects.data
    )
      return null;
    return {
      reports: reports.data.reports,
      zones: zones.data.zones,
      shelters: shelters.data.shelters,
      shipments: shipments.data.shipments,
      households: households.data.households,
      cases: cases.data.cases,
      promises: promises.data.promises,
      ledger: ledger.data.entries,
      projects: projects.data.projects,
    };
  }, [
    reports.data,
    zones.data,
    shelters.data,
    shipments.data,
    households.data,
    cases.data,
    promises.data,
    ledger.data,
    projects.data,
  ]);

  const snapshots = useMemo(() => (sources ? sortedReports(sources.reports) : []), [sources]);

  const asOf = useMemo(() => {
    if (!sources) return null;
    const picked = snapshots.find((r) => r.report_id === search.corte);
    return picked?.published_at ?? defaultAsOf(sources.reports);
  }, [sources, snapshots, search.corte]);

  const brief = useMemo(
    () => (sources && asOf ? composeBrief(sources, asOf) : null),
    [sources, asOf],
  );

  const num = useCallback(
    (n: number) => (Number.isFinite(n) ? n.toLocaleString(numLocale(lang)) : "—"),
    [lang],
  );

  const labels: PlainTextLabels = useMemo(
    () => ({
      title: t("colombia-h.brief.title"),
      as_of: t("colombia-h.brief.txt.as_of"),
      source: t("colombia-h.brief.txt.source"),
      demo_notice: t("colombia-h.brief.txt.demo"),
      situation: t("colombia-h.brief.situation"),
      figures: Object.fromEntries(
        (brief?.figures ?? []).map((f) => [f.key, t(`colombia-h.fig.${f.key}`)]),
      ),
      missing: t("colombia-h.brief.missing"),
      missing_line: t("colombia-h.brief.txt.missing_line"),
      gaps: t("colombia-h.brief.gaps"),
      gaps_line: t("colombia-h.brief.txt.gaps_line"),
      promises: t("colombia-h.brief.promises"),
      promises_line: t("colombia-h.brief.txt.promises_line"),
      fondo: t("colombia-h.brief.fondo"),
      fondo_empty: t("colombia-h.brief.fondo_empty"),
      flags: t("colombia-h.brief.flags"),
      flags_empty: t("colombia-h.brief.flags_empty"),
      operation: t("colombia-h.brief.operation"),
      operation_line: t("colombia-h.brief.txt.operation_line"),
      footer: t("colombia-h.brief.txt.footer"),
    }),
    [t, brief],
  );

  const copyPlainText = useCallback(async () => {
    if (!brief) return;
    try {
      await navigator.clipboard.writeText(toPlainText(brief, labels, num));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  }, [brief, labels, num]);

  if (loading || !brief) {
    return (
      <PageShell crumb={t("colombia-h.brief.crumb")} width="narrow">
        <p className="kicker text-[var(--ink-3)]">{t("colombia-h.loading")}</p>
      </PageShell>
    );
  }

  const dateLabel = brief.as_of.slice(0, 10);
  const timeLabel = brief.as_of.slice(11, 16);
  const official = brief.report.provenance === "oficial_transcrito";

  return (
    <PageShell crumb={t("colombia-h.brief.crumb")} width="narrow">
      <div className="col-brief">
        {/* ── controls (screen only) ─────────────────────────────────── */}
        <div className="col-brief-hide-print flex flex-wrap items-center justify-between gap-3 mb-5">
          <label className="flex items-center gap-2 min-w-0 max-w-full">
            <span className="kicker">{t("colombia-h.brief.snapshot")}</span>
            <select
              value={brief.report.report_id}
              onChange={(e) =>
                navigate({ to: "/colombia/briefing", search: { corte: e.target.value }, replace: true })
              }
              className="min-w-0 max-w-full bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1 text-[11px] font-mono text-[var(--ink)]"
            >
              {snapshots.map((r) => (
                <option key={r.report_id} value={r.report_id}>
                  {r.published_at.slice(0, 10)} {r.published_at.slice(11, 16)} · {r.source}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-2">
            <button
              onClick={copyPlainText}
              className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors"
            >
              {copied ? `✓ ${t("colombia-h.brief.copied")}` : t("colombia-h.brief.copy")}
            </button>
            <span className="w-px h-4 bg-[var(--hairline)]" />
            <button
              onClick={() => window.print()}
              className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors"
            >
              ↓ {t("colombia-h.brief.print")}
            </button>
          </div>
        </div>

        {/* ── masthead ───────────────────────────────────────────────── */}
        <header className="col-brief-section border-b border-[var(--hairline)] pb-3 mb-4">
          <div className="kicker text-[var(--accent)]">{t("colombia-h.brief.kicker")}</div>
          <h1 className="text-xl text-[var(--ink)] tracking-[-0.02em] mt-1">{t("colombia-h.brief.title")}</h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 font-mono text-[10px] text-[var(--ink-3)]">
            <span>
              {t("colombia-h.brief.cutoff")} {dateLabel} {timeLabel} UTC
            </span>
            <span className="w-px h-3 bg-[var(--hairline)]" />
            <span>
              {t("colombia-h.brief.source")} {brief.report.source}
            </span>
            <span className="w-px h-3 bg-[var(--hairline)]" />
            <span className={official ? "text-[var(--good)]" : "text-[var(--warn)]"}>
              {official ? t("colombia-h.brief.official") : t("colombia-h.brief.reconstructed")}
            </span>
          </div>
          {brief.report.note_md && (
            <p className="text-xs text-[var(--ink-2)] leading-relaxed mt-2">{brief.report.note_md}</p>
          )}
        </header>

        <DemoBanner className="col-brief-demo col-brief-section mb-5" detail={t("colombia-h.brief.demo_detail")} />

        {/* ── 1 · situation delta ────────────────────────────────────── */}
        <Section title={t("colombia-h.brief.situation")} note={t("colombia-h.brief.situation_note")}>
          {/* The one reveal this page gets. It fires on mount, not on scroll,
              and the print rules take the finished state — a parte diario that
              printed a half-drawn tile would be worse than a static one. */}
          <RevealGroup className="col-brief-kpis grid grid-cols-2 sm:grid-cols-4 gap-3">
            {brief.figures.map((f) => {
              const up = (f.delta ?? 0) > 0;
              const down = (f.delta ?? 0) < 0;
              // A rise in casualties is bad news, a rise in a repaired-road count
              // is not, so the color follows the metric's meaning, not the sign.
              const tone =
                f.delta == null || f.delta === 0
                  ? "text-[var(--ink-3)]"
                  : f.casualty === up
                    ? "text-[var(--bad)]"
                    : "text-[var(--good)]";
              return (
                <div
                  key={f.key}
                  className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 bg-[var(--paper)]"
                >
                  <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
                    {t(`colombia-h.fig.${f.key}`)}
                  </div>
                  <div className="text-[var(--ink)] text-sm font-mono tabular-nums mt-0.5">
                    <Traced
                      cite={official ? CITE_OFFICIAL : CITE_ADDRESS}
                      value={f.value}
                      display={num(f.value)}
                      year={2026}
                    />
                  </div>
                  <div
                    className={`font-mono text-[10px] mt-0.5 tabular-nums transition-colors duration-[240ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${tone}`}
                  >
                    {f.delta == null
                      ? t("colombia-h.brief.no_previous")
                      : f.delta === 0
                        ? "="
                        : `${up ? "▲" : down ? "▼" : ""} ${num(Math.abs(f.delta))}`}
                  </div>
                </div>
              );
            })}
          </RevealGroup>
        </Section>

        {/* ── 2 · missing persons ────────────────────────────────────── */}
        <Section title={t("colombia-h.brief.missing")} note={t("colombia-h.brief.missing_note")}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat
              label={t("colombia-h.brief.missing_official")}
              value={
                <Traced
                  cite={official ? CITE_OFFICIAL : CITE_ADDRESS}
                  value={brief.missing.official_missing}
                  display={num(brief.missing.official_missing)}
                  year={2026}
                />
              }
            />
            <Stat label={t("colombia-h.brief.missing_open")} value={num(brief.missing.open_cases)} demo />
            <Stat
              label={t("colombia-h.brief.missing_alive")}
              value={num(brief.missing.located_alive_window)}
              tone="text-[var(--good)]"
              demo
            />
            <Stat
              label={t("colombia-h.brief.missing_dead")}
              value={num(brief.missing.confirmed_dead_window)}
              demo
            />
          </div>
          <Link
            to="/colombia/desaparecidos"
            className="col-brief-hide-print inline-block kicker mt-2 text-[var(--accent)] hover:underline"
          >
            {t("colombia-h.brief.open_finder")} →
          </Link>
        </Section>

        {/* ── 3 · top gaps ───────────────────────────────────────────── */}
        <Section title={t("colombia-h.brief.gaps")} note={t("colombia-h.brief.gaps_formula")}>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--hairline)]">
                <Th>{t("colombia-h.brief.col_municipality")}</Th>
                <Th>{t("colombia-h.brief.col_severity")}</Th>
                <Th align="right">{t("colombia-h.brief.col_coverage")}</Th>
                <Th align="right">{t("colombia-h.brief.col_aid")}</Th>
                <Th align="right">{t("colombia-h.brief.col_gap")}</Th>
              </tr>
            </thead>
            <tbody>
              {brief.gaps.map((g) => (
                <tr key={g.municipality_code} className="border-b border-[var(--hairline-2)]">
                  <td className="py-1.5 pr-2">
                    <div className="text-[13px] text-[var(--ink)]">{g.municipality}</div>
                    <div className="kicker text-[var(--ink-3)]">{g.dept_name}</div>
                  </td>
                  <td className="py-1.5 pr-2">
                    <SeverityDot severity={g.severity as ZoneSeverity} withLabel />
                  </td>
                  <td className="py-1.5 pr-2 text-right font-mono text-[11px] tabular-nums">
                    {g.coverage_pct == null ? (
                      <span className="text-[var(--warn)]">{t("colombia-h.brief.no_shelter")}</span>
                    ) : (
                      <span className="text-[var(--ink)]">{num(g.coverage_pct)}%</span>
                    )}
                  </td>
                  <td className="py-1.5 pr-2 text-right font-mono text-[11px] tabular-nums text-[var(--ink)]">
                    {num(g.tons_per_1k)}
                  </td>
                  <td className="py-1.5 text-right font-mono text-[11px] tabular-nums text-[var(--ink-2)]">
                    {num(g.gap_score)}
                    <span className="text-[var(--ink-3)]">
                      {" "}
                      ({g.rank_severity}/{g.rank_coverage}/{g.rank_aid})
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>

        {/* ── 4 · promise tracker ────────────────────────────────────── */}
        <Section title={t("colombia-h.brief.promises")} note={t("colombia-h.brief.promises_note")}>
          <ul className="space-y-1.5">
            {brief.promises.map((p) => (
              <li
                key={p.promise_id}
                className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 bg-[var(--paper)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs text-[var(--ink)] leading-relaxed">{p.quote}</p>
                  <span className="shrink-0 px-2 py-0.5 text-[10px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)]">
                    {t(`colombia-h.status.${p.status}`)}
                  </span>
                </div>
                <div className="kicker mt-1 text-[var(--ink-3)]">
                  {t(`colombia-h.cat.${p.category}`)} · {t("colombia-h.brief.days_since", { d: p.days_since })}
                </div>
                {p.metric && (
                  <div className="mt-1.5">
                    <div className="kicker text-[var(--ink-3)]">{p.metric.label}</div>
                    <div className="h-1 bg-[var(--hairline)] rounded-[2px] mt-1">
                      <div
                        className="h-1 bg-[var(--accent)] opacity-60 rounded-[2px]"
                        style={{
                          width: `${p.metric.target > 0 ? Math.min(100, Math.round((p.metric.current / p.metric.target) * 100)) : 0}%`,
                        }}
                      />
                    </div>
                    <div className="font-mono text-[10px] text-[var(--ink-3)] mt-0.5 tabular-nums">
                      {num(p.metric.current)} / {num(p.metric.target)} {p.metric.unit}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Section>

        {/* ── 5 · fondo movements ────────────────────────────────────── */}
        <Section title={t("colombia-h.brief.fondo")} note={t("colombia-h.brief.fondo_note")}>
          {brief.ledger.length === 0 ? (
            <p className="text-xs text-[var(--ink-3)]">{t("colombia-h.brief.fondo_empty")}</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 mb-2">
                <Stat
                  label={t("colombia-h.brief.fondo_in")}
                  value={<CopAmount cop={brief.ledger_in_cop} showUsd />}
                  demo
                />
                <Stat
                  label={t("colombia-h.brief.fondo_out")}
                  value={<CopAmount cop={brief.ledger_out_cop} showUsd />}
                  demo
                />
              </div>
              <ul className="space-y-1">
                {brief.ledger.map((m) => (
                  <li key={m.id} className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="text-[var(--ink-2)] truncate">
                      <span className="font-mono text-[var(--ink-3)]">{m.direction === "in" ? "+" : "−"}</span>{" "}
                      {m.counterparty}
                    </span>
                    <CopAmount cop={m.amount_cop} className="shrink-0" />
                  </li>
                ))}
              </ul>
            </>
          )}
          <Link
            to="/colombia/fondo-milagro"
            className="col-brief-hide-print inline-block kicker mt-2 text-[var(--accent)] hover:underline"
          >
            {t("colombia-h.brief.open_fondo")} →
          </Link>
        </Section>

        {/* ── 6 · risk flags ─────────────────────────────────────────── */}
        <Section title={t("colombia-h.brief.flags")} note={t("colombia-h.brief.flags_note")}>
          {brief.flags.length === 0 ? (
            <p className="text-xs text-[var(--ink-3)]">{t("colombia-h.brief.flags_empty")}</p>
          ) : (
            <ul className="space-y-1">
              {brief.flags.map((f, i) => (
                <li
                  key={`${f.project_id}-${i}`}
                  className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 bg-[var(--paper)]"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono text-[9px] uppercase tracking-[0.14em] ${
                        f.flag.severity === "critical"
                          ? "text-[var(--bad)]"
                          : f.flag.severity === "warn"
                            ? "text-[var(--warn)]"
                            : "text-[var(--ink-3)]"
                      }`}
                    >
                      {t(`colombia-h.sev.${f.flag.severity}`)}
                    </span>
                    <span className="text-[13px] text-[var(--ink)]">{f.flag.label_es}</span>
                  </div>
                  <div className="kicker mt-0.5 text-[var(--ink-3)] truncate">
                    {f.project_name}
                    {f.municipality ? ` · ${f.municipality}` : ""}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Link
            to="/colombia/reconstruccion"
            className="col-brief-hide-print inline-block kicker mt-2 text-[var(--accent)] hover:underline"
          >
            {t("colombia-h.brief.open_works")} →
          </Link>
        </Section>

        {/* ── 7 · operation ──────────────────────────────────────────── */}
        <Section title={t("colombia-h.brief.operation")} note={t("colombia-h.brief.operation_note")}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat
              label={t("colombia-h.brief.op_households")}
              value={`${num(brief.households_registered_window)} / ${num(brief.households_total)}`}
              demo
            />
            <Stat
              label={t("colombia-h.brief.op_shipments")}
              value={num(brief.shipments_delivered_window)}
              demo
            />
            <Stat label={t("colombia-h.brief.op_tons")} value={num(brief.tons_delivered_window)} demo />
            <Stat
              label={t("colombia-h.brief.op_shelters")}
              value={`${num(brief.shelter_occupancy)} / ${num(brief.shelter_capacity)}`}
              tone={
                brief.shelter_occupancy > brief.shelter_capacity
                  ? "text-[var(--bad)]"
                  : brief.shelter_occupancy / brief.shelter_capacity > 0.85
                    ? "text-[var(--warn)]"
                    : undefined
              }
              demo
            />
          </div>
        </Section>

        {/* ── 8 · live sources (real data — see components/colombia/fuentes) ── */}
        <FuentesEnVivo />

        {/* ── method note ────────────────────────────────────────────── */}
        <section className="col-brief-section border-t border-[var(--hairline)] pt-3 mt-6">
          <div className="kicker text-[var(--ink-3)]">{t("colombia-h.brief.method")}</div>
          <p className="text-xs text-[var(--ink-2)] leading-relaxed mt-1.5">
            {t("colombia-h.brief.method_body")}
          </p>
          <p className="text-xs text-[var(--ink-2)] leading-relaxed mt-1.5">
            {t("colombia-h.brief.whatsapp_note")}
          </p>
        </section>
      </div>
    </PageShell>
  );
}

/* ── local primitives ─────────────────────────────────────────────────── */

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="col-brief-section border-t border-[var(--hairline)] pt-3 mt-5">
      <div className="kicker">{title}</div>
      {note && <p className="text-xs text-[var(--ink-3)] leading-relaxed mt-1 mb-2">{note}</p>}
      <div className={note ? "" : "mt-2"}>{children}</div>
    </section>
  );
}

function Stat({
  label,
  value,
  tone,
  demo,
}: {
  label: string;
  value: React.ReactNode;
  tone?: string;
  demo?: boolean;
}) {
  return (
    <div className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 bg-[var(--paper)]">
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono flex items-center gap-1">
        {label}
        {demo && (
          <span className="text-[var(--warn)]" aria-hidden>
            ◆
          </span>
        )}
      </div>
      <div className={`text-sm font-mono tabular-nums mt-0.5 ${tone ?? "text-[var(--ink)]"}`}>{value}</div>
    </div>
  );
}

function Th({ children, align = "left" }: { children: React.ReactNode; align?: "left" | "right" }) {
  return (
    <th
      className={`kicker text-[var(--ink-3)] font-normal pb-1.5 ${align === "right" ? "text-right" : "text-left"}`}
    >
      {children}
    </th>
  );
}
