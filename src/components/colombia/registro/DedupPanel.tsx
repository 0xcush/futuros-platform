import { useEffect, useMemo, useState } from "react";
import type { DamnificadoHousehold } from "@/types/colombia";
import { useLang, useT } from "@/i18n/I18nProvider";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import {
  DEDUP_HIGH_SCORE,
  DEDUP_WEIGHTS,
  findDuplicates,
  type DuplicateCandidate,
  type DedupDecisionRecord,
} from "./dedup";
import {
  onLocalRegistroChange,
  readDedupDecisions,
  recordDedupDecision,
  undoDedupDecision,
} from "./local-registro";
import { Bar, Pill, SectionHeader, fmtDateTime, fmtPct } from "./ui";

/**
 * «Posibles duplicados» — the review queue.
 *
 * The panel's job is not to decide; it is to put the evidence in front of a
 * person and record what they concluded. Every candidate shows the four signals
 * that produced its score and the formula that combined them, so an operator can
 * disagree with the machine on specific grounds instead of on vibes.
 */
export function DedupPanel({ households }: { households: DamnificadoHousehold[] }) {
  const t = useT();
  const { lang } = useLang();
  const [decisions, setDecisions] = useState<Record<string, DedupDecisionRecord>>(() =>
    readDedupDecisions(),
  );
  const [showReviewed, setShowReviewed] = useState(false);

  useEffect(() => onLocalRegistroChange(() => setDecisions(readDedupDecisions())), []);

  const candidates = useMemo(() => findDuplicates(households), [households]);
  const pending = candidates.filter((c) => !decisions[c.pair_id]);
  const reviewed = candidates.filter((c) => decisions[c.pair_id]);
  const high = pending.filter((c) => c.score >= DEDUP_HIGH_SCORE);

  const shown = showReviewed ? reviewed : pending;

  return (
    <section className="mb-8">
      <SectionHeader
        kicker={t("colombia.c.dedup.kicker")}
        title={t("colombia.c.dedup.title")}
        note={t("colombia.c.dedup.note")}
        right={
          <div className="flex items-center gap-1.5">
            <Pill active={!showReviewed} onClick={() => setShowReviewed(false)}>
              {t("colombia.c.dedup.tab_pending", { n: pending.length })}
            </Pill>
            <Pill active={showReviewed} onClick={() => setShowReviewed(true)}>
              {t("colombia.c.dedup.tab_reviewed", { n: reviewed.length })}
            </Pill>
          </div>
        }
      />

      <div className="grid md:grid-cols-[minmax(0,1fr)_260px] gap-3">
        <div className="grid gap-2">
          {shown.length === 0 ? (
            <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-6 text-center">
              <div className="kicker">{t("colombia.c.dedup.empty.kicker")}</div>
              <p className="text-xs text-[var(--ink-2)] mt-1">
                {t(showReviewed ? "colombia.c.dedup.empty.reviewed" : "colombia.c.dedup.empty.pending")}
              </p>
            </div>
          ) : (
            shown.map((c) => (
              <CandidateRow
                key={c.pair_id}
                candidate={c}
                decision={decisions[c.pair_id]}
                onMerge={() => recordDedupDecision(c.pair_id, "fusionado")}
                onDismiss={() => recordDedupDecision(c.pair_id, "descartado")}
                onUndo={() => undoDedupDecision(c.pair_id)}
              />
            ))
          )}
        </div>

        {/* The formula, printed */}
        <aside className="border border-[var(--hairline)] rounded-[2px] px-4 py-3 bg-[var(--paper)] h-fit">
          <div className="kicker mb-2">{t("colombia.c.dedup.formula.kicker")}</div>
          <ul className="grid gap-1 font-mono text-[10px] text-[var(--ink-2)]">
            <li>
              {t("colombia.c.dedup.signal.alias")} × {DEDUP_WEIGHTS.alias}
            </li>
            <li>
              {t("colombia.c.dedup.signal.members")} × {DEDUP_WEIGHTS.members}
            </li>
            <li>
              {t("colombia.c.dedup.signal.dwelling")} × {DEDUP_WEIGHTS.dwelling}
            </li>
            <li>
              {t("colombia.c.dedup.signal.proximity")} × {DEDUP_WEIGHTS.proximity}
            </li>
          </ul>
          <p className="text-[11px] text-[var(--ink-2)] mt-2 leading-relaxed">
            {t("colombia.c.dedup.formula.note", { threshold: fmtPct(DEDUP_HIGH_SCORE * 100, lang, 0) }) /* @traced-meta — dedup-algorithm parameter, not data */}
          </p>
          <div className="border-t border-[var(--hairline-2)] mt-2 pt-2">
            <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
              {t("colombia.c.dedup.high_count")}
            </div>
            <div className="font-mono text-lg text-[var(--ink)] tabular-nums">{high.length}</div>
          </div>
          <DemoBanner variant="inline" className="mt-2" />
        </aside>
      </div>
    </section>
  );
}

