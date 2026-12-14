import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useT } from "@/i18n/I18nProvider";
import { COLOMBIA_DEPT_NAMES, type ReconstructionProject } from "@/types/colombia";

/** The queue /admin/inconsistencies reads. Same key, same shape — do not fork it. */
const REPORT_QUEUE_KEY = "futuros.inconsistency.queue.v1";

interface QueuedReport {
  target: {
    value: string;
    unit?: string;
    geography?: string;
    citationId: string;
    year?: number;
    label?: string;
  };
  note: string;
  reported_at: string;
}

/**
 * «Reportar inconsistencia» — the citizen's half of the transparency promise.
 *
 * A published number that nobody can contest is a broadcast, not accountability.
 * Someone who walks past the site every day knows things the portfolio does not:
 * that the work stopped in March, that the contractor is a different company,
 * that the school was never touched. This is where that goes.
 *
 * It writes to the same `localStorage` queue as every other inconsistency report
 * on the platform, so a submission lands in `/admin/inconsistencies` alongside
 * the rest and no second review workflow gets invented. The report is local to
 * the reader's browser — nothing is transmitted — and the UI says so plainly
 * rather than implying a complaint reached the government.
 *
 * `citationId` is namespaced `demo:reconstruccion/<id>` on purpose: this record
 * is a synthetic project, not a cited figure, and the review queue should never
 * show it as though a source stood behind it.
 */
export function ReportInconsistency({ project }: { project: ReconstructionProject }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);

  const submit = () => {
    const trimmed = note.trim();
    if (!trimmed) return;
    const report: QueuedReport = {
      target: {
        value: project.project_id,
        unit: project.sector,
        geography: `${project.municipality ?? "—"}, ${COLOMBIA_DEPT_NAMES[project.dept_code]}`,
        citationId: `demo:reconstruccion/${project.project_id}`,
        year: 2026,
        label: project.name,
      },
      note: trimmed,
      reported_at: new Date().toISOString(),
    };
    try {
      const raw = localStorage.getItem(REPORT_QUEUE_KEY);
      const queue: QueuedReport[] = raw ? JSON.parse(raw) : [];
      queue.push(report);
      localStorage.setItem(REPORT_QUEUE_KEY, JSON.stringify(queue));
      setSent(true);
      setNote("");
      setOpen(false);
    } catch {
      // Private browsing or a full quota — say nothing was stored rather than
      // letting the reader believe a report exists that does not.
      setSent(false);
    }
  };

  if (sent) {
    return (
      <div className="border border-[var(--good)]/40 rounded-[2px] px-4 py-3">
        <div className="kicker text-[var(--good)]">{t("colombia-f.report.sent_kicker")}</div>
        <p className="mt-1 text-xs text-[var(--ink-2)] leading-relaxed">
          {t("colombia-f.report.sent_body")}{" "}
          <Link
            to="/admin/inconsistencies"
            className="text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors"
          >
            {t("colombia-f.report.sent_link")} ↗
          </Link>
        </p>
        <button
          type="button"
          onClick={() => setSent(false)}
          className="mt-2 px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
        >
          {t("colombia-f.report.again")}
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="font-mono text-[10px] tracking-[0.18em] uppercase border border-[var(--hairline)] px-2 py-1 text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
      >
        {t("colombia-f.report.open")}
      </button>
    );
  }

  return (
    <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-3">
      <div className="kicker">{t("colombia-f.report.kicker")}</div>
      <p className="mt-1 text-xs text-[var(--ink-2)] leading-relaxed">
        {t("colombia-f.report.body")}
      </p>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        placeholder={t("colombia-f.report.placeholder")}
        className="mt-2 w-full px-2 py-1.5 text-xs bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--accent)] focus:outline-none transition-colors resize-y"
      />
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={!note.trim()}
          className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {t("colombia-f.report.submit")}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors"
        >
          {t("colombia-f.report.cancel")}
        </button>
        <span className="ml-auto font-mono text-[9px] text-[var(--ink-3)]">
          {t("colombia-f.report.local_only")}
        </span>
      </div>
    </div>
  );
}
