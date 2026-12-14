import { Fragment, useState } from "react";
import { useT, useLang } from "@/i18n/I18nProvider";
import type {
  ArchitectureEdge,
  ArchitectureNode,
  ComparableCase,
  ExitPhase,
  MonitoringKpi,
  PilotArchetype,
  ProblemMetric,
  ProseBlock,
  RegulatoryStep,
} from "@/types/pilot";
import { useCitations } from "@/components/citations/CitationDrawer";
import { highlightFacts } from "./_highlight";

/* ────────────────────── Problem statement ────────────────────── */

export function ProblemStatement({
  paragraphs,
  metrics,
}: {
  paragraphs?: ProseBlock[];
  metrics?: ProblemMetric[];
}) {
  const t = useT();
  const { lang } = useLang();
  if (!paragraphs || paragraphs.length === 0) return null;
  // Data-forward layout: the lede states the anchor claim, a horizontal band of
  // cited stat cards carries the quantitative evidence, and the supporting
  // narrative sits below at a readable measure — collapsed behind "read more"
  // when it runs long. Figures live in the band, not the prose.
  const [lede, ...rest] = paragraphs;
  const hasMetrics = Array.isArray(metrics) && metrics.length > 0;
  const restTexts = rest.map((p) => pickProse(p, lang));
  return (
    <Card title={t("pilots.section.problem_statement")} subtitle={t("pilots.problem.subtitle")}>
      {lede && (
        <p className="text-[15px] leading-relaxed text-[var(--ink)] max-w-[74ch]">
          {highlightFacts(pickProse(lede, lang))}
        </p>
      )}
      {hasMetrics && <ProblemMetricsBand metrics={metrics!} />}
      {restTexts.length > 0 && (
        <ClampedProse
          texts={restTexts}
          className="mt-4 text-[14px] leading-relaxed text-[var(--ink-2)] space-y-3 max-w-[70ch]"
        />
      )}
    </Card>
  );
}

