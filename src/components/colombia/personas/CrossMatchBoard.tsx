import { useEffect, useMemo, useState } from "react";
import type { MissingPersonCase, Shelter } from "@/types/colombia";
import { useT } from "@/i18n/I18nProvider";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import {
  MATCH_RULES,
  MATCH_THRESHOLD,
  STRONG_MATCH_THRESHOLD,
  crossMatch,
  type CaseMatch,
  type RosterRecord,
} from "./matches";
import {
  clearDecisions,
  downloadJson,
  readDecisions,
  setDecision,
  type MatchDecision,
} from "./demo-queue";
import { FilterPill, StatTile } from "./atoms";
import { StatusPill } from "./PersonFinder";

/**
 * «Tablero de cruces» — the institutional half of the Person Finder.
 *
 * This is the workflow that actually closes cases. A family's report and an
 * institution's roster describe the same person in two systems that never talk;
 * the board scores every open case against every roster line, ranks what agrees,
 * and asks a human to confirm or dismiss. The score is the sum of the rules
 * printed at the top of the table — no weights that cannot be recomputed by
 * hand, no threshold that is not published, and no automatic confirmation at
 * any score, because the action on the other side of "confirmar" is telling a
 * family where their relative is.
 *
 * Decisions persist in this browser and export as JSON; nothing is transmitted.
 */

type Queue = "pendientes" | "confirmados" | "descartados";

function ScoreBadge({ score }: { score: number }) {
  const strong = score >= STRONG_MATCH_THRESHOLD;
  return (
    <span
      className="font-mono text-xs tabular-nums"
      style={{ color: strong ? "var(--ink)" : "var(--ink-2)" }}
    >
      {score}
      <span className="text-[9px] text-[var(--ink-3)]">/100</span>
    </span>
  );
}

function MatchRow({
  match,
  caseRecord,
  roster,
  decision,
  onDecide,
}: {
  match: CaseMatch;
  caseRecord: MissingPersonCase;
  roster: RosterRecord;
  decision: MatchDecision | undefined;
  onDecide: (d: MatchDecision | null) => void;
}) {
  const t = useT();
  return (
    <tr className="border-t border-[var(--hairline-2)] align-top">
      <td className="px-2.5 py-2">
        <div className="font-mono text-[11px] text-[var(--ink)]">{caseRecord.case_id}</div>
        <div className="font-mono text-[13px] text-[var(--ink)] mt-0.5">{caseRecord.initials}</div>
        <div className="kicker text-[var(--ink-3)] truncate">
          {caseRecord.municipality} · {caseRecord.age_range} · {t(`colombia.d.sex.${caseRecord.sex}`)}
        </div>
        <div className="mt-1">
          <StatusPill status={caseRecord.status} />
        </div>
      </td>
      <td className="px-2.5 py-2">
        <div className="font-mono text-[11px] text-[var(--ink)]">{roster.record_id}</div>
        <div className="font-mono text-[13px] text-[var(--ink)] mt-0.5">{roster.initials}</div>
        <div className="kicker text-[var(--ink-3)] truncate">
          {roster.municipality} · {roster.age_range} · {t(`colombia.d.sex.${roster.sex}`)}
        </div>
        <div className="font-mono text-[10px] text-[var(--ink-2)] mt-1">
          {t(`colombia.d.match.source.${roster.source}`)} · {roster.source_label}
        </div>
      </td>
      <td className="px-2.5 py-2 whitespace-nowrap">
        <ScoreBadge score={match.score} />
      </td>
      <td className="px-2.5 py-2">
        <ul className="flex flex-wrap gap-1">
          {match.evidence.map((e) => (
            <li
              key={e.code}
              className="border border-[var(--hairline)] rounded-[2px] px-1.5 py-0.5 font-mono text-[9px] text-[var(--ink-2)]"
            >
              {t(`colombia.d.match.rule.${e.code}`)} +{e.points}
            </li>
          ))}
        </ul>
      </td>
      <td className="px-2.5 py-2 whitespace-nowrap">
        {decision ? (
          <div className="flex items-center gap-2">
            <span
              className="font-mono text-[10px] uppercase tracking-[0.12em]"
              style={{ color: decision === "confirmado" ? "var(--good)" : "var(--ink-3)" }}
            >
              {t(`colombia.d.match.decision.${decision}`)}
            </span>
            <button
              type="button"
              onClick={() => onDecide(null)}
              className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
            >
              {t("colombia.d.match.undo")}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onDecide("confirmado")}
              className="border border-[var(--hairline)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-2)] hover:text-[var(--good)] hover:border-[var(--good)] rounded-[2px] transition-colors"
            >
              {t("colombia.d.match.confirm")}
            </button>
            <button
              type="button"
              onClick={() => onDecide("descartado")}
              className="border border-[var(--hairline)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-3)] hover:text-[var(--ink)] hover:border-[var(--ink-2)] rounded-[2px] transition-colors"
            >
              {t("colombia.d.match.dismiss")}
            </button>
          </div>
        )}
      </td>
    </tr>
  );
}

