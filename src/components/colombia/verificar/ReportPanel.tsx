import { useEffect, useState } from "react";
import { useLang, useT } from "@/i18n/I18nProvider";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import {
  clearReports,
  downloadReportsJson,
  newReportId,
  pushReport,
  readReports,
  type SuspiciousReport,
} from "./report-queue";

const SEEN_OPTIONS = ["red_social", "qr", "llamada", "correo", "otro"] as const;

/**
 * «Reportar cuenta sospechosa» — demo intake, the /admin/buzon pattern:
 * localStorage queue + JSON export. This panel wears the DemoBanner; the
 * registry above it is real data and carries none.
 */
export function ReportPanel({ prefill }: { prefill?: { value: string; verdict: string } }) {
  const t = useT();
  const { lang } = useLang();

  const [value, setValue] = useState("");
  const [seenOn, setSeenOn] = useState<string>("red_social");
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  const [queue, setQueue] = useState<SuspiciousReport[]>(() => readReports());

  useEffect(() => {
    if (prefill?.value) setValue(prefill.value);
  }, [prefill]);

  useEffect(() => {
    const refresh = () => setQueue(readReports());
    window.addEventListener("futuros:queue", refresh);
    return () => window.removeEventListener("futuros:queue", refresh);
  }, []);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = value.trim();
    if (!v) return;
    pushReport({
      id: newReportId(),
      ts: new Date().toISOString(),
      value: v,
      seen_on: seenOn,
      note: note.trim() || undefined,
      verdict: prefill?.value === v ? prefill.verdict : undefined,
      lang,
    });
    setValue("");
    setNote("");
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2400);
  }

  return (
    <section id="reportar" className="mt-8">
      <div className="kicker">{t("colombia-i.report.title")}</div>
      <DemoBanner className="mt-3" detail={t("colombia-i.report.demo_detail")} />

      <form
        onSubmit={submit}
        className="mt-3 border border-[var(--hairline)] rounded-[2px] px-4 py-3 space-y-3"
      >
        <div>
          <label htmlFor="report-value" className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
            {t("colombia-i.report.value")}
          </label>
          <input
            id="report-value"
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="mt-1 w-full bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 font-mono text-[13px] text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none transition-colors"
          />
        </div>
        <div>
          <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
            {t("colombia-i.report.seen_on")}
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {SEEN_OPTIONS.map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => setSeenOn(o)}
                className={
                  seenOn === o
                    ? "px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]"
                    : "px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors"
                }
              >
                {t(`colombia-i.report.seen.${o}`)}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label htmlFor="report-note" className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
            {t("colombia-i.report.note")}
          </label>
          <textarea
            id="report-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className="mt-1 w-full bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none transition-colors resize-y"
          />
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="submit"
            className="border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--accent-2)] rounded-[2px] transition-colors"
          >
            {t("colombia-i.report.submit")}
          </button>
          {saved && (
            <span className="font-mono text-[10px] uppercase tracking-[0.14em]" style={{ color: "var(--good)" }}>
              {t("colombia-i.report.saved")}
            </span>
          )}
        </div>
      </form>

      <div className="mt-3 border border-[var(--hairline)] rounded-[2px] px-4 py-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="kicker">
            {t("colombia-i.report.queue")}
            <span className="ml-2 font-mono text-[10px] text-[var(--ink-3)]">{queue.length}</span>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={!queue.length}
              onClick={() =>
                downloadReportsJson(
                  `colombia-cuentas-sospechosas-${new Date().toISOString().slice(0, 10)}.json`,
                  queue,
                )
              }
              className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors disabled:opacity-40 disabled:pointer-events-none"
            >
              {t("colombia-i.report.export")}
            </button>
            <button
              type="button"
              disabled={!queue.length}
              onClick={() => clearReports()}
              className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--bad)]/60 hover:text-[var(--bad)] transition-colors disabled:opacity-40 disabled:pointer-events-none"
            >
              {t("colombia-i.report.clear")}
            </button>
          </div>
        </div>
        {queue.length === 0 ? (
          <p className="mt-2 text-xs text-[var(--ink-3)]">{t("colombia-i.report.empty")}</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {queue.slice(0, 8).map((r) => (
              <li key={r.id} className="flex items-baseline gap-2 border-t border-[var(--hairline-2)] pt-1.5 first:border-t-0 first:pt-0">
                <span className="font-mono text-xs text-[var(--ink)] truncate">{r.value}</span>
                <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">
                  {t(`colombia-i.report.seen.${r.seen_on}`)} · {r.ts.slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