/** Horizontal band of the problem's headline figures — the section's evidence layer. */
function ProblemMetricsBand({ metrics }: { metrics: ProblemMetric[] }) {
  const t = useT();
  const { lang } = useLang();
  const { resolve, open } = useCitations();
  const toneColor: Record<NonNullable<ProblemMetric["tone"]>, string> = {
    bad: "var(--bad)",
    good: "var(--good)",
    neutral: "var(--ink)",
  };
  return (
    <div className="mt-4">
      <div className="font-mono uppercase tracking-wider text-[10px] text-[var(--ink-3)] mb-2">
        {t("pilots.problem.figures")}
      </div>
      {/* flex-wrap (not grid) so cards on a wrapped last row grow to fill it */}
      <div className="flex flex-wrap gap-2.5">
        {metrics.map((m, i) => {
          const unit = pickField(m as unknown as Record<string, unknown>, "unit", lang);
          const label = pickField(m as unknown as Record<string, unknown>, "label", lang);
          const context = pickField(m as unknown as Record<string, unknown>, "context", lang);
          const cit = m.citation_id ? (resolve(m.citation_id) ?? null) : null;
          return (
            <div
              key={i}
              className="border border-[var(--hairline)] bg-[var(--bg)] rounded-[2px] p-3"
              style={{ flex: "1 1 158px", maxWidth: "100%" }}
            >
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span
                  className="font-mono text-[21px] leading-none tabular-nums"
                  style={{ color: toneColor[m.tone ?? "bad"] }}
                >
                  {m.value}
                </span>
                {unit && (
                  <span className="font-mono text-[11px] text-[var(--ink-3)]">{unit}</span>
                )}
              </div>
              <div className="text-[12px] text-[var(--ink-2)] mt-1.5 leading-snug">{label}</div>
              {context && (
                <div className="text-[11px] text-[var(--ink-3)] mt-1 leading-snug">{context}</div>
              )}
              {(cit || m.source) && (
                <div className="font-mono text-[10px] text-[var(--ink-3)] mt-2 uppercase tracking-wide">
                  {cit ? (
                    <button
                      onClick={() => open(cit)}
                      className="text-[var(--cite)] hover:text-[var(--accent)] hover:underline underline-offset-2"
                    >
                      {m.source ?? m.citation_id} ↗
                    </button>
                  ) : (
                    m.source
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Supporting narrative that starts collapsed behind a "read more" toggle once
 * it exceeds a short measure. Keeps long-form context available without
 * letting any one section read as a wall of text.
 */
const CLAMP_AT_CHARS = 450;

export function ClampedProse({ texts, className }: { texts: string[]; className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const total = texts.reduce((a, s) => a + s.length, 0);
  if (total <= CLAMP_AT_CHARS) {
    return (
      <div className={className}>
        {texts.map((s, i) => (
          <p key={i}>{highlightFacts(s)}</p>
        ))}
      </div>
    );
  }
  return (
    <div>
      <div className={className}>
        {expanded ? (
          texts.map((s, i) => <p key={i}>{highlightFacts(s)}</p>)
        ) : (
          <p
            style={{
              display: "-webkit-box",
              WebkitLineClamp: 4,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {highlightFacts(texts[0])}
          </p>
        )}
      </div>
      <ProseToggle expanded={expanded} onClick={() => setExpanded((v) => !v)} />
    </div>
  );
}

function ProseToggle({ expanded, onClick }: { expanded: boolean; onClick: () => void }) {
  const t = useT();
  return (
    <button
      onClick={onClick}
      className="tap-target mt-2.5 font-mono text-[11px] uppercase tracking-wider text-[var(--accent-2)] hover:text-[var(--accent)] transition-colors"
    >
      {expanded ? `− ${t("pilots.prose.less")}` : `+ ${t("pilots.prose.more")}`}
    </button>
  );
}

/* ────────────────────── Mechanism narrative ────────────────────── */

export function MechanismNarrative({ paragraphs }: { paragraphs?: ProseBlock[] }) {
  const t = useT();
  const { lang } = useLang();
  const [expanded, setExpanded] = useState(false);
  if (!paragraphs || paragraphs.length === 0) return null;
  // Long narratives start collapsed: the first paragraph clamped to four lines
  // with a "read more" toggle, since the value-chain / theory-of-change exhibits
  // below already carry the mechanism visually. Expanded (or short) prose uses
  // explicit balanced columns instead of CSS multi-column: each paragraph keeps
  // its integrity, two sit side-by-side, an odd trailing paragraph spans full
  // width, and a lone paragraph reads at one constrained measure.
  const texts = paragraphs.map((p) => pickProse(p, lang));
  const total = texts.reduce((a, s) => a + s.length, 0);
  const clamp = total > CLAMP_AT_CHARS;
  const single = texts.length === 1;
  const oddTail = texts.length > 1 && texts.length % 2 === 1;
  return (
    <Card
      title={t("pilots.section.mechanism")}
      subtitle={t("pilots.mechanism.subtitle")}
    >
      {clamp && !expanded ? (
        <p
          className="text-[14px] leading-relaxed text-[var(--ink-2)] max-w-[72ch]"
          style={{
            display: "-webkit-box",
            WebkitLineClamp: 4,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {highlightFacts(texts[0])}
        </p>
      ) : (
        <div
          className={
            single
              ? "text-[14px] leading-relaxed text-[var(--ink-2)] max-w-[72ch]"
              : "grid gap-x-8 gap-y-3 lg:grid-cols-2 text-[14px] leading-relaxed text-[var(--ink-2)]"
          }
        >
          {texts.map((s, i) => (
            <p
              key={i}
              className={oddTail && i === texts.length - 1 ? "lg:col-span-2 max-w-[72ch]" : undefined}
            >
              {highlightFacts(s)}
            </p>
          ))}
        </div>
      )}
      {clamp && <ProseToggle expanded={expanded} onClick={() => setExpanded((v) => !v)} />}
    </Card>
  );
}

/* ────────────────────── Comparable cases ────────────────────── */

export function ComparableCases({ cases }: { cases?: ComparableCase[] }) {
  const t = useT();
  const { lang } = useLang();
  const { resolve, open } = useCitations();
  if (!cases || cases.length === 0) return null;
  return (
    <Card
      title={t("pilots.section.comparable_cases")}
      subtitle={t("pilots.comparable.subtitle")}
    >
      <div className="grid gap-3 md:grid-cols-2">
        {cases.map((c, i) => {
          const cit = c.citation_id ? (resolve(c.citation_id) ?? null) : null;
          return (
            <article
              key={i}
              className="border border-[var(--hairline)] bg-[var(--bg)] rounded-[2px] p-4"
            >
              <header className="flex items-baseline justify-between gap-2 mb-2">
                <span className="font-mono text-[13px] text-[var(--ink)]">{c.name}</span>
                <span className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums">
                  {c.country} · {c.year_started}
                </span>
              </header>
              <p className="text-[14px] text-[var(--ink)] leading-relaxed mb-2">
                {highlightFacts(pickField(c as unknown as Record<string, unknown>, "outcome", lang))}
              </p>
              <p className="text-[13px] text-[var(--ink-2)] leading-relaxed italic">
                <span className="text-[var(--ink-3)] not-italic font-mono uppercase tracking-wider text-[10px] mr-1.5">
                  {t("pilots.comparable.lesson_prefix")}
                </span>
                {pickField(c as unknown as Record<string, unknown>, "lesson", lang)}
              </p>
              {(cit || c.url) && (
                <div className="mt-2 text-[11px] font-mono">
                  {cit ? (
                    <button
                      onClick={() => open(cit)}
                      className="text-[var(--accent-2)] hover:text-[var(--accent)] underline-offset-2 hover:underline"
                    >
                      {c.citation_id}
                    </button>
                  ) : (
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--cite)] hover:underline"
                    >
                      {t("pilots.comparable.source")} ↗
                    </a>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </Card>
  );
}

/* ────────────────────── Technical architecture ────────────────────── */

export function TechnicalArchitecture({
  nodes,
  edges,
}: {
  nodes?: ArchitectureNode[];
  edges?: ArchitectureEdge[];
}) {
  const t = useT();
  const { lang } = useLang();
  if (!nodes || nodes.length === 0) return null;

  const LAYER_LABEL: Record<ArchitectureNode["layer"], string> = {
    data: t("pilots.arch.data"),
    compute: t("pilots.arch.compute"),
    interface: t("pilots.arch.interface"),
    governance: t("pilots.arch.governance"),
    integration: t("pilots.arch.integration"),
  };
  const LAYER_ORDER: ArchitectureNode["layer"][] = [
    "data",
    "compute",
    "interface",
    "governance",
    "integration",
  ];
  const grouped = LAYER_ORDER.map((layer) => ({
    layer,
    items: nodes.filter((n) => n.layer === layer),
  })).filter((g) => g.items.length > 0);

  return (
    <Card
      title={t("pilots.section.technical_architecture")}
      subtitle={t("pilots.arch.subtitle")}
    >
      <div className="grid gap-3 md:grid-cols-3">
        {grouped.map((g) => (
          <div key={g.layer} className="border border-[var(--hairline)] bg-[var(--bg)] rounded-[2px] p-4">
            <div className="font-mono uppercase tracking-wider text-[11px] text-[var(--accent-2)] mb-3">
              {LAYER_LABEL[g.layer]}
            </div>
            <ul className="space-y-3">
              {g.items.map((n) => {
                const tech = pickField(n, "tech", lang);
                return (
                  <li key={n.id} className="text-[13px] text-[var(--ink-2)] leading-relaxed">
                    <span className="text-[var(--ink)]">{pickField(n, "label", lang)}</span>
                    {tech && (
                      <div className="font-mono text-[11px] text-[var(--ink-3)] mt-1 leading-relaxed">
                        {tech}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      {edges && edges.length > 0 && (
        <div className="mt-4 text-[11px] font-mono text-[var(--ink-3)] leading-relaxed">
          {t("pilots.arch.dataflow")}:{" "}
          {edges.map((e, i) => (
            <Fragment key={i}>
              {i > 0 && " · "}
              <span>
                {e.from}
                {" → "}
                {e.to}
                {e.label && <span className="text-[var(--ink-dim)]"> ({e.label})</span>}
              </span>
            </Fragment>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ────────────────────── Regulatory pathway ────────────────────── */

export function RegulatoryPathway({ steps }: { steps?: RegulatoryStep[] }) {
  const t = useT();
  const { lang } = useLang();
  if (!steps || steps.length === 0) return null;
  const sorted = [...steps].sort((a, b) => a.step - b.step);
  const STATUS_DOT: Record<RegulatoryStep["status"], string> = {
    green: "var(--color-accent)",
    yellow: "var(--color-warn)",
    red: "var(--color-bad)",
  };
  const statusLabel = (s: RegulatoryStep["status"]) =>
    t(`pilots.regulatory.status_${s}`);

  return (
    <Card
      title={t("pilots.section.regulatory_pathway")}
      subtitle={t("pilots.regulatory.subtitle")}
    >
      <ol className="space-y-2.5">
        {sorted.map((s) => (
          <li
            key={s.step}
            className="grid grid-cols-[auto_1fr_auto] gap-4 items-start border border-[var(--hairline)] bg-[var(--bg)] rounded-[2px] p-4"
          >
            <span className="font-mono text-[16px] text-[var(--ink-3)] tabular-nums">
              {String(s.step).padStart(2, "0")}
            </span>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span
                  className="inline-block w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: STATUS_DOT[s.status] ?? "var(--color-warn)" }}
                  role="img"
                  aria-label={statusLabel(s.status)}
                  title={statusLabel(s.status)}
                />
                <span className="text-[14px] text-[var(--ink)]">
                  {pickField(s, "label", lang)}
                </span>
              </div>
              <div className="font-mono text-[11px] text-[var(--ink-3)] mb-1.5">
                {pickField(s, "jurisdiction", lang)}
              </div>
              <p className="text-[13px] text-[var(--ink-2)] leading-relaxed">
                {pickField(s, "detail", lang)}
              </p>
            </div>
            <span className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums whitespace-nowrap">
              {t("pilots.regulatory.eta", { n: s.months_eta })}
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/* ────────────────────── Exit strategy ────────────────────── */

export function ExitStrategy({ phases }: { phases?: ExitPhase[] }) {
  const t = useT();
  const { lang } = useLang();
  if (!phases || phases.length === 0) return null;
  const PHASE_LABEL: Record<ExitPhase["phase"], string> = {
    pilot: t("pilots.exit.pilot"),
    scale: t("pilots.exit.scale"),
    handoff: t("pilots.exit.handoff"),
  };
  const sorted = [...phases].sort((a, b) => a.starts_month - b.starts_month);
  return (
    <Card title={t("pilots.section.exit_strategy")} subtitle={t("pilots.exit.subtitle")}>
      <div className="grid gap-3 md:grid-cols-3">
        {sorted.map((p) => (
          <div
            key={p.phase}
            className="border border-[var(--hairline)] bg-[var(--bg)] rounded-[2px] p-4"
          >
            <header className="flex items-baseline justify-between mb-2">
              <span className="font-mono uppercase tracking-wider text-[11px] text-[var(--accent-2)]">
                {PHASE_LABEL[p.phase]}
              </span>
              <span className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums">
                M{p.starts_month}+
              </span>
            </header>
            <p className="text-[14px] text-[var(--ink)] leading-relaxed mb-2">
              {pickField(p, "summary", lang)}
            </p>
            <div className="text-[11px] font-mono text-[var(--ink-3)] mb-1.5">
              {t("pilots.exit.owner")}: {pickField(p, "owner", lang)}
            </div>
            <p className="text-[12px] text-[var(--ink-2)] italic leading-relaxed">
              {t("pilots.exit.success")}: {pickField(p, "success", lang)}
            </p>
          </div>
        ))}
      </div>
    </Card>
  );
}

/* ────────────────────── Monitoring plan ────────────────────── */

export function MonitoringPlan({ kpis }: { kpis?: MonitoringKpi[] }) {
  const t = useT();
  const { lang } = useLang();
  if (!kpis || kpis.length === 0) return null;
  return (
    <Card title={t("pilots.section.monitoring_plan")} subtitle={t("pilots.monitoring.subtitle")}>
      <div className="overflow-x-auto" style={{ WebkitOverflowScrolling: "touch" }}>
        <table className="w-full min-w-[560px] text-[13px]">
          <thead className="font-mono text-[11px] text-[var(--ink-3)] uppercase tracking-wider">
            <tr className="border-b border-[var(--hairline)]">
              <th className="text-left py-2 pr-3">{t("pilots.monitoring.kpi")}</th>
              <th className="text-right py-2 pr-3 tabular-nums">{t("pilots.monitoring.baseline")}</th>
              <th className="text-right py-2 pr-3 tabular-nums">{t("pilots.monitoring.year1")}</th>
              <th className="text-right py-2 pr-3 tabular-nums">{t("pilots.monitoring.year3")}</th>
              <th className="text-left py-2 pr-3">{t("pilots.monitoring.cadence")}</th>
              <th className="text-left py-2">{t("pilots.monitoring.owner")}</th>
            </tr>
          </thead>
          <tbody>
            {kpis.map((k, i) => {
              const falsifier = pickField(k, "falsifier", lang);
              return (
                <Fragment key={i}>
                  <tr className="border-b border-[var(--hairline)]/40">
                    <td className="py-2 pr-3 text-[var(--ink)]">
                      {pickField(k, "label", lang)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-[var(--ink-2)]">{k.baseline}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-[var(--ink-2)]">{k.year1_target}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-[var(--accent-2)]">{k.year3_target}</td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-[var(--ink-3)]">{k.cadence}</td>
                    <td className="py-2 text-[var(--ink-2)]">{pickField(k, "owner", lang)}</td>
                  </tr>
                  {falsifier && (
                    <tr>
                      <td colSpan={6} className="pl-3 pb-2 text-[11px] italic text-[var(--ink-3)] leading-relaxed">
                        {t("pilots.monitoring.falsifier")}: {falsifier}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ────────────────────── Further reading + open questions ────────────────────── */

export function FurtherReading({ archetype }: { archetype: PilotArchetype }) {
  const t = useT();
  const { lang } = useLang();
  const reading = archetype.further_reading ?? [];
  const questions = archetype.open_questions ?? [];
  void lang;
  if (reading.length === 0 && questions.length === 0) return null;
  return (
    <Card title={t("pilots.section.further")} subtitle={t("pilots.further.subtitle")}>
      <div className="grid gap-4 md:grid-cols-2">
        {questions.length > 0 && (
          <div>
            <h4 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-2.5">
              {t("pilots.further.questions")}
            </h4>
            <ul className="space-y-2 text-[13px] text-[var(--ink-2)] leading-relaxed">
              {questions.map((q, i) => (
                <li key={i} className="flex gap-2">
                  <span aria-hidden className="text-[var(--ink-3)] shrink-0">?</span>
                  <span>{q}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {reading.length > 0 && (
          <div>
            <h4 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-2.5">
              {t("pilots.further.reading")}
            </h4>
            <ul className="space-y-1.5 text-[12px] text-[var(--ink-2)] leading-relaxed">
              {reading.map((r, i) => (
                <li key={i}>
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--cite)] hover:underline underline-offset-2"
                  >
                    {r.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}

/* ────────────────────── Verification ledger ────────────────────── */

export function VerificationLedger({ archetype }: { archetype: PilotArchetype }) {
  const t = useT();
  const { lang } = useLang();
  const { open, resolve } = useCitations();
  // Diligence material: the headline counts stay visible, the row-by-row
  // ledger is opt-in.
  const [expanded, setExpanded] = useState(false);
  const verifications = archetype.verifications ?? [];
  if (verifications.length === 0) return null;
  const counts = verifications.reduce(
    (acc, v) => {
      acc[v.status] = (acc[v.status] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );
  return (
    <Card
      title={t("pilots.section.verification")}
      subtitle={`${counts.verified ?? 0} ${t("pilots.verification.verified")} · ${counts.modeled ?? 0} ${t("pilots.verification.modeled")} · ${counts.draft ?? 0} ${t("pilots.verification.draft")}`}
    >
      {!expanded ? (
        <button
          onClick={() => setExpanded(true)}
          className="tap-target font-mono text-[11px] uppercase tracking-wider text-[var(--accent-2)] hover:text-[var(--accent)] transition-colors"
        >
          + {t("pilots.verification.show", { n: verifications.length })}
        </button>
      ) : (
      <ul className="space-y-2">
        {verifications.map((v, i) => {
          const c = v.citation_id ? (resolve(v.citation_id) ?? null) : null;
          const note = pickField(v, "note", lang);
          return (
            <li
              key={i}
              className="grid grid-cols-[auto_1fr_auto] gap-3 items-start text-[12px]"
            >
              <span
                className={
                  v.status === "verified"
                    ? "font-mono text-[10px] text-[var(--accent-2)] uppercase tracking-wider px-2 py-0.5 bg-[var(--accent-soft)] rounded-[2px]"
                    : v.status === "modeled"
                      ? "font-mono text-[10px] text-[var(--warn)] uppercase tracking-wider px-2 py-0.5 bg-[var(--warn-soft)] rounded-[2px]"
                      : "font-mono text-[10px] text-[var(--ink-3)] uppercase tracking-wider px-2 py-0.5 bg-[var(--bg-soft)] rounded-[2px]"
                }
              >
                {t(`pilots.verification.${v.status}`)}
              </span>
              <span className="font-mono text-[var(--ink-2)] break-all">{v.path}</span>
              {c ? (
                <button
                  onClick={() => open(c)}
                  className="font-mono text-[11px] text-[var(--cite)] hover:underline"
                >
                  {v.citation_id} ↗
                </button>
              ) : note ? (
                <span className="text-[11px] text-[var(--ink-3)] italic">{note}</span>
              ) : (
                <span />
              )}
            </li>
          );
        })}
      </ul>
      )}
      {expanded && (
        <button
          onClick={() => setExpanded(false)}
          className="tap-target mt-3 font-mono text-[11px] uppercase tracking-wider text-[var(--accent-2)] hover:text-[var(--accent)] transition-colors"
        >
          − {t("pilots.verification.hide")}
        </button>
      )}
    </Card>
  );
}

/* ────────────────────── Card helper ────────────────────── */

function Card({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <header className="mb-4">
        <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
          {title}
        </h3>
        {subtitle && (
          <p className="text-[11px] text-[var(--ink-3)] mt-1 font-mono">{subtitle}</p>
        )}
      </header>
      {children}
    </section>
  );
}

function pickProse(p: ProseBlock, lang: string): string {
  if (lang === "en" && p.en) return p.en;
  if (lang === "pt" && p.pt) return p.pt;
  return p.es;
}

/**
 * Three-language field resolver for `<base>_es` / `<base>_en` / `<base>_pt`
 * shaped records. EVERY localized field in this file must go through here —
 * a `lang === "en" ? x_en : x_es` ternary leaves Portuguese unreachable even
 * when a `_pt` sibling exists in the payload.
 * Always falls back to the Spanish value (and never to undefined/"null").
 */
function pickField(obj: unknown, base: string, lang: string): string {
  const rec = (obj ?? {}) as Record<string, unknown>;
  const en = rec[`${base}_en`];
  const pt = rec[`${base}_pt`];
  const es = rec[`${base}_es`];
  if (lang === "en" && typeof en === "string" && en) return en;
  if (lang === "pt" && typeof pt === "string" && pt) return pt;
  return typeof es === "string" ? es : "";
}