function CandidateRow({
  candidate,
  decision,
  onMerge,
  onDismiss,
  onUndo,
}: {
  candidate: DuplicateCandidate;
  decision?: DedupDecisionRecord;
  onMerge: () => void;
  onDismiss: () => void;
  onUndo: () => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const { a, b } = candidate;

  return (
    <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-3 py-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-[var(--ink-3)]">{candidate.pair_id}</span>
          <span
            className={`font-mono text-[10px] uppercase tracking-[0.1em] ${
              candidate.confidence === "alta"
                ? "text-[var(--bad)]"
                : candidate.confidence === "media"
                  ? "text-[var(--warn)]"
                  : "text-[var(--ink-3)]"
            }`}
          >
            {t(`colombia.c.dedup.confidence.${candidate.confidence}`)}
          </span>
        </span>
        <span className="font-mono text-[11px] tabular-nums text-[var(--ink)]">
          {fmtPct(candidate.score * 100, lang, 1) /* @traced-sim — dedup score computed over the synthetic registry (demo data) */}
        </span>
      </div>

      <div className="mt-1">
        <Bar
          pct={candidate.score * 100}
          tone={candidate.confidence === "alta" ? "bad" : "warn"}
          title={t("colombia.c.dedup.score_title", { pct: fmtPct(candidate.score * 100, lang, 1) }) /* @traced-sim — dedup score computed over the synthetic registry (demo data) */}
        />
      </div>

      <div className="grid sm:grid-cols-2 gap-2 mt-2">
        <HouseholdMini h={a} />
        <HouseholdMini h={b} />
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 font-mono text-[10px] text-[var(--ink-2)]">
        {candidate.signals.map((s) => (
          <span key={s.code}>
            {t(`colombia.c.dedup.signal.${s.code}`)}: {fmtPct(s.value * 100, lang, 0) /* @traced-sim — dedup score computed over the synthetic registry (demo data) */}
          </span>
        ))}
        <span>{t("colombia.c.dedup.hours_apart", { h: Math.round(candidate.hours_apart) })}</span>
      </div>

      <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-[var(--hairline-2)]">
        {decision ? (
          <>
            <span className="font-mono text-[10px] text-[var(--ink-2)]">
              {t(`colombia.c.dedup.decision.${decision.decision}`)} · {fmtDateTime(decision.ts, lang)}
            </span>
            <button
              type="button"
              onClick={onUndo}
              className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
            >
              {t("colombia.c.dedup.undo")}
            </button>
          </>
        ) : (
          <>
            <span className="font-mono text-[10px] text-[var(--ink-3)]">
              {t("colombia.c.dedup.action_hint")}
            </span>
            <span className="flex items-center gap-2">
              <button
                type="button"
                onClick={onDismiss}
                className="border border-[var(--hairline)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
              >
                {t("colombia.c.dedup.dismiss")}
              </button>
              <button
                type="button"
                onClick={onMerge}
                className="border border-[var(--accent)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--accent-2)] transition-colors"
              >
                {t("colombia.c.dedup.merge")}
              </button>
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function HouseholdMini({ h }: { h: DamnificadoHousehold }) {
  const t = useT();
  const { lang } = useLang();
  return (
    <div className="border border-[var(--hairline-2)] rounded-[2px] px-2 py-1.5 bg-[var(--bg-soft)]">
      <div className="font-mono text-[10px] text-[var(--ink)]">{h.household_id}</div>
      <div className="text-xs text-[var(--ink-2)] mt-0.5">
        {h.municipality} · {t("colombia.c.dedup.mini_members", { n: h.members })}
      </div>
      <div className="kicker text-[var(--ink-3)] mt-0.5 truncate">
        {h.head_alias ?? "—"} · {t(`colombia.c.dwelling.${h.dwelling_status}`)} ·{" "}
        {fmtDateTime(h.registered_at, lang)}
      </div>
    </div>
  );
}