export function CrossMatchBoard({
  cases,
  shelters,
}: {
  cases: MissingPersonCase[];
  shelters: Shelter[];
}) {
  const t = useT();
  const [decisions, setDecisions] = useState<Record<string, MatchDecision>>({});
  const [queue, setQueue] = useState<Queue>("pendientes");

  useEffect(() => {
    const refresh = () => setDecisions(readDecisions());
    refresh();
    window.addEventListener("futuros:queue", refresh as EventListener);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("futuros:queue", refresh as EventListener);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const { roster, matches } = useMemo(() => crossMatch(cases, shelters), [cases, shelters]);
  const caseById = useMemo(() => new Map(cases.map((c) => [c.case_id, c])), [cases]);
  const recordById = useMemo(() => new Map(roster.map((r) => [r.record_id, r])), [roster]);

  const counts = useMemo(() => {
    let confirmed = 0;
    let dismissed = 0;
    for (const m of matches) {
      const d = decisions[m.match_id];
      if (d === "confirmado") confirmed += 1;
      else if (d === "descartado") dismissed += 1;
    }
    return {
      total: matches.length,
      confirmed,
      dismissed,
      pending: matches.length - confirmed - dismissed,
      strong: matches.filter((m) => m.score >= STRONG_MATCH_THRESHOLD).length,
    };
  }, [matches, decisions]);

  const visible = matches.filter((m) => {
    const d = decisions[m.match_id];
    if (queue === "pendientes") return !d;
    if (queue === "confirmados") return d === "confirmado";
    return d === "descartado";
  });

  const decide = (matchId: string, d: MatchDecision | null) => {
    setDecision(matchId, d);
    setDecisions(readDecisions());
  };

  return (
    <section className="grid gap-3">
      <DemoBanner detail={t("colombia.d.demo.matches")} />

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <StatTile label={t("colombia.d.match.stat.roster")} value={roster.length} />
        <StatTile label={t("colombia.d.match.stat.total")} value={counts.total} />
        <StatTile label={t("colombia.d.match.stat.strong")} value={counts.strong} tone="warn" />
        <StatTile label={t("colombia.d.match.stat.confirmed")} value={counts.confirmed} tone="good" />
        <StatTile label={t("colombia.d.match.stat.dismissed")} value={counts.dismissed} tone="muted" />
      </div>

      <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-5 py-4">
        <div className="kicker">{t("colombia.d.match.rules_title")}</div>
        <p className="text-xs text-[var(--ink-2)] mt-1.5 leading-relaxed max-w-[68ch]">
          {t("colombia.d.match.rules_intro", { threshold: MATCH_THRESHOLD, strong: STRONG_MATCH_THRESHOLD })}
        </p>
        <ul className="flex flex-wrap gap-1.5 mt-3">
          {MATCH_RULES.map((r) => (
            <li
              key={r.code}
              className="border border-[var(--hairline)] rounded-[2px] px-2 py-1 font-mono text-[10px] text-[var(--ink-2)]"
            >
              {t(`colombia.d.match.rule.${r.code}`)}
              <span className="text-[var(--ink-3)]"> +{r.points}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-[var(--ink-2)] mt-3 leading-relaxed max-w-[68ch]">
          {t("colombia.d.match.human_note")}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(["pendientes", "confirmados", "descartados"] as Queue[]).map((q) => (
          <FilterPill key={q} active={queue === q} onClick={() => setQueue(q)}>
            {t(`colombia.d.match.queue.${q}`)} ·{" "}
            {q === "pendientes" ? counts.pending : q === "confirmados" ? counts.confirmed : counts.dismissed}
          </FilterPill>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            disabled={counts.confirmed + counts.dismissed === 0}
            onClick={() =>
              downloadJson(`colombia-cruces-${new Date().toISOString().slice(0, 10)}.json`, {
                generated_at: new Date().toISOString(),
                synthetic: true,
                decisions,
              })
            }
            className="border border-[var(--hairline)] px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-2)] hover:text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-40 rounded-[2px] transition-colors"
          >
            {t("colombia.d.match.export")}
          </button>
          <button
            type="button"
            disabled={counts.confirmed + counts.dismissed === 0}
            onClick={() => {
              clearDecisions();
              setDecisions({});
            }}
            className="border border-[var(--hairline)] px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-3)] hover:text-[var(--bad)] hover:border-[var(--bad)] disabled:opacity-40 rounded-[2px] transition-colors"
          >
            {t("colombia.d.match.reset")}
          </button>
        </div>
      </div>

      <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] overflow-x-auto">
        {visible.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <div className="kicker text-[var(--ink-3)]">{t("colombia.d.match.empty_kicker")}</div>
            <p className="text-xs text-[var(--ink-3)] mt-1.5">{t(`colombia.d.match.empty.${queue}`)}</p>
          </div>
        ) : (
          <table className="w-full text-left border-collapse min-w-[860px]">
            <thead>
              <tr className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">
                <th className="px-2.5 py-2 font-normal">{t("colombia.d.match.col.case")}</th>
                <th className="px-2.5 py-2 font-normal">{t("colombia.d.match.col.record")}</th>
                <th className="px-2.5 py-2 font-normal">{t("colombia.d.match.col.score")}</th>
                <th className="px-2.5 py-2 font-normal">{t("colombia.d.match.col.evidence")}</th>
                <th className="px-2.5 py-2 font-normal">{t("colombia.d.match.col.action")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => {
                const c = caseById.get(m.case_id);
                const r = recordById.get(m.record_id);
                if (!c || !r) return null;
                return (
                  <MatchRow
                    key={m.match_id}
                    match={m}
                    caseRecord={c}
                    roster={r}
                    decision={decisions[m.match_id]}
                    onDecide={(d) => decide(m.match_id, d)}
                  />
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
